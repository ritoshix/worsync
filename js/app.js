import { initPhoneRemote } from './presenter-remote.js?v=1.7.6';
import { initMusicians } from './musicians.js?v=1.7.6';
import { initCues, initMusicTools, renderRoster } from './performance.js?v=1.7.6';
import { initBackup, initLibraryTools, appendSongs } from './library-tools.js?v=1.7.6';
import { initChartImport, duplicateChart } from './chart-import.js?v=1.7.6';
import * as roomSdk from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { publicRooms } from './public-rooms.js';
import { rememberRoom, initRoomHistory } from './room-history.js';
import { ROOM_CODE_RE, ROOM_TTL_MS, openHostedRoom } from './room-hosting.js';
import { esc, SHARP, mod12, readSongKey, normalizeKey, semitoneOf, keyUsesFlats, shiftedKeyName, renderLyricLine, renderChartBody } from './chart-music.js?v=1.7.6';
import { firebaseConfig } from './firebase-config.js';
import { parseSections } from './chart-sections.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
    getAuth, signInAnonymously, onAuthStateChanged, GoogleAuthProvider,
    signInWithPopup, linkWithPopup, EmailAuthProvider, linkWithCredential,
    signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, reload, signOut
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getDocFromServer, getFirestore, collection, doc, setDoc, getDoc, getDocsFromServer, onSnapshot, updateDoc, deleteDoc, runTransaction, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* =====================================================================
   HELPERS
   ===================================================================== */
const $ = (id) => document.getElementById(id);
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
    if (document.body.classList.contains('library-open')) box.replaceChildren(el);
    else box.appendChild(el);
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
    window.dispatchEvent(new Event('worsync-account-change'));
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
        if (window.worsyncDesktop) {
            status.textContent = 'Desktop uses email/password sign-in. For an existing Google account, use Reset password with the same email to set a password. Google sign-in remains available in your web browser.';
            return;
        }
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
        const { openAdminDashboard } = await import('./admin.js?v=1.7.6');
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
    if (currentRoomId) {
        showRoomConnection('Offline. Showing the last synced chart.');
        showRoster();
    }
});
window.addEventListener('online', () => {
    updateDashboardOfflineNotice();
    renderRecentSongs();
    if (currentRoomId) {
        showRoomConnection('Reconnecting to the room…');
        if (!roomUnsub) window.retryRoomConnection();
        else if (isHost && !presenceUnsub) initParticipantPresence();
        else presencePing?.();
    }
    if (document.documentElement.classList.contains('show-public-landing')) return;
    ensureAuth().then((user) => {
        if (!user) return;
        attachLibraryListener();
        if (!currentRoomId) restoreRoomSession(user);
        if (!$('cloudBrowserModal').classList.contains('hidden') || !$('libraryPage').classList.contains('hidden')) fetchFullLibrary().catch(() => {});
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
let delayTimer = null;
let delayed = false;
let presenceReady = false;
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
const phoneRemote = initPhoneRemote(() => ({
    db, runTransaction, user:auth.currentUser,
    ref:isHost && currentRoomId && !leavingRoom ? doc(db,'jamRooms',currentRoomId) : null
}));
let lastRenderedChart = null;
let renderRevision = 0;
let resolvedIdsSig = '';
let pendingSongFetchId = '';
let recentStatus = 'loading';
let welcomeFallback = null;
let loadingWelcomeFallback = false;
let libraryRefresh = null;
let cachedCount = 0, cachedBytes = 0, cacheFailed = false, fullSyncTime = 0;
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
let presenceDocs = [];
let presenceCountTimer = null;
let lastWrittenCount = -1;
const prunedPresence = new Set();         // falls back to ids-only if Firestore rules reject the extra field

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
    window.addEventListener("hashchange", routeLibrary);
    if (location.hash === "#library") routeLibrary();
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
    const bytes = new Uint32Array(8);
    (self.crypto || window.crypto).getRandomValues(bytes);
    let code = '';
    bytes.forEach((b) => { code += chars[b % chars.length]; });
    const input = $('hostCodeInput');
    if (input) input.value = code;
};

function registerServiceWorker() {
    if (!window.worsyncMobile && 'serviceWorker' in navigator) {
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
            cachedCount = cloudSongsLibrary.length;
            cachedBytes = new Blob([cachedCloud]).size;
        } catch (e) {
            cloudSongsLibrary = [];
        }
    }
    cloudSongsLibrary = mergeWithPending(cloudSongsLibrary);
    renderRecentSongs();
}

function persistCloudCache() {
    try {
        const data = JSON.stringify(cloudSongsLibrary);
        localStorage.setItem('worsync_cloud_cache', data);
        cachedCount = cloudSongsLibrary.length;
        cachedBytes = new Blob([data]).size;
        if (fullSyncTime) {
            localStorage.setItem('worsync_cloud_cache_time', String(fullSyncTime));
            fullSyncTime = 0;
        }
        cacheFailed = false;
        return true;
    } catch (cacheError) {
        cacheFailed = true;
        console.warn('Could not update local cloud-song cache.', cacheError);
        return false;
    }
}

function sameChart(a, b) {
    return a === b || !!a && !!b && a.id === b.id && a.text === b.text && a.title === b.title &&
        a.artist === b.artist && a.key === b.key && a.bpm === b.bpm;
}

function upsertCloudSongs(list) {
    const cloudIds = new Set(list.map((s) => s.id));
    const before = pendingSongs.length;
    pendingSongs = pendingSongs.filter((p) => !cloudIds.has(p.id));
    if (pendingSongs.length !== before) savePendingSongs();
    let changed = pendingSongs.length !== before;
    for (const song of list) {
        const i = cloudSongsLibrary.findIndex((s) => s.id === song.id);
        if (i === -1) cloudSongsLibrary.push(song);
        else {
            const cached = cloudSongsLibrary[i];
            if (sameChart(cached, song) && songAddedTime(cached) === songAddedTime(song)) continue;
            cloudSongsLibrary[i] = song;
        }
        changed = true;
    }
    return changed;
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
        if (!snapshot.metadata.fromCache && upsertCloudSongs(welcomeFallback)) {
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
        // Local uploads already appear via pendingSongs. Wait for a confirmed server
        // snapshot before changing the durable cache or acknowledging those uploads.
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        const recent = snapshot.docs.map(entry => ({ ...entry.data(), id: entry.id }));
        if (recent.length || welcomeFallback) clearTimeout(loadTimeout);
        const unchanged = liveCloudSongs && recent.length === liveCloudSongs.length &&
            recent.every((song,i) => sameChart(song, liveCloudSongs[i]) &&
                songAddedTime(song) === songAddedTime(liveCloudSongs[i]));
        liveCloudSongs = recent;
        recentStatus = recent.length || welcomeFallback ? 'ready' : 'loading';
        if (recent.length < RECENT_LIMIT) loadWelcomeFallback();
        if (upsertCloudSongs(recent)) {
            persistCloudCache();
            updateArtistSuggestions();
        } else if (unchanged) return;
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
    if (!force && !cacheFailed && localStorage.getItem('worsync_cloud_cache') !== null && Date.now() - last < CLOUD_CACHE_TTL_MS) {
        $('cloudSyncStatus').textContent = 'Showing recently synced songs.';
        return Promise.resolve(false);
    }

    const button = $('cloudSyncButton');
    const status = $('cloudSyncStatus');
    button.disabled = true;
    status.textContent = 'Syncing library…';
    libraryRefresh = (async () => {
        let timer;
        try {
            const request = ensureAuth().then(user => {
                if (!user) throw new Error('Sign-in unavailable');
                return getDocsFromServer(collection(db, 'songsLibrary'));
            });
            const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => reject(Error('Library sync timed out')), 20000);
            });
            const snapshot = await Promise.race([request, timeout]);
            const cloudDocs = snapshot.docs.filter((entry) => !entry.metadata.hasPendingWrites)
                .map((entry) => ({ ...entry.data(), id: entry.id }));
            librarySyncRevision++;
            cloudSongsLibrary = mergeWithPending(cloudDocs, true);
            const newestFirst = (a, b) => songAddedTime(b) - songAddedTime(a);
            liveCloudSongs = cloudDocs.filter((song) => song.createdAt != null).sort(newestFirst).slice(0, RECENT_LIMIT);
            welcomeFallback = cloudDocs.sort(newestFirst).slice(0, RECENT_LIMIT);
            recentStatus = 'ready';
            fullSyncTime = Date.now();
            persistCloudCache();
            updateArtistSuggestions();
            renderRecentSongs();
            if (!$('cloudBrowserModal').classList.contains('hidden')) window.filterCloudSongs();
            status.textContent = cacheFailed ? 'Cloud loaded. Offline storage failed.' : 'Library up to date.';
            return true;
        } catch (error) {
            status.textContent = 'Sync unavailable. Showing saved songs.';
            throw error;
        } finally {
            clearTimeout(timer);
            button.disabled = false;
            libraryRefresh = null;
            refreshLibraryPage();
        }
    })();
    return libraryRefresh;
}

