# Reminder

Shared to-do lists for Android: chores, things around the house, the shopping list. Invite people
to a list with a code, and everyone sees who added and ticked what, live.
Angular + Capacitor, Google sign-in, data in Firebase (Firestore). GitHub Actions builds the APK.
Set up the same way as the Expense Tracker app.

## Set it up (once)

### 1. Firebase

Do these in order at <https://console.firebase.google.com>. The order matters: the config file you
download in the last step has to be created after Google sign-in is switched on.

1. **Add project** (any name; Analytics is not needed).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable → Save.**
3. **Build → Firestore Database → Create database.** Choose a European location and "production mode".
   Then open the **Rules** tab, replace everything with the contents of [`firestore.rules`](firestore.rules) and **Publish**.
4. **Project settings (gear icon) → Your apps → Add app → Android.**
   - Android package name: `com.reminder.personal`
   - SHA-1: copy it from `signing/README.txt`
   - Register the app, then **download `google-services.json`** and put it in `android/app/`.

Nothing in the code has to be edited for your project: the build reads the project id from
`google-services.json`. The file stays on your computer: git ignores it, and the build gets its
contents from a secret (step 3). It is not a password (the same values are inside every APK), but
this way the repository carries nothing of your Firebase project.

### 2. GitHub

Create a repository (private or public, both work) and push this folder to it:

```bash
git add .
git commit -m "Reminder"
git branch -M main
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

The `signing/` folder and `android/app/google-services.json` are ignored by git on purpose. Keep
the `signing/` folder somewhere safe.

A public repository shows its code, its build logs and the APK under Releases to everyone. Secrets
stay hidden, and nobody else can push to it or start a build with your secrets.

### 3. Secrets

In the repository: **Settings → Secrets and variables → Actions → New repository secret**:

| Name                   | Value                                              |
| ---------------------- | -------------------------------------------------- |
| `KEYSTORE_BASE64`      | the contents of `signing/keystore.base64.txt`      |
| `KEYSTORE_PASSWORD`    | the contents of `signing/password.txt`             |
| `GOOGLE_SERVICES_JSON` | the whole contents of `android/app/google-services.json` |

Every build is signed with this same key. That is what lets Google sign-in work (Firebase knows its
SHA-1) and lets a new APK install over the old one. It is a different key from the Expense
Tracker's.

### 4. Get the APK

Open the **Actions** tab. The "Build and publish" run starts on every push to `main` (re-run it, or
use **Run workflow**, if it ran before you added the secrets). When it is green:

- on your phone, open the repository's **Releases → latest** and download `reminder.apk`, or
- download the `reminder-apk` artifact from the run.

Open the file on the phone and allow installing from that source when Android asks.

If a build fails, the red step's message says what is missing (config file, Google sign-in not
enabled before the download, or a secret).

## The website (iPhone, and friends) and over-the-air updates

The same app is also published as a website on Firebase Hosting, at
`https://<your-project-id>.firebaseapp.com`. On an iPhone, open it in Safari, tap Share →
**Add to Home Screen**, and it opens full-screen like an app with the same lists as on Android.

The Android app checks that site on start for a newer build of its web part, downloads it in the
background and uses it the next time the app is opened. Only changes under `android/` (new
plugins, icon, permissions) need a new APK; for those, raise `NATIVE_API` in
`src/app/build-info.ts` so installed apps ask for the APK instead of taking the update.

One-time setup:

1. **Firebase console → Project settings → Your apps → Add app → Web.** Any nickname; tick
   "Also set up Firebase Hosting". Skip the code it shows.
2. **Google Cloud console → IAM & Admin → Service Accounts → Create service account** (in the
   Reminder project). Name it `github-deploy`, give it the roles **Firebase Hosting Admin** and
   **API Keys Viewer**. Open it → Keys → Add key → JSON.
3. Put the whole contents of that downloaded file in a GitHub repository secret named
   `FIREBASE_SERVICE_ACCOUNT`, then delete the file.

Every push to `main` then publishes the website and the update after the APK has built.

## Inviting people

Open a list, tap the people at the top right, and share the invite code. The other person signs in
with their own Google account and joins:

- **in the Android app:** Lists → **Join by code**. They need the APK: send them `reminder.apk`
  (a private repository's Releases page is only visible to you).
- **on the website:** the shared message has a link that opens the list directly. This needs the
  website set up (above) and works on any phone or computer.

Only the owner of a list can take people off it, make a new code (the old one stops working),
rename or delete the list. Everyone else can leave it.

## Reminders and pictures

**Remind me.** In the New reminder sheet (the + button, or the pencil on a row) pick "10 min",
"15 min", "30 min", "1 h", type any other number of minutes, or choose a day and time. The phone
then shows a notification at that moment, also when the app is closed. The first time, Android
asks whether Reminder may show notifications.

- A reminder is yours: it rings on your phone, not on everyone's. Each person on a list can set
  their own for the same item.
- Ticking the item off, or deleting it, cancels the reminder.
- It only rings in the Android app. A reminder set on the website is saved and rings on your
  Android phone once the app there has synced.

**Your picture.** Under You, "Choose picture" replaces your colored letter with your own picture
for everyone on your lists (a thin ring keeps your color). The picture is shrunk to 128 by 128
pixels and stored inside Firestore itself, a few kilobytes, so the project stays on Firebase's
free plan (Firebase Storage would need the paid one).

## Notifications from other people

Two kinds reach everyone else on a list, on their Android phones, also when the app is closed:

- **Notify everybody.** The megaphone at the top of a list sends "*Name* notified everybody to
  check the list." One person can press it once every three minutes per list.
- **Changes.** "Ana added Milk, Eggs" / "Ana ticked off Bread". Several changes within 20 seconds
  go out as one notification. Each person can switch these off per list (People screen, "Notify
  me about changes"); "notify everybody" still comes through.

They are written in each receiver's language. Tapping one opens that list.

An app cannot send a notification to somebody else's phone by itself: that needs the project's
private key, which must not be inside an app. So the sending is done by a small program on
Cloudflare's free plan (no card): `worker/index.js`. It checks who is calling (their Firebase
sign-in), that they are on the list, and then sends through Firebase Cloud Messaging, which is
free as well.

### Set it up (once)

1. **Publish the new database rules.** Firebase console → Firestore Database → Rules: replace
   everything with the contents of `firestore.rules`, Publish. Do this before installing the new
   APK: the new version saves things the old rules refuse.
2. **Get the project's key.** Firebase console → Project settings → Service accounts → Generate
   new private key. A `.json` file downloads. Keep it out of the project folder; it is a master
   key to your Firebase project. (This is the same kind of file as the `FIREBASE_SERVICE_ACCOUNT`
   secret on GitHub, if you set that up; you can reuse that file.)
3. **Check that Cloud Messaging is on.** Project settings → Cloud Messaging: "Firebase Cloud
   Messaging API (V1)" should say Enabled. If it says Disabled, open the three-dot menu next to
   it → Manage API in Google Cloud Console → Enable.
4. **Create the worker.** Sign up at <https://dash.cloudflare.com> (free). Workers & Pages →
   Create application → "Start with Hello World!" → name it `reminder-notify` → Deploy. Then
   Edit code: delete what is there, paste all of `worker/index.js`, Deploy.
5. **Give it the key.** On the worker's page: Settings → Variables and Secrets → Add. Type
   **Secret**, name `SERVICE_ACCOUNT`, value: the whole contents of the `.json` file from step 2.
   Deploy.
6. **Tell the app where it is.** Copy the worker's address (it looks like
   `https://reminder-notify.your-name.workers.dev`) into `src/app/build-info.ts`:
   `export const NOTIFY_URL = 'https://reminder-notify.your-name.workers.dev';`
7. Commit and push. Install the **new APK** this build produces (this version adds a native part,
   so it does not arrive as an over-the-air update). Everyone on your lists needs the new APK too.

To check the worker: open its address in a browser. It should answer
`{"error":"Send a POST request."}`. Its Logs tab shows the reason whenever a send fails.

Until step 6 is done the app works as before and the megaphone only notes the press on the list
(others see it inside the app, without a notification).

