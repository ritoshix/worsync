import {
    collection, doc, documentId, getDocsFromServer, limit, orderBy, query,
    runTransaction, startAfter, updateDoc, deleteDoc, where
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const PAGE_SIZE = 25;
const $ = (id) => document.getElementById(id);

const RELEASE_HISTORY = [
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

function renderReleaseHistory(list) {
    for (const [version, heading, notes] of RELEASE_HISTORY) {
        const entry = document.createElement('details');
        entry.className = 'admin-item admin-release';
        entry.setAttribute('name', 'worsync-release-history');
        const summary = document.createElement('summary');
        summary.textContent = `${version} · ${heading}`;
        const changes = document.createElement('ul');
        for (const note of notes) {
            const change = document.createElement('li');
            change.textContent = note;
            changes.append(change);
        }
        entry.append(summary, changes);
        list.append(entry);
    }
}

export function openAdminDashboard(auth, db, readSongKey) {
    const dashboard = $('adminDashboard');
    const list = $('adminResults');
    const status = $('adminStatus');
    const editor = $('adminSongEditor');
    const nextButton = $('adminNext');
    const previousButton = $('adminPrevious');
    const tabs = [...dashboard.querySelectorAll('[data-admin-view]')];
    const activeFilter = $('adminActiveOnly');
    let view = 'rooms';
    let pages = [null];
    let next = null;
    let editing = null;
    let busy = false;

    function state(message, pending = false) {
        status.textContent = message;
        busy = pending;
        for (const control of [previousButton, nextButton, activeFilter, ...tabs]) control.disabled = pending;
        if (!pending) {
            previousButton.disabled = pages.length === 1;
            nextButton.disabled = !next;
        }
    }

    function showError(error) {
        state(error.code === 'permission-denied'
            ? 'Firebase denied access. Check your admin claim and deployed Firestore rules.'
            : error.message || 'Could not complete the request.');
    }

    function item(heading, details, actions = []) {
        const row = document.createElement('article');
        row.className = 'admin-item';
        const title = document.createElement('h3');
        title.textContent = heading;
        const info = document.createElement('p');
        info.textContent = details.filter(Boolean).join(' · ');
        row.append(title, info);
        if (actions.length) {
            const group = document.createElement('div');
            group.className = 'account-actions';
            for (const [label, action, destructive] of actions) {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = label;
                button.className = `btn btn-sm ${destructive ? 'btn-danger' : 'btn-ghost'}`;
                button.addEventListener('click', action);
                group.append(button);
            }
            row.append(group);
        }
        return row;
    }

    function formatDate(value) {
        const date = new Date(value?.toMillis?.() ?? value ?? NaN);
        return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
    }

    async function endRoom(ref) {
        if (!confirm(`End room ${ref.id}? Connected participants will be asked to leave.`)) return;
        await mutate('Ending room…', () => runTransaction(db, async (transaction) => {
            const snapshot = await transaction.get(ref);
            if (!snapshot.exists() || ['ended', 'deleting'].includes(snapshot.data().status)) return;
            transaction.update(ref, { status: 'ended', liveStageEnabled: false, updatedAt: Date.now() });
        }));
    }

    async function cleanRoom(ref) {
        if (!confirm(`Permanently delete room ${ref.id} and its participant records?`)) return;
        await mutate('Cleaning room…', async () => {
            const locked = await runTransaction(db, async (transaction) => {
                const snapshot = await transaction.get(ref);
                if (!snapshot.exists()) return false;
                if (!['ended', 'deleting'].includes(snapshot.data().status)) {
                    throw new Error('The room is active again. End it before deleting.');
                }
                if (snapshot.data().status !== 'deleting') transaction.update(ref, { status: 'deleting' });
                return true;
            });
            if (!locked) return;

            const participants = collection(ref, 'participants');
            for (;;) {
                const snapshot = await getDocsFromServer(query(participants, limit(200)));
                if (snapshot.empty) break;
                const cleaned = await runTransaction(db, async (transaction) => {
                    const room = await transaction.get(ref);
                    if (!room.exists() || room.data().status !== 'deleting') return false;
                    snapshot.docs.forEach((entry) => transaction.delete(entry.ref));
                    return true;
                });
                if (!cleaned) return;
            }
            await deleteDoc(ref);
        });
    }

    async function mutate(message, action) {
        if (busy) return;
        state(message, true);
        try {
            await action();
            await load();
        } catch (error) {
            showError(error);
        }
    }

    function editSong(entry) {
        if (busy) return;
        editing = entry;
        const song = entry.data();
        editor.elements.title.value = song.title || '';
        editor.elements.artist.value = song.artist || '';
        editor.elements.key.value = song.key || '';
        editor.elements.bpm.value = song.bpm ?? 120;
        editor.elements.chart.value = song.text || '';
        editor.classList.remove('hidden');
        editor.elements.title.focus();
    }

    editor.onsubmit = async (event) => {
        event.preventDefault();
        if (!editing || busy) return;
        const fields = new FormData(editor);
        const title = fields.get('title').trim();
        const artist = fields.get('artist').trim();
        const key = readSongKey(fields.get('key'), true);
        const text = fields.get('chart');
        if (!title || !artist || !text.trim() || !key) {
            state('Enter a title, artist, lyrics, and a key such as G, Bb, or F#m.');
            return;
        }
        const bpm = Number(fields.get('bpm'));
        if (bpm < 30 || bpm > 300 || !Number.isFinite(bpm)) {
            state('Enter a BPM from 30 to 300.');
            return;
        }
        await mutate('Saving song…', async () => {
            await updateDoc(editing.ref, { id: editing.id, title, artist, key, bpm, text });
            editor.classList.add('hidden');
            editing = null;
        });
    };
    $('adminCancelEdit').onclick = () => {
        if (busy) return;
        editor.classList.add('hidden');
        editing = null;
    };

    const roomRow = (entry) => {
        const room = entry.data();
        const ended = room.status === 'ended' || room.status === 'deleting';
        return item(entry.id, [
            room.status === 'deleting' ? 'Cleanup in progress' : ended ? 'Ended' : 'Active',
            formatDate(room.updatedAt),
            typeof room.activeCount === 'number' && !ended ? `${room.activeCount} connected` : ''
        ], ended
            ? [[room.status === 'deleting' ? 'Retry cleanup' : 'Delete room', () => cleanRoom(entry.ref), true]]
            : [['End room', () => endRoom(entry.ref), true]]);
    };
    const songRow = (entry) => {
        const song = entry.data();
        return item(song.title || entry.id, [song.artist, song.key, song.bpm ? `${song.bpm} BPM` : ''], [
            ['Edit', () => editSong(entry)],
            ['Delete song', () => {
                if (busy || !confirm(`Permanently delete "${song.title || entry.id}" from the shared library?`)) return;
                mutate('Deleting song…', () => deleteDoc(entry.ref));
            }, true]
        ]);
    };

    async function load() {
        list.replaceChildren();
        editor.classList.add('hidden');
        editing = null;
        next = null;
        if (view === 'releases') {
            renderReleaseHistory(list);
            state('');
            return;
        }
        state('Loading…', true);
        const cursor = pages.at(-1);
        try {
            if (view === 'users') {
                const token = await auth.currentUser?.getIdToken();
                if (!token) throw new Error('Sign in to WorSync first.');
                const response = await fetch('/api/admin-users', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify(cursor ? { pageToken: cursor } : {}),
                    cache: 'no-store'
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Could not load users.');
                next = data.nextPageToken;
                list.append(...data.users.map((user) => item(user.name || user.email || 'Guest account', [
                    user.name && user.email, user.providers.join(', ') || 'Guest', user.admin && 'Admin',
                    user.disabled && 'Disabled', formatDate(user.createdAt), user.uid
                ])));
            } else {
                const ref = collection(db, view === 'rooms' ? 'jamRooms' : 'songsLibrary');
                const constraints = [];
                if (view === 'rooms' && activeFilter.checked) constraints.push(where('status', '==', 'active'));
                constraints.push(orderBy(documentId()));
                if (cursor) constraints.push(startAfter(cursor));
                constraints.push(limit(PAGE_SIZE + 1));
                const snapshot = await getDocsFromServer(query(ref, ...constraints));
                const entries = snapshot.docs.slice(0, PAGE_SIZE);
                if (snapshot.docs.length > PAGE_SIZE) next = entries.at(-1).id;
                list.append(...entries.map(view === 'rooms' ? roomRow : songRow));
            }
            state(list.childElementCount ? '' : 'No results.');
        } catch (error) {
            showError(error);
        }
    }

    for (const tab of tabs) {
        tab.onclick = () => {
            if (busy) return;
            view = tab.dataset.adminView;
            pages = [null];
            for (const button of tabs) button.setAttribute('aria-pressed', String(button === tab));
            $('adminRoomFilter').classList.toggle('hidden', view !== 'rooms');
            $('adminToolbar').classList.toggle('hidden', view === 'releases');
            $('adminPagination').classList.toggle('hidden', view === 'releases');
            load();
        };
    }
    activeFilter.onchange = () => { pages = [null]; load(); };
    nextButton.onclick = () => { if (next && !busy) { pages.push(next); load(); } };
    previousButton.onclick = () => { if (!busy && pages.length > 1) { pages.pop(); load(); } };
    $('adminRefresh').onclick = () => { if (!busy) { pages = [null]; load(); } };

    activeFilter.checked = false;
    $('adminRoomFilter').classList.remove('hidden');
    $('adminToolbar').classList.remove('hidden');
    $('adminPagination').classList.remove('hidden');
    tabs.forEach((tab) => tab.setAttribute('aria-pressed', String(tab.dataset.adminView === view)));
    if (!dashboard.open) dashboard.showModal();
    load();
}
