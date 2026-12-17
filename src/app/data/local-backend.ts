import { addDays, addMonths, todayStr } from '../format';
import type { AppUser, FriendCard, Invitation, Item, Member, Repeat, Role, TodoList, Usual } from '../models';
import { BAD_CODE, toProfile, type Backend, type Profile, type Raw } from './backend';

interface Stored {
  lists: TodoList[];
  items: Item[];
}

const USER_KEY = 'rm-local-user';
const DATA_KEY = 'rm-local-data';
const PROFILE_KEY = 'rm-local-profile';
const INVITATIONS_KEY = 'rm-local-invitations';
/** Friend codes of made-up people, so adding a friend by code can be tried in the preview. */
const CARDS: Record<string, FriendCard> = {
  FRND2345: { uid: 'iva', name: 'Iva Kovač', photo: '' },
  MARK2345: { uid: 'marko', name: 'Marko Novak', photo: '' },
};
const DEMO_USER: AppUser = { uid: 'local', name: 'Local preview', email: 'preview@localhost', photoUrl: null };

/**
 * Browser-only stand-in used by `npm start` (no Firebase, data in localStorage) so the UI can be
 * worked on without a phone. Open with `?demo` to start with a few shared lists.
 * The Android app never uses this: it always talks to Firebase.
 *
 * Like the real server it refuses what a person's role on a list does not allow (the same checks
 * as firestore.rules, written out again below), so the app's own behaviour for "can add" and
 * "can only look" can be tried here.
 */
export class LocalBackend implements Backend {
  private onUser: (user: AppUser | null) => void = () => {};
  private onLists: ((lists: TodoList[]) => void) | null = null;
  private onError: (message: string) => void = () => {};
  private onProfile: ((profile: Profile) => void) | null = null;
  private readonly itemWatchers = new Map<string, (items: Item[]) => void>();
  /**
   * `?demo=server` and `?demo=slow` make this stand-in behave like the real server in the one way
   * that is easy to get wrong: a list made here takes a moment (0.4 s, or 6 s when slow) to reach
   * the server, and until it has, asking for the list's items is refused.
   */
  private readonly serverDelay = { server: 400, slow: 6000 }[new URLSearchParams(location.search).get('demo') ?? ''] ?? 0;
  private readonly notOnServer = new Set<string>();

  async start(onUser: (user: AppUser | null) => void): Promise<void> {
    this.onUser = onUser;
    // What another tab changes shows up here at once, as it does between two phones.
    window.addEventListener('storage', (event) => {
      if (event.key === DATA_KEY) this.emit(this.read());
      if (event.key === PROFILE_KEY) this.onProfile?.(this.readProfile());
      if (event.key === INVITATIONS_KEY) this.emitInvitations();
    });
    const demo = new URLSearchParams(location.search).has('demo');
    if (demo && !localStorage.getItem(DATA_KEY)) {
      localStorage.setItem(DATA_KEY, JSON.stringify(sampleData()));
      localStorage.setItem(INVITATIONS_KEY, JSON.stringify(sampleInvitations()));
    }
    onUser(demo || localStorage.getItem(USER_KEY) ? DEMO_USER : null);
  }

  async signIn(): Promise<void> {
    localStorage.setItem(USER_KEY, '1');
    this.onUser(DEMO_USER);
  }

  async signOut(): Promise<void> {
    localStorage.removeItem(USER_KEY);
    this.onUser(null);
  }

  async watchLists(_uid: string, onLists: (lists: TodoList[]) => void, onError: (message: string) => void): Promise<() => void> {
    this.onLists = onLists;
    this.onError = onError;
    onLists(this.visible(this.read()));
    return () => (this.onLists = null);
  }

  async watchItems(listId: string, onItems: (items: Item[]) => void, onError: (message: string) => void): Promise<() => void> {
    if (this.notOnServer.has(listId)) {
      setTimeout(() => onError('Missing or insufficient permissions.'), 30);
      return () => {};
    }
    this.itemWatchers.set(listId, onItems);
    onItems(this.read().items.filter((i) => i.listId === listId));
    return () => void this.itemWatchers.delete(listId);
  }

