import { Component, ElementRef, computed, inject, signal } from '@angular/core';
import { NOTIFY_URL } from '../build-info';
import { dayLabel, minutesLabel, money, remindLabel, repeatLabel, whenLabel } from '../format';
import { count, t } from '../i18n';
import type { Item } from '../models';
import { parseLines } from '../parse';
import { SECTIONS, sectionName } from '../sections';
import { Store, pos } from '../store';
import { UiState } from '../ui-state';
import { Avatar } from '../ui/avatar';
import { Icon } from '../ui/icon';
import { wordsFor } from '../words';

interface Group {
  /** '' when the list is not split into shop sections. */
  section: string;
  name: string;
  items: Item[];
}

/** A row being dragged: how far it has moved, and where it would land. */
interface Drag {
  id: string;
  dy: number;
  /** Where the "it goes here" line is drawn, from the top of the screen. */
  line: number;
  section: string;
  /** The rows it would sit between. */
  before: string | null;
  after: string | null;
}

const HOLD = 380;

/**
 * One list: what is still open on top, what is ticked off below, each tick in the color of the
 * person who did it. Tapping a row ticks it (or puts it back); the pencil opens it for editing;
 * pressing and holding a row lets you drag it to another place.
 */
@Component({
  selector: 'app-list',
  imports: [Icon, Avatar],
  host: { class: 'screen' },
  template: `
    <header class="pagebar">
      <div class="pagebar-main">
        <button type="button" class="backbtn" [attr.aria-label]="t('Back')" (click)="ui.closeList()"><app-icon name="back" [size]="24" [stroke]="2" /></button>
        <!-- On your own list the name is a button: tapping it renames the list. -->
        @if (owner()) {
          <h1 class="clip"><button type="button" class="title-btn clip" [attr.aria-label]="t('{name}. Rename list', { name: list()!.name })" (click)="ui.renameList(list()!)">{{ list()!.name }}</button></h1>
        } @else {
          <h1 class="clip">{{ list()?.name }}</h1>
        }
      </div>
      <div class="pagebar-side">
        <button type="button" class="iconbtn" [attr.aria-label]="t('Notify everybody to check the list')" [disabled]="!list()" (click)="nudge()">
          <app-icon name="megaphone" [size]="22" [stroke]="2" />
        </button>
        <button type="button" class="people-pill" [attr.aria-label]="peopleLabel()" [disabled]="!list()" (click)="ui.openPeople(ui.listId()!)">
          <span class="stack">
            @for (p of people(); track p.uid) {
              <app-avatar [person]="p" [size]="28" />
            }
          </span>
          <app-icon name="plus" [size]="20" [stroke]="2" />
        </button>
      </div>
    </header>

    <section class="summary">
      <p>
        <b>{{ stats().done }}</b> {{ t('of {total} {counted}', { total: stats().total, counted: words().counted }) }}
      </p>
      <div class="segbar" aria-hidden="true">
        @for (p of byPerson(); track p.person.uid) {
          <i [style.flex-grow]="p.n" [style.background]="p.person.color"></i>
        }
        @if (stats().open || !stats().total) {
          <i [style.flex-grow]="stats().open || 1" style="background: var(--line)"></i>
        }
      </div>
      <div class="legend">
        @for (p of byPerson(); track p.person.uid) {
          <span><i [style.background]="p.person.color"></i>{{ p.person.short }} {{ p.n }}</span>
        } @empty {
          <span>{{ stats().total ? t('Nothing ticked off yet') : t('Nothing on this list yet') }}</span>
        }
      </div>
      @if (totals().priced) {
        <p class="totals">
          <span>{{ words().open }} <b>{{ money(totals().open) }}</b></span>
          <span>{{ words().done }} <b>{{ money(totals().done) }}</b></span>
        </p>
      }
    </section>

    @if (loaded()) {
      @if (canAdd() && usual().length) {
        <section class="usual" [style.view-transition-name]="'usual'">
          <h2 class="label">{{ t('Usual') }}</h2>
          <div class="usual-row">
            @for (u of usual(); track u.name) {
              <button type="button" class="chip small" [attr.aria-label]="t('Add {name}', { name: u.name })" (click)="addUsual(u.name)">
                <app-icon name="plus" [size]="14" [stroke]="2.4" />{{ u.name }}
              </button>
            }
          </div>
        </section>
      }

      <section class="items" (contextmenu)="$event.preventDefault()">
        <div class="items-head" [style.view-transition-name]="'head-open'">
          <h2 class="label">{{ words().open }}</h2>
          @if (canAdd()) {
            <button type="button" class="link" (click)="addSeveral()">{{ t('Add several') }}</button>
          }
        </div>
        @for (group of groups(); track group.section) {
          @if (group.section) {
            <h3 class="sec" [attr.data-sec]="group.section" [style.view-transition-name]="'sec-' + group.section">{{ group.name }}</h3>
          }
          @for (item of group.items; track item.id) {
            <div
              class="item"
              [class.dragging]="drag()?.id === item.id"
              [attr.data-id]="item.id"
              [attr.data-section]="group.section"
              [style.view-transition-name]="'i-' + item.id"
              [style.transform]="drag()?.id === item.id ? 'translateY(' + drag()!.dy + 'px)' : null"
              (pointerdown)="press($event, item)"
            >
              <button type="button" class="item-main" [attr.aria-label]="t('Mark {name} as done', { name: item.text })" (click)="toggle(item)">
                <span class="ring"></span>
                <span class="item-text">
                  <span class="item-title clip">
                    @if (item.urgent) {
                      <app-icon name="flag" [size]="14" [stroke]="2.4" class="flag" />
                    }
                    {{ title(item) }}
                  </span>
                  @if (sub(item); as s) {
                    <span class="muted-xs clip">
                      @if (s.remind) {
                        <span class="remind"><app-icon name="bell" [size]="12" [stroke]="2" />{{ s.remind }}</span>
                      }
                      {{ s.note }}
                    </span>
                  }
                </span>
                <span class="item-meta clip">{{ meta(item) }}</span>
              </button>
              @if (item.photo) {
                <button type="button" class="thumb" [attr.aria-label]="t('Show the picture of {name}', { name: item.text })" (click)="ui.photo.set(item.photo)">
                  <img [src]="item.photo" alt="" draggable="false" />
                </button>
              }
              @if (item.assignee || (shared() && canAdd())) {
                <button type="button" class="who" [attr.aria-label]="whoLabel(item)" (click)="claim(item)">
                  @if (item.assignee) {
                    <app-avatar [person]="store.person(item.assignee)" [size]="24" />
                  } @else {
                    <span class="claim"><app-icon name="userplus" [size]="14" [stroke]="2" /></span>
                  }
                </button>
              }
              <!-- The pencil is there for what you may change; with "can add" the other rows keep its space, so they line up. -->
              @if (store.canChange(item)) {
                <button type="button" class="item-edit" [attr.aria-label]="t('Edit {name}', { name: item.text })" (click)="ui.edit(item)"><app-icon name="pencil" [size]="16" /></button>
              } @else if (canAdd()) {
                <span class="item-edit" aria-hidden="true"></span>
              }
            </div>
          }
        } @empty {
          <p class="empty" [style.view-transition-name]="'empty-open'">{{ stats().total ? t('Everything is ticked off.') : canAdd() ? t('Type below to add the first thing.') : t('Nothing on this list yet') }}</p>
        }
      </section>

      @if (done().length) {
        <section class="items">
          <div class="items-head" [style.view-transition-name]="'head-done'">
            <h2 class="label">{{ words().done }}</h2>
            @if (canEdit()) {
              <button type="button" class="link" (click)="clear()">{{ t('Clear') }}</button>
            }
          </div>
          @for (item of done(); track item.id) {
            <div class="item done" [style.view-transition-name]="'i-' + item.id">
              <button type="button" class="item-main" [attr.aria-label]="t('{name}, done. Put back on the list', { name: item.text })" (click)="toggle(item)">
                <app-avatar [person]="store.person(item.doneBy)" [size]="24" />
                <span class="item-text"><span class="item-title clip">{{ title(item) }}</span></span>
                <span class="item-meta clip">{{ doneMeta(item) }}</span>
              </button>
              <!-- The pencil is there for what you may change; with "can add" the other rows keep its space, so they line up. -->
              @if (store.canChange(item)) {
                <button type="button" class="item-edit" [attr.aria-label]="t('Edit {name}', { name: item.text })" (click)="ui.edit(item)"><app-icon name="pencil" [size]="16" /></button>
              } @else if (canAdd()) {
                <span class="item-edit" aria-hidden="true"></span>
              }
            </div>
          }
        </section>
      }

      <!-- Your own list can be renamed and deleted (for everyone); someone else's can be left. Deleting and leaving ask first. -->
      <div class="list-foot" [style.view-transition-name]="'list-foot'">
        @if (owner()) {
          <button type="button" class="link" (click)="ui.renameList(list()!)"><app-icon name="pencil" [size]="16" />{{ t('Rename list') }}</button>
        }
        <button type="button" class="link danger" (click)="ui.removeList(list()!)">
          <app-icon [name]="owner() ? 'trash' : 'logout'" [size]="16" />{{ owner() ? t('Delete list') : t('Leave list') }}
        </button>
      </div>
    } @else {
      <section class="items">
        <div class="items-head"><h2 class="label">{{ words().open }}</h2></div>
        @for (n of [1, 2, 3, 4]; track n) {
          <div class="item"><span class="ring skel"></span></div>
        }
      </section>
    }
    <div class="dropline" [class.show]="!!drag()" [style.top.px]="drag()?.line ?? 0" aria-hidden="true"></div>
  `,
})
export class ListScreen {
  protected readonly store = inject(Store);
  protected readonly ui = inject(UiState);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly t = t;
  protected readonly money = money;

