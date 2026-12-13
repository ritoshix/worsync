import { firebaseConfig } from './firebase-config.js';
import { parseSections } from './chart-sections.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const defaults = { first: '#102b53', second: '#351c52', motion: 'drift', speed: 18 };

function readBackground() {
    try {
        return { ...defaults, ...JSON.parse(localStorage.getItem('worsync_projector_background')) };
    } catch {
        return { ...defaults };
    }
}

function paintFrame(frame, lyrics, { text = '', blank = true, background = defaults } = {}) {
    frame.dataset.blank = String(blank);
    frame.dataset.motion = ['drift', 'pulse', 'still'].includes(background.motion) ? background.motion : 'still';
    frame.style.setProperty('--background-first', background.first);
    frame.style.setProperty('--background-second', background.second);
    frame.style.setProperty('--motion-duration', `${background.speed}s`);
    lyrics.textContent = text;
}

function slidesFromChart(text) {
    return parseSections(text).flatMap((section) => {
        const lyrics = section.text.split('\n')
            .filter((line) => !line.trimStart().startsWith('>'))
            .map((line) => line.replace(/<[^<>]+>/g, '').trim())
            .filter(Boolean);
        if (!lyrics.length) return [{ section: section.key, text: '' }];
        const slides = [];
        for (let i = 0; i < lyrics.length; i += 4) {
            slides.push({ section: section.key, text: lyrics.slice(i, i + 4).join('\n') });
        }
        return slides;
    });
}

function bootProjector(code) {
    $('presenterHeader').classList.add('hidden');
    $('presenterWorkspace').classList.add('hidden');
    $('projectorOutput').classList.remove('hidden');
    document.title = 'WorSync Projector';
    const channel = new BroadcastChannel(`worsync-projector-${code}`);
    channel.onmessage = ({ data }) => {
        if (data?.type === 'frame') paintFrame($('projectorFrame'), $('projectorLyrics'), data);
    };
    channel.postMessage({ type: 'ready' });
    $('projectorFullscreen').addEventListener('click', async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
        } catch {
            $('projectorFullscreen').textContent = 'Use browser fullscreen';
        }
    });
    document.addEventListener('fullscreenchange', () => {
        $('projectorFullscreen').textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
    });
}