  async createList(list: TodoList): Promise<void> {
    if (this.serverDelay) this.notOnServer.add(list.id);
    this.update((d) => ({ ...d, lists: [...d.lists, list] }));
    if (!this.serverDelay) return;
    await new Promise((resolve) => setTimeout(resolve, this.serverDelay));
    this.notOnServer.delete(list.id);
  }

  patchList(listId: string, patch: Raw): void {
    const active = (patch['members'] ?? {}) as Record<string, boolean>;
    const info = (patch['memberInfo'] ?? {}) as Record<string, Partial<Member>>;
    const stats = (patch['stats'] ?? {}) as TodoList['stats'];
    const roles = (patch['roles'] ?? {}) as Record<string, Role>;
    if (!this.mayPatch(listId, patch)) return this.refuse();
    this.update((d) => ({
      ...d,
      lists: d.lists.map((list) =>
        list.id !== listId
          ? list
          : {
              ...list,
              name: typeof patch['name'] === 'string' ? patch['name'] : list.name,
              joinRole: (patch['joinRole'] as Role | undefined) ?? list.joinRole,
              members: list.members.map((m) => ({
                ...m,
                role: roles[m.uid] ?? m.role,
                active: active[m.uid] ?? m.active,
                name: info[m.uid]?.name ?? m.name,
                photo: info[m.uid]?.photo ?? m.photo,
                muted: info[m.uid]?.muted ?? m.muted,
              })),
              // Like the real thing: a list is replaced whole, maps are merged key by key.
              usual: Array.isArray(patch['usual']) ? (patch['usual'] as Usual[]) : list.usual,
              nudges: { ...list.nudges, ...((patch['nudges'] ?? {}) as Record<string, number>) },
              stats: Object.fromEntries(
                Object.keys({ ...list.stats, ...stats }).map((month) => [month, { ...list.stats[month], ...stats[month] }]),
              ),
            },
      ),
    }));
  }

  changeCode(list: TodoList, code: string): void {
    if (this.roleOn(list.id) !== 'owner') return this.refuse();
    this.update((d) => ({ ...d, lists: d.lists.map((l) => (l.id === list.id ? { ...l, inviteCode: code } : l)) }));
  }

  deleteList(list: TodoList): void {
    if (this.roleOn(list.id) !== 'owner') return this.refuse();
    this.update((d) => ({ lists: d.lists.filter((l) => l.id !== list.id), items: d.items.filter((i) => i.listId !== list.id) }));
  }

  setItem(item: Item): void {
    const before = this.read().items.find((i) => i.id === item.id && i.listId === item.listId);
    if (!this.mayWrite(item.listId, before, item)) return this.refuse();
    this.update((d) => ({ ...d, items: [...d.items.filter((i) => i.id !== item.id), item] }));
  }

  deleteItems(listId: string, ids: string[]): void {
    const items = this.read().items.filter((i) => i.listId === listId && ids.includes(i.id));
    if (!items.every((item) => this.mayWrite(listId, item, undefined))) return this.refuse();
    this.update((d) => ({ ...d, items: d.items.filter((i) => !ids.includes(i.id)) }));
  }

  // ───────── The server's rules, written out again (keep in step with firestore.rules) ─────────

  /** What the signed-in person may do on a list; null when they are not on it. */
  private roleOn(listId: string): 'owner' | Role | null {
    const list = this.read().lists.find((l) => l.id === listId);
    if (list?.ownerId === DEMO_USER.uid) return 'owner';
    return list?.members.find((m) => m.uid === DEMO_USER.uid && m.active)?.role ?? null;
  }

