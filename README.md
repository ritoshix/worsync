WorSync

Church Worship Song & Chord Management System

WorSync is a web-based worship music coordination platform designed to help church musicians, worship leaders, and participants organize songs, manage chords, and coordinate live worship sessions.

The goal of WorSync is to make worship preparation easier by bringing song management, chord transposition, capo adjustments, setlists, and live-stage coordination into one accessible platform.

Live Application: https://worsync.vercel.app
GitHub Repository: https://github.com/ritoshix/worsync

⸻

Table of Contents

* Overview
* Key Features
* Live Stage
* Song Management
* Song Conversion Engine
* Technology Stack
* Project Structure
* Firebase Integration
* Installation and Setup
* Deployment
* Security Considerations
* Development Roadmap
* Contributing
* License

⸻

Overview

WorSync is designed for church worship teams that need a simple and accessible way to manage worship songs and coordinate musicians during services.

Instead of relying on separate documents, printed chord sheets, or manually communicating song changes, WorSync provides a shared environment where users can access songs and coordinate their musical arrangements.

The application is designed to support:

* Worship leaders
* Guitarists and instrumentalists
* Worship team members
* Music directors
* Church production teams

WorSync is developed with a focus on usability, synchronization, and compatibility across mobile devices, tablets, and desktop browsers.

⸻

Key Features

1. Song Library

A centralized library for managing worship songs.

Features include:

* Browse available songs.
* Search for songs in the library.
* View song lyrics and chords.
* Access song information and metadata.
* Add new songs to the shared library.
* Synchronize song data through Firebase.

2. Chord Transposition

Change the musical key of a song without manually rewriting its chords.

Features include:

* Transpose chords up or down.
* Display the updated musical key.
* Automatically adjust chord notation.
* Preserve the original song data.
* Support different keys for different musical requirements.

Transposition should keep the displayed song chords consistent with the selected transposed key.

3. Personal Capo Adjustment

WorSync supports individual capo adjustments so musicians can use their preferred guitar chord shapes.

The personal capo adjustment is designed to work independently from the shared host transpose.

This allows participants to follow the same musical arrangement while maintaining their own instrument preferences.

4. Setlist Management

Organize songs for worship services and other church events.

Setlists help worship leaders prepare the order of songs and make song selection more organized.

5. Cloud Synchronization

WorSync uses Firebase to store and synchronize shared song information.

This allows authorized users to access the shared song library from supported devices.

6. Participant Coordination

WorSync includes functionality for coordinating participants during worship sessions.

The application is designed to help musicians follow the worship leader’s selected song and arrangement.

7. Live Stage

Live Stage is designed to provide a coordinated environment for worship team members during a live session.

Its intended functionality includes:

* Host-controlled song selection.
* Shared song and section coordination.
* Shared host transpose.
* Independent participant capo settings.
* Automatic participant synchronization.
* Reduced accidental changes during active sessions.

The Live Stage system is intended to keep the team musically aligned while allowing individual musicians to maintain their own capo preferences.

8. Progressive Web App Support

WorSync includes a web app manifest and service worker to support Progressive Web App functionality.

