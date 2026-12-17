import { FirebaseAuthentication, type User } from '@capacitor-firebase/authentication';
import { FirebaseFirestore, type WriteBatchOperation } from '@capacitor-firebase/firestore';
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
  invitationData,
  toCard,
  toInvitation,
  toProfile,
  within,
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
 * Google sign-in and Firestore through the native Firebase SDKs (configured by
 * android/app/google-services.json). The native Firestore SDK keeps an offline copy on the phone,
 * so lists show instantly on start and changes made offline sync later.
 */
export class FirebaseBackend implements Backend {
  private onUser: (user: AppUser | null) => void = () => {};
  private onError: (message: string) => void = () => {};

  async start(onUser: (user: AppUser | null) => void): Promise<void> {
    this.onUser = onUser;
    // Listeners registered by a previous page load would otherwise keep firing.
    await FirebaseFirestore.removeAllListeners().catch(() => {});
    await FirebaseAuthentication.addListener('authStateChange', (change) => onUser(toUser(change.user)));
    const { user } = await FirebaseAuthentication.getCurrentUser();
    onUser(toUser(user));
  }

  async signIn(): Promise<void> {
    const result = await FirebaseAuthentication.signInWithGoogle();
    if (result.user) this.onUser(toUser(result.user));
  }

  async signOut(): Promise<void> {
    await FirebaseFirestore.removeAllListeners().catch(() => {});
    await FirebaseAuthentication.signOut();
    this.onUser(null);
  }

  async watchLists(uid: string, onLists: (lists: TodoList[]) => void, onError: (message: string) => void): Promise<() => void> {
    this.onError = onError;
    const callbackId = await FirebaseFirestore.addCollectionSnapshotListener<Raw>(
      {
        reference: 'lists',
        compositeFilter: {
          type: 'and',
          queryConstraints: [{ type: 'where', fieldPath: `members.${uid}`, opStr: '==', value: true }],
        },
      },
      (event, error) => {
        if (error || !event) return onError(describe(error));
        onLists(
          event.snapshots.flatMap((s) => {
            const list = s.data ? toList(s.id, s.data) : null;
            return list ? [list] : [];
          }),
        );
      },
    );
    return () => void FirebaseFirestore.removeSnapshotListener({ callbackId }).catch(() => {});
  }

  async watchItems(listId: string, onItems: (items: Item[]) => void, onError: (message: string) => void): Promise<() => void> {
    const callbackId = await FirebaseFirestore.addCollectionSnapshotListener<Raw>(
      { reference: `lists/${listId}/items` },
      (event, error) => {
        if (error || !event) return onError(describe(error));
        onItems(event.snapshots.flatMap((s) => (s.data ? [toItem(listId, s.id, s.data)] : [])));
      },
    );
    return () => void FirebaseFirestore.removeSnapshotListener({ callbackId }).catch(() => {});
  }

  createList(list: TodoList): Promise<void> {
    return this.run(
      FirebaseFirestore.writeBatch({
        operations: [
          { type: 'set', reference: `lists/${list.id}`, data: listData(list) },
          { type: 'set', reference: `invites/${list.inviteCode}`, data: inviteData(list, list.ownerId) },
        ],
      }),
    );
  }

  patchList(listId: string, patch: Raw): void {
    this.run(FirebaseFirestore.setDocument({ reference: `lists/${listId}`, data: patch, merge: true }));
  }

  changeCode(list: TodoList, code: string, uid: string): void {
    const operations: WriteBatchOperation[] = [
      { type: 'set', reference: `invites/${code}`, data: inviteData(list, uid) },
      { type: 'update', reference: `lists/${list.id}`, data: { inviteCode: code } },
    ];
    if (list.inviteCode) operations.unshift({ type: 'delete', reference: `invites/${list.inviteCode}` });
    this.run(FirebaseFirestore.writeBatch({ operations }));
  }

  deleteList(list: TodoList, itemIds: string[]): void {
    const operations: WriteBatchOperation[] = itemIds.map((id) => ({ type: 'delete', reference: `lists/${list.id}/items/${id}` }));
    if (list.inviteCode) operations.push({ type: 'delete', reference: `invites/${list.inviteCode}` });
    // The list itself goes last: the server only lets its members remove what is inside it.
    operations.push({ type: 'delete', reference: `lists/${list.id}` });
    this.inBatches(operations);
  }

