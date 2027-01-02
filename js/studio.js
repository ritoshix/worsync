import { slideTemplates } from './service-theme.js?v=1.7.6';
import { initMediaLibrary, mediaCache, mediaResponse } from './media-library.js?v=1.7.6';
import { initPixabay } from './pixabay.js';
import { convertPastedChart, initChartImport } from './chart-import.js?v=1.7.6';
import { readSongKey } from './chart-music.js';

const $ = id => document.getElementById(id);

const designKey = id => 'worsync_design_' + id;
function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
}
export const designSlideKey = slide => JSON.stringify([slide?.uid, slide?.section]);
export function resolveDesign(saved, slide) {
    if (!saved) return null;
    const { overrides, notes, scopedOnly, ...base } = saved;
    const custom = overrides?.[designSlideKey(slide)];
    if (scopedOnly && !custom) return null;
    return { ...base, ...custom };
}

export const designFor = id => read(designKey(id), null);

// Follow the playback clock so a stalled or restarted video stays in sync.
function animateLoop(video) {
    function tick() {
        if (!video.isConnected) return;
        const duration = video.duration;
        const fade = Math.min(Number(video.dataset.fade), duration / 4);
        const edge = Math.min(video.currentTime, duration - video.currentTime);
        const level = fade > 0 && Number.isFinite(duration) ? Math.max(0, Math.min(1, edge / fade)) : 1;
        video.style.opacity = video.dataset.opacity * level * level * (3 - 2 * level);
        if (!video.paused) video.animation = requestAnimationFrame(tick);
    }
    video.onplaying = () => {
        cancelAnimationFrame(video.animation);
        tick();
    };
}

function fitText(frame, lyrics, design, mode) {
    // Only measure visible text. The animated backdrop extends well beyond the frame.
    const style = getComputedStyle(frame);
    const width = frame.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
    let height = frame.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (width <= 0 || height <= 0) return;
    if (mode === 'lower') height = height * .33 - (frame.querySelector('.projector-caption')?.offsetHeight || 0);
    const scale = mode === 'lower' ? .054 : mode === 'chords' ? .045 : mode === 'service' ? .066 : .078;
    const requested = (mode === 'lower' ? width : Math.min(width, height * 16 / 9)) * scale * Number(design.size || 100) / 100;
    if (mode === 'service') height = height * .93 - (frame.querySelector('.projector-caption')?.offsetHeight || 0);
    function fits(size) {
        lyrics.style.fontSize = size + 'px';
        return lyrics.offsetHeight <= height + 1 && lyrics.scrollWidth <= width + 1;
    }
    if (fits(requested)) return;
    let low = 1, high = requested;
    while (high - low > .25) {
        const mid = (low + high) / 2;
        if (fits(mid)) low = mid;
        else high = mid;
    }
    lyrics.style.fontSize = low + 'px';
}

