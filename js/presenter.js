import { initLocalHost } from './local-host.js?v=1.7.6';
import { initReceiver } from './presenter-remote.js?v=1.7.6';
import { initServiceTheme, serviceDesign } from './service-theme.js?v=1.7.6';
import { initDecks, deckSlides, thumbnailSlides } from './deck-import.js?v=1.7.6';
import { initRundown, initLogo, openStage, initStage, paintEffects } from './live-desk.js?v=1.7.6';
import { initProjectMedia, isMedia, getAsset, paintAsset, positionAt } from './projector-media.js?v=1.7.6';
import { initCues, renderRoster } from './performance.js?v=1.7.6';
import { duplicateChart } from './chart-import.js?v=1.7.6';
import { initPlans, initCountdown, timerLabel, remaining, monitorCue } from './service-tools.js?v=1.7.6';
import { arrangedSlides, organizeSlides } from './slide-organizer.js';
import { latestVersion, renderLatestRelease } from './releases.js?v=1.7.6';
import { decorate, designFor, designSlideKey, resolveDesign, initStudio } from './studio.js?v=1.7.6';
import { publicRooms } from './public-rooms.js';
import { rememberRoom } from './room-history.js';
import { ROOM_CODE_RE, openHostedRoom } from './room-hosting.js';
import { firebaseConfig } from './firebase-config.js';
import { parseSections } from './chart-sections.js';
import { importBibleTranslation, listBibleTranslations, lookupPassage, removeBibleTranslation } from './presenter-bible.js';
import { shiftedKeyName, keyUsesFlats, transposeChordLine } from './chart-music.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SAVED_SET_KEY = 'worsync_presenter_saved_set';
const PLAYLIST_KEY = 'worsync_presenter_playlist';
const SERVICE_CUE_KEY = 'worsync_presenter_service_cues';
const defaults = { first: '#102b53', second: '#351c52', motion: 'drift', speed: 18 };

function readBackground() {
    try {
        return { ...defaults, ...JSON.parse(localStorage.getItem('worsync_projector_background')) };
    } catch {
        return { ...defaults };
    }
}

function readSavedSet() {
    try {
        const data = JSON.parse(localStorage.getItem(SAVED_SET_KEY));
        if (typeof data?.roomCode === 'string' && data.songs?.length &&
            data.songs.every((song) => typeof song.id === 'string' && typeof song.text === 'string')) return data;
    } catch {}
    return null;
}

function paintFrame(frame, lyrics, data = {}) {
    paintEffects(frame, data);
    let { text = '', chart = '', blank = true, background = defaults, mode = 'lyrics', drummer = null, caption = '', design = null, countdown = null, asset = null, playback = null } = data;
    clearInterval(frame.clockInterval);
    const keyed = mode === 'green';
    frame.dataset.keyed = String(keyed);
    if (keyed) mode = 'lower';
    if (mode === 'lower') {
        design = { font: 'system-ui', align: 'center', color: '#ffffff', shadow: 6, outline: 1, ...design };
        if (keyed) design.media = '';
    }
    const branded = !blank && !keyed && !['drummer','countdown','media'].includes(mode);
    if (branded && design?.backdrop) background = design.backdrop;
    let mark = frame.querySelector('.brand-mark');
    if (branded && design?.watermark) {
        if (!mark) {
            mark = new Image();
            mark.alt = '';
            mark.className = 'brand-mark';
            frame.append(mark);
        }
        if (mark.src !== design.watermark) mark.src = design.watermark;
    } else mark?.remove();
    frame.dataset.blank = String(blank);
    frame.dataset.mode = mode;
    frame.dataset.motion = ['drift', 'pulse', 'still'].includes(background.motion) ? background.motion : 'still';
    frame.style.setProperty('--background-first', background.first);
    frame.style.setProperty('--background-second', background.second);
    frame.style.setProperty('--motion-duration', `${background.speed}s`);
    lyrics.textContent = mode === 'chords' ? chart : text;
    if (countdown && !blank) {
        const tick = () => {
            const seconds = remaining(countdown);
            lyrics.textContent = timerLabel(seconds);
            if (!seconds) clearInterval(frame.clockInterval);
        };
        if (countdown.end) frame.clockInterval = setInterval(tick, 250);
        tick();
    }
    let reference = frame.querySelector('.projector-caption');
    if (caption && !reference) {
        reference = document.createElement('div');
        reference.className = 'projector-caption';
        frame.append(reference);
    }
    if (reference) {
        reference.textContent = caption;
        reference.style.color = branded && design?.accent || '';
    }
    decorate(frame, lyrics, asset ? null : design, mode, blank);
    paintAsset(frame, blank ? null : asset, playback);
    if (!drummer || mode !== 'drummer') return;

    let panel = frame.querySelector('.projector-drummer');
    if (!panel) {
        panel = document.createElement('div');
        panel.className = 'projector-drummer';
        const title = document.createElement('span');
        const section = document.createElement('strong');
        const next = document.createElement('span');
        const beat = document.createElement('span');
        beat.className = 'projector-drummer-beat';
        beat.setAttribute('aria-hidden', 'true');
        const tempo = document.createElement('strong');
        panel.append(title, section, next, beat, tempo);
        frame.append(panel);
    }
    const [title, section, next, , tempo] = panel.children;
    title.textContent = drummer.title;
    section.textContent = drummer.section;
    next.textContent = `Next in chart · ${drummer.next}`;
    tempo.textContent = `${drummer.bpm} BPM`;
    frame.style.setProperty('--beat-interval', `${60 / drummer.bpm}s`);
}

function slidesFromChart(text) {
    return parseSections(text).flatMap((section, index, sections) => {
        const next = sections[index + 1]?.key || 'End of chart';
        const slides = [];
        let lyrics = [];
        let raw = [];
        function addSlide() {
            slides.push({ section: section.key, next, text: lyrics.join('\n'), raw });
            lyrics = [];
            raw = [];
        }
        for (const line of section.text.split('\n')) {
            if (!line.trim()) {
                if (lyrics.length) addSlide();
                continue;
            }
            if (lyrics.length >= 4) addSlide();
            raw.push(line);
            if (line.trimStart().startsWith('>')) continue;
            const lyric = line.replace(/<[^<>]+>/g, '').trim();
            if (lyric) lyrics.push(lyric);
        }
        if (raw.length || !slides.length) addSlide();
        return slides;
    });
}

function renderChordSlide(slide, shift, key) {
    const flats = keyUsesFlats(shiftedKeyName(key, shift));
    return slide.raw.map((line) => {
        const text = line.trimStart();
        if (text.startsWith('>')) {
            const chords = text.slice(1);
            return shift ? transposeChordLine(chords, shift, flats) : chords;
        }
        return line.replace(/<([^<>]+)>/g, (_, chords) =>
            `[${shift ? transposeChordLine(chords, shift, flats) : chords}]`);
    }).join('\n');
}

function readServiceCues() {
    try {
        const cues = JSON.parse(localStorage.getItem(SERVICE_CUE_KEY));
        return Array.isArray(cues) ? cues.filter((cue) => cue.id && cue.title && cue.text &&
            ['scripture', 'announcement'].includes(cue.kind)) : [];
    } catch {
        return [];
    }
}

function slidesFromServiceCue(cue) {
    if (cue.kind === 'deck') return deckSlides(cue);
    if (isMedia(cue)) return [{section:cue.kind === 'video' ? 'Video' : 'Photo',text:cue.title}];
    return cue.text.split(/\n[ \t]*\n+/).flatMap((paragraph) => {
        const chunks = [];
        let remaining = paragraph.trim();
        // Keep long verses and announcements legible on the projector.
        while (remaining.length > 220) {
            const space = remaining.lastIndexOf(' ', 220);
            const split = space > 0 ? space : 220;
            chunks.push(remaining.slice(0, split));
            remaining = remaining.slice(split).trimStart();
        }
        if (remaining) chunks.push(remaining);
        return chunks.map((text) => ({ section: cue.title, text }));
    });
}

function bootProjector(code) {
    $('presenterHeader').classList.add('hidden');
    $('presenterFooter').classList.add('hidden');
    $('presenterWorkspace').classList.add('hidden');
    $('projectorOutput').classList.remove('hidden');
    document.title = 'WorSync Projector';
    const stage = location.hash === '#stage';
    if (stage) openStage(code);
    else {
        const channel = new BroadcastChannel(`worsync-projector-${code}`);
        let currentFrame;
        window.addEventListener('resize', () => {
            if (currentFrame) paintFrame($('projectorFrame'), $('projectorLyrics'), currentFrame);
        });
        channel.onmessage = ({ data }) => {
            if (data?.type === 'frame') {
                currentFrame = data;
                paintFrame($('projectorFrame'), $('projectorLyrics'), data);
            }
        };
        channel.postMessage({ type: 'ready' });
    }
    $('projectorFullscreen').addEventListener('click', async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
        } catch {
            $('projectorFullscreen').textContent = 'Use browser fullscreen';
        }
    });
    document.addEventListener('fullscreenchange', () => {
        $('projectorFullscreen').textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
    });
}

