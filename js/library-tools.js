// All personal collections use local browser storage. Plans share Presenter's
// format, but only plans created here are editable in the song library.
const planKey = 'worsync_service_plans';
const $ = id => document.getElementById(id);
const readList = key => {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(value)) throw Error('Invalid list');
    return value;
};

export function remember(ids, id) {
    return [id, ...ids.filter(value => value !== id)].slice(0, 20);
}

export function indexedSongs(ids, ...sources) {
    const songs = new Map();
    for (const list of sources) for (const song of list) songs.set(song.id, song);
    return ids.map(id => songs.get(id)).filter(Boolean);
}

export function libraryPlan(name, date, songs, existing, uuid = () => crypto.randomUUID()) {
    if (!songs.length || songs.some(song => !song?.id || typeof song.text !== 'string'))
        throw Error('Incomplete setlist');
    return {
        id: existing?.id || uuid(), name, date, source: 'library',
        items: songs.map(chart => ({ id: uuid(), chart }))
    };
}

// Preserve the active order and never publish stale embedded rows.
export function appendSongs(room, charts) {
    const ids = room.setlist ?? room.setlistSongs?.map(song => song.id) ?? [];
    const missing = charts.filter(song => !ids.includes(song.id));
    if (!missing.length) return null;
    const fields = { setlist: [...ids, ...missing.map(song => song.id)] };
    if (!ids.length || (room.setlistSongs?.length === ids.length &&
        ids.every((id, i) => room.setlistSongs[i]?.id === id))) {
        fields.setlistSongs = [...(ids.length ? room.setlistSongs : []), ...missing];
    }
    return fields;
}

export function initLibraryTools({ refresh, notify, target, setlist, replacePersonal, appendRoom, showSet }) {
    const favoritesKey = 'worsync_favorites', recentKey = 'worsync_viewed';
    const choice = $('serviceChoice');
    let favorites = [], viewed = [], plans = [], busy = false;
    const storageError = () => notify('Could not access personal library storage. Check available space.', 'error');
    function reload() {
        try {
            favorites = readList(favoritesKey);
            viewed = readList(recentKey);
            const selected = choice.value;
            plans = readList(planKey).filter(plan => plan?.source === 'library' &&
                plan.items?.length && plan.items.every(item => item?.chart?.id && typeof item.chart.text === 'string'));
            choice.replaceChildren(...plans.map(plan => new Option(
                (plan.date ? plan.date + ' · ' : '') + plan.name, plan.id)));
            if (!plans.length) choice.add(new Option('No saved setlists', ''));
            if (plans.some(plan => plan.id === selected)) choice.value = selected;
        } catch { storageError(); }
    }
    reload();
    window.addEventListener('storage', event => {
        if ([favoritesKey, recentKey, planKey, null].includes(event.key)) { reload(); refresh(); }
    });
    const selected = () => plans.find(plan => plan.id === choice.value);
    const charts = () => selected()?.items.map(item => item.chart) || [];
    choice.onchange = refresh;
    $('saveService').onclick = () => {
        const name = $('serviceName').value.trim();
        if (!name) return notify('Enter a service name.', 'info');
        const songs = setlist();
        if (!songs.length) return notify('Add songs to the selected setlist first.', 'info');
        try {
            const all = readList(planKey);
            const old = all.find(p => p.name.toLowerCase() === name.toLowerCase());
            if (old && old.source !== 'library') return notify('That name belongs to a Presenter plan. Use another name.', 'info');
            if (old && !confirm('Replace saved setlist “' + old.name + '”?')) return;
            const plan = libraryPlan(name, $('serviceDate').value, songs, old);
            localStorage.setItem(planKey, JSON.stringify([plan, ...all.filter(p => p.id !== plan.id)]));
            reload();
            choice.value = plan.id;
            $('serviceName').value = $('serviceDate').value = '';
            $('librarySearch').value = '';
            refresh();
            notify('Service plan saved in this browser.', 'success');
        } catch { storageError(); }
    };
    $('deleteService').onclick = () => {
        const plan = selected();
        if (!plan || !confirm('Delete “' + plan.name + '” from this browser? Your current setlist stays unchanged.')) return;
        try {
            const all = readList(planKey);
            localStorage.setItem(planKey, JSON.stringify(all.filter(p => p.id !== plan.id || p.source !== 'library')));
            reload();
            refresh();
        } catch { storageError(); }
    };
    $('useService').onclick = async () => {
        const songs = charts();
        if (!songs.length || busy) return;
        const room = target() === 'room';
        if (room && !confirm('Append missing songs to the current room? The live song stays unchanged.')) return;
        if (!room && setlist().length && !confirm('Replace your personal setlist? Save it as a plan first to keep it.')) return;
        busy = true;
        refresh();
        try {
            if (room) await appendRoom(songs);
            else replacePersonal(songs);
            $('librarySearch').value = '';
            showSet();
            notify(room ? 'Room setlist updated.' : 'Personal setlist loaded.', 'success');
        } catch {
            if (room) notify('Could not update the room. Check host access, connection and setlist size.', 'error');
            else storageError();
        } finally { busy = false; refresh(); }
    };
    $('forgetViews').onclick = () => {
        if (!confirm('Clear recently viewed songs in this browser?')) return;
        try { localStorage.removeItem(recentKey); viewed = []; refresh(); } catch { storageError(); }
    };
    function star(button, song, compact = false) {
        const on = favorites.includes(song.id);
        button.textContent = compact ? (on ? '★' : '☆') : (on ? '★ Favorited' : '☆ Favorite');
        button.setAttribute('aria-label', (on ? 'Unstar ' : 'Star ') + song.title);
        button.setAttribute('aria-pressed', on);
        button.onclick = () => {
            try {
                const next = on ? favorites.filter(id => id !== song.id) : [song.id, ...favorites];
                localStorage.setItem(favoritesKey, JSON.stringify(next));
                favorites = next;
                star(button, song, compact);
                refresh();
            } catch { storageError(); }
        };
    }
    return {
        star, reload,
        viewed(song) {
            try {
                const next = remember(viewed, song.id);
                localStorage.setItem(recentKey, JSON.stringify(next));
                viewed = next;
            } catch { storageError(); }
            refresh();
        },
        list(view, ...sources) {
            const planning = view === 'plans';
            $('libraryPlans').classList.toggle('hidden', !planning);
            $('forgetViews').classList.toggle('hidden', view !== 'recent' || !viewed.length);
            if (planning) {
                const room = target() === 'room';
                $('serviceInfo').textContent = selected() ? charts().length + ' songs · Saved copy' : 'Build a setlist, then save it above.';
                $('useService').textContent = room ? 'Append to room' : 'Load personal setlist';
                $('useService').disabled = busy || !selected() || (room && !navigator.onLine);
                $('deleteService').disabled = busy || !selected();
                $('saveService').disabled = busy || !setlist().length;
                return charts();
            }
            if (view === 'favorites' || view === 'recent') return indexedSongs(view === 'favorites' ? favorites : viewed, ...sources);
        }
    };
}
