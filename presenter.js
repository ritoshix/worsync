import { firebaseConfig } from './firebase-config.js';
import { parseSections } from './chart-sections.js';
import { shiftedKeyName, keyUsesFlats, transposeChordLine } from './chart-music.js';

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

function paintFrame(frame, lyrics, { text = '', chart = '', blank = true, background = defaults, mode = 'lyrics', drummer = null } = {}) {
    frame.dataset.blank = String(blank);
    frame.dataset.mode = mode;
    frame.dataset.motion = ['drift', 'pulse', 'still'].includes(background.motion) ? background.motion : 'still';
    frame.style.setProperty('--background-first', background.first);
    frame.style.setProperty('--background-second', background.second);
    frame.style.setProperty('--motion-duration', `${background.speed}s`);
    lyrics.textContent = mode === 'chords' ? chart : text;
    if (!drummer || mode !== 'drummer') return;

    let panel = frame.querySelector('.projector-drummer');
    if (!panel) {
        panel = document.createElement('div');
        panel.className = 'projector-drummer';
        const title = document.createElement('span');
        const section = document.createElement('strong');
        const next = document.createElement('span');
        const beat = document.createElement('span');
        beat.className = 'projector-drummer-beat';
        beat.setAttribute('aria-hidden', 'true');
        const tempo = document.createElement('strong');
        panel.append(title, section, next, beat, tempo);
        frame.append(panel);
    }
    const [title, section, next, , tempo] = panel.children;
    title.textContent = drummer.title;
    section.textContent = drummer.section;
    next.textContent = `Next in chart · ${drummer.next}`;
    tempo.textContent = `${drummer.bpm} BPM`;
    frame.style.setProperty('--beat-interval', `${60 / drummer.bpm}s`);
}

function slidesFromChart(text) {
    return parseSections(text).flatMap((section, index, sections) => {
        const next = sections[index + 1]?.key || 'End of chart';
        const slides = [];
        let lyrics = [];
        let raw = [];
        function addSlide() {
            slides.push({ section: section.key, next, text: lyrics.join('\n'), raw });
            lyrics = [];
            raw = [];
        }
        for (const line of section.text.split('\n')) {
            if (!line.trim()) continue;
            if (lyrics.length >= 4) addSlide();
            raw.push(line);
            if (line.trimStart().startsWith('>')) continue;
            const lyric = line.replace(/<[^<>]+>/g, '').trim();
            if (lyric) lyrics.push(lyric);
        }
        if (raw.length || !slides.length) addSlide();
        return slides;
    });
}