function initPresenterUpdates() {
    const dialog = $('presenterUpdates');
    const button = $('showUpdates');
    const key = 'worsync_presenter_seen_release';
    let unread = true;
    try { unread = localStorage.getItem(key) !== latestVersion; } catch {}
    $('presenterVersion').textContent = latestVersion;
    $('updatesBadge').hidden = !unread;
    function openNotes() {
        const list = $('presenterChanges');
        if (!list.childElementCount) renderLatestRelease(list);
        dialog.showModal();
        list.scrollTop = 0;
    }
    button.onclick = openNotes;
    dialog.onclose = () => {
        $('updatesBadge').hidden = true;
        try { localStorage.setItem(key, latestVersion); } catch {}
    };
    if (unread && !params.get('room') && navigator.onLine) openNotes();
}

function bootPresenter() {
    const background = readBackground();
    let code = crypto.randomUUID();
    try {
        code = sessionStorage.getItem('worsync_projector_channel') || code;
        sessionStorage.setItem('worsync_projector_channel', code);
    } catch {}
    const channel = new BroadcastChannel(`worsync-projector-${code}`);
    let room = null;
    let roomRef = null;
    let unsubscribe = null;
    let roomGeneration = 0;
    let songRequest = 0;
    let song = null;
    let slides = [];
    let selected = 0;
    let live = null;
    let blackout = false;
    let textCleared = false;
    let syncing = false;
    let hostBusy = false;
    let connected = false;
    let controlsRoom = false;
    let viewerUid = null;
    let followRequest = '';
    let songListSignature = '';
    let entries = [];
    let offlinePlayback = false;
    let saving = false;
    let savedSet = readSavedSet();
    let offlineShellReady = false;
    let firestore, firebaseAuth, auth, db;
    let cloudStart;
    let serviceCues = readServiceCues();
    let editingCue = null;
    let playlist = [];
    let playlistCursor = null;
    let fromPlaylist = false;
    let planDesign;
    let countdown = null;
    try {
        const saved = JSON.parse(localStorage.getItem(PLAYLIST_KEY));
        if (Array.isArray(saved)) playlist = saved.filter((item) =>
            item?.id && typeof item.chart?.id === 'string' && typeof item.chart.text === 'string');
    } catch {}

    const status = (message) => { $('presenterStatus').textContent = message; };
    const view = $('projectorView');
    try {
        const saved = localStorage.getItem('worsync_projector_view');
        if (['lyrics', 'chords', 'drummer', 'lower', 'green'].includes(saved)) view.value = saved;
    } catch {}

    function makeFrame(slide, chart, blank) {
        if (!slide || !chart) return { type: 'frame', blank: true, background };
        if (chart.kind === 'deck') return {type:'frame',mode:'media',blank,
            asset:{kind:'image',mediaId:slide.mediaId,title:slide.text}};
        if (isMedia(chart)) return { type:'frame', mode:'media', blank, asset:chart };
        if (chart.kind) {
            return {
                type: 'frame', text: slide.text, mode: ['lower', 'green'].includes(view.value) ? view.value : 'service', blank, background,
                caption: chart.translation ? `${chart.title} · ${chart.translation}` : chart.title
            };
        }
        const shared = room?.currentSongId === chart.id;
        const shift = shared ? Number(room.transposeOffset) || 0 : 0;
        const bpm = Math.min(300, Math.max(30, Number(shared ? room.songBpm ?? chart.bpm : chart.bpm) || 120));
        return {
            type: 'frame', text: slide.text, chart: renderChordSlide(slide, shift, chart.key),
            mode: view.value, blank, background,
            drummer: { title: chart.title || 'Untitled song', section: slide.section, next: slide.next, bpm }
        };
    }

    $('localInstaller').hidden = !!window.worsyncDesktop?.localRoom;
    const lan = initLocalHost({
        read:()=>({room,cloud:!!roomRef,generation:roomGeneration,saved:savedSet?.songs || [],
            playlist:playlist.map(item=>item.chart)}),
        begin:(charts,usePlaylist)=>{
            offlinePlayback = true;
            connected = controlsRoom = true;
            entries = charts;
            const current = charts.find(chart=>chart.id === live?.songId);
            room = current ? {currentSongId:current.id,activeSection:live.section,
                transposeOffset:room?.transposeOffset || 0,songBpm:room?.songBpm || current.bpm}
                : {currentSongId:'',activeSection:'',transposeOffset:0,songBpm:120,initial:usePlaylist ? null : savedSet?.room};
            renderSongs();
            if (!live && !song?.kind) chooseSong(charts[0]);
        },
        change:fields=>{
            if (!offlinePlayback || !room) return;
            Object.assign(room,fields);
            sendOutput();
            updatePreview();
            status(lan.active() ? 'Local Wi-Fi room · Phones follow live music cues.' : 'Local sharing stopped. Projector only.');
        }
    });
    const receiver = initReceiver(() => ({
        db, runTransaction:firestore?.runTransaction, user:auth?.currentUser,
        ref:connected && controlsRoom && !offlinePlayback ? roomRef : null,
        busy:hostBusy || syncing
    }), () => ({
        identity:[song?.id, slides[selected]?.uid, live?.cueId, playlistCursor, playlist.map(item=>item.id)],
        index:selected+1,total:slides.length,studio:studioEnabled,
        item:playlist.findIndex(item=>item.id === playlistCursor)+1,count:playlist.length,
        logo:!!logo(),video:!$('videoTransport').classList.contains('hidden')
    }), async action => {
        if (action === 'playlistPrevious' || action === 'playlistNext') {
            const before = playlistCursor;
            await stepPlaylist(action === 'playlistNext' ? 1 : -1);
            return playlistCursor !== before;
        }
        if (action === 'takeLive' || action === 'slidePrevious' || action === 'slideNext') {
            const before = live?.cueId;
            if (action === 'takeLive') await takeLive();
            else {
                await selectSlide(selected + (action === 'slideNext' ? 1 : -1));
                revealSlide();
                if (studioEnabled) return true;
            }
            return live?.cueId !== before;
        }
        $(action).click();
        return true;
    });
    const rundown = initRundown(() => playlist, savePlaylist);
    const sendStage = initStage(code, () => {
        const index = playlist.findIndex(item => item.id === live?.playlistId);
        return {live, room, countdown, next:index >= 0 ? playlist[index+1]?.chart.title : ''};
    }, status);
    let heldFrame = null, showingLogo = false, lastFrame;
    const logo = initLogo(status, () => {
        updatePreview();
        if (showingLogo) sendOutput();
    });
    const themes = initServiceTheme({
        logo,
        paint:data => paintFrame($('themePreview'),$('themeText'),data),
        refresh:message => { updatePreview(); status(message); },
        choose:cue => {
            chooseServiceCue(cue);
            status('Greeting ready. Add it to your playlist or choose Go live.');
        },
        sample:() => {
            const slide = slides[selected];
            if (!slide || isMedia(song)) return null;
            const frame = makeFrame(slide,song,false);
            return {kind:song.kind, text:slide.text, caption:frame.caption, design:resolveDesign(currentDesign(),slide)};
        }
    });
    try { $('cueEffect').value = localStorage.getItem('worsync_effect') || ''; } catch {}
    $('cueEffect').onchange = () => {
        try { localStorage.setItem('worsync_effect', $('cueEffect').value); } catch {}
    };
    $('showLogo').onclick = () => {
        if (!logo()) {
            $('outputPanel').open = true;
            $('logoFile').scrollIntoView({block:'center'});
            $('logoFile').click();
            return;
        }
        showingLogo = !showingLogo;
        if (showingLogo) blackout = false;
        sendOutput();
        updatePreview();
    };
    $('freezeOutput').onclick = () => {
        if (heldFrame) heldFrame = null;
        else if (lastFrame && !lastFrame.blank) {
            heldFrame = {...lastFrame, frozen:true};
            if (lastFrame.countdown) heldFrame.countdown = {seconds:remaining(lastFrame.countdown)};
            if (lastFrame.playback) heldFrame.playback = {offset:positionAt(lastFrame.playback),start:0};
        }
        sendOutput();
        updatePreview();
    };
    const sendOutput = () => {
        lan.publish();
        sendStage();
        rundown.take(live?.playlistId);
        // Suspend the timeline once, even when projector overrides overlap.
        if (live?.playback) {
            const hidden = blackout || showingLogo || heldFrame || countdown;
            if (hidden && live.playback.start) {
                live.resume = true;
                live.playback = {offset:positionAt(live.playback),start:0};
            } else if (!hidden && live.resume) {
                live.resume = false;
                live.playback = {...live.playback,start:Date.now()};
            }
        }
        const frame = countdown ? {
            type: 'frame', mode: 'countdown', countdown, caption: countdown.title,
            blank: blackout, background, design: countdown.design
        } : { ...makeFrame(live, live?.chart, blackout), design: live?.design };
        if (!countdown && textCleared && frame.mode !== 'drummer') frame.text = frame.chart = frame.caption = '';
        if (frame.asset?.kind === 'video') frame.playback = live.playback;
        frame.cueId = countdown ? 'timer' : live?.cueId;
        const visible = blackout ? {type:'frame',blank:true,background}
            : showingLogo ? {type:'frame',blank:false,mode:'media',logo:logo(),cueId:'logo'}
            : heldFrame || frame;
        lastFrame = {...visible,effect:$('cueEffect').value};
        paintFrame($('livePreview'), $('livePreviewLyrics'), lastFrame);
        channel.postMessage(lastFrame);
    };
    function transport(offset, playing) {
        if (!live?.playback) return;
        live.playback = {offset, start:playing ? Date.now() : 0};
        sendOutput();
        updatePreview();
    }
    $('pauseMovie').onclick = () => {
        const video = $('livePreview').querySelector('.projected-asset');
        if (video?.ended) return transport(0,true);
        transport(video?.currentTime ?? positionAt(live.playback), !live.playback.start);
    };
    $('restartMovie').onclick = () => transport(0,true);
    $('seekMovie').onchange = event => transport(+event.target.value, !!live.playback.start);
    const stopCountdown = initCountdown(next => {
        if (next && !countdown) {
            next.design = live?.design;
            blackout = false;
        }
        countdown = next;
        sendOutput();
        updatePreview();
    });
    view.addEventListener('change', () => {
        try { localStorage.setItem('worsync_projector_view', view.value); } catch {}
        updatePreview();
        sendOutput();
    });
    channel.onmessage = ({ data }) => { if (data?.type === 'ready') sendOutput(); };
    window.addEventListener('pagehide', () => channel.postMessage({ type: 'frame', blank: true, background }));

    const currentDesign = () => planDesign === undefined ? designFor(song?.id) : planDesign;
    function slideDesign(slide, saved = currentDesign()) {
        // Edited lyrics can exceed the line count used by the chart parser.
        return serviceDesign(themes.current(),song?.kind,resolveDesign(saved,slide),logo()) || (slide?.edited ? {
            font: 'system-ui', align: 'center', color: '#ffffff', shadow: 6, outline: 0
        } : null);
    }

    function setLayout(layout) {
        $('presenterSlides').dataset.layout = layout;
        $('listView').setAttribute('aria-pressed', String(layout === 'list'));
        $('gridView').setAttribute('aria-pressed', String(layout === 'grid'));
    }
    try { if (localStorage.getItem('worsync_slide_layout') === 'grid') setLayout('grid'); } catch {}
    for (const layout of ['list', 'grid']) {
        $(layout + 'View').onclick = () => {
            setLayout(layout);
            try { localStorage.setItem('worsync_slide_layout', layout); } catch {}
            revealSlide();
        };
    }
    for (const button of document.querySelectorAll('[data-jump]')) {
        button.onclick = () => {
            const panel = $(button.dataset.jump);
            panel.open = true;
            panel.scrollIntoView({ block: 'start' });
            panel.querySelector('summary').focus({ preventScroll: true });
        };
    }
    function revealSlide() {
        const row = $('presenterSlides').children[selected];
        if (!row || document.querySelector('dialog[open]') || !matchMedia('(min-width: 1100px)').matches) return;
        const column = row.closest('.presenter-main');
        const bounds = column.getBoundingClientRect();
        const rect = row.getBoundingClientRect();
        if (rect.top < bounds.top || rect.bottom > bounds.bottom)
            column.scrollTop += rect.top - bounds.top - (bounds.height - rect.height) / 2;
    }

    function updatePreview() {
        const slide = slides[selected];
        const saved = currentDesign();
        const onAir = live && !heldFrame && !showingLogo && !blackout && !countdown && !textCleared;
        const { liveIndex, nextIndex, lookAhead, cue } = monitorCue(
            slides, selected, song?.id, onAir ? live : null, slideDesign(slide, saved)
        );
        $('outputState').textContent = blackout ? 'Blackout' : showingLogo ? 'Church logo' : heldFrame ? 'Frozen' : countdown ? 'Countdown'
            : !live ? 'Standby' : textCleared ? 'Text cleared' : 'On screen';
        $('outputState').dataset.active = String(!!onAir || (!!countdown && !blackout));
        $('outputPosition').textContent = onAir ? liveIndex >= 0
            ? (liveIndex + 1) + ' of ' + slides.length : live.chart.title : '';
        $('cueState').textContent = lookAhead ? 'Next' : 'Preview';
        $('cuePosition').textContent = cue ? cue.section : 'No slide';
        const reminder = saved?.notes?.[designSlideKey(slide)];
        $('operatorNotes').textContent = reminder ? 'Selected · ' + reminder : '';
        paintFrame($('slidePreview'), $('slidePreviewLyrics'), studioEnabled
            ? { ...makeFrame(cue, song, !cue), design: slideDesign(cue, saved) }
            : { blank: true });
        $('organizeSlides').disabled = !slide || isMedia(song);
        $('designSlide').disabled = isMedia(song);
        $('videoTransport').classList.toggle('hidden', !(live?.playback && onAir));
        $('pauseMovie').textContent = $('livePreview').querySelector('video.projected-asset')?.ended ? 'Replay'
            : live?.playback?.start ? 'Pause' : 'Play';
        $('clearText').disabled = !!countdown || !live || isMedia(live.chart) || (!live.chart.kind && view.value === 'drummer');
        $('clearText').textContent = textCleared ? 'Restore text' : 'Clear text';
        $('clearText').setAttribute('aria-pressed', String(textCleared));
        $('editChart').disabled = !song || !!song.kind;
        const service = !!song?.kind;
        const local = offlinePlayback || (fromPlaylist && !connected && !roomRef);
        const inRoom = !fromPlaylist || entries.some((entry) => entry.id === song?.id);
        const canShow = controlsRoom || (song?.id === room?.currentSongId && slide?.section === room?.activeSection);
        $('takeLive').disabled = !slide || (!service && !lan.allows(song?.id)) || (!service && !local && (!connected || !inRoom || !canShow || syncing || hostBusy));
        const action = service || controlsRoom || local ? 'Go live' : 'Show slide';
        $('takeLive').textContent = slide ? action + ' · ' + (selected + 1) + '. ' + slide.section : action;
        $('playlistAdd').disabled = !slide;
        updateHostControls();
        const cursorIndex = playlist.findIndex(({ id }) => id === playlistCursor);
        $('songDetails').textContent = [song?.artist, song?.key && 'Key ' + song.key,
            fromPlaylist && cursorIndex >= 0 && playlist[cursorIndex].chart.id === song?.id && 'Item ' + (cursorIndex + 1) + ' of ' + playlist.length,
            slides.length && slides.length + (slides.length === 1 ? ' slide' : ' slides')].filter(Boolean).join(' · ');
        $('playlistPrevious').disabled = cursorIndex <= 0;
        $('playlistNext').disabled = cursorIndex >= playlist.length - 1;
        for (const button of $('presenterPlaylist').querySelectorAll('[data-playlist-id]')) {
            button.setAttribute('aria-pressed', String(fromPlaylist && button.dataset.playlistId === playlistCursor));
            button.toggleAttribute('data-live', !!onAir && live.playlistId === button.dataset.playlistId);
        }
        for (const button of $('presenterSongs').children) {
            button.toggleAttribute('data-live', !!onAir && button.dataset.songId === live.songId);
        }
        $('returnToRoomCue').classList.toggle('hidden', !room?.currentSongId || (!song?.kind && !live?.chart?.kind));
        $('saveOfflineSet').disabled = !connected || offlinePlayback || !entries.length || saving;
        $('openOfflineSet').disabled = !savedSet || saving || lan.active();
        $('presenterSetlistTitle').textContent = lan.active() ? 'Local room setlist' : offlinePlayback ? 'Offline setlist' : 'Room setlist';
        const offlineStatus = offlineShellReady ? 'Ready for offline reload' : 'Waiting for offline app files';
        $('savedSetInfo').textContent = savedSet
            ? `Saved room ${savedSet.roomCode} · ${savedSet.songs.length} songs · ${offlineStatus}` : '';
        $('slidePrevious').disabled = !slide || selected === 0;
        $('slideNext').disabled = !slide || selected >= slides.length - 1;
        $('showLogo').setAttribute('aria-pressed', String(showingLogo));
        $('freezeOutput').setAttribute('aria-pressed', String(!!heldFrame));
        $('freezeOutput').textContent = heldFrame ? 'Unfreeze' : 'Freeze';
        $('freezeOutput').disabled = !heldFrame && (showingLogo || blackout || (!live && !countdown));
        $('clearText').disabled ||= !!heldFrame || showingLogo;
        $('blankProjector').disabled = !live && !countdown && !showingLogo && !heldFrame;
        $('blankProjector').textContent = blackout ? 'Show projector' : 'Blackout';
        $('blankProjector').setAttribute('aria-pressed', String(blackout));
        for (const button of $('presenterSlides').children) {
            const index = Number(button.dataset.slideIndex);
            button.setAttribute('aria-pressed', String(index === selected));
            button.toggleAttribute('data-next', index === nextIndex);
            if (index === liveIndex) button.setAttribute('aria-current', 'true');
            else button.removeAttribute('aria-current');
        }
    }

    let studioEnabled = true, quickEnabled = false;
    const studioMode = $('studioMode');
    const previewHint = $('slideHint').textContent;
    function showStudioMode() {
        const preview = studioEnabled;
        $('studioPreview').classList.toggle('hidden', !preview);
        studioMode.setAttribute('aria-pressed', String(preview));
        studioMode.textContent = preview ? 'Studio Mode · On' : 'Studio Mode · Off';
        quickLive.disabled = !preview;
        quickLive.setAttribute('aria-pressed', String(preview && quickEnabled));
        quickLive.textContent = preview && quickEnabled ? 'Quick Live · On' : 'Quick Live · Off';
        $('studioState').textContent = !preview ? 'Direct live · One click goes live.'
            : quickEnabled ? 'Click to preview. Double-click to go live.' : 'Preview first. Select Go live to project.';
        $('slideHint').textContent = preview ? previewHint :
            'Slide clicks and arrows go live immediately.';
        updatePreview();
    }
    try { studioEnabled = localStorage.getItem('worsync_studio_mode') !== 'off'; } catch {}
    studioMode.onclick = () => {
        studioEnabled = !studioEnabled;
        try { localStorage.setItem('worsync_studio_mode', studioEnabled ? 'on' : 'off'); } catch {}
        showStudioMode();
    };

    // Only explicit slide navigation can bypass preview. Loading a song or editing a cue stays safe.
    function selectSlide(index) {
        if (!slides[index]) return;
        selected = index;
        updatePreview();
        if (!studioEnabled && !$('takeLive').disabled) return takeLive();
    }

    const quickLive = $('quickLive');
    try { quickEnabled = localStorage.getItem('worsync_quick_live') === 'true'; } catch {}
    quickLive.addEventListener('click', () => {
        quickEnabled = !quickEnabled;
        showStudioMode();
        try { localStorage.setItem('worsync_quick_live', String(quickEnabled)); } catch {}
    });

    function originalSlides(chart) {
        return chart.kind ? slidesFromServiceCue(chart) : slidesFromChart(chart.text);
    }

    $('organizeSlides').onclick = () => {
        const current = song;
        organizeSlides(song, slides, selected, originalSlides(song), (draft, index) => {
            // Room follow may have switched songs while the dialog was open.
            if (song !== current) return;
            slides = draft;
            selected = index;
            renderSlides();
        });
    };

    function renderSlides() {
        $('presenterChartTitle').textContent = song?.title || 'Service slides';
        $('presenterSlides').replaceChildren(...slides.map((slide, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'presenter-slide';
            button.dataset.slideIndex = index;
            const title = document.createElement('strong');
            title.textContent = `${index + 1}. ${slide.section}`;
            const body = document.createElement('span');
            body.dataset.slideLines = '';
            body.textContent = slide.text || 'Instrumental';
            if (song.kind === 'deck') body.dataset.deckPage = slide.mediaId;
            button.append(title, body);
            button.addEventListener('click', event => {
                if (studioEnabled || event.detail < 2) selectSlide(index);
            });
            button.addEventListener('dblclick', () => {
                if (!studioEnabled || !quickEnabled || slides[selected] !== slide || !button.isConnected) return;
                $('takeLive').click();
            });
            return button;
        }));
        if (song?.kind === 'deck') thumbnailSlides($('presenterSlides')).catch(() => status('Thumbnails unavailable.'));
        updatePreview();
    }

    const backgroundFields = {
        first: $('backgroundFirst'), second: $('backgroundSecond'),
        motion: $('backgroundMotion'), speed: $('backgroundSpeed')
    };
    for (const [field, input] of Object.entries(backgroundFields)) {
        input.value = background[field];
        input.addEventListener('input', () => {
            background[field] = input.value;
            $('backgroundSpeedLabel').textContent = `${background.speed} s`;
            try { localStorage.setItem('worsync_projector_background', JSON.stringify(background)); } catch {}
            updatePreview();
            sendOutput();
        });
    }
    $('backgroundSpeedLabel').textContent = `${background.speed} s`;
    $('openProjector').addEventListener('click', () => {
        const url = new URL('presenter.html', location.href);
        url.searchParams.set('output', code);
        const opened = window.open(url, `worsync-projector-${code}`, 'popup,width=960,height=540');
        if (!opened) status('Allow popups for WorSync to open the projector window.');
    });
    $('slidePrevious').addEventListener('click', () => selectSlide(selected - 1));
    $('slideNext').addEventListener('click', () => selectSlide(selected + 1));
    $('blankProjector').addEventListener('click', () => {
        if (!live && !countdown && !showingLogo && !heldFrame) return;
        blackout = !blackout;
        sendOutput();
        updatePreview();
    });
    $('clearText').onclick = () => {
        textCleared = !textCleared;
        sendOutput();
        updatePreview();
    };
    document.addEventListener('keydown', (event) => {
        if (event.defaultPrevented || event.isComposing || event.shiftKey || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
            event.target.isContentEditable || event.target.closest?.('input, select, textarea')) return;
        if (document.querySelector('dialog[open]')) return;
        if (event.key === 'Enter' && event.target.closest?.('button, a, summary')) return;
        const keys = {
            arrowleft: 'slidePrevious', pageup: 'slidePrevious',
            arrowright: 'slideNext', pagedown: 'slideNext',
            enter: 'takeLive', g: 'takeLive', b: 'blankProjector', c: 'clearText'
        };
        const action = keys[event.key.toLowerCase()];
        if (action) {
            event.preventDefault();
            $(action).click();
            if (action === 'slidePrevious' || action === 'slideNext') revealSlide();
        }
    });

    let roomDiscovery = null;
    function startCloud() {
        if (!cloudStart) {
            cloudStart = (async () => {
                const [firebaseApp, authModule, firestoreModule] = await Promise.all([
                    import('https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js'),
                    import('https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js'),
                    import('https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js')
                ]);
                firebaseAuth = authModule;
                firestore = firestoreModule;
                const app = firebaseApp.initializeApp(firebaseConfig);
                auth = firebaseAuth.getAuth(app);
                db = firestore.getFirestore(app);
                roomDiscovery = publicRooms({ sdk: firestore, db, user: async () => auth.currentUser, hostElement: 'presenterPrivacyControls' });
                await auth.authStateReady();
                firebaseAuth.onAuthStateChanged(auth, (user) => {
                    if (viewerUid && user?.uid !== viewerUid) disconnect('Your WorSync session changed. Connect again to continue.');
                });
            })().catch((error) => {
                cloudStart = null;
                throw error;
            });
        }
        return cloudStart;
    }

    // Save-offline, preview and follow can all request the same missing chart.
    const chartReads = new Map();
    function loadChart(entry) {
        if (typeof entry.text === 'string') return entry;
        const id = entry.id;
        if (!chartReads.has(id)) {
            const read = fetchChart(entry).finally(() => {
                if (chartReads.get(id) === read) chartReads.delete(id);
            });
            chartReads.set(id, read);
        }
        return chartReads.get(id);
    }

    async function fetchChart(entry) {
        const snapshot = await firestore.getDoc(firestore.doc(db, 'songsLibrary', entry.id));
        if (!snapshot.exists() || typeof snapshot.data().text !== 'string') {
            throw new Error('This song is no longer in the library.');
        }
        return { ...snapshot.data(), id: entry.id };
    }

    const roomIds = (data) => Array.isArray(data.setlist) ? data.setlist :
        (Array.isArray(data.setlistSongs) ? data.setlistSongs.map(({ id }) => id) : []);

    function updateHostControls() {
        receiver.draw();
        const showing = controlsRoom && !offlinePlayback && !!room;
        $('presenterHostControls').classList.toggle('hidden', !showing);
        if (!showing) return;
        const ready = connected && !hostBusy && !syncing;
        const active = room.currentSongId;
        const playing = live && live.songId === active ? live.chart : entries.find(({ id }) => id === active);
        const index = entries.findIndex(({ id }) => id === song?.id);
        const bpm = $('presenterRoomBpm');
        if (document.activeElement !== bpm) bpm.value = room.songBpm ?? 120;
        $('presenterRoomKey').textContent = playing?.key ? shiftedKeyName(playing.key, Number(room.transposeOffset) || 0) : '—';
        for (const id of ['presenterEndRoom', 'presenterFollow', 'presenterOpenLibrary', 'presenterSaveBpm']) $(id).disabled = !ready;
        for (const id of ['presenterKeyDown', 'presenterKeyUp', 'presenterLiveStage']) $(id).disabled = !ready || !active;
        $('presenterMoveUp').disabled = !ready || index <= 0;
        $('presenterMoveDown').disabled = !ready || index < 0 || index === entries.length - 1;
        $('presenterRemoveSong').disabled = !ready || index < 0;
        const follow = room.hostForceFollow !== false;
        $('presenterFollow').textContent = follow ? 'Follow on' : 'Follow off';
        $('presenterFollow').setAttribute('aria-pressed', String(follow));
        $('presenterLiveStage').textContent = room.liveStageEnabled ? 'Live Stage on' : 'Live Stage off';
        $('presenterLiveStage').setAttribute('aria-pressed', String(!!room.liveStageEnabled));
    }

    const showCue = initCues(updateHostedRoom);
    const monitor = $('teamMonitor');
    let stopRoster, rosterTimer, roomRetry, syncWarning;
    function closeRoster() {
        stopRoster?.();
        stopRoster = null;
        clearInterval(rosterTimer);
        $('teamRoster').replaceChildren();
    }
    monitor.ontoggle = () => {
        closeRoster();
        if (!monitor.open || !controlsRoom || !roomRef) return;
        const generation = roomGeneration;
        let devices = null;
        const draw = () => renderRoster($('teamRoster'), devices, viewerUid);
        draw();
        rosterTimer = setInterval(draw, 5000);
        stopRoster = firestore.onSnapshot(firestore.collection(db, 'jamRooms', roomRef.id, 'participants'),
            { includeMetadataChanges: true }, snapshot => {
                if (roomGeneration !== generation || !monitor.open) return;
                devices = snapshot.metadata.fromCache ? null : snapshot.docs.map(d => ({
                    ref: d.ref, lastSeen: Number(d.data().lastSeen) || 0
                }));
                draw();
            }, () => {
                if (roomGeneration !== generation) return;
                clearInterval(rosterTimer);
                $('teamRoster').textContent = 'Check-ins unavailable. Reopen to retry.';
            });
    };

    async function updateHostedRoom(buildFields) {
        if (!controlsRoom || !connected || offlinePlayback || hostBusy || syncing || !roomRef) return false;
        const generation = roomGeneration;
        const ref = roomRef;
        hostBusy = true;
        updatePreview();
        try {
            await firestore.runTransaction(db, async (transaction) => {
                const snapshot = await transaction.get(ref);
                const data = snapshot.data();
                if (!data || data.hostUid !== auth.currentUser?.uid || ['ended', 'deleting'].includes(data.status)) {
                    throw new Error('The room is no longer active.');
                }
                const fields = buildFields(data);
                if (fields) transaction.update(ref, { ...fields, updatedAt: Date.now() });
            });
            return generation === roomGeneration;
        } catch (error) {
            if (generation === roomGeneration) status(error.message || 'Could not update the room.');
            return false;
        } finally {
            if (generation === roomGeneration) {
                hostBusy = false;
                updatePreview();
            }
        }
    }

    $('copyPresenterRoom').onclick = async () => {
        if (!roomRef) return;
        const code = roomRef.id;
        try {
            await navigator.clipboard.writeText(code);
            status(`Copied room code ${code}.`);
        } catch {
            status(`Share room code ${code} with the team.`);
        }
    };
    $('presenterEndRoom').onclick = () => {
        if (confirm('End this room for everyone?')) updateHostedRoom(() => ({ status: 'ended', liveStageEnabled: false }));
    };
    $('presenterFollow').onclick = () => updateHostedRoom((data) => ({ hostForceFollow: data.hostForceFollow === false }));
    $('presenterLiveStage').onclick = () => updateHostedRoom((data) =>
        data.currentSongId ? ({ liveStageEnabled: !data.liveStageEnabled }) : null);
    $('presenterSaveBpm').onclick = () => {
        const input = $('presenterRoomBpm');
        const bpm = Number(input.value);
        if (bpm < 30 || bpm > 300 || !Number.isInteger(bpm)) return status('Enter a BPM from 30 to 300.');
        updateHostedRoom(() => ({ songBpm: bpm }));
    };
    function transposeHost(step) {
        updateHostedRoom((data) => data.currentSongId
            ? ({ transposeOffset: ((Number(data.transposeOffset) || 0) + step + 12) % 12 }) : null);
    }
    $('presenterKeyDown').onclick = () => transposeHost(-1);
    $('presenterKeyUp').onclick = () => transposeHost(1);

    function writeSetlist(ids, embedded) {
        const byId = new Map((embedded || []).map((entry) => [entry.id, entry]));
        return { setlist: ids, setlistSongs: ids.map((id) => byId.get(id)).filter(Boolean) };
    }

    function moveRoomSong(direction) {
        const id = song?.id;
        updateHostedRoom((data) => {
            const ids = [...roomIds(data)];
            const index = ids.indexOf(id), next = index + direction;
            if (index < 0 || next < 0 || next >= ids.length) return null;
            [ids[index], ids[next]] = [ids[next], ids[index]];
            return writeSetlist(ids, data.setlistSongs);
        });
    }
    $('presenterMoveUp').onclick = () => moveRoomSong(-1);
    $('presenterMoveDown').onclick = () => moveRoomSong(1);
    $('presenterRemoveSong').onclick = () => {
        const id = song?.id;
        if (!id || !confirm('Remove the selected song from the room setlist?')) return;
        updateHostedRoom((data) => {
            const fields = writeSetlist(roomIds(data).filter((entry) => entry !== id), data.setlistSongs);
            if (data.currentSongId === id) Object.assign(fields, {
                currentSongId: '', activeSection: '', transposeOffset: 0, liveStageEnabled: false
            });
            return fields;
        });
    };

    const libraryDialog = $('presenterLibrary');
    let librarySongs = [];
    initStudio({
        current: () => song,
        slides: slidesFromChart,
        designFor: id => planDesign === undefined ? designFor(id) : planDesign,
        repaint: () => { planDesign = undefined; updatePreview(); },
        presentation: () => ({ slides, selected }),
        preview: (design, slide, chart) => {
            const frame = chart && slide ? makeFrame(slide, chart, false)
                : { text: 'WorSync Presenter', blank: false, background };
            const theme = themes.current();
            const themed = serviceDesign(theme && {...theme,preserve:true},chart?.kind,design,logo());
            paintFrame($('designPreview'), $('designText'), { ...frame, design:themed });
        },
        isAdmin: async () => {
            try { return (await auth?.currentUser?.getIdTokenResult())?.claims.admin === true; }
            catch { return false; }
        },
        upload: async (data, original) => {
            if (!navigator.onLine) throw new Error('Connect to the internet before saving.');
            await startCloud();
            if (!auth.currentUser) await firebaseAuth.signInAnonymously(auth);
            let cached;
            try { cached = JSON.parse(localStorage.getItem('worsync_cloud_cache')); } catch {}
            if (!original && duplicateChart(data, [...librarySongs, ...entries, ...(Array.isArray(cached) ? cached : [])]) &&
                !confirm('A song with this title and artist is already loaded. Save another version?')) throw Error('Save canceled.');
            const id = original?.id || crypto.randomUUID();
            const ref = firestore.doc(db, 'songsLibrary', id);
            await firestore.runTransaction(db, async tx => {
                if (!original) return tx.set(ref, { ...data, id, createdAt: Date.now() });
                const latest = (await tx.get(ref)).data();
                if (!latest || Object.keys(data).some(key => latest[key] !== original[key]))
                    throw new Error('The cloud chart has changed. Reload it or save a new copy.');
                tx.update(ref, data);
            });
            librarySongs = [];
            $('presenterLibrarySearch').value = data.title;
            status('Saved to Cloud Songbook. Hosts can select Add from library to add it to the setlist.');
        }
    });
    function renderHostLibrary() {
        const search = $('presenterLibrarySearch').value.trim().toLowerCase();
        const ids = new Set(entries.map(({ id }) => id));
        const matches = librarySongs.filter(({ title, artist }) => `${title || ''} ${artist || ''}`.toLowerCase().includes(search));
        $('presenterLibraryStatus').textContent = matches.length ? '' : 'No songs found.';
        $('presenterLibrarySongs').replaceChildren(...matches.slice(0, 100).map((entry) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-ghost btn-sm';
            button.textContent = `${entry.title || 'Untitled song'}${entry.artist ? ` · ${entry.artist}` : ''}`;
            button.disabled = ids.has(entry.id);
            button.onclick = async () => {
                button.disabled = true;
                const added = await updateHostedRoom((data) => {
                    const ids = roomIds(data);
                    if (ids.includes(entry.id)) return null;
                    return writeSetlist([...ids, entry.id], [...(data.setlistSongs || []), entry]);
                });
                if (added) {
                    libraryDialog.close();
                    chooseSong(entry);
                } else {
                    $('presenterLibraryStatus').textContent = 'Could not add the song. Check the room connection.';
                    button.disabled = false;
                }
            };
            return button;
        }));
    }

    $('presenterLibrarySearch').oninput = renderHostLibrary;
    $('presenterOpenLibrary').onclick = async () => {
        if (!controlsRoom || !connected || offlinePlayback) return;
        libraryDialog.showModal();
        $('presenterLibrarySongs').replaceChildren();
        $('presenterLibraryStatus').textContent = 'Loading songs…';
        try {
            if (!librarySongs.length) {
                const snapshot = await firestore.getDocsFromServer(firestore.collection(db, 'songsLibrary'));
                librarySongs = snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id }))
                    .sort((a, b) => (a.title || '').localeCompare(b.title || ''));
            }
            renderHostLibrary();
        } catch {
            $('presenterLibraryStatus').textContent = 'Could not load the cloud library.';
        }
    };

    function renderSongs() {
        $('presenterSongs').replaceChildren(...entries.map((entry) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-ghost btn-sm';
            button.dataset.songId = entry.id;
            button.textContent = entry.title || entry.id;
            button.setAttribute('aria-pressed', String(entry.id === song?.id));
            button.addEventListener('click', () => chooseSong(entry));
            return button;
        }));
    }

    async function chooseSong(entry, followSection, playlistItem = false) {
        const request = ++songRequest;
        let chart;
        try {
            chart = await loadChart(entry);
        } catch (error) {
            if (request === songRequest) status(error.message || 'Could not load the selected song.');
            return false;
        }
        if (request !== songRequest) return false;
        song = chart;
        fromPlaylist = playlistItem;
        planDesign = undefined;
        slides = arrangedSlides(chart, originalSlides(chart));
        const requestedSection = followSection ?? (room?.currentSongId === song.id ? room.activeSection : '');
        selected = Math.max(0, slides.findIndex(({ section }) => section === requestedSection));
        renderSongs();
        renderSlides();
        return true;
    }

    function projectSelected(slide = slides[selected], manual = false) {
        textCleared = false;
        const index = slides.indexOf(slide);
        live = { ...slide, following:index >= 0 ? slides[index+1]?.text : '', cueId:crypto.randomUUID(), songId: song.id, chart: song, design: slideDesign(slide),
            playback: isMedia(song) && song.kind === 'video' ? {offset:0,start:Date.now()} : null,
            playlistId: fromPlaylist ? playlistCursor : null };
        revealSlide();
        if (manual && countdown) return stopCountdown();
        sendOutput();
        updatePreview();
    }

    // Refresh an edited room chart independently of the operator's staged cue.
    function refreshChart(chart) {
        if (!chart || chart.kind) return;
        const updated = entries.find(entry => entry.id === chart.id);
        if (typeof updated?.text !== 'string' ||
            ['title','text','artist','key','bpm'].every(field => updated[field] === chart[field])) return;
        const pages = arrangedSlides(updated, originalSlides(updated));
        const locate = slide => {
            const exact = pages.findIndex(page => page.section === slide?.section && page.uid === slide.uid);
            return exact >= 0 ? exact : pages.findIndex(page => page.section === slide?.section);
        };
        if (live?.chart === chart) {
            const index = locate(live);
            const page = pages[index] || originalSlides(updated).find(item => item.section === live.section);
            if (page) live = { ...live, ...page, chart:updated, following:index >= 0 ? pages[index+1]?.text : '' };
            else {
                live = null;
                sendOutput();
            }
        }
        if (song === chart) {
            selected = Math.max(0, locate(slides[selected]));
            song = updated;
            slides = pages;
            renderSlides();
        }
    }

    async function followRoom() {
        if (syncing || live?.chart?.kind) return;
        const activeSongId = room?.currentSongId;
        const activeSection = room?.activeSection;
        // A late read must not replace the preview after the host returns to
        // the on-air song, removes the cue, or supplies an embedded chart.
        const cue = JSON.stringify([roomGeneration, activeSongId, activeSection]);
        if (followRequest && (followRequest !== cue ||
            entries.some(entry => entry.id === activeSongId && typeof entry.text === 'string'))) {
            ++songRequest;
            followRequest = '';
        }
        if (!activeSongId) {
            if (live) {
                live = null;
                sendOutput();
                updatePreview();
            }
            return;
        }
        if (live?.songId === activeSongId && live?.section === activeSection) {
            sendOutput();
            return;
        }
        if (followRequest === cue) return;
        followRequest = cue;
        try {
            if (song?.id !== activeSongId) {
                const entry = entries.find(({ id }) => id === activeSongId) || { id: activeSongId };
                if (!await chooseSong(entry, activeSection)) return;
            }
            if (followRequest !== cue || room?.currentSongId !== activeSongId || room.activeSection !== activeSection) return;
            const match = slides.findIndex(({ section }) => section === activeSection);
            // A host cue takes priority over a locally removed section.
            if (match < 0 && activeSection) {
                const original = originalSlides(song).find(slide => slide.section === activeSection);
                if (original) return projectSelected(original);
            }
            selected = Math.max(0, match);
            if (slides[selected]) projectSelected();
        } finally {
            if (followRequest === cue) followRequest = '';
        }
    }

    function chooseServiceCue(cue, playlistItem = false) {
        ++songRequest;
        song = cue;
        fromPlaylist = playlistItem;
        planDesign = undefined;
        selected = 0;
        slides = arrangedSlides(cue, originalSlides(cue));
        renderSongs();
        renderSlides();
    }

    const playlistStatus = (message) => { $('playlistStatus').textContent = message; };

    function savePlaylist(items) {
        try {
            localStorage.setItem(PLAYLIST_KEY, JSON.stringify(items));
        } catch {
            playlistStatus('Could not save the playlist. Check available browser storage.');
            return false;
        }
        playlist = items;
        renderPlaylist();
        updatePreview();
        return true;
    }

    async function choosePlaylistItem(item) {
        if (item.chart.kind) {
            const latest = !('design' in item) && serviceCues.find(({ id }) => id === item.chart.id);
            chooseServiceCue(latest || item.chart, true);
        } else {
            const chart = entries.find(({ id }) => id === item.chart.id);
            if (!await chooseSong(chart || item.chart, '', true)) return;
        }
        planDesign = item.design;
        playlistCursor = item.id;
        playlistStatus(!item.chart.kind && connected && !offlinePlayback &&
            !entries.some(({ id }) => id === item.chart.id) ? 'Add this song to the connected room before going live.' : '');
        updatePreview();
    }

    function renderPlaylist() {
        const list = $('presenterPlaylist');
        const focused = document.activeElement;
        const key = list.contains(focused) ? focused.dataset.playlistFocus : '';
        list.replaceChildren(...playlist.map((item, index) => {
            const row = document.createElement('div');
            row.className = 'playlist-row';
            const title = item.chart.title || 'Untitled song';
            const type = ({deck:item.chart.format,scripture:'Scripture',announcement:'Announcement',image:'Photo',video:'Video'})[item.chart.kind] || 'Song';
            const add = (text, label, name, handler, disabled = false) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'btn btn-ghost btn-sm';
                button.textContent = text;
                button.setAttribute('aria-label', label);
                button.dataset.playlistFocus = item.id + name;
                button.disabled = disabled;
                button.onclick = handler;
                row.append(button);
                return button;
            };
            const choose = add(`${index + 1}. ${title} · ${type}`, `Preview ${title}`, 'choose', () => choosePlaylistItem(item));
            choose.dataset.playlistId = item.id;
            function move(offset) {
                const reordered = [...playlist];
                [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
                savePlaylist(reordered);
            }
            add('↑', `Move ${title} up`, 'up', () => move(-1), index === 0);
            add('↓', `Move ${title} down`, 'down', () => move(1), index === playlist.length - 1);
            add('×', `Remove ${title} from playlist`, 'remove', () => {
                if (savePlaylist(playlist.filter(({ id }) => id !== item.id))) {
                    if (playlistCursor === item.id) playlistCursor = null;
                    updatePreview();
                }
            });
            rundown.bind(row,item,index);
            return row;
        }));
        rundown.tick();
        sendStage();
        if (key) {
            const replacement = [...list.querySelectorAll('button')].find((button) =>
                button.dataset.playlistFocus === key && !button.disabled);
            (replacement || $('playlistAdd')).focus({ preventScroll: true });
        }
    }

    $('playlistAdd').onclick = () => {
        if (!song || !slides.length) return;
        const item = { id: crypto.randomUUID(), chart: song };
        if (!savePlaylist([...playlist, item])) return;
        playlistCursor = item.id;
        fromPlaylist = true;
        updatePreview();
        playlistStatus('Added to the playlist on this laptop.');
    };
    initPlans(() => playlist.map(item => ({
        ...item,
        design: item.id === playlistCursor && item.chart.id === song?.id && fromPlaylist
            ? currentDesign() : 'design' in item ? item.design : designFor(item.chart.id)
    })), (items, start, theme) => {
        if (!savePlaylist(items)) return false;
        if (theme !== undefined && !themes.restore(theme)) status('Could not restore the saved theme. Check device storage.');
        rundown.reset(start);
        playlistCursor = null;
        updatePreview();
        return true;
    }, playlistStatus, themes.current);

    function stepPlaylist(offset) {
        const index = playlist.findIndex(({ id }) => id === playlistCursor);
        const item = playlist[index + offset];
        if (item) return choosePlaylistItem(item);
    }
    $('playlistPrevious').onclick = () => stepPlaylist(-1);
    $('playlistNext').onclick = () => stepPlaylist(1);
    renderPlaylist();

    initDecks(cue => {
        chooseServiceCue(cue);
        $('presenterChartTitle').scrollIntoView({block:'nearest'});
        status('Document ready. Check the slides before going live or adding to your playlist.');
    });
    initProjectMedia(cue => {
        chooseServiceCue(cue);
        $('presenterChartTitle').scrollIntoView({block:'nearest'});
        status('Media selected. Choose Go live or add it to your playlist.');
    });
    $('addPassage').onclick = () => {
        $('scripturePanel').open = true;
        $('bibleReference').focus();
    };
    $('addNotice').onclick = () => {
        const editing = $('serviceType').value !== 'announcement' || editingCue;
        if (editing && $('serviceText').value.trim() && $('serviceText').value !== editingCue?.text &&
            !confirm('Start a new announcement and discard the current slide draft?')) return;
        if (editing) clearServiceEditor();
        $('scripturePanel').open = true;
        $('serviceType').value = 'announcement';
        $('serviceTitle').focus();
        $('serviceEditor').scrollIntoView({block:'nearest'});
    };
    function showServiceStatus(message) {
        $('serviceStatus').textContent = message;
    }

    function persistServiceCues(cues) {
        try {
            localStorage.setItem(SERVICE_CUE_KEY, JSON.stringify(cues));
        } catch {
            showServiceStatus('Browser storage is full or unavailable. Your changes weren’t saved.');
            return false;
        }
        serviceCues = cues;
        renderServiceCues();
        return true;
    }

    function renderServiceCues() {
        $('serviceCueList').replaceChildren(...serviceCues.map((cue) => {
            const row = document.createElement('div');
            row.className = 'service-cue-row';
            const action = (label, handler, style = 'btn-ghost') => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = `btn btn-sm ${style}`;
                button.textContent = label;
                button.addEventListener('click', handler);
                row.append(button);
            };
            action(cue.title, () => chooseServiceCue(cue));
            action('Edit', () => {
                editingCue = cue;
                $('serviceType').value = cue.kind;
                $('serviceTitle').value = cue.title;
                $('serviceText').value = cue.text;
                $('serviceTitle').focus();
            });
            action('Delete', () => {
                if (!confirm(`Delete the saved slide “${cue.title}”?`)) return;
                if (persistServiceCues(serviceCues.filter(({ id }) => id !== cue.id))) {
                    if (editingCue?.id === cue.id) clearServiceEditor();
                    showServiceStatus('Saved slide deleted.');
                }
            }, 'btn-danger');
            return row;
        }));
    }

    function clearServiceEditor() {
        editingCue = null;
        $('serviceEditor').reset();
    }

    $('newServiceCue').addEventListener('click', () => {
        clearServiceEditor();
        showServiceStatus('');
        $('serviceTitle').focus();
    });
    $('serviceEditor').addEventListener('submit', (event) => {
        event.preventDefault();
        const title = $('serviceTitle').value.trim();
        const text = $('serviceText').value.trim();
        const kind = $('serviceType').value;
        if (!title || !text) return showServiceStatus('Provide a title and slide text.');
        const cue = { id: editingCue?.id || `service-${crypto.randomUUID()}`, kind, title, text };
        if (kind === 'scripture' && editingCue?.translation && editingCue.text === text) cue.translation = editingCue.translation;
        const exists = serviceCues.some(({ id }) => id === cue.id);
        const changed = exists ? serviceCues.map((item) => item.id === cue.id ? cue : item) : [...serviceCues, cue];
        if (!persistServiceCues(changed)) return;
        editingCue = cue;
        chooseServiceCue(cue);
        showServiceStatus('Saved. Choose a slide and select Go live.');
    });
    const translationSelect = $('bibleTranslation');
    let bibleTranslations = [];
    function updateTranslationControls() {
        const edition = bibleTranslations.find(({ id }) => id === translationSelect.value);
        $('tagalogBibleCredit').classList.toggle('hidden', translationSelect.value !== 'tglulb');
        $('bibleRemoveTranslation').classList.toggle('hidden', !edition?.custom);
        try { localStorage.setItem('worsync_bible_translation', translationSelect.value); } catch {}
    }

    async function renderBibleTranslations(preferred = translationSelect.value) {
        bibleTranslations = await listBibleTranslations();
        translationSelect.replaceChildren(...bibleTranslations.map(({ id, name }) => {
            const option = document.createElement('option');
            option.value = id;
            option.textContent = name;
            return option;
        }));
        translationSelect.value = bibleTranslations.some(({ id }) => id === preferred) ? preferred : 'web';
        updateTranslationControls();
    }

    let preferredTranslation;
    try { preferredTranslation = localStorage.getItem('worsync_bible_translation'); } catch {}
    renderBibleTranslations(preferredTranslation);
    translationSelect.addEventListener('change', updateTranslationControls);

    $('bibleImportForm').addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = $('bibleImportButton');
        button.disabled = true;
        showServiceStatus('Reading Bible file…');
        try {
            const id = await importBibleTranslation($('bibleImportName').value, $('bibleImportFile').files[0]);
            await renderBibleTranslations(id);
            $('bibleImportForm').reset();
            showServiceStatus('Translation saved on this laptop. Enter a reference to look up a passage.');
        } catch (error) {
            showServiceStatus(error.message || 'Could not import the Bible file.');
        } finally {
            button.disabled = false;
        }
    });

    $('bibleRemoveTranslation').addEventListener('click', async () => {
        const edition = bibleTranslations.find(({ id, custom }) => custom && id === translationSelect.value);
        if (!edition || !confirm(`Remove “${edition.name}” from this laptop?`)) return;
        try {
            await removeBibleTranslation(edition.id);
            await renderBibleTranslations('web');
            showServiceStatus('Imported translation removed.');
        } catch {
            showServiceStatus('Could not remove the translation.');
        }
    });

    $('bibleSearch').addEventListener('submit', async (event) => {
        event.preventDefault();
        const lookup = $('bibleLookup');
        lookup.disabled = true;
        showServiceStatus('Looking up passage…');
        try {
            const passage = await lookupPassage($('bibleReference').value, translationSelect.value);
            const existing = $('serviceText').value.trim();
            if (existing && existing !== passage.text && !confirm('Replace the current slide draft with this passage?')) {
                showServiceStatus('Kept the current draft.');
                return;
            }
            editingCue = passage;
            $('serviceType').value = 'scripture';
            $('serviceTitle').value = passage.title;
            $('serviceText').value = passage.text;
            showServiceStatus('Passage loaded. Review it, then save and preview.');
        } catch (error) {
            showServiceStatus(error.message || 'Could not load Bible text.');
        } finally {
            lookup.disabled = false;
        }
    });
    $('returnToRoomCue').addEventListener('click', () => {
        live = null;
        sendOutput();
        followRoom();
    });
    renderServiceCues();

    function stopRoomConnection() {
        lan.stop();
        receiver.reset();
        clearTimeout(roomRetry);
        clearTimeout(syncWarning);
        syncWarning = null;
        monitor.open = false;
        closeRoster();
        showCue(null);
        roomDiscovery?.setRoom(null, null, null);
        ++roomGeneration;
        chartReads.clear();
        ++songRequest;
        if (unsubscribe) unsubscribe();
        unsubscribe = null;
        roomRef = null;
        connected = false;
        syncing = false;
        hostBusy = false;
        controlsRoom = false;
        viewerUid = null;
        followRequest = '';
        songListSignature = '';
    }

    function disconnect(message) {
        stopRoomConnection();
        offlinePlayback = false;
        if (libraryDialog.open) libraryDialog.close();
        room = null;
        if (!song?.kind) {
            song = null;
            slides = [];
        }
        entries = [];
        if (!live?.chart?.kind) live = null;
        renderSongs();
        renderSlides();
        sendOutput();
        status(message);
    }

    async function openSavedSet(continueShowing = false) {
        if (!savedSet) return;
        const showing = continueShowing && live && (live.chart.kind || savedSet.songs.some((entry) => entry.id === live.songId)) ? live : null;
        stopRoomConnection();
        offlinePlayback = true;
        connected = true;
        controlsRoom = true;
        room = { ...(showing ? room : savedSet.room) };
        entries = savedSet.songs;
        if (!showing) {
            live = null;
            blackout = false;
        }
        const entry = entries.find(({ id }) => id === (showing?.songId || room.currentSongId)) || entries[0];
        if (showing?.chart.kind) chooseServiceCue(showing.chart);
        else await chooseSong(entry, showing?.section);
        if (showing) {
            const index = slides.findIndex(slide => slide.uid === showing.uid);
            if (index >= 0) selected = index;
        }
        status(`Offline playback · ${savedSet.roomCode}. Projector only; phones aren’t synced.`);
        sendOutput();
        updatePreview();
    }

    $('saveOfflineSet').addEventListener('click', async () => {
        if (!roomRef || !connected || offlinePlayback || saving || !entries.length) return;
        const generation = roomGeneration;
        const roomCode = roomRef.id;
        const { currentSongId, activeSection, transposeOffset, songBpm } = room;
        saving = true;
        updatePreview();
        status('Saving setlist and charts for offline playback…');
        try {
            const songs = await Promise.all(entries.map(loadChart));
            if (generation !== roomGeneration) return;
            const data = {
                roomCode,
                room: { currentSongId, activeSection, transposeOffset, songBpm },
                songs: songs.map(({ id, title, key, bpm, text }) => ({ id, title, key, bpm, text }))
            };
            localStorage.setItem(SAVED_SET_KEY, JSON.stringify(data));
            savedSet = data;
            status(`Saved ${songs.length} charts for offline playback in this browser.`);
        } catch {
            if (generation === roomGeneration) status('Could not save the complete set. Check the songs and available browser storage, then try again.');
        } finally {
            saving = false;
            updatePreview();
        }
    });
    $('openOfflineSet').addEventListener('click', () => openSavedSet());
    window.addEventListener('offline', () => {
        $('presenterConnectButton').disabled = true;
        $('presenterHostButton').disabled = true;
        if (roomRef && savedSet?.roomCode === roomRef.id) openSavedSet(true);
        else if (!offlinePlayback) status('Offline. Connect again when online or open a saved set.');
    });
    window.addEventListener('online', () => {
        $('presenterConnectButton').disabled = false;
        $('presenterHostButton').disabled = false;
    });

    async function connect(host = false) {
        if (lan.active()) return status('Stop local sharing before connecting to a cloud room.');
        const roomCode = $('presenterRoomCode').value.trim().toUpperCase();
        if (!ROOM_CODE_RE.test(roomCode)) return status('Enter a valid WorSync room code.');
        if (!navigator.onLine) return status('Offline. Open a saved set to run the projector.');
        disconnect(host ? `Opening room ${roomCode}…` : `Connecting to ${roomCode}…`);
        const generation = roomGeneration;
        try {
            await startCloud();
        } catch {
            if (generation === roomGeneration) status('Could not connect to WorSync. Try again or open a saved set.');
            return;
        }
        if (generation !== roomGeneration) return;
        if (!auth.currentUser) {
            $('presenterConnectButton').disabled = true;
            try {
                await firebaseAuth.signInAnonymously(auth);
            } catch {
                status('Could not start a guest session. Sign in to WorSync and try again.');
                return;
            } finally {
                $('presenterConnectButton').disabled = false;
            }
        }
        if (generation !== roomGeneration) return;
        const uid = auth.currentUser?.uid;
        const ref = firestore.doc(db, 'jamRooms', roomCode);
        if (host) {
            try {
                const hosted = await openHostedRoom(firestore.runTransaction, db, ref, uid);
                if (generation !== roomGeneration) return;
                if (!hosted) return status('That room code is already in use. Choose another code.');
            } catch (error) {
                if (generation === roomGeneration) status(`Could not host room: ${error.message}`);
                return;
            }
        }
        viewerUid = uid;
        roomRef = ref;
        let retries = 0;
        const listen = () => firestore.onSnapshot(ref, { includeMetadataChanges: true }, (snapshot) => {
            if (generation !== roomGeneration) return;
            if (snapshot.metadata.fromCache) {
                receiver.reset('Waiting for sync. Enable again when connected.');
                connected = false;
                updatePreview();
                status('Waiting for live room sync. The projector keeps its last slide.');
                syncWarning ??= setTimeout(() => status('Sync delayed. Check your connection. The projector keeps its last slide.'), 8000);
                return;
            }
            clearTimeout(syncWarning);
            syncWarning = null;
            retries = 0;
            const data = snapshot.data();
            if (!data || ['ended', 'deleting'].includes(data.status)) return disconnect('This room is closed or unavailable.');
            if (auth.currentUser?.uid !== uid) return disconnect('Your WorSync session changed. Connect again to continue.');
            controlsRoom = data.hostUid === uid;
            if (!controlsRoom) monitor.open = false;
            roomDiscovery?.setRoom(controlsRoom ? roomCode : null, controlsRoom ? uid : null, data);
            if (!room) {
                rememberRoom(uid, roomCode, data);
                const url = new URL(location.href);
                url.searchParams.set('room', roomCode);
                history.replaceState(null, '', url);
            }
            connected = true;
            room = data;
            if (!controlsRoom || auth.currentUser.isAnonymous) receiver.reset();
            else if (!snapshot.metadata.hasPendingWrites) receiver.receive(data.presenterRemote);
            showCue(data);
            const embedded = Array.isArray(data.setlistSongs) ? data.setlistSongs : [];
            const ids = roomIds(data);
            const signature = JSON.stringify([ids, embedded]);
            if (signature !== songListSignature) {
                songListSignature = signature;
                const byId = new Map(embedded.map((entry) => [entry.id, entry]));
                entries = ids.map((id) => byId.get(id) || { id });
                const previousLive = live;
                refreshChart(live?.chart);
                refreshChart(song);
                if (live && previousLive !== live && (syncing || !data.currentSongId)) sendOutput();
                renderSongs();
                if (!entries.some((entry) => entry.id === song?.id)) {
                    if (!data.currentSongId && entries.length) chooseSong(entries[0]);
                    else if (!entries.length && !data.currentSongId) {
                        ++songRequest;
                        song = null;
                        slides = [];
                        renderSlides();
                    }
                }
            }
            updatePreview();
            if (!syncing) {
                status(entries.length ? `Connected to ${roomCode} · ${controlsRoom ? 'Host controls' : 'Following room host'}`
                    : `Connected to ${roomCode}. Add songs to its setlist in WorSync.`);
                followRoom();
            }
        }, error => {
            if (generation !== roomGeneration) return;
            if (!['unavailable', 'deadline-exceeded', 'aborted', 'internal', 'resource-exhausted'].includes(error.code))
                return disconnect('Live room access was lost. Connect again to retry.');
            receiver.reset();
            connected = false;
            updatePreview();
            status('Room interrupted. Reconnecting…');
            roomRetry = setTimeout(() => {
                if (generation === roomGeneration) unsubscribe = listen();
            }, 1000 * 2 ** Math.min(retries++, 5));
        });
        unsubscribe = listen();
    }

    $('takeLive').addEventListener('click', takeLive);
    async function takeLive() {
        const slide = slides[selected];
        if (!slide || !song) return;
        if (song.kind) {
            if (isMedia(song)) {
                const target = song;
                try { await getAsset(target.kind === 'deck' ? slide.mediaId : target.mediaId); }
                catch { return status('This device is missing the saved media. Choose the file again.'); }
                if (target !== song || slide !== slides[selected]) return;
            }
            blackout = false;
            projectSelected(slide, true);
            showServiceStatus(showingLogo || heldFrame ? 'Cue selected. Release Logo or Freeze to show it.' : 'On projector.');
            return;
        }
        const localPlaylist = fromPlaylist && !connected && !roomRef;
        if ((!connected && !localPlaylist) || syncing || hostBusy) return;
        if (connected && !offlinePlayback && fromPlaylist && !entries.some(({ id }) => id === song.id)) return;
        const { id, bpm } = song;
        const playlistSong = fromPlaylist;
        const generation = roomGeneration;
        const ref = roomRef;
        if (offlinePlayback || localPlaylist) {
            if (room && room.currentSongId !== id) {
                room.currentSongId = id;
                const initial = room.initial?.currentSongId === id ? room.initial : null;
                room.transposeOffset = initial?.transposeOffset || 0;
                room.songBpm = initial?.songBpm || bpm;
                delete room.initial;
            }
            if (room) room.activeSection = slide.section;
            blackout = false;
            projectSelected(slide, true);
            status(lan.active() ? `Local Wi-Fi · ${slide.section} shared with phones.` : `Offline playback · ${slide.section} selected. Phones aren’t synced.`);
            return;
        }
        const sameSection = room.currentSongId === id && room.activeSection === slide.section;
        if (!controlsRoom && !sameSection) return;
        blackout = false;
        projectSelected(slide, true);
        if (sameSection) return;

        syncing = true;
        updatePreview();
        status('Sending the live song and section to phones…');
        try {
            await firestore.runTransaction(db, async (transaction) => {
                const snapshot = await transaction.get(ref);
                const current = snapshot.data();
                if (!current || current.hostUid !== auth.currentUser?.uid ||
                    ['ended', 'deleting'].includes(current.status)) throw new Error('Room is unavailable');
                const ids = current.setlist || current.setlistSongs?.map((entry) => entry.id) || [];
                if (playlistSong && !ids.includes(id)) throw new Error('Song is no longer in the room setlist');
                const fields = { activeSection: slide.section, updatedAt: Date.now() };
                if (current.currentSongId !== id) {
                    fields.currentSongId = id;
                    fields.transposeOffset = 0;
                    fields.songBpm = Math.min(300, Math.max(30, Number(bpm) || 120));
                }
                transaction.update(ref, fields);
            });
            if (generation === roomGeneration) status(`Live · ${slide.section} synced to phones`);
        } catch {
            if (generation === roomGeneration) status('The projector is live, but phones could not sync. Reconnect and take the slide live again.');
        } finally {
            if (generation === roomGeneration) {
                syncing = false;
                updatePreview();
            }
        }
    }

    if ('serviceWorker' in navigator && 'caches' in window) {
        const checkOfflineShell = async () => {
            const [script, page] = await Promise.all([caches.match(import.meta.url), caches.match('/presenter.html')]);
            offlineShellReady = !!script && !!page;
            updatePreview();
        };
        navigator.serviceWorker.addEventListener('controllerchange', () => checkOfflineShell().catch(() => {}));
        navigator.serviceWorker.ready.then(checkOfflineShell).catch(() => {});
    }

    $('presenterConnectButton').disabled = !navigator.onLine;
    $('presenterHostButton').disabled = !navigator.onLine;
    $('presenterHostButton').onclick = async () => {
        const input = $('presenterRoomCode');
        const button = $('presenterHostButton');
        if (!input.value.trim()) input.value = crypto.randomUUID().slice(0, 8).toUpperCase();
        button.disabled = true;
        try {
            await connect(true);
        } finally {
            button.disabled = !navigator.onLine;
        }
    };
    $('roomConnect').addEventListener('submit', (event) => { event.preventDefault(); connect(); });
    showStudioMode();
    const existing = params.get('room');
    if (existing) $('presenterRoomCode').value = existing;
    if (!navigator.onLine) {
        if (savedSet) openSavedSet();
        else status('Offline. Save a room set while online before using Presenter offline.');
    } else if (existing) {
        connect();
    }
    updatePreview();
}

const output = params.get('output');
if (/^[0-9a-f-]{36}$/i.test(output || '')) bootProjector(output);
else {
    if ('serviceWorker' in navigator && navigator.onLine) navigator.serviceWorker.register('./sw.js').catch(() => {});
    bootPresenter();
    initPresenterUpdates();
}
