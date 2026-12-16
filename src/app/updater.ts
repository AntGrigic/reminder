import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ErrorCode, LiveUpdate } from '@capawesome/capacitor-live-update';
import { BUILD, NATIVE_API, SITE } from './build-info';
import { t } from './i18n';

/** What the GitHub workflow publishes at /updates/latest.json after every build. */
interface Latest {
  build: number;
  version: string;
  native: number;
  url: string;
  checksum: string;
}

const RECHECK_AFTER = 30 * 60 * 1000;
const RELOAD_AFTER_AWAY = 2 * 60 * 1000;
let lastCheck = 0;
let checking = false;
let pending = false;
let pausedAt = 0;

/**
 * Over-the-air updates for the Android app. On start (and when coming back to the app after a
 * while) it looks for a newer build of the web part, downloads it in the background and switches
 * to it the next time the app is opened: on a fresh start, or when you come back to it after a
 * couple of minutes away. It never switches while you are using the app.
 *
 * `notify` shows a short message; `idle` says whether nothing half-entered would be lost.
 */
export function startUpdater(notify: (message: string) => void, idle: () => boolean): void {
  // SITE is empty until the build knows its Firebase project (see tools/ci/stamp.mjs).
  if (!Capacitor.isNativePlatform() || !SITE) return;

  // Tells the plugin this build started fine. If a downloaded build never gets this far,
  // the plugin goes back to the build that came with the APK on its own.
  LiveUpdate.ready()
    .then(() => check(notify))
    .catch(() => {});

  void CapacitorApp.addListener('pause', () => (pausedAt = Date.now()));
  void CapacitorApp.addListener('resume', () => {
    if (pending && idle() && pausedAt && Date.now() - pausedAt > RELOAD_AFTER_AWAY) {
      void LiveUpdate.reload().catch(() => {});
    } else if (Date.now() - lastCheck > RECHECK_AFTER) {
      void check(notify);
    }
  });
}

async function check(notify: (message: string) => void): Promise<void> {
  if (checking) return;
  checking = true;
  lastCheck = Date.now();
  try {
    const response = await fetch(`${SITE}/updates/latest.json`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok) return;
    const latest = (await response.json()) as Partial<Latest>;
    if (typeof latest.build !== 'number' || !latest.url || !latest.checksum) return;
    if (latest.build <= BUILD) return;

    if (latest.native !== NATIVE_API) {
      notify(t('A new version is out. This one needs the new APK.'));
      return;
    }

    const bundleId = `build-${latest.build}`;
    const next = await LiveUpdate.getNextBundle();
    if (next.bundleId === bundleId) {
      pending = true; // already downloaded, waiting for the next start
      return;
    }

    try {
      await LiveUpdate.downloadBundle({ url: latest.url, bundleId, checksum: latest.checksum });
    } catch (error) {
      if ((error as { code?: string }).code !== ErrorCode.BundleAlreadyExists) throw error;
    }
    await LiveUpdate.setNextBundle({ bundleId });
    pending = true;
    notify(t('Update {version} is ready. It is used the next time you open the app.', { version: latest.version ?? '' }).replace('  ', ' '));
  } catch {
    // No connection or a failed download: try again on the next start.
  } finally {
    checking = false;
  }
}
