import { Component, computed, effect, inject, signal } from '@angular/core';
import { t } from '../i18n';
import { UiState } from '../ui-state';

/** An item's picture, large. Tap anywhere to close. Always in the page, so opening it moves nothing. */
@Component({
  selector: 'app-photo-view',
  host: { class: 'overlay center photo-view', '[class.open]': 'open()', '[attr.inert]': "open() ? null : ''" },
  template: `
    <button type="button" class="backdrop" [attr.aria-label]="t('Close')" (click)="ui.photo.set(null)"></button>
    @if (shown(); as src) {
      <img [src]="src" alt="" (click)="ui.photo.set(null)" />
    }
  `,
})
export class PhotoView {
  protected readonly ui = inject(UiState);
  protected readonly t = t;
  protected readonly open = computed(() => !!this.ui.photo());
  /** Keeps the picture while it fades out. */
  protected readonly shown = signal('');

  constructor() {
    effect(() => {
      const photo = this.ui.photo();
      if (photo) this.shown.set(photo);
    });
  }
}
