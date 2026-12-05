import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, getDoc, getDocs, onSnapshot, updateDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyBOZIHmxS_CXwTAzt6dqnDf975BPyiD_uw",
    authDomain: "worsync.firebaseapp.com",
    projectId: "worsync",
    storageBucket: "worsync.firebasestorage.app",
    messagingSenderId: "895924376915",
    appId: "1:895924376915:web:4b5976dd8babc37b3dbda6",
    measurementId: "G-45FS4H1890"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* =====================================================================
   HELPERS
   ===================================================================== */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clampBpm = (n) => Math.min(300, Math.max(30, parseInt(n) || 120));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toast(message, type = 'info') {
    let box = $('toastBox');
    if (!box) {
        box = document.createElement('div');
        box.id = 'toastBox';
        box.className = 'fixed top-4 left-1/2 -translate-x-1/2 z-[200] flex flex-col gap-2 items-center pointer-events-none w-[92%] max-w-sm';
        document.body.appendChild(box);
    }
    const colors = {
        info: 'bg-slate-700 text-slate-100 border-slate-500',
        success: 'bg-emerald-600 text-white border-emerald-400',
        error: 'bg-rose-600 text-white border-rose-400'
    };
    const el = document.createElement('div');
    el.className = `border px-3 py-2 rounded-lg text-xs font-medium shadow-xl ${colors[type] || colors.info}`;
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => {
        el.style.transition = 'opacity .3s';
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 300);
    }, 3000);
}

/* =====================================================================
   AUTH (never blocks the app from loading, so it still starts offline)
   ===================================================================== */
let participantId = 'guest_' + Math.random().toString(36).substring(2, 9);
let authPromise = null;

function ensureAuth() {
    if (auth.currentUser) return Promise.resolve(auth.currentUser);
    if (!authPromise) {
        authPromise = Promise.race([
            signInAnonymously(auth).then((cred) => cred.user),
            sleep(8000).then(() => null)
        ]).catch((err) => {
            console.warn('Anonymous sign-in failed:', err);
            return null;
        }).finally(() => { authPromise = null; });
    }
    return authPromise;
}

onAuthStateChanged(auth, (user) => {
    if (user) {
        participantId = user.uid;
        attachLibraryListener();
    }
});
window.addEventListener('offline', () => renderRecentSongs());
window.addEventListener('online', () => {
    renderRecentSongs(); ensureAuth().then(attachLibraryListener).then(uploadPendingSongs); });

/* =====================================================================
   STATE
   ===================================================================== */
let currentRoomId = "";
let isHost = false;
let hostForceFollow = true;
let liveStageEnabled = false;
let stagePreviewOpen = false;
let isDrummerMode = false;
let cloudSongsLibrary = [];
let personalSetlist = [];            // host / solo setlist (saved on this device)
let roomSetlist = [];                // setlist received from the host (participants only, never saved)
let currentSong = null;
let currentTransposeOffset = 0;      // shared room key offset for the song on screen (host-controlled)
const savedPersonalTranspose = Number.parseInt(localStorage.getItem('worsync_personal_transpose') || '0', 10);
let personalCapoOffset = Number.isFinite(savedPersonalTranspose) ? ((savedPersonalTranspose % 12) + 12) % 12 : 0;
let currentSongBpm = 120;
let currentSectionKey = "";

let metronomeTimer = null;
let isAutoScrolling = false;
let autoScrollInterval = null;
let heartbeatTimer = null;
let hostHeartbeatTimer = null;
let presenceUnsub = null;
let roomUnsub = null;
const ROOM_SESSION_KEY = "worsync_active_room";
let libraryUnsub = null;
let lastRenderSig = '';
let lastRenderedSongId = null;
let lastRoomData = null;
let lastSetlistSig = '';
let resolvedIdsSig = '';
let pendingSongFetchId = '';
let liveCloudSongs = null;           // songs straight from the cloud (null = no live cloud data, e.g. offline)
let pendingSongs = [];               // songs created on this device that the cloud doesn't have yet
let uploadingPending = false;
try { pendingSongs = JSON.parse(localStorage.getItem('worsync_pending_songs')) || []; } catch (e) { pendingSongs = []; }
if (!Array.isArray(pendingSongs)) pendingSongs = [];
let embedSongsInRoom = true;         // falls back to ids-only if Firestore rules reject the extra field

/* MUSIC-START ---------------------------------------------------------
   Pure music logic (no DOM / Firebase)
   ------------------------------------------------------------------- */
const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT  = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const MAJOR_FLAT_PCS = new Set([1, 3, 5, 8, 10]);      // Db Eb F Ab Bb
const MINOR_FLAT_PCS = new Set([0, 2, 3, 5, 7, 10]);   // Cm Dm Ebm Fm Gm Bbm
const mod12 = (n) => ((n % 12) + 12) % 12;
const noteIndex = (n) => { const i = SHARP.indexOf(n); return i !== -1 ? i : FLAT.indexOf(n); };