export async function decorate(frame, lyrics, design, mode, blank) {
    lyrics.removeAttribute('style');
    frame.style.alignContent = ['lyrics', 'service'].includes(mode) ? design?.vertical || '' : '';
    frame.classList.toggle('gold-rays', !!design?.gold && frame.dataset.keyed !== 'true');
    frame.classList.toggle('styled-slide', !!design && mode !== 'drummer' && mode !== 'countdown');
    if (design && mode !== 'drummer' && mode !== 'countdown') {
        const chart = mode === 'chords';
        Object.assign(lyrics.style, {
            fontFamily: chart ? 'monospace' : design.font, color: design.color,
            lineHeight: chart ? '' : String((design.spacing || 122) / 100),
            fontWeight: chart ? '' : design.weight || '750',
            textAlign: chart ? 'left' : design.align, width: '100%',
            textShadow: +design.shadow ? '0 2px ' + design.shadow + 'px black' : 'none',
            webkitTextStroke: design.outline / 40 + 'em black', paintOrder: 'stroke fill'
        });
        if (!chart) {
            Object.assign(lyrics.style, {
                fontStyle: design.italic ? 'italic' : '',
                textDecoration: design.underline ? 'underline' : '',
                letterSpacing: (design.tracking || 0) / 100 + 'em',
                textTransform: design.casing || 'none'
            });
            if (+design.glow) lyrics.style.textShadow = '0 0 ' + design.glow + 'px currentColor' +
                (+design.shadow ? ', ' + lyrics.style.textShadow : '');
            if (+design.backAlpha && lyrics.textContent) {
                const line = document.createElement('span');
                line.className = 'lyric-band';
                line.style.backgroundColor = design.backColor + Math.round(design.backAlpha * 255 / 100).toString(16).padStart(2, '0');
                line.textContent = lyrics.textContent;
                lyrics.replaceChildren(line);
            }
        }
        if (!blank) fitText(frame, lyrics, design, mode);
    }
    const key = blank ? '' : design?.media || '';
    const previous = frame.querySelector('.slide-media');
    const adjust = node => {
        node.dataset.opacity = design.opacity / 100;
        node.dataset.fade = design.fade ?? '0.65';
        if (node.tagName !== 'VIDEO' || node.paused) node.style.opacity = node.dataset.opacity;
        node.style.filter = 'brightness(' + design.brightness + '%)';
    };
    if (previous && frame.dataset.media === key) return adjust(previous);
    if (previous) {
        if (previous.tagName === 'VIDEO') previous.pause();
        URL.revokeObjectURL(previous.src);
        previous.remove();
    }
    frame.dataset.media = key;
    if (!key) return;
    try {
        const cache = await caches.open(mediaCache);
        const saved = await cache.match('/studio-media/' + key);
        const blob = await saved.blob();
        if (frame.dataset.media !== key || frame.querySelector('.slide-media')) return;
        const video = blob.type.startsWith('video/');
        const node = document.createElement(video ? 'video' : 'img');
        node.className = 'slide-media';
        node.setAttribute('aria-hidden','true');
        if (video) node.muted = node.autoplay = node.loop = node.playsInline = true;
        node.onerror = () => {
            URL.revokeObjectURL(node.src);
            node.remove();
            if (frame.id === 'designPreview') $('designNote').textContent = 'Unsupported media. Choose another file.';
        };
        node.src = URL.createObjectURL(blob);
        adjust(node);
        if (video) {
            animateLoop(node);
            if (frame.dataset.frozen === 'true') node.autoplay = false;
        }
        frame.prepend(node);
    } catch {
        if (frame.id === 'designPreview') $('designNote').textContent = 'Media unavailable. Choose the file again.';
    }
}

