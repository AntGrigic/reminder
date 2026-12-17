import { Injectable, computed, signal } from '@angular/core';
import { BAD_CODE, JOIN_OFFLINE, MAX_NAME, MAX_USUAL, type Backend, type Raw } from './data/backend';
import { createBackend } from './data/create-backend';
import { keepWatching, settled, type Watch } from './data/retry';
import { cleanCode, firstName, initial, monthKey, newCode, newId, parseDate, periodStart, todayStr, weekStart, CODE_LENGTH } from './format';
import { t } from './i18n';
import type { AppUser, Friend, Invitation, Item, Member, Person, Repeat, Role, TodoList, Usual } from './models';
import type { Entry } from './parse';
import { guessSection } from './sections';
import { isShopping } from './words';

export interface ItemInput {
  text: string;
  note?: string;
  assignee?: string;
  due?: string;
  repeat?: Repeat;
  /** When your phone should ring for this, in milliseconds; 0 for no reminder. */
  remindAt?: number;
  qty?: number;
  price?: number;
  /** Left out, a shopping list guesses it from the name. */
  section?: string;
  photo?: string;
  urgent?: boolean;
  rotate?: boolean;
}

/** Something that happened on a list: who added or ticked what, or asked everyone to look at it. */
export interface Activity {
  id: string;
  at: number;
  who: string;
  kind: 'added' | 'done' | 'nudged';
  listId: string;
  /** The item's name; '' for 'nudged'. */
  text: string;
}

/** Away (app or page in the background) for longer than this, the live connection is refreshed on return. */
const AWAY = 5000;

/** How long one person waits between two "check the list" notifications. */
export const NUDGE_EVERY = 3 * 60 * 1000;

/**
 * Where an open item sits on its list, smallest first. Dragging stores a position (Item.order);
 * until then, things with a day come first (soonest on top), then the rest, newest first.
 */
export function pos(item: Item): number {
  if (item.order) return item.order;
  return item.due ? -4e12 + parseDate(item.due).getTime() / 86400000 : -item.createdAt;
}

export interface ListStats {
  open: number;
  done: number;
  total: number;
}

/** You are always the app's lime; everyone else gets the next color in this order. */
const MY_COLOR = '#D6F24A';
const COLORS = ['#B8A6FF', '#FF9F5A', '#6FD3FF', '#FF8FB8', '#5EEAD4', '#FFD166'];
const nobody = (): Person => ({ uid: '', name: t('Someone'), short: t('Someone'), initial: '?', color: '#7B808A', photo: '', me: false });
const NO_ITEMS: Item[] = [];

/** How someone is shown who is on none of your lists (a friend added by code, the sender of an invitation). */
export function stranger(who: { uid: string; name: string; photo: string }): Person {
  let hash = 0;
  for (const c of who.uid) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const name = who.name || t('Someone');
  return { uid: who.uid, name, short: firstName(name), initial: initial(name), color: COLORS[hash % COLORS.length], photo: who.photo, me: false };
}

/** The signed-in user and their lists, as signals. Screens read from here and call the methods to change things. */
@Injectable({ providedIn: 'root' })
export class Store {
  private backend: Backend | null = null;
  private stopLists: (() => void) | null = null;
  /** The live query for the items of each list. */
  private readonly itemStops = new Map<string, Watch>();
  private stopProfile: (() => void) | null = null;
  /** Lists made on this device a moment ago: done once the server has them (or a few seconds passed). */
  private readonly created = new Map<string, Promise<void>>();
  private hiddenAt = 0;
  /** Per list, the name and picture of yours it was last brought in line with (see syncMe). */
  private readonly synced = new Map<string, string>();
  private watchRun = 0;
  /** An invite code from the address the site was opened with (…/?join=CODE): used once after sign-in. */
  private linkCode = cleanCode(new URLSearchParams(location.search).get('join') ?? '');

  /** 'loading' until we know whether someone is signed in, so the login screen never flashes. */
  readonly auth = signal<'loading' | 'out' | 'in'>('loading');
  readonly user = signal<AppUser | null>(null);
  readonly error = signal<string | null>(null);
  /** Set when a list was joined through a link, so the app can open it. */
  readonly joined = signal<string | null>(null);

  /** null = not loaded yet (screens show placeholders of the same size). Oldest list first. */
  readonly lists = signal<TodoList[] | null>(null);
  private readonly itemMap = signal<ReadonlyMap<string, Item[]>>(new Map());
  readonly today = signal(todayStr());
  /** Called when you invite someone to a list (see push.ts). */
  onInvite: (listId: string, to: string) => void = () => {};

  /** The people you saved under Friends, as stored (see `friends` for how they are shown). */
  private readonly savedFriends = signal<Friend[]>([]);
  /** Your own friend code, '' until it has been made. */
  readonly friendCode = signal('');
  /** Invitations to lists: the ones sent to you, and the ones you sent that are not answered yet. */
  private readonly incoming = signal<Invitation[]>([]);
  private readonly outgoing = signal<Invitation[]>([]);
  private stopInvitations: (() => void)[] = [];