// "am" -> "Am", "BB" -> "Bb", "f#m" -> "F#m"; anything unusable -> "C"
function normalizeKey(raw) {
    const m = /^\s*([A-Ga-g])([#bB]?)(m?)/.exec(raw || '');
    if (!m) return 'C';
    const root = m[1].toUpperCase() + m[2].replace('B', 'b');
    if (noteIndex(root) === -1) return 'C';
    return root + m[3];
}

function parseKey(key) {
    const m = /^([A-G][#b]?)(m?)/.exec(normalizeKey(key));
    return { root: m[1], minor: m[2] === 'm' };
}

const semitoneOf = (key) => noteIndex(parseKey(key).root);

function keyUsesFlats(keyName) {
    const { root, minor } = parseKey(keyName);
    const pc = noteIndex(root);
    return minor ? MINOR_FLAT_PCS.has(pc) : MAJOR_FLAT_PCS.has(pc);
}

function shiftedKeyName(key, shift) {
    const { root, minor } = parseKey(key);
    const pc = mod12(noteIndex(root) + shift);
    const flats = minor ? MINOR_FLAT_PCS.has(pc) : MAJOR_FLAT_PCS.has(pc);
    return (flats ? FLAT : SHARP)[pc] + (minor ? 'm' : '');
}

const CHORD_RE = /^([A-G][#b]?)([^\s\/]*)(?:\/([A-G][#b]?))?$/;

// Transposes the root AND the bass note of slash chords (C/E -> D/F#), keeps any suffix (m7b5, sus4, #9 ...)
function transposeChordToken(tok, shift, flats) {
    const m = CHORD_RE.exec(tok);
    if (!m) return tok;
    const rootIdx = noteIndex(m[1]);
    if (rootIdx === -1) return tok;
    const names = flats ? FLAT : SHARP;
    let out = names[mod12(rootIdx + shift)] + m[2];
    if (m[3]) {
        const bassIdx = noteIndex(m[3]);
        out += '/' + (bassIdx === -1 ? m[3] : names[mod12(bassIdx + shift)]);
    }
    return out;
}

// Transposes a ">" chord line and keeps chords lined up over the lyrics
function transposeChordLine(line, shift, flats) {
    return line.replace(/(\S+)(\s*)/g, (full, tok, sp) => {
        const t = transposeChordToken(tok, shift, flats);
        if (t === tok) return full;
        const diff = t.length - tok.length;
        let spaces = sp;
        if (sp.length) {
            spaces = diff > 0 ? sp.slice(0, Math.max(1, sp.length - diff)) : sp + ' '.repeat(-diff);
        }
        return t + spaces;
    });
}

function renderLyricLine(line, shift, flats) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('>')) {
        const raw = trimmed.slice(1);
        const body = shift ? transposeChordLine(raw, shift, flats) : raw;
        return `<span class="chord-line">${esc(body)}</span>`;
    }
    let out = '', last = 0, m;
    const re = /<([^<>]+)>/g;
    while ((m = re.exec(line))) {
        out += esc(line.slice(last, m.index));
        const chords = shift ? m[1].replace(/\S+/g, (t) => transposeChordToken(t, shift, flats)) : m[1];
        out += `<span class="chord-line font-bold">${esc(chords)}</span>`;
        last = re.lastIndex;
    }
    return out + esc(line.slice(last));
}

// Repeated headings stay separate: "Chorus", "Chorus (2)", ...
function parseSections(text) {
    const sections = [];
    const used = {};
    let cur = { name: 'Intro', lines: [] };
    const push = () => {
        if (!cur.lines.some((l) => l.trim() !== '')) return;
        used[cur.name] = (used[cur.name] || 0) + 1;
        const key = used[cur.name] > 1 ? `${cur.name} (${used[cur.name]})` : cur.name;
        sections.push({ key, name: cur.name, text: cur.lines.join('\n') });
    };
    (text || '').split('\n').forEach((line) => {
        const t = line.trim();
        if (t.startsWith('[') && t.endsWith(']') && t.length > 2) {
            push();
            cur = { name: t.slice(1, -1).trim() || 'Section', lines: [] };
        } else {
            cur.lines.push(line);
        }
    });
    push();
    return sections;
}
/* MUSIC-END */

function getFirstSectionKey(song) {
    if (!song || !song.text) return 'Intro';
    const first = parseSections(song.text)[0];
    return first ? first.key : 'Intro';
}


/* =====================================================================
   LOCAL READING + COLLAPSIBLE TOOL CONTROLS
   ===================================================================== */
const LYRICS_FONT_KEY = 'worsync_lyrics_font_size';
const HOST_PANEL_KEY = 'worsync_host_panel_collapsed';
const TOP_TOOLS_KEY = 'worsync_top_tools_collapsed';

function clampLyricsFontSize(value) {
    const size = Math.round(Number(value) / 2) * 2;
    return Math.min(40, Math.max(14, Number.isFinite(size) ? size : 18));
}

function applyLyricsFontSize(value) {
    const size = clampLyricsFontSize(value);
    document.documentElement.style.setProperty('--ws-lyrics-font-size', size + 'px');
    const display = $('lyricsFontSizeValue');
    if (display) display.textContent = size + ' px';
    localStorage.setItem(LYRICS_FONT_KEY, String(size));
}

function initCollapsibleControls() {
    const savedSize = Number(localStorage.getItem(LYRICS_FONT_KEY) || 18);
    applyLyricsFontSize(savedSize);

    const hostCollapsed = localStorage.getItem(HOST_PANEL_KEY) === 'true';
    const hostPanel = $('floatingHostController');
    if (hostPanel) hostPanel.classList.toggle('host-controller-collapsed', hostCollapsed);
    const hostToggle = $('hostControllerToggle');
    if (hostToggle) {
        hostToggle.setAttribute('aria-expanded', String(!hostCollapsed));
        hostToggle.setAttribute('aria-label', hostCollapsed ? 'Expand Host section controls' : 'Collapse Host section controls');
    }

    const topCollapsed = localStorage.getItem(TOP_TOOLS_KEY);
    const shouldCollapseTop = topCollapsed === null ? window.matchMedia('(max-width: 767px)').matches : topCollapsed === 'true';
    const topPanel = $('topToolsPanel');
    if (topPanel) topPanel.classList.toggle('top-tools-collapsed', shouldCollapseTop);
    const topToggle = $('topToolsToggle');
    if (topToggle) {
        topToggle.setAttribute('aria-expanded', String(!shouldCollapseTop));
        topToggle.textContent = shouldCollapseTop ? '☰ Tools' : '⌃ Hide Tools';
    }
}

window.changeLyricsFontSize = (direction) => {
    const current = clampLyricsFontSize(localStorage.getItem(LYRICS_FONT_KEY) || 18);
    applyLyricsFontSize(current + (direction * 2));
};

window.toggleHostController = () => {
    const panel = $('floatingHostController');
    if (!panel) return;
    const collapsed = panel.classList.toggle('host-controller-collapsed');
    localStorage.setItem(HOST_PANEL_KEY, String(collapsed));
    const toggle = $('hostControllerToggle');
    if (toggle) {
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.setAttribute('aria-label', collapsed ? 'Expand Host section controls' : 'Collapse Host section controls');
        toggle.innerHTML = collapsed ? '‹' : '›';
    }
};

window.toggleTopTools = () => {
    const panel = $('topToolsPanel');
    if (!panel) return;
    const collapsed = panel.classList.toggle('top-tools-collapsed');
    localStorage.setItem(TOP_TOOLS_KEY, String(collapsed));
    const toggle = $('topToolsToggle');
    if (toggle) {
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.textContent = collapsed ? '☰ Tools' : '⌃ Hide Tools';
    }
};

/* =====================================================================
   STARTUP
   ===================================================================== */
function init() {
    initCollapsibleControls();
    loadPersonalSetlist();
    initGlobalCloudLibrary();
    registerServiceWorker();
    ensureAuth().then(async (user) => {
        attachLibraryListener();
        // Restore the room first; queued uploads must never block room recovery.
        if (user) await restoreRoomSession(user);
        uploadPendingSongs().catch((err) => console.warn("Pending song upload will retry later:", err));
    });

    [['hostCodeInput', 'createRoomAsHost'], ['participantCodeInput', 'joinRoomAsParticipant']].forEach(([id, fn]) => {
        const el = $(id);
        if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') window[fn](); });
    });
}

function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }
}

const canEditSetlist = () => !currentRoomId || isHost;
// Participants see the host's list; host and solo users see their own
const getSetlist = () => (currentRoomId && !isHost ? roomSetlist : personalSetlist);
const findSong = (id) => getSetlist().find((s) => s.id === id) || personalSetlist.find((s) => s.id === id) || cloudSongsLibrary.find((s) => s.id === id);

function loadPersonalSetlist() {
    const savedSetlist = localStorage.getItem('worsync_personal_setlist');
    if (savedSetlist) {
        try { personalSetlist = JSON.parse(savedSetlist); } catch (e) { personalSetlist = []; }
        if (!Array.isArray(personalSetlist)) personalSetlist = [];
    } else {
        personalSetlist = [];
        localStorage.setItem('worsync_personal_setlist', JSON.stringify(personalSetlist));
    }

    if (personalSetlist.length > 0) {
        applySong(personalSetlist[0], 0);
        renderSongContent();
    }
    renderSetlistUI();
    updateArtistSuggestions();
    renderRecentSongs();
}

function savePersonalSetlist() {
    localStorage.setItem('worsync_personal_setlist', JSON.stringify(personalSetlist));
    renderSetlistUI();
    updateArtistSuggestions();
    renderRecentSongs();
}

function updateArtistSuggestions() {
    const datalist = $('artistSuggestions');
    if (!datalist) return;
    datalist.innerHTML = '';
    const artists = [...new Set(cloudSongsLibrary.map((s) => s.artist).filter(Boolean))];
    artists.forEach((artist) => {
        const opt = document.createElement('option');
        opt.value = artist;
        datalist.appendChild(opt);
    });
}

/* =====================================================================
   CLOUD LIBRARY
   ===================================================================== */
function initGlobalCloudLibrary() {
    // Show cached data immediately; the live listener (attached once sign-in is ready)
    // supplies the initial snapshot and every later addition, edit and deletion.
    const cachedCloud = localStorage.getItem('worsync_cloud_cache');
    if (cachedCloud) {
        try {
            const parsed = JSON.parse(cachedCloud);
            cloudSongsLibrary = Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            cloudSongsLibrary = [];
        }
    }
    cloudSongsLibrary = mergeWithPending(cloudSongsLibrary);
    renderRecentSongs();
}

function attachLibraryListener() {
    if (libraryUnsub) return;
    libraryUnsub = onSnapshot(collection(db, "songsLibrary"), (snapshot) => {
        const cloudDocs = snapshot.docs.map((songDoc) => ({ id: songDoc.id, ...songDoc.data() }));
        liveCloudSongs = snapshot.metadata.fromCache ? null : cloudDocs;
        cloudSongsLibrary = mergeWithPending(cloudDocs);
        try {
            localStorage.setItem('worsync_cloud_cache', JSON.stringify(cloudSongsLibrary));
        } catch (cacheError) {
            console.warn('Could not update local cloud-song cache.', cacheError);
        }
        updateArtistSuggestions();
        renderRecentSongs();
        const modal = $('cloudBrowserModal');
        if ($('cloudSearchInput') && modal && !modal.classList.contains('hidden')) filterCloudSongs();
    }, (err) => {
        // Offline or not signed in yet: keep showing cached and local songs, retry later
        console.warn('Live cloud library unavailable; showing local songs.', err);
        liveCloudSongs = null;
        if (libraryUnsub) { libraryUnsub(); libraryUnsub = null; }
        renderRecentSongs();
    });
}

function savePendingSongs() {
    try { localStorage.setItem('worsync_pending_songs', JSON.stringify(pendingSongs)); } catch (e) { /* storage full */ }
}

// Cloud songs + songs made on this device that haven't reached the cloud yet.
// Songs the cloud already has are dropped from the pending list.
function mergeWithPending(cloudList) {
    const cloudIds = new Set(cloudList.map((s) => s.id));
    const before = pendingSongs.length;
    pendingSongs = pendingSongs.filter((p) => !cloudIds.has(p.id));
    if (pendingSongs.length !== before) savePendingSongs();
    return [...cloudList, ...pendingSongs];
}

// Uploads waiting songs in the background. Safe to call any time; retries when back online.
async function uploadPendingSongs() {
    if (uploadingPending || pendingSongs.length === 0) return;
    uploadingPending = true;
    try {
        const user = await ensureAuth();
        if (!user) return;
        for (const song of [...pendingSongs]) {
            try {
                await setDoc(doc(db, "songsLibrary", song.id), song);
                pendingSongs = pendingSongs.filter((p) => p.id !== song.id);
                savePendingSongs();
                renderRecentSongs();
                toast(`"${song.title}" saved to the cloud.`, 'success');
            } catch (e) {
                console.warn('Upload failed, will retry later:', song.id, e);
            }
        }
    } finally {
        uploadingPending = false;
    }
}

function songAddedTime(song) {
    const value = song.createdAt || song.addedAt || 0;
    if (typeof value === 'number') return value;
    if (value && typeof value.toMillis === 'function') return value.toMillis();
    if (value && typeof value.seconds === 'number') return value.seconds * 1000;
    return Date.parse(value) || 0;
}

function getRecentCloudSongs(limit = 6) {
    // Online: show what is really in the cloud.
    if (navigator.onLine && liveCloudSongs) {
        return [...liveCloudSongs]
            .sort((a, b) => songAddedTime(b) - songAddedTime(a))
            .slice(0, limit);
    }
    // Offline (or cloud not reachable): fall back to the songs saved on this device.
    // Include this device's saved setlist as an offline fallback, then let cloud
    // records take precedence when the same song ID exists in both places.
    const merged = new Map();
    [...personalSetlist, ...cloudSongsLibrary].forEach((song) => {
        if (song && song.id) merged.set(song.id, song);
    });
    return [...merged.values()]
        .sort((a, b) => songAddedTime(b) - songAddedTime(a))
        .slice(0, limit);
}

function renderRecentSongs() {
    const container = $('recentSongsList');
    if (!container) return;
    const recent = getRecentCloudSongs(6);
    container.innerHTML = '';
    if (!recent.length) {
        container.innerHTML = navigator.onLine
            ? '<p class="text-xs text-slate-500 py-3">Loading songs from the cloud…</p>'
            : '<p class="text-xs text-slate-500 py-3">You\'re offline and no songs are saved on this device yet.</p>';
        return;
    }
    recent.forEach((song) => {
        const card = document.createElement('div');
        card.className = 'flex items-center justify-between gap-3 bg-slate-900/80 border border-slate-700 rounded-lg px-3 py-2';
        const info = document.createElement('div');
        info.className = 'min-w-0';
        const title = document.createElement('p');
        title.className = 'text-sm font-semibold text-white truncate';
        title.textContent = song.title || 'Untitled song';
        const meta = document.createElement('p');
        meta.className = 'text-[11px] text-slate-400 truncate';
        const waiting = pendingSongs.some((p) => p.id === song.id);
        meta.textContent = `${song.artist || 'Unknown artist'} · ${song.key || 'C'} · ${song.bpm || 120} BPM${waiting ? ' · uploading…' : ''}`;
        info.append(title, meta);
        card.append(info);
        container.appendChild(card);
    });
}

window.manualSyncCloud = async () => {
    try {
        await ensureAuth();
        const querySnapshot = await getDocs(collection(db, "songsLibrary"));
        const previousIds = new Set(cloudSongsLibrary.map((song) => song.id));
        const cloudDocs = querySnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        liveCloudSongs = cloudDocs;
        cloudSongsLibrary = mergeWithPending(cloudDocs);
        const count = cloudSongsLibrary.filter((song) => !previousIds.has(song.id)).length;
        localStorage.setItem('worsync_cloud_cache', JSON.stringify(cloudSongsLibrary));
        renderCloudBrowserList(cloudSongsLibrary);
        renderRecentSongs();
        updateArtistSuggestions();
        toast(`Synced! Found ${count} new song(s) from the cloud.`, 'success');
    } catch (e) {
        toast("Sync failed. Please check your network connection.", 'error');
    }
};

window.openCloudBrowser = () => {
    if (!canEditSetlist()) return toast("Only the Host can add songs to the setlist for this room!", 'error');
    $('cloudBrowserModal').classList.remove('hidden');
    renderCloudBrowserList(cloudSongsLibrary);
};

window.closeCloudBrowser = () => $('cloudBrowserModal').classList.add('hidden');

window.filterCloudSongs = () => {
    const query = ($('cloudSearchInput').value || '').toLowerCase();
    const filtered = cloudSongsLibrary.filter((song) =>
        (song.title || '').toLowerCase().includes(query) || (song.artist || '').toLowerCase().includes(query)
    );
    renderCloudBrowserList(filtered);
};

function renderCloudBrowserList(list) {
    list = [...list].sort((a, b) => songAddedTime(b) - songAddedTime(a));
    const container = $('cloudSongList');
    container.innerHTML = '';
    if (list.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-500 text-center py-4">No songs found in cloud library.</p>`;
        return;
    }

    list.forEach((song) => {
        const isInSetlist = personalSetlist.some((s) => s.id === song.id);
        const item = document.createElement('div');
        item.className = "bg-slate-900 border border-slate-700 p-2.5 rounded flex justify-between items-center text-xs";
        item.innerHTML = `<div><p class="font-bold text-white">${esc(song.title)}</p><p class="text-slate-400 text-[10px]">${esc(song.artist)} • Key: <span class="text-amber-400">${esc(song.key || 'C')}</span> • BPM: <span class="text-emerald-400">${esc(song.bpm || 120)}</span></p></div>`;

        const btn = document.createElement('button');
        if (isInSetlist) {
            btn.className = "bg-slate-700 text-slate-400 px-2.5 py-1 rounded text-[10px] cursor-not-allowed";
            btn.innerText = "Added";
            btn.disabled = true;
        } else {
            btn.className = "bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold px-2.5 py-1 rounded text-[10px] transition";
            btn.innerText = "+ Add";
            btn.onclick = () => addSongToPersonalSetlist(song);
        }
        item.appendChild(btn);
        container.appendChild(item);
    });
}

/* =====================================================================
   SETLIST EDITING (host / solo)
   ===================================================================== */
async function addSongToPersonalSetlist(song) {
    if (!canEditSetlist()) return;
    if (personalSetlist.some((s) => s.id === song.id)) return;
    personalSetlist.push(song);
    savePersonalSetlist();
    renderCloudBrowserList(cloudSongsLibrary);
    await selectSong(song.id);
    await pushSetlistToRoom();
}

window.removeSongFromSetlist = async (event, songId) => {
    event.stopPropagation();
    if (!canEditSetlist()) return toast("Only the Host can delete songs from the setlist!", 'error');
    if (!confirm("Are you sure you want to remove this song from your setlist?")) return;

    personalSetlist = personalSetlist.filter((s) => s.id !== songId);
    savePersonalSetlist();

    if (currentSong && currentSong.id === songId) {
        if (personalSetlist.length > 0) {
            await selectSong(personalSetlist[0].id);
        } else if (!currentRoomId) {
            currentSong = null;
            location.reload();
            return;
        } else {
            currentSong = null;
            currentSectionKey = '';
            renderEmptyState();
            await updateRoom({ currentSongId: '', activeSection: '', transposeOffset: 0 });
        }
    }
    await pushSetlistToRoom();
};

/* =====================================================================
   ROOM WRITE HELPERS (host only)
   ===================================================================== */
async function updateRoom(fields) {
    if (!currentRoomId || !isHost) return;
    try {
        await updateDoc(doc(db, "jamRooms", currentRoomId), { ...fields, updatedAt: Date.now() });
    } catch (err) {
        console.error(err);
        toast("Couldn't sync to the room. Check your connection and Firestore rules.", 'error');
    }
}

// Sends the setlist ids plus the full song data, so participants never depend on their own cloud cache.
// If the Firestore rules reject the extra field, it quietly falls back to ids only.
async function pushSetlistToRoom() {
    if (!currentRoomId || !isHost) return;
    const ref = doc(db, "jamRooms", currentRoomId);
    const base = { setlist: personalSetlist.map((s) => s.id), updatedAt: Date.now() };
    try {
        await updateDoc(ref, embedSongsInRoom ? { ...base, setlistSongs: personalSetlist } : base);
    } catch (err) {
        if (embedSongsInRoom) {
            embedSongsInRoom = false;
            try { await updateDoc(ref, base); return; } catch (err2) { console.error(err2); }
        }
        console.error(err);
        toast("Couldn't sync the setlist to the room.", 'error');
    }
}

/* =====================================================================
   PERSONAL TRANSPOSE ("Mine") + SHARED ROOM KEY
   ===================================================================== */
window.adjustCapo = (direction) => {
    personalCapoOffset = mod12(personalCapoOffset + direction);
    localStorage.setItem('worsync_personal_transpose', String(personalCapoOffset));
    $('capoDisplay').innerText = personalCapoOffset;
    renderSongContent();
    renderStageDisplay();
};

window.resetPersonalTranspose = () => {
    personalCapoOffset = 0;
    localStorage.setItem('worsync_personal_transpose', '0');
    $('capoDisplay').innerText = '0';
    renderSongContent();
    renderStageDisplay();
};

// Host-only (or solo). The offset is written together with the song id, so every
// device always applies the new key to the right song.
window.changeRoomTranspose = async (direction) => {
    if (currentRoomId && !isHost) return toast('Only the Host can change the shared room key.', 'error');
    if (!currentSong) return;
    currentTransposeOffset = mod12(currentTransposeOffset + direction);
    renderSongContent();          // instant on the host's own screen
    renderStageDisplay();
    await updateRoom({ currentSongId: currentSong.id, transposeOffset: currentTransposeOffset });
};

window.selectRoomKey = async (targetKey) => {
    if ((currentRoomId && !isHost) || !currentSong) return;
    const keyIndex = SHARP.indexOf(targetKey);
    if (keyIndex < 0) return;
    currentTransposeOffset = mod12(keyIndex - semitoneOf(currentSong.key));
    renderSongContent();
    renderStageDisplay();
    await updateRoom({ currentSongId: currentSong.id, transposeOffset: currentTransposeOffset });
};

/* =====================================================================
   LIVE STAGE
   ===================================================================== */
window.toggleLiveStage = async () => {
    if (!isHost || !currentRoomId) return;
    if (!liveStageEnabled && !currentSong) {
        toast('Please select a song before starting Live Stage.', 'error');
        return;
    }
    const nextState = !liveStageEnabled;
    try {
        await updateDoc(doc(db, 'jamRooms', currentRoomId), {
            liveStageEnabled: nextState,
            updatedAt: Date.now()
        });
        liveStageEnabled = nextState;
        updateLiveStageUI();
    } catch (err) {
        toast('Could not update Live Stage. Check your internet connection and Firestore rules.', 'error');
    }
};

window.toggleStagePreview = () => {
    if (!isHost) return;
    stagePreviewOpen = !stagePreviewOpen;
    renderStageDisplay();
    updateLiveStageUI();
};

window.adjustStageCapo = (direction) => window.adjustCapo(direction);

function updateLiveStageUI() {
    const button = $('liveStageToggleBtn');
    const previewButton = $('stagePreviewBtn');
    const status = $('liveStageStatus');
    if (button) {
        button.textContent = liveStageEnabled ? '■ End Live' : '▶ Start Live';
        button.className = liveStageEnabled
            ? 'bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold px-3 py-2 rounded-lg'
            : 'bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3 py-2 rounded-lg';
    }
    if (previewButton) previewButton.textContent = stagePreviewOpen ? 'Close Preview' : 'Preview Stage';
    if (status) status.textContent = liveStageEnabled ? 'LIVE · Participants are viewing Smart Stage' : 'Not live';
    const overlay = $('smartStageOverlay');
    if (overlay) {
        const shouldShow = (isHost && stagePreviewOpen) || (!isHost && liveStageEnabled);
        overlay.classList.toggle('hidden', !shouldShow);
        const label = $('stageViewLabel');
        if (label) label.textContent = isHost ? 'HOST PREVIEW' : 'LIVE STAGE';
        const close = $('closeStagePreviewBtn');
        if (close) close.classList.toggle('hidden', !isHost);
    }
}

function renderStageDisplay() {
    const title = $('stageSongTitle');
    const artist = $('stageSongArtist');
    const key = $('stageSongKey');
    const bpm = $('stageSongBpm');
    const capo = $('stageCapoValue');
    const lyrics = $('stageLyricsContainer');
    if (!lyrics) return;
    if (!currentSong) {
        if (title) title.textContent = 'Waiting for host';
        if (artist) artist.textContent = 'The host has not selected a song yet.';
        lyrics.innerHTML = '';
        lyrics.dataset.sig = '';
        updateLiveStageUI();
        return;
    }
    const songKey = normalizeKey(currentSong.key);
    const sharedKey = shiftedKeyName(songKey, currentTransposeOffset);
    const personalKey = shiftedKeyName(songKey, mod12(currentTransposeOffset + personalCapoOffset));
    if (title) title.textContent = currentSong.title || 'Untitled song';
    if (artist) artist.textContent = currentSong.artist || '';
    if (key) key.textContent = `KEY ${personalKey}${personalCapoOffset ? ` · MINE +${personalCapoOffset}` : ''}`;
    if (bpm) bpm.textContent = `${currentSongBpm || currentSong.bpm || 120} BPM · Shared key ${sharedKey}`;
    if (capo) capo.textContent = String(personalCapoOffset);

    // Only rebuild the stage copy when the chart really changed, so reading position is kept.
    if (lyrics.dataset.sig !== lastRenderSig) {
        const source = $('lyricsContainer');
        lyrics.innerHTML = source ? source.innerHTML : '';
        lyrics.dataset.sig = lastRenderSig;
        lyrics.querySelectorAll('[id^="section-"]').forEach((el) => {
            el.id = `stage-${el.id}`;
            el.onclick = null;
            el.classList.remove('hover:border-amber-500/40');
        });
        highlightSection(currentSectionKey, false);
    }
    updateLiveStageUI();
}

/* =====================================================================
   MODES, SCROLL, QR, BPM
   ===================================================================== */
window.toggleStageMode = () => {
    const body = $('appBody');
    const btn = $('stageModeBtn');
    body.classList.toggle('stage-mode');
    const on = body.classList.contains('stage-mode');
    btn.className = on
        ? "bg-amber-500 text-slate-950 font-bold text-xs px-2.5 py-1.5 rounded transition"
        : "bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs px-2.5 py-1.5 rounded font-medium transition";
    btn.innerText = on ? "⚡ Stage Active" : "💡 Stage Mode";
};

function updateDrummerDashboard() {
    const title = $('drummerSongTitle');
    const section = $('drummerCurrentSection');
    const bpm = $('drummerBpm');
    if (title) title.textContent = currentSong ? (currentSong.title || 'Untitled Song') : 'No song selected';
    if (section) section.textContent = currentSectionKey || 'Waiting for section';
    if (bpm) bpm.textContent = clampBpm(currentSongBpm);
}

window.toggleDrummerMode = () => {
    isDrummerMode = !isDrummerMode;
    const dashboard = $('drummerDashboard');
    const btn = $('drummerModeBtn');
    if (dashboard) dashboard.classList.toggle('hidden', !isDrummerMode);
    document.body.classList.toggle('drummer-mode', isDrummerMode);
    if (btn) {
        btn.className = isDrummerMode
            ? "bg-emerald-600 text-white font-bold text-xs px-2.5 py-1.5 rounded transition"
            : "bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs px-2.5 py-1.5 rounded font-medium transition";
        btn.innerText = isDrummerMode ? "🥁 Drummer Active" : "🥁 Drummer Mode";
    }
    updateDrummerDashboard();
};

function stopAutoScroll() {
    isAutoScrolling = false;
    clearInterval(autoScrollInterval);
    const btn = $('autoScrollBtn');
    if (btn) {
        btn.className = "bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold px-2 py-0.5 rounded text-[10px]";
        btn.innerText = "Start";
    }
}

window.toggleAutoScroll = () => {
    if (isAutoScrolling) return stopAutoScroll();
    isAutoScrolling = true;
    const btn = $('autoScrollBtn');
    const container = $('lyricsContainer');
    btn.className = "bg-rose-600 hover:bg-rose-500 text-white font-bold px-2 py-0.5 rounded text-[10px]";
    btn.innerText = "Stop";
    const scrollSpeed = Math.max(30, Math.floor(12000 / currentSongBpm));
    autoScrollInterval = setInterval(() => { container.scrollTop += 1; }, scrollSpeed);
};

window.showRoomQR = () => {
    if (!currentRoomId) return;
    $('qrRoomCodeText').innerText = `Room Code: ${currentRoomId}`;
    $('qrImage').src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(currentRoomId)}&bgcolor=1e293b&color=f59e0b`;
    $('qrModal').classList.remove('hidden');
};

window.updateRoomBpm = async (newBpm) => {
    if (!isHost || !currentRoomId) return;
    currentSongBpm = clampBpm(newBpm);
    $('currentBpmInput').value = currentSongBpm;
    startVisualMetronome(currentSongBpm);
    updateDrummerDashboard();
    await updateRoom({ songBpm: currentSongBpm });
};

function startVisualMetronome(bpm) {
    if (metronomeTimer) clearInterval(metronomeTimer);
    const intervalMs = (60 / clampBpm(bpm)) * 1000;
    const flasher = $('visualMetronomeFlasher');
    const dot = $('metronomePulseDot');
    const dashboardPulse = $('drummerBeatIndicator');

    if (flasher) flasher.classList.remove('hidden');
    updateDrummerDashboard();

    const pulse = () => {
        [dot, dashboardPulse].forEach((el) => {
            if (!el) return;
            el.classList.remove('beat-pulse');
            void el.offsetWidth;
            el.classList.add('beat-pulse');
        });
        updateDrummerDashboard();
    };
    pulse();
    metronomeTimer = setInterval(pulse, intervalMs);
}

/* =====================================================================
   ROOMS
   ===================================================================== */
const ROOM_CODE_RE = /^[A-Z0-9_-]{3,20}$/;

window.createRoomAsHost = async () => {
    const code = $('hostCodeInput').value.trim().toUpperCase();
    if (!code) return toast("Please enter a Room Code first!", 'error');
    if (!ROOM_CODE_RE.test(code)) return toast("Room code: 3–20 letters, numbers, - or _ only.", 'error');

    try {
        const user = await ensureAuth();
        if (!user) return toast("Couldn't sign in. Check your connection and try again.", 'error');

        const roomRef = doc(db, "jamRooms", code);
        const existingRoom = await getDoc(roomRef);
        if (existingRoom.exists() && existingRoom.data().status !== "ended") {
            // Same authenticated Host can reconnect after refresh or browser recovery.
            if (existingRoom.data().hostUid === user.uid) {
                currentRoomId = code;
                isHost = true;
                saveActiveRoomSession();
                setupUI();
                startListening();
                initParticipantPresence();
                toast("Your existing Host room has been reconnected.", "success");
                return;
            }

            // Allow a new Host to reuse a room only after the previous Host has been
            // absent for at least 60 seconds. Firestore Rules enforce the same check.
            const oldHostUid = existingRoom.data().hostUid;
            const oldHostPresence = oldHostUid
                ? await getDoc(doc(db, "jamRooms", code, "participants", oldHostUid))
                : null;
            const lastSeen = oldHostPresence && oldHostPresence.exists()
                ? Number(oldHostPresence.data().lastSeen)
                : 0;
            const oldHostIsStale = lastSeen > 0 && (Date.now() - lastSeen) > 60000;
            if (!oldHostIsStale) {
                return toast("That room is active. The current Host must leave or be offline for 60 seconds before the code can be reused.", 'error');
            }
        }

        currentRoomId = code;
        isHost = true;
        const baseDoc = {
            hostUid: user.uid,
            hostLastSeen: Date.now(),
            status: "active",
            currentSongId: currentSong ? currentSong.id : "",
            activeSection: currentSong ? currentSectionKey || getFirstSectionKey(currentSong) : "",
            hostForceFollow: true,
            liveStageEnabled: false,
            transposeOffset: currentTransposeOffset,
            songBpm: currentSongBpm,
            setlist: personalSetlist.map((s) => s.id),
            updatedAt: Date.now()
        };
        try {
            await setDoc(roomRef, embedSongsInRoom ? { ...baseDoc, setlistSongs: personalSetlist } : baseDoc);
        } catch (firstErr) {
            if (!embedSongsInRoom) throw firstErr;
            embedSongsInRoom = false;      // rules may not allow the extra field
            await setDoc(roomRef, baseDoc);
        }

        saveActiveRoomSession();
        setupUI();
        startListening();
        initParticipantPresence();
    } catch (err) {
        console.error("Unable to create room:", err);
        currentRoomId = "";
        isHost = false;
        toast("Unable to create the room. Please check your Firestore Security Rules and try again.", 'error');
    }
};

window.joinRoomAsParticipant = async () => {
    const code = $('participantCodeInput').value.trim().toUpperCase();
    if (!code) return toast("Please enter the Room Code!", 'error');
    if (!ROOM_CODE_RE.test(code)) return toast("That doesn't look like a valid Room Code.", 'error');

    try {
        const user = await ensureAuth();
        if (!user) return toast("Couldn't sign in. Check your connection and try again.", 'error');

        const snap = await getDoc(doc(db, "jamRooms", code));
        if (!snap.exists() || snap.data().status === "ended") return toast("Room Code not found or session has already ended.", 'error');

        currentRoomId = code;
        isHost = false;
        saveActiveRoomSession();
        setupUI();
        startListening();
        initParticipantPresence();
    } catch (err) {
        currentRoomId = "";
        isHost = false;
        toast("Unable to connect to the room.", 'error');
    }
};

function saveActiveRoomSession() {
    if (!currentRoomId) return;
    try {
        localStorage.setItem(ROOM_SESSION_KEY, JSON.stringify({
            roomId: currentRoomId,
            uid: auth.currentUser ? auth.currentUser.uid : ""
        }));
    } catch (err) {
        console.warn("Could not save the active room session.", err);
    }
}

function clearActiveRoomSession() {
    try { localStorage.removeItem(ROOM_SESSION_KEY); } catch (err) {}
}

async function restoreRoomSession(user) {
    let saved;
    try {
        // Migrate sessions saved by the previous sessionStorage-based version.
        const stored = localStorage.getItem(ROOM_SESSION_KEY) || sessionStorage.getItem(ROOM_SESSION_KEY) || "null";
        saved = JSON.parse(stored);
        if (saved) localStorage.setItem(ROOM_SESSION_KEY, JSON.stringify(saved));
    } catch (err) { clearActiveRoomSession(); return; }
    if (!saved || !ROOM_CODE_RE.test(String(saved.roomId || ""))) return;

    try {
        const roomRef = doc(db, "jamRooms", saved.roomId);
        const snap = await getDoc(roomRef);
        if (!snap.exists() || snap.data().status === "ended") {
            clearActiveRoomSession();
            return;
        }

        const data = snap.data();
        currentRoomId = saved.roomId;
        // The Firestore hostUid is authoritative; never trust a stored role flag.
        isHost = data.hostUid === user.uid;
        setupUI();
        startListening();
        initParticipantPresence();
        toast(isHost ? "Host session restored." : "Room session restored.", "success");
    } catch (err) {
        console.error("Could not restore the room session:", err);
        toast("Couldn't restore your room. Check your connection and try again.", "error");
    }
}

function stopRoomPresence() {
    clearInterval(heartbeatTimer);
    clearInterval(hostHeartbeatTimer);
    heartbeatTimer = null;
    hostHeartbeatTimer = null;
    if (presenceUnsub) { presenceUnsub(); presenceUnsub = null; }
    if (roomUnsub) { roomUnsub(); roomUnsub = null; }
}

function initParticipantPresence() {
    if (!currentRoomId) return;
    clearInterval(heartbeatTimer);
    clearInterval(hostHeartbeatTimer);
    if (presenceUnsub) presenceUnsub();

    const pRef = doc(db, "jamRooms", currentRoomId, "participants", participantId);
    const sendPing = () => {
        setDoc(pRef, { lastSeen: Date.now(), isHost: isHost }, { merge: true }).catch((err) => {
            console.warn("Presence heartbeat failed:", err);
        });
    };

    sendPing();
    // A 20-second heartbeat is enough; stale presence is judged with a 60-second window.
    heartbeatTimer = setInterval(sendPing, 20000);

    // Only the Host needs the participant collection for the count and stale cleanup.
    if (isHost) {
        presenceUnsub = onSnapshot(collection(db, "jamRooms", currentRoomId, "participants"), (snapshot) => {
            const now = Date.now();
            let activeCount = 0;
            snapshot.forEach((d) => {
                const data = d.data();
                if (data.lastSeen && (now - data.lastSeen < 60000)) activeCount++;
                else deleteDoc(d.ref).catch(() => {});
            });
            const badge = $('roomParticipantCount');
            if (badge) badge.innerText = `👥 ${Math.max(1, activeCount)}`;
        }, () => {});
    }
}

function handleRoomEnded() {
    clearActiveRoomSession();
    stopRoomPresence();
    toast("The Host has ended the session.", "info");
    setTimeout(() => location.reload(), 1200);
}

window.leaveRoomAndRefresh = async () => {
    if (currentRoomId) {
        try {
            clearInterval(heartbeatTimer);
            clearInterval(hostHeartbeatTimer);
            if (isHost) {
                // Spark-plan alternative: mark the room ended in Firestore.
                // Connected participants observe this status through the room listener.
                await updateDoc(doc(db, "jamRooms", currentRoomId), {
                    status: "ended",
                    liveStageEnabled: false,
                    updatedAt: Date.now()
                });
            } else {
                await deleteDoc(doc(db, "jamRooms", currentRoomId, "participants", participantId));
            }
        } catch (err) {
            console.error("Unable to leave room cleanly:", err);
            toast("Could not leave/end the room. Check your connection and Firestore Security Rules.", "error");
            return;
        }
    }
    clearActiveRoomSession();
    stopRoomPresence();
    currentRoomId = "";
    isHost = false;
    location.reload();
};

function setupUI() {
    $('roomSetupScreen').classList.add('hidden');
    $('activeRoomDisplay').innerText = `Room: ${currentRoomId}`;
    $('metronomeContainer').classList.remove('hidden');
    $('drummerModeBtn').classList.remove('hidden');

    $('roleBadge').innerText = isHost ? "Mode: HOST" : "Mode: Participant";
    $('roleBadge').className = isHost ? "text-xs bg-amber-500/20 text-amber-400 border border-amber-500/30 px-2 py-1 rounded font-semibold" : "text-xs bg-slate-700 px-2 py-1 rounded text-slate-300";

    $('followModeSyncBtn').classList.toggle('hidden', !isHost);
    $('liveStageControls').classList.toggle('hidden', !isHost);
    $('floatingHostController').classList.toggle('hidden', !isHost);
    $('participantStatusBadge').style.display = isHost ? 'none' : 'flex';

    const bpmInput = $('currentBpmInput');
    if (bpmInput) bpmInput.disabled = !isHost;
    renderSetlistUI();
    if (currentSong) renderSongContent(true);
    updateLiveStageUI();
}

/* =====================================================================
   LIVE SYNC (runs on every device)
   ===================================================================== */
function startListening() {
    if (roomUnsub) roomUnsub();
    roomUnsub = onSnapshot(doc(db, "jamRooms", currentRoomId), (docSnap) => {
        if (!docSnap.exists()) {
            handleRoomEnded();
            return;
        }
        const roomData = docSnap.data();
        if (roomData.status === "ended") {
            handleRoomEnded();
            return;
        }
        handleRoomData(roomData);
    }, (err) => {
        console.error(err);
        toast("Lost connection to the room. Reconnecting…", "error");
    });
}

async function resolveSongsByIds(ids) {
    const out = [];
    for (const id of ids) {
        let song = cloudSongsLibrary.find((s) => s.id === id) || personalSetlist.find((s) => s.id === id);
        if (!song) {
            try {
                const d = await getDoc(doc(db, "songsLibrary", id));
                if (d.exists()) song = { id: d.id, ...d.data() };
            } catch (e) { /* skip */ }
        }
        if (song) out.push(song);
    }
    return out;
}

function applyRoomSetlist(list) {
    roomSetlist = list;
    const sig = list.map((s) => s.id).join(',');
    const changed = sig !== lastSetlistSig;
    lastSetlistSig = sig;
    return changed;
}

function handleRoomData(data) {
    lastRoomData = data;

    liveStageEnabled = data.liveStageEnabled === true;
    updateLiveStageUI();

    if (data.hostForceFollow !== undefined) {
        hostForceFollow = data.hostForceFollow;
        updateSharedSyncUI();
    }

    // Participants mirror the host's setlist in memory only; their own saved list is never touched
    let setlistChanged = false;
    if (!isHost) {
        if (Array.isArray(data.setlistSongs)) {
            setlistChanged = applyRoomSetlist(data.setlistSongs);
        } else if (Array.isArray(data.setlist)) {
            const local = data.setlist.map((id) => cloudSongsLibrary.find((s) => s.id === id));
            if (local.every(Boolean)) {
                setlistChanged = applyRoomSetlist(local);
            } else {
                setlistChanged = applyRoomSetlist(local.filter(Boolean));
                const idsSig = data.setlist.join(',');
                if (idsSig !== resolvedIdsSig) {
                    resolvedIdsSig = idsSig;
                    resolveSongsByIds(data.setlist).then((list) => {
                        applyRoomSetlist(list);
                        renderSetlistUI();
                        if (lastRoomData) handleRoomData(lastRoomData);
                    });
                }
            }
        }
    }

    const roomSongId = data.currentSongId || '';
    const followHost = isHost || hostForceFollow;
    let songSwitched = false;

    if (followHost && roomSongId && (!currentSong || currentSong.id !== roomSongId)) {
        const found = findSong(roomSongId);
        if (found) {
            applySong(found, 0, data.songBpm);
            songSwitched = true;
        } else if (!isHost && pendingSongFetchId !== roomSongId) {
            pendingSongFetchId = roomSongId;
            getDoc(doc(db, "songsLibrary", roomSongId)).then((d) => {
                if (d.exists()) {
                    cloudSongsLibrary.push({ id: d.id, ...d.data() });
                    if (lastRoomData) handleRoomData(lastRoomData);
                }
            }).catch(() => {});
        }
    }

    // The shared key belongs to the host's song. Someone browsing another song
    // (Follow Mode OFF) sees that song in its original key.
    const viewingHostSong = !!currentSong && currentSong.id === roomSongId;
    if (viewingHostSong) currentTransposeOffset = mod12(data.transposeOffset || 0);
    else if (!isHost) currentTransposeOffset = 0;

    if (viewingHostSong && data.songBpm !== undefined && clampBpm(data.songBpm) !== currentSongBpm) {
        currentSongBpm = clampBpm(data.songBpm);
        $('currentBpmInput').value = currentSongBpm;
        startVisualMetronome(currentSongBpm);
    }

    let sectionChanged = false;
    if (viewingHostSong && data.activeSection && data.activeSection !== currentSectionKey) {
        currentSectionKey = data.activeSection;
        sectionChanged = true;
    }

    if (setlistChanged || songSwitched) renderSetlistUI();
    renderSongContent();           // skips work when nothing visible changed (heartbeats etc.)
    renderStageDisplay();
    if (sectionChanged) {
        highlightSection(currentSectionKey, true);
        updateDrummerDashboard();
    }
}

// Sets the song on screen. Does NOT render (callers render once afterwards).
function applySong(song, offset = 0, bpm) {
    currentSong = song;
    currentTransposeOffset = mod12(offset);
    currentSongBpm = clampBpm(bpm || song.bpm || 120);
    currentSectionKey = getFirstSectionKey(song);
    const bpmInput = $('currentBpmInput');
    if (bpmInput) bpmInput.value = currentSongBpm;
    startVisualMetronome(currentSongBpm);
    updateDrummerDashboard();
    stopAutoScroll();
}

window.selectSong = async (songId) => {
    if (currentRoomId && !isHost && hostForceFollow) {
        return toast("The Host is leading. Follow Mode is on.", 'info');
    }
    const found = getSetlist().find((s) => s.id === songId);
    if (!found) return;

    applySong(found, 0);
    renderSetlistUI();
    renderSongContent();
    renderStageDisplay();

    await updateRoom({
        currentSongId: songId,
        activeSection: currentSectionKey,
        transposeOffset: 0,
        songBpm: currentSongBpm
    });
};

window.updateHostState = async (sectionKey) => {
    if (!isHost) return;
    currentSectionKey = sectionKey;
    highlightSection(sectionKey, true);
    updateDrummerDashboard();
    await updateRoom({ activeSection: sectionKey });
};

window.handleSectionClick = (sectionKey) => {
    if (isHost) updateHostState(sectionKey);
    else if (!hostForceFollow) {
        currentSectionKey = sectionKey;
        highlightSection(sectionKey, false);
        updateDrummerDashboard();
    }
};

window.toggleHostLock = async () => {
    if (!isHost) return;
    hostForceFollow = !hostForceFollow;
    updateSharedSyncUI();
    await updateRoom({ hostForceFollow });
};

function updateSharedSyncUI() {
    $('lyricsCardSection').classList.toggle('host-sync-glow', hostForceFollow);
    if (!isHost) {
        $('statusText').innerText = hostForceFollow ? "Follow Mode: ON (Locked)" : "Follow Mode: OFF (Free Scroll)";
        $('statusDot').className = hostForceFollow ? "w-2 h-2 rounded-full bg-emerald-400 animate-pulse" : "w-2 h-2 rounded-full bg-slate-400";
    } else {
        $('headerSyncText').innerText = hostForceFollow ? "Follow Mode: ON" : "Follow Mode: OFF";
    }
}

/* =====================================================================
   RENDERING
   ===================================================================== */
function highlightSection(sectionKey, scroll = false) {
    const mark = (containerId, doScroll) => {
        let active = null;
        document.querySelectorAll(`#${containerId} .section-card`).forEach((el) => {
            const on = el.dataset.key === sectionKey;
            el.classList.toggle('bg-amber-500/10', on);
            el.classList.toggle('border-amber-500/50', on);
            el.classList.toggle('shadow-md', on);
            if (on) active = el;
        });
        if (active && doScroll) active.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    mark('lyricsContainer', scroll && (isHost || hostForceFollow));
    const overlay = $('smartStageOverlay');
    mark('stageLyricsContainer', scroll && overlay && !overlay.classList.contains('hidden'));
}