  setItem(item: Item): void {
    this.run(FirebaseFirestore.setDocument({ reference: `lists/${item.listId}/items/${item.id}`, data: itemData(item) }));
  }

  deleteItems(listId: string, ids: string[]): void {
    this.inBatches(ids.map((id) => ({ type: 'delete', reference: `lists/${listId}/items/${id}` })));
  }

  async watchProfile(uid: string, onProfile: (profile: Profile) => void, onError: (message: string) => void): Promise<() => void> {
    const callbackId = await FirebaseFirestore.addDocumentSnapshotListener<Raw>({ reference: `users/${uid}` }, (event, error) => {
      if (error || !event) return onError(describe(error));
      onProfile(toProfile(event.snapshot.data));
    });
    return () => void FirebaseFirestore.removeSnapshotListener({ callbackId }).catch(() => {});
  }

  setProfile(uid: string, patch: Raw): void {
    this.run(FirebaseFirestore.setDocument({ reference: `users/${uid}`, data: patch, merge: true }));
  }

  async watchInvitations(uid: string, side: 'to' | 'from', onInvitations: (invitations: Invitation[]) => void, onError: (message: string) => void): Promise<() => void> {
    const callbackId = await FirebaseFirestore.addCollectionSnapshotListener<Raw>(
      {
        reference: 'listInvites',
        compositeFilter: { type: 'and', queryConstraints: [{ type: 'where', fieldPath: side, opStr: '==', value: uid }] },
      },
      (event, error) => {
        if (error || !event) return onError(describe(error));
        onInvitations(
          event.snapshots.flatMap((s) => {
            const invitation = s.data ? toInvitation(s.id, s.data) : null;
            return invitation ? [invitation] : [];
          }),
        );
      },
    );
    return () => void FirebaseFirestore.removeSnapshotListener({ callbackId }).catch(() => {});
  }

  sendInvitation(invitation: Invitation): void {
    this.run(FirebaseFirestore.setDocument({ reference: `listInvites/${invitation.id}`, data: invitationData(invitation), merge: false }));
  }

  deleteInvitation(id: string): void {
    this.run(FirebaseFirestore.deleteDocument({ reference: `listInvites/${id}` }));
  }

  async findCard(code: string): Promise<FriendCard | null> {
    const found = await within(FirebaseFirestore.getDocument<Raw>({ reference: `friendCodes/${code}` }), 12000, JOIN_OFFLINE);
    return toCard(found.snapshot.data);
  }

  saveCard(code: string, card: FriendCard): void {
    this.run(FirebaseFirestore.setDocument({ reference: `friendCodes/${code}`, data: { ...card }, merge: false }));
  }

  async idToken(): Promise<string | null> {
    return (await FirebaseAuthentication.getIdToken()).token || null;
  }

  /** Nothing to do: the native Firestore SDK reconnects by itself when the app comes to the front. */
  wake(): void {}

  async join(code: string, user: AppUser, photo: string): Promise<string> {
    try {
      const invite = await within(FirebaseFirestore.getDocument<Raw>({ reference: `invites/${code}` }), 12000, JOIN_OFFLINE);
      const listId = invite.snapshot.data?.['listId'];
      if (typeof listId !== 'string' || !listId) throw new Error(BAD_CODE);
      await within(
        FirebaseFirestore.setDocument({ reference: `lists/${listId}`, data: joinData(user, code, photo), merge: true }),
        12000,
        JOIN_OFFLINE,
      );
      return listId;
    } catch (error) {
      const text = describe(error);
      throw new Error(text === JOIN_OFFLINE || /offline|unavailable|network/i.test(text) ? JOIN_OFFLINE : BAD_CODE);
    }
  }

  private inBatches(operations: WriteBatchOperation[]): void {
    for (let i = 0; i < operations.length; i += BATCH) {
      this.run(FirebaseFirestore.writeBatch({ operations: operations.slice(i, i + BATCH) }));
    }
  }

  /**
   * Native writes only resolve once the server has acknowledged them, which never happens while
   * offline. So nothing waits on them: the local copy (and the screen) updates immediately.
   */
  private run(write: Promise<unknown>): Promise<void> {
    return write.then(
      () => {},
      (error) => this.onError(describe(error)),
    );
  }
}

function toUser(user: User | null): AppUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    name: user.displayName ?? user.email ?? 'You',
    email: user.email ?? '',
    photoUrl: user.photoUrl,
  };
}
