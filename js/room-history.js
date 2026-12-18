const key = uid => `worsync_rooms_${uid}`;
export function savedRooms(uid) {
    if (!uid) return [];
    try {
        const rows = JSON.parse(localStorage.getItem(key(uid)) || '[]');
        return Array.isArray(rows) ? rows.filter(row => /^[A-Z0-9_-]{3,20}$/.test(row.code)).slice(0, 12) : [];
    } catch { return []; }
}
export function rememberRoom(uid, code, data) {
    if (!uid) return;
    const song = data.setlistSongs?.find(song => song.id === data.currentSongId);
    const item = { code, host: data.hostUid === uid, song: song?.title || '', seen: Date.now() };
    try { localStorage.setItem(key(uid), JSON.stringify([item, ...savedRooms(uid).filter(row => row.code !== code)].slice(0, 12))); } catch {}
}
export function forgetRoom(uid, code) {
    try { localStorage.setItem(key(uid), JSON.stringify(savedRooms(uid).filter(row => row.code !== code))); } catch {}
}
export function initRoomHistory({ getUser, readRoom, openRoom }) {
    const panel = document.getElementById('roomsPanel');
    const list = document.getElementById('savedRoomsList');
    const status = document.getElementById('savedRoomsStatus');
    const refresh = document.getElementById('refreshSavedRooms');
    let generation = 0;
    async function render() {
        const run = ++generation;
        list.replaceChildren();
        status.textContent = 'Loading saved rooms…';
        const user = await getUser();
        if (run !== generation) return;
        const rows = savedRooms(user?.uid);
        status.textContent = !user ? 'Sign in to see your saved rooms.' : rows.length ? (navigator.onLine ? 'Checking room status…' : 'Offline. Connect to check status and rejoin.') : 'No rooms saved yet. Host or join a room to see it here.';
        const groups = {};
        for (const [id, label] of [['host', 'My rooms'], ['recent', 'Recent rooms']]) {
            const section = document.createElement('section');
            const heading = document.createElement('h3'); heading.textContent = label;
            section.append(heading); list.append(section); groups[id] = section;
        }
        await Promise.all(rows.map(async row => {
            const card = document.createElement('article'); card.className = 'saved-room';
            const title = document.createElement('strong'); title.textContent = row.code;
            const detail = document.createElement('p'); detail.className = 'hint'; detail.textContent = 'Status not checked';
            const actions = document.createElement('div'); actions.className = 'saved-room-actions';
            const join = document.createElement('button'); join.className = 'btn btn-primary btn-sm'; join.textContent = row.host ? 'Resume hosting' : 'Rejoin'; join.disabled = true;
            const remove = document.createElement('button'); remove.className = 'btn btn-ghost btn-sm'; remove.textContent = 'Forget';
            remove.onclick = () => { forgetRoom(user.uid, row.code); render(); };
            actions.append(join, remove); card.append(title, detail, actions); groups[row.host ? 'host' : 'recent'].append(card);
            if (!navigator.onLine) { detail.textContent = 'Offline · status unknown'; return; }
            try {
                let timer;
                const snap = await Promise.race([readRoom(row.code), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 7000); })]).finally(() => clearTimeout(timer));
                if (run !== generation) return;
                const data = snap.exists() ? snap.data() : null;
                const active = data && !['ended', 'deleting'].includes(data.status);
                const host = data?.hostUid === user.uid;
                const song = data?.setlistSongs?.find(song => song.id === data.currentSongId)?.title;
                detail.textContent = !data ? 'Room unavailable' : !active ? 'Session ended' : `Active${song ? ` · ${song}` : ''}`;
                groups[host ? 'host' : 'recent'].append(card);
                join.textContent = host ? 'Resume hosting' : 'Rejoin';
                join.disabled = !active;
                join.onclick = () => openRoom(row.code);
            } catch { detail.textContent = 'Could not check status. Refresh to retry.'; }
        }));
        if (run === generation && rows.length && navigator.onLine) status.textContent = 'Status checked when opened. Refresh for changes.';
    }
    refresh.onclick = render;
    window.addEventListener('worsync-setup-tab', event => { if (event.detail === 'rooms') render(); else generation++; });
    window.addEventListener('worsync-account-change', () => { generation++; list.replaceChildren(); if (!panel.classList.contains('hidden')) render(); });
    if (!panel.classList.contains('hidden')) render();
}
