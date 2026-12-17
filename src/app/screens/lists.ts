import { Component, computed, inject } from '@angular/core';
import { t } from '../i18n';
import { Store } from '../store';
import { UiState } from '../ui-state';
import { Avatar } from '../ui/avatar';
import { Icon } from '../ui/icon';
import { Invites } from '../ui/invites';
import { wordsFor } from '../words';

@Component({
  selector: 'app-lists',
  imports: [Icon, Avatar, Invites],
  host: { class: 'screen' },
  template: `
    <header class="pagebar"><h1>{{ t('Lists') }}</h1></header>

    <app-invites />

    <div class="stackcol">
      @if (rows(); as rows) {
        @for (r of rows; track r.list.id) {
          <div class="card listrow" [style.view-transition-name]="'l-' + r.list.id">
            <button type="button" class="listrow-main" (click)="ui.openList(r.list.id)">
              <span class="tile"><app-icon [name]="r.icon" [size]="22" [stroke]="2" /></span>
              <span class="row-text">
                <span class="listrow-name clip">{{ r.list.name }}</span>
                <span class="muted-xs clip">{{ r.summary }}</span>
              </span>
              <span class="stack">
                @for (p of r.people; track p.uid) {
                  <app-avatar [person]="p" [size]="28" />
                }
              </span>
            </button>
            <!-- Your own list: delete it. Someone else's: leave it. Both ask first. -->
            <button
              type="button"
              class="listrow-x"
              [attr.aria-label]="r.mine ? t('Delete {name}', { name: r.list.name }) : t('Leave {name}', { name: r.list.name })"
              (click)="ui.removeList(r.list)"
            >
              <app-icon [name]="r.mine ? 'trash' : 'logout'" [size]="18" />
            </button>
          </div>
        } @empty {
          <p class="empty tall">{{ t("No lists yet. Make one, or join someone's with their invite code.") }}</p>
        }
      } @else {
        @for (n of [1, 2, 3]; track n) {
          <div class="card listrow skel"></div>
        }
      }
    </div>

    <div class="pair">
      <button type="button" class="btn primary" (click)="ui.newList()"><app-icon name="plus" [size]="18" [stroke]="2.4" />{{ t('New list') }}</button>
      <button type="button" class="btn outline" (click)="ui.joinList()"><app-icon name="enter" [size]="18" />{{ t('Join by code') }}</button>
    </div>
  `,
})
export class Lists {
  protected readonly store = inject(Store);
  protected readonly ui = inject(UiState);
  protected readonly t = t;

  protected readonly rows = computed(
    () =>
      this.store.lists()?.map((list) => {
        const stats = this.store.stats(list.id);
        return {
          list,
          icon: wordsFor(list.name).icon,
          mine: list.ownerId === this.store.user()?.uid,
          people: this.store.membersOf(list).slice(0, 3),
          summary: stats.total ? t('{open} open · {done} done', { open: stats.open, done: stats.done }) : t('Nothing on it yet'),
        };
      }) ?? null,
  );
}
