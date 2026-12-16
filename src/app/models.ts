export interface AppUser {
  uid: string;
  name: string;
  email: string;
  photoUrl: string | null;
}

/** Someone on a list. `active` is false after they left or were removed (their name is kept for old ticks). */
export interface Member {
  uid: string;
  name: string;
  /** Their own picture as a small data: URL, or '' for the colored letter. */
  photo: string;
  joinedAt: number;
  active: boolean;
  /** True when they switched off notifications about changes on this list. */
  muted: boolean;
}

/** Something that is bought often on a list, offered again with one tap. */
export interface Usual {
  name: string;
  /** How many times it has been ticked off. */
  n: number;
}

export interface TodoList {
  id: string;
  name: string;
  ownerId: string;
  /** Eight characters; whoever has it can join the list. */
  inviteCode: string;
  createdAt: number;
  /** Everyone who is or was on the list, in the order they joined. */
  members: Member[];
  /** Things ticked off most often, most frequent first. */
  usual: Usual[];
  /** "Check the list!": when each person last pressed the notify button, { uid: time }. */
  nudges: Record<string, number>;
  /** How many things each person ticked per month: { 'YYYY-MM': { uid: count } }. Survives clearing the list. */
  stats: Record<string, Record<string, number>>;
}

/** '' = does not repeat. A repeating item comes back by itself when the next day / week / month starts. */
export type Repeat = '' | 'daily' | 'weekly' | 'monthly';

export interface Item {
  id: string;
  listId: string;
  text: string;
  note: string;
  /** uid of the person it is for, or '' for anyone. */
  assignee: string;
  /** Local YYYY-MM-DD, or '' for no date. */
  due: string;
  repeat: Repeat;
  done: boolean;
  doneBy: string;
  doneAt: number;
  addedBy: string;
  createdAt: number;
  /**
   * When to ring, per person: { uid: time in milliseconds }. Each person sets their own, and their
   * phone shows a notification at that time. A time in the past means "no reminder".
   */
  reminders: Record<string, number>;
  /** How many to get (shopping lists). At least 1. */
  qty: number;
  /** Price of one, in euros; 0 when not filled in. */
  price: number;
  /** Which part of the shop it is in (see sections.ts); '' on lists that are not for shopping. */
  section: string;
  /** A small picture of the exact thing, as a data: URL, or ''. */
  photo: string;
  /** Position set by dragging; 0 = never moved (newest first). Smaller comes first. */
  order: number;
  /** Flagged as urgent: shown first, with a mark. */
  urgent: boolean;
  /** A repeating item that passes to the next person on the list each time it is ticked. */
  rotate: boolean;
}

/** How one person is shown everywhere in the app: a color, and a letter or their own picture. */
export interface Person {
  uid: string;
  /** Full name. */
  name: string;
  /** First name, or "You". */
  short: string;
  initial: string;
  color: string;
  /** A data: URL, or '' when they have no picture. */
  photo: string;
  me: boolean;
}