function renderSetlistUI() {
    const listEl = $('songList');
    listEl.innerHTML = '';
    const setlist = getSetlist();
    if (setlist.length === 0) {
        listEl.innerHTML = `<p class="text-xs text-slate-500 text-center py-4">Setlist is empty.</p>`;
        return;
    }

    const grouped = {};
    setlist.forEach((song) => {
        const artist = song.artist || 'Unknown';
        if (!grouped[artist]) grouped[artist] = [];
        grouped[artist].push(song);
    });

    const editable = canEditSetlist();
    for (const [artist, songs] of Object.entries(grouped)) {
        const artistGroup = document.createElement('div');
        artistGroup.className = "space-y-1";
        artistGroup.innerHTML = `<p class="text-[11px] font-bold text-amber-400/80 uppercase tracking-wider px-1 pt-1">${esc(artist)}</p>`;

        songs.forEach((song) => {
            const isSelected = currentSong && currentSong.id === song.id;
            const btn = document.createElement('button');
            btn.className = `w-full text-left px-3 py-1.5 rounded text-xs transition flex justify-between items-center ${isSelected ? 'bg-amber-500/20 text-amber-400 font-semibold border-l-4 border-amber-500' : 'hover:bg-slate-700/50 text-slate-300'}`;
            btn.innerHTML = `<span>${esc(song.title)}</span><div class="flex items-center gap-1.5"><span class="text-[9px] font-mono bg-slate-800 px-1 py-0.5 rounded text-emerald-400 border border-slate-700">${esc(song.bpm || 120)}bpm</span><span class="text-[9px] font-mono bg-slate-800 px-1 py-0.5 rounded text-amber-400/80 border border-slate-700">${esc(song.key || 'C')}</span>${editable ? `<span class="remove-song text-rose-400 hover:text-rose-300 font-bold px-1 text-[11px]" title="Remove">✕</span>` : ''}</div>`;

            const rm = btn.querySelector('.remove-song');
            if (rm) rm.onclick = (e) => removeSongFromSetlist(e, song.id);
            btn.onclick = () => selectSong(song.id);
            artistGroup.appendChild(btn);
        });
        listEl.appendChild(artistGroup);
    }
}