  /** The name you chose under You, or '' to go by your Google account's name. */
  readonly nickname = signal('');
  /** The name others see for you. */
  readonly myName = computed(() => this.nickname() || this.user()?.name || '');

  /** Called when you add or tick something, and when you press "notify everybody" (see push.ts). */
  onChange: (listId: string, kind: 'added' | 'done', text: string) => void = () => {};
  onNudge: (listId: string) => void = () => {};
  /** Your own picture as a small data: URL, or '' for the colored letter. */
  readonly photo = signal('');
  private readonly profileLoaded = signal(false);

  private readonly listMap = computed(() => new Map((this.lists() ?? []).map((l) => [l.id, l])));
  readonly allItems = computed(() => (this.lists() ?? []).flatMap((l) => this.itemMap().get(l.id) ?? NO_ITEMS));
  /** True once every list and what is on it has arrived. */
  readonly loaded = computed(() => {
    const lists = this.lists();
    return !!lists && lists.every((l) => this.itemMap().has(l.id));
  });

  /** Everyone on any of your lists, with the color and the letter or picture they are shown with. */
  readonly people = computed(() => {
    const me = this.user();
    const seen = new Map<string, Member>();
    const photos = new Map<string, string>();
    for (const list of this.lists() ?? []) {
      for (const m of list.members) {
        const known = seen.get(m.uid);
        if (!known || m.joinedAt < known.joinedAt) seen.set(m.uid, m);
        if (m.photo && !photos.has(m.uid)) photos.set(m.uid, m.photo);
      }
    }
    const map = new Map<string, Person>();
    if (me) {
      // Until your own settings have arrived, the picture your lists already carry is shown.
      const photo = this.profileLoaded() ? this.photo() : (photos.get(me.uid) ?? '');
      const name = this.myName();
      map.set(me.uid, { uid: me.uid, name, short: t('You'), initial: initial(name), color: MY_COLOR, photo, me: true });
    }
    [...seen.values()]
      .filter((m) => m.uid !== me?.uid)
      .sort((a, b) => a.joinedAt - b.joinedAt || a.uid.localeCompare(b.uid))
      .forEach((m, i) =>
        map.set(m.uid, {
          uid: m.uid,
          name: m.name,
          short: firstName(m.name),
          initial: initial(m.name),
          color: COLORS[i % COLORS.length],
          photo: photos.get(m.uid) ?? '',
          me: false,
        }),
      );
    return map;
  });

  /** What has been ticked since Monday, per person, next to everything still open. */
  readonly week = computed(() => {
    const since = weekStart(this.today());
    const counts = new Map<string, number>();
    let open = 0;
    for (const item of this.allItems()) {
      if (!this.isDone(item)) open++;
      else if (item.doneAt >= since) counts.set(item.doneBy, (counts.get(item.doneBy) ?? 0) + 1);
    }
    const byPerson = [...counts].map(([uid, n]) => ({ person: this.person(uid), n })).sort((a, b) => b.n - a.n);
    const done = byPerson.reduce((sum, p) => sum + p.n, 0);
    return { byPerson, done, open, total: done + open };
  });

  async start(): Promise<void> {
    document.addEventListener('visibilitychange', () => {
      this.today.set(todayStr());
      if (document.visibilityState === 'hidden') this.hiddenAt = Date.now();
      // Back after more than a few seconds away: the live connection may have died meanwhile.
      else if (this.hiddenAt && Date.now() - this.hiddenAt > AWAY) this.backend?.wake();
    });
    try {
      this.backend = await createBackend();
      await this.backend.start((user) => this.setUser(user));
    } catch (e) {
      this.error.set(message(e));
      this.auth.set('out');
    }
  }

  async signIn(): Promise<void> {
    if (!this.backend) return;
    this.error.set(null);
    try {
      await this.backend.signIn();
    } catch (e) {
      this.error.set(message(e));
    }
  }

  async signOut(): Promise<void> {
    try {
      await this.backend?.signOut();
    } catch (e) {
      this.error.set(message(e));
    }
  }

  // ───────── Reading ─────────

  list(id: string | null): TodoList | undefined {
    return id ? this.listMap().get(id) : undefined;
  }

  /** A list's items; null while they are still loading. */
  items(listId: string): Item[] | null {
    return this.itemMap().get(listId) ?? null;
  }

  person(uid: string): Person {
    return this.people().get(uid) ?? nobody();
  }

  /** The people who are on a list right now. */
  membersOf(list: TodoList): Person[] {
    return list.members.filter((m) => m.active).map((m) => this.person(m.uid));
  }

  // ───────── What you may do on a list (the server checks the same, see firestore.rules) ─────────

  isOwner(listId: string | null): boolean {
    const uid = this.user()?.uid;
    return !!uid && this.list(listId)?.ownerId === uid;
  }

  /** What you may do on a list: everything on your own, otherwise what its owner set. Null when you are not on it. */
  myRole(listId: string | null): Role | null {
    const uid = this.user()?.uid;
    const list = this.list(listId);
    if (!uid || !list) return null;
    if (list.ownerId === uid) return 'edit';
    return list.members.find((m) => m.uid === uid && m.active)?.role ?? null;
  }

