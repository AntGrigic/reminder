/// <reference types="@capacitor-firebase/authentication" />
/// <reference types="@capawesome/capacitor-live-update" />
/// <reference types="@capacitor/local-notifications" />
/// <reference types="@capacitor-firebase/messaging" />
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.reminder.personal',
  appName: 'Reminder',
  webDir: 'dist/reminder/browser',
  backgroundColor: '#0F1012',
  android: {
    backgroundColor: '#0F1012',
  },
  plugins: {
    SystemBars: {
      // Draw under the status and gesture bars from the first frame, so the layout never jumps on start.
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'DARK',
    },
    LiveUpdate: {
      // Over-the-air updates come from our own Firebase Hosting site (see src/app/updater.ts).
      // If a downloaded build does not start within 10 seconds, the app goes back to the built-in one.
      readyTimeout: 10000,
      autoDeleteBundles: true,
      autoBlockRolledBackBundles: true,
    },
    LocalNotifications: {
      // android/app/src/main/res/drawable/ic_stat_reminder.xml, tinted with the app's lime.
      smallIcon: 'ic_stat_reminder',
      iconColor: '#D6F24A',
    },
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ['google.com'],
    },
  },
};

export default config;
