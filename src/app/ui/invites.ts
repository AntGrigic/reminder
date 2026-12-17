import { Component, inject, signal } from '@angular/core';
import { t } from '../i18n';
import type { Invitation, Person } from '../models';
import { Store, stranger } from '../store';
import { UiState } from '../ui-state';
import { Avatar } from './avatar';
import { Icon } from './icon';

/** Invitations to lists that wait for your answer: join or decline. Takes no room when there are none. */
@Component({
  selector: 'app-invites',
  imports: [Icon, Avatar],
  host: { class: 'invitations', '[class.none]': '!store.invitations().length' },
  template: `
    @for (inv of store.invitations(); track inv.id) {
      <div class="card invitation" [style.view-transition-name]="'inv-' + inv.id">
        <app-avatar [person]="from(inv)" [size]="38" />
        <span class="row-text">
          <span class="row-title clip">{{ inv.listName }}</span>
          <span class="muted-xs clip">{{ t('{name} invites you to this list', { name: from(inv).short }) }}</span>
        </span>
        <button type="button" class="member-x" [attr.aria-label]="t('Decline the invitation to {list}', { list: inv.listName })" [disabled]="busy() === inv.id" (click)="decline(inv)">
          <app-icon name="x" [size]="18" [stroke]="2" />
        </button>
        <button type="button" class="btn primary small" [disabled]="busy() === inv.id" (click)="join(inv)">{{ t('Join') }}</button>
      </div>
    }
  `,
})
export class Invites {
  protected readonly store = inject(Store);
  private readonly ui = inject(UiState);
  protected readonly t = t;
  /** The invitation being joined right now (its buttons wait). */
  protected readonly busy = signal('');

  /** Whoever sent it: as they are on a list you share, or else as the invitation describes them. */
  protected from(invitation: Invitation): Person {
    return this.store.people().get(invitation.from) ?? stranger({ uid: invitation.from, name: invitation.fromName, photo: invitation.fromPhoto });
  }

  protected async join(invitation: Invitation): Promise<void> {
    this.busy.set(invitation.id);
    const result = await this.store.accept(invitation);
    this.busy.set('');
    if (!result.listId) return this.ui.showToast(result.error ?? t('That did not work. Try again.'));
    this.ui.openList(result.listId);
    this.ui.showToast(t('You are on the list'));
  }

  protected decline(invitation: Invitation): void {
    this.ui.transition(() => this.store.decline(invitation));
    this.ui.showToast(t('Invitation declined'));
  }
}
