import { addDays, addMonths, todayStr } from '../format';
import type { AppUser, Item, Member, Repeat, TodoList, Usual } from '../models';
import { toProfile, type Backend, type Profile, type Raw } from './backend';

interface Stored {
  lists: TodoList[];
  items: Item[];
}

const USER_KEY = 'rm-local-user';
const DATA_KEY = 'rm-local-data';
const PROFILE_KEY = 'rm-local-profile';
const DEMO_USER: AppUser = { uid: 'local', name: 'Local preview', email: 'preview@localhost', photoUrl: null };

/**
 * Browser-only stand-in used by `npm start` (no Firebase, data in localStorage) so the UI can be
 * worked on without a phone. Open with `?demo` to start with a few shared lists.
 * The Android app never uses this: it always talks to Firebase.
 */
export class LocalBackend implements Backend {
  private onUser: (user: AppUser | null) => void = () => {};
  private onLists: ((lists: TodoList[]) => void) | null = null;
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
    });
    const demo = new URLSearchParams(location.search).has('demo');
    if (demo && !localStorage.getItem(DATA_KEY)) localStorage.setItem(DATA_KEY, JSON.stringify(sampleData()));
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

  async watchLists(_uid: string, onLists: (lists: TodoList[]) => void): Promise<() => void> {
    this.onLists = onLists;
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
    this.update((d) => ({
      ...d,
      lists: d.lists.map((list) =>
        list.id !== listId
          ? list
          : {
              ...list,
              name: typeof patch['name'] === 'string' ? patch['name'] : list.name,
              members: list.members.map((m) => ({
                ...m,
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
    this.update((d) => ({ ...d, lists: d.lists.map((l) => (l.id === list.id ? { ...l, inviteCode: code } : l)) }));
  }

  deleteList(list: TodoList): void {
    this.update((d) => ({ lists: d.lists.filter((l) => l.id !== list.id), items: d.items.filter((i) => i.listId !== list.id) }));
  }

  setItem(item: Item): void {
    this.update((d) => ({ ...d, items: [...d.items.filter((i) => i.id !== item.id), item] }));
  }

  deleteItems(_listId: string, ids: string[]): void {
    this.update((d) => ({ ...d, items: d.items.filter((i) => !ids.includes(i.id)) }));
  }

  async join(): Promise<string> {
    throw new Error('Joining with a code works in the real app. This preview has no server.');
  }

  async watchProfile(_uid: string, onProfile: (profile: Profile) => void): Promise<() => void> {
    this.onProfile = onProfile;
    onProfile(this.readProfile());
    return () => (this.onProfile = null);
  }

  setProfile(_uid: string, patch: Raw): void {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...this.readProfile(), ...patch }));
    this.onProfile?.(this.readProfile());
  }

  async idToken(): Promise<string | null> {
    return null;
  }

  wake(): void {}

  private readProfile(): Profile {
    try {
      return toProfile(JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}'));
    } catch {
      return toProfile(null);
    }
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
            members: l.members.map((m) => ({ ...m, photo: m.photo ?? '', muted: m.muted ?? false })),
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

const LIST_EXTRAS = { usual: [] as Usual[], nudges: {} as Record<string, number>, stats: {} as TodoList['stats'] };
const ITEM_EXTRAS = { qty: 1, price: 0, section: '', photo: '', order: 0, urgent: false, rotate: false };

/** Three lists with two made-up friends, for the `?demo` preview. */
function sampleData(): Stored {
  const today = todayStr();
  const start = new Date(`${today}T00:00:00`).getTime();
  // Sample times never lie ahead: early in the day, "today 14:02" becomes yesterday's.
  const at = (hours: number, minutes = 0, daysAgo = 0) => {
    const time = start - daysAgo * 86400000 + hours * 3600000 + minutes * 60000;
    return time > Date.now() ? time - 86400000 : time;
  };
  const me = { uid: DEMO_USER.uid, name: DEMO_USER.name, photo: '', joinedAt: 1, active: true, muted: false };
  const ana = { uid: 'ana', name: 'Ana Horvat', photo: '', joinedAt: 2, active: true, muted: false };
  const marko = { uid: 'marko', name: 'Marko Novak', photo: '', joinedAt: 3, active: true, muted: false };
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
