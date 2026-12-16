import { Capacitor } from '@capacitor/core';
import type { Backend } from './backend';

const CONFIG_KEY = 'rm-firebase-config';

interface HostedConfig {
  apiKey: string;
  projectId: string;
  [key: string]: unknown;
}

/**
 * Picks where data and sign-in come from:
 *  - the Android app            → native Firebase SDKs
 *  - the website on Firebase    → Firebase JavaScript SDK
 *  - `npm start` on localhost   → the browser-only stand-in (also anywhere with `?demo`)
 */
export async function createBackend(): Promise<Backend> {
  if (Capacitor.isNativePlatform()) {
    const { FirebaseBackend } = await import('./firebase-backend');
    return new FirebaseBackend();
  }

  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (new URLSearchParams(location.search).has('demo')) return localBackend();

  const config = await hostedConfig();
  if (config) {
    const { WebFirebaseBackend } = await import('./web-firebase-backend');
    return new WebFirebaseBackend(config);
  }
  if (local) return localBackend();
  // Never fall back to browser-only storage on the real site: data would silently not sync.
  throw new Error('This site could not load its Firebase settings. Check your connection and reload.');
}

async function localBackend(): Promise<Backend> {
  const { LocalBackend } = await import('./local-backend');
  return new LocalBackend();
}

/**
 * Firebase Hosting serves the project's own settings at this address, so none are stored in the
 * code. It is fetched once and then kept, so later starts are instant and work with no connection.
 */
async function hostedConfig(): Promise<HostedConfig | null> {
  try {
    const saved = localStorage.getItem(CONFIG_KEY);
    if (saved) return JSON.parse(saved) as HostedConfig;
  } catch {
    /* unreadable copy: fetch a fresh one */
  }
  try {
    const response = await fetch('/__/firebase/init.json', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const config = (await response.json()) as HostedConfig;
    if (response.ok && config.apiKey && config.projectId) {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
      return config;
    }
  } catch {
    /* offline on the very first visit, or not on Firebase Hosting */
  }
  return null;
}
