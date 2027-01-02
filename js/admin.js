import { renderReleaseHistory } from './releases.js?v=1.7.2';
import {
    collection, doc, documentId, getDocsFromServer, limit, orderBy, query,
    runTransaction, startAfter, updateDoc, deleteDoc, where
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const PAGE_SIZE = 25;
const $ = (id) => document.getElementById(id);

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
                const options = {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify(cursor ? { pageToken: cursor } : {}),
                    cache: 'no-store'
                };
                const response = window.worsyncMobile
                    ? await window.worsyncMobile.listUsers(options)
                    : await fetch('/api/admin-users', options);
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
