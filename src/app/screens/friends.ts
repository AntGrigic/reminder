import { Component, computed, effect, inject } from '@angular/core';
import { showCode } from '../format';
import { t } from '../i18n';
import type { Person } from '../models';
import { copyText, shareText } from '../share';
import { Store } from '../store';
import { UiState } from '../ui-state';
import { Avatar } from '../ui/avatar';
import { Icon } from '../ui/icon';

/**
 * Your friends: the people a list can be shared with in one tap (on a list's people screen).
 * Someone becomes a friend by their friend code, or with one tap when you already share a list.
 */
@Component({
  selector: 'app-friends',
  imports: [Icon, Avatar],
  host: { class: 'screen' },
  template: `
    <header class="pagebar">
      <div class="pagebar-main">
        <button type="button" class="backbtn" [attr.aria-label]="t('Back')" (click)="ui.back()"><app-icon name="back" [size]="24" [stroke]="2" /></button>
        <h1 class="clip">{{ t('Friends') }}</h1>
      </div>
    </header>

    <section class="invite">
      <div>
        <h2>{{ t('Your friend code') }}</h2>
        <p>{{ t('Give it to someone and they can add you to their friends. Friends can invite each other to lists with one tap.') }}</p>
      </div>
      <div class="code">
        <span>{{ code() }}</span>
        <button type="button" [attr.aria-label]="t('Copy your friend code')" [disabled]="!store.friendCode()" (click)="copy()"><app-icon name="copy" [size]="20" [stroke]="2" /></button>
      </div>
      <div class="pair">
        <button type="button" class="btn" [disabled]="!store.friendCode()" (click)="share()"><app-icon name="share" [size]="18" [stroke]="2" />{{ t('Share') }}</button>
        <button type="button" class="btn primary" (click)="add()"><app-icon name="userplus" [size]="18" [stroke]="2" />{{ t('Add by code') }}</button>
      </div>
    </section>

    <section class="block tight">
      <h2 class="label">{{ t('Your friends') }}</h2>
      <div>
        @for (p of store.friends(); track p.uid) {
          <div class="member" [style.view-transition-name]="'f-' + p.uid">
            <app-avatar [person]="p" [size]="34" />
            <span class="member-name clip">{{ p.name }}</span>
            <button type="button" class="member-x" [attr.aria-label]="t('Remove {name} from your friends', { name: p.short })" (click)="remove(p)">
              <app-icon name="x" [size]="16" [stroke]="2" />
            </button>
          </div>
        } @empty {
          <p class="empty">{{ t('Nobody yet. Add someone by their code, or from the people on your lists below.') }}</p>
        }
      </div>
    </section>

    @if (store.suggestions().length) {
      <section class="block tight" [style.view-transition-name]="'f-suggest'">
        <h2 class="label">{{ t('On your lists') }}</h2>
        <div>
          @for (p of store.suggestions(); track p.uid) {
            <div class="member" [style.view-transition-name]="'f-' + p.uid">
              <app-avatar [person]="p" [size]="34" />
              <span class="member-name clip">{{ p.name }}</span>
              <button type="button" class="link" [attr.aria-label]="t('Add {name} to your friends', { name: p.short })" (click)="addPerson(p)">
                <app-icon name="plus" [size]="16" [stroke]="2.4" />{{ t('Add') }}
              </button>
            </div>
          }
        </div>
      </section>
    }
  `,
})
export class Friends {
  protected readonly store = inject(Store);
  protected readonly ui = inject(UiState);
  protected readonly t = t;
  /** The code keeps its place while it is being made, so nothing moves when it arrives. */
  protected readonly code = computed(() => showCode(this.store.friendCode()) || '····-····');

  constructor() {
    // The first visit makes your friend code (once your settings have loaded).
    effect(() => this.store.ensureFriendCode());
  }

  protected async copy(): Promise<void> {
    this.ui.showToast((await copyText(this.code())) ? t('Code copied') : t('Could not copy. Press and hold the code instead.'));
  }

  protected async share(): Promise<void> {
    const text = t('Add me as a friend on Reminder. My friend code is {code}', { code: this.code() });
    const result = await shareText(text, t('Share'));
    if (result !== 'shared') this.ui.showToast(result === 'copied' ? t('Copied') : t('Could not copy. Press and hold the code instead.'));
  }

  protected add(): void {
    this.ui.ask({
      title: t('Add a friend'),
      text: t('Type the friend code they gave you.'),
      placeholder: showCode('ABCD2345'),
      action: t('Add'),
      maxlength: 9,
      code: true,
      run: async (code) => {
        const problem = await this.store.addFriendByCode(code);
        if (problem) return problem;
        this.ui.showToast(t('Added to your friends'));
        return undefined;
      },
    });
  }

  protected addPerson(person: Person): void {
    this.ui.transition(() => this.store.addFriend(person));
    this.ui.showToast(t('{name} is in your friends', { name: person.short }));
  }

  protected remove(person: Person): void {
    this.ui.transition(() => this.store.removeFriend(person.uid));
    this.ui.showToast(t('{name} was removed from your friends', { name: person.short }));
  }
}
