import { Component, ElementRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { t } from './i18n';
import type { IconName } from './icons';
import { Activity } from './screens/activity';
import { Home } from './screens/home';
import { ListScreen } from './screens/list';
import { Lists } from './screens/lists';
import { Login } from './screens/login';
import { Me } from './screens/me';
import { People } from './screens/people';
import { Friends } from './screens/friends';
import { Push } from './push';
import { Reminders } from './reminders';
import { Store } from './store';
import { TABS, UiState, type Screen } from './ui-state';
import { startUpdater } from './updater';
import { ConfirmDialog } from './ui/confirm-dialog';
import { Icon } from './ui/icon';
import { ItemSheet } from './ui/item-sheet';
import { PhotoView } from './ui/photo-view';
import { PromptDialog } from './ui/prompt-dialog';
import { QuickAdd } from './ui/quick-add';

interface Tab {
  screen: Screen;
  label: string;
  icon: IconName;
}

@Component({
  selector: 'app-root',
  imports: [Home, Lists, ListScreen, People, Friends, Activity, Me, Login, ItemSheet, PromptDialog, ConfirmDialog, PhotoView, QuickAdd, Icon],
  host: { '[class.keyboard]': 'keyboardOpen()' },
  template: `
    @switch (store.auth()) {
      @case ('loading') {
        <div class="boot"><img src="icon.png" width="96" height="96" alt="" /></div>
      }
      @case ('out') {
        <app-login />
      }
      @case ('in') {
        <main class="scroll" #scroll>
          @switch (ui.screen()) {
            @case ('home') { <app-home /> }
            @case ('lists') { <app-lists /> }
            @case ('activity') { <app-activity /> }
            @case ('me') { <app-me /> }
            @case ('list') { <app-list /> }
            @case ('people') { <app-people /> }
            @case ('friends') { <app-friends /> }
          }
        </main>
        @if (ui.screen() === 'list') {
          <app-quick-add />
        } @else if (isTab()) {
          <nav class="nav" [attr.aria-label]="t('Main')">
            @for (tab of left; track tab.screen) {
              <button type="button" [class.on]="ui.screen() === tab.screen" [attr.aria-label]="t(tab.label)" [attr.aria-current]="ui.screen() === tab.screen ? 'page' : null" (click)="ui.go(tab.screen)">
                <app-icon [name]="tab.icon" [size]="24" [stroke]="2" />
              </button>
            }
            <button type="button" class="nav-add" [attr.aria-label]="t('New reminder')" (click)="ui.add()"><app-icon name="plus" [size]="26" [stroke]="2.4" /></button>
            @for (tab of right; track tab.screen) {
              <button type="button" [class.on]="ui.screen() === tab.screen" [attr.aria-label]="t(tab.label)" [attr.aria-current]="ui.screen() === tab.screen ? 'page' : null" (click)="ui.go(tab.screen)">
                <app-icon [name]="tab.icon" [size]="24" [stroke]="2" />
              </button>
            }
          </nav>
        }
        <app-item-sheet />
        <app-prompt-dialog />
        <app-photo-view />
      }
    }
    <app-confirm-dialog />
    <div class="toast" role="status" [class.show]="!!ui.toast()"><app-icon name="check" [size]="18" [stroke]="2.4" />{{ toastText() }}</div>
  `,
})
export class App {
  protected readonly store = inject(Store);
  protected readonly ui = inject(UiState);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroll');

  protected readonly t = t;
  /** The newest "check the list" already seen per list, so each one is announced once. */
  private readonly seenNudges = new Map<string, number>();
  private readonly seenInvitations = new Set<string>();

  protected readonly left: Tab[] = [
    { screen: 'home', label: 'Home', icon: 'home' },
    { screen: 'lists', label: 'Lists', icon: 'list' },
  ];
  protected readonly right: Tab[] = [
    { screen: 'activity', label: 'Activity', icon: 'pulse' },
    { screen: 'me', label: 'You', icon: 'user' },
  ];

  /** True while the on-screen keyboard is up; the bottom bar hides instead of riding on top of it. */
  protected readonly keyboardOpen = signal(false);
  /** The toast keeps its text while fading out. */
  protected readonly toastText = signal('');

  constructor() {
    inject(Reminders); // keeps the phone's notifications in step with the reminders you set
    inject(Push); // notifications about what other people do on your lists
    void this.store.start();

    // Each screen starts at the top.
    effect(() => {
      this.ui.screen();
      this.ui.listId();
      const el = this.scroller()?.nativeElement;
      if (el) el.scrollTop = 0;
    });

    effect(() => {
      const text = this.ui.toast();
      if (text) this.toastText.set(text);
    });

    // Problems syncing with Firebase surface as a toast (the login screen shows its own errors).
    effect(() => {
      const error = this.store.error();
      if (error && this.store.auth() === 'in') this.ui.showToast(error);
    });

    // A list that was deleted, or that you were taken off, closes if it is the one on screen.
    effect(() => {
      const screen = this.ui.screen();
      const id = this.ui.listId();
      if ((screen !== 'list' && screen !== 'people') || !this.store.lists()) return;
      if (this.store.list(id)) this.ui.listSeen = true;
      else if (this.ui.listSeen) untracked(() => this.ui.closeList());
    });

    // Signing out (or being signed out) starts over from the first screen.
    effect(() => {
      if (this.store.auth() === 'out') untracked(() => this.ui.reset());
    });

    // Opened through an invite link: go to the list that was just joined.
    effect(() => {
      const id = this.store.joined();
      if (!id) return;
      untracked(() => {
        this.store.joined.set(null);
        this.ui.openList(id);
        this.ui.showToast(t('You are on the list'));
      });
    });

    // An invitation to a list arrived while the app is open: say so (it also shows on Home and Lists).
    effect(() => {
      if (!this.store.user()) return this.seenInvitations.clear();
      const fresh = this.store.invitations().filter((i) => !this.seenInvitations.has(i.id));
      for (const invitation of fresh) this.seenInvitations.add(invitation.id);
      // Nothing is announced for the ones that were already waiting when the app started.
      const newest = fresh.find((i) => Date.now() - i.createdAt < 60000);
      if (newest) untracked(() => this.ui.showToast(t('{name} invited you to {list}', { name: newest.fromName.split(' ')[0], list: newest.listName })));
    });

    // Someone pressed "notify everybody" while the app is open: say so right here.
    effect(() => {
      const lists = this.store.lists();
      const me = this.store.user()?.uid;
      if (!lists || !me) return this.seenNudges.clear();
      for (const list of lists) {
        const last = this.store.lastNudge(list);
        const seen = this.seenNudges.get(list.id);
        this.seenNudges.set(list.id, last?.at ?? 0);
        // Nothing is replayed when the app starts; only what arrives while it is open.
        if (seen === undefined || !last || last.at <= seen || last.by === me || Date.now() - last.at > 10 * 60 * 1000) continue;
        const name = this.store.person(last.by).short;
        untracked(() => this.ui.showToast(t('{name} notified everybody to check the list.', { name }) + ` (${list.name})`));
      }
    });

    let tallest = window.innerHeight;
    window.addEventListener('resize', () => {
      tallest = Math.max(tallest, window.innerHeight);
      this.keyboardOpen.set(tallest - window.innerHeight > 140);
    });

    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('backButton', () => {
        if (!this.ui.back()) void CapacitorApp.minimizeApp();
      });
    }
    startUpdater(
      (message) => this.ui.showToast(message),
      () => this.ui.idle(),
    );
  }

  protected isTab(): boolean {
    return TABS.includes(this.ui.screen());
  }
}
