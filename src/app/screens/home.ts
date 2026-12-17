import { Component, computed, inject } from '@angular/core';
import { dateStr, dayLabel, headerDate, remindLabel, repeatLabel, whenLabel } from '../format';
import { count, did, t } from '../i18n';
import type { Item, TodoList } from '../models';
import { Store } from '../store';
import { UiState } from '../ui-state';
import { Avatar } from '../ui/avatar';
import { Icon } from '../ui/icon';
import { Invites } from '../ui/invites';
import { wordsFor } from '../words';

const UP_NEXT = 5;
/** "4 open" on the small list cards, one color per card. */
const TINTS = ['#B8A6FF', '#FF9F5A', '#6FD3FF', '#FF8FB8', '#5EEAD4', '#FFD166'];

@Component({
  selector: 'app-home',
  imports: [Icon, Avatar, Invites],
  host: { class: 'screen' },
  template: `
    <header class="home-head">
      <div>
        <p class="muted-sm">{{ date() }}</p>
        <h1 class="headline">{{ headline()[0] }}<br />{{ headline()[1] }}</h1>
      </div>
      <button type="button" class="me-btn" [attr.aria-label]="t('You')" (click)="ui.go('me')"><app-avatar [person]="me()" [size]="44" /></button>
    </header>

    <app-invites />

    <section class="week" [attr.aria-label]="t('This week')">
      <div class="week-top">
        <span class="faint">{{ t('This week, together') }}</span>
        <b>{{ t('{done} of {total} done', { done: store.week().done, total: store.week().total }) }}</b>
      </div>
      <div class="segbar" aria-hidden="true">
        @for (p of store.week().byPerson; track p.person.uid) {
          <i [style.flex-grow]="p.n" [style.background]="p.person.color"></i>
        }
        @if (store.week().open || !store.week().total) {
          <i [style.flex-grow]="store.week().open || 1" style="background: var(--line)"></i>
        }
      </div>
      <div class="legend">
        @for (p of store.week().byPerson; track p.person.uid) {
          <span><i [style.background]="p.person.color"></i>{{ p.person.short }} {{ p.n }}</span>
        } @empty {
          <span>{{ t('Nothing ticked off yet this week') }}</span>
        }
      </div>
    </section>

    <section class="block">
      <div class="block-head">
        <h2>{{ t('Lists') }}</h2>
        <button type="button" class="link" (click)="ui.newList()">{{ t('New list') }}</button>
      </div>

      @if (cards(); as cards) {
        @if (cards.length) {
          @let first = cards[0];
          <button type="button" class="feature" (click)="ui.openList(first.list.id)">
            <span class="feature-top">
              <span class="feature-name"><app-icon [name]="first.words.icon" [size]="22" [stroke]="2" /><span class="clip">{{ first.list.name }}</span></span>
              <span class="stack">
                @for (p of first.people; track p.uid) {
                  <app-avatar [person]="p" [size]="28" />
                }
              </span>
            </span>
            <span class="feature-bottom">
              <span class="count">{{ first.stats.done }}<i>/{{ first.stats.total }}</i></span>
              <span class="feature-side">
                <span>{{ t('{counted} so far', { counted: first.words.counted }) }}</span>
                <b class="clip">{{ first.last }}</b>
              </span>
            </span>
          </button>

          @if (cards.length > 1) {
            <div class="grid2">
              @for (c of cards.slice(1); track c.list.id; let i = $index) {
                <button type="button" class="card mini" (click)="ui.openList(c.list.id)">
                  <span class="mini-top"><span class="clip">{{ c.list.name }}</span><b [style.color]="tints[i % tints.length]">{{ t('{n} open', { n: c.stats.open }) }}</b></span>
                  <span class="mini-next">{{ c.next }}</span>
                </button>
              }
            </div>
          }
        } @else {
          <div class="card starter">
            <p>{{ t('Start with a list. Add what needs doing, then invite the people who share it with you.') }}</p>
            <div class="pills">
              @for (name of starters; track name) {
                <button type="button" class="btn" (click)="start(t(name))">{{ t(name) }}</button>
              }
            </div>
            <button type="button" class="btn outline" (click)="ui.joinList()"><app-icon name="enter" [size]="18" />{{ t('Join by code') }}</button>
          </div>
        }
      } @else {
        <div class="feature skel"></div>
        <div class="grid2"><div class="card mini skel"></div><div class="card mini skel"></div></div>
      }
    </section>

    @if (cards()?.length) {
      <section class="block tight">
        <h2>{{ t('Up next') }}</h2>
        <div>
          @for (row of upNext(); track row.item.id) {
            <div class="task" [style.view-transition-name]="'h-' + row.item.id">
              <button type="button" class="tick"  [attr.aria-label]="t('Mark {name} as done', { name: row.item.text })" (click)="tick(row.item)"><i></i></button>
              <button type="button" class="task-main" (click)="ui.edit(row.item)">
                <span class="task-title clip">
                  @if (row.item.urgent) {
                    <app-icon name="flag" [size]="14" [stroke]="2.4" class="flag" />
                  }
                  {{ row.item.qty > 1 ? row.item.qty + '× ' : '' }}{{ row.item.text }}
                </span>
                <span class="muted-xs clip">{{ row.meta }}</span>
              </button>
              @if (row.item.assignee) {
                <app-avatar [person]="store.person(row.item.assignee)" [size]="26" />
              }
            </div>
          } @empty {
            <p class="empty">{{ t('Nothing is waiting. Add something with the + button.') }}</p>
          }
        </div>
      </section>
    }
  `,
})
export class Home {
  protected readonly store = inject(Store);
  protected readonly ui = inject(UiState);
  protected readonly t = t;
  protected readonly tints = TINTS;
  protected readonly starters = ['Shopping', 'House', 'Chores'];