People who use the website (iPhone) see everything live when the site is open, but get no
notifications: those are Android only in this version.

## Who can do what on a list

The person who made a list is its **owner**. On the list's people screen the owner picks, for
each other person, one of three:

| | Can edit | Can add | Can only look |
| --- | --- | --- | --- |
| See the list | yes | yes | yes |
| Add things, tick them off, "I'll do it" | yes | yes | no |
| Change or delete a thing | any | only what they added | no |
| Put things in another order, clear what is ticked | yes | no | no |
| Invite friends, share the invite code | yes | no | no |
| Rename or delete the list, take people off it, set these roles | owner only | owner only | owner only |

"People who join" on the same screen sets what newcomers get; it starts as "Can edit". Changing
it leaves everyone who is already on the list as they are. Everyone, whatever their role, can
leave the list, switch its notifications off for themselves, and press "check the list".

The owner renames a list by tapping its name on the list's screen, with "Rename list" under the
list, or with the same row on the people screen.

How it is stored: `roles { uid: 'view' | 'add' | 'edit' }` and `joinRole` on the list document. A
person without an entry in `roles` goes by `joinRole`, and a list without `joinRole` (made before
this existed) lets everyone edit. The app hides what a role does not allow, and `firestore.rules`
refuses it on the server, so it holds against an older or tampered app as well. One limit: the
invite code is part of the list document, which everyone on the list can read, so "cannot
invite" keeps the code off the screen but is not a secret from someone who goes looking. A
newcomer who uses it still only gets what "People who join" allows.

`firestore.rules` and `worker/index.js` both changed for this: publish the rules again, and paste
the worker again (it now refuses "added / ticked" notifications from someone who can only look).

## Friends and invitations

Under You → Friends you keep the people you share lists with. Someone becomes a friend with one
tap when they are already on one of your lists, or by their **friend code** (everyone has one, on
the same screen).

On a list's people screen, "Invite friends" shows your friends who are not on that list: one tap
sends an invitation. A new list opens on that screen when you have friends saved. The invited
person sees the invitation on Home and on Lists, with **Join** and a decline button, and gets a
notification on their Android phone ("Ana invited you to this list"). Tapping "Invited" takes an
invitation back.

How it is stored: an invitation is the document `listInvites/{listId}_{uid}`; joining uses the
list's invite code that it carries and then deletes it. Your friends and your friend code are in
your own `users/{uid}` document; `friendCodes/{code}` holds the name and picture a code leads to.

Setting it up needs the two things that changed outside the app: publish `firestore.rules` again
(Firebase console → Firestore Database → Rules), and paste `worker/index.js` into the Cloudflare
Worker again (Edit code → replace everything → Deploy). Without the new rules invitations and
friend codes are refused; without the new worker they work, but no notification is sent.

## Shopping extras

- **Quantity and price.** In the sheet, "How many and price". The list then shows "2× Milk", the
  price on the row, and two totals at the top: what is still to get and what is in the basket.
  Typing "2x Milk" in the bar under a list sets the quantity directly.
- **Shop sections.** A list whose name says shopping (Shopping, Groceries, Kupovina, Trgovina…)
  is grouped by where things are in the shop. The section is guessed from the name (English and
  Croatian words, see `src/app/sections.ts`) and can be changed in the sheet, or by dragging the
  row under another section's heading.
- **Usual.** Things a list gets ticked at least twice show as a row of chips when they are not on
  the list; one tap puts them back.
- **Add several.** "Add several" over the list, or paste several lines into the bar: one item per
  line (commas work too).
- **Picture.** "Add picture" in the sheet puts a photo of the exact thing on the item (shrunk to at
  most 640 pixels, stored in Firestore like profile pictures). Tap the thumbnail to see it large.

## Chores extras

- **I'll do it.** The dashed circle on a row puts your name on it with one tap; tap your own
  picture to let it go.
- **Taking turns.** On something that repeats, "Take turns" passes it to the next person on the
  list each time it is ticked.
- **Urgent.** Flagged things come first on their list and in "Up next".
- **Order.** Press and hold a row, then drag it.
- **Who did how much.** The People screen shows ticks per person per month. Cleared items and
  earlier rounds of repeating items stay counted.

