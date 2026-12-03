import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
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
const db = getFirestore(app);

/* =====================================================================
   STATE
   ===================================================================== */
let currentRoomId = "";
let isHost = false;
let hostForceFollow = true;
let isDrummerMode = false;

let cloudSongsLibrary = [];
let personalSetlist = [];      // host / solo setlist (persisted in localStorage)
let roomSetlist = [];          // setlist received from the host (participants only, never persisted)

let currentSong = null;
let currentTransposeOffset = 0; // room key offset for the song on screen (synced from host)
let personalCapoOffset = 0;     // local only
let currentSongBpm = 120;
let currentSectionKey = "";
let lastRenderedSongId = null;

let metronomeTimer = null;
let isAutoScrolling = false;
let autoScrollInterval = null;
let heartbeatTimer = null;
let presenceBound = false;
const participantId = 'user_' + Math.random().toString(36).substring(2, 9);

const $ = (id) => document.getElementById(id);

/* =====================================================================
   SMALL HELPERS
   ===================================================================== */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clampBpm = (n) => Math.min(300, Math.max(30, parseInt(n) || 120));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toast(message, type = 'info') {
    let box = $('toastBox');
    if (!box) {
        box = document.createElement('div');
        box.id = 'toastBox';
        box.className = 'fixed top-4 left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-2 items-center pointer-events-none w-[92%] max-w-sm';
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
    }, 2800);
}

/* MUSIC-START ---------------------------------------------------------
   Pure music logic (no DOM / Firebase) so it can be unit-tested.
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

function keyUsesFlats(keyName) {
    const { root, minor } = parseKey(keyName);
    const pc = noteIndex(root);
    return minor ? MINOR_FLAT_PCS.has(pc) : MAJOR_FLAT_PCS.has(pc);
}

function shiftedKeyName(key, shift) {
    const { root, minor } = parseKey(key);
    const pc = mod12(noteIndex(root) + shift);
    const base = minor ? MINOR_FLAT_PCS.has(pc) : MAJOR_FLAT_PCS.has(pc);
    return (base ? FLAT : SHARP)[pc] + (minor ? 'm' : '');
}

const CHORD_RE = /^([A-G][#b]?)([^\s\/]*)(?:\/([A-G][#b]?))?$/;

// Transposes the root AND the bass note of slash chords (C/E -> D/F#)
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
    if (line.startsWith('>')) {
        const raw = line.slice(1);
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
   STARTUP
   ===================================================================== */
function init() {
    loadPersonalSetlist();
    initGlobalCloudLibrary();
    registerServiceWorker();

    [['hostCodeInput', 'createRoomAsHost'], ['participantCodeInput', 'joinRoomAsParticipant']].forEach(([id, fn]) => {
        const el = $(id);
        if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') window[fn](); });
    });
}
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
else init();

function registerServiceWorker() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* =====================================================================
   SETLIST + CLOUD LIBRARY
   ===================================================================== */
const canEditSetlist = () => !currentRoomId || isHost;
// What the user sees in the sidebar: participants see the host's list, everyone else their own
const getSetlist = () => (currentRoomId && !isHost ? roomSetlist : personalSetlist);
const findSong = (id) => getSetlist().find((s) => s.id === id) || cloudSongsLibrary.find((s) => s.id === id);

function loadPersonalSetlist() {
    try { personalSetlist = JSON.parse(localStorage.getItem('worsync_personal_setlist')) || []; }
    catch (e) { personalSetlist = []; }
    if (!Array.isArray(personalSetlist)) personalSetlist = [];

    if (personalSetlist.length > 0) {
        applySong(personalSetlist[0], 0);
        renderSongContent();
    }
    renderSetlistUI();
    updateArtistSuggestions();
}

function savePersonalSetlist() {
    localStorage.setItem('worsync_personal_setlist', JSON.stringify(personalSetlist));
    renderSetlistUI();
    updateArtistSuggestions();
}

function updateArtistSuggestions() {
    const datalist = $('artistSuggestions');
    if (!datalist) return;
    datalist.innerHTML = '';
    [...new Set(cloudSongsLibrary.map((s) => s.artist).filter(Boolean))].forEach((artist) => {
        const opt = document.createElement('option');
        opt.value = artist;
        datalist.appendChild(opt);
    });
}

