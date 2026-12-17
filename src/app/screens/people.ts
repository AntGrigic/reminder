import { Component, computed, inject, signal } from '@angular/core';
import { SITE } from '../build-info';
import { addMonths, monthLabel, showCode, whenLabel } from '../format';
import { did, t } from '../i18n';
import { ROLES, type Person, type Role } from '../models';
import { copyText, shareText } from '../share';
import { Store } from '../store';
import { UiState } from '../ui-state';
import { Avatar } from '../ui/avatar';
import { Icon } from '../ui/icon';
import { wordsFor } from '../words';

const LATEST = 8;
/** Shown through t(), so these are also the keys of their translations. */
const ROLE_LABELS: Record<Role, string> = { edit: 'Can edit', add: 'Can add', view: 'Can only look' };

/** Who is on a list, the invite code that lets more people in, who did how much, and what happened lately. */
@Component({
  selector: 'app-people',
  imports: [Icon, Avatar],
  host: { class: 'screen' },
  template: `
    <header class="pagebar">
      <div class="pagebar-main">
        <button type="button" class="backbtn" [attr.aria-label]="t('Back to the list')" (click)="ui.back()"><app-icon name="back" [size]="24" [stroke]="2" /></button>
        <h1 class="clip">{{ list()?.name }}</h1>
      </div>
    </header>

    <!-- Inviting is for the owner and for people who can edit the list. -->
    @if (canEdit()) {
    <section class="invite">
      <div>
        <h2>{{ t('Bring someone in') }}</h2>
        <p>{{ joinText() }}</p>
      </div>
      <div class="code">
        <span>{{ code() }}</span>
        <button type="button" [attr.aria-label]="t('Copy the invite code')" (click)="copy()"><app-icon name="copy" [size]="20" [stroke]="2" /></button>
      </div>
      <button type="button" class="btn" (click)="share()"><app-icon name="share" [size]="18" [stroke]="2" />{{ t('Share invite') }}</button>
      <!-- Only the owner can swap the code; the line keeps its height for everyone else. -->
      <div class="invite-foot">
        @if (owner()) {
          <button type="button" (click)="newCode()">{{ t('Make a new code') }}</button>
        }
      </div>
    </section>

    <section class="block tight">
      <div class="items-head">
        <h2 class="label">{{ t('Invite friends') }}</h2>
        <button type="button" class="link" (click)="ui.go('friends')">{{ t('Friends') }}</button>
      </div>
      <div>
        @for (f of invitable(); track f.person.uid) {
          <div class="member">
            <app-avatar [person]="f.person" [size]="34" />
            <span class="member-name clip">{{ f.person.name }}</span>
            <!-- One button in the same place either way, so inviting moves nothing. -->
            @if (f.invited) {
              <button type="button" class="link quiet" [attr.aria-label]="t('{name} is invited. Take the invitation back', { name: f.person.short })" (click)="takeBack(f.person)">
                <app-icon name="check" [size]="16" [stroke]="2.4" />{{ t('Invited') }}
              </button>
            } @else {
              <button type="button" class="link" [attr.aria-label]="t('Invite {name} to this list', { name: f.person.short })" (click)="invite(f.person)">
                <app-icon name="plus" [size]="16" [stroke]="2.4" />{{ t('Invite') }}
              </button>
            }
          </div>
        } @empty {
          <p class="empty">{{ store.friends().length ? t('All your friends are on this list.') : t('No friends saved yet. Add them under Friends, then invite them here with one tap.') }}</p>
        }
      </div>
    </section>
    }

    <section class="block tight">
      <h2 class="label">{{ t('On this list') }}</h2>
      <div>
        @for (m of members(); track m.person.uid) {
          <div class="member">
            <app-avatar [person]="m.person" [size]="34" />
            <span class="member-name clip">{{ m.person.me ? t('You') : m.person.name }}</span>
            <!-- The owner picks what each person can do; everyone else reads it. -->
            @if (owner() && !m.person.me) {
              <label class="role-pick">
                <select [attr.aria-label]="t('What {name} can do', { name: m.person.short })" (change)="setRole(m.person, $event)">
                  @for (r of roles; track r.value) {
                    <option [value]="r.value" [selected]="m.role === r.value">{{ t(r.label) }}</option>
                  }
                </select>
                <app-icon name="down" [size]="14" [stroke]="2.4" />
              </label>
              <button type="button" class="member-x" [attr.aria-label]="t('Take {name} off the list', { name: m.person.short })" (click)="remove(m.person)">
                <app-icon name="x" [size]="16" [stroke]="2" />
              </button>
            } @else {
              <span class="muted-xs">{{ m.note }}</span>
            }
          </div>
        }
        @if (owner()) {
          <div class="member">
            <span class="member-icon"><app-icon name="userplus" [size]="18" /></span>
            <span class="member-name clip">{{ t('People who join') }}</span>
            <label class="role-pick">
              <select [attr.aria-label]="t('What people who join can do')" (change)="setJoinRole($event)">
                @for (r of roles; track r.value) {
                  <option [value]="r.value" [selected]="list()?.joinRole === r.value">{{ t(r.label) }}</option>
                }
              </select>
              <app-icon name="down" [size]="14" [stroke]="2.4" />
            </label>
            <span class="member-x" aria-hidden="true"></span>
          </div>
        }
      </div>
      @if (owner()) {
        <p class="muted-xs roles-help">{{ t('Can edit: everything, except deleting or renaming the list. Can add: adds things and ticks them off, and changes only what they added. Can only look: changes nothing.') }}</p>
      }
    </section>

    <section class="block tight">
      <div class="month-head">
        <h2 class="label">{{ monthName() }}</h2>
        <span>
          <button type="button" class="month-btn" [attr.aria-label]="t('The month before')" (click)="month.set(month() - 1)"><app-icon name="back" [size]="18" [stroke]="2" /></button>
          <button type="button" class="month-btn" [attr.aria-label]="t('The month after')" [disabled]="month() >= 0" (click)="month.set(month() + 1)"><app-icon name="chev" [size]="18" [stroke]="2" /></button>
        </span>
      </div>
      <div>
        @for (row of summary().rows; track row.person.uid) {
          <div class="share-row">
            <app-avatar [person]="row.person" [size]="26" />
            <span class="share-name clip">{{ row.person.short }}</span>
            <span class="share-bar"><i [style.width.%]="row.part" [style.background]="row.person.color"></i></span>
            <b>{{ row.n }}</b>
          </div>
        }
      </div>
      <p class="muted-xs">{{ summary().total ? t('{n} ticked off this month in all.', { n: summary().total }) : t('Nothing was ticked off in this month.') }}</p>
    </section>

    <section class="block tight">
      <h2 class="label">{{ t('Latest') }}</h2>
      <div>
        @for (e of latest(); track e.id) {
          <div class="event">
            <span class="dot" [style.background]="e.color"></span>
            <span class="event-text"><span class="clip"><b>{{ e.who }}</b> {{ e.did }} {{ e.what }}</span></span>
            <span class="muted-xs">{{ e.when }}</span>
          </div>
        } @empty {
          <p class="empty">{{ t('Nothing yet. Added and ticked things show up here.') }}</p>
        }
      </div>
    </section>

    <section class="card list">
      <button type="button" class="row" role="switch" [attr.aria-checked]="!muted()" (click)="toggleMute()">
        <app-icon [name]="muted() ? 'belloff' : 'bell'" [size]="22" />
        <span class="row-text">
          <span class="row-title">{{ t('Notify me about changes') }}</span>
          <span class="muted-xs">{{ t('When someone adds or ticks something here') }}</span>
        </span>
        <span class="switch" [class.on]="!muted()"><i></i></span>
      </button>
      @if (owner()) {
        <button type="button" class="row" (click)="rename()">
          <app-icon name="pencil" [size]="22" />
          <span class="row-title">{{ t('Rename list') }}</span>
        </button>
        <button type="button" class="row danger" (click)="removeList()">
          <app-icon name="trash" [size]="22" />
          <span class="row-title">{{ t('Delete list') }}</span>
        </button>
      } @else {
        <button type="button" class="row danger" (click)="removeList()">
          <app-icon name="logout" [size]="22" />
          <span class="row-title">{{ t('Leave list') }}</span>
        </button>
      }
    </section>
  `,
})
export class People {
  protected readonly store = inject(Store);
  protected readonly ui = inject(UiState);
  protected readonly t = t;