function renderChordSlide(slide, shift, key) {
    const flats = keyUsesFlats(shiftedKeyName(key, shift));
    return slide.raw.map((line) => {
        const text = line.trimStart();
        if (text.startsWith('>')) {
            const chords = text.slice(1);
            return shift ? transposeChordLine(chords, shift, flats) : chords;
        }
        return line.replace(/<([^<>]+)>/g, (_, chords) =>
            `[${shift ? transposeChordLine(chords, shift, flats) : chords}]`);
    }).join('\n');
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
    let controlsRoom = false;
    let viewerUid = null;
    let followRequest = '';
    let songListSignature = '';
    let entries = [];

    const status = (message) => { $('presenterStatus').textContent = message; };
    const view = $('projectorView');
    try {
        const saved = localStorage.getItem('worsync_projector_view');
        if (['lyrics', 'chords', 'drummer'].includes(saved)) view.value = saved;
    } catch {}

    function makeFrame(slide, chart, blank) {
        if (!slide || !chart) return { type: 'frame', blank: true, background };
        const shared = room?.currentSongId === chart.id;
        const shift = shared ? Number(room.transposeOffset) || 0 : 0;
        const bpm = Math.min(300, Math.max(30, Number(shared ? room.songBpm ?? chart.bpm : chart.bpm) || 120));
        return {
            type: 'frame', text: slide.text, chart: renderChordSlide(slide, shift, chart.key),
            mode: view.value, blank, background,
            drummer: { title: chart.title || 'Untitled song', section: slide.section, next: slide.next, bpm }
        };
    }

    const sendOutput = () => {
        const frame = makeFrame(live, live?.chart, blackout);
        paintFrame($('livePreview'), $('livePreviewLyrics'), frame);
        channel.postMessage(frame);
    };
    view.addEventListener('change', () => {
        try { localStorage.setItem('worsync_projector_view', view.value); } catch {}
        updatePreview();
        sendOutput();
    });
    channel.onmessage = ({ data }) => { if (data?.type === 'ready') sendOutput(); };
    window.addEventListener('pagehide', () => channel.postMessage({ type: 'frame', blank: true, background }));

    function updatePreview() {
        const slide = slides[selected];
        paintFrame($('slidePreview'), $('slidePreviewLyrics'), makeFrame(slide, song, !slide));
        const canShow = controlsRoom || (song?.id === room?.currentSongId && slide?.section === room?.activeSection);
        $('takeLive').disabled = !slide || !connected || !canShow || syncing;
        $('takeLive').textContent = controlsRoom ? 'Go live' : 'Show slide';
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

    async function chooseSong(entry, followSection) {
        const request = ++songRequest;
        let chart = entry;
        if (typeof chart.text !== 'string') {
            try {
                const snapshot = await firestore.getDoc(firestore.doc(db, 'songsLibrary', entry.id));
                if (request !== songRequest) return;
                if (!snapshot.exists()) {
                    status('This song is no longer in the library.');
                    return false;
                }
                chart = { ...snapshot.data(), id: entry.id };
            } catch {
                if (request === songRequest) status('Could not load the selected song.');
                return;
            }
        }
        song = chart;
        slides = slidesFromChart(chart.text);
        const requestedSection = followSection ?? (room?.currentSongId === song.id ? room.activeSection : '');
        selected = Math.max(0, slides.findIndex(({ section }) => section === requestedSection));
        renderSongs();
        renderSlides();
        return true;
    }

    function projectSelected() {
        live = { ...slides[selected], songId: song.id, chart: song, index: selected };
        sendOutput();
        updatePreview();
    }

    async function followRoom() {
        if (syncing) return;
        const activeSongId = room?.currentSongId;
        const activeSection = room?.activeSection;
        if (!activeSongId) {
            if (live) {
                live = null;
                sendOutput();
                updatePreview();
            }
            return;
        }
        if (live?.songId === activeSongId && live?.section === activeSection) {
            sendOutput();
            return;
        }
        const cue = JSON.stringify([roomGeneration, activeSongId, activeSection]);
        if (followRequest === cue) return;
        followRequest = cue;
        try {
            if (song?.id !== activeSongId) {
                const entry = entries.find(({ id }) => id === activeSongId) || { id: activeSongId };
                if (!await chooseSong(entry, activeSection)) return;
            }
            if (followRequest !== cue || room?.currentSongId !== activeSongId || room.activeSection !== activeSection) return;
            selected = Math.max(0, slides.findIndex(({ section }) => section === activeSection));
            if (slides[selected]) projectSelected();
        } finally {
            if (followRequest === cue) followRequest = '';
        }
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
        controlsRoom = false;
        viewerUid = null;
        followRequest = '';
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

    async function connect() {
        const roomCode = $('presenterRoomCode').value.trim().toUpperCase();
        if (!/^[A-Z0-9_-]{3,20}$/.test(roomCode)) return status('Enter a valid WorSync room code.');
        disconnect(`Connecting to ${roomCode}…`);
        const generation = roomGeneration;
        if (!auth.currentUser) {
            $('presenterConnectButton').disabled = true;
            try {
                await firebaseAuth.signInAnonymously(auth);
            } catch {
                status('Could not start a guest session. Sign in to WorSync and try again.');
                return;
            } finally {
                $('presenterConnectButton').disabled = false;
            }
        }
        if (generation !== roomGeneration) return;
        const uid = auth.currentUser?.uid;
        viewerUid = uid;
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
            if (auth.currentUser?.uid !== uid) return disconnect('Your WorSync session changed. Connect again to continue.');
            controlsRoom = data.hostUid === uid;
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
                    if (!data.currentSongId && entries.length) chooseSong(entries[0]);
                    else if (!entries.length && !data.currentSongId) {
                        ++songRequest;
                        song = null;
                        slides = [];
                        renderSlides();
                    }
                }
            }
            updatePreview();
            if (!syncing) {
                status(entries.length ? `Connected to ${roomCode} · ${controlsRoom ? 'Host controls' : 'Following room host'}`
                    : `Connected to ${roomCode}. Add songs to its setlist in WorSync.`);
                followRoom();
            }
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
        const sameSection = room.currentSongId === id && room.activeSection === slide.section;
        if (!controlsRoom && !sameSection) return;
        blackout = false;
        projectSelected();
        if (sameSection) return;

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
        if (viewerUid && user?.uid !== viewerUid) disconnect('Your WorSync session changed. Connect again to continue.');
    });
    $('presenterConnectButton').disabled = false;
    $('roomConnect').addEventListener('submit', (event) => { event.preventDefault(); connect(); });
    const existing = params.get('room');
    if (existing) {
        $('presenterRoomCode').value = existing;
        connect();
    } else if (!auth.currentUser) {
        status('Enter a room code to follow the host. Sign in to WorSync first if you want host controls.');
    }
}

const output = params.get('output');
if (/^[0-9a-f-]{36}$/i.test(output || '')) bootProjector(output);
else bootPresenter().catch(() => {
    $('presenterStatus').textContent = 'Could not start Presenter. Check your connection and reload.';
});