  /** `before` undefined = the item is being made; `after` undefined = it is being deleted. */
  private mayWrite(listId: string, before: Item | undefined, after: Item | undefined): boolean {
    const role = this.roleOn(listId);
    const me = DEMO_USER.uid;
    if (role === 'owner' || role === 'edit') return true;
    if (role !== 'add') return false;
    if (!before) return after?.addedBy === me;
    if (!after) return before.addedBy === me;
    if (before.addedBy === me && after.addedBy === me) return true;
    // Someone else's item: only ticking it, taking it on, and your own reminder.
    const kept: (keyof Item)[] = ['text', 'note', 'due', 'repeat', 'addedBy', 'createdAt', 'qty', 'price', 'section', 'photo', 'order', 'urgent', 'rotate'];
    const others = (item: Item) => JSON.stringify(Object.entries(item.reminders).filter(([uid]) => uid !== me).sort());
    return kept.every((key) => before[key] === after[key]) && others(before) === others(after);
  }

  private mayPatch(listId: string, patch: Raw): boolean {
    const role = this.roleOn(listId);
    const me = DEMO_USER.uid;
    if (role === 'owner') return true;
    if (!role) return false;
    const own = (value: unknown) => Object.keys((value ?? {}) as Raw).every((uid) => uid === me);
    const allowed = role === 'view' ? ['members', 'memberInfo', 'nudges'] : ['members', 'memberInfo', 'nudges', 'usual', 'stats'];
    return Object.keys(patch).every((key) => allowed.includes(key)) && own(patch['members']) && own(patch['memberInfo']) && own(patch['nudges']);
  }

  /** What the real server does with a write it does not allow: nothing changes, and the app is told. */
  private refuse(): void {
    this.emit(this.read());
    this.onError('Missing or insufficient permissions.');
  }

  /** Works for the lists this preview has in its storage (a real code needs the real app). */
  async join(code: string, user: AppUser, photo: string): Promise<string> {
    const list = this.read().lists.find((l) => l.inviteCode === code);
    if (!list) throw new Error(BAD_CODE);
    // Someone who was on the list before comes back with what they could do then.
    const role = list.members.find((m) => m.uid === user.uid)?.role ?? list.joinRole;
    const me: Member = { uid: user.uid, name: user.name, photo, joinedAt: Date.now(), active: true, muted: false, role };
    this.update((d) => ({
      ...d,
      lists: d.lists.map((l) => (l.id === list.id ? { ...l, members: [...l.members.filter((m) => m.uid !== user.uid), me] } : l)),
    }));
    return list.id;
  }

  async watchInvitations(uid: string, side: 'to' | 'from', onInvitations: (invitations: Invitation[]) => void): Promise<() => void> {
    const watcher = () => onInvitations(this.readInvitations().filter((i) => i[side] === uid));
    this.invitationWatchers.add(watcher);
    watcher();
    return () => void this.invitationWatchers.delete(watcher);
  }

  sendInvitation(invitation: Invitation): void {
    if (!['owner', 'edit'].includes(this.roleOn(invitation.listId) ?? '')) return this.refuse();
    this.writeInvitations([...this.readInvitations().filter((i) => i.id !== invitation.id), invitation]);
  }

  deleteInvitation(id: string): void {
    this.writeInvitations(this.readInvitations().filter((i) => i.id !== id));
  }

  async findCard(code: string): Promise<FriendCard | null> {
    return CARDS[code] ?? null;
  }

  saveCard(): void {}

  async watchProfile(_uid: string, onProfile: (profile: Profile) => void): Promise<() => void> {
    this.onProfile = onProfile;
    onProfile(this.readProfile());
    return () => (this.onProfile = null);
  }