function renderEmptyState() {
    $('songTitle').innerText = "Welcome to WorSync 🎸";
    $('songArtist').innerText = "No song selected";
    $('originalSongKeyDisplay').innerText = "-";
    $('currentKey').innerText = "C";
    const mine = $('myKeyDisplay');
    if (mine) mine.innerText = "-";
    $('hostSectionButtons').innerHTML = '';
    $('lyricsContainer').innerHTML = `<p class="text-xs text-slate-500 text-center py-8 font-sans">No song selected yet.</p>`;
    lastRenderSig = '';
    lastRenderedSongId = null;
    renderStageDisplay();
}

function renderSongContent(force = false) {
    if (!currentSong) return;
    const song = currentSong;

    // Chords you see = shared room key, plus your own "Mine" transpose (device only)
    const shift = mod12(currentTransposeOffset + personalCapoOffset);
    const sig = [song.id, currentTransposeOffset, personalCapoOffset, (song.text || '').length, song.key || '', isHost ? 1 : 0].join('|');
    if (!force && sig === lastRenderSig) return;     // nothing visible changed: don't touch the DOM
    lastRenderSig = sig;

    const songKey = normalizeKey(song.key);
    const sharedKeyName = shiftedKeyName(songKey, currentTransposeOffset);
    const personalKeyName = shiftedKeyName(songKey, shift);
    const flats = keyUsesFlats(personalKeyName);

    $('songTitle').innerText = song.title || '';
    $('songArtist').innerText = song.artist || '';
    $('originalSongKeyDisplay').innerText = songKey;
    $('currentKey').innerText = sharedKeyName;
    const myKeyDisplay = $('myKeyDisplay');
    if (myKeyDisplay) myKeyDisplay.innerText = personalKeyName;
    const keyPicker = $('roomKeySelect');
    if (keyPicker) {
        keyPicker.value = SHARP[semitoneOf(sharedKeyName)];
        keyPicker.disabled = (currentRoomId && !isHost) || !currentSong;
    }
    const capoDisplay = $('capoDisplay');
    if (capoDisplay) capoDisplay.innerText = personalCapoOffset;

    const container = $('lyricsContainer');
    const sameSong = lastRenderedSongId === song.id;
    const prevScroll = container.scrollTop;
    container.innerHTML = '';
    const hostButtonsContainer = $('hostSectionButtons');
    hostButtonsContainer.innerHTML = '';

    const sections = parseSections(song.text || '');
    if (sections.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-500 text-center py-8 font-sans">This song has no lyrics yet.</p>`;
    }

    sections.forEach((sec, idx) => {
        const div = document.createElement('div');
        div.id = `section-${idx}`;
        div.dataset.key = sec.key;
        div.className = 'section-card p-3 rounded border border-slate-700/40 hover:border-amber-500/40';
        div.onclick = () => handleSectionClick(sec.key);

        const body = sec.text.split('\n').map((l) => renderLyricLine(l, shift, flats)).join('\n');
        div.innerHTML = `<h3 class="text-xs uppercase font-sans tracking-wider text-amber-400/70 mb-1 font-bold pointer-events-none">${esc(sec.key)}</h3><pre class="chord-lyrics-pre text-sm pointer-events-none">${body}</pre>`;
        container.appendChild(div);

        const hBtn = document.createElement('button');
        hBtn.className = "bg-slate-700 hover:bg-slate-600 text-slate-200 px-3 py-1.5 rounded text-xs font-medium uppercase whitespace-nowrap transition shrink-0";
        hBtn.innerText = sec.key;
        hBtn.onclick = () => updateHostState(sec.key);
        hostButtonsContainer.appendChild(hBtn);
    });

    // A key change must not throw the reader back to the top
    if (sameSong) container.scrollTop = prevScroll;
    lastRenderedSongId = song.id;
    highlightSection(currentSectionKey, !sameSong);
    renderStageDisplay();
}

