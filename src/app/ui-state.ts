import { ApplicationRef, Injectable, inject, signal } from '@angular/core';
import { showCode } from './format';
import { t } from './i18n';
import type { Item, TodoList } from './models';
import { Store } from './store';

export type Screen = 'home' | 'lists' | 'activity' | 'me' | 'list' | 'people' | 'friends';
export type Direction = 'forward' | 'back' | 'fade';

/** The add / edit sheet. With `edit` it changes that item; otherwise it adds one (to `listId` when given). */
export interface SheetRequest {
  listId?: string;
  edit?: Item;
}

export interface ConfirmRequest {
  title: string;
  text: string;
  action: string;
  run: () => void;
}

/** A small dialog with one text field (name a list, type an invite code). */
export interface PromptRequest {
  title: string;
  text: string;
  placeholder: string;
  action: string;
  value?: string;
  maxlength: number;
  /** Invite codes are typed in capitals. */
  code?: boolean;
  /** A tall field for several lines ("add several"). */
  multiline?: boolean;
  /** Resolves to a message to show under the field, or to nothing when it worked (the dialog closes). */
  run: (text: string) => Promise<string | void> | string | void;
}

const LAST_LIST_KEY = 'rm-last-list';
/** The four tabs of the bottom bar, left to right. */
export const TABS: Screen[] = ['home', 'lists', 'activity', 'me'];
/** Left-to-right order of all screens, used to pick the slide direction. */
const ORDER: Screen[] = ['home', 'lists', 'activity', 'me', 'friends', 'list', 'people'];
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const canTransition = 'startViewTransition' in document;
if (!canTransition) document.documentElement.classList.add('no-vt');

/** Which screen is showing and what is open on top of it. */
@Injectable({ providedIn: 'root' })
export class UiState {
  private readonly store = inject(Store);
  private readonly appRef = inject(ApplicationRef);
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  /** The tab a list was opened from, to go back to. */
  private listFrom: Screen = 'home';
  /** False for a list that was just joined and has not arrived from the server yet. */
  listSeen = false;
  /** The text fields of the prompt dialog and the add sheet (set by those components). */
  promptField: HTMLInputElement | null = null;
  promptArea: HTMLTextAreaElement | null = null;
  sheetField: HTMLInputElement | null = null;

  readonly screen = signal<Screen>('home');
  /** The list shown on the 'list' and 'people' screens. */
  readonly listId = signal<string | null>(null);
  readonly sheet = signal<SheetRequest | null>(null);
  readonly confirm = signal<ConfirmRequest | null>(null);
  readonly prompt = signal<PromptRequest | null>(null);
  readonly toast = signal<string | null>(null);
  /** An item's picture shown large (a data: URL), or null. */
  readonly photo = signal<string | null>(null);
  /** The list the + button adds to: the one used last. */
  readonly lastList = signal<string | null>(localStorage.getItem(LAST_LIST_KEY));

  /**
   * Makes a change to what the screen shows as a short cross-fade (with a small slide for
   * 'forward' / 'back') instead of an instant swap. The browser takes a picture of the old
   * state, the change is rendered, and it blends between the two; nothing is laid out twice,
   * so there is no jump. Where the browser cannot do this, the change is simply applied.
   */
  transition(change: () => void, direction: Direction = 'fade'): void {
    if (!canTransition || reducedMotion.matches) {
      change();
      return;
    }
    const root = document.documentElement;
    root.dataset['vt'] = direction;
    const transition = document.startViewTransition(() => {
      change();
      this.appRef.tick(); // render the new state now, inside the transition
    });
    // A second tap before this one finished cuts the animation short; the change itself still happened.
    transition.ready.catch(() => {});
  }

  go(screen: Screen): void {
    const from = this.screen();
    if (from === screen) return;
    const direction = ORDER.indexOf(screen) > ORDER.indexOf(from) ? 'forward' : 'back';
    this.transition(() => this.screen.set(screen), direction);
  }

  openList(id: string): void {
    const from = this.screen();
    if (TABS.includes(from)) this.listFrom = from;
    this.listSeen = !!this.store.list(id);
    this.rememberList(id);
    this.transition(
      () => {
        this.listId.set(id);
        this.screen.set('list');
      },
      from === 'people' ? 'back' : 'forward',
    );
  }

  openPeople(id: string): void {
    const from = this.screen();
    if (TABS.includes(from)) this.listFrom = from;
    this.listSeen = !!this.store.list(id);
    this.rememberList(id);
    this.transition(() => {
      this.listId.set(id);
      this.screen.set('people');
    }, 'forward');
  }

  /** Leaves the list screens, back to the tab they were opened from. */
  closeList(): void {
    this.go(this.listFrom);
  }