async function initGlobalCloudLibrary() {
    try { cloudSongsLibrary = JSON.parse(localStorage.getItem('worsync_cloud_cache')) || []; }
    catch (e) { cloudSongsLibrary = []; }

    // One live listener keeps the library fresh (also handles first load + deletions)
    onSnapshot(collection(db, "songsLibrary"), (snapshot) => {
        snapshot.docChanges().forEach((change) => {
            const song = change.doc.data();
            const i = cloudSongsLibrary.findIndex((s) => s.id === song.id);
            if (change.type === 'removed') {
                if (i !== -1) cloudSongsLibrary.splice(i, 1);
            } else if (i === -1) {
                cloudSongsLibrary.push(song);
            } else {
                cloudSongsLibrary[i] = song;
            }
        });
        localStorage.setItem('worsync_cloud_cache', JSON.stringify(cloudSongsLibrary));
        updateArtistSuggestions();
        if (!$('cloudBrowserModal').classList.contains('hidden')) filterCloudSongs();
    }, () => { /* offline: keep cached library */ });
}

window.manualSyncCloud = async () => {
    try {
        const before = cloudSongsLibrary.length;
        const snap = await getDocs(collection(db, "songsLibrary"));
        snap.forEach((d) => {
            const s = d.data();
            if (!cloudSongsLibrary.find((x) => x.id === s.id)) cloudSongsLibrary.push(s);
        });
        localStorage.setItem('worsync_cloud_cache', JSON.stringify(cloudSongsLibrary));
        filterCloudSongs();
        toast(`Synced! ${cloudSongsLibrary.length - before} new song(s) from the cloud.`, 'success');
    } catch (e) {
        toast("Sync failed. Check your network connection.", 'error');
    }
};

window.openCloudBrowser = () => {
    if (!canEditSetlist()) return toast("Only the host can add songs to the setlist.", 'error');
    $('cloudBrowserModal').classList.remove('hidden');
    filterCloudSongs();
};
window.closeCloudBrowser = () => $('cloudBrowserModal').classList.add('hidden');

window.filterCloudSongs = () => {
    const q = ($('cloudSearchInput').value || '').toLowerCase();
    renderCloudBrowserList(cloudSongsLibrary.filter((s) =>
        (s.title || '').toLowerCase().includes(q) || (s.artist || '').toLowerCase().includes(q)));
};

