async function timedRead(promise) {
    let timer;
    try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 8000); })]); }
    finally { clearTimeout(timer); }
}
const errorMessage = 'Could not connect. Check your connection and make sure the updated Firestore rules are deployed.';
export function publicRooms({ sdk, db, user, join, hostElement, browserElement }) {
    const { collection, doc, getDoc, getDocs, query, where, limit, onSnapshot, runTransaction, setDoc, updateDoc } = sdk;
    let code = null, uid = null, listing = null, stopHost = null, stopRequest = null, generation = 0;
    const host = document.getElementById(hostElement);
    const browser = document.getElementById(browserElement);
    const note = document.createElement('p'); note.className = 'presenter-hint account-hint'; note.setAttribute('role','status');
    const toggle = document.createElement('button'); toggle.className = 'btn btn-ghost btn-sm'; toggle.textContent = 'Make room public';
    const requests = document.createElement('div'); requests.className = 'saved-room-requests';
    host.append(toggle, note, requests); host.classList.add('hidden');
    let publicState = false;
    function paint() { toggle.textContent = publicState ? 'Make room private' : 'Make room public'; }
    function watch(id, version) {
        if (stopHost) stopHost();
        stopHost = onSnapshot(collection(db, 'publicRooms', id, 'requests'), snap => {
            if (version !== generation) return;
            requests.replaceChildren();
            for (const entry of snap.docs.filter(d => d.data().status === 'pending')) {
                const row = document.createElement('div'); row.className = 'saved-room';
                const name = document.createElement('strong'); name.textContent = entry.data().name || 'Musician'; row.append(name);
                for (const [label, status] of [['Approve', 'approved'], ['Reject', 'rejected']]) {
                    const button = document.createElement('button'); button.className = 'btn btn-ghost btn-sm'; button.textContent = label;
                    button.onclick = async () => {
                        button.disabled = true;
                        try { await updateDoc(entry.ref, { status, ...(status === 'approved' ? { roomCode: code } : {}) }); }
                        catch { note.textContent = errorMessage; button.disabled = false; }
                    }; row.append(button);
                }
                requests.append(row);
            }
        }, () => { note.textContent = errorMessage; });
    }
    toggle.onclick = async () => {
        const activeCode = code, activeUid = uid, version = generation;
        if (!activeCode || !activeUid) return;
        if (!navigator.onLine) { note.textContent = 'Reconnect to change room visibility.'; return; }
        if (!publicState && activeCode.length < 8) { note.textContent = 'Public rooms need a code of at least 8 characters. Start a room with a longer code to publish it.'; return; }
        toggle.disabled = true;
        try {
            const id = listing || crypto.randomUUID();
            const enabled = !publicState;
            await runTransaction(db, async tx => {
                const ref = doc(db, 'jamRooms', activeCode); const snap = await tx.get(ref); const data = snap.data();
                if (!data || data.hostUid !== activeUid || ['ended','deleting'].includes(data.status)) throw new Error();
                tx.set(doc(db, 'publicRoomLinks', id), { hostUid: activeUid, roomCode: activeCode });
                tx.set(doc(db, 'publicRooms', id), { hostUid: activeUid, label: '*'.repeat(activeCode.length - 2) + activeCode.slice(-2), enabled, expiresAt: new Date(Date.now() + (enabled ? 2 * 3600000 : -60000)) });
                tx.update(ref, { publicListingId: id });
            });
            if (version !== generation) return;
            listing = id; publicState = enabled; paint(); watch(id, version);
            note.textContent = enabled ? 'Public for 2 hours. Directory visitors need approval; full-code entry joins directly.' : 'Private. Only people with the full code or previously approved access can join.';
        } catch { note.textContent = errorMessage; }
        finally { toggle.disabled = false; }
    };
    async function setRoom(nextCode, nextUid, data) {
        if (code === nextCode && uid === nextUid) return;
        const version = ++generation;
        if (stopHost) stopHost(); stopHost = null;
        requests.replaceChildren(); code = nextCode; uid = nextUid; listing = data?.publicListingId || null;
        publicState = false; paint(); note.textContent = 'Private by default. People with the full room code can join directly.';
        host.classList.toggle('hidden', !code || !uid);
        if (!code || !uid || !listing) return;
        try {
            const snap = await timedRead(getDoc(doc(db, 'publicRooms', listing)));
            if (version !== generation) return;
            publicState = !!snap.data()?.enabled && snap.data().expiresAt.toMillis() > Date.now(); paint(); watch(listing, version);
        } catch { note.textContent = errorMessage; }
    }
    if (browser) {
        const refresh = document.createElement('button'); refresh.className = 'btn btn-ghost btn-sm'; refresh.textContent = 'Browse public rooms';
        const status = document.createElement('p'); status.className = 'account-hint'; status.setAttribute('role','status');
        const list = document.createElement('div'); browser.append(refresh, status, list);
        refresh.onclick = async () => {
            if (stopRequest) stopRequest(); stopRequest = null;
            if (!navigator.onLine) { status.textContent = 'Connect to browse public rooms.'; return; }
            list.replaceChildren(); refresh.disabled = true; status.textContent = 'Loading public rooms…';
            try {
                const current = await user(); if (!current) throw new Error();
                const snap = await timedRead(getDocs(query(collection(db,'publicRooms'), where('expiresAt','>',new Date()), limit(30))));
                const entries = snap.docs.filter(d=>d.data().enabled);
                status.textContent = entries.length ? 'Request to join, or enter the full code in the Join tab.' : 'No public rooms available.';
                for (const entry of entries) {
                    const row = document.createElement('div'); row.className = 'saved-room';
                    const label = document.createElement('strong'); label.textContent = entry.data().label;
                    const input = document.createElement('input'); input.className = 'field'; input.placeholder = 'Your name'; input.maxLength = 60; input.setAttribute('aria-label','Your name'); input.value = current.displayName || '';
                    const button = document.createElement('button'); button.className = 'btn btn-primary btn-sm'; button.textContent = 'Request to join';
                    button.onclick = async () => {
                        if (!input.value.trim()) { input.reportValidity(); status.textContent = 'Enter your name first.'; return; }
                        button.disabled = true;
                        try {
                            const ref = doc(db,'publicRooms',entry.id,'requests',current.uid);
                            const existing = await timedRead(getDoc(ref));
                            if (!existing.exists()) await setDoc(ref, { name: input.value.trim(), status: 'pending' });
                            if (stopRequest) stopRequest();
                            status.textContent = 'Waiting for host approval. Keep this tab open.';
                            stopRequest = onSnapshot(ref, async snap => {
                                const data = snap.data();
                                if (data?.status === 'approved') {
                                    stopRequest?.(); stopRequest = null;
                                    status.textContent = 'Approved. Joining room…'; await join(data.roomCode);
                                } else if (data?.status === 'rejected') { status.textContent = 'The host declined your request.'; stopRequest?.(); stopRequest = null; }
                            }, () => { status.textContent = errorMessage; });
                        } catch { status.textContent = errorMessage; button.disabled = false; }
                    };
                    row.append(label,input,button); list.append(row);
                }
            } catch { status.textContent = errorMessage; }
            finally { refresh.disabled = false; }
        };
        window.addEventListener('worsync-account-change', () => { stopRequest?.(); stopRequest = null; list.replaceChildren(); status.textContent = ''; });
    }
    return { setRoom };
}
