import { Component, computed, inject } from '@angular/core';
import { t } from '../i18n';
import { Store } from '../store';
import { UiState } from '../ui-state';
import { Avatar } from '../ui/avatar';
import { Icon } from '../ui/icon';
import { wordsFor } from '../words';

@Component({
  selector: 'app-lists',
  imports: [Icon, Avatar],
  host: { class: 'screen' },
  template: `
    <header class="pagebar"><h1>{{ t('Lists') }}</h1></header>

    <div class="stackcol">
      @if (rows(); as rows) {
        @for (r of rows; track r.list.id) {
          <button type="button" class="card listrow" (click)="ui.openList(r.list.id)">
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
          people: this.store.membersOf(list).slice(0, 3),
          summary: stats.total ? t('{open} open · {done} done', { open: stats.open, done: stats.done }) : t('Nothing on it yet'),
        };
      }) ?? null,
  );
}