  /**
   * Asks "are you sure?" and then removes a list: for everyone when it is yours, or only from
   * your own lists when it is someone else's (only the person who made a list can delete it).
   */
  removeList(list: TodoList): void {
    const uid = this.store.user()?.uid;
    if (!uid) return;
    const mine = list.ownerId === uid;
    this.confirm.set({
      title: mine ? t('Delete "{list}"?', { list: list.name }) : t('Leave "{list}"?', { list: list.name }),
      text: mine
        ? t('The list and everything on it is removed for everyone. This cannot be undone.')
        : t('It disappears from your lists. The others keep it.'),
      action: mine ? t('Delete') : t('Leave'),
      run: () => {
        // When the list itself (or its people screen) is open, go back to where it was opened from.
        if (this.listId() === list.id && (this.screen() === 'list' || this.screen() === 'people')) this.closeList();
        this.transition(() => (mine ? this.store.deleteList(list.id) : this.store.removeMember(list.id, uid)));
        this.showToast(mine ? t('List deleted') : t('You left the list'));
      },
    });
  }

  /** Says why a tap did nothing, for someone the list's owner lets only look, or only add. */
  cannot(listId: string): void {
    this.showToast(this.store.canAdd(listId) ? t('You can change only what you added yourself.') : t('You can only look at this list.'));
  }

  /** Opens an item for editing, when you may change it. */
  edit(item: Item): void {
    if (this.store.canChange(item)) this.openSheet({ edit: item });
    else this.cannot(item.listId);
  }

  /** Asks for a new name for a list (only its owner can rename it). */
  renameList(list: TodoList): void {
    this.ask({
      title: t('Rename list'),
      text: t('Everyone on the list sees the new name.'),
      placeholder: t('List name'),
      action: t('Save'),
      value: list.name,
      maxlength: 30,
      run: (name) => {
        if (!this.store.renameList(list.id, name)) return t('Type a name first.');
        this.showToast(t('List renamed'));
        return undefined;
      },
    });
  }

  rememberList(id: string): void {
    this.lastList.set(id);
    localStorage.setItem(LAST_LIST_KEY, id);
  }

  /**
   * Opens the dialog with one text field and puts the cursor in it. The dialog is rendered right
   * here, inside the tap, because phones only open the keyboard for focus that comes straight
   * from a tap.
   */
  ask(request: PromptRequest): void {
    this.prompt.set(request);
    this.appRef.tick();
    const field = request.multiline ? this.promptArea : this.promptField;
    field?.focus();
    if (request.value) field?.select();
  }

  /** Opens the add / edit sheet. When adding, the cursor goes straight into "what needs doing". */
  openSheet(request: SheetRequest): void {
    this.sheet.set(request);
    if (request.edit) return;
    this.appRef.tick();
    this.sheetField?.focus();
  }

  /** The + button: add something, or start a list when there is none you can add to. */
  add(listId?: string): void {
    if (!(this.store.lists() ?? []).some((l) => this.store.canAdd(l.id))) this.newList();
    else this.openSheet({ listId });
  }

  newList(suggestion = ''): void {
    this.ask({
      title: t('New list'),
      text: t('Give it a name. You can invite people to it afterwards.'),
      placeholder: t('Shopping, House, Chores…'),
      action: t('Create'),
      value: suggestion,
      maxlength: 30,
      run: (name) => {
        const list = this.store.createList(name);
        if (!list) return t('Type a name first.');
        // With friends saved, a new list opens on its people screen: they are one tap from being invited.
        if (this.store.friends().length) this.openPeople(list.id);
        else this.openList(list.id);
        return undefined;
      },
    });
  }

  joinList(): void {
    this.ask({
      title: t('Join a list'),
      text: t('Type the invite code someone sent you.'),
      placeholder: showCode('ABCD2345'),
      action: t('Join'),
      maxlength: 12,
      code: true,
      run: async (code) => {
        const result = await this.store.join(code);
        if (!result.listId) return result.error ?? t('That did not work. Try again.');
        this.openList(result.listId);
        this.showToast(t('You are on the list'));
        return undefined;
      },
    });
  }

  /** Back to the first screen with nothing open (after signing out). */
  reset(): void {
    this.screen.set('home');
    this.listId.set(null);
    this.sheet.set(null);
    this.prompt.set(null);
    this.confirm.set(null);
    this.photo.set(null);
  }

  showToast(text: string): void {
    clearTimeout(this.toastTimer);
    this.toast.set(text);
    this.toastTimer = setTimeout(() => this.toast.set(null), 2600);
  }

  /** True when nothing half-entered is open (used before reloading for an update). */
  idle(): boolean {
    return !this.sheet() && !this.confirm() && !this.prompt() && !this.photo();
  }

  /** Android back button / gesture. Returns false when there is nothing left to go back to. */
  back(): boolean {
    if (this.photo()) this.photo.set(null);
    else if (this.confirm()) this.confirm.set(null);
    else if (this.prompt()) this.prompt.set(null);
    else if (this.sheet()) this.sheet.set(null);
    else if (this.screen() === 'friends') this.go('me');
    else if (this.screen() === 'people' && this.listId()) this.openList(this.listId()!);
    else if (this.screen() === 'list' || this.screen() === 'people') this.closeList();
    else if (this.screen() !== 'home') this.go('home');
    else return false;
    return true;
  }
}