  /** Add things and tick them off. */
  canAdd(listId: string | null): boolean {
    const role = this.myRole(listId);
    return role === 'edit' || role === 'add';
  }

  /** Change anything on the list, clear it, put things in another order, invite people. */
  canEdit(listId: string | null): boolean {
    return this.myRole(listId) === 'edit';
  }

  /** Change or delete this one item: with "can edit", or when you added it yourself. */
  canChange(item: Item): boolean {
    return this.canEdit(item.listId) || (this.canAdd(item.listId) && item.addedBy === this.user()?.uid);
  }

  /** When your phone rings for this item, in milliseconds; 0 when you set no reminder (or it has passed). */
  reminder(item: Item): number {
    const at = item.reminders[this.user()?.uid ?? ''] ?? 0;
    return at > Date.now() ? at : 0;
  }

  /** A repeating item counts as open again once a new day / week / month has started. */
  isDone(item: Item): boolean {
    if (!item.done) return false;
    return !item.repeat || item.doneAt >= periodStart(item.repeat, this.today());
  }

  /** Your friends, with their current name and picture where a list you share has them. */
  readonly friends = computed<Person[]>(() => {
    const known = this.people();
    return this.savedFriends().map((f) => known.get(f.uid) ?? stranger(f));
  });

  /** People on your lists who are not in your friends yet: one tap adds them. */
  readonly suggestions = computed<Person[]>(() => {
    const saved = new Set(this.savedFriends().map((f) => f.uid));
    return [...this.people().values()].filter((p) => !p.me && !saved.has(p.uid));
  });

  /** Invitations waiting for your answer, newest first. */
  readonly invitations = computed(() =>
    this.incoming()
      .filter((i) => !this.list(i.listId))
      .sort((a, b) => b.createdAt - a.createdAt),
  );

  /** The people you invited to a list who have not answered yet. */
  invitedTo(listId: string): Set<string> {
    return new Set(
      this.outgoing()
        .filter((i) => i.listId === listId)
        .map((i) => i.to),
    );
  }

  /** Still to do: urgent things first, then in their order (see pos). */
  openItems(listId: string): Item[] {
    return (this.items(listId) ?? [])
      .filter((i) => !this.isDone(i))
      .sort((a, b) => Number(b.urgent) - Number(a.urgent) || pos(a) - pos(b) || b.createdAt - a.createdAt);
  }

  /** Ticked off, most recent first. */
  doneItems(listId: string): Item[] {
    return (this.items(listId) ?? []).filter((i) => this.isDone(i)).sort((a, b) => b.doneAt - a.doneAt);
  }

  stats(listId: string): ListStats {
    const items = this.items(listId) ?? [];
    const done = items.filter((i) => this.isDone(i)).length;
    return { open: items.length - done, done, total: items.length };
  }

  /** What the open and the ticked things cost, for items that have a price. `priced` is false when none has. */
  totals(listId: string): { open: number; done: number; priced: boolean } {
    let open = 0;
    let done = 0;
    let priced = false;
    for (const item of this.items(listId) ?? []) {
      if (!item.price) continue;
      priced = true;
      if (this.isDone(item)) done += item.price * item.qty;
      else open += item.price * item.qty;
    }
    return { open, done, priced };
  }

  /** Things this list gets ticked often that are not on it right now: offered again with one tap. */
  usualFor(listId: string): Usual[] {
    const list = this.list(listId);
    if (!list) return [];
    const open = new Set(this.openItems(listId).map((i) => i.text.toLowerCase()));
    return list.usual.filter((u) => u.n >= 2 && !open.has(u.name.toLowerCase())).slice(0, 8);
  }

  /** How many things each person ticked on a list in a month ('YYYY-MM'), most first. */
  monthly(listId: string, month: string): { person: Person; n: number }[] {
    const list = this.list(listId);
    if (!list) return [];
    // Ticks whose items are gone (cleared, or a repeating item ticked again since) plus the ones still on the list.
    const counts = new Map<string, number>(Object.entries(list.stats[month] ?? {}));
    for (const item of this.items(listId) ?? []) {
      if (item.done && item.doneBy && monthKey(item.doneAt) === month) counts.set(item.doneBy, (counts.get(item.doneBy) ?? 0) + 1);
    }
    for (const m of list.members) if (m.active && !counts.has(m.uid)) counts.set(m.uid, 0);
    return [...counts].map(([uid, n]) => ({ person: this.person(uid), n })).sort((a, b) => b.n - a.n);
  }

  /** The last "check the list" on a list: who pressed it and when. Null when nobody has. */
  lastNudge(list: TodoList): { by: string; at: number } | null {
    let last: { by: string; at: number } | null = null;
    for (const [by, at] of Object.entries(list.nudges)) if (!last || at > last.at) last = { by, at };
    return last;
  }