  protected readonly list = computed(() => this.store.list(this.ui.listId()));
  protected readonly words = computed(() => wordsFor(this.list()?.name ?? ''));
  protected readonly loaded = computed(() => !!this.list() && !!this.store.items(this.list()!.id));
  protected readonly people = computed(() => {
    const list = this.list();
    return list ? this.store.membersOf(list).slice(0, 4) : [];
  });
  protected readonly owner = computed(() => this.store.isOwner(this.ui.listId()));
  /** What the list's owner lets you do here (see Role in models.ts). */
  protected readonly canAdd = computed(() => this.store.canAdd(this.ui.listId()));
  protected readonly canEdit = computed(() => this.store.canEdit(this.ui.listId()));
  private readonly memberCount = computed(() => this.list()?.members.filter((m) => m.active).length ?? 0);
  /** True when there is someone else on the list (so "who does it" means something). */
  protected readonly shared = computed(() => this.memberCount() > 1);
  protected readonly peopleLabel = computed(() => t('{people} on this list. Invite more', { people: count(this.memberCount(), 'person') }));
  protected readonly open = computed(() => this.store.openItems(this.ui.listId() ?? ''));
  protected readonly done = computed(() => this.store.doneItems(this.ui.listId() ?? ''));
  protected readonly stats = computed(() => this.store.stats(this.ui.listId() ?? ''));
  protected readonly totals = computed(() => this.store.totals(this.ui.listId() ?? ''));
  protected readonly usual = computed(() => this.store.usualFor(this.ui.listId() ?? ''));