  protected readonly list = computed(() => this.store.list(this.ui.listId()));
  protected readonly owner = computed(() => this.store.isOwner(this.ui.listId()));
  protected readonly canEdit = computed(() => this.store.canEdit(this.ui.listId()));
  protected readonly roles = ROLES.map((value) => ({ value, label: ROLE_LABELS[value] }));
  /** What the invite card says a newcomer can do. */
  protected readonly joinText = computed(() =>
    this.list()?.joinRole === 'view'
      ? t('Anyone with this code can look at this list. What each person can change is set below.')
      : t('Anyone with this code can add things and tick them off. You all see the same list, live.'),
  );
  protected readonly code = computed(() => showCode(this.list()?.inviteCode ?? ''));
  private readonly words = computed(() => wordsFor(this.list()?.name ?? ''));
  protected readonly muted = computed(() => !!this.list()?.members.find((m) => m.uid === this.store.user()?.uid)?.muted);

  /** Friends who are not on this list: they can be invited, or already are and have not answered yet. */
  protected readonly invitable = computed(() => {
    const list = this.list();
    if (!list) return [];
    const on = new Set(list.members.filter((m) => m.active).map((m) => m.uid));
    const invited = this.store.invitedTo(list.id);
    return this.store
      .friends()
      .filter((p) => !on.has(p.uid))
      .map((person) => ({ person, invited: invited.has(person.uid) }));
  });

  /** Which month the summary shows: 0 = this one, -1 = the one before, and so on. */
  protected readonly month = signal(0);
  private readonly monthKey = computed(() => addMonths(this.store.today().slice(0, 7), this.month()));
  protected readonly monthName = computed(() => monthLabel(this.monthKey()));