  setProfile(_uid: string, patch: Raw): void {
    // Like the real thing: plain values are replaced, the map of friends is merged friend by friend.
    const stored = this.rawProfile();
    const friends = { ...(stored['friends'] as Raw | undefined), ...(patch['friends'] as Raw | undefined) };
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...stored, ...patch, friends }));
    this.onProfile?.(this.readProfile());
  }

  async idToken(): Promise<string | null> {
    return null;
  }

  wake(): void {}

  private readProfile(): Profile {
    return toProfile(this.rawProfile());
  }

  private rawProfile(): Raw {
    try {
      return JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}') as Raw;
    } catch {
      return {};
    }
  }

  private readonly invitationWatchers = new Set<() => void>();

  private readInvitations(): Invitation[] {
    try {
      return JSON.parse(localStorage.getItem(INVITATIONS_KEY) ?? '[]') as Invitation[];
    } catch {
      return [];
    }
  }

  private writeInvitations(invitations: Invitation[]): void {
    localStorage.setItem(INVITATIONS_KEY, JSON.stringify(invitations));
    this.emitInvitations();
  }

  private emitInvitations(): void {
    for (const watcher of this.invitationWatchers) watcher();
  }

  private visible(data: Stored): TodoList[] {
    return data.lists.filter((l) => l.members.some((m) => m.uid === DEMO_USER.uid && m.active));
  }

  private read(): Stored {
    try {
      const raw = localStorage.getItem(DATA_KEY);
      if (raw) {
        // Data saved by an earlier version lacks what was added since: everything gets its default.
        const data = JSON.parse(raw) as Stored;
        return {
          lists: data.lists.map((l) => ({
            ...LIST_EXTRAS,
            ...l,
            members: l.members.map((m) => ({ ...m, photo: m.photo ?? '', muted: m.muted ?? false, role: m.role ?? 'edit' })),
          })),
          items: data.items.map((i) => ({ ...ITEM_EXTRAS, ...i, reminders: i.reminders ?? {} })),
        };
      }
    } catch {
      /* fall through to empty */
    }
    return { lists: [], items: [] };
  }

  private update(change: (data: Stored) => Stored): void {
    const next = change(this.read());
    localStorage.setItem(DATA_KEY, JSON.stringify(next));
    this.emit(next);
  }

  private emit(data: Stored): void {
    this.onLists?.(this.visible(data));
    for (const [listId, emit] of this.itemWatchers) emit(data.items.filter((i) => i.listId === listId));
  }
}

const LIST_EXTRAS = { usual: [] as Usual[], nudges: {} as Record<string, number>, stats: {} as TodoList['stats'], joinRole: 'edit' as Role };
const ITEM_EXTRAS = { qty: 1, price: 0, section: '', photo: '', order: 0, urgent: false, rotate: false };

/** One invitation waiting for you in the `?demo` preview. */
function sampleInvitations(): Invitation[] {
  return [
    { id: 'trip_local', listId: 'trip', listName: 'Weekend trip', code: 'WKND2345', from: 'ana', fromName: 'Ana Horvat', fromPhoto: '', to: DEMO_USER.uid, createdAt: Date.now() - 5 * 60000 },
  ];
}