  /**
   * What is still open, as it is shown: a shopping list is split by where things are in the shop
   * (once there is more than one section to show); any other list is one group.
   */
  protected readonly groups = computed<Group[]>(() => {
    const open = this.open();
    if (!open.length) return [];
    const used = new Set(open.map((i) => i.section || 'other'));
    if (!this.words().shopping || used.size < 2) return [{ section: '', name: '', items: open }];
    return SECTIONS.filter((s) => used.has(s)).map((section) => ({
      section,
      name: sectionName(section),
      items: open.filter((i) => (i.section || 'other') === section),
    }));
  });

  /** Who ticked how many, for the colored bar. */
  protected readonly byPerson = computed(() => {
    const counts = new Map<string, number>();
    for (const item of this.done()) counts.set(item.doneBy, (counts.get(item.doneBy) ?? 0) + 1);
    return [...counts].map(([uid, n]) => ({ person: this.store.person(uid), n })).sort((a, b) => b.n - a.n);
  });

  protected readonly drag = signal<Drag | null>(null);
  /** When the last drag ended: the click that follows letting go must not tick the row. */
  private dragEnded = 0;

  /** "2× Milk" when more than one is wanted. */
  protected title(item: Item): string {
    return item.qty > 1 ? `${item.qty}× ${item.text}` : item.text;
  }