function savePendingSongs() {
    try { localStorage.setItem('worsync_pending_songs', JSON.stringify(pendingSongs)); return true; } catch { return false; }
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
    if (uploadingPending || !navigator.onLine || pendingSongs.length === 0) return;
    uploadingPending = true;
    refreshLibraryPage();
    try {
        const user = await ensureAuth();
        if (!user) return;
        // The queue can grow while setDoc waits. Failed entries get one attempt per pass.
        const attempted = new Set();
        while (navigator.onLine) {
            const song = pendingSongs.find(item => !attempted.has(item.id));
            if (!song) break;
            attempted.add(song.id);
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
        refreshLibraryPage();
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
        // With a confirmed ordered query, only undated legacy documents need fallback.
        const older = (welcomeFallback || []).filter(song => !latest.has(song.id) &&
            (!liveCloudSongs || song.createdAt == null));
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
    $('previewFavorite').classList.toggle('hidden', !song.id);
    if (song.id) {
        tools.viewed(song);
        tools.star($('previewFavorite'), song);
    }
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
    refreshLibraryPage();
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
        if (cacheFailed) return toast('Library loaded, but offline storage failed.', 'error');
        const count = cloudSongsLibrary.filter((song) => !previousIds.has(song.id)).length;
        toast(`Synced! Found ${count} new song(s) from the cloud.`, 'success');
    } catch (e) {
        toast("Sync failed. Please check your network connection.", 'error');
    }
};

let libraryDraft = false;
let libraryView = 'all';

function replacePersonal(songs) {
    localStorage.setItem('worsync_personal_setlist', JSON.stringify(songs));
    personalSetlist = songs;
    if (!currentRoomId) {
        if (!songs.length) {
            currentSong = null;
            clearInterval(metronomeTimer);
            renderEmptyState();
        } else if (!songs.includes(currentSong)) {
            applySong(songs[0]);
            renderSongContent(true);
        }
        renderSetlistUI();
    }
    renderRecentSongs();
}

async function appendRoom(charts) {
    if (!isHost || !currentRoomId || !navigator.onLine) throw Error('Host unavailable');
    const ref = doc(db, 'jamRooms', currentRoomId);
    await runTransaction(db, async tx => {
        const room = (await tx.get(ref)).data();
        if (currentRoomId !== ref.id || !isHost || !auth.currentUser || !room ||
            room.hostUid !== auth.currentUser.uid || ['ended','deleting'].includes(room.status))
            throw Error('Room no longer available');
        const fields = appendSongs(room, charts);
        if (fields) tx.update(ref, { ...fields, updatedAt: Date.now() });
    });
}

function favoritesKey() {
    const user = auth.currentUser;
    const personal = 'worsync_favorites_' + user?.uid;
    return user && !user.isAnonymous && localStorage.getItem(personal) !== null ? personal : 'worsync_favorites';
}
initBackup(() => Boolean(currentRoomId), toast);
const tools = initLibraryTools({
    favoritesKey,
    refresh: refreshLibraryPage, notify: toast, replacePersonal, appendRoom,
    target: () => $('libraryTarget').value,
    setlist: () => $('libraryTarget').value === 'room' ? (roomSetlistReady() ? roomSetlist : []) : personalSetlist,
    showSet: () => setLibraryView('set')
});

window.addEventListener('worsync-account-change', () => {
    tools.reload();
    refreshLibraryPage();
});
initMusicians({
    sdk: roomSdk, db, auth, favoritesKey,
    apply(profile) {
        capoFret = profile.capo;
        personalTranspose = profile.transpose;
        renderPersonalSettings();
        renderSongContent(true);
        tools.reload();
        refreshLibraryPage();
        window.dispatchEvent(new Event('worsync-preferences-applied'));
    }
});

function personalRowActions(song) {
    const actions = document.createElement('div');
    actions.className = 'set-actions';
    const index = personalSetlist.indexOf(song);
    for (const [symbol, label, step] of [['↑','Move up',-1], ['↓','Move down',1], ['×','Remove',0]]) {
        const button = document.createElement('button');
        button.className = 'btn btn-ghost btn-sm';
        button.textContent = symbol;
        button.setAttribute('aria-label', label + ' ' + song.title);
        button.disabled = index + step < 0 || index + step >= personalSetlist.length;
        button.onclick = () => {
            const next = [...personalSetlist];
            if (!step && !confirm('Remove “' + song.title + '” from your personal setlist?')) return;
            next.splice(index, 1);
            if (step) next.splice(index + step, 0, song);
            try { replacePersonal(next); }
            catch { toast('Could not save this setlist on your device.', 'error'); }
        };
        actions.append(button);
    }
    return actions;
}

function offlineStatus() {
    const last = Number(localStorage.getItem('worsync_cloud_cache_time'));
    const online = navigator.onLine;
    $('offlineSummary').textContent = (online ? 'Online' : 'Offline') + ' · ' + cachedCount +
        ' cached · ' + pendingSongs.length + ' pending' + (cacheFailed ? ' · Storage error' : '');
    $('offlineInfo').textContent = 'Last full sync · ' + (last ? new Date(last).toLocaleString() : 'Never') +
        ' · ' + Math.ceil(cachedBytes / 1024) + ' KB. ' +
        (cacheFailed ? 'Some songs could not be saved. Free space and retry storage.'
            : online ? 'Sync downloads the full library. Recent songs update automatically.' : 'Live sync is paused. Saved charts are available.');
    $('retryCache').hidden = !cacheFailed;
    $('retryUploads').hidden = !pendingSongs.length;
    $('retryUploads').disabled = !online || uploadingPending;
    $('clearCache').disabled = !cachedCount || !!libraryRefresh || !!pendingSongs.length;
    $('libraryRefresh').disabled = !online || !!libraryRefresh;
}
$('retryCache').onclick = () => {
    if (persistCloudCache()) $('cloudSyncStatus').textContent = 'Saved to this device.';
    refreshLibraryPage();
};
$('retryUploads').onclick = () => uploadPendingSongs().catch(() => toast('Unable to retry uploads.', 'error'));
$('clearCache').onclick = () => {
    if (pendingSongs.length || libraryRefresh || !confirm('Clear downloaded library songs on this browser? Personal setlists, plans and stars stay saved. Sync to download again.')) return;
    localStorage.removeItem('worsync_cloud_cache');
    localStorage.removeItem('worsync_cloud_cache_time');
    librarySyncRevision++;
    cachedCount = cachedBytes = fullSyncTime = 0;
    cacheFailed = false;
    cloudSongsLibrary = [];
    liveCloudSongs = welcomeFallback = null;
    recentStatus = 'ready';
    $('cloudSyncStatus').textContent = 'Downloads cleared. Sync to restore the library.';
    updateArtistSuggestions();
    renderRecentSongs();
};



function refreshLibraryPage() {
    if ($('libraryPage').classList.contains('hidden')) return;
    const target = $('libraryTarget');
    const option = target.options[1];
    option.disabled = option.hidden = !(currentRoomId && isHost);
    if (option.disabled) target.value = 'personal';
    option.textContent = 'Room ' + (currentRoomId || '');
    const set = target.value === 'room' ? roomSetlist : personalSetlist;
    const query = $('librarySearch').value.trim().toLowerCase();
    offlineStatus();
    let songs = tools.list(libraryView, roomSetlist, personalSetlist, cloudSongsLibrary)
        ?? (libraryView === 'set' ? set : [...cloudSongsLibrary]);
    if (libraryView === 'new') songs = songs.filter(song => songAddedTime(song) > 0).sort((a,b) => songAddedTime(b) - songAddedTime(a)).slice(0, 12);
    if (libraryView === 'all') songs.sort((a,b) => (a.title || '').localeCompare(b.title || ''));
    const results = songs.filter(song => [song.title, song.artist].some(value => value?.toLowerCase().includes(query)));
    const state = navigator.onLine ? $('cloudSyncStatus').textContent : 'Offline · saved songs';
    $('librarySummary').textContent = [libraryView === 'new' ? 'Latest additions' : '', results.length + (results.length === 1 ? ' song' : ' songs'), state].filter(Boolean).join(' · ');
    renderCloudBrowserList(results, true, set);
    if (!results.length && !query) {
        $('libraryResults').firstElementChild.textContent = libraryView === 'set'
            ? 'Setlist empty. Choose All songs to add a chart.'
            : libraryView === 'favorites' ? 'Star a song to find it here. Sync to restore downloaded songs.'
            : libraryView === 'recent' ? 'Open a chart to see it here.'
            : libraryView === 'plans' ? 'Saved songs appear here in service order.'
            : libraryView === 'new' ? 'No dated uploads yet. Older charts are in All songs.'
            : navigator.onLine ? 'No songs loaded yet.' : 'No saved songs on this device.';
    }
}

function setLibraryView(view) {
    libraryView = view;
    if (view === 'plans') $('librarySearch').value = '';
    document.querySelectorAll('[data-library-view]').forEach(button =>
        button.setAttribute('aria-pressed', String(button.dataset.libraryView === view)));
    refreshLibraryPage();
}

async function addFromLibrary(song, button) {
    button.disabled = true;
    try {
        if ($('libraryTarget').value === 'room') {
            await appendRoom([song]);
            toast('Added to room setlist.', 'success');
        } else {
            if (!personalSetlist.some(item => item.id === song.id)) {
                const next = [...personalSetlist, song];
                localStorage.setItem('worsync_personal_setlist', JSON.stringify(next));
                personalSetlist = next;
                if (!currentRoomId) renderSetlistUI();
            }
            toast('Added to personal setlist.', 'success');
        }
    } catch { toast('Could not add this song. Check your connection or device storage.', 'error'); }
    refreshLibraryPage();
}

function routeLibrary() {
    const open = location.hash === '#library';
    if (!open && $('libraryPage').classList.contains('hidden')) return;
    if (libraryDraft) closeAddSongModal();
    $('libraryPage').classList.toggle('hidden', !open);
    document.body.classList.toggle('library-open', open);
    document.title = open ? 'Song Library · WorSync' : 'WorSync Chords';
    if (!open) return;
    window.openWorSyncDashboard();
    window.closeSetlist();
    tools.reload();
    $('libraryTitle').focus({ preventScroll: true });
    refreshLibraryPage();
    fetchFullLibrary().catch(() => {}).finally(refreshLibraryPage);
}

$('libraryBack').onclick = () => { location.hash = ''; };
$('libraryCreate').onclick = () => window.openAddSongModal();
$('libraryUpdates').onclick = () => $('releaseNotes').showModal();
$('librarySearch').oninput = $('libraryTarget').onchange = refreshLibraryPage;
$('libraryRefresh').onclick = async () => {
    $('libraryRefresh').disabled = true;
    try { await window.manualSyncCloud(); }
    finally { $('libraryRefresh').disabled = false; refreshLibraryPage(); }
};
document.querySelectorAll('[data-library-view]').forEach(button =>
    button.onclick = () => setLibraryView(button.dataset.libraryView));
new MutationObserver(refreshLibraryPage).observe($('cloudSyncStatus'), {childList: true});
window.addEventListener('offline', refreshLibraryPage);
window.addEventListener('online', refreshLibraryPage);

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

function renderCloudBrowserList(list, page = false, target = getSetlist()) {
    if (!page) list = [...list].sort((a, b) => songAddedTime(b) - songAddedTime(a));
    const container = $(page ? 'libraryResults' : 'cloudSongList');
    container.innerHTML = '';
    if (list.length === 0) {
        container.innerHTML = `<p class="empty-note">No songs to display.</p>`;
        return;
    }

    const setlistIds = new Set(page || showCloudSetlistActions ? target.map((song) => song.id) : []);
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

        if (page && libraryView === 'set' && $('libraryTarget').value === 'personal') {
            item.append(personalRowActions(song));
        } else if (page || showCloudSetlistActions) {
            if (page) {
                const star = document.createElement('button');
                star.className = 'favorite';
                tools.star(star, song, true);
                item.append(star);
            }
            const added = setlistIds.has(song.id);
            const button = document.createElement('button');
            button.type = 'button';
            button.className = added ? 'btn btn-ghost btn-sm' : 'btn btn-primary btn-sm';
            button.textContent = added ? 'Added ✓' : '+ Add';
            button.disabled = added;
            if (page) {
                button.setAttribute('aria-label', (added ? 'Already added ' : 'Add ') + song.title);
                if (libraryView === 'new' && songAddedTime(song)) {
                    const date = document.createElement('span');
                    date.className = 'm';
                    date.textContent = new Date(songAddedTime(song)).toLocaleDateString();
                    preview.append(date);
                }
            }
            button.addEventListener('click', () => page ? addFromLibrary(song, button) : addSongToPersonalSetlist(song));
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
const stageSettings = $('stageSettings');
try { stageSettings.open = localStorage.getItem('worsync_stage_settings_open') === 'true'; } catch {}
stageSettings.addEventListener('toggle', () => {
    try { localStorage.setItem('worsync_stage_settings_open', String(stageSettings.open)); } catch {}
});

function renderPersonalSettings() {
    const transpose = personalTranspose > 0 ? `+${personalTranspose}` : String(personalTranspose);
    $('personalTransposeDisplay').textContent = transpose;
    $('stageTransposeDisplay').textContent = transpose;
    $('capoDisplay').textContent = capoFret;
    $('stageCapoValue').textContent = capoFret;
    $('stageSettingsValues').textContent = `Transpose ${transpose} · Capo ${capoFret}`;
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
    await updateRoom({ currentSongId: currentSong.id, transposeOffset: currentTransposeOffset });
};

window.selectRoomKey = async (targetKey) => {
    if ((currentRoomId && !isHost) || !currentSong) return;
    const keyIndex = SHARP.indexOf(targetKey);
    if (keyIndex < 0) return;
    currentTransposeOffset = mod12(keyIndex - semitoneOf(currentSong.key));
    renderSongContent();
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
        if (key) key.textContent = '';
        if (bpm) bpm.textContent = '';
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
    if (lyrics.dataset.sig !== String(renderRevision)) {
        const source = $('lyricsContainer');
        lyrics.innerHTML = source ? source.innerHTML : '';
        lyrics.dataset.sig = String(renderRevision);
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
    btn.className = "btn-mini btn-mini-danger";
    btn.innerText = "Stop";
    scheduleAutoScroll();
};

function scheduleAutoScroll() {
    clearInterval(autoScrollInterval);
    const container = $('lyricsContainer');
    const scrollSpeed = Math.max(30, Math.floor(12000 / currentSongBpm));
    autoScrollInterval = setInterval(() => { container.scrollTop += 1; }, scrollSpeed);
}

window.showRoomQR = () => {
    if (!currentRoomId) return;
    $('qrRoomCodeText').innerText = `Room Code: ${currentRoomId}`;
    $('qrImage').src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(currentRoomId)}&bgcolor=1e293b&color=f59e0b`;
    $('qrModal').classList.remove('hidden');
};

window.updateRoomBpm = async (newBpm) => {
    if (!isHost || !currentRoomId) return;
    const bpm = clampBpm(newBpm);
    $('currentBpmInput').value = bpm;
    if (currentSongBpm === bpm && lastRoomData?.songBpm === bpm) return;
    currentSongBpm = bpm;
    startVisualMetronome(currentSongBpm);
    renderStageDisplay();
    await updateRoom({ songBpm: currentSongBpm });
};

function startVisualMetronome(bpm) {
    if (isAutoScrolling) scheduleAutoScroll();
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
        const data = await openHostedRoom(runTransaction, db, roomRef, user.uid);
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
    participantId = user.uid;
    rememberRoom(user.uid, code, data);
    currentRoomId = code;
    isHost = data.hostUid === user.uid;
    if (isHost && data.currentSongId) currentSong = null;
    saveActiveRoomSession();
    lastRoomData = data;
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
    clearInterval(presenceCountTimer);
    heartbeatTimer = null;
    presencePing = null;
    clearTimeout(delayTimer);
    showCue(null);
    $('teamDialog').close();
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

const showCue = initCues(async build => {
    if (!currentRoomId || !isHost || !navigator.onLine) return false;
    const ref = doc(db, 'jamRooms', currentRoomId);
    await runTransaction(db, async tx => {
        const data = (await tx.get(ref)).data();
        if (!auth.currentUser || currentRoomId !== ref.id || !isHost || !data ||
            data.hostUid !== auth.currentUser.uid || ['ended','deleting'].includes(data.status)) throw Error('Unavailable');
        tx.update(ref, { ...build(data), updatedAt: Date.now() });
    });
    return true;
});
const showMusicTools = initMusicTools(openSongPreview, normalizeKey, clampBpm);

function showRoster() {
    if (!$('teamDialog').open) return;
    renderRoster($('teamRoster'), presenceReady && navigator.onLine ? presenceDocs : null, participantId);
}
$('roomParticipantCount').onclick = () => {
    if (!isHost || !currentRoomId) return;
    $('teamDialog').showModal();
    showRoster();
    clearInterval(rosterTimer);
    rosterTimer = setInterval(showRoster, 5000);
};
let rosterTimer;
$('teamDialog').addEventListener('close', () => clearInterval(rosterTimer));

function showParticipantCount(count) {
    const badge = $('roomParticipantCount');
    if (badge) badge.textContent = (isHost ? 'Team ' : '👥 ') + Math.max(1, count);
}

// Host only: counts active devices from the presence list and shares the number with the room
function refreshActiveCount() {
    showRoster();
    if (!presenceReady || !isHost || !navigator.onLine) return;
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
    clearInterval(presenceCountTimer);
    document.removeEventListener('visibilitychange', onPresenceVisibility);
    if (presenceUnsub) { presenceUnsub(); presenceUnsub = null; }
    presenceDocs = [];
    presenceReady = false;
    lastWrittenCount = lastRoomData?.activeCount ?? -1;
    $('roomParticipantCount').disabled = !isHost;
    showParticipantCount(lastRoomData?.activeCount || 1);

    const pRef = doc(db, "jamRooms", currentRoomId, "participants", participantId);
    presencePing = () => {
        if (document.hidden || !navigator.onLine) return;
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
        presenceUnsub = onSnapshot(collection(db, "jamRooms", currentRoomId, "participants"), { includeMetadataChanges: true }, (snapshot) => {
            presenceReady = !snapshot.metadata.fromCache;
            if (snapshot.metadata.hasPendingWrites) return;
            presenceDocs = snapshot.docs.map((d) => ({ ref: d.ref, lastSeen: Number(d.data().lastSeen) || 0 }));
            refreshActiveCount();
        }, () => {
            presenceReady = false;
            presenceUnsub = null;
            showRoster();
        });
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
    roomDiscovery.setRoom(isHost ? currentRoomId : null, isHost ? auth.currentUser?.uid : null, lastRoomData);
    $('roomSetupScreen').classList.add('hidden');
    $('activeRoomDisplay').innerText = `Room: ${currentRoomId}`;
    $('roomPresenterLink').href = `presenter.html?room=${encodeURIComponent(currentRoomId)}`;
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
    const state = !navigator.onLine ? 'Offline' : !message ? 'Connected' :
        message.startsWith('Syncing') ? 'Syncing' : message.includes('disconnected') ? 'Disconnected' : 'Reconnecting';
    const paint = label => {
        $('monitorSync').textContent = label;
        document.querySelectorAll('[data-sync-state]').forEach(el => {
            el.classList.remove('hidden');
            el.textContent = label;
            el.dataset.ready = String(label === 'Connected');
        });
    };
    if (!message || !navigator.onLine || state === 'Disconnected') {
        clearTimeout(delayTimer);
        delayTimer = null;
        delayed = false;
    } else if (!delayTimer) {
        delayTimer = setTimeout(() => {
            delayed = true;
            paint('Sync delayed');
            $('roomConnectionStatus').textContent = 'Sync delayed. Check your connection or retry.';
            $('retryRoomConnection').classList.remove('hidden');
        }, 8000);
    }
    paint(delayed ? 'Sync delayed' : state);
    if (delayed) {
        message = 'Sync delayed. Check your connection or retry.';
        retry = true;
    }
    const status = $('roomConnectionStatus');
    if (status.textContent !== message) status.textContent = message;
    $('roomConnectionNotice').classList.toggle('hidden', !message);
    $('retryRoomConnection').classList.toggle('hidden', !retry);
}

function stopRoomListener() {
    phoneRemote.offline();
    roomListenerGeneration++;
    clearTimeout(roomRetryTimer);
    roomRetryTimer = null;
    if (roomUnsub) roomUnsub();
    roomUnsub = null;
}

window.retryRoomConnection = () => {
    if (!currentRoomId || !navigator.onLine) return;
    roomRetryAttempt = 0;
    clearTimeout(delayTimer);
    delayTimer = null;
    delayed = false;
    if (isHost && !presenceUnsub) initParticipantPresence();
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
            phoneRemote.offline();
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
        if (!snapshot.metadata.hasPendingWrites) phoneRemote.sync(snapshot.data());
        handleRoomData(snapshot.data());
    }, (error) => {
        if (generation !== roomListenerGeneration) return;
        console.error(error);
        stopRoomListener();
        const temporary = ['unavailable', 'deadline-exceeded', 'aborted', 'internal', 'resource-exhausted'];
        if (navigator.onLine && temporary.includes(error.code)) {
            const delay = 1000 * 2 ** Math.min(roomRetryAttempt++, 5);
            showRoomConnection('Connection interrupted. Reconnecting…', true);
            roomRetryTimer = setTimeout(startListening, delay);
        } else {
            showRoomConnection(navigator.onLine ? 'Live sync disconnected. Tap Retry to reconnect.'
                : 'Offline. Showing the last synced chart.', navigator.onLine);
        }
    });
}

// The selected chart can be requested while its setlist is still resolving.
const roomSongRequests = new Map();
function fetchRoomSong(id) {
    if (!roomSongRequests.has(id)) {
        const request = getDoc(doc(db, 'songsLibrary', id))
            .then(entry => entry.exists() ? { ...entry.data(), id:entry.id } : null)
            .finally(() => roomSongRequests.delete(id));
        roomSongRequests.set(id, request);
    }
    return roomSongRequests.get(id);
}

async function resolveSongsByIds(ids) {
    const out = [];
    for (const id of ids) {
        let song = findSong(id);
        if (!song) {
            try { song = await fetchRoomSong(id); }
            catch { /* A later room event can retry missing entries. */ }
        }
        if (song) out.push(song);
    }
    return out;
}

function applyRoomSetlist(list) {
    const changed = list.length !== roomSetlist.length || list.some((song,i) => !sameChart(song,roomSetlist[i]));
    roomSetlist = list;
    return changed;
}

function hasCurrentEmbeddedSetlist({ setlist: ids, setlistSongs: songs }) {
    return Array.isArray(songs) && (!Array.isArray(ids) ||
        (ids.length === songs.length && ids.every((id, index) => songs[index]?.id === id)));
}

function handleRoomData(data) {
    lastRoomData = data;
    showCue(data);
    roomDiscovery.setRoom(isHost ? currentRoomId : null, isHost ? auth.currentUser?.uid : null, data);

    liveStageEnabled = data.liveStageEnabled === true;
    updateLiveStageUI();

    if (data.hostForceFollow !== undefined) {
        hostForceFollow = data.hostForceFollow;
        updateSharedSyncUI();
    }

    // Both roles read the shared setlist. The saved solo list stays device-local.
    let setlistChanged = false;
    const embedded = hasCurrentEmbeddedSetlist(data);
    if (embedded) {
        resolvedIdsSig = '';
        setlistChanged = applyRoomSetlist(data.setlistSongs);
    } else if (Array.isArray(data.setlist)) {
        const local = data.setlist.map(findSong);
        if (local.every(Boolean)) {
            setlistChanged = applyRoomSetlist(local);
        } else {
            setlistChanged = applyRoomSetlist(local.filter(Boolean));
            const idsSig = JSON.stringify(data.setlist);
            if (idsSig !== resolvedIdsSig) {
                resolvedIdsSig = idsSig;
                const roomId = currentRoomId;
                resolveSongsByIds(data.setlist).then((list) => {
                    if (currentRoomId !== roomId || JSON.stringify(lastRoomData?.setlist) !== idsSig ||
                        hasCurrentEmbeddedSetlist(lastRoomData)) return;
                    list.forEach((song) => {
                        if (!cloudSongsLibrary.some((cached) => cached.id === song.id)) {
                            cloudSongsLibrary.push(song);
                        }
                    });
                    resolvedIdsSig = '';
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
            fetchRoomSong(roomSongId).then((chart) => {
                if (currentRoomId !== roomId || !chart) return;
                if (!cloudSongsLibrary.some(song => song.id === chart.id)) cloudSongsLibrary.push(chart);
                if (lastRoomData?.currentSongId === roomSongId) handleRoomData(lastRoomData);
            }).catch(() => {}).finally(() => {
                if (pendingSongFetchId === roomSongId) pendingSongFetchId = '';
            });
        }
    }

    // Embedded room charts take precedence over older personal or cached copies.
    // Keep the current section, personal settings, scroll and metronome phase.
    if (currentSong && embedded) {
        const updated = roomSetlist.find(song => song.id === currentSong.id);
        if (updated && !sameChart(updated,currentSong)) {
            currentSong = updated;
            if (!parseSections(updated.text).some(section => section.key === currentSectionKey))
                currentSectionKey = getFirstSectionKey(updated);
            songSwitched = true;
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
    // A chart render already updates Stage. BPM-only changes still need its header.
    const revision = renderRevision;
    renderSongContent();
    if (revision === renderRevision) renderStageDisplay();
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
    stopAutoScroll();
    startVisualMetronome(currentSongBpm);
}

async function selectSetlistSong(songId, list) {
    if (!canPickSetlistSong()) {
        return toast("The host is controlling song selection.", 'info');
    }
    const found = getSetlist().find((s) => s.id === songId);
    if (!found) return;

    tools.viewed(found);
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
    else if (!hostForceFollow && !liveStageEnabled) {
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
    showMusicTools(currentSong, index < 0 && currentSong ? null : list[index + 1]);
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
    refreshLibraryPage();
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
    lastRenderedChart = null;
    renderStageDisplay();
}

function renderSongContent(force = false) {
    if (!currentSong) return;
    const song = currentSong;

    // Chords you see = shared room key, plus your own "Mine" transpose (device only)
    const shift = mod12(currentTransposeOffset + personalTranspose - capoFret);
    const sig = [currentTransposeOffset, personalTranspose, capoFret, isHost].join('|');
    if (!force && sig === lastRenderSig && sameChart(lastRenderedChart, song)) return;
    lastRenderSig = sig;
    lastRenderedChart = { ...song };
    renderRevision++;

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

        const body = renderChartBody(sec.text, shift, flats);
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
    libraryDraft = !$('libraryPage').classList.contains('hidden');
    if (!libraryDraft && !canEditSetlist()) return toast("Only the Host can add songs in a room.", 'error');
    returnToCloudBrowser = fromBrowse;
    loadDraft();
    $('addSongModal').querySelector('.sheet').scrollTop = 0;
    $('addSongModal').classList.remove('hidden');
    if (fromBrowse) {
        window.closeCloudBrowser();
        const importer = $('songImportPanel');
        importer.open = true;
        importer.querySelector('summary').focus();
    }
};

window.closeAddSongModal = (showBrowser = true) => {
    importer.cancelPending();
    libraryDraft = false;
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

const importer = initChartImport({
    panel: $('songImportPanel'), heading: $('draftHeading'),
    fields: {title: $('newSongTitle'), artist: $('newSongArtist'), key: $('newSongKey'), bpm: $('newSongBpm'), text: $('newSongText')},
    visible: () => !$('addSongModal').classList.contains('hidden'),
    duplicate: () => duplicateChart(readSongDraft(), cloudSongsLibrary)
});
// Keep one unfinished song per signed-in account, with a separate local guest slot.
const draftIds = ['newSongArtist','newSongTitle','newSongKey','newSongBpm','newSongText','songImportText'];
const draftOwner = () => 'worsync_song_draft_' + (auth.currentUser && !auth.currentUser.isAnonymous
    ? 'user_' + auth.currentUser.uid : 'guest');
let draftKey;
function clearEditor() {
    for (const id of draftIds) $(id).value = $(id).defaultValue;
    importer.reset();
    $('draftBar').classList.add('hidden');
}
function draftNotice(message) {
    $('draftNotice').textContent = message;
    $('draftBar').classList.remove('hidden');
}
function loadDraft() {
    const key = draftOwner();
    if (draftKey === key) return;
    clearEditor();
    draftKey = key;
    try {
        const stored = localStorage.getItem(key);
        if (!stored) return;
        const data = JSON.parse(stored);
        if (!draftIds.every(id => typeof data?.[id] === 'string')) throw Error();
        for (const id of draftIds) $(id).value = data[id];
        importer.restore();
        draftNotice('Draft restored on this device');
    } catch { draftNotice('Could not load the local draft'); }
}
function discardDraft() {
    try { localStorage.removeItem(draftKey); }
    catch { toast('Could not remove the local draft.', 'error'); }
    clearEditor();
}
function persistDraft() {
    if (!draftKey || draftKey !== draftOwner()) return;
    const data = Object.fromEntries(draftIds.map(id => [id, $(id).value]));
    try {
        if (draftIds.every(id => data[id] === $(id).defaultValue)) {
            localStorage.removeItem(draftKey);
            $('draftBar').classList.add('hidden');
            return;
        }
        localStorage.setItem(draftKey, JSON.stringify(data));
        draftNotice('Draft saved on this device');
    } catch { draftNotice('Storage full or unavailable · draft unsaved'); }
}
for (const id of draftIds) $(id).addEventListener('input', persistDraft);
$('discardDraft').onclick = () => {
    if (confirm('Discard this unfinished song and its pasted text?')) discardDraft();
};
window.addEventListener('worsync-account-change', () => {
    if (draftKey && draftKey !== draftOwner()) {
        if (!$('addSongModal').classList.contains('hidden')) closeAddSongModal(false);
        clearEditor();
        draftKey = null;
    }
});

$('libraryImport').onclick = () => {
    window.openAddSongModal();
    importer.open($('librarySearch').value);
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
    if (!libraryDraft && !canEditSetlist()) return toast("Only the Host can add songs in a room.", 'error');

    if (!libraryDraft && currentRoomId && !roomSetlistReady()) return toast("The room setlist is still loading.", 'info');

    const { artist, title, key, bpm, text } = readSongDraft();

    if (artist.length > 200 || title.length > 200) return toast('Title and artist must each be 200 characters or fewer.', 'error');
    if (!artist || !title || !text) return toast("Please fill in Artist, Title, and Text!", 'error');
    if (!key) {
        $('newSongKey').focus();
        return toast("Enter a musical key such as E, Bb, or F#m.", 'error');
    }
    if (text.length > 30000) return toast("That song is too long (max 30,000 characters).", 'error');

    if (duplicateChart({title, artist}, [...cloudSongsLibrary, ...personalSetlist, ...roomSetlist]) &&
        !confirm('A chart with this title and artist already exists on this device. Save another version?')) return;

    const songId = (title.toLowerCase().replace(/[^a-z0-9]/g, '_') || 'song') + "_" + Date.now().toString(36) + Math.floor(Math.random() * 100);
    const newSongData = { id: songId, title, artist, key, bpm, text, createdAt: Date.now() };

    // Visible right away in Recently added and Browse Cloud; uploaded in the background
    pendingSongs.push(newSongData);
    if (!savePendingSongs()) {
        pendingSongs.pop();
        return toast('Storage full. Free space before saving. Your draft is still here.', 'error');
    }
    cloudSongsLibrary.push(newSongData);
    persistCloudCache();
    renderRecentSongs();
    if (!$('cloudBrowserModal').classList.contains('hidden')) filterCloudSongs();
    const libraryOnly = libraryDraft;
    const list = [...getSetlist(), newSongData];
    if (!libraryOnly) setEditableSetlist(list);

    // Close and reset first: Firestore writes wait for the server and can stall when offline
    closeAddSongModal(false);
    discardDraft();

    if (libraryOnly) {
        $('librarySearch').value = '';
        setLibraryView('new');
        toast('Saved locally. Cloud upload pending.');
        uploadPendingSongs();
        return;
    }
    toast("Added to your setlist. Uploading to the cloud…", 'info');
    uploadPendingSongs();
    await selectSetlistSong(songId, list);
};

/* =====================================================================
   BOOT (kept at the very end so every function and constant above exists first)
   ===================================================================== */
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
else init();

initRoomHistory({
    getUser: ensureAuth,
    readRoom: code => getDocFromServer(doc(db, 'jamRooms', code)),
    openRoom: code => {
        $('participantCodeInput').value = code;
        window.joinRoomAsParticipant();
    }
});

const roomDiscovery = publicRooms({ sdk: roomSdk, db, user: ensureAuth, hostElement: 'roomPrivacyControls', browserElement: 'publicRoomBrowser', join: async code => {
    $('participantCodeInput').value = code;
    await window.joinRoomAsParticipant();
} });
