# WorSync Presenter desktop

Builds a Windows x64 NSIS installer and separate macOS Intel (x64) / Apple Silicon (arm64) DMGs. This is an Electron desktop shell for https://worsync.vercel.app/presenter.html, not a bundled offline copy of the whole website. The web application updates through Vercel and its existing service worker. The native shell updates by installing a newer installer; there is no automatic native updater yet.

## Download

Open the repository's **Actions → Presenter installers**, choose a successful run, and download the matching artifact. Unzip it to get the `.exe` or `.dmg`. Artifacts require GitHub sign-in and expire after 30 days. The workflow can be rerun manually. These are initial unsigned test builds, not signed production releases: Windows may show SmartScreen and macOS may block an unnotarized app. Signing and notarization require the owner's signing credentials and Apple Developer membership. Do not disable operating-system protections globally.

## Use

1. Install and launch while online. Use **WorSync → Sign in with email**, then the website's Sign in button. Google OAuth inside embedded desktop browsers is not supported. Existing Google users can use the same email with the existing Reset password flow to establish a password, or continue using the web app.
2. Choose **WorSync → Open Presenter / Retry** after signing in. Host or join a room as usual.
3. Open the projector, move it to the second display, and select Fullscreen. Room and projector windows share the persistent desktop session.
4. For offline use, save a set and wait for **Ready for offline reload**. Load each Bible edition online before using it offline. Desktop storage is separate from Chrome/Safari: browser saves and imported Bibles do not automatically transfer.
5. Firebase rooms and phone remote control require internet. For offline team sync, use a local room.

## Local Wi-Fi rooms (desktop 1.6.7+)

1. Prepare on this installation before leaving internet coverage. Open Presenter online, save an offline set or build a service playlist with songs, and confirm an offline reload works.
2. Connect the laptop and phones to the same trusted Wi-Fi or hotspot. If a Firebase room is connected, select **Open saved set**. Under **Room and host controls**, expand **Local Wi-Fi room**, select the private IPv4 network and song source, then **Start local room**. Approve the native confirmation. Allow the app on the private network if prompted by the OS.
3. Scan the laptop QR or type its HTTP address in each phone browser. Enter the eight-digit PIN. Anyone with that PIN on this network can read the shared set. Local HTTP is unencrypted. Avoid public networks. The QR is generated locally and contains the address only.
4. Select a song and **Go live**. Use the local room's key, BPM and Follow controls. Phones have read-only chords, lyrics and drummer views, plus personal capo and transpose. The visual beat follows the tempo, with no shared beat phase. Turn off Follow to let players browse other songs. Announcements and media stay on the projector.
5. **Stop sharing** ends the local stream. Restart to refresh the shared song list or change the PIN. This sends no offline edits to Firebase. Keep Presenter open and the laptop awake. If phones cannot connect, check that the chosen adapter is on the same network, TCP 41867 is available on that private network and client isolation is off. No router port forwarding is needed.

Each session shares a snapshot of up to 150 distinct song charts (4 MB of chart text) with up to 64 connections. No cloud credentials or stage messages are shared. Closing the main window or navigating away stops the server.

## Development

Run `npm ci`, `npm test`, then `npm start` inside `desktop/`. Run `npm run dist -- --win --x64` on Windows; on macOS use `npm run dist -- --mac --arm64` or `--x64`. GitHub Actions handles these OS-specific builds. Native installation, Google-to-password account setup, second-display fullscreen and cold offline startup still require real Windows/macOS acceptance testing.

Web windows have sandboxing and context isolation enabled, Node integration disabled, and a limited local-room bridge checked against the main production Presenter frame. Starting the private HTTP server also requires confirmation in a native dialog. Only the production origin can open app windows. Other HTTP(S) links open in the system browser; local-file and custom-protocol links are denied. Do not add service-account credentials to the desktop package.