  /** The small text on the right of an open row: what it costs, the day it is due or how it repeats, or who added it. */
  protected meta(item: Item): string {
    const when = item.due
      ? dayLabel(item.due, this.store.today())
      : item.repeat
        ? `${repeatLabel(item.repeat)}${item.rotate ? ` · ${t('in turns')}` : ''}`
        : '';
    const price = item.price ? money(item.price * item.qty) : '';
    if (when || price) return [when, price].filter(Boolean).join(' · ');
    const by = this.store.person(item.addedBy);
    return by.me || !item.addedBy ? '' : t('added by {name}', { name: by.short });
  }

  /** The second line of an open row: when your reminder rings, and the note. Null when there is neither. */
  protected sub(item: Item): { remind: string; note: string } | null {
    const at = this.store.reminder(item);
    if (!at && !item.note) return null;
    return { remind: at ? remindLabel(at, this.store.today()) : '', note: item.note };
  }

  protected doneMeta(item: Item): string {
    return `${this.store.person(item.doneBy).short} · ${whenLabel(item.doneAt, this.store.today())}`;
  }

  protected whoLabel(item: Item): string {
    if (!item.assignee) return t('I will do {name}', { name: item.text });
    const person = this.store.person(item.assignee);
    return person.me ? t('You do {name}. Tap to let it go', { name: item.text }) : t('{who} does {name}', { who: person.short, name: item.text });
  }

  /** Rows glide to their new place instead of jumping (see UiState.transition). */
  protected toggle(item: Item): void {
    if (Date.now() - this.dragEnded < 400) return;
    if (!this.canAdd()) return this.ui.cannot(item.listId);
    this.ui.transition(() => this.store.toggle(item));
  }

  /** One tap on the empty circle: "I'll do it". On your own picture: let it go. On someone else's: open it. */
  protected claim(item: Item): void {
    const mine = item.assignee === this.store.user()?.uid;
    if (!this.canAdd()) return this.ui.cannot(item.listId);
    if (item.assignee && !mine) return this.ui.edit(item);
    this.store.claim(item);
    this.ui.showToast(mine ? t('Anyone can do it again') : t('It is yours'));
  }

  protected addUsual(name: string): void {
    const id = this.ui.listId();
    if (id) this.ui.transition(() => this.store.addItem(id, { text: name }));
  }

  protected addSeveral(): void {
    const id = this.ui.listId();
    if (!id) return;
    this.ui.ask({
      title: t('Add several'),
      text: t('One per line, or separated by commas. "2x Milk" adds two.'),
      placeholder: t('Milk\n2x Bread\nEggs'),
      action: t('Add'),
      maxlength: 2000,
      multiline: true,
      run: (text) => {
        const entries = parseLines(text);
        if (!entries.length) return t('Type at least one thing.');
        this.ui.transition(() => this.store.addMany(id, entries));
        this.ui.showToast(t('Added {n} things', { n: entries.length }));
        return undefined;
      },
    });
  }

  /** The megaphone: everyone on the list gets "… notified everybody to check the list." */
  protected nudge(): void {
    const list = this.list();
    if (!list) return;
    if (!this.shared()) return this.ui.showToast(t('You are the only one on this list. Invite someone first.'));
    const wait = this.store.nudge(list.id);
    if (wait) return this.ui.showToast(t('Already sent. You can notify again in {time}.', { time: minutesLabel(Math.ceil(wait / 60)) }));
    this.ui.showToast(NOTIFY_URL ? t('Everybody was notified to check the list') : t('Noted on the list. Phone notifications are not set up yet.'));
  }

  protected clear(): void {
    const id = this.ui.listId();
    const n = this.done().filter((i) => !i.repeat).length;
    if (!id || !n) {
      this.ui.showToast(t('Repeating things stay: they come back by themselves'));
      return;
    }
    this.ui.confirm.set({
      title: t('Clear {items}?', { items: count(n, 'ticked item') }),
      text: t('They are removed from the list for everyone.'),
      action: t('Clear'),
      run: () => this.ui.transition(() => this.store.clearDone(id)),
    });
  }

  // ───────── Dragging a row to another place ─────────

