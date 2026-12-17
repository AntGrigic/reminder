import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { FirebaseMessaging } from '@capacitor-firebase/messaging';
import { NOTIFY_URL } from './build-info';
import { lang } from './i18n';
import { Store } from './store';
import { UiState } from './ui-state';

const CHANNEL = 'lists';
const INSTALL_KEY = 'rm-install';
const ASKED_KEY = 'rm-push-asked';
const LANG_KEY = 'rm-lang-saved';
/**
 * Things added or ticked right after one another become one notification: it goes out this long
 * after the last change, and at the latest LONGEST after the first one.
 */
const COLLECT_FOR = 2500;
const LONGEST = 8000;

interface Pending {
  added: string[];
  done: string[];
  /** When the first change of this notification happened. */
  since: number;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Notifications about what other people do on your lists.
 *
 * Receiving: on Android this registers the phone with Firebase Cloud Messaging and stores its
 * address (a "token") in your own settings document, users/{uid}.tokens. Sending: the app cannot
 * send a notification to someone else's phone by itself; that takes a secret key, which must not
 * be inside an app. So it asks the small Cloudflare Worker in worker/index.js (NOTIFY_URL) to do
 * it. The worker checks who is asking, that they are on the list, and sends to the others.
 *
 * With NOTIFY_URL empty none of this runs, and the app behaves as it did before.
 */
@Injectable({ providedIn: 'root' })
export class Push {
  private readonly store = inject(Store);
  private readonly ui = inject(UiState);
  private readonly native = Capacitor.isNativePlatform();
  private readonly pending = new Map<string, Pending>();
  /** A fresh proof of who you are, kept so changes can still be sent while the app is being closed. */
  private idToken = '';
  private saved = '';

  /** True where notifications from other people can arrive (the Android app with a sender set up). */
  readonly available = this.native && !!NOTIFY_URL;
  /** Whether Android lets this app show notifications; null until that is known. */
  readonly allowed = signal<boolean | null>(null);
  private readonly token = signal('');

  constructor() {
    this.store.onChange = (listId, kind, text) => this.collect(listId, kind, text);
    this.store.onNudge = (listId) => void this.send({ type: 'nudge', listId });
    this.store.onInvite = (listId, to) => void this.send({ type: 'invite', listId, to });

    // The language notifications are written in follows the app's.
    effect(() => {
      const mark = `${this.store.user()?.uid}:${lang()}`;
      if (!this.store.user() || localStorage.getItem(LANG_KEY) === mark) return;
      localStorage.setItem(LANG_KEY, mark);
      untracked(() => this.store.saveProfile({ lang: lang() }));
    });

    // Changes still being collected go out when the app is put away.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flushAll();
    });

    if (!this.available) return;

    void FirebaseMessaging.createChannel({
      id: CHANNEL,
      name: 'Lists',
      description: 'What other people do on your lists',
      importance: 4,
      visibility: 1,
      vibration: true,
    }).catch(() => {});

    void FirebaseMessaging.addListener('tokenReceived', (event) => this.token.set(event.token));
    // While the app is open, Android shows nothing by itself: say it inside the app instead.
    void FirebaseMessaging.addListener('notificationReceived', (event) => {
      const text = event.notification.body;
      // "Check the list" is announced by the app itself (see app.ts), from the list it arrives on.
      const type = (event.notification.data as { type?: string } | undefined)?.type;
      if (text && type !== 'nudge' && type !== 'invite') this.ui.showToast(text);
    });
    void FirebaseMessaging.addListener('notificationActionPerformed', (event) => {
      const data = event.notification.data as { listId?: string; type?: string } | undefined;
      if (!data?.listId || !this.store.user()) return;
      // An invitation is to a list you are not on yet: Home shows it, with Join and Decline.
      if (data.type === 'invite') this.ui.go('home');
      else this.ui.openList(data.listId);
    });
    void CapacitorApp.addListener('resume', () => void this.check());
    void this.check();

    // This phone's address goes into your settings once you are signed in (and whenever it changes).
    effect(() => {
      const uid = this.store.user()?.uid;
      const token = this.token();
      if (!uid || !token || this.saved === `${uid}:${token}`) return;
      this.saved = `${uid}:${token}`;
      untracked(() => this.store.saveProfile({ tokens: { [installId()]: token } }));
    });

    // Android asks "allow notifications?" once, the first time you share a list with someone.
    effect(() => {
      const shared = (this.store.lists() ?? []).some((l) => l.members.filter((m) => m.active).length > 1);
      if (shared && this.allowed() === false && !localStorage.getItem(ASKED_KEY)) untracked(() => void this.allow());
    });
  }

  /** Asks Android for permission to show notifications. Resolves to whether it was given. */
  async allow(): Promise<boolean> {
    if (!this.available) return false;
    localStorage.setItem(ASKED_KEY, '1');
    try {
      const granted = (await FirebaseMessaging.requestPermissions()).receive === 'granted';
      this.allowed.set(granted);
      if (granted) this.token.set((await FirebaseMessaging.getToken()).token);
      return granted;
    } catch {
      return false;
    }
  }

  /** Before signing out: this phone stops getting the notifications of the account that leaves. */
  forget(): void {
    if (!this.available || !this.saved) return;
    this.flushAll();
    this.store.saveProfile({ tokens: { [installId()]: '' } });
    this.saved = '';
  }

  private async check(): Promise<void> {
    try {
      const granted = (await FirebaseMessaging.checkPermissions()).receive === 'granted';
      this.allowed.set(granted);
      if (granted) this.token.set((await FirebaseMessaging.getToken()).token);
    } catch {
      /* no Google services on this phone: it simply gets no notifications */
    }
  }

  private collect(listId: string, kind: 'added' | 'done', text: string): void {
    if (!NOTIFY_URL) return;
    const list = this.store.list(listId);
    if (!list || list.members.filter((m) => m.active).length < 2) return; // nobody to tell
    let entry = this.pending.get(listId);
    if (entry) clearTimeout(entry.timer);
    else void this.refreshToken();
    const since = entry?.since ?? Date.now();
    const wait = Math.max(0, Math.min(COLLECT_FOR, since + LONGEST - Date.now()));
    entry = { added: entry?.added ?? [], done: entry?.done ?? [], since, timer: setTimeout(() => this.flush(listId), wait) };
    entry[kind].push(text);
    this.pending.set(listId, entry);
  }

  private flush(listId: string): void {
    const entry = this.pending.get(listId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(listId);
    void this.send({ type: 'change', listId, added: entry.added.slice(0, 20), done: entry.done.slice(0, 20) });
  }

  private flushAll(): void {
    for (const listId of [...this.pending.keys()]) this.flush(listId);
  }

  private async refreshToken(): Promise<string> {
    const token = await this.store.idToken();
    if (token) this.idToken = token;
    return this.idToken;
  }

  private async send(body: Record<string, unknown>): Promise<void> {
    if (!NOTIFY_URL) return;
    try {
      // When the app is closing there is no time to ask for a new proof: the kept one is used.
      const token = document.visibilityState === 'hidden' && this.idToken ? this.idToken : await this.refreshToken();
      if (!token) return;
      await fetch(NOTIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
        keepalive: true,
      });
    } catch {
      // No connection: the change itself is saved and syncs later; only this notification is skipped.
    }
  }
}

/** A name for this installation of the app, so each phone keeps one address in your settings. */
function installId(): string {
  let id = localStorage.getItem(INSTALL_KEY);
  if (!id) {
    id = Math.random().toString(36).slice(2, 12);
    localStorage.setItem(INSTALL_KEY, id);
  }
  return id;
}