  /** Who added or ticked what (and who asked everyone to look), newest first. For one list, or for all of them. */
  activity(listId: string | null, limit: number): Activity[] {
    const lists = listId ? [this.list(listId)].filter((l): l is TodoList => !!l) : (this.lists() ?? []);
    const out: Activity[] = [];
    for (const list of lists) {
      for (const item of this.items(list.id) ?? []) {
        const base = { listId: list.id, text: item.text };
        if (item.createdAt && item.addedBy) out.push({ ...base, id: `a-${item.id}`, at: item.createdAt, who: item.addedBy, kind: 'added' });
        if (item.done && item.doneAt && item.doneBy) out.push({ ...base, id: `d-${item.id}`, at: item.doneAt, who: item.doneBy, kind: 'done' });
      }
      for (const [who, at] of Object.entries(list.nudges)) out.push({ id: `n-${list.id}-${who}`, at, who, kind: 'nudged', listId: list.id, text: '' });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, limit);
  }

  // ───────── Lists ─────────

  createList(name: string): TodoList | null {
    const user = this.user();
    const clean = name.trim();
    if (!user || !this.backend || !clean) return null;
    const now = Date.now();
    const list: TodoList = {
      id: newId(),
      name: clean,
      ownerId: user.uid,
      inviteCode: newCode(),
      createdAt: now,
      joinRole: 'edit',
      members: [{ uid: user.uid, name: this.myName(), photo: this.photo(), joinedAt: now, active: true, muted: false, role: 'edit' }],
      usual: [],
      nudges: {},
      stats: {},
    };
    // Shown at once, with no items: the server copy replaces both when it arrives.
    this.lists.update((lists) => [...(lists ?? []), list]);
    this.itemMap.update((map) => new Map(map).set(list.id, []));
    // The server only hands out a list's items once it has the list itself, so asking for them
    // waits for that (see onLists). Noted before the list is sent: the answer can come at once.
    let reached = () => {};
    this.created.set(list.id, new Promise<void>((resolve) => (reached = resolve)));
    void settled(this.backend.createList(list), 5000).then(reached);
    return list;
  }

  /** Only the list's owner can rename it. */
  renameList(id: string, name: string): boolean {
    const clean = name.trim();
    if (!clean || !this.isOwner(id)) return false;
    this.patchList(id, (l) => ({ ...l, name: clean }), { name: clean });
    return true;
  }

  /** The owner decides what someone else on the list may do. */
  setRole(listId: string, uid: string, role: Role): void {
    const list = this.list(listId);
    if (!list || !this.isOwner(listId) || uid === list.ownerId) return;
    this.patchList(
      listId,
      (l) => ({ ...l, members: l.members.map((m) => (m.uid === uid ? { ...m, role } : m)) }),
      { roles: { [uid]: role } },
    );
  }

  /**
   * The owner decides what people who join from now on may do. Everyone who is on the list
   * already keeps what they have: it is written down for each of them in the same step, because
   * people it was never set for go by this value.
   */
  setJoinRole(listId: string, role: Role): void {
    const list = this.list(listId);
    if (!list || !this.isOwner(listId)) return;
    const roles = Object.fromEntries(list.members.filter((m) => m.uid !== list.ownerId).map((m) => [m.uid, m.role]));
    this.patchList(listId, (l) => ({ ...l, joinRole: role }), { joinRole: role, roles });
  }

  /** Switches notifications about changes on this list off or on, for you only. */
  setMuted(listId: string, muted: boolean): void {
    const uid = this.user()?.uid;
    if (!uid) return;
    this.patchList(
      listId,
      (l) => ({ ...l, members: l.members.map((m) => (m.uid === uid ? { ...m, muted } : m)) }),
      { memberInfo: { [uid]: { muted } } },
    );
  }

  /**
   * "Notify everybody": asks everyone on the list to have a look. Returns 0 when it went out, or
   * how many seconds you have to wait before you can press it again.
   */
  nudge(listId: string): number {
    const uid = this.user()?.uid;
    const list = this.list(listId);
    if (!uid || !list) return 0;
    const now = Date.now();
    const wait = NUDGE_EVERY - (now - (list.nudges[uid] ?? 0));
    if (wait > 0) return Math.ceil(wait / 1000);
    this.patchList(listId, (l) => ({ ...l, nudges: { ...l.nudges, [uid]: now } }), { nudges: { [uid]: now } });
    this.onNudge(listId);
    return 0;
  }

  deleteList(id: string): void {
    const list = this.list(id);
    if (!list || !this.isOwner(id)) return;
    const itemIds = (this.items(id) ?? []).map((i) => i.id);
    this.dropList(id);
    this.backend?.deleteList(list, itemIds);
  }

  /** Takes someone off a list (yourself to leave it). Their name stays on what they ticked. */
  removeMember(listId: string, uid: string): void {
    const list = this.list(listId);
    // Yourself (leaving), or anyone when the list is yours.
    if (!list || (uid !== this.user()?.uid && !this.isOwner(listId))) return;
    if (uid === this.user()?.uid) this.dropList(listId);
    else {
      this.lists.update((lists) =>
        (lists ?? []).map((l) =>
          l.id === listId ? { ...l, members: l.members.map((m) => (m.uid === uid ? { ...m, active: false } : m)) } : l,
        ),
      );
    }
    this.backend?.patchList(listId, { members: { [uid]: false } });
  }

