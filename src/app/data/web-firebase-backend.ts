import { initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getRedirectResult,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import type { AppUser, FriendCard, Invitation, Item, TodoList } from '../models';
import {
  BAD_CODE,
  JOIN_OFFLINE,
  describe,
  inviteData,
  itemData,
  joinData,
  listData,
  toItem,
  toList,
  toProfile,
  within,
  invitationData,
  toCard,
  toInvitation,
  type Backend,
  type Profile,
  type Raw,
} from './backend';

/**
 * How many deletes go to the server in one step. The server's rules look the list up for every
 * item, and allow at most 20 such lookups per step.
 */
const BATCH = 20;

/**
 * Google sign-in and Firestore for the website version (the one added to an iPhone home screen),
 * using the Firebase JavaScript SDK. Same data layout as the Android app, so both show the same lists.
 * Firestore keeps an offline copy in the browser, so it opens and saves without a connection.
 */
export class WebFirebaseBackend implements Backend {
  private readonly auth: Auth;
  private readonly db: Firestore;
  private onError: (message: string) => void = () => {};

  constructor(config: FirebaseOptions) {
    const app = initializeApp(config);
    this.auth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    this.db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  }

  async start(onUser: (user: AppUser | null) => void): Promise<void> {
    // Surfaces a failed "Continue with Google" after the page comes back from Google.
    getRedirectResult(this.auth).catch((error) => this.onError(describe(error)));
    await new Promise<void>((resolve) => {
      onAuthStateChanged(this.auth, (user) => {
        onUser(toUser(user));
        resolve();
      });
    });
  }

  async signIn(): Promise<void> {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    // Phones and home-screen apps handle a full-page trip to Google better than a pop-up window.
    if (prefersRedirect()) {
      await signInWithRedirect(this.auth, provider);
      return;
    }
    try {
      await signInWithPopup(this.auth, provider);
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(this.auth, provider);
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        throw error;
      }
    }
  }

  async signOut(): Promise<void> {
    await signOut(this.auth);
  }

  async watchLists(uid: string, onLists: (lists: TodoList[]) => void, onError: (message: string) => void): Promise<() => void> {
    this.onError = onError;
    return onSnapshot(
      query(collection(this.db, 'lists'), where(`members.${uid}`, '==', true)),
      (snap) =>
        onLists(
          snap.docs.flatMap((d) => {
            const list = toList(d.id, d.data());
            return list ? [list] : [];
          }),
        ),
      (error) => onError(describe(error)),
    );
  }

  async watchItems(listId: string, onItems: (items: Item[]) => void, onError: (message: string) => void): Promise<() => void> {
    return onSnapshot(
      collection(this.db, 'lists', listId, 'items'),
      (snap) => onItems(snap.docs.map((d) => toItem(listId, d.id, d.data()))),
      (error) => onError(describe(error)),
    );
  }

  createList(list: TodoList): Promise<void> {
    const batch = writeBatch(this.db);
    batch.set(doc(this.db, 'lists', list.id), listData(list));
    batch.set(doc(this.db, 'invites', list.inviteCode), inviteData(list, list.ownerId));
    return this.run(batch.commit());
  }

  patchList(listId: string, patch: Raw): void {
    this.run(setDoc(doc(this.db, 'lists', listId), patch, { merge: true }));
  }

  changeCode(list: TodoList, code: string, uid: string): void {
    const batch = writeBatch(this.db);
    if (list.inviteCode) batch.delete(doc(this.db, 'invites', list.inviteCode));
    batch.set(doc(this.db, 'invites', code), inviteData(list, uid));
    batch.update(doc(this.db, 'lists', list.id), { inviteCode: code });
    this.run(batch.commit());
  }

  deleteList(list: TodoList, itemIds: string[]): void {
    const refs = itemIds.map((id) => doc(this.db, 'lists', list.id, 'items', id));
    if (list.inviteCode) refs.push(doc(this.db, 'invites', list.inviteCode));
    // The list itself goes last: the server only lets its members remove what is inside it.
    refs.push(doc(this.db, 'lists', list.id));
    this.deleteAll(refs);
  }

  setItem(item: Item): void {
    this.run(setDoc(doc(this.db, 'lists', item.listId, 'items', item.id), itemData(item)));
  }

  deleteItems(listId: string, ids: string[]): void {
    this.deleteAll(ids.map((id) => doc(this.db, 'lists', listId, 'items', id)));
  }

  async watchProfile(uid: string, onProfile: (profile: Profile) => void, onError: (message: string) => void): Promise<() => void> {
    return onSnapshot(
      doc(this.db, 'users', uid),
      (snap) => onProfile(toProfile(snap.data())),
      (error) => onError(describe(error)),
    );
  }

  setProfile(uid: string, patch: Raw): void {
    this.run(setDoc(doc(this.db, 'users', uid), patch, { merge: true }));
  }

  async watchInvitations(uid: string, side: 'to' | 'from', onInvitations: (invitations: Invitation[]) => void, onError: (message: string) => void): Promise<() => void> {
    return onSnapshot(
      query(collection(this.db, 'listInvites'), where(side, '==', uid)),
      (snap) =>
        onInvitations(
          snap.docs.flatMap((d) => {
            const invitation = toInvitation(d.id, d.data());
            return invitation ? [invitation] : [];
          }),
        ),
      (error) => onError(describe(error)),
    );
  }

  sendInvitation(invitation: Invitation): void {
    this.run(setDoc(doc(this.db, 'listInvites', invitation.id), invitationData(invitation)));
  }

  deleteInvitation(id: string): void {
    this.run(deleteDoc(doc(this.db, 'listInvites', id)));
  }

  async findCard(code: string): Promise<FriendCard | null> {
    return toCard((await within(getDoc(doc(this.db, 'friendCodes', code)), 12000, JOIN_OFFLINE)).data());
  }

  saveCard(code: string, card: FriendCard): void {
    this.run(setDoc(doc(this.db, 'friendCodes', code), { ...card }));
  }

  async idToken(): Promise<string | null> {
    return (await this.auth.currentUser?.getIdToken()) ?? null;
  }

  /**
   * A page that was in the background (above all a home-screen app on an iPhone) can come back
   * with a connection that is dead without knowing it, and then waits a long time before trying
   * again. Switching the network off and on makes Firestore connect afresh at once. Whatever
   * happens, it ends switched on.
   */
  wake(): void {
    void disableNetwork(this.db)
      .catch(() => {})
      .then(() => enableNetwork(this.db))
      .catch(() => {});
  }

  async join(code: string, user: AppUser, photo: string): Promise<string> {
    try {
      const invite = await within(getDoc(doc(this.db, 'invites', code)), 12000, JOIN_OFFLINE);
      const listId = invite.data()?.['listId'];
      if (typeof listId !== 'string' || !listId) throw new Error(BAD_CODE);
      await within(setDoc(doc(this.db, 'lists', listId), joinData(user, code, photo), { merge: true }), 12000, JOIN_OFFLINE);
      return listId;
    } catch (error) {
      const text = describe(error);
      throw new Error(text === JOIN_OFFLINE || /offline|unavailable|network/i.test(text) ? JOIN_OFFLINE : BAD_CODE);
    }
  }

  private deleteAll(refs: DocumentReference[]): void {
    for (let i = 0; i < refs.length; i += BATCH) {
      const batch = writeBatch(this.db);
      for (const ref of refs.slice(i, i + BATCH)) batch.delete(ref);
      this.run(batch.commit());
    }
  }

  /** Writes show up locally at once and only resolve when the server has them, so nothing waits. */
  private run(write: Promise<unknown>): Promise<void> {
    return write.then(
      () => {},
      (error) => this.onError(describe(error)),
    );
  }
}

function prefersRedirect(): boolean {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  const touchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; // iPad
  return standalone || touchMac || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

function toUser(user: User | null): AppUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    name: user.displayName ?? user.email ?? 'You',
    email: user.email ?? '',
    photoUrl: user.photoURL,
  };
}
