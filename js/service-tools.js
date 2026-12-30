const $ = id => document.getElementById(id);
const plansKey = 'worsync_service_plans';

export function initPlans(snapshot, replace, report, getTheme = () => null) {
    const select = $('savedPlans'), name = $('planName');
    function read() {
        const plans = JSON.parse(localStorage.getItem(plansKey) || '[]');
        if (!Array.isArray(plans)) throw Error();
        return plans;
    }
    function refresh(plans, selected = '') {
        select.replaceChildren(new Option('Choose a service', ''),
            ...plans.map(plan => new Option(plan.name, plan.id)));
        select.value = selected;
        $('loadPlan').disabled = $('deletePlan').disabled = !select.value;
    }
    function action(id, run) {
        $(id).onclick = () => {
            try { run(read()); }
            catch { report('Could not access saved plans. Check browser storage.'); }
        };
    }
    select.onchange = () => {
        $('loadPlan').disabled = $('deletePlan').disabled = !select.value;
        name.value = select.value ? select.selectedOptions[0].text : '';
    };
    action('savePlan', plans => {
        const title = name.value.trim();
        if (!title) return report('Enter a service name.');
        const items = snapshot();
        if (!items.length) return report('Add a song or slide to the playlist first.');
        const previous = plans.find(plan => plan.name.toLowerCase() === title.toLowerCase());
        if (previous && !confirm('Replace the saved plan for ' + previous.name + '?')) return;
        const plan = { id: previous?.id || crypto.randomUUID(), name: title, items, theme:getTheme(), start: $('serviceStart').value };
        const updated = [plan, ...plans.filter(p => p.id !== plan.id)];
        localStorage.setItem(plansKey, JSON.stringify(updated));
        refresh(updated, plan.id);
        report('Saved ' + title + ' on this device.');
    });
    action('newPlan', plans => {
        if (snapshot().length && !confirm('Clear the current playlist? Save changes first. Saved plans stay available.')) return;
        if (!replace([])) return;
        name.value = '';
        refresh(plans);
        report('New playlist ready. Add a preview to begin.');
    });
    action('loadPlan', plans => {
        const plan = plans.find(p => p.id === select.value);
        if (!plan || !plan.items?.every(item => item?.id && item.chart?.id && typeof item.chart.text === 'string'))
            return report('Plan unavailable. Reload to refresh the list.');
        if (snapshot().length && !confirm('Replace the current playlist? Save any changes first.')) return;
        if (replace(plan.items, plan.start, plan.theme)) report('Loaded ' + plan.name + '. Select an item to preview.');
    });
    action('deletePlan', plans => {
        const plan = plans.find(p => p.id === select.value);
        if (!plan || !confirm('Delete saved plan ' + plan.name + '?')) return;
        const remaining = plans.filter(p => p.id !== plan.id);
        localStorage.setItem(plansKey, JSON.stringify(remaining));
        refresh(remaining);
        name.value = '';
        report('Deleted saved plan. Current playlist unchanged.');
    });
    function refreshSaved() {
        try { refresh(read(), select.value); } catch { report('Saved plans unavailable.'); }
    }
    window.addEventListener('storage', event => {
        if (event.key === plansKey || event.key === null) refreshSaved();
    });
    refreshSaved();
}

export function timerLabel(seconds) {
    return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

// Derive time from the deadline so throttled tabs never accumulate drift.
export function remaining(timer) {
    return timer.end ? Math.max(0, Math.ceil((timer.end - Date.now()) / 1000)) : timer.seconds;
}

export function initCountdown(change) {
    let state = null, interval;
    function tick() {
        const value = remaining(state);
        $('countValue').textContent = timerLabel(value);
        if (!value) {
            clearInterval(interval);
            $('pauseCount').disabled = true;
        }
    }
    function set(next) {
        clearInterval(interval);
        state = next;
        $('pauseCount').disabled = $('stopCount').disabled = !state;
        $('startCount').disabled = !!state;
        $('pauseCount').textContent = state?.end ? 'Pause' : 'Resume';
        if (state) {
            interval = setInterval(tick, 250);
            tick();
        } else $('countValue').textContent = 'Ready';
        change(state);
    }
    $('countForm').onsubmit = event => {
        event.preventDefault();
        if (state) return;
        const seconds = Number($('countMinutes').value) * 60 + Number($('countSeconds').value);
        if (!seconds) return $('countValue').textContent = 'Set a duration';
        set({ end: Date.now() + seconds * 1000, title: $('countTitle').value.trim() });
    };
    $('pauseCount').onclick = () => {
        const seconds = remaining(state);
        set({ ...state, seconds, end: state.end ? null : Date.now() + seconds * 1000 });
    };
    $('stopCount').onclick = () => set(null);
    return () => { if (state) set(null); };
}

// Looking ahead never changes the selection or the slide sent to the room.
export function monitorCue(slides, selected, songId, output, selectedDesign) {
    const liveIndex = output && output.songId === songId
        ? slides.findIndex(item => item.uid === output.uid && item.text === output.text) : -1;
    const nextIndex = liveIndex >= 0 && slides[liveIndex + 1] ? liveIndex + 1 : -1;
    const lookAhead = nextIndex >= 0 && selected === liveIndex &&
        JSON.stringify(output.design) === JSON.stringify(selectedDesign);
    return { liveIndex, nextIndex, lookAhead, cue: slides[lookAhead ? nextIndex : selected] };
}
