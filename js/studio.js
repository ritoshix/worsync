import { initPixabay } from './pixabay.js';
import { convertPastedChart } from './chart-import.js';
import { readSongKey } from './chart-music.js';

const $ = id => document.getElementById(id);
const mediaCache = 'worsync-studio-media';
const designKey = id => 'worsync_design_' + id;
function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
}
export const designFor = id => read(designKey(id), null);

export async function decorate(frame, lyrics, design, mode, blank) {
    lyrics.removeAttribute('style');
    if (design && mode !== 'drummer') {
        const size = parseFloat(getComputedStyle(lyrics).fontSize);
        const chart = mode === 'chords';
        Object.assign(lyrics.style, {
            fontFamily: chart ? 'monospace' : design.font, color: design.color,
            textAlign: chart ? 'left' : design.align, width: '100%',
            fontSize: size * design.size / 100 + 'px',
            textShadow: +design.shadow ? '0 2px ' + design.shadow + 'px black' : 'none',
            webkitTextStroke: design.outline / 40 + 'em black', paintOrder: 'stroke fill'
        });
        for (let i = 0; !blank && i < 20 && (frame.scrollHeight > frame.clientHeight + 1 || lyrics.scrollWidth > lyrics.clientWidth + 1); i++)
            lyrics.style.fontSize = parseFloat(lyrics.style.fontSize) * .93 + 'px';
    }
    const key = blank ? '' : design?.media || '';
    const previous = frame.querySelector('.slide-media');
    const adjust = node => {
        node.style.opacity = design.opacity / 100;
        node.style.filter = 'brightness(' + design.brightness + '%)';
    };
    if (previous && frame.dataset.media === key) return adjust(previous);
    if (previous) { URL.revokeObjectURL(previous.src); previous.remove(); }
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
        frame.prepend(node);
    } catch {
        if (frame.id === 'designPreview') $('designNote').textContent = 'Media unavailable. Choose the file again.';
    }
}

export function initStudio({ current, preview, repaint, upload, slides, isAdmin }) {
    const form = $('chartForm'), fields = form.elements;
    const note = $('chartNote');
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
        note.textContent = converted.capo ? 'Check the sounding key for capo ' + converted.capo : 'Check the key and chord spacing before saving.';
    };
    $('breakChart').onclick = () => {
        const area = fields.text;
        area.setRangeText('\n\n', area.selectionStart, area.selectionStart, 'end');
        area.focus();
        proof();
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

    const design = $('designForm'), message = $('designNote');
    const templates = new Map(read('worsync_templates', []));
    let target, media;
    const draft = () => ({ ...Object.fromEntries(new FormData(design)), media });
    const refresh = () => preview(draft());
    function fill(value) {
        design.reset();
        for (const key of ['font','align','color','size','shadow','outline','brightness','opacity'])
            if (value?.[key] != null) design.elements[key].value = value[key];
        media = value?.media || '';
        refresh();
    }
    function options() {
        $('templateList').replaceChildren(new Option('Choose a template',''), ...Array.from(templates.keys(), name => new Option(name,name)));
    }
    $('designSlide').onclick = () => {
        target = current()?.id;
        options();
        message.textContent = target ? 'Saved on this device for the selected song or cue. Go live to project.' : 'Select a song or cue to apply a design. You can save a template now.';
        $('designDialog').showModal();
        fill(designFor(target));
    };
    design.oninput = event => { if (event.target.name) refresh(); };
    const cancelSearch = initPixabay(storeMedia);
    $('templateList').onchange = event => { cancelSearch(); if (templates.has(event.target.value)) fill(templates.get(event.target.value)); };
    $('clearMedia').onclick = () => { cancelSearch(); media = ''; $('designFile').value = ''; refresh(); };
    $('designFile').onchange = async event => {
        cancelSearch();
        const file = event.target.files[0];
        if (!file) return;
        if (!['image/jpeg','image/png','video/webm','video/mp4'].includes(file.type)) return message.textContent = 'Choose JPG, PNG, WebM or MP4.';
        await storeMedia(file, () => event.target.files[0] === file);
    };
    async function storeMedia(file, valid) {
        const id = crypto.randomUUID();
        const submit = design.querySelector('button:not([type])');
        submit.disabled = $('saveTemplate').disabled = true;
        try {
            const cache = await caches.open(mediaCache);
            await cache.put('/studio-media/' + id, new Response(file));
            if (!valid()) return cache.delete('/studio-media/' + id);
            media = id;
            message.textContent = 'Stored locally. Videos loop without audio.';
            refresh();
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
        if (!target || target !== current()?.id) return message.textContent = 'Select a song or cue and reopen Slide design.';
        try { localStorage.setItem(designKey(target), JSON.stringify(draft())); }
        catch { return message.textContent = 'Unable to save design.'; }
        $('designDialog').close();
        repaint();
    };
    $('designDialog').onclose = () => decorate($('designPreview'), $('designText'), null, 'lyrics', true);
}