  protected readonly date = computed(() => headerDate(this.store.today()));
  protected readonly me = computed(() => this.store.person(this.store.user()?.uid ?? ''));

  /** The day an item is for: its due day, or else the day your reminder for it rings. '' when neither. */
  private day(item: Item): string {
    const at = this.store.reminder(item);
    return item.due || (at ? dateStr(new Date(at)) : '');
  }

  /** Everything still open, the most pressing first: urgent, overdue and today, then dated, repeating, the rest. */
  private readonly open = computed(() => {
    const rank = (i: Item) => (i.urgent ? '/' : this.day(i) ? `0${this.day(i)}` : i.repeat === 'daily' ? '1' : i.repeat ? '2' : '3');
    return this.store
      .allItems()
      .filter((i) => !this.store.isDone(i))
      .sort((a, b) => rank(a).localeCompare(rank(b)) || b.createdAt - a.createdAt);
  });

  /** Always two lines, so the page under it never moves. */
  protected readonly headline = computed<[string, string]>(() => {
    const today = this.store.today();
    const due = this.open().filter((i) => (this.day(i) && this.day(i) <= today) || i.repeat === 'daily').length;
    if (due) return [t('{things} left', { things: count(due, 'thing') }), t('for today')];
    const open = this.open().length;
    if (open) return [t('Nothing due today'), t('{n} open in all', { n: open })];
    return [t('All clear'), t('Nothing to do')];
  });

  protected readonly upNext = computed(() => {
    const today = this.store.today();
    return this.open()
      .slice(0, UP_NEXT)
      .map((item) => {
        const when = item.due ? dayLabel(item.due, today) : repeatLabel(item.repeat);
        const at = this.store.reminder(item);
        const remind = at ? t('rings {when}', { when: remindLabel(at, today) }) : '';
        return { item, meta: [this.store.list(item.listId)?.name, when, remind].filter(Boolean).join(' · ') };
      });
  });

  protected readonly cards = computed(() => this.store.lists()?.map((list) => this.card(list)) ?? null);

  protected tick(item: Item): void {
    if (!this.store.canAdd(item.listId)) return this.ui.cannot(item.listId);
    this.ui.transition(() => this.store.toggle(item));
  }

  protected start(name: string): void {
    const list = this.store.createList(name);
    if (list) this.ui.openList(list.id);
  }

  private card(list: TodoList) {
    const words = wordsFor(list.name);
    const latest = this.store.activity(list.id, 8).find((e) => e.kind !== 'nudged');
    const person = latest ? this.store.person(latest.who) : null;
    const what = latest && person ? `${person.short} ${did(latest.kind === 'done' ? words.verb : 'added', person.me)} ${latest.text}` : '';
    return {
      list,
      words,
      stats: this.store.stats(list.id),
      people: this.store.membersOf(list).slice(0, 4),
      last: latest ? `${what} · ${whenLabel(latest.at, this.store.today())}` : t('Nothing yet'),
      next: this.store.items(list.id) ? (this.nextUp(list.id) ?? t('All done')) : '',
    };
  }

  private nextUp(listId: string): string | null {
    const next = this.open().find((i) => i.listId === listId);
    return next ? t('Next: {name}', { name: next.text }) : null;
  }
}