  /** Makes a new invite code for a list; the old one stops working. */
  newInviteCode(listId: string): void {
    const list = this.list(listId);
    const uid = this.user()?.uid;
    if (!list || !uid || !this.isOwner(listId)) return;
    const code = newCode();
    this.lists.update((lists) => (lists ?? []).map((l) => (l.id === listId ? { ...l, inviteCode: code } : l)));
    this.backend?.changeCode(list, code, uid);
  }

  /** Joins the list behind an invite code. Resolves to its id, or to a message saying why not. */
  async join(text: string): Promise<{ listId?: string; error?: string }> {
    const user = this.user();
    const code = cleanCode(text);
    if (!user || !this.backend) return { error: t('Sign in first.') };
    if (code.length !== CODE_LENGTH) return { error: t('A code has {n} letters and numbers.', { n: CODE_LENGTH }) };
    const already = (this.lists() ?? []).find((l) => l.inviteCode === code);
    if (already) return { listId: already.id };
    try {
      return { listId: await this.backend.join(code, { ...user, name: this.myName() }, this.photo()) };
    } catch (e) {
      return { error: t(message(e)) };
    }
  }

  // ───────── Items ─────────

  addItem(listId: string, input: ItemInput, at = Date.now()): Item | null {
    const uid = this.user()?.uid;
    const list = this.list(listId);
    const text = input.text.trim();
    if (!uid || !text || !list || !this.canAdd(listId)) return null;
    const item: Item = {
      id: newId(),
      listId,
      text,
      note: (input.note ?? '').trim(),
      assignee: input.assignee ?? '',
      due: input.repeat ? '' : (input.due ?? ''),
      repeat: input.repeat ?? '',
      done: false,
      doneBy: '',
      doneAt: 0,
      addedBy: uid,
      createdAt: at,
      reminders: input.remindAt ? { [uid]: input.remindAt } : {},
      qty: input.qty || 1,
      price: input.price ?? 0,
      section: input.section ?? (isShopping(list.name) ? guessSection(text) : ''),
      photo: input.photo ?? '',
      order: 0,
      urgent: !!input.urgent,
      rotate: !!input.rotate && !!input.repeat,
    };
    this.put(item);
    this.onChange(listId, 'added', text);
    return item;
  }

  /** Adds several things at once, in the order they were typed (the first one ends up on top). */
  addMany(listId: string, entries: Entry[]): number {
    const now = Date.now();
    return entries.filter((entry, i) => this.addItem(listId, entry, now + entries.length - i)).length;
  }

  /** Saves changes to an item. Moving it to another list is a delete there and an add here. */
  updateItem(item: Item, listId: string, input: ItemInput): void {
    const uid = this.user()?.uid;
    const text = input.text.trim();
    if (!uid || !text || !this.canChange(item)) return;
    if (listId !== item.listId && !this.canAdd(listId)) return;
    // Only your own reminder changes; other people's stay as they set them.
    const reminders = { ...item.reminders };
    if (input.remindAt) reminders[uid] = input.remindAt;
    else delete reminders[uid];
    const next: Item = {
      ...item,
      listId,
      text,
      reminders,
      note: (input.note ?? '').trim(),
      assignee: input.assignee ?? '',
      due: input.repeat ? '' : (input.due ?? ''),
      repeat: input.repeat ?? '',
      qty: input.qty || 1,
      price: input.price ?? 0,
      section: input.section ?? item.section,
      photo: input.photo ?? '',
      urgent: !!input.urgent,
      rotate: !!input.rotate && !!input.repeat,
    };
    if (listId !== item.listId) {
      this.remove(item);
      next.order = 0;
      // On a list where you can only add, what you put there counts as added by you.
      if (!this.canEdit(listId)) next.addedBy = uid;
    }
    this.put(next);
  }

  /** Ticks an item off, or puts it back. */
  toggle(item: Item): void {
    const uid = this.user()?.uid;
    const list = this.list(item.listId);
    if (!uid || !list || !this.canAdd(item.listId)) return;
    const rotates = item.rotate && !!item.repeat;
    if (this.isDone(item)) {
      // Taken back: a chore that takes turns goes back to whoever had it.
      const assignee = rotates ? this.turn(list, item.assignee, -1) : item.assignee;
      this.put({ ...item, assignee, done: false, doneBy: '', doneAt: 0 });
      if (!item.repeat) this.bumpUsual(list, item.text, -1);
      return;
    }
    // A repeating item that was ticked in an earlier day / week / month: that tick stays in the month's counts.
    if (item.done) this.archive(item.listId, [item]);
    const assignee = rotates ? this.turn(list, item.assignee || uid, 1) : item.assignee;
    this.put({ ...item, assignee, done: true, doneBy: uid, doneAt: Date.now() });
    if (!item.repeat) this.bumpUsual(list, item.text, 1);
    this.onChange(item.listId, 'done', item.text);
  }

  /** "I'll do it": puts your name on something nobody has taken, or takes it off again. */
  claim(item: Item): void {
    const uid = this.user()?.uid;
    if (!uid || !this.canAdd(item.listId)) return;
    this.put({ ...item, assignee: item.assignee === uid ? '' : uid });
  }