  /** Who ticked how many things in the month shown, with each bar as a share of the busiest person. */
  protected readonly summary = computed(() => {
    const counts = this.store.monthly(this.ui.listId() ?? '', this.monthKey());
    const most = Math.max(1, ...counts.map((c) => c.n));
    return { total: counts.reduce((sum, c) => sum + c.n, 0), rows: counts.map((c) => ({ ...c, part: (c.n / most) * 100 })) };
  });

  protected readonly members = computed(() => {
    const list = this.list();
    if (!list) return [];
    const ticked = new Map<string, number>();
    for (const item of this.store.doneItems(list.id)) ticked.set(item.doneBy, (ticked.get(item.doneBy) ?? 0) + 1);
    const roleOf = new Map(list.members.map((m) => [m.uid, m.role]));
    return this.store.membersOf(list).map((person) => {
      const role = roleOf.get(person.uid) ?? 'edit';
      const label = person.uid === list.ownerId ? t('Owner') : t(ROLE_LABELS[role]);
      const n = ticked.get(person.uid) ?? 0;
      const counted = this.words().verb === 'bought' ? t('{n} bought', { n }) : t('{n} finished', { n });
      return { person, role, note: n ? `${label} · ${counted}` : label };
    });
  });

  protected readonly latest = computed(() => {
    const today = this.store.today();
    return this.store.activity(this.ui.listId(), LATEST).map((e) => {
      const person = this.store.person(e.who);
      return {
        id: e.id,
        color: person.color,
        who: person.short,
        did: did(e.kind === 'nudged' ? 'nudged' : e.kind === 'done' ? this.words().verb : 'added', person.me),
        what: e.text,
        when: whenLabel(e.at, today),
      };
    });
  });

  protected toggleMute(): void {
    const id = this.ui.listId();
    if (!id) return;
    const muted = !this.muted();
    this.store.setMuted(id, muted);
    this.ui.showToast(muted ? t('Changes on this list no longer notify you. "Check the list" still does.') : t('You are notified about changes on this list'));
  }

  protected async copy(): Promise<void> {
    const copied = await copyText(this.code());
    this.ui.showToast(copied ? t('Code copied') : t('Could not copy. Press and hold the code instead.'));
  }

  protected async share(): Promise<void> {
    const list = this.list();
    if (!list) return;
    const lines = [t('Join my "{list}" list on Reminder. The invite code is {code}', { list: list.name, code: this.code() })];
    // The site opens the list directly; in the Android app the code is typed under Lists, "Join with a code".
    if (SITE) lines.push(`${SITE}/?join=${list.inviteCode}`);
    const result = await shareText(lines.join('\n'), t('Share invite'));
    if (result !== 'shared') this.ui.showToast(result === 'copied' ? t('Invite copied') : t('Could not copy the invite'));
  }

  protected invite(person: Person): void {
    const id = this.ui.listId();
    if (!id) return;
    this.store.invite(id, person.uid);
    this.ui.showToast(t('{name} was invited', { name: person.short }));
  }

  protected takeBack(person: Person): void {
    const id = this.ui.listId();
    if (!id) return;
    this.store.cancelInvite(id, person.uid);
    this.ui.showToast(t('Invitation taken back'));
  }

  protected newCode(): void {
    const id = this.ui.listId();
    if (!id) return;
    this.ui.confirm.set({
      title: t('Make a new code?'),
      text: t('The old code stops working. People who are already on the list stay on it.'),
      action: t('New code'),
      run: () => {
        this.store.newInviteCode(id);
        this.ui.showToast(t('New code is ready'));
      },
    });
  }

  protected remove(person: Person): void {
    const id = this.ui.listId();
    if (!id) return;
    this.ui.confirm.set({
      title: t('Take {name} off the list?', { name: person.short }),
      text: t('They no longer see it. With the invite code they could join again, so make a new code if that matters.'),
      action: t('Remove'),
      run: () => this.ui.transition(() => this.store.removeMember(id, person.uid)),
    });
  }

  protected rename(): void {
    const list = this.list();
    if (list) this.ui.renameList(list);
  }

  protected setRole(person: Person, event: Event): void {
    const id = this.ui.listId();
    const role = (event.target as HTMLSelectElement).value as Role;
    if (!id || !ROLES.includes(role)) return;
    this.store.setRole(id, person.uid, role);
    this.ui.showToast(`${person.short}: ${t(ROLE_LABELS[role]).toLowerCase()}`);
  }

  protected setJoinRole(event: Event): void {
    const id = this.ui.listId();
    const role = (event.target as HTMLSelectElement).value as Role;
    if (!id || !ROLES.includes(role)) return;
    this.store.setJoinRole(id, role);
    this.ui.showToast(t('People who join from now on: {role}', { role: t(ROLE_LABELS[role]).toLowerCase() }));
  }

  /** Delete (your own list) or leave (someone else's), after an "are you sure?". */
  protected removeList(): void {
    const list = this.list();
    if (list) this.ui.removeList(list);
  }
}
