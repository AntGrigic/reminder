/**
 * Which build this code is. The GitHub workflow overwrites these values before building
 * (tools/ci/stamp.mjs), so what is here is only what you see when running locally.
 */
export const BUILD = 0;
export const VERSION = 'dev';

/**
 * The Firebase Hosting site that serves the web app and the Android app's update files, for
 * example 'https://my-project.firebaseapp.com'. Filled in by the workflow from
 * android/app/google-services.json, so there is nothing to edit here.
 */
export const SITE = '';

/**
 * Raise this number by one whenever the Android side changes (a plugin is added or upgraded, the
 * icon, permissions, anything under android/). Installed apps only take over-the-air updates
 * built for the same number, and ask for the new APK otherwise.
 */
export const NATIVE_API = 3;

/**
 * The address of the notification sender (the Cloudflare Worker in worker/index.js), for example
 * 'https://reminder-notify.your-name.workers.dev'. This is the one value you fill in by hand,
 * after deploying the worker (see README). Left empty, the app works as before and "notify
 * everybody" only shows inside the app, without a notification on people's phones.
 */
export const NOTIFY_URL = 'https://reminder-notify.crodarkness.workers.dev/';
