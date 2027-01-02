import { remaining, timerLabel } from './service-tools.js?v=1.7.3';
import { shiftedKeyName } from './chart-music.js';

const $ = id => document.getElementById(id);
const clock = date => new Date(date).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
const minutes = item => Math.min(240, Math.max(1, Math.round(Number(item.minutes)) || 5));

export function schedule(items, start, activeId, taken, now) {
    let cursor = start;
    const times = items.map(item => {
        const time = cursor;
        cursor += minutes(item) * 60000;
        return time;
    });
    const index = items.findIndex(item => item.id === activeId);
    const next = times[index + 1] ?? cursor;
    // Once an item overruns its allocation, keep moving the forecast forward.
    const drift = index < 0 ? 0 : Math.round(Math.max(taken - times[index], now - next) / 60000);
    return { times, end:cursor, drift, projected:cursor + drift * 60000 };
}

export function initRundown(items, save) {
    let active, taken, dragging, start;
    function reset(time) {
        $('serviceStart').value = time || '10:00';
        const [hour, minute] = $('serviceStart').value.split(':').map(Number);
        start = new Date().setHours(hour,minute,0,0);
        try { localStorage.setItem('worsync_start', $('serviceStart').value); } catch {}
        tick();
    }
    function tick() {
        const list = items();
        $('rundown').hidden = !list.length;
        const {times, end, drift, projected} = schedule(list,start,active,taken,Date.now());
        document.querySelectorAll('.playlist-row time').forEach((el,i) => el.textContent = clock(times[i]));
        const running = list.some(item => item.id === active);
        $('serviceEnd').textContent = 'Ends ' + clock(end) + (running ? drift
            ? ' · ' + Math.abs(drift) + (drift > 0 ? ' min late' : ' min ahead') + ' · Est. ' + clock(projected)
            : ' · On time' : '');
        $('serviceEnd').classList.toggle('late', drift > 0);
    }
    let stored;
    try { stored = localStorage.getItem('worsync_start'); } catch {}
    reset(stored);
    $('serviceStart').onchange = event => reset(event.target.value);
    setInterval(tick, 10000);
    function bind(row, item, index) {
        const timing = document.createElement('label');
        timing.className = 'item-time';
        const input = document.createElement('input');
        input.type = 'number';
        input.min = 1;
        input.max = 240;
        input.value = minutes(item);
        input.setAttribute('aria-label', 'Minutes for ' + item.chart.title);
        input.onchange = () => {
            const value = minutes({minutes:input.value});
            if (!save(items().map(entry => entry.id === item.id ? {...entry, minutes:value} : entry))) input.value = minutes(item);
        };
        timing.append('⠿ ', document.createElement('time'), input, ' min');
        row.append(timing);
        row.draggable = true;
        row.ondragstart = event => {
            dragging = item;
            event.dataTransfer.setData('text/plain',item.id);
            event.dataTransfer.effectAllowed = 'move';
        };
        row.ondragover = event => {
            if (!dragging || dragging === item) return;
            event.preventDefault();
            row.classList.add('drop-target');
        };
        row.ondragleave = () => row.classList.remove('drop-target');
        row.ondragend = () => { dragging = null; };
        row.ondrop = event => {
            event.preventDefault();
            row.classList.remove('drop-target');
            if (!items().includes(dragging)) return;
            const ordered = items().filter(entry => entry !== dragging);
            ordered.splice(index,0,dragging);
            dragging = null;
            save(ordered);
        };
    }
    return {bind,tick,reset,take(id) {
        if (id !== active) { active = id; taken = Date.now(); tick(); }
    }};
}

export function openStage(code) {
    $('projectorFrame').hidden = true;
    $('stageScreen').hidden = false;
    document.title = 'WorSync Stage';
    const bus = new BroadcastChannel('worsync-stage-' + code);
    let timer;
    function tick() {
        $('stageClock').textContent = clock(Date.now());
        $('stageTimer').textContent = timer ? timerLabel(remaining(timer)) : '';
    }
    function fit() {
        for (const id of ['stageCurrent','stageNext']) {
            const line = $(id), box = line.parentElement;
            line.style.fontSize = '';
            const available = box.clientHeight - box.firstElementChild.offsetHeight - 2;
            let size = parseFloat(getComputedStyle(line).fontSize);
            while (size > 8 && line.offsetHeight > available) {
                size = Math.max(8, Math.floor(size * .93));
                line.style.fontSize = size + 'px';
            }
        }
    }
    window.addEventListener('resize',fit);
    bus.onmessage = ({data}) => {
        timer = data.timer;
        for (const name of ['Title','Section','Music','Current','Next','Message']) {
            $('stage' + name).textContent = data[name] || '';
        }
        tick();
        fit();
    };
    setInterval(tick,500);
    tick();
    bus.postMessage('ready');
}

