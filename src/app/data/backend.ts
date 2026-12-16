import type { AppUser, Item, Member, Repeat, TodoList, Usual } from '../models';

/**
 * Everything the app needs from "somewhere that stores data and knows who is signed in".
 *
 * Layout in Firestore:
 *   lists/{listId}              name, ownerId, inviteCode, createdAt,
 *                               members    { uid: true | false }      who can see the list right now
 *                               memberInfo { uid: { name, photo, joinedAt, muted } } everyone who was ever on it
 *                               usual      [ { name, n } ]            what gets ticked most often
 *                               nudges     { uid: time }              "check the list" presses
 *                               stats      { 'YYYY-MM': { uid: n } }  ticks that are no longer on the list
 *   lists/{listId}/items/{id}   text, note, assignee, due, repeat, done, doneBy, doneAt, addedBy, createdAt,
 *                               reminders { uid: time }, qty, price, section, photo, order, urgent, rotate
 *   invites/{code}              listId, createdBy, createdAt           turns an invite code into a list
 *   users/{uid}                 photo, name, lang, tokens { install: token } your picture, the name you chose, your language, and where to
 *                                                                      send this person's notifications
 */
export interface Backend {
  /** Calls `onUser` with the current user (or null) now, and again whenever it changes. */
  start(onUser: (user: AppUser | null) => void): Promise<void>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;

  /** Live updates for the lists this person is on. Resolves to a function that stops them. */
  watchLists(uid: string, onLists: (lists: TodoList[]) => void, onError: (message: string) => void): Promise<() => void>;
  /** Live updates for one list's items. */
  watchItems(listId: string, onItems: (items: Item[]) => void, onError: (message: string) => void): Promise<() => void>;

  // Writes are fire-and-forget: they apply locally at once and sync when online.
  /** The returned promise resolves once the server has the list (which, offline, is not soon). */
  createList(list: TodoList): Promise<void>;
  /** Merges `patch` (in the stored shape, see above) into the list document. */
  patchList(listId: string, patch: Raw): void;
  /** Swaps the invite code for a new one, so the old one stops working. */
  changeCode(list: TodoList, code: string, uid: string): void;
  deleteList(list: TodoList, itemIds: string[]): void;
  setItem(item: Item): void;
  deleteItems(listId: string, ids: string[]): void;

  /** Joins the list behind an invite code. Resolves to the list's id; rejects when the code is not valid. */
  join(code: string, user: AppUser, photo: string): Promise<string>;

  /** Live updates for this person's own settings (their picture). */
  watchProfile(uid: string, onProfile: (profile: Profile) => void, onError: (message: string) => void): Promise<() => void>;
  /** Merges `patch` into this person's own settings (picture, language, notification tokens). */
  setProfile(uid: string, patch: Raw): void;

  /** Proof of who is signed in, for the notification sender; null when there is none (the local preview). */
  idToken(): Promise<string | null>;

  /** The app is back on screen after a while: make sure the live connection is a fresh one. */
  wake(): void;
}

export interface Profile {
  /** A small data: URL, or '' for none. */
  photo: string;
  /** The name this person chose for themselves, or '' to go by their Google account's name. */
  name: string;
}

/** Longest name a person can give themselves. */
export const MAX_NAME = 30;

export function toProfile(raw: Raw | null | undefined): Profile {
  const name = raw?.['name'];
  return { photo: picture(raw?.['photo']), name: typeof name === 'string' ? name.trim().slice(0, MAX_NAME) : '' };
}

/** Only small embedded pictures are accepted, never an address to load from somewhere else. */
function picture(value: unknown, max = MAX_PHOTO): string {
  return typeof value === 'string' && value.startsWith('data:image/') && value.length <= max ? value : '';
}

/** Largest stored picture, in characters of its data: URL (about 30 KB). */
export const MAX_PHOTO = 40000;
/** Largest picture on an item (about 60 KB). */
export const MAX_ITEM_PHOTO = 80000;
/** How many "usual" things a list remembers. */
export const MAX_USUAL = 30;

export type Raw = Record<string, unknown>;

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const obj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});

/**
 * A stored list → the app's shape. Returns null for a document that is not complete yet (right
 * after joining, only our own membership is known until the server sends the rest).
 */
