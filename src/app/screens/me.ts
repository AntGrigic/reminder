import { Component, computed, inject, signal } from '@angular/core';
import { VERSION } from '../build-info';
import { LANGS, lang, setLang, t } from '../i18n';
import { toAvatar } from '../photo';
import { Push } from '../push';
import { Store } from '../store';
import { UiState } from '../ui-state';
import { Avatar } from '../ui/avatar';
import { Icon } from '../ui/icon';

@Component({
  selector: 'app-me',
  imports: [Icon, Avatar],
  host: { class: 'screen' },
  template: `
    <header class="pagebar"><h1>{{ t('You') }}</h1></header>

    <section class="card profile">
      <div class="account">
        <app-avatar [person]="me()" [size]="56" />
        <span class="row-text">
          <span class="row-title clip">{{ store.myName() }}</span>
          <span class="muted-xs clip">{{ store.user()?.email }}</span>
        </span>
        <button type="button" class="account-edit" [attr.aria-label]="t('Change your name')" (click)="rename()"><app-icon name="pencil" [size]="18" /></button>
      </div>
      <!-- Both buttons are always there (Remove just dims), so choosing a picture moves nothing. -->
      <div class="pair">
        <button type="button" class="btn" [disabled]="busy()" (click)="picker.click()"><app-icon name="image" [size]="18" />{{ t('Choose picture') }}</button>
        <button type="button" class="btn outline" [disabled]="busy() || !me().photo" (click)="removePhoto()">{{ t('Remove') }}</button>
      </div>
      <input #picker type="file" accept="image/*" hidden (change)="pick(picker)" />
      <p class="muted-xs">{{ t('Your picture replaces your letter for everyone on your lists.') }}</p>
    </section>

    <section class="card profile">
      <div class="setting-head"><app-icon name="globe" [size]="22" /><span class="row-title">{{ t('Language') }}</span></div>
      <div class="tabs two">
        @for (l of langs; track l.value) {
          <button type="button" [class.on]="lang() === l.value" [attr.aria-pressed]="lang() === l.value" (click)="setLang(l.value)">{{ l.label }}</button>
        }
      </div>
    </section>

    <section class="card list">
      @if (push.available) {
        <button type="button" class="row" (click)="notifications()">
          <app-icon [name]="push.allowed() === false ? 'belloff' : 'bell'" [size]="22" />
          <span class="row-text">
            <span class="row-title">{{ t('Notifications') }}</span>
            <span class="muted-xs">{{ push.allowed() === false ? t('Off. Tap to turn them on') : t('On: when others add, tick, or ask you to check a list') }}</span>
          </span>
        </button>
      }
      <button type="button" class="row" (click)="ui.go('friends')">
        <app-icon name="users" [size]="22" />
        <span class="row-text"><span class="row-title">{{ t('Friends') }}</span><span class="muted-xs">{{ t('People you invite to lists with one tap') }}</span></span>
        <app-icon name="chev" [size]="16" [stroke]="2" class="faint" />
      </button>
      <button type="button" class="row" (click)="ui.joinList()">
        <app-icon name="enter" [size]="22" />
        <span class="row-text"><span class="row-title">{{ t('Join a list') }}</span><span class="muted-xs">{{ t('With an invite code someone sent you') }}</span></span>
        <app-icon name="chev" [size]="16" [stroke]="2" class="faint" />
      </button>
      <button type="button" class="row" (click)="ui.newList()">
        <app-icon name="plus" [size]="22" />
        <span class="row-title">{{ t('New list') }}</span>
        <app-icon name="chev" [size]="16" [stroke]="2" class="faint" />
      </button>
    </section>

    <section class="card list">
      <button type="button" class="row danger" (click)="signOut()">
        <app-icon name="logout" [size]="22" />
        <span class="row-title">{{ t('Sign out') }}</span>
      </button>
    </section>

    <p class="version">{{ t('Version {version}', { version: version }) }}</p>
  `,
})
export class Me {
  protected readonly store = inject(Store);
  protected readonly ui = inject(UiState);
  protected readonly push = inject(Push);
  protected readonly t = t;
  protected readonly lang = lang;
  protected readonly setLang = setLang;
  protected readonly langs = LANGS;
  protected readonly version = VERSION;
  protected readonly me = computed(() => this.store.person(this.store.user()?.uid ?? ''));

  protected readonly busy = signal(false);

  protected async pick(picker: HTMLInputElement): Promise<void> {
    const file = picker.files?.[0];
    picker.value = ''; // so the same picture can be picked again later
    if (!file) return;
    this.busy.set(true);
    try {
      this.store.setPhoto(await toAvatar(file));
      this.ui.showToast(t('Picture saved'));
    } catch (e) {
      this.ui.showToast(e instanceof Error ? e.message : t('Could not use that picture'));
    } finally {
      this.busy.set(false);
    }
  }

  protected rename(): void {
    const user = this.store.user();
    if (!user) return;
    this.ui.ask({
      title: t('Your name'),
      text: t('This is how others see you on your lists. Leave it empty to use the name of your Google account.'),
      placeholder: user.name,
      action: t('Save'),
      value: this.store.myName(),
      maxlength: 30,
      run: (name) => {
        this.store.setName(name);
        this.ui.showToast(t('Name saved'));
        return undefined;
      },
    });
  }

  protected removePhoto(): void {
    this.store.setPhoto('');
    this.ui.showToast(t('Picture removed'));
  }

  protected async notifications(): Promise<void> {
    if (this.push.allowed()) return this.ui.showToast(t('Notifications are on'));
    const allowed = await this.push.allow();
    this.ui.showToast(allowed ? t('Notifications are on') : t('Notifications are off for Reminder. Turn them on in Android settings.'));
  }

  protected signOut(): void {
    this.ui.confirm.set({
      title: t('Sign out?'),
      text: t('Your lists stay saved in your account and come back when you sign in again.'),
      action: t('Sign out'),
      run: () => {
        this.push.forget();
        void this.store.signOut();
      },
    });
  }
}
