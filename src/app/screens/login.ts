import { Component, inject, signal } from '@angular/core';
import { t } from '../i18n';
import { Store } from '../store';

@Component({
  selector: 'app-login',
  host: { class: 'login' },
  template: `
    <div class="login-main">
      <img src="icon.png" width="96" height="96" alt="" />
      <h1>Reminder</h1>
      <p>{{ t('Shared lists, so nothing gets forgotten.') }}</p>
    </div>
    <div class="login-foot">
      <button type="button" class="btn primary big" [disabled]="busy()" (click)="signIn()">
        {{ busy() ? t('Signing in…') : t('Continue with Google') }}
      </button>
      <p class="login-error" role="alert">{{ store.error() }}</p>
    </div>
  `,
})
export class Login {
  protected readonly store = inject(Store);
  protected readonly t = t;
  protected readonly busy = signal(false);

  protected async signIn(): Promise<void> {
    this.busy.set(true);
    await this.store.signIn();
    this.busy.set(false);
  }
}