export function initStudio({ presentation, current, preview, repaint, upload, slides, isAdmin, designFor }) {
    const form = $('chartForm'), fields = form.elements;
    const note = $('chartNote');
    const importer = initChartImport({
        panel: $('songImportPanel'), fields, heading: $('chartHeading'),
        visible: () => $('chartDialog').open
    });
    let source;
    function proof() {
        $('chartProof').replaceChildren(...slides(fields.text.value).map(slide => {
            const pre = document.createElement('pre');
            pre.textContent = slide.section + '\n' + slide.raw.join('\n');
            return pre;
        }));
    }
    function populate(chart) {
        for (const key of ['title','artist','key','bpm','text'])
            if (chart[key] != null) fields[key].value = chart[key];
        proof();
    }
    async function edit(chart) {
        source = chart;
        form.reset();
        populate(chart || {});
        importer.reset();
        $('songImportPanel').classList.toggle('hidden', Boolean(chart));
        note.textContent = '';
        $('saveChart').textContent = chart ? 'Save as new song' : 'Save to cloud library';
        $('replaceChart').classList.add('hidden');
        $('chartDialog').showModal();
        if (chart && await isAdmin() && source === chart) $('replaceChart').classList.remove('hidden');
    }
    $('newChart').onclick = () => edit(null);
    $('editChart').onclick = () => edit(current());
    fields.text.oninput = proof;
    $('convertChart').onclick = () => {
        const converted = convertPastedChart(fields.text.value);
        populate(converted);
        fields.text.dispatchEvent(new Event('input'));
        if (converted.suggestedKey && !fields.key.value.trim()) {
            fields.key.value = converted.suggestedKey;
            note.textContent = 'Estimated key ' + converted.suggestedKey + '. Verify before saving.';
            return;
        }
        note.textContent = converted.capo ? 'Check the sounding key for capo ' + converted.capo : 'Check the key and chord spacing before saving.';
    };
    $('breakChart').onclick = () => {
        const area = fields.text;
        area.setRangeText('\n\n', area.selectionStart, area.selectionStart, 'end');
        area.focus();
        area.dispatchEvent(new Event('input'));
    };
    form.onsubmit = async event => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(form));
        data.title = data.title.trim();
        data.artist = data.artist.trim();
        data.key = readSongKey(data.key, true);
        data.bpm = Number(data.bpm);
        if (!data.title || !data.artist || !data.key || !slides(data.text).length)
            return note.textContent = 'Enter title, artist, a valid key and chart content.';
        const replace = event.submitter === $('replaceChart');
        if (replace && !confirm('Update the shared library original? Existing setlist copies keep their current charts.')) return;
        $('replaceChart').disabled = $('saveChart').disabled = true;
        note.textContent = 'Saving…';
        try {
            await upload(data, replace ? source : null);
            $('chartDialog').close();
        } catch (error) { note.textContent = error.message; }
        finally { $('replaceChart').disabled = $('saveChart').disabled = false; }
    };

    const design = $('designForm'), message = $('designNote'), dialog = $('designDialog');
    const templates = new Map(read('worsync_templates', []));
    let target, deck, index, base, overrides, notes, working, media, scopedOnly;
    const controls = [];
    const slideKey = () => designSlideKey(deck[index]);
    const draft = () => ({ ...working, ...Object.fromEntries(new FormData(design)), media });
    const refresh = () => {
        for (const key of ['size', 'spacing', 'tracking', 'backAlpha'])
            $(key + 'Value').textContent = design.elements[key].value + '%';
        for (const [button, active] of controls) button.setAttribute('aria-pressed', String(active()));
        library.highlight();
        preview(draft(), deck[index], target);
    };
    function fill(value) {
        design.reset();
        working = { align: 'center', vertical: 'center', casing: 'none', italic: false, underline: false, gold: false, ...value };
        for (const field of design.elements)
            if (field.name && working[field.name] != null) field.value = working[field.name];
        media = working.media || '';
        refresh();
    }
    function change(patch) {
        Object.assign(working, patch);
        if ($('editScope').value === 'one' && deck.length) {
            overrides[slideKey()] = { ...overrides[slideKey()], ...patch };
        } else {
            scopedOnly = false;
            Object.assign(base, patch);
            for (const entry of Object.values(overrides))
                for (const key of Object.keys(patch)) delete entry[key];
        }
        refresh();
    }
    function tool(group, label, title, active, action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.title = title;
        button.setAttribute('aria-label', title);
        button.onclick = action;
        $(group).append(button);
        controls.push([button, active]);
        return button;
    }
    function choices(group, key, options) {
        for (const [value, label, title] of options) {
            const button = tool(group, label, title, () => working[key] === value, () => change({ [key]: value }));
            if (key === 'align') button.style.textAlign = value;
        }
    }
    choices('horizontal', 'align', [['left','☰','Align left'],['center','☰','Center text'],['right','☰','Align right']]);
    choices('vertical', 'vertical', [['start','↑','Align top'],['center','↕','Align middle'],['end','↓','Align bottom']]);
    choices('typeCase', 'casing', [['uppercase','ABC','Uppercase'],['capitalize','Abc','Capitalize words'],['none','Aa','Original case'],['lowercase','abc','Lowercase']]);
    tool('typeStyle','U','Underline', () => working.underline, () => change({ underline: !working.underline }));
    tool('typeStyle','B','Bold', () => +design.elements.weight.value >= 700, () => {
        const field = design.elements.weight;
        field.value = +field.value >= 700 ? '400' : '750';
        change({ weight: field.value });
    });
    tool('typeStyle','I','Italic', () => working.italic, () => change({ italic: !working.italic }));
    for (const hex of ['ffffff','000000','cbd5e1','fff59d','ffda27','ff9c20','fa5252','4ade80','00d4bf','24cff9','4395ff','9955ff','fb76ba']) {
        const color = '#' + hex;
        const button = tool('swatches', '', color, () => design.elements.color.value === color, () => {
            design.elements.color.value = color;
            change({ color });
        });
        button.style.background = color;
    }
    const library = initMediaLibrary(id => {
        cancelSearch();
        $('designFile').value = '';
        media = id;
        change({ media, gold: false });
        message.textContent = target ? 'Previewing saved media. Save to apply.' : 'Choose a song or save a template to keep this design.';
    }, () => media);
    function panel(id) {
        if (id === 'libraryTools') library.open();
        else library.close();
        dialog.querySelector('.edit-inspector').scrollTop = 0;
        for (const button of dialog.querySelectorAll('[data-panel]')) {
            const active = button.dataset.panel === id;
            button.setAttribute('aria-pressed', String(active));
            $(button.dataset.panel).hidden = !active;
        }
    }
    for (const button of dialog.querySelectorAll('[data-panel]')) button.onclick = () => panel(button.dataset.panel);
    for (const button of dialog.querySelectorAll('[data-dismiss]')) button.onclick = () => dialog.close();
    $('browseMedia').onclick = () => {
        if ($('designSlide').disabled) return $(current()?.kind === 'video' ? 'addVideo' : 'addPhoto').click();
        $('designSlide').click();
        panel('libraryTools');
    };
    $('findMedia').onclick = () => {
        panel('mediaTools');
        $('pixPanel').open = true;
    };
    $('openMedia').onclick = () => panel('mediaTools');
    $('toggleTemplates').onclick = () => {
        const box = $('templateTools');
        box.hidden = !box.hidden;
        $('toggleTemplates').setAttribute('aria-expanded', String(!box.hidden));
    };
    function options() {
        $('templateList').replaceChildren(new Option('Choose a template',''),
            ...Object.keys(slideTemplates).map(name => new Option(name,'preset:'+name)), ...Array.from(templates.keys(), name => new Option(name,name)));
    }
    function showSlide(i) {
        cancelSearch();
        $('designFile').value = '';
        index = i;
        $('editPosition').textContent = deck.length ? (i + 1) + ' of ' + deck.length : 'Sample';
        $('editSection').style.setProperty('--tag', 'hsl(' + (140 + i * 83) % 360 + ' 65% 57%)');
        $('editSection').textContent = deck[i]?.section || 'Slide design';
        $('editPrev').disabled = i <= 0;
        $('editNext').disabled = i >= deck.length - 1;
        $('editNotes').disabled = !deck.length;
        $('editNotes').value = notes[slideKey()] || '';
        for (const [j, row] of Array.from($('editSlides').children).entries())
            row.setAttribute('aria-pressed', String(i === j));
        $('editSlides').children[i]?.scrollIntoView({ block: 'nearest' });
        fill({ ...base, ...overrides[slideKey()] });
    }
    function buildDeck() {
        const state = presentation();
        deck = state.slides;
        $('editSlides').replaceChildren(...deck.map((slide, i) => {
            const button = document.createElement('button');
            button.textContent = (i + 1) + '. ' + slide.section;
            button.title = slide.text || 'Instrumental';
            button.style.setProperty('--tag', 'hsl(' + (140 + i * 83) % 360 + ' 65% 57%)');
            button.onclick = () => showSlide(i);
            return button;
        }));
        $('editArrange').disabled = !deck.length;
        $('editScope').disabled = !deck.length;
        showSlide(state.selected || 0);
    }
    $('editArrange').onclick = () => {
        if (!target || current() !== target) return message.textContent = 'Song changed. Reopen Slide design.';
        $('slideOrganizer').addEventListener('close', () => {
            if (current() === target) buildDeck();
        }, { once: true });
        $('organizeSlides').click();
    };
    $('editPrev').onclick = () => showSlide(index - 1);
    $('editNext').onclick = () => showSlide(index + 1);
    $('editNotes').oninput = event => { notes[slideKey()] = event.target.value; };
    $('designSlide').onclick = () => {
        target = current();
        const saved = designFor(target?.id);
        const { overrides: custom = {}, notes: savedNotes = {}, scopedOnly: scoped, ...defaults } = saved || {};
        scopedOnly = !saved || !!scoped;
        design.reset();
        base = { ...Object.fromEntries(new FormData(design)), align: 'center', ...defaults };
        overrides = structuredClone(custom);
        notes = { ...savedNotes };
        $('designHeading').textContent = target?.title || 'Slide design';
        $('editArtist').textContent = target?.artist || '';
        $('editKey').textContent = target?.key ? 'Key ' + target.key : '';
        $('editScope').value = 'all';
        $('templateTools').hidden = true;
        $('toggleTemplates').setAttribute('aria-expanded', 'false');
        $('pixPanel').open = false;
        panel('styleTools');
        options();
        message.textContent = target ? 'Save on this device, then go live to project changes.' : 'Select a song to apply a design, or save a template.';
        dialog.showModal();
        buildDeck();
    };
    new ResizeObserver(() => { if (dialog.open && deck) refresh(); }).observe($('designPreview'));
    dialog.oninput = event => {
        const field = event.target;
        if (field.form === design && field.name) change({ [field.name]: field.value });
    };
    const cancelSearch = initPixabay(storeMedia);
    $('templateList').onchange = event => {
        cancelSearch();
        const template = templates.get(event.target.value) || slideTemplates[event.target.value.slice(7)];
        if (template) {
            fill(template);
            change(draft());
            $('toggleTemplates').click();
        }
    };
    function backdrop(gold) {
        cancelSearch();
        media = '';
        $('designFile').value = '';
        change({ media, gold });
    }
    $('clearMedia').onclick = () => backdrop(false);
    $('goldRays').onclick = () => backdrop(true);
    $('designFile').onchange = async event => {
        cancelSearch();
        const file = event.target.files[0];
        if (!file) return;
        if (!['image/jpeg','image/png','video/webm','video/mp4'].includes(file.type)) return message.textContent = 'Choose JPG, PNG, WebM or MP4.';
        await storeMedia(file, () => event.target.files[0] === file);
    };
    async function storeMedia(file, valid, hit) {
        const id = crypto.randomUUID();
        const submit = $('applyDesign');
        const destination = slideKey();
        submit.disabled = $('saveTemplate').disabled = true;
        try {
            const cache = await caches.open(mediaCache);
            await cache.put('/studio-media/' + id, mediaResponse(file, hit));
            if (!dialog.open || destination !== slideKey() || !valid()) return cache.delete('/studio-media/' + id);
            media = id;
            message.textContent = 'Saved in Media on this device. Videos loop without audio.';
            if (!$('libraryTools').hidden) library.open();
            change({ media, gold: false });
        } catch { message.textContent = 'Could not store this file. Check available disk space.'; }
        finally { submit.disabled = $('saveTemplate').disabled = false; }
    };
    $('saveTemplate').onclick = () => {
        const name = $('templateName').value.trim();
        if (!name) return message.textContent = 'Enter a template name.';
        templates.set(name, draft());
        try {
            localStorage.setItem('worsync_templates', JSON.stringify([...templates]));
            options();
            message.textContent = 'Template saved on this device.';
        } catch { message.textContent = 'Unable to save template on this device.'; }
    };
    design.onsubmit = event => {
        cancelSearch();
        event.preventDefault();
        if (!target || target !== current()) return message.textContent = 'Select a song or cue and reopen Slide design.';
        try { localStorage.setItem(designKey(target.id), JSON.stringify({ ...base, scopedOnly, overrides, notes })); }
        catch { return message.textContent = 'Unable to save design.'; }
        $('designDialog').close();
        repaint();
    };
    dialog.onclose = () => {
        library.close();
        cancelSearch();
        $('designFile').value = '';
        decorate($('designPreview'), $('designText'), null, 'lyrics', true);
    };
}