async function bootPresenter() {
    const background = readBackground();
    let code = crypto.randomUUID();
    try {
        code = sessionStorage.getItem('worsync_projector_channel') || code;
        sessionStorage.setItem('worsync_projector_channel', code);
    } catch {}
    const channel = new BroadcastChannel(`worsync-projector-${code}`);
    let room = null;
    let roomRef = null;
    let unsubscribe = null;
    let roomGeneration = 0;
    let songRequest = 0;
    let song = null;
    let slides = [];
    let selected = 0;
    let live = null;
    let blackout = false;
    let syncing = false;
    let connected = false;
    let songListSignature = '';
    let entries = [];

    const status = (message) => { $('presenterStatus').textContent = message; };
    const sendOutput = () => {
        const frame = { type: 'frame', text: live?.text || '', blank: !live || blackout, background };
        paintFrame($('livePreview'), $('livePreviewLyrics'), frame);
        channel.postMessage(frame);
    };
    channel.onmessage = ({ data }) => { if (data?.type === 'ready') sendOutput(); };
    window.addEventListener('pagehide', () => channel.postMessage({ type: 'frame', blank: true, background }));

    function updatePreview() {
        const slide = slides[selected];
        paintFrame($('slidePreview'), $('slidePreviewLyrics'), { text: slide?.text || '', blank: !slide, background });
        $('takeLive').disabled = !slide || !connected || syncing;
        $('slidePrevious').disabled = !slide || selected === 0;
        $('slideNext').disabled = !slide || selected >= slides.length - 1;
        $('blankProjector').disabled = !live;
        $('blankProjector').textContent = blackout ? 'Show projector' : 'Blackout';
        $('blankProjector').setAttribute('aria-pressed', String(blackout));
        for (const button of $('presenterSlides').children) {
            const index = Number(button.dataset.slideIndex);
            button.setAttribute('aria-pressed', String(index === selected));
            if (live?.songId === song?.id && live?.index === index) button.setAttribute('aria-current', 'true');
            else button.removeAttribute('aria-current');
        }
    }

    function renderSlides() {
        $('presenterChartTitle').textContent = song?.title || 'Song slides';
        $('presenterSlides').replaceChildren(...slides.map((slide, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'presenter-slide';
            button.dataset.slideIndex = index;
            const title = document.createElement('strong');
            title.textContent = `${index + 1}. ${slide.section}`;
            const body = document.createElement('span');
            body.dataset.slideLines = '';
            body.textContent = slide.text || 'Instrumental';
            button.append(title, body);
            button.addEventListener('click', () => { selected = index; updatePreview(); });
            return button;
        }));
        updatePreview();
    }

    const backgroundFields = {
        first: $('backgroundFirst'), second: $('backgroundSecond'),
        motion: $('backgroundMotion'), speed: $('backgroundSpeed')
    };
    for (const [field, input] of Object.entries(backgroundFields)) {
        input.value = background[field];
        input.addEventListener('input', () => {
            background[field] = input.value;
            $('backgroundSpeedLabel').textContent = `${background.speed} s`;
            try { localStorage.setItem('worsync_projector_background', JSON.stringify(background)); } catch {}
            updatePreview();
            sendOutput();
        });
    }
    $('backgroundSpeedLabel').textContent = `${background.speed} s`;
    $('openProjector').addEventListener('click', () => {
        const url = new URL('presenter.html', location.href);
        url.searchParams.set('output', code);
        const opened = window.open(url, `worsync-projector-${code}`, 'popup,width=960,height=540');
        if (!opened) status('Allow popups for WorSync to open the projector window.');
    });
    $('slidePrevious').addEventListener('click', () => { if (selected > 0) { selected--; updatePreview(); } });
    $('slideNext').addEventListener('click', () => { if (selected < slides.length - 1) { selected++; updatePreview(); } });
    $('blankProjector').addEventListener('click', () => {
        if (!live) return;
        blackout = !blackout;
        sendOutput();
        updatePreview();
    });
    document.addEventListener('keydown', (event) => {
        if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
            event.target.closest?.('input, select, textarea')) return;
        if (event.key === 'Enter' && event.target.closest?.('button, a')) return;
        const keys = { arrowleft: 'slidePrevious', arrowright: 'slideNext', enter: 'takeLive', b: 'blankProjector' };
        const action = keys[event.key.toLowerCase()];
        if (action) {
            event.preventDefault();
            $(action).click();
        }
    });

    const [firebaseApp, firebaseAuth, firestore] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js')
    ]);
    const app = firebaseApp.initializeApp(firebaseConfig);
    const auth = firebaseAuth.getAuth(app);
    const db = firestore.getFirestore(app);
    await auth.authStateReady();

    function renderSongs() {
        $('presenterSongs').replaceChildren(...entries.map((entry) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-ghost btn-sm';
            button.textContent = entry.title || entry.id;
            button.setAttribute('aria-pressed', String(entry.id === song?.id));
            button.addEventListener('click', () => chooseSong(entry));
            return button;
        }));
    }

    async function chooseSong(entry) {
        const request = ++songRequest;
        let chart = entry;
        if (typeof chart.text !== 'string') {
            try {
                const snapshot = await firestore.getDoc(firestore.doc(db, 'songsLibrary', entry.id));
                if (request !== songRequest) return;
                if (!snapshot.exists()) {
                    status('This song is no longer in the library.');
                    return;
                }
                chart = { ...snapshot.data(), id: entry.id };
            } catch {
                if (request === songRequest) status('Could not load the selected song.');
                return;
            }
        }
        song = chart;
        slides = slidesFromChart(chart.text);
        const active = room?.currentSongId === song.id ? slides.findIndex(({ section }) => section === room.activeSection) : -1;
        selected = Math.max(0, active);
        renderSongs();
        renderSlides();
    }

    function disconnect(message) {
        ++roomGeneration;
        ++songRequest;
        if (unsubscribe) unsubscribe();
        unsubscribe = null;
        room = null;
        roomRef = null;
        connected = false;
        syncing = false;
        song = null;
        slides = [];
        entries = [];
        live = null;
        songListSignature = '';
        renderSongs();
        renderSlides();
        sendOutput();
        status(message);
    }

    function connect() {
        const roomCode = $('presenterRoomCode').value.trim().toUpperCase();
        if (!/^[A-Z0-9_-]{3,20}$/.test(roomCode)) return status('Enter a valid WorSync room code.');
        const uid = auth.currentUser?.uid;
        if (!uid) return status('Open WorSync and sign in as the room host in this browser.');
        disconnect(`Connecting to ${roomCode}…`);
        const generation = roomGeneration;
        roomRef = firestore.doc(db, 'jamRooms', roomCode);
        unsubscribe = firestore.onSnapshot(roomRef, { includeMetadataChanges: true }, (snapshot) => {
            if (generation !== roomGeneration) return;
            if (snapshot.metadata.fromCache) {
                connected = false;
                updatePreview();
                status('Waiting for live room sync. The projector keeps its last slide.');
                return;
            }
            const data = snapshot.data();
            if (!data || ['ended', 'deleting'].includes(data.status)) return disconnect('This room is closed or unavailable.');
            if (data.hostUid !== uid || auth.currentUser?.uid !== uid) return disconnect('Connect using the same WorSync account that hosts this room.');
            if (!room) {
                const url = new URL(location.href);
                url.searchParams.set('room', roomCode);
                history.replaceState(null, '', url);
            }
            connected = true;
            room = data;
            const embedded = Array.isArray(data.setlistSongs) ? data.setlistSongs : [];
            const ids = Array.isArray(data.setlist) ? data.setlist : embedded.map((entry) => entry.id);
            const signature = JSON.stringify([ids, embedded]);
            if (signature !== songListSignature) {
                songListSignature = signature;
                const byId = new Map(embedded.map((entry) => [entry.id, entry]));
                entries = ids.map((id) => byId.get(id) || { id });
                renderSongs();
                if (!entries.some((entry) => entry.id === song?.id)) {
                    const start = entries.find((entry) => entry.id === data.currentSongId) || entries[0];
                    if (start) chooseSong(start);
                    else {
                        ++songRequest;
                        song = null;
                        slides = [];
                        renderSlides();
                    }
                }
            }
            updatePreview();
            if (!syncing) status(entries.length ? `Connected to ${roomCode} · ${entries.length} songs`
                : `Connected to ${roomCode}. Add songs to its setlist in WorSync.`);
        }, () => {
            if (generation === roomGeneration) disconnect('Live room access was lost. Connect again to retry.');
        });
    }

    $('takeLive').addEventListener('click', async () => {
        const slide = slides[selected];
        if (!slide || !song || !connected || syncing) return;
        const { id, bpm } = song;
        const generation = roomGeneration;
        const ref = roomRef;
        live = { ...slide, songId: id, index: selected };
        blackout = false;
        sendOutput();
        updatePreview();
        if (room.currentSongId === id && room.activeSection === slide.section) return;

        syncing = true;
        updatePreview();
        status('Sending the live song and section to phones…');
        try {
            await firestore.runTransaction(db, async (transaction) => {
                const snapshot = await transaction.get(ref);
                const current = snapshot.data();
                if (!current || current.hostUid !== auth.currentUser?.uid ||
                    ['ended', 'deleting'].includes(current.status)) throw new Error('Room is unavailable');
                const fields = { activeSection: slide.section, updatedAt: Date.now() };
                if (current.currentSongId !== id) {
                    fields.currentSongId = id;
                    fields.transposeOffset = 0;
                    fields.songBpm = Math.min(300, Math.max(30, Number(bpm) || 120));
                }
                transaction.update(ref, fields);
            });
            if (generation === roomGeneration) status(`Live · ${slide.section} synced to phones`);
        } catch {
            if (generation === roomGeneration) status('The projector is live, but phones could not sync. Reconnect and take the slide live again.');
        } finally {
            if (generation === roomGeneration) {
                syncing = false;
                updatePreview();
            }
        }
    });

    firebaseAuth.onAuthStateChanged(auth, (user) => {
        if (room && room.hostUid !== user?.uid) disconnect('Sign in to WorSync as the room host to continue.');
    });
    $('presenterConnectButton').disabled = false;
    $('roomConnect').addEventListener('submit', (event) => { event.preventDefault(); connect(); });
    const existing = params.get('room');
    if (existing) {
        $('presenterRoomCode').value = existing;
        connect();
    } else if (!auth.currentUser) {
        status('Open WorSync and sign in as the room host, then enter your room code here.');
    }
}

const output = params.get('output');
if (/^[0-9a-f-]{36}$/i.test(output || '')) bootProjector(output);
else bootPresenter().catch(() => {
    $('presenterStatus').textContent = 'Could not start Presenter. Check your connection and reload.';
});