  /** Puts an item at a new place on its list (after dragging it), optionally in another shop section. */
  moveItem(item: Item, order: number, section = item.section): void {
    if (!this.canEdit(item.listId)) return;
    this.put({ ...item, order, section });
  }

  deleteItem(item: Item): void {
    if (!this.canChange(item)) return;
    if (item.done) this.archive(item.listId, [item]);
    this.remove(item);
  }

  /** Removes everything that is ticked off on a list (repeating items stay: they come back). */
  clearDone(listId: string): number {
    const gone = this.doneItems(listId).filter((i) => !i.repeat);
    if (!gone.length || !this.canEdit(listId)) return 0;
    const ids = new Set(gone.map((i) => i.id));
    this.archive(listId, gone);
    this.setItems(listId, (items) => items.filter((i) => !ids.has(i.id)));
    this.backend?.deleteItems(listId, [...ids]);
    return gone.length;
  }

  // ───────── You ─────────

  /** Sets your picture ('' removes it). Everyone on your lists sees it instead of your letter. */
  setPhoto(photo: string): void {
    const uid = this.user()?.uid;
    if (!uid || !this.backend) return;
    this.photo.set(photo);
    this.profileLoaded.set(true);
    this.backend.setProfile(uid, { photo });
    this.syncMe();
    this.saveCard();
  }

