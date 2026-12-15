# WorSync Presenter desktop

Builds a Windows x64 NSIS installer and separate macOS Intel (x64) / Apple Silicon (arm64) DMGs. This is an Electron desktop shell for https://worsync.vercel.app/presenter.html, not a bundled offline copy of the whole website. The web application updates through Vercel and its existing service worker. The native shell updates by installing a newer installer; there is no automatic native updater yet.

## Download

Open the repository's **Actions → Presenter installers**, choose a successful run, and download the matching artifact. Unzip it to get the `.exe` or `.dmg`. Artifacts require GitHub sign-in and expire after 30 days. The workflow can be rerun manually. These are initial unsigned test builds, not signed production releases: Windows may show SmartScreen and macOS may block an unnotarized app. Signing and notarization require the owner's signing credentials and Apple Developer membership. Do not disable operating-system protections globally.

## Use

1. Install and launch while online. Use **WorSync → Sign in with email**, then the website's Sign in button. Google OAuth inside embedded desktop browsers is not supported. Existing Google users can use the same email with the existing Reset password flow to establish a password, or continue using the web app.
2. Choose **WorSync → Open Presenter / Retry** after signing in. Host or join a room as usual.
3. Open the projector, move it to the second display, and select Fullscreen. Room and projector windows share the persistent desktop session.
4. For offline use, save a set and wait for **Ready for offline reload**. Load each Bible edition online before using it offline. Desktop storage is separate from Chrome/Safari: browser saves and imported Bibles do not automatically transfer.
5. Live synchronization requires internet. The same hotspot without internet does not synchronize rooms.

## Development

Run `npm ci`, `npm test`, then `npm start` inside `desktop/`. Run `npm run dist -- --win --x64` on Windows; on macOS use `npm run dist -- --mac --arm64` or `--x64`. GitHub Actions handles these OS-specific builds. Native installation, Google-to-password account setup, second-display fullscreen and cold offline startup still require real Windows/macOS acceptance testing.

Web windows have sandboxing and context isolation enabled, Node integration disabled, no privileged IPC, and only a read-only desktop version marker. Only the production origin can open app windows. Other HTTP(S) links open in the system browser; local-file and custom-protocol links are denied. Do not add service-account credentials to the desktop package.