function renderCloudBrowserList(list) {
    const container = $('cloudSongList');
    container.innerHTML = '';
    if (list.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-500 text-center py-4">No songs found in cloud library.</p>`;
        return;
    }
    list.forEach((song) => {
        const added = personalSetlist.some((s) => s.id === song.id);
        const item = document.createElement('div');
        item.className = "bg-slate-900 border border-slate-700 p-2.5 rounded flex justify-between items-center text-xs";
        item.innerHTML = `<div><p class="font-bold text-white">${esc(song.title)}</p><p class="text-slate-400 text-[10px]">${esc(song.artist)} • Key: <span class="text-amber-400">${esc(song.key || 'C')}</span> • BPM: <span class="text-emerald-400">${esc(song.bpm || 120)}</span></p></div>`;
        const btn = document.createElement('button');
        if (added) {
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

async function addSongToPersonalSetlist(song) {
    if (personalSetlist.some((s) => s.id === song.id)) return;
    personalSetlist.push(song);
    savePersonalSetlist();
    filterCloudSongs();
    await selectSong(song.id);
    await pushSetlistToRoom();
}

window.removeSongFromSetlist = async (event, songId) => {
    event.stopPropagation();
    if (!canEditSetlist()) return toast("Only the host can remove songs.", 'error');
    if (!confirm("Remove this song from your setlist?")) return;

    personalSetlist = personalSetlist.filter((s) => s.id !== songId);
    savePersonalSetlist();

    if (currentSong && currentSong.id === songId) {
        if (personalSetlist.length > 0) await selectSong(personalSetlist[0].id);
        else {
            currentSong = null;
            currentSectionKey = '';
            renderSongContent();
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
        await updateDoc(doc(db, "jamRooms", currentRoomId), { ...fields, updatedAt: new Date() });
    } catch (e) {
        console.error(e);
        toast("Couldn't sync to the room. Check your connection.", 'error');
    }
}

// Participants get the full song objects, so they never depend on their own cloud cache
function pushSetlistToRoom() {
    return updateRoom({
        setlist: personalSetlist.map((s) => s.id),
        setlistSongs: personalSetlist
    });
}

/* =====================================================================
   TRANSPOSE / CAPO / MODES
   ===================================================================== */
// Host-only. Offset and song id are written together so every device
// always applies the new key to the right song.
window.changeRoomTranspose = async (direction) => {
    if (currentRoomId && !isHost) return toast("Only the host can change the key for the room.", 'error');
    if (!currentSong) return;

    currentTransposeOffset = mod12(currentTransposeOffset + direction);
    renderSongContent();                       // instant on the host's own screen

    await updateRoom({ currentSongId: currentSong.id, transposeOffset: currentTransposeOffset });
};

// Capo = where YOU place the capo: chord shapes go DOWN by that many semitones. Local only.
window.adjustCapo = (direction) => {
    personalCapoOffset = mod12(personalCapoOffset + direction);
    $('capoDisplay').innerText = personalCapoOffset;
    renderSongContent();
};

window.toggleStageMode = () => {
    const body = $('appBody');
    const btn = $('stageModeBtn');
    const on = body.classList.toggle('stage-mode');
    btn.className = on
        ? "bg-amber-500 text-slate-950 font-bold text-xs px-2.5 py-1.5 rounded transition"
        : "bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs px-2.5 py-1.5 rounded font-medium transition";
    btn.innerText = on ? "⚡ Stage Active" : "💡 Stage Mode";
};

window.toggleDrummerMode = () => {
    isDrummerMode = !isDrummerMode;
    const btn = $('drummerModeBtn');
    $('appBody').classList.toggle('drummer-mode', isDrummerMode);
    btn.className = isDrummerMode
        ? "bg-emerald-600 text-white font-bold text-xs px-2.5 py-1.5 rounded transition"
        : "bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs px-2.5 py-1.5 rounded font-medium transition";
    btn.innerText = isDrummerMode ? "🥁 Drummer Active" : "🥁 Drummer Mode";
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
    const speed = Math.max(30, Math.floor(12000 / currentSongBpm));
    autoScrollInterval = setInterval(() => { container.scrollTop += 1; }, speed);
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
    await updateRoom({ songBpm: currentSongBpm });
};

function startVisualMetronome(bpm) {
    clearInterval(metronomeTimer);
    const intervalMs = (60 / clampBpm(bpm)) * 1000;
    const flasher = $('visualMetronomeFlasher');
    const dot = $('metronomePulseDot');
    if (flasher) flasher.classList.remove('hidden');
    metronomeTimer = setInterval(() => {
        if (!dot) return;
        dot.classList.remove('beat-pulse');
        void dot.offsetWidth;
        dot.classList.add('beat-pulse');
    }, intervalMs);
}

/* =====================================================================
   ROOMS
   ===================================================================== */
const ROOM_CODE_RE = /^[A-Z0-9_-]{3,20}$/;

async function isRoomActive(code) {
    try {
        const snap = await getDocs(collection(db, "jamRooms", code, "participants"));
        const now = Date.now();
        return snap.docs.some((d) => d.data().lastSeen && now - d.data().lastSeen < 15000);
    } catch (e) { return false; }
}

window.createRoomAsHost = async () => {
    const code = $('hostCodeInput').value.trim().toUpperCase();
    if (!ROOM_CODE_RE.test(code)) return toast("Room code: 3–20 letters, numbers, - or _ only.", 'error');

    try {
        const ref = doc(db, "jamRooms", code);
        const existing = await getDoc(ref);
        if (existing.exists() && await isRoomActive(code)) {
            return toast("That room code is already in use. Pick another one.", 'error');
        }

        currentRoomId = code;
        isHost = true;
        if (currentSong) currentSectionKey = currentSectionKey || getFirstSectionKey(currentSong);

        // No merge: a stale room with the same co
