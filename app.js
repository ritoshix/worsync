import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
    getAuth, signInAnonymously, onAuthStateChanged, GoogleAuthProvider,
    signInWithPopup, linkWithPopup, EmailAuthProvider, linkWithCredential,
    signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, reload, signOut
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, getDoc, getDocsFromServer, onSnapshot, updateDoc, deleteDoc, runTransaction, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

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
        box.className = 'toast-box';
        document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className = `toast toast-${type === 'success' || type === 'error' ? type : 'info'}`;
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
let guestSignIn = null;
const authReady = auth.authStateReady();

async function ensureAuth() {
    await authReady;
    if (auth.currentUser || !navigator.onLine) return auth.currentUser;
    if (!guestSignIn) {
        guestSignIn = signInAnonymously(auth)
            .then((credential) => credential.user)
            .catch((error) => {
                console.warn('Anonymous sign-in failed:', error);
                return null;
            })
            .finally(() => { guestSignIn = null; });
    }
    return Promise.race([guestSignIn, sleep(8000).then(() => null)]);
}

onAuthStateChanged(auth, (user) => {
    updateAccountButton(user);
    if (user && !user.isAnonymous) window.openWorSyncDashboard();
    if (user) {
        participantId = user.uid;
        attachLibraryListener();
    }
});
function updateAccountButton(user) {
    const button = $('accountButton');
    if (button) button.textContent = user && !user.isAnonymous ? 'Account' : 'Sign in';
}

function initAccountDialog() {
    const dialog = $('accountDialog');
    const form = $('accountForm');
    const status = $('accountStatus');
    const controls = [...dialog.querySelectorAll('[data-auth-action]')];
    const email = $('accountEmail');
    const password = $('accountPassword');
    const accountSignedIn = $('accountSignedIn');
    let busy = false;
    let openedFromPublicPage = false;
    let roleCheck = 0;

    const paint = () => {
        const user = auth.currentUser;
        const signedIn = !!user && !user.isAnonymous;
        $('accountIdentity').textContent = signedIn ? (user.email || user.displayName || 'Signed in') : '';
        accountSignedIn.classList.toggle('hidden', !signedIn);
        $('accountEmailStatus').textContent = signedIn && user.email
            ? (user.emailVerified ? 'Email verified' : 'Email verification needed')
            : '';
        $('accountVerificationActions').classList.toggle('hidden', !signedIn || !user.email || user.emailVerified);
        $('accountSignIn').classList.toggle('hidden', signedIn);
        const adminButton = $('accountAdmin');
        const roleStatus = $('accountRoleStatus');
        const check = ++roleCheck;
        adminButton.classList.add('hidden');
        roleStatus.textContent = signedIn ? 'Checking WorSync role…' : '';
        if (signedIn) {
            user.getIdTokenResult(true).then(({ claims }) => {
                if (check !== roleCheck || auth.currentUser?.uid !== user.uid) return;
                const isAdmin = claims.admin === true;
                adminButton.classList.toggle('hidden', !isAdmin);
                roleStatus.textContent = isAdmin ? 'WorSync admin' : 'Firebase has not assigned admin access to this account.';
            }).catch(() => {
                if (check === roleCheck) roleStatus.textContent = 'Could not check your role. Reopen Account when online.';
            });
        }
        updateAccountButton(user);
    };

    async function run(action) {
        if (busy) return;
        if (guestSignIn) {
            status.textContent = 'WorSync is connecting. Try again in a moment.';
            return;
        }
        busy = true;
        controls.forEach((button) => { button.disabled = true; });
        status.textContent = '';
        const previous = auth.currentUser;
        try {
            await action(previous);
            const user = auth.currentUser;
            if (user?.uid !== previous?.uid) clearActiveRoomSession();
            if (user && !user.isAnonymous) {
                participantId = user.uid;
                attachLibraryListener();
                uploadPendingSongs();
            }
            paint();
            if (user && !user.isAnonymous && openedFromPublicPage) {
                dialog.close();
                window.openWorSyncDashboard();
                $('tabJoin').focus({ preventScroll: true });
            }
        } catch (err) {
            status.textContent = ({
                'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase yet.',
                'auth/unauthorized-domain': 'This WorSync address is not authorized for sign-in yet.',
                'auth/popup-closed-by-user': 'The Google sign-in window was closed. Try again.',
                'auth/popup-blocked': 'Allow popups for WorSync or use email sign-in.',
                'auth/network-request-failed': 'Check your internet connection and try again.',
                'auth/invalid-credential': 'The email or password is incorrect.',
                'auth/weak-password': 'Choose a password that meets the account requirements.',
                'auth/too-many-requests': 'Too many attempts. Wait a few minutes before trying again.',
                'auth/cancelled-popup-request': 'The Google sign-in window did not finish. Open WorSync in Chrome or Safari and try again.',
                'auth/email-already-in-use': 'This email already has an account. Use Sign in.',
                'auth/credential-already-in-use': 'That Google account already exists. Use the existing-account Google option.',
                'auth/account-exists-with-different-credential': 'This email uses another sign-in method. Sign in with that method.'
            })[err.code] || 'Could not complete the account request. Try again.';
        } finally {
            busy = false;
            controls.forEach((button) => { button.disabled = false; });
        }
    }

    function openAccountDialog() {
        openedFromPublicPage = document.documentElement.classList.contains('show-public-landing');
        status.textContent = '';
        paint();
        dialog.showModal();
    }

    $('accountButton').addEventListener('click', openAccountDialog);
    $('publicSignIn').addEventListener('click', openAccountDialog);
    authReady.then(() => {
        $('publicSignIn').disabled = false;
        $('accountButton').disabled = false;
    });
    dialog.addEventListener('close', () => form.reset());
    async function googleSignIn(user, linkGuest) {
        status.textContent = 'Waiting for Google sign-in…';
        const hint = setTimeout(() => {
            status.textContent = 'If the Google window did not open, use email sign-in or open WorSync directly in Chrome or Safari.';
        }, 7000);
        try {
            const provider = new GoogleAuthProvider();
            if (linkGuest && user?.isAnonymous) await linkWithPopup(user, provider);
            else await signInWithPopup(auth, provider);
            status.textContent = 'Signed in with Google.';
        } finally {
            clearTimeout(hint);
        }
    }

    $('accountGoogle').addEventListener('click', () => run((user) => googleSignIn(user, true)));
    $('accountGoogleExisting').addEventListener('click', () => run((user) => googleSignIn(user, false)));
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const address = email.value.trim();
        const secret = password.value;
        if (event.submitter?.value === 'create') {
            run((user) => user?.isAnonymous
                ? linkWithCredential(user, EmailAuthProvider.credential(address, secret))
                : createUserWithEmailAndPassword(auth, address, secret));
        } else {
            run(() => signInWithEmailAndPassword(auth, address, secret));
        }
    });
    $('accountReset').addEventListener('click', () => {
        if (!email.reportValidity()) return;
        run(async () => {
            try {
                await sendPasswordResetEmail(auth, email.value.trim());
            } catch (err) {
                if (err.code !== 'auth/user-not-found') throw err;
            }
            status.textContent = 'If an account exists for that email, you’ll receive a password reset link.';
        });
    });
    $('accountAdmin').addEventListener('click', () => run(async (user) => {
        const token = await user?.getIdTokenResult();
        if (token?.claims.admin !== true) {
            status.textContent = 'WorSync admin access is required.';
            return;
        }
        const { openAdminDashboard } = await import('./admin.js?v=1.2.2');
        if (auth.currentUser?.uid !== user.uid) return;
        dialog.close();
        openAdminDashboard(auth, db, readSongKey);
    }));
    $('accountVerify').addEventListener('click', () => run(async (user) => {
        if (!user || !user.email) return;
        await sendEmailVerification(user);
        status.textContent = 'Verification email sent. Open the link, then return here and tap Check verification.';
    }));
    $('accountCheckVerification').addEventListener('click', () => run(async (user) => {
        if (!user) return;
        await reload(user);
        if (user.emailVerified) await user.getIdToken(true);
        status.textContent = user.emailVerified
            ? 'Your email is verified.'
            : 'Your email is still unverified. Open the verification link first.';
    }));
    $('accountSignOut').addEventListener('click', () => run(async () => {
        await signOut(auth);
        if (libraryUnsub) libraryUnsub();
        libraryUnsub = null;
        clearActiveRoomSession();
        status.textContent = 'Signed out.';
    }));
}