  /**
   * Press and hold a row, then drag. Until the hold time has passed this does nothing, so a quick
   * tap still ticks the row and a swipe still scrolls the page.
   */
  protected press(event: PointerEvent, item: Item): void {
    // Putting things in another order is for people who can edit the list.
    if (!this.canEdit()) return;
    if (event.button !== 0 || this.drag() || (event.target as HTMLElement).closest('.item-edit, .who, .thumb')) return;
    const startY = event.clientY;
    const root = this.host.nativeElement;
    let rows: { id: string; section: string; top: number; bottom: number }[] = [];
    let heads: { section: string; top: number; bottom: number }[] = [];
    let active = false;

    const begin = () => {
      active = true;
      const rect = (el: Element) => el.getBoundingClientRect();
      rows = [...root.querySelectorAll<HTMLElement>('.item[data-id]')]
        .filter((el) => el.dataset['id'] !== item.id)
        .map((el) => ({ id: el.dataset['id']!, section: el.dataset['section'] ?? '', top: rect(el).top, bottom: rect(el).bottom }));
      heads = [...root.querySelectorAll<HTMLElement>('[data-sec]')].map((el) => ({ section: el.dataset['sec']!, top: rect(el).top, bottom: rect(el).bottom }));
      navigator.vibrate?.(12);
      this.drag.set({ id: item.id, dy: 0, ...this.target(startY, item, rows, heads) });
    };
    const timer = setTimeout(begin, HOLD);

    const move = (e: PointerEvent) => {
      if (!active) {
        if (Math.abs(e.clientY - startY) > 8) stop(); // that is a scroll, not a hold
        return;
      }
      this.drag.set({ id: item.id, dy: e.clientY - startY, ...this.target(e.clientY, item, rows, heads) });
    };
    // Once a row is being dragged, the page must not scroll under the finger.
    const hold = (e: TouchEvent) => active && e.cancelable && e.preventDefault();
    const stop = () => {
      clearTimeout(timer);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', stop);
      document.removeEventListener('touchmove', hold);
      this.drag.set(null);
    };
    const up = () => {
      const drag = this.drag();
      stop();
      if (!active || !drag) return;
      this.dragEnded = Date.now();
      this.drop(item, drag);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', stop);
    document.addEventListener('touchmove', hold, { passive: false });
  }

  /** Where a row dragged to height `y` would land: which section, and between which two rows. */
  private target(
    y: number,
    item: Item,
    rows: { id: string; section: string; top: number; bottom: number }[],
    heads: { section: string; top: number; bottom: number }[],
  ): Pick<Drag, 'line' | 'section' | 'before' | 'after'> {
    const head = heads.length ? (heads.filter((h) => h.top <= y).pop() ?? heads[0]) : null;
    const section = head ? head.section : '';
    const near = head ? rows.filter((r) => r.section === section) : rows;
    const index = near.filter((r) => (r.top + r.bottom) / 2 < y).length;
    const line = near[index]?.top ?? near[near.length - 1]?.bottom ?? head?.bottom ?? y;
    return { line, section: head ? section : item.section, before: near[index - 1]?.id ?? null, after: near[index]?.id ?? null };
  }

  private drop(item: Item, drag: Drag): void {
    const open = this.open();
    const byId = new Map(open.map((i) => [i.id, i]));
    const before = drag.before ? byId.get(drag.before) : undefined;
    const after = drag.after ? byId.get(drag.after) : undefined;
    // Let go where it already was: nothing to do.
    const group = this.groups().find((g) => g.items.some((i) => i.id === item.id));
    const at = group?.items.findIndex((i) => i.id === item.id) ?? -1;
    const sameSection = !group?.section || group.section === drag.section;
    if (sameSection && (group?.items[at - 1]?.id ?? null) === drag.before && (group?.items[at + 1]?.id ?? null) === drag.after) return;

    let order = item.order || pos(item);
    if (before && after) order = (pos(before) + pos(after)) / 2;
    else if (before) order = pos(before) + 1024;
    else if (after) order = pos(after) - 1024;
    this.ui.transition(() => {
      // Two neighbours with the very same position leave no room between them: give that part of the list fresh positions.
      if (before && after && !(pos(before) < order && order < pos(after))) {
        const near = open.filter((i) => i.id !== item.id && (!drag.section || (i.section || 'other') === drag.section));
        near.splice(near.findIndex((i) => i.id === after.id), 0, item);
        const base = pos(near[0]) - 1024;
        near.forEach((i, n) => this.store.moveItem(i, base + n * 1024, i.id === item.id ? drag.section : i.section));
      } else {
        this.store.moveItem(item, order, drag.section);
      }
    });
  }
}
