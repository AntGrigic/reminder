import { Component, computed, effect, inject, signal } from '@angular/core';
import { t } from '../i18n';
import { UiState, type ConfirmRequest } from '../ui-state';

const EMPTY: ConfirmRequest = { title: '', text: '', action: '', run: () => {} };

@Component({
  selector: 'app-confirm-dialog',
  host: { class: 'overlay center', '[class.open]': 'open()', '[attr.inert]': "open() ? null : ''" },
  template: `
    <div class="backdrop" (click)="cancel()"></div>
    <div class="modal" role="alertdialog" aria-modal="true" [attr.aria-label]="view().title">
      <h2>{{ view().title }}</h2>
      <p>{{ view().text }}</p>
      <div class="modal-actions">
        <button type="button" class="btn" (click)="cancel()">{{ t('Cancel') }}</button>
        <button type="button" class="btn danger" (click)="accept()">{{ view().action }}</button>
      </div>
    </div>
  `,
})
export class ConfirmDialog {
  private readonly ui = inject(UiState);
  protected readonly t = t;
  protected readonly open = computed(() => !!this.ui.confirm());
  /** Keeps showing the last question while the dialog fades out. */
  protected readonly view = signal<ConfirmRequest>(EMPTY);

  constructor() {
    effect(() => {
      const request = this.ui.confirm();
      if (request) this.view.set(request);
    });
  }

  protected cancel(): void {
    this.ui.confirm.set(null);
  }

  protected accept(): void {
    const request = this.ui.confirm();
    this.ui.confirm.set(null);
    request?.run();
  }
}
