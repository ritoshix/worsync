const RELEASE_HISTORY = [
    ['v1.7.6', 'Presenter room sync', [
        'Edited room lyrics refresh on the projector while you preview another song.',
        'Rapid cues share pending chart downloads and ignore late responses from earlier selections.'
    ]],
    ['v1.7.5', 'Room and library fixes', [
        'Room and Stage views refresh edited charts even when the song ID and text length stay the same.',
        'Songs saved during an upload now join the same upload queue.',
        'Room and setlist views share in-flight song requests. Unchanged recent songs no longer trigger cache rewrites.'
    ]],
    ['v1.7.4', 'Song drafts and search recovery', [
        'Reopen Add song to recover an unfinished chart on this device. Discard it anytime.',
        'Check the section count and jump between repeated sections while reviewing a song.',
        'If a source blocks the mobile search view, tap Browser to retry the search in a browser tab.'
    ]],
    ['v1.7.3', 'Song search browser', [
        'Switch between song sources from the Library import screen.',
        'On Android and iOS, the search bar and floating Import button stay visible while browsing.',
        'Copy chart text you can share, then tap Import to review the conversion. Paste lyrics opens the manual editor.'
    ]],
    ['v1.7.2', 'Personal backups and Android releases', [
        'Export a personal backup under Library → Backup and restore.',
        'Merge personal songs and saved library plans without posting them to the cloud.',
        'Android release builds install separately from earlier test builds. Keep the old app until you have checked your data.'
    ]],
    ['v1.7.1', 'In-app song search', [
        'Search Ultimate Guitar in the built-in browser on Android and iOS. Web and Presenter searches open separately.',
        'Copy a chart you can share, return to WorSync and tap Import to convert it.',
        'Pasted text takes priority. Check the detected details and sections before saving.'
    ]],
    ['v1.7.0', 'Song import and review', [
        'Find a song with an external Ultimate Guitar search from the Library or Presenter song editor.',
        'Import an authorized chart from the clipboard, pasted text or a TXT file.',
        'Check song details and jump to repeated sections before saving to the shared library.'
    ]],
    ['v1.6.9', 'Mobile apps', [
        'WorSync now has Android and iOS test builds with the app and Firebase libraries bundled locally.',
        'Mobile builds support guest and email sign-in. Google sign-in remains available in the browser.',
        'Keep awake uses device controls during Stage and Drummer Mode in the mobile apps.'
    ]],
    ['v1.6.8', 'Android installation', [
        'Tap Install WorSync on the welcome or home screen to add the app to your Android device.',
        'If the install prompt is unavailable, follow the Chrome instructions in the app.',
        'Launch from your home screen to use WorSync without browser tabs. Open it online first to cache songs.'
    ]],
    ['v1.6.7', 'Local Wi-Fi rooms', [
        'Presenter desktop 1.6.7 can share a saved set or service playlist on trusted local Wi-Fi without internet.',
        'Scan the laptop QR code and enter the PIN in your phone browser to follow songs, sections, key and BPM.',
        'Choose chords, lyrics or drummer view and adjust personal capo and transpose locally.'
    ]],
    ['v1.6.6', 'Presenter phone remote', [
        'Sign in to the same host account on your phone and laptop, then enable phone remote in Presenter.',
        'Open Remote in the room to step through slides and playlist items or take a preview live.',
        'Control Blackout, Freeze, Logo, Clear text and video playback. Remote control requires internet.'
    ]],
    ['v1.6.5', 'Church branding and service themes', [
        'Personalize welcome and closing screens with your church name, colors and optional logo watermark.',
        'Choose templates for lyrics, Bible passages and announcements or reuse your own slide designs.',
        'Preview fonts, motion and saved backgrounds, then apply a theme to your service and save it with the plan.'
    ]],
    ['v1.6.4', 'PowerPoint and PDF slides', [
        'Import PDF and PowerPoint (.pptx) files from the Presenter service playlist.',
        'Preview individual pages and go live using the existing slide controls.',
        'Reuse imported slides offline in this browser or include them in saved service plans.'
    ]],
    ['v1.6.3', 'Service timing and stage display', [
        'Drag playlist items into order, set durations and track your service finish time.',
        'Hold the audience screen with Freeze, display a church logo and choose transitions.',
        'Open a separate stage display with current and next lyrics, key, tempo and private messages.'
    ]],
    ['v1.6.2', 'Mixed-media services', [
        'Choose Announcement, Bible, Photo or Video from the Presenter service playlist.',
        'Project photos and videos without overlays, using local files or saved media.',
        'Pause, restart or seek a live video. Enable sound in the projector window.'
    ]],
    ['v1.6.1', 'Musician accounts and teams', [
        'Open Profile & worship teams under Account to set your name, instrument and playing preferences.',
        'Create a private worship team, approve join requests and manage your roster.',
        'Use Sync now on each signed-in device to merge favorites and sync personal settings.'
    ]],
    ['v1.6.0', 'Church and worship teams', [
        'Create a team, share its private code and review requests before adding members.'
    ]],
    ['v1.5.9', 'Musician profiles', [
        'Choose a display name, instrument, capo, transpose, text size and lyrics preference.'
    ]],
    ['v1.5.8', 'Rehearsal and live tools', [
        'Tap Team as host to check recent connections and send a message or a visual count-in.',
        'Preview the next chart, key and BPM. Save private notes for each song in this browser.',
        'Convert pasted charts with improved chord spacing, key suggestions and duplicate warnings.'
    ]],
    ['v1.5.7', 'Chart converter', [
        'Import bracketed chords, more section headings and chord sheet metadata. Review estimated keys and possible duplicates.'
    ]],
    ['v1.5.6', 'Room monitor', [
        'Check recent member activity, see delayed sync warnings and automatically retry temporary connection failures.'
    ]],
    ['v1.5.5', 'Song Library and offline tools', [
        'Star favorites and reopen recently viewed songs in the Song Library.',
        'Save setlists as reusable service plans for WorSync and Presenter in this browser.',
        'Check offline song storage, last full sync and pending uploads in the library.'
    ]],
    ['v1.5.4', 'Reusable service plans', [
        'Save a named setlist with an optional service date. Load it personally or append missing songs as host.'
    ]],
    ['v1.5.3', 'Personal library', [
        'Find starred songs in Favorites and the last 20 songs you opened in Viewed.'
    ]],
    ['v1.5.2', 'Personal performance controls', [
        'Turn on Lyrics only in Song tools or Live Stage to hide chords on this device.',
        'Use Keep awake to prevent screen sleep during this session on supported devices.',
        'Open Drummer Mode directly from Live Stage personal settings.'
    ]],
    ['v1.5.1', 'Personal colors', [
        'Open Appearance next to What’s new to choose a preset.',
        'Pick your own background and button colors with a live preview.',
        'Your choices stay in this browser and leave the projector and other musicians’ screens unchanged.'
    ]],
    ['v1.5.0', 'Charcoal and orange across WorSync', [
        'The dashboard, song library, room controls and admin tools now share Presenter’s colors.',
        'Stage and Drummer modes use bright orange cues against dark charcoal.',
        'Light mode keeps a bright background with deeper orange controls.'
    ]],
    ['v1.4.9', 'Presenter workspace', [
        'See your service order, lyrics and projector output together in a charcoal and orange workspace.',
        'Switch between readable lyrics and the thumbnail grid. Presenter remembers your choice.',
        'Studio Mode shows the next slide while the selection is live. Select any other slide to preview it.'
    ]],
    ['v1.4.8', 'Saved media in Presenter', [
        'Open Media from the Presenter toolbar or Slide design to reuse downloaded photos and videos.',
        'Search saved backgrounds or filter by image and video. Older files appear as earlier downloads.',
        'Media stays in this browser for offline use. Adjust video loop fades under Motion.'
    ]],
    ['v1.4.7', 'A new look for WorSync and Slide Design', [
        'WorSync has a new wordmark and app icon.',
        'Browse slides beside a large preview. Apply changes to one slide or the whole song.',
        'Try text backgrounds, glow, alignment and Golden light. Add private notes for the Presenter operator.'
    ]],
    ['v1.4.6', 'Service planning and timing', [
        'Save and reload named service playlists with songs, Scripture, announcements and local background designs.',
        'Select Lower third in Projector settings for lyrics or speaker slides, with an optional green screen for streaming.',
        'Start, pause or stop a pre-service countdown. Local clocks now appear in Presenter and WorSync.'
    ]],
    ['v1.4.5', 'Presenter controls and slide editing', [
        'Press C to clear or restore text while the background keeps playing. G takes the selected slide live.',
        'Organize slides on this device. Drag to reorder, edit projected text, duplicate or delete slides.',
        'Adjust line spacing and font weight in Slide design and save them in templates.'
    ]],
    ['v1.4.4', 'Presenter release notes', [
        'What’s new in Presenter now shows only the current release.'
    ]],
    ['v1.4.3', 'What’s new in Presenter', [
        'Studio Mode and Quick Live now have On and Off buttons above the preview.',
        'Presenter shows the latest changes when you open it after an update.',
        'Open What’s new in the footer to review this version or earlier releases.',
        'Opening a room link or starting offline keeps the update notice in the footer.'
    ]],
    ['v1.4.2', 'Presenter Studio Mode', ['Choose preview or direct live slide navigation. The setting is saved on this device.']],
    ['v1.4.1', 'Quick Live and app footers', ['Double-click a slide to take it live when Quick Live is enabled. Version and creator credits appear across the app.']],
    ['v1.4.0', 'Live Stage personal settings', ['Collapse personal controls to give lyrics more space. Transpose and capo values stay visible.']],
    ['v1.3.9', 'Smoother loops and larger text', ['Choose a loop fade and scale styled slide text up to 200%.']],
    ['v1.3.8', 'Pixabay backgrounds', ['Search photos and video loops in Presenter and save selected backgrounds for offline use.']],
    ['v1.3.7', 'Song Library', [
        'Search and preview charts, see recent additions, upload songs and build personal or hosted setlists.'
    ]],
    ['v1.3.6', 'Presenter Studio', [
        'Create and convert charts, preview breaks, and save songs to the library.',
        'Design slides with local photos, looping videos, and reusable typography templates.'
    ]],
    ['v1.3.5', 'Room navigation and typography', [
        'Moved Rooms beside the theme switch in the dashboard header.',
        'Matched the size and weight of My rooms, Recent rooms, and Public rooms headings.'
    ]],
    ['v1.3.4', 'Public rooms and host approval', [
        'Hosts can publish rooms with masked codes and approve directory join requests.',
        'Full-code entry joins directly. Public listings expire after two hours; updated Firestore rules are required.'
    ]],
    ['v1.3.3', 'Saved rooms dashboard', [
        'Rooms tab groups account-specific rooms saved on this browser into My rooms and Recent rooms.',
        'Checks room status on demand; resume hosting, rejoin, or forget a saved shortcut.'
    ]],
    ['v1.3.2', 'Desktop installer builds', [
        'Added Windows x64 and macOS Intel/Apple Silicon installer builds.',
        'Persistent desktop storage, separate projector windows, and email/password sign-in.'
    ]],
    ['v1.3.1', 'Presenter desktop workspace', [
        'Service playlist and room controls sit beside a central slide thumbnail grid.',
        'Dedicated preview and projector panels, selected and live indicators, and responsive collapsible tools.'
    ]],
    ['v1.3.0', 'Organized application assets', [
        'Application scripts now live in js/ and styles in css/.',
        'Updated page links and offline caching for the new folders; Presenter and phone addresses stay the same.'
    ]],
    ['v1.2.9', 'Host rooms in Presenter', [
        'Start and end rooms from the laptop and share their room codes.',
        'Manage the cloud setlist, key, tempo, Follow Mode, and Live Stage from Presenter.'
    ]],
    ['v1.2.8', 'Service playlist', [
        'Build and reorder a running order of songs, Scripture, and announcements on the laptop.',
        'Previous and Next item prepare the cue for preview. Go live projects it.'
    ]],
    ['v1.2.7', 'Tagalog Bible and translation imports', [
        'Added Tagalog ULB with Tagalog book names and references.',
        'Custom Bible TXT and XML files can be imported for offline use on the laptop.'
    ]],
    ['v1.2.6', 'Bible and service slides', [
        'Added World English Bible passage lookup and editable Scripture and announcement slides.',
        'The projector can show service slides while phones stay on the room song.'
    ]],
    ['v1.2.5', 'Offline Presenter sets', [
        'Presenter can save a room setlist and run it on the projector offline.',
        'Saved sets open after a reload, and projector modes and backgrounds work locally.'
    ]],
    ['v1.2.4', 'Presenter follow and output modes', [
        'Presenter follows rooms hosted from a phone and preserves desktop host controls.',
        'Projector output can show lyrics, shared chords, or a drummer dashboard.'
    ]],
    ['v1.2.3', 'WorSync Presenter', [
        'Added a desktop operator workspace and a separate fullscreen lyric output.',
        'Live song and section changes sync with phones in the same room.',
        'Editable projector backgrounds stay on the desktop.'
    ]],
    ['v1.2.2', 'Setlist order and navigation', [
        'The setlist displays songs in their playing order.',
        'Hosts can move songs up or down without switching the active chart.',
        'Previous and Next song buttons follow the setlist order.'
    ]],
    ['v1.2.1', 'Live-session usability', [
        'Participants can leave even when live sync is unavailable.',
        'Drummer Mode shows the next section in the current chart.',
        'Live Stage has lyric-size controls that remember the device preference.'
    ]],
    ['v1.2.0', 'Offline startup and PWA updates', [
        'Caches the application and its pinned Firebase modules on the first online visit.',
        'Shows when the dashboard is offline and keeps its cached app version consistent during upgrades.'
    ]],
    ['v1.1.9', 'Songbook previews', [
        'Welcome-screen Browse all shows song previews without setlist buttons.',
        'Song titles also open a preview inside a host room, where the Add button remains available.'
    ]],
    ['v1.1.8', 'Library sync and cache refresh', [
        'Cloud sync now updates edited songs and removes deleted entries from Browse all and the welcome screen.',
        'Overlapping refreshes share one request, and the Songbook shows sync status.'
    ]],
    ['v1.1.7', 'Songbook upload shortcut', [
        'Added an Add song button to the Cloud Songbook that opens the chord-sheet converter.'
    ]],
    ['v1.1.6', 'Chord-sheet converter', [
        'Converts pasted Ultimate Guitar-style chord sheets into editable WorSync charts.',
        'Added a chart preview before saving to the library.'
    ]],
    ['v1.1.5', 'Release history and room reconnect', [
        'Added an expandable release history to the admin dashboard.',
        'Rooms show connection problems, retry temporary failures, and keep the last chart during a signal loss.'
    ]],
    ['v1.1.4', 'Login restoration', [
        'Waits for Firebase to restore an existing login before starting a guest session.',
        'The Account panel refreshes the Firebase token and shows the current admin role.'
    ]],
    ['v1.1.3', 'Admin dashboard', [
        'Added room browsing, an active-room filter, session ending, and cleanup of room and participant records.',
        'Added Firebase user browsing and editing or deleting shared library songs for admins.'
    ]],
    ['v1.1.2', 'Email verification', [
        'Added email verification and a way to check verification from the Account panel.',
        'Added feedback for stalled or blocked Google sign-in windows.'
    ]],
    ['v1.1.1', 'First-visit landing page', [
        'Added a public introduction for new visitors. Returning browsers and signed-in users open the existing dashboard.'
    ]],
    ['v1.1.0', 'Google and email accounts', [
        'Added Google and email/password sign-in, account creation, and password reset.',
        'New accounts can link to the guest identity to preserve room ownership.'
    ]],
    ['v1.0.9', 'Song previews', [
        'Tapping a welcome card opens a lyrics and chords preview.',
        'Added right-to-left scrolling with Pause and reduced-motion support.'
    ]],
    ['v1.0.8', 'Song cards and chart fixes', [
        'Removed setlist buttons from welcome cards. Adding songs remains available in Browse all.',
        'Validates new song keys, preserves the original spelling at zero transpose, and makes repeated section names distinct.'
    ]],
    ['v1.0.7', 'Older library songs', [
        'The welcome list fills available slots with older songs, including songs without creation dates.',
        'The host form explains how to reopen an active room using its code.'
    ]],
    ['v1.0.6', 'Empty setlists for new rooms', [
        'Fresh rooms start empty. Reopening an active room restores its shared setlist.'
    ]],
    ['v1.0.5', 'Compact music controls', [
        'Reduced the height of the room key, personal transpose, and capo controls.'
    ]],
    ['v1.0.4', 'Collapsible Song tools', [
        'Grouped host and personal settings under a single toggle so the lyrics have more room.'
    ]],
    ['v1.0.3', 'Host section picker', [
        'Moved the host section picker to a collapsible right-side panel with an active-section highlight.'
    ]],
    ['v1.0.2', 'Room recovery', [
        'Preserves the active song, key, BPM, and shared setlist when the host reopens a room.',
        'Keeps personal and shared setlists separate and writes related song and setlist changes together.'
    ]],
    ['v1.0.1', 'Capo, library, and drummer improvements', [
        'Separated physical capo from personal transpose and added clearer welcome library states.',
        'Fixed the Drummer Mode indicator so it dims between beats.'
    ]],
    ['v1.0.0', 'First numbered release', [
        'Added the welcome footer version and the What’s new dialog.',
        'Included room sync fixes for stale setlists, clearing a chart, and following the host during Live Stage.'
    ]]
];

export const latestVersion = RELEASE_HISTORY[0][0];

function buildNotes(notes) {
    const changes = document.createElement('ul');
    for (const note of notes) {
        const change = document.createElement('li');
        change.textContent = note;
        changes.append(change);
    }
    return changes;
}

export function renderLatestRelease(list) {
    const [version, heading, notes] = RELEASE_HISTORY[0];
    const title = document.createElement('h3');
    title.textContent = `${version} · ${heading}`;
    list.replaceChildren(title, buildNotes(notes));
}

export function renderReleaseHistory(list) {
    for (const [version, heading, notes] of RELEASE_HISTORY) {
        const entry = document.createElement('details');
        entry.className = 'admin-item admin-release';
        entry.setAttribute('name', 'worsync-release-history');
        const summary = document.createElement('summary');
        summary.textContent = `${version} · ${heading}`;
        entry.append(summary, buildNotes(notes));
        list.append(entry);
    }
}