window.addEventListener('offline', () => {
    updateDashboardOfflineNotice();
    renderRecentSongs();
    if (currentRoomId) showRoomConnection('Offline. Showing the last synced chart.');
});
window.addEventListener('online', () => {
    updateDashboardOfflineNotice();
    renderRecentSongs();
    if (currentRoomId) {
        showRoomConnection('Reconnecting to the room…');
        if (!roomUnsub) window.retryRoomConnection();
    }
    if (document.documentElement.classList.contains('show-public-landing')) return;
    ensureAuth().then((user) => {
        if (!user) return;
        attachLibraryListener();
        if (!currentRoomId) restoreRoomSession(user);
        if (!$('cloudBrowserModal').classList.contains('hidden')) fetchFullLibrary().catch(() => {});
        uploadPendingSongs();
    });
});

/* =====================================================================
   STATE
   ===================================================================== */
let currentRoomId = "";
let openingRoom = false;
let leavingRoom = false;
let isHost = false;
let hostForceFollow = true;
let liveStageEnabled = false;
let stagePreviewOpen = false;
let isDrummerMode = false;
let cloudSongsLibrary = [];
let personalSetlist = [];            // solo setlist (saved on this device)
let roomSetlist = [];                // shared setlist for the current room
let currentSong = null;
let currentTransposeOffset = 0;      // shared room key offset for the song on screen (host-controlled)
const savedPersonalTranspose = Number.parseInt(localStorage.getItem('worsync_personal_transpose') || '0', 10);
// Previous releases saved negative offsets as pitch classes (11 meant −1).
let personalTranspose = Number.isFinite(savedPersonalTranspose)
    ? ((savedPersonalTranspose + 6) % 12 + 12) % 12 - 6
    : 0;
const savedCapo = Number.parseInt(localStorage.getItem('worsync_capo_fret') || '0', 10);
let capoFret = Math.min(11, Math.max(0, savedCapo || 0));
let currentSongBpm = 120;
let currentSectionKey = "";

let metronomeTimer = null;
let isAutoScrolling = false;
let autoScrollInterval = null;
let heartbeatTimer = null;
let hostHeartbeatTimer = null;
let presenceUnsub = null;
let roomUnsub = null;
let roomRetryTimer = null;
let roomRetryAttempt = 0;
let roomListenerGeneration = 0;
const ROOM_SESSION_KEY = "worsync_active_room";
let libraryUnsub = null;
let lastRenderSig = '';
let lastRenderedSongId = null;
let lastRoomData = null;
let lastSetlistSig = '';
let resolvedIdsSig = '';
let pendingSongFetchId = '';
let recentStatus = 'loading';
let welcomeFallback = null;
let loadingWelcomeFallback = false;
let libraryRefresh = null;
let librarySyncRevision = 0;
let liveCloudSongs = null;           // songs straight from the cloud (null = no live cloud data, e.g. offline)
let pendingSongs = [];               // songs created on this device that the cloud doesn't have yet
let uploadingPending = false;
try { pendingSongs = JSON.parse(localStorage.getItem('worsync_pending_songs')) || []; } catch (e) { pendingSongs = []; }
if (!Array.isArray(pendingSongs)) pendingSongs = [];
let embedSongsInRoom = true;

// Free-plan (Spark) budget: keep Firestore reads and writes low.
const PRESENCE_PING_MS = 25000;          // each device pings every 25 s (was 4 s)
const PRESENCE_STALE_MS = 70000;         // counted as gone after 70 s without a ping
const PRESENCE_PRUNE_MS = 10 * 60000;    // stale presence docs are deleted after 10 min
const RECENT_LIMIT = 6;                  // "Recently added" reads only this many songs
const CLOUD_CACHE_TTL_MS = 15 * 60000;   // full song library is re-downloaded at most every 15 min
const ROOM_TTL_MS = 48 * 3600000;        // optional Firestore TTL field (see README / rules notes)
let presenceDocs = [];
let presenceCountTimer = null;
let lastWrittenCount = -1;
const prunedPresence = new Set();         // falls back to ids-only if Firestore rules reject the extra field

/* MUSIC-START ---------------------------------------------------------
   Pure music logic (no DOM / Firebase)
   ------------------------------------------------------------------- */
const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT  = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const MAJOR_FLAT_PCS = new Set([1, 3, 5, 8, 10]);      // Db Eb F Ab Bb
const MINOR_FLAT_PCS = new Set([0, 2, 3, 5, 7, 10]);   // Cm Dm Ebm Fm Gm Bbm
const mod12 = (n) => ((n % 12) + 12) % 12;
const noteIndex = (n) => { const i = SHARP.indexOf(n); return i !== -1 ? i : FLAT.indexOf(n); };