/** Three lists with two made-up friends, for the `?demo` preview. */
function sampleData(): Stored {
  const today = todayStr();
  const start = new Date(`${today}T00:00:00`).getTime();
  // Sample times never lie ahead: early in the day, "today 14:02" becomes yesterday's.
  const at = (hours: number, minutes = 0, daysAgo = 0) => {
    const time = start - daysAgo * 86400000 + hours * 3600000 + minutes * 60000;
    return time > Date.now() ? time - 86400000 : time;
  };
  const me = { uid: DEMO_USER.uid, name: DEMO_USER.name, photo: '', joinedAt: 1, active: true, muted: false, role: 'edit' as Role };
  const ana = { uid: 'ana', name: 'Ana Horvat', photo: '', joinedAt: 2, active: true, muted: false, role: 'edit' as Role };
  const marko = { uid: 'marko', name: 'Marko Novak', photo: '', joinedAt: 3, active: true, muted: false, role: 'edit' as Role };
  const lastMonth = addMonths(today.slice(0, 7), -1);

  const lists: TodoList[] = [
    {
      ...LIST_EXTRAS,
      id: 'shopping',
      name: 'Shopping',
      ownerId: me.uid,
      inviteCode: '4K2PHR7Q',
      createdAt: 1,
      members: [me, ana, marko],
      usual: [
        { name: 'Milk', n: 9 },
        { name: 'Bread', n: 7 },
        { name: 'Bananas', n: 5 },
        { name: 'Yogurt', n: 4 },
        { name: 'Olive oil', n: 2 },
      ],
      stats: { [lastMonth]: { [me.uid]: 14, ana: 11, marko: 6 } },
    },
    { ...LIST_EXTRAS, id: 'house', name: 'House', ownerId: me.uid, inviteCode: '7MWD3KXA', createdAt: 2, members: [me, ana, marko] },
    // Ana's list, which you are not on: she has invited you to it (see sampleInvitations).
    { ...LIST_EXTRAS, id: 'trip', name: 'Weekend trip', ownerId: ana.uid, inviteCode: 'WKND2345', createdAt: 4, members: [ana, marko] },
    {
      ...LIST_EXTRAS,
      id: 'chores',
      name: 'Chores',
      ownerId: me.uid,
      inviteCode: 'Q9RT6BNE',
      createdAt: 3,
      members: [me, ana],
      stats: { [lastMonth]: { [me.uid]: 9, ana: 12 } },
    },
  ];

  const items: Item[] = [];
  const add = (listId: string, text: string, extra: Partial<Item> = {}) => {
    items.push({
      id: `demo-${items.length}`,
      listId,
      text,
      note: '',
      assignee: '',
      due: '',
      repeat: '' as Repeat,
      done: false,
      doneBy: '',
      doneAt: 0,
      addedBy: me.uid,
      createdAt: at(8, items.length),
      reminders: {},
      ...ITEM_EXTRAS,
      ...extra,
    });
  };
  const done = (who: string, hours: number, minutes: number, daysAgo = 0): Partial<Item> => ({
    done: true,
    doneBy: who,
    doneAt: at(hours, minutes, daysAgo),
  });

  add('shopping', 'Milk', { note: '2 L', section: 'dairy', qty: 2, price: 1.19 });
  add('shopping', 'Eggs', { note: '10 pack', section: 'dairy', price: 2.89 });
  add('shopping', 'Bread', { addedBy: ana.uid, section: 'bakery', price: 1.6 });
  add('shopping', 'Coffee beans', { addedBy: marko.uid, createdAt: at(12, 38), section: 'pantry', price: 7.49, urgent: true });
  add('shopping', 'Tomatoes', { note: '1 kg', section: 'produce' });
  add('shopping', 'Dish soap', { addedBy: ana.uid, section: 'household', assignee: ana.uid });
  add('shopping', 'Toilet paper', { ...done(ana.uid, 14, 2), section: 'household', price: 4.99 });
  add('shopping', 'Butter', { ...done(marko.uid, 12, 40), section: 'dairy', price: 2.49 });
  add('shopping', 'Bananas', { ...done(me.uid, 9, 15), section: 'produce', price: 1.35 });

  add('trip', 'Book the cabin', { addedBy: ana.uid });
  add('trip', 'Pack the grill', { addedBy: marko.uid });

  add('house', 'Fix the hallway light', { assignee: marko.uid, due: today, note: 'Needs an E14 bulb' });
  add('house', 'Water the plants', { assignee: ana.uid, repeat: 'weekly', rotate: true });
  add('house', 'Call the plumber', { due: addDays(today, 1), assignee: me.uid });
  add('house', 'Order new door mat', { due: addDays(today, 4) });
  add('house', 'Change the bed sheets', done(ana.uid, 18, 20, 1));
  add('house', 'Clean the windows', done(me.uid, 11, 5, 1));

  add('chores', 'Take out recycling', { assignee: me.uid, due: today });
  add('chores', 'Vacuum the living room', { repeat: 'weekly' });
  add('chores', 'Laundry', done(me.uid, 10, 30, 2));
  add('chores', 'Clean the bathroom', done(ana.uid, 16, 0, 1));

  return { lists, items };
}
