// One room update per cue. A shared deadline lets late joiners catch up
// without ticking Firestore or affecting the projected slide.
export function cueLabel(cue, songId, now = Date.now()) {
    if (!cue || !Number.isFinite(cue.until)) return '';
    const ms = cue.until - now;
    if (cue.type === 'count' && songId && songId === cue.songId && ms <= 11000) {
        return ms > 0 ? 'Start in ' + Math.ceil(ms / 1000) : ms > -1200 ? 'Go' : '';
    }
    return cue.type === 'message' && ms > 0 && ms <= 65000 && typeof cue.text === 'string'
        ? cue.text.slice(0, 120) : '';
}

export function initCues(send) {
    const form = document.getElementById('teamControls');
    const banners = document.querySelectorAll('[data-team-cue]');
    form.innerHTML = `
        <label>Message to musicians
            <input class="field" maxlength="120" placeholder="Message for 1 minute">
        </label>
        <div class="song-tools">
            <button type="button" class="btn btn-primary btn-sm" data-action="message">Send</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="clear">Clear cue</button>
        </div>
        <div class="song-tools">
            <select class="select" aria-label="Countdown duration">
                <option value="5">5 seconds</option><option value="10">10 seconds</option>
            </select>
            <button type="button" class="btn btn-ghost btn-sm" data-action="count">Count in</button>
        </div>
        <small>Visual cue for the active song. Each cue replaces the previous one.</small>
        <small role="status"></small>`;
    const input = form.querySelector('input');
    const status = form.querySelector('[role=status]');
    let timer;
    form.onclick = async event => {
        const action = event.target.dataset.action;
        if (!action) return;
        if (!navigator.onLine) return status.textContent = 'Reconnect to send a cue.';
        const text = input.value.trim();
        if (action === 'message' && !text) return input.focus();
        const duration = Number(form.querySelector('select').value) * 1000;
        const buttons = form.querySelectorAll('button');
        buttons.forEach(button => button.disabled = true);
        status.textContent = 'Sending…';
        try {
            const sent = await send(room => {
                if (action === 'count' && !room.currentSongId) throw Error('Select a song first.');
                const teamCue = action === 'clear' ? null : action === 'message'
                    ? { type: action, text, until: Date.now() + 60000 }
                    : { type: action, songId: room.currentSongId, until: Date.now() + duration };
                return { teamCue };
            });
            if (!sent) throw Error('Room not ready. Try again.');
            if (action === 'message' && input.value.trim() === text) input.value = '';
            status.textContent = action === 'clear' ? 'Cue cleared.' : 'Cue sent.';
        } catch (error) {
            status.textContent = error.message === 'Select a song first.' ? error.message : 'Cue unavailable. Check the room and connection.';
        } finally { buttons.forEach(button => button.disabled = false); }
    };
    function display(room) {
        clearTimeout(timer);
        const cue = room?.teamCue;
        const label = cueLabel(cue, room?.currentSongId);
        for (const banner of banners) {
            if (banner.textContent !== label) banner.textContent = label;
            banner.classList.toggle('hidden', !label);
            banner.classList.toggle('count-in', cue?.type === 'count');
        }
        if (label) timer = setTimeout(() => display(room), cue.type === 'count' ? 150 : Math.max(1, cue.until - Date.now()));
    }
    return display;
}

export function presenceLabel(age) {
    if (!Number.isFinite(age) || age < -5000) return 'Check device clock';
    if (age < 40000) return 'Recent';
    if (age < 70000) return 'Delayed';
    return 'Inactive';
}

export function initMusicTools(preview, keyOf, tempoOf) {
    const dialog = document.getElementById('musicianNotes');
    const area = dialog.querySelector('textarea');
    const error = dialog.querySelector('[role=status]');
    const noteButtons = document.querySelectorAll('[data-my-notes]');
    let current, next, editing;
    const key = id => 'worsync_note_' + id;
    function mark() {
        let saved = false;
        try { saved = current && !!localStorage.getItem(key(current.id)); } catch {}
        noteButtons.forEach(button => {
            button.disabled = !current;
            button.textContent = saved ? 'My notes •' : 'My notes';
        });
    }
    noteButtons.forEach(button => button.onclick = () => {
        if (!current) return;
        editing = current.id;
        dialog.querySelector('h2').textContent = current.title;
        error.textContent = '';
        area.value = '';
        try { area.value = localStorage.getItem(key(editing)) || ''; }
        catch { error.textContent = 'Browser storage unavailable.'; }
        dialog.showModal();
    });
    dialog.querySelector('[data-save-note]').onclick = () => {
        try {
            if (area.value.trim()) localStorage.setItem(key(editing), area.value);
            else localStorage.removeItem(key(editing));
            dialog.close();
            mark();
        } catch { error.textContent = 'Cannot save. Check available browser storage.'; }
    };
    const buttons = document.querySelectorAll('[data-next-chart]');
    buttons.forEach(button => button.onclick = () => { if (next) preview(next); });
    return (song, upcoming) => {
        if (song !== current) { current = song; mark(); }
        next = upcoming;
        const label = next ? 'Next · ' + next.title + ' · ' + keyOf(next.key) + ' · ' + tempoOf(next.bpm || 120) + ' BPM' : '';
        for (const button of buttons) {
            button.classList.toggle('hidden', !next);
            if (button.textContent !== label) button.textContent = label;
        }
    };
}


export function renderRoster(list, presenceDocs, hostUid) {
    list.replaceChildren();
    if (!presenceDocs) {
        list.textContent = 'Waiting for live check-ins…';
        return;
    }
    if (!presenceDocs.length) list.textContent = 'No check-ins yet.';
    for (const entry of presenceDocs) {
        const age = Date.now() - entry.lastSeen;
        const row = document.createElement('p');
        const name = entry.ref.id === hostUid ? 'Host' : 'Member · ' + entry.ref.id.slice(-5);
        const stamp = age >= -5000 && entry.lastSeen > 0 ? ' · ' + Math.max(0, Math.floor(age/1000)) + 's ago' : '';
        row.textContent = name + ' · ' + presenceLabel(age) + stamp;
        list.append(row);
    }
}