/* =====================================================================
   ADD SONG
   ===================================================================== */
window.openAddSongModal = () => $('addSongModal').classList.remove('hidden');
window.closeAddSongModal = () => $('addSongModal').classList.add('hidden');

window.saveNewSongToCloud = async () => {
    if (!canEditSetlist()) return toast("Only the Host can add songs in a room.", 'error');

    const artist = $('newSongArtist').value.trim();
    const title = $('newSongTitle').value.trim();
    const key = normalizeKey($('newSongKey').value);
    const bpm = clampBpm($('newSongBpm').value);
    const text = $('newSongText').value.trim();

    if (!artist || !title || !text) return toast("Please fill in Artist, Title, and Text!", 'error');
    if (text.length > 30000) return toast("That song is too long (max 30,000 characters).", 'error');

    const songId = (title.toLowerCase().replace(/[^a-z0-9]/g, '_') || 'song') + "_" + Date.now().toString(36) + Math.floor(Math.random() * 100);
    const newSongData = { id: songId, title, artist, key, bpm, text, createdAt: Date.now() };

    // Visible right away in Recently added and Browse Cloud; uploaded in the background
    pendingSongs.push(newSongData);
    savePendingSongs();
    cloudSongsLibrary.push(newSongData);
    localStorage.setItem('worsync_cloud_cache', JSON.stringify(cloudSongsLibrary));
    renderRecentSongs();
    if (!$('cloudBrowserModal').classList.contains('hidden')) filterCloudSongs();
    personalSetlist.push(newSongData);
    savePersonalSetlist();

    // Close and reset first: Firestore writes wait for the server and can stall when offline
    closeAddSongModal();
    ['newSongArtist', 'newSongTitle', 'newSongKey', 'newSongText'].forEach((f) => { $(f).value = ''; });
    $('newSongBpm').value = '120';

    await selectSong(songId);
    await pushSetlistToRoom();

    toast("Added to your setlist. Uploading to the cloud…", 'info');
    uploadPendingSongs();
};

/* =====================================================================
   BOOT (kept at the very end so every function and constant above exists first)
   ===================================================================== */
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
else init();