export function initStage(code, read, report) {
    const bus = new BroadcastChannel('worsync-stage-' + code);
    let message = '';
    function send() {
        const {live, room, countdown, next} = read();
        const chart = live?.chart;
        const shared = chart && room?.currentSongId === chart.id;
        const key = chart?.key ? shiftedKeyName(chart.key,shared ? Number(room.transposeOffset)||0 : 0) : '';
        const bpm = shared ? room.songBpm ?? chart.bpm : chart?.bpm;
        bus.postMessage({
            Title:chart?.title || 'Standby', Section:chart?.kind ? '' : live?.section,
            Music:chart && !chart.kind ? [key && 'Key ' + key,bpm && bpm + ' BPM'].filter(Boolean).join(' · ') : '',
            Current:live?.text, Next:live?.following || next, Message:message,
            timer:countdown && {end:countdown.end,seconds:countdown.seconds}
        });
    }
    $('openStage').onclick = () => {
        const url = new URL('presenter.html', location.href);
        url.searchParams.set('output',code);
        url.hash = 'stage';
        if (!window.open(url,'worsync-stage-' + code,'popup,width=960,height=540')) report('Allow popups to open the stage display.');
    };
    $('stageForm').onsubmit = event => {
        event.preventDefault();
        message = $('stageDraft').value.trim();
        $('stageSent').textContent = message ? 'On stage · ' + message : '';
        send();
    };
    $('clearStage').onclick = () => { $('stageDraft').value = ''; $('stageForm').requestSubmit(); };
    bus.onmessage = e => { if (e.data === 'ready') send(); };
    window.addEventListener('pagehide', () => bus.postMessage({Title:'Disconnected'}));
    return send;
}

export function initLogo(report, refresh) {
    let logo;
    try { logo = localStorage.getItem('worsync_logo'); } catch {}
    const update = () => {
        $('logoName').textContent = logo ? 'Church logo ready' : 'Choose an image before using Logo.';
    };
    update();
    $('logoFile').onchange = async event => {
        const file = event.target.files[0];
        if (!file) return;
        try {
            const image = await createImageBitmap(file);
            const canvas = document.createElement('canvas');
            const ratio = Math.min(1,1280/image.width,720/image.height);
            canvas.width = Math.max(1,image.width*ratio);
            canvas.height = Math.max(1,image.height*ratio);
            canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
            image.close();
            const next = canvas.toDataURL('image/webp',.92);
            localStorage.setItem('worsync_logo',next);
            logo = next;
            update();
            refresh();
        } catch { report('Could not save logo. Check image format and browser storage.'); }
    };
    return () => logo;
}

export function paintEffects(frame, {logo, frozen, effect, cueId, blank}) {
    let img = frame.querySelector('.church-logo');
    if (logo && !blank) {
        if (!img) {
            img = new Image();
            img.className = 'church-logo';
            img.alt = 'Church logo';
            frame.append(img);
        }
        if (img.src !== logo) img.src = logo;
    } else img?.remove();
    const held = frame.dataset.frozen === 'true';
    frame.dataset.frozen = String(!!frozen);
    const loop = frame.querySelector('video.slide-media');
    if (frozen) loop?.pause();
    else if (held && loop) loop.play().catch(()=>{});
    if (blank) frame.transitionAnimation?.cancel();
    if (cueId && cueId !== frame.cueId && effect && !blank && !frozen &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        frame.transitionAnimation?.cancel();
        frame.transitionAnimation = frame.animate(
            effect === 'rise' ? [{opacity:0,translate:'0 4%'},{opacity:1,translate:'0 0'}] : [{opacity:0},{opacity:1}],
            {duration:effect === 'slow' ? 950 : 380,easing:'ease-out'});
    }
    frame.cueId = cueId;
}