On Android, open [WorSync](https://worsync.vercel.app) in Chrome while online. Tap **Install WorSync** in the welcome or home footer. If Chrome does not offer a prompt, use **⋮ → Add to Home screen → Install**. A shortcut may be the only option in some browsers. Open the library online to cache songs before rehearsal. Cloud rooms require internet.

⸻

Live Stage

Live Stage is one of the central components of WorSync.

It is designed to help worship leaders coordinate musicians without requiring everyone to manually select the same song and section.

Host Responsibilities

The host controls the shared worship arrangement, including:

* Selecting the active song.
* Managing the shared musical key.
* Controlling the current song section.
* Coordinating the session.

Participant Responsibilities

Participants follow the shared arrangement while retaining individual instrument adjustments.

For example:

Setting	Host	Participant
Active song	Controls	Follows
Song section	Controls	Follows
Shared transpose	Controls	Receives
Personal capo	Independent	Independent

Transpose and Capo Behavior

WorSync is designed to separate shared transposition from individual capo preferences.

The host’s transpose changes the shared musical arrangement.

Each participant’s capo adjustment remains personal.

This allows musicians to play using different chord shapes while following the same musical key and song arrangement.

⸻

Song Management

WorSync uses a shared song library to organize worship songs.

Song records may include:

Field	Description
Title	Song title
Artist	Artist or original performer
Key	Original or assigned musical key
BPM	Song tempo
Text	Lyrics and chord content
Created At	Song creation timestamp

The application uses the existing Firebase song structure for compatibility with its current features.

When modifying song records, maintain compatibility with the existing songsLibrary collection and the fields expected by the application.

⸻

Song Conversion Engine

Choose **Song Library → Import** or **Presenter → Add song → Import a chord sheet**.

1. Search by title or artist. Genius and Ultimate Guitar use their own search pages. ArkJuander and WorshipChords use Google site searches. Web and Presenter open results separately.
2. On Android and iOS, copy chart text you have permission to share. Tap the floating **Import** button to read the clipboard and review it. **Paste lyrics** opens the manual input. In the regular editor, **Import** checks the paste field first and uses the clipboard only when the field is empty. You can also open a TXT file. Third-party sites may restrict embedded browsing or copying.
3. Check title, artist, original key and BPM. Tap a section to jump to that occurrence in the editable chart. Confirm estimated keys and capo details before saving.
4. Choose **Save song** to submit to the shared library. The mobile app queues offline saves until it reconnects.

Direct URL import is a future feature. The current importer accepts chart text only.

URL Import is intended to support importing songs from compatible and authorized sources.

The intended workflow is:

1. Enter a supported song URL.
2. Identify the source.
3. Retrieve content through an authorized integration, when available.
4. Convert the retrieved content into WorSync format.
5. Preview and verify the result.
6. Save the approved song to Firebase.

Important: URL validation does not automatically provide access to a website’s lyrics or chord data. Automatic retrieval requires an authorized API, permission, or another legitimate access method. Paste Import remains the fallback when automatic retrieval is unavailable.

3. Conversion Preview

Before saving, users should be able to review:

* Song title
* Artist
* Original key
* BPM
* Lyrics
* Chords
* Converted formatting

4. Firebase Compatibility

Imported songs must remain compatible with the existing songsLibrary collection.

The conversion engine should not break existing functionality such as:

* Song browsing
* Chord transposition
* Personal capo adjustment
* Setlists
* Cloud synchronization
* Live Stage

The conversion engine is intended to remain modular so it can be improved without unnecessarily modifying the existing application.

⸻

Technology Stack

Technology	Purpose
HTML5	Application structure
CSS3	User interface and styling
JavaScript	Application logic and interactions
Firebase Authentication	User authentication
Cloud Firestore	Cloud database and synchronization
Firebase Web SDK	Firebase integration
Vercel	Web hosting and deployment
GitHub	Source code management
Service Worker	Progressive Web App support
Web App Manifest	Application installation metadata

⸻

Project Structure

The current repository uses a lightweight web application structure.

worsync/
│
├── index.html       # Main application interface
├── js/              # Application logic and shared modules
├── css/             # Application and Presenter styles
├── manifest.json    # PWA configuration
├── sw.js            # Service worker
└── README.md        # Project documentation

Additional modules may be introduced as the application develops.

For example, the Song Conversion Engine may be maintained separately in an importer.js module.

⸻

Firebase Integration

WorSync uses Firebase for cloud-based application functionality.

Authentication

Firebase Authentication provides the authentication layer used by the application.

WorSync supports guest access, Google sign-in and email/password accounts.

### Musician profiles and teams (v1.6.1)

Open **Account → Profile & worship teams** after signing in with Google or email/password. **Save on device** updates the local profile and playing preferences. **Sync now** is manual so another device cannot interrupt a performance. On first sync, an existing cloud profile supplies the settings and the device adds its favorites. Later syncs merge independent changes relative to the last sync on this browser. If both devices changed the same setting, the musician chooses which version to keep. Run Sync now on the sending device and then the receiving device.

Favorites use a per-account local list after the first sync. Display and playing settings remain applied to this browser until changed. Notes, history, plans and media stay local.

* `musicianProfiles/{uid}` stores private preferences and up to 2,000 favorite song IDs.
* `worshipTeams/{teamId}` holds church and team names, the leader ID and up to 100 members. Each member shares a display name and instrument with the roster. Use **Update my role** to publish a changed name or instrument.
* `worshipTeams/{teamId}/requests/{uid}` holds requests to join. The leader shares the private team code and uses **Review requests** to approve or decline. Members use **Refresh teams** after approval. A team code is separate from a room code.

Deploy the included Firestore rules from the repository root with an authorized Firebase CLI account before enabling these cloud features.

```sh
firebase deploy --only firestore:rules --project worsync
```

For local access tests, start a Firestore emulator on port 8089 using project `demo-worsync` and this repository's rules, then run `node tests/teams-emulator.cjs`.

Cloud Firestore

The existing song library is stored in:

songsLibrary

The application uses this collection for shared song data.

Database Compatibility

Any future updates must preserve the existing database structure unless a migration is deliberately planned and approved.

Developers should avoid:

* Renaming existing collections without a migration plan.
* Removing fields used by existing application functions.
* Changing song document structures without compatibility checks.
* Replacing existing records unnecessarily.

⸻

Installation and Setup

Requirements

* A GitHub account.
* A Firebase project.
* A Vercel account for deployment.
* A modern web browser.
* Git for local development.

1. Clone the Repository

git clone https://github.com/ritoshix/worsync.git

Navigate to the project directory:

cd worsync

2. Configure Firebase

Create or use an existing Firebase project.

Configure the Firebase services required by WorSync:

1. Enable Firebase Authentication.
2. Enable the authentication provider required by the application.
3. Create a Cloud Firestore database.
4. Configure the application’s Firebase connection.
5. Apply appropriate Firestore security rules.

Use the Firebase configuration expected by the current application. Do not replace existing configuration values without checking how app.js initializes Firebase.

In **Firebase Console → Authentication → Sign-in method**, enable **Google** and **Email/Password**. Google setup requires a project support email. Under **Authentication → Settings → Authorized domains**, include `worsync.vercel.app` and any other production hostname used for Google sign-in.

Keep **Anonymous** enabled during the account rollout. WorSync links a guest UID when they create an account or link a new Google account, which preserves room ownership. Signing in to an existing account switches to that account's UID. Verify both providers on production before making login mandatory and disabling the anonymous provider.


3. Run the Application

Because WorSync is a client-side web application, it can be tested using a local development server.

For example:

python -m http.server 8000

Then open:

http://localhost:8000

Some Firebase features require a valid web origin and appropriate Firebase configuration.

⸻

Deployment

WorSync is hosted using Vercel and connected to its GitHub repository.

Release versions

WorSync starts at `v1.0.0`. For each routine release, increase the last number by one. After 9, reset the last number to 0 and increase the middle number by one. For example, `v1.0.8` → `v1.0.9` → `v1.1.0`.

For each release, update the footer version, What's new text, and CSS and JavaScript version suffixes in `index.html`. Set the same `RELEASE` in `sw.js` and bump its cache version. The footer version determines when the popup appears again.

WorSync Presenter

On desktop, open **Presenter** and select **Host room** to create a room. Enter a code of your choice or leave the field blank to generate one. Use **Add from library** to build the setlist, and share the code with the team. Presenter can also end the room and control the shared key, BPM, Follow Mode, and Live Stage. Presenter can also connect by room code from `presenter.html`. If a phone is hosting, the projector follows the phone’s live song and section. Sign in on desktop with the host account to control shared cues from Presenter. Build or reorder the room setlist in WorSync, then pick the song and slide in Presenter.

Use **Open projector** to open the output in a second window. Move it to the projector display and select **Fullscreen**. **Go live** updates the projector and syncs the song and section to the room. Lyric slides inside the same section share one section cue on phones. Choose Lyrics, Lyrics + chords, or Drummer for the projector. **Blackout**, the output mode, and motion background settings apply only to the desktop output. The background controls remember colors, animation style, and speed in the browser.

For local phone synchronization, install [Presenter desktop 1.6.7 or later](desktop/README.md#local-wi-fi-rooms-desktop-167). Under **Room and host controls → Local Wi-Fi room**, share a saved set or playlist, then scan the QR and enter the PIN on each phone. Use trusted networks only because local HTTP is unencrypted.

Before a rehearsal without internet, open Presenter online and select **Save offline set**. This saves a copy of the current room’s complete set in the laptop browser and replaces any previous offline copy. Use **Open saved set** to run it locally, including the projector output. When the laptop disconnects from that room, Presenter can switch to the saved copy. Offline actions do not write to the live room. Select **Connect** after internet returns to follow the room again.


Open **Scripture and service slides** to look up a reference, save an editable passage, or create an announcement. Separate slides with blank lines. Bible lookup includes the public-domain [World English Bible](https://ebible.org/engwebp/copyright.htm) and the [Tagalog Unlocked Literal Bible](https://ebible.org/tglulb/copyright.htm), © 2018 Door43 World Missions Community, CC BY-SA 4.0. The first successful online lookup downloads the selected translation for offline use. **Import a Bible translation** supports verse-per-line TXT (USFM book codes or known book names), Zefania XML, and OpenSong XML files up to 20 MB. Imports stay in browser storage and work offline. Service slides are stored on this device and do not change the room’s live music cues.

Select a song or service slide, then choose **Add preview to playlist** to build a running order. The playlist is saved in this browser. Use **Previous item** or **Next item** to prepare a cue, then **Go live** to project it. In a live room, add any playlist song to the room setlist before projecting it. Saved playlist charts can also be played locally when Presenter is disconnected.

Admin dashboard setup

The dashboard is available from **Account → Admin dashboard** to users with the Firebase Auth custom claim `admin: true`. Sign out and back in after granting the claim. Deploy the checked-in `firestore.rules` to the `worsync` project to enable admin room listing, room cleanup, and shared library editing and deletion. Existing hosts can still operate their own rooms. Creating new songs remains available to signed-in users.

To enable the **Users** tab, set the server-only Vercel production variable `FIREBASE_ADMIN_SERVICE_ACCOUNT` to the JSON credentials for a service account on `worsync` with **Firebase Authentication Viewer** access. Redeploy after setting the variable. The server verifies the caller's Firebase token and admin claim before listing users. The Rooms and Songs tabs use Firebase directly.

End a room before deleting it. Cleanup temporarily locks the room code and removes participant documents before removing the room. If cleanup is interrupted, use **Retry cleanup**. Editing or deleting a library song affects its cloud record. Existing setlists can retain previously saved copies.

Deployment Workflow

Developer
    |
    v
GitHub Repository
    |
    v
Main Branch
    |
    v
Vercel Deployment
    |
    v
Live WorSync Application

Deploying Updates

1. Make the required changes.
2. Test the application.
3. Commit the changes to GitHub.
4. Push the changes to the connected branch.
5. Allow Vercel to build and deploy the update.
6. Verify the live application.

Example Git commands:

git add index.html js/ css/ sw.js
git commit -m "Update WorSync application"
git push origin main

Only stage files that are intended to be included in the update.

⸻

Security Considerations

WorSync uses Firebase, so proper database security is important.

Recommended practices:

* Do not use unrestricted Firestore test-mode rules in production.
* Require appropriate authentication for database operations.
* Validate data before allowing users to publish songs.
* Restrict unauthorized updates and deletions.
* Protect administrative operations.
* Avoid storing private credentials in public source code.
* Review Firestore rules whenever new publishing or importing features are introduced.

Firebase client configuration is not a substitute for database security rules.

Song Content and Copyright

Users should only import, upload, or distribute song content that they are authorized to use.

Automatic song retrieval must use authorized APIs or other permitted access methods.

Private church use does not automatically grant permission to copy or redistribute copyrighted lyrics and arrangements.

⸻

Development Roadmap

The following items represent development priorities and potential improvements. They should not be interpreted as confirmation that every feature is already implemented.

* [x]	Core web application structure
* [x]	Firebase integration
* [x]	Shared song library foundation
* [x]	Chord transposition functionality
* [x]	Setlist functionality
* [x]	Live Stage foundation
* [ ]	Complete Song Conversion Engine
* [ ]	Improved Paste Import
* [ ]	Authorized URL Import integrations
* [ ]	Enhanced chord validation and normalization
* [ ]	Improved duplicate song detection
* [ ]	Expanded song metadata extraction
* [ ]	Additional Live Stage improvements
* [ ]	Further mobile usability improvements

⸻

Contributing

WorSync is developed with the goal of improving worship team coordination and song management.

Contributions, suggestions, and bug reports are welcome.

Before submitting changes:

1. Review the existing application structure.
2. Preserve existing Firebase compatibility.
3. Test affected features.
4. Avoid introducing unnecessary changes to unrelated modules.
5. Document significant changes.

For major changes, discuss the proposed implementation before modifying core application behavior.

⸻

License

No open-source license has been specified for this repository.

Unless a license is added, the source code remains subject to the copyright owner’s rights. Cloning or viewing the repository does not automatically grant permission to redistribute or reuse it.

⸻

Project Information

Project: WorSync
Category: Church Worship Music Coordination
Repository: https://github.com/ritoshix/worsync
Live Application: https://worsync.vercel.app
Backend: Firebase
Hosting: Vercel

Built to help worship teams prepare, coordinate, and serve together through technology.

WorSync — One Team. One Song. One Direction.

Application JavaScript modules are in `js/` and stylesheets in `css/`. Keep `sw.js` at the root for whole-site service-worker scope and server handlers in `api/` for Vercel routing. HTML entry points remain at the root.

### Public rooms and approval (v1.3.4)

Deploy `firestore.rules` before using public discovery: `npx firebase-tools deploy --only firestore:rules --project worsync` (run `npx firebase-tools login --no-localhost` first if needed).

Rooms stay private by default. Hosts on phones or Presenter can publish rooms with codes of at least eight characters. Generated codes now have eight characters. A public listing uses a random UUID and a masked label showing only the last two characters; its full code lives in a host-only `publicRoomLinks` document. Visitors submit their name to `publicRooms/{id}/requests/{uid}` and can read only their own request. The host approves by supplying the code to that request. Knowing the full code continues to grant direct entry. Making a room private removes discovery, but does not revoke codes previously shared or approved.

Listings expire after two hours without heartbeat writes. To renew a listing, make it private then public again. Ended/replaced rooms cannot accept new approval requests; a stale listing can remain visible until expiration. Saved local room shortcuts still support direct rejoining. No public room code is included in directory results. These collections require no new composite indexes or Cloud Functions. Old listing/request documents are retained; expiration hides them but does not delete them.

Security regression: start Firestore Emulator for `demo-worsync` on port 8089 using these rules, then run `node tests/public-room-rules.cjs`. This tests directory code secrecy, requester isolation, direct-code access, host-only approval, and private-room denial.

### Pixabay search in Presenter

Get an API key from https://pixabay.com/api/docs/ while logged in. Set `PIXABAY_API_KEY` in the Vercel project's production environment variables and redeploy. Keep the key server-side. No Firestore changes are needed.

Open Slide design → Search Pixabay backgrounds. Search for photos or video loops, select one to store locally, then apply the preview and go live. Search results are cached for 24 hours. Selected media stays in the browser or desktop app storage. If a large video cannot be downloaded in parts, use its creator link and import the file locally. Review the [Pixabay Content License](https://pixabay.com/service/license-summary/) for usage terms.