  /**
   * Changes the name others see for you, on all your lists. Empty (or the same as your Google
   * account's name) goes back to following the Google account.
   */
  setName(name: string): void {
    const user = this.user();
    if (!user || !this.backend) return;
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);
    const chosen = clean === user.name ? '' : clean;
    this.nickname.set(chosen);
    this.backend.setProfile(user.uid, { name: chosen });
    this.syncMe();
    this.saveCard();
  }

  // ───────── Friends and invitations ─────────

  addFriend(who: { uid: string; name: string; photo: string }): void {
    if (!who.uid || who.uid === this.user()?.uid || this.savedFriends().some((f) => f.uid === who.uid)) return;
    const friend: Friend = { uid: who.uid, name: who.name, photo: who.photo, addedAt: Date.now() };
    this.savedFriends.update((friends) => [...friends, friend]);
    this.saveProfile({ friends: { [friend.uid]: { name: friend.name, photo: friend.photo, addedAt: friend.addedAt } } });
  }

  removeFriend(uid: string): void {
    this.savedFriends.update((friends) => friends.filter((f) => f.uid !== uid));
    this.saveProfile({ friends: { [uid]: null } });
  }

  /** Adds whoever a friend code belongs to. Resolves to what went wrong, or to nothing when it worked. */
  async addFriendByCode(text: string): Promise<string | undefined> {
    const code = cleanCode(text);
    if (code.length !== CODE_LENGTH) return t('A code has {n} letters and numbers.', { n: CODE_LENGTH });
    if (!this.backend || !this.user()) return t('Sign in first.');
    if (code === this.friendCode()) return t('That is your own code.');
    try {
      const card = await this.backend.findCard(code);
      if (!card) return t('Nobody has that friend code. Check it and try again.');
      if (card.uid === this.user()?.uid) return t('That is your own code.');
      if (this.savedFriends().some((f) => f.uid === card.uid)) return t('{name} is already in your friends.', { name: firstName(card.name) });
      this.addFriend(card);
      return undefined;
    } catch {
      return t(JOIN_OFFLINE);
    }
  }

  /** Makes your own friend code the first time it is needed. */
  ensureFriendCode(): void {
    if (!this.user() || !this.profileLoaded() || this.friendCode()) return;
    const code = newCode();
    this.friendCode.set(code);
    this.saveProfile({ friendCode: code });
    this.saveCard();
  }

  /** Invites a friend to a list. They get a notification and can join or decline. */
  invite(listId: string, to: string): void {
    const user = this.user();
    const list = this.list(listId);
    if (!user || !list || !this.backend || !this.canEdit(listId) || this.invitedTo(listId).has(to)) return;
    const invitation: Invitation = {
      id: `${listId}_${to}`,
      listId,
      listName: list.name,
      code: list.inviteCode,
      from: user.uid,
      fromName: this.myName(),
      fromPhoto: this.photo(),
      to,
      createdAt: Date.now(),
    };
    this.outgoing.update((sent) => [...sent, invitation]);
    this.backend.sendInvitation(invitation);
    this.onInvite(listId, to);
  }

  /** Takes back an invitation that has not been answered yet. */
  cancelInvite(listId: string, to: string): void {
    this.dropInvitation(`${listId}_${to}`);
  }

  /** Joins the list you were invited to. */
  async accept(invitation: Invitation): Promise<{ listId?: string; error?: string }> {
    const result = await this.join(invitation.code);
    if (result.listId) this.dropInvitation(invitation.id);
    else if (result.error === t(BAD_CODE)) {
      // The list is gone, or its invite code was replaced since: this invitation cannot work any more.
      this.dropInvitation(invitation.id);
      return { error: t('That invitation no longer works. Ask them to invite you again.') };
    }
    return result;
  }

  decline(invitation: Invitation): void {
    this.dropInvitation(invitation.id);
  }

  private dropInvitation(id: string): void {
    this.incoming.update((all) => all.filter((i) => i.id !== id));
    this.outgoing.update((all) => all.filter((i) => i.id !== id));
    this.backend?.deleteInvitation(id);
  }

  /** Removes invitations that are settled: yours to people who are on the list by now, and ones to lists you are on. */
  private tidyInvitations(): void {
    if (!this.lists()) return;
    for (const sent of this.outgoing()) {
      const list = this.list(sent.listId);
      if (list?.members.some((m) => m.uid === sent.to && m.active)) this.dropInvitation(sent.id);
    }
    for (const got of this.incoming()) if (this.list(got.listId)) this.dropInvitation(got.id);
  }

  /** Keeps the name and picture behind your friend code the same as the ones you have now. */
  private saveCard(): void {
    const user = this.user();
    if (user && this.friendCode()) this.backend?.saveCard(this.friendCode(), { uid: user.uid, name: this.myName(), photo: this.photo() });
  }

  /** Saves something into your own settings (language, where notifications go). */
  saveProfile(patch: Raw): void {
    const uid = this.user()?.uid;
    if (uid) this.backend?.setProfile(uid, patch);
  }

  /** Proof of who you are for the notification sender; null when signed out or in the local preview. */
  async idToken(): Promise<string | null> {
    try {
      return this.user() ? ((await this.backend?.idToken()) ?? null) : null;
    } catch {
      return null;
    }
  }

  // ───────── Internals ─────────

  /** Changes show on screen in the same instant; the stored copy follows. */
  private put(item: Item): void {
    this.setItems(item.listId, (items) => [...items.filter((i) => i.id !== item.id), item]);
    this.backend?.setItem(item);
  }

  private remove(item: Item): void {
    this.setItems(item.listId, (items) => items.filter((i) => i.id !== item.id));
    this.backend?.deleteItems(item.listId, [item.id]);
  }

  /** Changes a list on screen at once and sends `patch` (in the stored shape) after it. */
  private patchList(id: string, change: (list: TodoList) => TodoList, patch: Raw): void {
    this.lists.update((lists) => (lists ?? []).map((l) => (l.id === id ? change(l) : l)));
    this.backend?.patchList(id, patch);
  }

  /** Whose turn it is after (step 1) or before (step -1) this person, among the people on the list now. */
  private turn(list: TodoList, uid: string, step: number): string {
    const members = list.members.filter((m) => m.active);
    if (members.length < 2) return uid;
    const index = members.findIndex((m) => m.uid === uid);
    return members[(Math.max(index, 0) + step + members.length) % members.length].uid;
  }

  /** Counts a tick (or takes one back) for the list's "usual" row. */
  private bumpUsual(list: TodoList, name: string, step: number): void {
    const key = name.trim().toLowerCase();
    let usual = list.usual.map((u) => (u.name.toLowerCase() === key ? { ...u, n: u.n + step } : u));
    // A new one goes in front, so among things ticked equally often the recent ones are kept.
    if (step > 0 && !usual.some((u) => u.name.toLowerCase() === key)) usual.unshift({ name: name.trim(), n: 1 });
    usual = usual
      .filter((u) => u.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, MAX_USUAL);
    this.patchList(list.id, (l) => ({ ...l, usual }), { usual });
  }

  /**
   * Adds the ticks of items that are about to disappear (cleared, deleted, or a repeating item
   * being ticked again) to the list's counts per month, so the monthly summary stays complete.
   */
  private archive(listId: string, items: Item[]): void {
    const list = this.list(listId);
    if (!list) return;
    const patch: Record<string, Record<string, number>> = {};
    for (const item of items) {
      if (!item.done || !item.doneBy || !item.doneAt) continue;
      const month = monthKey(item.doneAt);
      patch[month] ??= {};
      patch[month][item.doneBy] = (patch[month][item.doneBy] ?? list.stats[month]?.[item.doneBy] ?? 0) + 1;
    }
    if (!Object.keys(patch).length) return;
    const stats = { ...list.stats };
    for (const month of Object.keys(patch)) stats[month] = { ...stats[month], ...patch[month] };
    this.patchList(listId, (l) => ({ ...l, stats }), { stats: patch });
  }

  private setItems(listId: string, change: (items: Item[]) => Item[]): void {
    this.itemMap.update((map) => new Map(map).set(listId, change(map.get(listId) ?? [])));
  }

  private dropList(id: string): void {
    this.lists.update((lists) => (lists ?? []).filter((l) => l.id !== id));
  }

  private setUser(user: AppUser | null): void {
    if (this.auth() !== 'loading' && (user?.uid ?? null) === (this.user()?.uid ?? null)) return;
    this.stopLists?.();
    this.stopLists = null;
    for (const watch of this.itemStops.values()) watch.stop();
    this.itemStops.clear();
    this.created.clear();
    this.stopProfile?.();
    this.stopProfile = null;
    for (const stop of this.stopInvitations) stop();
    this.stopInvitations = [];
    this.synced.clear();
    const run = ++this.watchRun;
    this.user.set(user);
    this.lists.set(null);
    this.itemMap.set(new Map());
    this.photo.set('');
    this.nickname.set('');
    this.savedFriends.set([]);
    this.friendCode.set('');
    this.incoming.set([]);
    this.outgoing.set([]);
    this.profileLoaded.set(false);
    this.auth.set(user ? 'in' : 'out');
    const backend = this.backend;
    if (!user || !backend) return;

    // A live query that breaks is started again (see keepWatching), so lists never go stale.
    const current = () => run === this.watchRun;
    const report = (text: string) => this.error.set(text);
    // (The first answer can come before keepWatching has returned, hence the "?.".)
    let lists: Watch | null = null;
    lists = keepWatching(
      (failed) =>
        backend.watchLists(
          user.uid,
          (found) => {
            if (!current()) return;
            lists?.ok();
            this.onLists(run, user, found);
          },
          failed,
        ),
      current,
      report,
    );
    this.stopLists = lists.stop;

    let profile: Watch | null = null;
    profile = keepWatching(
      (failed) =>
        backend.watchProfile(
          user.uid,
          (found) => {
            if (!current()) return;
            profile?.ok();
            this.photo.set(found.photo);
            this.nickname.set(found.name);
            this.savedFriends.set(found.friends);
            this.friendCode.set(found.friendCode);
            this.profileLoaded.set(true);
            this.syncMe();
          },
          failed,
        ),
      current,
      report,
    );
    this.stopProfile = profile.stop;

    // Invitations to lists: the ones waiting for you, and the ones you sent.
    for (const side of ['to', 'from'] as const) {
      let watch: Watch | null = null;
      watch = keepWatching(
        (failed) =>
          backend.watchInvitations(
            user.uid,
            side,
            (found) => {
              if (!current()) return;
              watch?.ok();
              (side === 'to' ? this.incoming : this.outgoing).set(found);
              this.tidyInvitations();
            },
            failed,
          ),
        current,
        report,
      );
      this.stopInvitations.push(watch.stop);
    }

    if (this.linkCode) {
      const code = this.linkCode;
      this.linkCode = '';
      history.replaceState(null, '', location.pathname);
      void this.join(code).then((result) => {
        if (result.listId) this.joined.set(result.listId);
        else if (result.error) this.error.set(result.error);
      });
    }
  }

  private onLists(run: number, user: AppUser, lists: TodoList[]): void {
    const backend = this.backend;
    if (!backend) return;
    lists.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    this.lists.set(lists);

    const ids = new Set(lists.map((l) => l.id));
    for (const [id, watch] of this.itemStops) {
      if (ids.has(id)) continue;
      watch.stop();
      this.itemStops.delete(id);
      this.created.delete(id);
      this.itemMap.update((map) => {
        const next = new Map(map);
        next.delete(id);
        return next;
      });
    }
    for (const list of lists) {
      if (this.itemStops.has(list.id)) continue;
      const id = list.id;
      // Still wanted while we are on the list. One we just left or that was deleted answers with
      // "no permission": that ends its query quietly, with nothing to report.
      const wanted = () => run === this.watchRun && !!this.list(id) && (!watch || this.itemStops.get(id) === watch);
      let watch: Watch | null = null;
      watch = keepWatching(
        async (failed) => {
          // A list made here a moment ago: asking for its items before the server has the list
          // itself would be refused, so wait for that first.
          await this.created.get(id);
          this.created.delete(id);
          return backend.watchItems(
            id,
            (items) => {
              if (!wanted()) return;
              watch?.ok();
              this.setItems(id, () => items);
            },
            failed,
          );
        },
        wanted,
        (text) => this.error.set(text),
      );
      this.itemStops.set(id, watch);
    }
    this.syncMe();
    this.tidyInvitations();
  }

  /**
   * Keeps what others see for you on every list (your name and your picture) the same as the name
   * and picture you have now.
   *
   * Each list is brought in line once when it is first seen, and again only when your own name or
   * picture changes. It is deliberately NOT done every time the list shows something else: if
   * another device of yours disagrees (for example one still running an older version of the
   * app, which only knows your Google name), the two would overwrite each other without end.
   */
  private syncMe(): void {
    const user = this.user();
    const backend = this.backend;
    // Not before your own settings have loaded: until then the name and picture you chose are not known.
    if (!user || !backend || !this.profileLoaded()) return;
    const name = this.myName();
    const photo = this.photo();
    const wanted = JSON.stringify([name, photo]);
    for (const list of this.lists() ?? []) {
      const mine = list.members.find((m) => m.uid === user.uid);
      if (!mine || this.synced.get(list.id) === wanted) continue;
      this.synced.set(list.id, wanted);
      const patch: Record<string, string> = {};
      if (mine.name !== name) patch['name'] = name;
      if (mine.photo !== photo) patch['photo'] = photo;
      if (Object.keys(patch).length) backend.patchList(list.id, { memberInfo: { [user.uid]: patch } });
    }
  }
}

function message(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
}