export function toList(id: string, raw: Raw): TodoList | null {
  const name = str(raw['name']);
  if (!name) return null;
  const active = obj(raw['members']);
  const info = obj(raw['memberInfo']);
  const members: Member[] = Object.keys({ ...info, ...active })
    .map((uid) => {
      const person = obj(info[uid]);
      return {
        uid,
        name: str(person['name'], 'Someone'),
        photo: picture(person['photo']),
        joinedAt: num(person['joinedAt']),
        active: active[uid] === true,
        muted: person['muted'] === true,
      };
    })
    .sort((a, b) => a.joinedAt - b.joinedAt || a.uid.localeCompare(b.uid));
  return {
    id,
    name,
    ownerId: str(raw['ownerId']),
    inviteCode: str(raw['inviteCode']),
    createdAt: num(raw['createdAt']),
    members,
    usual: toUsual(raw['usual']),
    nudges: numbers(raw['nudges']),
    stats: Object.fromEntries(Object.entries(obj(raw['stats'])).map(([month, counts]) => [month, numbers(counts)])),
  };
}

/** Keeps only the entries of a stored map that are numbers. */
function numbers(value: unknown): Record<string, number> {
  return Object.fromEntries(Object.entries(obj(value)).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
}

function toUsual(value: unknown): Usual[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => ({ name: str(obj(entry)['name']).slice(0, 80), n: num(obj(entry)['n']) }))
    .filter((entry) => entry.name && entry.n > 0)
    .slice(0, MAX_USUAL);
}

/** The app's list → what is stored when it is created. */
export function listData(list: TodoList): Raw {
  const members: Raw = {};
  const memberInfo: Raw = {};
  for (const m of list.members) {
    members[m.uid] = m.active;
    memberInfo[m.uid] = { name: m.name, photo: m.photo, joinedAt: m.joinedAt, muted: m.muted };
  }
  return { name: list.name, ownerId: list.ownerId, inviteCode: list.inviteCode, createdAt: list.createdAt, members, memberInfo };
}

/** What a person writes into a list to join it. `via` is the invite code: the server checks it. */
export function joinData(user: AppUser, code: string, photo: string): Raw {
  return {
    members: { [user.uid]: true },
    memberInfo: { [user.uid]: { name: user.name, photo, joinedAt: Date.now(), via: code } },
  };
}

export function inviteData(list: TodoList, uid: string): Raw {
  return { listId: list.id, createdBy: uid, createdAt: Date.now() };
}

const REPEATS: Repeat[] = ['', 'daily', 'weekly', 'monthly'];

export function toItem(listId: string, id: string, raw: Raw): Item {
  const repeat = str(raw['repeat']) as Repeat;
  return {
    id,
    listId,
    text: str(raw['text'], 'Untitled'),
    note: str(raw['note']),
    assignee: str(raw['assignee']),
    due: /^\d{4}-\d{2}-\d{2}$/.test(str(raw['due'])) ? str(raw['due']) : '',
    repeat: REPEATS.includes(repeat) ? repeat : '',
    done: raw['done'] === true,
    doneBy: str(raw['doneBy']),
    doneAt: num(raw['doneAt']),
    addedBy: str(raw['addedBy']),
    createdAt: num(raw['createdAt']),
    reminders: numbers(raw['reminders']),
    qty: Math.min(Math.max(Math.round(num(raw['qty'], 1)), 1), 99),
    price: Math.max(num(raw['price']), 0),
    section: str(raw['section']),
    photo: picture(raw['photo'], MAX_ITEM_PHOTO),
    order: num(raw['order']),
    urgent: raw['urgent'] === true,
    rotate: raw['rotate'] === true,
  };
}

/** Items are stored without their id and list id (both are in the document's path). */
export function itemData(item: Item): Raw {
  const { id: _id, listId: _listId, ...rest } = item;
  return rest;
}

export function describe(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message);
  return String(error ?? 'Unknown error');
}

/** Rejects when `work` takes longer than `ms` (a write made offline never finishes on its own). */
export function within<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

// Shown through t() (see i18n.ts), so these are also the keys of their translations.
export const BAD_CODE = 'That code does not work. Check it, or ask for a new one.';
export const JOIN_OFFLINE = 'Could not reach the server. Check your connection and try again.';
