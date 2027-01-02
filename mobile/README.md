# WorSync Chords mobile

These Capacitor apps package the phone interface locally. Android release builds use `app.worsync.mobile` (WorSync Mobile), debug builds use `app.worsync.mobile.debug`, and iOS uses `app.worsync.chords`. The web and desktop clients remain separate. Mobile storage is independent of Chrome and Safari. Open the library online in each app to cache songs. Cloud rooms require internet. Desktop LAN room QR links still open in the phone browser.

Use an email account or guest session. Native Google OAuth is not configured. Browser sign-in does not transfer. No Firebase Admin credentials belong in a client. The user-list request goes to the production Vercel API with a Firebase ID token.

## Build

Use Node 24. From this directory run `npm ci` and then the command for your platform.

- Android requires Java 21 and Android SDK 36. Run `npm run platform -- android`, then `cd android && ./gradlew assembleDebug`. Find the APK in `app/build/outputs/apk/debug/`.
- On macOS with Xcode 26 or later, run `npm run platform -- ios`. Open `ios/App/App.xcodeproj`, select App and run on a simulator. For an iPhone, select your Apple development team and a provisioned device in Xcode. TestFlight requires Apple Developer Program membership, distribution signing and an App Store Connect record.

## Android release

The [mobile workflow](https://github.com/ritoshix/worsync/actions/workflows/mobile.yml) creates unsigned Android APK and AAB inputs and an iOS Simulator archive. Verify the commit and artifact checksum before signing. Extract the Android artifact outside the repository. With Android SDK build tools, JDK 21, OpenSSL and Node on PATH, run:

```sh
WORSYNC_KEYS=/absolute/private/directory ./sign-release.sh /absolute/extracted/artifact
```

The signing directory holds the encrypted PKCS12 keystore (worsync.p12, alias worsync) and password.txt. Keep independent secure backups, store the password separately and never commit or upload either file. The script checks the public certificate fingerprint against android-cert.sha256 and stops on mismatch. Keep the package ID and signing identity stable and increment the version for every release.

Use the signed AAB for a Google Play internal test after completing the developer account, app listing and policy declarations. To keep Play and directly distributed APKs update-compatible, use the same app signing certificate when enrolling in Play App Signing. Follow Google's secure key import flow and configure a separate upload key if needed. A different Play app signing certificate requires a separate migration. Never disable device protections.

## Moving from an old build

The earlier debug app uses a different ID and cannot share private storage with the new app. Leave it installed. Sign in with the same email and sync in the new app. Verify personal setlists manually and recreate missing entries before removing the old build. Guest ownership does not transfer through an install. Only v1.7.2 and newer have Library → Backup and restore. Store exported JSON privately. The backup includes personal charts, pending songs, library plans and selected display settings. Restored pending songs become local setlist entries, with no automatic upload. Existing IDs and plan names take priority. Cached cloud songs, account data, favorites, Presenter plans, room access and media are excluded.

Native folders are generated. Keep permanent changes in the configuration and build scripts. After changing shared files, rerun the platform command. Update the version in package.json and the lockfile alongside the web release. Pin Firebase to the same version as the web imports. Verify sign-in, room sync, cached charts, sleep prevention and resuming after backgrounding on real devices before live use.

## Song drafts

The Add song editor keeps one unfinished draft on this device for each signed-in account. Guest sessions on the same device share one guest draft. Reopen Add song to resume. Saving or choosing Discard draft clears it. Drafts include pasted text and stay outside the cloud and exported backups. Avoid editing the same draft in multiple tabs.

The mobile search header includes Browser to repeat the selected source search in a browser tab. This does not transfer the embedded page or any selected text.

From the repository root, build with `npm --prefix mobile run build` and run `node tests/mobile-drafts.cjs` with Playwright and Chromium installed. Set PLAYWRIGHT_PATH and CHROMIUM_PATH for existing non-default installations. These offline tests simulate the native plugins.
