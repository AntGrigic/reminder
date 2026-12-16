import { Injectable, effect, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { t } from './i18n';
import { Store } from './store';
import { UiState } from './ui-state';

const CHANNEL = 'reminders';

interface Wanted {
  id: number;
  at: number;
  title: string;
  body: string;
  listId: string;
}

/**
 * Makes the phone ring for the reminders you set ("in 15 min", "today at 18:00").
 *
 * A reminder is stored on the item (Item.reminders, per person), and this service keeps the
 * phone's scheduled notifications equal to "every reminder of yours that is still ahead, on an
 * item that is not ticked". So ticking, deleting or re-timing an item just works, a reminder set
 * on another device of yours rings here too once this one has synced, and Android itself fires
 * the notification, also when the app is closed. Android app only: a website cannot do this.
 */
@Injectable({ providedIn: 'root' })
export class Reminders {
  private readonly store = inject(Store);
  private readonly ui = inject(UiState);
  private readonly native = Capacitor.isNativePlatform();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private again = false;

  /** True where reminders can ring (the Android app). */
  readonly available = this.native;

  constructor() {
    if (!this.native) return;

    void LocalNotifications.createChannel({
      id: CHANNEL,
      name: 'Reminders',
      description: 'The reminders you set on things to do',
      importance: 4,
      visibility: 1,
      vibration: true,
    }).catch(() => {});

    // Tapping a notification opens the list the item is on.
    void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const listId = (action.notification.extra as { listId?: string } | undefined)?.listId;
      if (listId) this.ui.openList(listId);
    });

    // Whenever your items change (and once at start), bring the phone's schedule in line.
    effect(() => {
      const wanted = this.wanted();
      clearTimeout(this.timer);
      if (wanted) this.timer = setTimeout(() => void this.sync(), 400);
    });
  }

  /**
   * Asks Android for permission to show notifications, the first time a reminder is set.
   * Resolves to false when the person said no (the reminder is still saved; it just cannot ring).
   */
  async allow(): Promise<boolean> {
    if (!this.native) return true;
    try {
      const now = await LocalNotifications.checkPermissions();
      if (now.display === 'granted') return true;
      return (await LocalNotifications.requestPermissions()).display === 'granted';
    } catch {
      return false;
    }
  }

  /** Your reminders that are still ahead; null while the lists are still loading or nobody is signed in. */
  private wanted(): Wanted[] | null {
    const uid = this.store.user()?.uid;
    if (this.store.auth() === 'out') return [];
    if (!uid || !this.store.loaded()) return null;
    const now = Date.now();
    const wanted: Wanted[] = [];
    for (const item of this.store.allItems()) {
      const at = item.reminders[uid] ?? 0;
      if (at <= now || this.store.isDone(item)) continue;
      wanted.push({
        id: notificationId(item.id),
        at,
        title: item.text,
        body: [this.store.list(item.listId)?.name, item.note].filter(Boolean).join(' · '),
        listId: item.listId,
      });
    }
    return wanted;
  }

  /** Cancels what should no longer ring and schedules what is missing or changed. */
  private async sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      const wanted = this.wanted();
      if (!wanted) return;
      const pending = (await LocalNotifications.getPending()).notifications;
      const same = (w: Wanted) =>
        pending.some((p) => p.id === w.id && p.title === w.title && p.body === w.body && (p.extra as { at?: number } | undefined)?.at === w.at);
      const keep = new Set(wanted.filter(same).map((w) => w.id));
      const cancel = pending.filter((p) => !keep.has(p.id));
      if (cancel.length) await LocalNotifications.cancel({ notifications: cancel.map((p) => ({ id: p.id })) });

      const add = wanted.filter((w) => !keep.has(w.id));
      // Scheduling without permission would make Android ask out of nowhere; allow() asks at the right moment.
      if (!add.length || (await LocalNotifications.checkPermissions()).display !== 'granted') return;
      await LocalNotifications.schedule({
        notifications: add.map((w) => ({
          id: w.id,
          title: w.title,
          body: w.body || t('Reminder'),
          channelId: CHANNEL,
          foreground: true,
          schedule: { at: new Date(w.at), allowWhileIdle: true },
          extra: { at: w.at, listId: w.listId },
        })),
      });
    } catch (e) {
      console.warn('Reminders could not be scheduled', e);
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        void this.sync();
      }
    }
  }
}

/** Android identifies a notification by a whole number; this makes a stable one from an item's id. */
export function notificationId(itemId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < itemId.length; i++) {
    hash ^= itemId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 1) || 1;
}