## Language

English and Croatian, switched under You. The Croatian texts are in `src/app/i18n-hr.ts`; the key
of each line is the English text as written in the code. After changing wording anywhere, run
`node tools/i18n-check.mjs`: it lists texts that have no Croatian yet.

## Working on it

```bash
npm install
npm start          # http://localhost:4200/?demo
```

On localhost the app runs without Firebase: data is kept in the browser and `?demo` fills in three
lists with two made-up friends. Sign-in, sharing and sync exist in the Android app and on the
published website.

| Path                                   | What it is                                                   |
| -------------------------------------- | ------------------------------------------------------------ |
| `src/app/store.ts`                     | The signed-in user, their lists and items (signals) and all changes |
| `src/app/ui-state.ts`                  | Which screen is showing, the sheet, dialogs, screen transitions |
| `src/app/data/backend.ts`              | What the app needs from a data source, and the stored shapes |
| `src/app/data/firebase-backend.ts`     | Google sign-in and Firestore (native SDKs)                   |
| `src/app/data/web-firebase-backend.ts` | The same for the website (Firebase JavaScript SDK)           |
| `src/app/data/local-backend.ts`        | Browser-only stand-in used by `npm start`                    |
| `src/app/updater.ts`                   | Over-the-air updates for the Android app                     |
| `src/app/reminders.ts`                 | Schedules the phone's notifications for the reminders you set |
| `src/app/push.ts`                      | Registers the phone for notifications and asks the worker to send them |
| `worker/index.js`                      | The notification sender (Cloudflare Worker)                  |
| `src/app/i18n.ts`, `i18n-hr.ts`        | Language switch and the Croatian texts                       |
| `src/app/sections.ts`, `parse.ts`      | Shop sections; reading "2x Milk" and pasted lists            |
| `src/app/photo.ts`                     | Shrinks a chosen picture to a small square                   |
| `src/app/screens/`                     | Home, Lists, one list, its people, Activity, You, login      |
| `src/app/ui/item-sheet.ts`             | The New reminder / Edit reminder sheet                       |
| `src/app/words.ts`                     | Icon and wording per list ("bought" for shopping lists)      |
| `src/styles.css`                       | All styling and the color tokens (dark only)                 |
| `firestore.rules`                      | Who may read and change what (paste into the Firebase console) |
| `android/`                             | The Android project (icons, signing, Gradle)                 |
| `.github/workflows/build-apk.yml`      | Builds the APK, publishes the website and the update         |
| `tools/ci/`                            | Scripts the workflow runs (build number, update package)     |
| `tools/make_icons.py`                  | Draws the app icon in every size (`python tools/make_icons.py .`) |

Data in Firestore:

```
lists/{listId}              name, ownerId, inviteCode, createdAt,
                            members    { uid: true | false }       who is on the list now
                            memberInfo { uid: { name, photo, joinedAt, muted } } also of people who left
                            usual      [ { name, n } ]             what gets ticked most often
                            nudges     { uid: time }               "notify everybody" presses
                            nudgeSent  { uid: time }               the same, as counted by the worker
                            stats      { 'YYYY-MM': { uid: n } }   ticks whose items are gone
                            roles      { uid: 'view' | 'add' | 'edit' } what each person may do (set by the owner)
                            joinRole   'view' | 'add' | 'edit'     what people who join may do; 'edit' when missing
lists/{listId}/items/{id}   text, note, assignee, due (YYYY-MM-DD), repeat, done, doneBy, doneAt,
                            addedBy, createdAt, reminders { uid: time in milliseconds },
                            qty, price, section, photo, order, urgent, rotate
invites/{code}              listId, createdBy, createdAt
listInvites/{listId}_{uid}  listId, listName, code, from, fromName, fromPhoto, to, createdAt
friendCodes/{code}          uid, name, photo
users/{uid}                 photo (copied into memberInfo of your lists), lang,
                            tokens { installation: address of that phone for notifications }
```

A repeating item is not copied: it stays one item and counts as open again when the next day,
week (Monday) or month starts after it was ticked.

Not in this version: a home-screen widget, and notifications on the website (iPhone).
