# WorSync Chords mobile

These Capacitor apps package the phone interface locally. The app identifier on both platforms is `app.worsync.chords`. The web and desktop clients remain separate. Mobile storage is independent of Chrome and Safari. Open the library online in each app to cache songs. Cloud rooms require internet. Desktop LAN room QR links still open in the phone browser.

Use an email account or guest session. Native Google OAuth is not configured. Browser sign-in does not transfer. No Firebase Admin credentials belong in a client. The user-list request goes to the production Vercel API with a Firebase ID token.

## Build

Use Node 24. From this directory run `npm ci` and then the command for your platform.

- Android requires Java 21 and Android SDK 36. Run `npm run platform -- android`, then `cd android && ./gradlew assembleDebug`. Find the APK in `app/build/outputs/apk/debug/`.
- On macOS with Xcode 26 or later, run `npm run platform -- ios`. Open `ios/App/App.xcodeproj`, select App and run on a simulator. For an iPhone, select your Apple development team and a provisioned device in Xcode. TestFlight requires Apple Developer Program membership, distribution signing and an App Store Connect record.

The [mobile workflow](https://github.com/ritoshix/worsync/actions/workflows/mobile.yml) produces an Android debug APK and a zipped iOS Simulator app. The latter runs only in Simulator. CI debug signing keys are temporary. A new debug APK may require uninstalling the earlier build, which removes its local data. Keep any unsynced work backed up. Use a stable private signing key before distributing Android updates.

Native folders are generated. Keep permanent changes in the configuration and build scripts. After changing shared files, rerun the platform command. Update the version in package.json and the lockfile alongside the web release. Pin Firebase to the same version as the web imports. Verify sign-in, room sync, cached charts, sleep prevention and resuming after backgrounding on real devices before live use.