function readSongKey(raw, strict = false) {
    const key = String(raw ?? '').trim().replaceAll('♯', '#').replaceAll('♭', 'b');
    const match = (strict ? /^([A-G])([#b]?)(m?)$/i : /^([A-Ga-g])([#bB]?)(m?)/).exec(key);
    if (!match) return null;
    const root = match[1].toUpperCase() + match[2].toLowerCase();
    return noteIndex(root) === -1 ? null : root + match[3].toLowerCase();
}

function normalizeKey(raw) {
    return readSongKey(raw) || 'C';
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
    if (mod12(shift) === 0) return normalizeKey(key);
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
    return line.replace(/([^\s|]+)([ \t]*)/g, (full, tok, sp) => {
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
    let cur = { name: 'Intro', lines: [] };
    const push = () => {
        if (!cur.lines.some((l) => l.trim() !== '')) return;
        sections.push({ name: cur.name, text: cur.lines.join('\n') });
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

    const originalNames = new Set(sections.map((section) => section.name));
    const used = new Set();
    return sections.map((section) => {
        let key = section.name;
        if (used.has(key)) {
            let count = 2;
            do {
                key = `${section.name} (${count++})`;
            } while (originalNames.has(key) || used.has(key));
        }
        used.add(key);
        return { ...section, key };
    });
}
/* MUSIC-END */

const IMPORT_CHORD = /^[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|omit|no|m|M|Δ|°|ø|[+−-]|[#b]?\d+)|\((?:[#b]?\d+)(?:,[#b]?\d+)*\))*(?:\/[A-G][#b]?)?$/;
const IMPORT_SECTION = /^(intro|verse|pre[- ]?chorus|chorus|refrain|bridge|instrumental|interlude|breakdown|solo|tag|turnaround|outro|ending)(?:[\s-]+[A-Z0-9]+|\s*\(\d+\)|\s+x\d+)?$/i;

function convertPastedChart(input) {
    const metadata = {};
    const chart = [];
    let inHeader = true;
    let capo = '';
    const normalizeChord = (value) => value.replaceAll('♯', '#').replaceAll('♭', 'b');

    for (const original of input.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')) {
        const line = original.replace(/\[\/?tab\]/gi, '');
        const trimmed = line.trim();

        if (inHeader) {
            const field = /^(title|song|artist|by|original key|key|tempo|bpm|capo)\s*[:=]\s*(.*)$/i.exec(trimmed);
            const webTitle = /^(.+?)\s+chords(?:\s+by\s+(.+))?$/i.exec(trimmed);
            const webArtist = metadata.title && /^by\s+(.+)$/i.exec(trimmed);
            if (field) {
                const [, label, value] = field;
                switch (label.toLowerCase()) {
                    case 'title': case 'song': metadata.title = value; break;
                    case 'artist': case 'by': metadata.artist = value; break;
                    case 'original key': case 'key': metadata.key = readSongKey(value, true); break;
                    case 'tempo': case 'bpm': {
                        const tempo = /^(\d{2,3})\s*(?:bpm)?$/i.exec(value);
                        if (tempo && Number(tempo[1]) >= 30 && Number(tempo[1]) <= 300) metadata.bpm = Number(tempo[1]);
                        break;
                    }
                    case 'capo': capo = value; break;
                }
                continue;
            }
            if (webTitle) {
                metadata.title = webTitle[1];
                if (webTitle[2]) metadata.artist = webTitle[2];
                continue;
            }
            if (webArtist) {
                metadata.artist = webArtist[1];
                continue;
            }
            if (trimmed) inHeader = false;
        }

        const heading = trimmed.replace(/:$/, '').trim();
        if (IMPORT_SECTION.test(heading)) {
            chart.push(`[${heading}]`);
            continue;
        }

        const untagged = line.replace(/\[ch\]([^\[\]]+)\[\/ch\]/gi, (_, chord) => normalizeChord(chord));
        const chordTokens = untagged.trim().split(/[\s|]+/).filter(Boolean);
        if (!trimmed.startsWith('>') && chordTokens.some((token) => IMPORT_CHORD.test(normalizeChord(token))) &&
            chordTokens.every((token) => IMPORT_CHORD.test(normalizeChord(token)) || /^\(?[x×]\d+\)?$/i.test(token))) {
            chart.push('> ' + normalizeChord(untagged));
        } else {
            chart.push(line.replace(/\[ch\]([^\[\]]+)\[\/ch\]/gi, (tag, chord) => {
                const value = normalizeChord(chord.trim());
                return IMPORT_CHORD.test(value) ? `<${value}>` : tag;
            }));
        }
    }

    while (chart.length && !chart[0].trim()) chart.shift();
    while (chart.length && !chart.at(-1).trim()) chart.pop();
    return { ...metadata, capo, text: chart.join('\n') };
}

function getFirstSectionKey(song) {
    if (!song || !song.text) return 'Intro';
    const first = parseSections(song.text)[0];
    return first ? first.key : 'Intro';
}

/* =====================================================================
   STARTUP
   ===================================================================== */
function init() {
    initAccountDialog();
    registerServiceWorker();
    if (document.documentElement.classList.contains('show-public-landing')) {
        window.addEventListener('worsync:open-dashboard', initDashboard, { once: true });
        if (auth.currentUser && !auth.currentUser.isAnonymous) window.openWorSyncDashboard();
    } else {
        initDashboard();
    }
}

function updateDashboardOfflineNotice() {
    $('dashboardOfflineNotice').classList.toggle('hidden', navigator.onLine);
}

function initDashboard() {
    updateDashboardOfflineNotice();
    renderPersonalSettings();
    loadPersonalSetlist();
    initGlobalCloudLibrary();
    initRecentSongMotion();
    const hostInput = $('hostCodeInput');
    if (hostInput && !hostInput.value) window.generateRoomCode();
    ensureAuth().then(async (user) => {
        if (!user) {
            recentStatus = 'error';
            renderRecentSongs();
            return;
        }
        await restoreRoomSession(user);   // restore first: never wait on uploads
        uploadPendingSongs();                        // background; offline it simply waits
    });

    [['hostCodeInput', 'createRoomAsHost'], ['participantCodeInput', 'joinRoomAsParticipant']].forEach(([id, fn]) => {
        const el = $(id);
        if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') window[fn](); });
    });
}

window.generateRoomCode = () => {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no look-alike characters
    const bytes = new Uint32Array(6);
    (self.crypto || window.crypto).getRandomValues(bytes);
    let code = '';
    bytes.forEach((b) => { code += chars[b % chars.length]; });
    const input = $('hostCodeInput');
    if (input) input.value = code;
};

function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }
}

const canEditSetlist = () => !currentRoomId || isHost;
const canPickSetlistSong = () => !currentRoomId || isHost || (!hostForceFollow && !liveStageEnabled);
let reorderingSetlist = false;
// Participants see the host's list; host and solo users see their own
const getSetlist = () => currentRoomId ? roomSetlist : personalSetlist;
const roomSetlistReady = () => !Array.isArray(lastRoomData?.setlist) ||
    lastRoomData.setlist.every((id, index) => roomSetlist[index]?.id === id);

function setEditableSetlist(list) {
    if (currentRoomId) {
        applyRoomSetlist(list);
        renderSetlistUI();
    } else {
        personalSetlist = list;
        savePersonalSetlist();
    }
}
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
    // Show cached data immediately. Only the newest few songs are read live; the full
    // library is downloaded on demand (Browse / Sync), so opening the app costs a handful of reads.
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

function persistCloudCache() {
    try {
        localStorage.setItem('worsync_cloud_cache', JSON.stringify(cloudSongsLibrary));
    } catch (cacheError) {
        console.warn('Could not update local cloud-song cache.', cacheError);
    }
}

// Adds or updates songs in the local library without replacing the rest of it
function upsertCloudSongs(list) {
    const cloudIds = new Set(list.map((s) => s.id));
    const before = pendingSongs.length;
    pendingSongs = pendingSongs.filter((p) => !cloudIds.has(p.id));
    if (pendingSongs.length !== before) savePendingSongs();
    list.forEach((song) => {
        const i = cloudSongsLibrary.findIndex((s) => s.id === song.id);
        if (i === -1) cloudSongsLibrary.push(song);
        else cloudSongsLibrary[i] = song;
    });
}

// A createdAt query skips older documents without that field. Read a small
// sample of the library to fill the remaining welcome slots.
async function loadWelcomeFallback() {
    if (loadingWelcomeFallback || welcomeFallback || !navigator.onLine) return;
    loadingWelcomeFallback = true;
    const revision = librarySyncRevision;
    try {
        const snapshot = await getDocsFromServer(query(collection(db, "songsLibrary"), limit(RECENT_LIMIT)));
        if (revision !== librarySyncRevision) return;
        welcomeFallback = snapshot.docs.filter((entry) => !entry.metadata.hasPendingWrites)
            .map((entry) => ({ ...entry.data(), id: entry.id }));
        if (!snapshot.metadata.fromCache) {
            upsertCloudSongs(welcomeFallback);
            persistCloudCache();
            updateArtistSuggestions();
        }
        if (!snapshot.metadata.fromCache || welcomeFallback.length) recentStatus = 'ready';
    } catch (err) {
        console.warn('Could not load additional welcome songs:', err);
        if (revision === librarySyncRevision && !liveCloudSongs?.length) recentStatus = 'error';
    } finally {
        loadingWelcomeFallback = false;
        renderRecentSongs();
    }
}

function attachLibraryListener() {
    if (libraryUnsub || !auth.currentUser) return;
    const loadTimeout = setTimeout(() => {
        if (recentStatus === 'loading') {
            recentStatus = 'error';
            renderRecentSongs();
        }
    }, 10000);
    const recentQuery = query(collection(db, "songsLibrary"), orderBy("createdAt", "desc"), limit(RECENT_LIMIT));
    libraryUnsub = onSnapshot(recentQuery, { includeMetadataChanges: true }, (snapshot) => {
        const recent = snapshot.docs.map((songDoc) => ({ id: songDoc.id, ...songDoc.data() }));
        if (!snapshot.metadata.fromCache) {
            if (recent.length || welcomeFallback) clearTimeout(loadTimeout);
            liveCloudSongs = recent;
            recentStatus = recent.length || welcomeFallback ? 'ready' : 'loading';
            if (recent.length < RECENT_LIMIT) loadWelcomeFallback();
        }
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) upsertCloudSongs(recent);
        persistCloudCache();
        updateArtistSuggestions();
        renderRecentSongs();
        const modal = $('cloudBrowserModal');
        if ($('cloudSearchInput') && modal && !modal.classList.contains('hidden')) filterCloudSongs();
    }, (err) => {
        // Offline or not signed in yet: keep showing cached and local songs, retry later
        console.warn('Live recent songs unavailable; showing local songs.', err);
        clearTimeout(loadTimeout);
        recentStatus = 'error';
        liveCloudSongs = null;
        if (libraryUnsub) { libraryUnsub(); libraryUnsub = null; }
        loadWelcomeFallback();
        renderRecentSongs();
    });
}

// Downloads the whole library (one read per song). Cached for 15 minutes unless forced.
function fetchFullLibrary(force = false) {
    if (libraryRefresh) return libraryRefresh;
    const last = Number(localStorage.getItem('worsync_cloud_cache_time') || 0);
    if (!navigator.onLine) return Promise.resolve(false);
    if (!force && Date.now() - last < CLOUD_CACHE_TTL_MS) {
        $('cloudSyncStatus').textContent = 'Showing recently synced songs.';
        return Promise.resolve(false);
    }

    const button = $('cloudSyncButton');
    const status = $('cloudSyncStatus');
    button.disabled = true;
    status.textContent = 'Syncing library…';
    libraryRefresh = (async () => {
        try {
            const user = await ensureAuth();
            if (!user) throw new Error('Sign-in unavailable');
            const snapshot = await getDocsFromServer(collection(db, "songsLibrary"));
            const cloudDocs = snapshot.docs.filter((entry) => !entry.metadata.hasPendingWrites)
                .map((entry) => ({ ...entry.data(), id: entry.id }));
            librarySyncRevision++;
            cloudSongsLibrary = mergeWithPending(cloudDocs, true);
            const newestFirst = (a, b) => songAddedTime(b) - songAddedTime(a);
            liveCloudSongs = cloudDocs.filter((song) => song.createdAt != null).sort(newestFirst).slice(0, RECENT_LIMIT);
            welcomeFallback = cloudDocs.sort(newestFirst).slice(0, RECENT_LIMIT);
            recentStatus = 'ready';
            persistCloudCache();
            try { localStorage.setItem('worsync_cloud_cache_time', String(Date.now())); } catch (e) {}
            updateArtistSuggestions();
            renderRecentSongs();
            if (!$('cloudBrowserModal').classList.contains('hidden')) window.filterCloudSongs();
            status.textContent = 'Library up to date.';
            return true;
        } catch (error) {
            status.textContent = 'Sync unavailable. Showing saved songs.';
            throw error;
        } finally {
            button.disabled = false;
            libraryRefresh = null;
        }
    })();
    return libraryRefresh;
}

function savePendingSongs() {
    try { localStorage.setItem('worsync_pending_songs', JSON.stringify(pendingSongs)); } catch (e) { /* storage full */ }
}

// A local cache may contain queued uploads. Only a server read can confirm them.
function mergeWithPending(cloudList, serverConfirmed = false) {
    const songs = new Map(cloudList.map((song) => [song.id, song]));
    if (serverConfirmed) {
        const before = pendingSongs.length;
        pendingSongs = pendingSongs.filter((song) => !songs.has(song.id));
        if (pendingSongs.length !== before) savePendingSongs();
    }
    pendingSongs.forEach((song) => songs.set(song.id, song));
    return [...songs.values()];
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

function getRecentCloudSongs(limitCount = RECENT_LIMIT) {
    // Online: show what is really in the cloud.
    if (navigator.onLine && (liveCloudSongs || welcomeFallback)) {
        const latest = new Map(pendingSongs.map((song) => [song.id, song]));
        (liveCloudSongs || []).forEach((song) => latest.set(song.id, song));
        const newestFirst = (a, b) => songAddedTime(b) - songAddedTime(a);
        const older = (welcomeFallback || []).filter((song) => !latest.has(song.id));
        return [...[...latest.values()].sort(newestFirst), ...older.sort(newestFirst)].slice(0, limitCount);
    }
    // Offline (or cloud not reachable): fall back to the songs saved on this device.
    const merged = new Map();
    [...personalSetlist, ...cloudSongsLibrary].forEach((song) => {
        if (song && song.id) merged.set(song.id, song);
    });
    return [...merged.values()]
        .sort((a, b) => songAddedTime(b) - songAddedTime(a))
        .slice(0, limitCount);
}

function openSongPreview(song) {
    const dialog = $('songPreview');
    $('songPreviewTitle').textContent = song.title || 'Untitled song';
    $('songPreviewMeta').textContent = `${song.artist || 'Unknown artist'} · Key ${normalizeKey(song.key)} · ${clampBpm(song.bpm)} BPM`;
    const chart = $('songPreviewChart');
    const sections = parseSections(song.text);
    chart.innerHTML = sections.map((section) => {
        const body = section.text.split('\n').map((line) => renderLyricLine(line, 0, false)).join('\n');
        return `<section class="section-card"><h3 class="section-title">${esc(section.key)}</h3><pre class="chord-lyrics-pre">${body}</pre></section>`;
    }).join('') || '<p class="empty-note">This song has no lyrics yet.</p>';
    dialog.showModal();
    chart.scrollTop = 0;
}

function initRecentSongMotion() {
    const row = $('recentSongsList');
    const toggle = $('recentMotionToggle');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const canHover = matchMedia('(hover: hover)');
    let paused = false;
    let resumeAfter = 0;

    toggle.addEventListener('click', () => {
        paused = !paused;
        toggle.textContent = paused ? 'Resume' : 'Pause';
    });
    row.addEventListener('pointerdown', () => { resumeAfter = Date.now() + 8000; });
    row.addEventListener('wheel', () => { resumeAfter = Date.now() + 8000; }, { passive: true });

    const updateToggle = () => {
        toggle.classList.toggle('hidden', reducedMotion.matches || row.scrollWidth <= row.clientWidth + 1);
    };
    new ResizeObserver(updateToggle).observe(row);
    new MutationObserver(updateToggle).observe(row, { childList: true });
    reducedMotion.addEventListener('change', updateToggle);
    updateToggle();

    setInterval(() => {
        const max = row.scrollWidth - row.clientWidth;
        if (document.hidden || !row.clientWidth || max <= 1 || paused || reducedMotion.matches ||
            Date.now() < resumeAfter || row.contains(document.activeElement) || $('songPreview').open ||
            $('releaseNotes').open || (canHover.matches && row.matches(':hover'))) return;

        const next = [...row.children].find((card) => card.offsetLeft - row.firstElementChild.offsetLeft > row.scrollLeft + 2);
        const left = row.scrollLeft >= max - 2 ? 0 :
            next ? Math.min(max, next.offsetLeft - row.firstElementChild.offsetLeft) : max;
        row.scrollTo({ left, behavior: left === 0 ? 'instant' : 'smooth' });
    }, 4200);
}

function renderRecentSongs() {
    const container = $('recentSongsList');
    if (!container) return;
    const recent = getRecentCloudSongs(RECENT_LIMIT);
    const previousScroll = container.scrollLeft;
    container.replaceChildren();
    if (!recent.length) {
        const note = document.createElement('p');
        note.className = 'empty-note';
        note.textContent = !navigator.onLine
            ? "You're offline and no songs are saved on this device yet."
            : {
                loading: 'Loading songs from the cloud…',
                ready: 'No songs in the cloud library yet.',
                error: 'Could not load recent songs. Try browsing the library or check your connection.'
            }[recentStatus];
        container.appendChild(note);
        return;
    }
    recent.forEach((song) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'song-card';
        card.setAttribute('aria-haspopup', 'dialog');
        card.addEventListener('click', () => openSongPreview(song));
        const title = document.createElement('span');
        title.className = 'song-card-title';
        title.textContent = song.title || 'Untitled song';
        const meta = document.createElement('span');
        meta.className = 'song-card-meta';
        meta.textContent = song.artist || 'Unknown artist';
        const tags = document.createElement('span');
        tags.className = 'song-card-tags';
        const key = document.createElement('span');
        key.className = 'pill pill-key';
        key.textContent = song.key || 'C';
        const bpm = document.createElement('span');
        bpm.className = 'pill pill-bpm';
        bpm.textContent = `${song.bpm || 120} bpm`;
        tags.append(key, bpm);
        if (pendingSongs.some((p) => p.id === song.id)) {
            const waiting = document.createElement('span');
            waiting.className = 'pill';
            waiting.textContent = 'uploading…';
            tags.appendChild(waiting);
        }
        card.append(title, meta, tags);
        container.appendChild(card);
    });
    container.scrollLeft = previousScroll;
}

window.manualSyncCloud = async () => {
    try {
        const previousIds = new Set(cloudSongsLibrary.map((song) => song.id));
        if (!await fetchFullLibrary(true)) {
            toast(navigator.onLine ? 'Could not sign in to sync the library.' : 'You are offline. Showing saved songs.', 'info');
            return;
        }
        const count = cloudSongsLibrary.filter((song) => !previousIds.has(song.id)).length;
        toast(`Synced! Found ${count} new song(s) from the cloud.`, 'success');
    } catch (e) {
        toast("Sync failed. Please check your network connection.", 'error');
    }
};

let showCloudSetlistActions = true;

window.openCloudBrowser = (previewOnly = false) => {
    if (!canEditSetlist()) return toast("Only the Host can add songs to the setlist for this room!", 'error');
    showCloudSetlistActions = !previewOnly;
    $('cloudBrowserModal').classList.remove('hidden');
    window.filterCloudSongs();
    if (!navigator.onLine) $('cloudSyncStatus').textContent = 'Offline. Showing saved songs.';
    // Refresh the full list in the background (at most every 15 minutes).
    fetchFullLibrary().catch(() => {});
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
        container.innerHTML = `<p class="empty-note">No songs found in cloud library.</p>`;
        return;
    }

    const setlistIds = new Set(showCloudSetlistActions ? getSetlist().map((song) => song.id) : []);
    list.forEach((song) => {
        const item = document.createElement('div');
        item.className = 'cloud-item';
        const preview = document.createElement('button');
        preview.type = 'button';
        preview.className = 'info';
        preview.setAttribute('aria-haspopup', 'dialog');
        preview.innerHTML = `<span class="t">${esc(song.title || 'Untitled song')}</span><span class="m">${esc(song.artist || 'Unknown artist')} · <span class="text-accent">${esc(song.key || 'C')}</span> · ${esc(song.bpm || 120)} bpm</span>`;
        preview.addEventListener('click', () => openSongPreview(song));
        item.appendChild(preview);

        if (showCloudSetlistActions) {
            const added = setlistIds.has(song.id);
            const button = document.createElement('button');
            button.type = 'button';
            button.className = added ? 'btn btn-ghost btn-sm' : 'btn btn-primary btn-sm';
            button.textContent = added ? 'Added ✓' : '+ Add';
            button.disabled = added;
            button.addEventListener('click', () => addSongToPersonalSetlist(song));
            item.appendChild(button);
        }
        container.appendChild(item);
    });
}

/* =====================================================================
   SETLIST EDITING (host / solo)
   ===================================================================== */
async function addSongToPersonalSetlist(song) {
    if (!canEditSetlist()) return;
    if (currentRoomId && !roomSetlistReady()) return toast("The room setlist is still loading.", 'info');
    if (getSetlist().some((s) => s.id === song.id)) return;
    const list = [...getSetlist(), song];
    setEditableSetlist(list);
    window.filterCloudSongs();
    await selectSetlistSong(song.id, list);
}

window.removeSongFromSetlist = async (event, songId) => {
    event.stopPropagation();
    if (!canEditSetlist()) return toast("Only the Host can delete songs from the setlist!", 'error');
    if (currentRoomId && !roomSetlistReady()) return toast("The room setlist is still loading.", 'info');
    if (!confirm("Are you sure you want to remove this song from your setlist?")) return;

    const list = getSetlist().filter((song) => song.id !== songId);
    setEditableSetlist(list);
    if (currentSong?.id !== songId) return updateRoomSetlist(list);
    if (list.length) return selectSetlistSong(list[0].id, list);

    currentSong = null;
    currentSectionKey = '';
    currentTransposeOffset = 0;
    clearInterval(metronomeTimer);
    renderEmptyState();
    updateDrummerDashboard();
    await updateRoomSetlist(list, { currentSongId: '', activeSection: '', transposeOffset: 0 });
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
async function updateRoomSetlist(list, fields = {}) {
    if (!currentRoomId || !isHost) return;
    const ref = doc(db, "jamRooms", currentRoomId);
    const base = { ...fields, setlist: list.map((song) => song.id), updatedAt: Date.now() };
    try {
        await updateDoc(ref, embedSongsInRoom ? { ...base, setlistSongs: list } : base);
    } catch (err) {
        if (embedSongsInRoom) {
            try {
                await updateDoc(ref, base);
                embedSongsInRoom = false;
                return;
            } catch (fallbackError) { console.error(fallbackError); }
        }
        console.error(err);
        if (currentRoomId === ref.id && lastRoomData) handleRoomData(lastRoomData);
        toast("Couldn't sync the setlist to the room.", 'error');
    }
}

/* =====================================================================
   PERSONAL TRANSPOSE ("Mine") + SHARED ROOM KEY
   ===================================================================== */
function renderPersonalSettings() {
    const transpose = personalTranspose > 0 ? `+${personalTranspose}` : String(personalTranspose);
    $('personalTransposeDisplay').textContent = transpose;
    $('stageTransposeDisplay').textContent = transpose;
    $('capoDisplay').textContent = capoFret;
    $('stageCapoValue').textContent = capoFret;
}

window.adjustCapo = (direction) => {
    capoFret = Math.min(11, Math.max(0, capoFret + direction));
    localStorage.setItem('worsync_capo_fret', String(capoFret));
    renderPersonalSettings();
    renderSongContent();
};

window.adjustPersonalTranspose = (direction) => {
    personalTranspose = ((personalTranspose + direction + 18) % 12) - 6;
    localStorage.setItem('worsync_personal_transpose', String(personalTranspose));
    renderPersonalSettings();
    renderSongContent();
};

window.resetPersonalTranspose = () => window.adjustPersonalTranspose(-personalTranspose);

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

function updateLiveStageUI() {
    const button = $('liveStageToggleBtn');
    const previewButton = $('stagePreviewBtn');
    const status = $('liveStageStatus');
    if (button) {
        button.textContent = liveStageEnabled ? '■ End Live' : '▶ Start Live';
        button.className = liveStageEnabled
            ? 'btn btn-danger btn-sm'
            : 'btn btn-success btn-sm';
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
    const personalKey = shiftedKeyName(songKey, mod12(currentTransposeOffset + personalTranspose - capoFret));
    if (title) title.textContent = currentSong.title || 'Untitled song';
    if (artist) artist.textContent = currentSong.artist || '';
    if (key) key.textContent = `CHORD SHAPES ${personalKey}`;
    if (bpm) bpm.textContent = `${currentSongBpm || currentSong.bpm || 120} BPM · Shared key ${sharedKey}`;

    // Only rebuild the stage copy when the chart really changed, so reading position is kept.
    if (lyrics.dataset.sig !== lastRenderSig) {
        const source = $('lyricsContainer');
        lyrics.innerHTML = source ? source.innerHTML : '';
        lyrics.dataset.sig = lastRenderSig;
        lyrics.querySelectorAll('[id^="section-"]').forEach((el) => {
            el.id = `stage-${el.id}`;
            el.onclick = null;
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
    btn.className = on ? "btn btn-primary btn-sm" : "btn btn-ghost btn-sm";
    btn.innerText = on ? "⚡ Stage Active" : "💡 Stage Mode";
};

function updateDrummerDashboard() {
    const title = $('drummerSongTitle');
    const section = $('drummerCurrentSection');
    const bpm = $('drummerBpm');
    if (title) title.textContent = currentSong ? (currentSong.title || 'Untitled Song') : 'No song selected';
    if (section) section.textContent = currentSectionKey || 'Waiting for section';
    const sections = parseSections(currentSong?.text);
    const index = sections.findIndex(({ key }) => key === currentSectionKey);
    $('drummerNextSection').textContent = index < 0 ? '—' : sections[index + 1]?.key || 'End of chart';
    if (bpm) bpm.textContent = clampBpm(currentSongBpm);
}

window.toggleDrummerMode = () => {
    isDrummerMode = !isDrummerMode;
    const dashboard = $('drummerDashboard');
    const btn = $('drummerModeBtn');
    if (dashboard) dashboard.classList.toggle('hidden', !isDrummerMode);
    document.body.classList.toggle('drummer-mode', isDrummerMode);
    if (btn) {
        btn.className = isDrummerMode ? "btn btn-success btn-sm" : "btn btn-ghost btn-sm";
        btn.innerText = isDrummerMode ? "🥁 Drummer Active" : "🥁 Drummer Mode";
    }
    updateDrummerDashboard();
};

function stopAutoScroll() {
    isAutoScrolling = false;
    clearInterval(autoScrollInterval);
    const btn = $('autoScrollBtn');
    if (btn) {
        btn.className = "btn-mini btn-mini-accent";
        btn.innerText = "Start";
    }
}

window.toggleAutoScroll = () => {
    if (isAutoScrolling) return stopAutoScroll();
    isAutoScrolling = true;
    const btn = $('autoScrollBtn');
    const container = $('lyricsContainer');
    btn.className = "btn-mini btn-mini-danger";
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
    if (currentRoomId || openingRoom) return;

    openingRoom = true;
    try {
        const user = await ensureAuth();
        if (!user) return toast("Couldn't sign in. Check your connection and try again.", 'error');

        const roomRef = doc(db, "jamRooms", code);
        const data = await runTransaction(db, async (transaction) => {
            const existing = await transaction.get(roomRef);
            if (existing.exists() && existing.data().status !== 'ended') {
                const activeRoom = existing.data();
                return activeRoom.status !== 'deleting' && activeRoom.hostUid === user.uid ? activeRoom : null;
            }

            const newRoom = {
                hostUid: user.uid,
                status: "active",
                activeCount: 1,
                expireAt: new Date(Date.now() + ROOM_TTL_MS),
                currentSongId: "",
                activeSection: "",
                hostForceFollow: true,
                liveStageEnabled: false,
                transposeOffset: 0,
                songBpm: 120,
                setlist: [],
                updatedAt: Date.now()
            };
            transaction.set(roomRef, newRoom);
            return newRoom;
        });
        if (!data) return toast("That room code is already in use. Please choose another code.", 'error');
        enterRoom(code, user, data);
    } catch (err) {
        console.error("Unable to create room:", err);
        toast("Unable to open the room. Please check your connection and try again.", 'error');
    } finally {
        openingRoom = false;
    }
};

window.joinRoomAsParticipant = async () => {
    const code = $('participantCodeInput').value.trim().toUpperCase();
    if (!code) return toast("Please enter the Room Code!", 'error');
    if (!ROOM_CODE_RE.test(code)) return toast("That doesn't look like a valid Room Code.", 'error');
    if (currentRoomId || openingRoom) return;

    openingRoom = true;
    try {
        const user = await ensureAuth();
        if (!user) return toast("Couldn't sign in. Check your connection and try again.", 'error');

        const snap = await getDoc(doc(db, "jamRooms", code));
        if (!snap.exists() || ['ended', 'deleting'].includes(snap.data().status)) return toast("Room Code not found or session has already ended.", 'error');

        enterRoom(code, user, snap.data());
    } catch (err) {
        toast("Unable to connect to the room.", 'error');
    } finally {
        openingRoom = false;
    }
};

function enterRoom(code, user, data) {
    currentRoomId = code;
    isHost = data.hostUid === user.uid;
    if (isHost && data.currentSongId) currentSong = null;
    saveActiveRoomSession();
    setupUI();
    handleRoomData(data);
    startListening();
    initParticipantPresence();
}

function saveActiveRoomSession() {
    if (!currentRoomId) return;
    try {
        sessionStorage.setItem(ROOM_SESSION_KEY, JSON.stringify({
            roomId: currentRoomId,
            uid: auth.currentUser ? auth.currentUser.uid : ""
        }));
    } catch (err) {
        console.warn("Could not save the active room session.", err);
    }
}

function clearActiveRoomSession() {
    try { sessionStorage.removeItem(ROOM_SESSION_KEY); } catch (err) {}
}

async function restoreRoomSession(user) {
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(ROOM_SESSION_KEY) || "null"); }
    catch (err) { clearActiveRoomSession(); return; }
    if (currentRoomId || openingRoom || !saved || !ROOM_CODE_RE.test(String(saved.roomId || ""))) return;

    try {
        const roomRef = doc(db, "jamRooms", saved.roomId);
        const snap = await getDoc(roomRef);
        if (!snap.exists() || ['ended', 'deleting'].includes(snap.data().status)) {
            if (!snap.metadata.fromCache) clearActiveRoomSession();
            return;
        }

        const data = snap.data();
        if (currentRoomId || openingRoom) return;
        enterRoom(saved.roomId, user, data);
        toast(isHost ? "Host session restored." : "Room session restored.", "success");
    } catch (err) {
        console.error("Could not restore the room session:", err);
        toast("Couldn't restore your room. Check your connection and try again.", "error");
    }
}

function stopRoomPresence() {
    clearInterval(heartbeatTimer);
    clearInterval(hostHeartbeatTimer);
    clearInterval(presenceCountTimer);
    heartbeatTimer = null;
    hostHeartbeatTimer = null;
    presenceCountTimer = null;
    document.removeEventListener('visibilitychange', onPresenceVisibility);
    if (presenceUnsub) { presenceUnsub(); presenceUnsub = null; }
    stopRoomListener();
    showRoomConnection('');
}

let presencePing = null;
function onPresenceVisibility() {
    if (!document.hidden && presencePing) presencePing();   // pinged again as soon as the screen is back
}

function showParticipantCount(count) {
    const badge = $('roomParticipantCount');
    if (badge) badge.innerText = `👥 ${Math.max(1, count)}`;
}

// Host only: counts active devices from the presence list and shares the number with the room
function refreshActiveCount() {
    const now = Date.now();
    let active = 0;
    presenceDocs.forEach((p) => {
        if (now - p.lastSeen < PRESENCE_STALE_MS) active++;
        else if (now - p.lastSeen > PRESENCE_PRUNE_MS && !prunedPresence.has(p.ref.path)) {
            prunedPresence.add(p.ref.path);
            deleteDoc(p.ref).catch(() => {});
        }
    });
    const shown = Math.max(1, active);
    showParticipantCount(shown);
    if (shown !== lastWrittenCount) {            // the room document is only written when the number changes
        lastWrittenCount = shown;
        updateRoom({ activeCount: shown });
    }
}

function initParticipantPresence() {
    if (!currentRoomId) return;
    clearInterval(heartbeatTimer);
    clearInterval(hostHeartbeatTimer);
    clearInterval(presenceCountTimer);
    document.removeEventListener('visibilitychange', onPresenceVisibility);
    if (presenceUnsub) { presenceUnsub(); presenceUnsub = null; }
    presenceDocs = [];
    lastWrittenCount = -1;

    const pRef = doc(db, "jamRooms", currentRoomId, "participants", participantId);
    presencePing = () => {
        if (document.hidden) return;             // a locked or background phone does not need to ping
        setDoc(pRef, {
            lastSeen: Date.now(),
            isHost: isHost,
            expireAt: new Date(Date.now() + ROOM_TTL_MS)
        }, { merge: true }).catch((err) => {
            console.warn("Presence heartbeat failed:", err);
        });
    };
    presencePing();
    heartbeatTimer = setInterval(presencePing, PRESENCE_PING_MS);
    document.addEventListener('visibilitychange', onPresenceVisibility);

    // Only the host listens to the participant list. Everyone else just reads the
    // count from the room document, which keeps Firestore reads low on the free plan.
    if (isHost) {
        presenceUnsub = onSnapshot(collection(db, "jamRooms", currentRoomId, "participants"), (snapshot) => {
            presenceDocs = snapshot.docs.map((d) => ({ ref: d.ref, lastSeen: d.data().lastSeen || 0 }));
            refreshActiveCount();
        }, () => {});
        presenceCountTimer = setInterval(refreshActiveCount, 30000);
    }
}

function handleRoomEnded() {
    clearActiveRoomSession();
    stopRoomPresence();
    currentRoomId = '';
    toast("The Host has ended the session.", "info");
    setTimeout(() => location.reload(), 1200);
}

window.leaveRoomAndRefresh = async () => {
    if (leavingRoom) return;
    const roomId = currentRoomId;
    if (roomId && isHost && !navigator.onLine) {
        return toast('Reconnect to end the room for everyone.', 'info');
    }

    leavingRoom = true;
    if (roomId && isHost) {
        try {
            await updateDoc(doc(db, "jamRooms", roomId), {
                status: "ended",
                liveStageEnabled: false,
                updatedAt: Date.now()
            });
        } catch (error) {
            leavingRoom = false;
            console.error("Unable to end room:", error);
            return toast('Could not end the room. Check your connection and try again.', 'error');
        }
    }

    clearActiveRoomSession();
    stopRoomPresence();
    currentRoomId = "";
    const wasHost = isHost;
    isHost = false;

    if (roomId && !wasHost && navigator.onLine) {
        // A failed or delayed presence cleanup must not keep someone in the room.
        const cleanup = deleteDoc(doc(db, "jamRooms", roomId, "participants", participantId))
            .catch((error) => console.warn('Could not remove participant presence:', error));
        await Promise.race([cleanup, sleep(1200)]);
    }
    location.reload();
};

function setupUI() {
    $('roomSetupScreen').classList.add('hidden');
    $('activeRoomDisplay').innerText = `Room: ${currentRoomId}`;
    $('metronomeContainer').classList.remove('hidden');
    $('drummerModeBtn').classList.remove('hidden');

    document.body.classList.toggle('is-participant', !isHost);
    $('roleBadge').innerText = isHost ? "Mode: HOST" : "Mode: Participant";
    $('roleBadge').className = isHost ? "chip chip-host" : "chip";

    $('followModeSyncBtn').classList.toggle('hidden', !isHost);
    $('liveStageControls').classList.toggle('hidden', !isHost);
    $('floatingHostController').classList.toggle('hidden', !isHost || !$('hostSectionButtons').children.length);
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
function showRoomConnection(message, retry = false) {
    const status = $('roomConnectionStatus');
    if (status.textContent !== message) status.textContent = message;
    $('roomConnectionNotice').classList.toggle('hidden', !message);
    $('retryRoomConnection').classList.toggle('hidden', !retry);
}

function stopRoomListener() {
    roomListenerGeneration++;
    clearTimeout(roomRetryTimer);
    roomRetryTimer = null;
    if (roomUnsub) roomUnsub();
    roomUnsub = null;
}

window.retryRoomConnection = () => {
    if (!currentRoomId || !navigator.onLine) return;
    roomRetryAttempt = 0;
    startListening();
};

function startListening() {
    if (!currentRoomId) return;
    stopRoomListener();
    const generation = roomListenerGeneration;
    showRoomConnection(navigator.onLine ? 'Connecting to the room…' : 'Offline. Showing the last synced chart.');
    roomUnsub = onSnapshot(doc(db, "jamRooms", currentRoomId), { includeMetadataChanges: true }, (snapshot) => {
        if (generation !== roomListenerGeneration) return;
        if (snapshot.metadata.fromCache) {
            showRoomConnection(navigator.onLine ? 'Waiting for live sync…' : 'Offline. Showing the last synced chart.');
            // Local cache misses and stale room status cannot end a session.
            if (!lastRoomData && snapshot.exists() && !['ended', 'deleting'].includes(snapshot.data().status)) {
                handleRoomData(snapshot.data());
            }
            return;
        }
        roomRetryAttempt = 0;
        showRoomConnection(snapshot.metadata.hasPendingWrites ? 'Syncing room changes…' : '');
        if (!snapshot.exists() || ['ended', 'deleting'].includes(snapshot.data().status)) {
            if (!snapshot.metadata.hasPendingWrites) handleRoomEnded();
            return;
        }
        handleRoomData(snapshot.data());
    }, (error) => {
        if (generation !== roomListenerGeneration) return;
        console.error(error);
        stopRoomListener();
        const temporary = ['unavailable', 'deadline-exceeded', 'aborted', 'internal', 'resource-exhausted'];
        if (navigator.onLine && temporary.includes(error.code) && roomRetryAttempt < 4) {
            const delay = 1000 * 2 ** roomRetryAttempt++;
            showRoomConnection('Connection interrupted. Reconnecting…', true);
            roomRetryTimer = setTimeout(startListening, delay);
        } else {
            showRoomConnection(navigator.onLine ? 'Live sync disconnected. Tap Retry to reconnect.'
                : 'Offline. Showing the last synced chart.', navigator.onLine);
        }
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

function hasCurrentEmbeddedSetlist({ setlist: ids, setlistSongs: songs }) {
    return Array.isArray(songs) && (!Array.isArray(ids) ||
        (ids.length === songs.length && ids.every((id, index) => songs[index]?.id === id)));
}

function handleRoomData(data) {
    lastRoomData = data;

    liveStageEnabled = data.liveStageEnabled === true;
    updateLiveStageUI();

    if (data.hostForceFollow !== undefined) {
        hostForceFollow = data.hostForceFollow;
        updateSharedSyncUI();
    }

    // Both roles read the shared setlist. The saved solo list stays device-local.
    let setlistChanged = false;
    if (hasCurrentEmbeddedSetlist(data)) {
        setlistChanged = applyRoomSetlist(data.setlistSongs);
    } else if (Array.isArray(data.setlist)) {
        const local = data.setlist.map(findSong);
        if (local.every(Boolean)) {
            setlistChanged = applyRoomSetlist(local);
        } else {
            setlistChanged = applyRoomSetlist(local.filter(Boolean));
            const idsSig = data.setlist.join(',');
            if (idsSig !== resolvedIdsSig) {
                resolvedIdsSig = idsSig;
                const roomId = currentRoomId;
                resolveSongsByIds(data.setlist).then((list) => {
                    if (currentRoomId !== roomId || lastRoomData?.setlist?.join(',') !== idsSig ||
                        hasCurrentEmbeddedSetlist(lastRoomData)) return;
                    list.forEach((song) => {
                        if (!cloudSongsLibrary.some((cached) => cached.id === song.id)) {
                            cloudSongsLibrary.push(song);
                        }
                    });
                    if (list.length !== data.setlist.length) resolvedIdsSig = '';
                    if (applyRoomSetlist(list)) renderSetlistUI();
                    if (list.length === data.setlist.length) handleRoomData(lastRoomData);
                });
            }
        }
    }

    const roomSongId = data.currentSongId || '';
    const followHost = isHost || hostForceFollow || liveStageEnabled;
    let songSwitched = false;

    if (followHost && !roomSongId) {
        currentSongBpm = clampBpm(data.songBpm);
        $('currentBpmInput').value = currentSongBpm;
    }

    if (followHost && !roomSongId && currentSong) {
        currentSong = null;
        currentSectionKey = '';
        currentTransposeOffset = 0;
        clearInterval(metronomeTimer);
        $('visualMetronomeFlasher').classList.add('hidden');
        stopAutoScroll();
        renderEmptyState();
        songSwitched = true;
    }

    if (followHost && roomSongId && (!currentSong || currentSong.id !== roomSongId)) {
        const found = findSong(roomSongId);
        if (found) {
            applySong(found, 0, data.songBpm);
            songSwitched = true;
        } else if (pendingSongFetchId !== roomSongId) {
            pendingSongFetchId = roomSongId;
            const roomId = currentRoomId;
            getDoc(doc(db, "songsLibrary", roomSongId)).then((d) => {
                if (currentRoomId !== roomId || !d.exists()) return;
                if (!cloudSongsLibrary.some((song) => song.id === d.id)) {
                    cloudSongsLibrary.push({ id: d.id, ...d.data() });
                }
                if (lastRoomData?.currentSongId === roomSongId) handleRoomData(lastRoomData);
            }).catch(() => {}).finally(() => {
                if (pendingSongFetchId === roomSongId) pendingSongFetchId = '';
            });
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
    if (followHost && viewingHostSong && data.activeSection && data.activeSection !== currentSectionKey) {
        currentSectionKey = data.activeSection;
        sectionChanged = true;
    }

    if (!isHost && Number.isFinite(data.activeCount)) showParticipantCount(data.activeCount);

    if (setlistChanged || songSwitched) renderSetlistUI();
    else updateSetlistNavigation();
    renderSongContent();           // skips work when nothing visible changed (heartbeats etc.)
    renderStageDisplay();
    if (sectionChanged) highlightSection(currentSectionKey, true);
    if (songSwitched || sectionChanged) updateDrummerDashboard();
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

async function selectSetlistSong(songId, list) {
    if (!canPickSetlistSong()) {
        return toast("The host is controlling song selection.", 'info');
    }
    const found = getSetlist().find((s) => s.id === songId);
    if (!found) return;

    applySong(found, 0);
    renderSetlistUI();
    renderSongContent();
    renderStageDisplay();

    const fields = {
        currentSongId: songId,
        activeSection: currentSectionKey,
        transposeOffset: 0,
        songBpm: currentSongBpm
    };
    if (list) await updateRoomSetlist(list, fields);
    else await updateRoom(fields);
}

window.selectSong = (songId) => selectSetlistSong(songId);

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
        $('statusDot').className = hostForceFollow ? "dot pulse" : "dot dot-muted";
    } else {
        $('headerSyncText').innerText = hostForceFollow ? "Follow Mode: ON" : "Follow Mode: OFF";
    }
}

/* =====================================================================
   RENDERING
   ===================================================================== */
function highlightSection(sectionKey, scroll = false) {
    $('hostSectionLabel').textContent = sectionKey;
    $('hostSectionButtons').querySelectorAll('button').forEach((button) => {
        if (button.dataset.key === sectionKey) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
    });
    const mark = (containerId, doScroll) => {
        let active = null;
        document.querySelectorAll(`#${containerId} .section-card`).forEach((el) => {
            const on = el.dataset.key === sectionKey;
            el.classList.toggle('is-active', on);
            if (on) active = el;
        });
        if (active && doScroll) {
            // Scroll inside the lyrics box only. scrollIntoView would also scroll the whole page.
            const box = $(containerId);
            const top = active.offsetTop - (box.clientHeight - active.offsetHeight) / 2;
            box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        }
    };
    mark('lyricsContainer', scroll && (isHost || hostForceFollow || liveStageEnabled));
    const overlay = $('smartStageOverlay');
    mark('stageLyricsContainer', scroll && overlay && !overlay.classList.contains('hidden'));
}

function updateSetlistNavigation() {
    const list = getSetlist();
    const index = list.findIndex((song) => song.id === currentSong?.id);
    $('setlistNavigation').classList.toggle('hidden', !canPickSetlistSong() || list.length < 2);
    $('previousSetlistSong').disabled = index <= 0;
    $('nextSetlistSong').disabled = index >= list.length - 1;
}

window.stepSetlistSong = (direction) => {
    if (!canPickSetlistSong()) return;
    const list = getSetlist();
    const index = list.findIndex((song) => song.id === currentSong?.id);
    const next = list[index + direction];
    if (next) selectSetlistSong(next.id);
};

window.toggleSetlistReorder = () => {
    if (!canEditSetlist()) return;
    reorderingSetlist = !reorderingSetlist;
    renderSetlistUI();
};

async function moveSetlistSong(songId, direction) {
    if (!canEditSetlist()) return;
    if (currentRoomId && (!navigator.onLine || !roomSetlistReady())) {
        return toast('Wait for the room setlist to sync before reordering.', 'info');
    }
    const list = [...getSetlist()];
    const index = list.findIndex((song) => song.id === songId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= list.length) return;

    [list[index], list[next]] = [list[next], list[index]];
    setEditableSetlist(list);
    await updateRoomSetlist(list);
}

function renderSetlistUI() {
    const listEl = $('songList');
    const list = getSetlist();
    const editable = canEditSetlist();
    const reorder = $('setlistReorder');
    if (!editable || list.length < 2) reorderingSetlist = false;
    reorder.classList.toggle('hidden', !editable || list.length < 2);
    reorder.setAttribute('aria-pressed', String(reorderingSetlist));
    reorder.textContent = reorderingSetlist ? 'Done' : 'Reorder';
    updateSetlistNavigation();

    const active = document.activeElement;
    const focusedSongId = listEl.contains(active) ? active.closest('.setlist-row')?.dataset.songId : '';
    const focusedAction = active?.dataset.setlistAction;
    listEl.replaceChildren();
    if (!list.length) {
        const message = document.createElement('p');
        message.className = 'empty-note';
        message.textContent = editable ? 'Setlist is empty. Tap Browse to add songs.' : 'Waiting for the host to add songs.';
        listEl.append(message);
        return;
    }

    list.forEach((song, index) => {
        const title = song.title || 'Untitled song';
        const row = document.createElement('div');
        row.className = 'setlist-row';
        row.dataset.songId = song.id;
        const selected = currentSong?.id === song.id;
        const pick = document.createElement('button');
        pick.type = 'button';
        pick.dataset.setlistAction = 'select';
        pick.className = `setlist-item${selected ? ' is-selected' : ''}`;
        if (selected) pick.setAttribute('aria-current', 'true');
        pick.innerHTML = `<span class="setlist-song-label"><span class="title">${esc(title)}</span><span class="setlist-song-artist">${esc(song.artist || 'Unknown artist')}</span></span><span class="meta"><span class="pill pill-bpm">${esc(song.bpm || 120)}</span><span class="pill pill-key">${esc(song.key || 'C')}</span></span>`;
        pick.addEventListener('click', () => selectSetlistSong(song.id));
        row.append(pick);

        if (editable) {
            const actions = document.createElement('div');
            actions.className = 'setlist-actions';
            const actionButton = (text, label, action, onClick, disabled = false) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'icon-btn';
                button.textContent = text;
                button.setAttribute('aria-label', label);
                button.title = label;
                button.dataset.setlistAction = action;
                button.disabled = disabled;
                button.addEventListener('click', onClick);
                actions.append(button);
            };
            if (reorderingSetlist) {
                actionButton('↑', `Move ${title} up`, 'up', () => moveSetlistSong(song.id, -1), index === 0);
                actionButton('↓', `Move ${title} down`, 'down', () => moveSetlistSong(song.id, 1), index === list.length - 1);
            } else {
                actionButton('✕', `Remove ${title}`, 'remove', (event) => window.removeSongFromSetlist(event, song.id));
            }
            row.append(actions);
        }
        listEl.append(row);
        if (focusedSongId === song.id) {
            const focus = [...row.querySelectorAll('button')].find((button) =>
                button.dataset.setlistAction === focusedAction && !button.disabled);
            (focus || pick).focus({ preventScroll: true });
        }
    });
}

function renderEmptyState() {
    $('songTitle').innerText = "Welcome to WorSync 🎸";
    $('songArtist').innerText = "No song selected";
    $('originalSongKeyDisplay').innerText = "-";
    $('currentKey').innerText = "C";
    const mine = $('myKeyDisplay');
    if (mine) mine.innerText = "-";
    $('hostSectionButtons').innerHTML = '';
    $('hostSectionLabel').textContent = '';
    $('floatingHostController').classList.add('hidden');
    $('lyricsContainer').innerHTML = `<p class="empty-note">No song selected yet.</p>`;
    lastRenderSig = '';
    lastRenderedSongId = null;
    renderStageDisplay();
}

function renderSongContent(force = false) {
    if (!currentSong) return;
    const song = currentSong;

    // Chords you see = shared room key, plus your own "Mine" transpose (device only)
    const shift = mod12(currentTransposeOffset + personalTranspose - capoFret);
    const sig = [song.id, currentTransposeOffset, personalTranspose, capoFret, (song.text || '').length, song.key || '', isHost ? 1 : 0].join('|');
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

    const container = $('lyricsContainer');
    const sameSong = lastRenderedSongId === song.id;
    const prevScroll = container.scrollTop;
    container.innerHTML = '';
    const hostButtonsContainer = $('hostSectionButtons');
    hostButtonsContainer.innerHTML = '';

    const sections = parseSections(song.text || '');
    if (sections.length === 0) {
        container.innerHTML = `<p class="empty-note">This song has no lyrics yet.</p>`;
    }

    sections.forEach((sec, idx) => {
        const div = document.createElement('div');
        div.id = `section-${idx}`;
        div.dataset.key = sec.key;
        div.className = 'section-card';
        div.onclick = () => handleSectionClick(sec.key);

        const body = sec.text.split('\n').map((l) => renderLyricLine(l, shift, flats)).join('\n');
        div.innerHTML = `<h3 class="section-title">${esc(sec.key)}</h3><pre class="chord-lyrics-pre">${body}</pre>`;
        container.appendChild(div);

        if (isHost) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'section-chip';
            button.dataset.key = sec.key;
            button.textContent = sec.key;
            button.onclick = () => updateHostState(sec.key);
            hostButtonsContainer.appendChild(button);
        }
    });

    $('floatingHostController').classList.toggle('hidden', !isHost || !sections.length);

    // A key change must not throw the reader back to the top
    if (sameSong) container.scrollTop = prevScroll;
    lastRenderedSongId = song.id;
    highlightSection(currentSectionKey, !sameSong);
    renderStageDisplay();
}

/* =====================================================================
   ADD SONG
   ===================================================================== */
let returnToCloudBrowser = false;

window.openAddSongModal = (fromBrowse = false) => {
    if (!canEditSetlist()) return toast("Only the Host can add songs in a room.", 'error');
    returnToCloudBrowser = fromBrowse;
    $('addSongModal').classList.remove('hidden');
    if (fromBrowse) {
        window.closeCloudBrowser();
        const importer = $('songImportPanel');
        importer.open = true;
        importer.querySelector('summary').focus();
    }
};

window.closeAddSongModal = (showBrowser = true) => {
    $('addSongModal').classList.add('hidden');
    if (returnToCloudBrowser && showBrowser) {
        $('cloudBrowserModal').classList.remove('hidden');
        window.filterCloudSongs();
        $('cloudAddSongButton').focus();
    }
    returnToCloudBrowser = false;
};

function readSongDraft() {
    return {
        title: $('newSongTitle').value.trim(),
        artist: $('newSongArtist').value.trim(),
        key: readSongKey($('newSongKey').value, true),
        bpm: clampBpm($('newSongBpm').value),
        text: $('newSongText').value.trim()
    };
}

window.convertPastedSong = () => {
    const source = $('songImportText').value;
    const status = $('songImportStatus');
    if (!source.trim() || /^https?:\/\/\S+$/i.test(source.trim())) {
        status.textContent = 'Paste the chord sheet text into the converter.';
        return;
    }
    const song = convertPastedChart(source);
    if (!song.text.trim() || song.text.length > 30000) {
        status.textContent = 'Paste a chart with lyrics or chords and no more than 30,000 converted characters.';
        return;
    }
    const editor = $('newSongText');
    if (editor.value.trim() && editor.value !== song.text && !confirm('Replace the current chord and lyrics draft?')) return;

    for (const [id, value] of [['newSongTitle', song.title], ['newSongArtist', song.artist], ['newSongKey', song.key]]) {
        const field = $(id);
        if (value && !field.value.trim()) field.value = value;
    }
    const bpm = $('newSongBpm');
    if (song.bpm && (!bpm.value || bpm.value === bpm.defaultValue)) bpm.value = song.bpm;
    editor.value = song.text;
    const notes = ['Converted. Review the chart before saving.'];
    if (!$('newSongKey').value.trim()) notes.push('Enter the chart’s original key.');
    if (song.capo) notes.push(`The source lists capo ${song.capo}. Check the chord shapes and key.`);
    status.textContent = notes.join(' ');
};

window.previewSongDraft = () => {
    const song = readSongDraft();
    if (!song.text) {
        $('newSongText').focus();
        return toast('Add lyrics or chords to preview the chart.', 'info');
    }
    openSongPreview(song);
};

window.saveNewSongToCloud = async () => {
    if (!canEditSetlist()) return toast("Only the Host can add songs in a room.", 'error');

    if (currentRoomId && !roomSetlistReady()) return toast("The room setlist is still loading.", 'info');

    const { artist, title, key, bpm, text } = readSongDraft();

    if (!artist || !title || !text) return toast("Please fill in Artist, Title, and Text!", 'error');
    if (!key) {
        $('newSongKey').focus();
        return toast("Enter a musical key such as E, Bb, or F#m.", 'error');
    }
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
    const list = [...getSetlist(), newSongData];
    setEditableSetlist(list);

    // Close and reset first: Firestore writes wait for the server and can stall when offline
    closeAddSongModal(false);
    ['newSongArtist', 'newSongTitle', 'newSongKey', 'newSongText'].forEach((f) => { $(f).value = ''; });
    $('newSongBpm').value = '120';
    $('songImportText').value = '';
    $('songImportStatus').textContent = '';
    $('songImportPanel').open = false;

    toast("Added to your setlist. Uploading to the cloud…", 'info');
    uploadPendingSongs();
    await selectSetlistSong(songId, list);
};

/* =====================================================================
   BOOT (kept at the very end so every function and constant above exists first)
   ===================================================================== */
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
else init();
