import { readSongKey } from './chart-music.js';
const IMPORT_CHORD = /^[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|omit|no|m|M|Δ|°|ø|[+−-]|[#b]?\d)|\((?:[#b]?\d+)(?:,[#b]?\d+)*\))*(?:\/[A-G][#b]?)?$/;
const IMPORT_SECTION = /^(intro|verse|pre[- ]?chorus|chorus|refrain|bridge|instrumental|interlude|breakdown|solo|tag|turnaround|outro|ending)(?:[\s-]*\d+|\s+[A-Z]|\s*\(\d+\))?(?:\s*[x×]\d+)?$/i;

const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, ' ').trim();

export function duplicateChart(song, library) {
    const title = normalize(song.title), artist = normalize(song.artist);
    return !!title && !!artist && library.some(entry => entry && normalize(entry.title) === title && normalize(entry.artist) === artist);
}

// Suggest a tonic only when a chart returns to its opening chord.
// This is a hint, never a replacement for an explicit key or a capo adjustment.
function suggestKey(chords) {
    const roots = chords.map(chord => /^([A-G][#b]?)(min|m(?!aj))?/.exec(chord))
        .filter(Boolean).map(m => m[1] + (m[2] ? 'm' : ''));
    if (roots.length < 3 || roots[0] !== roots.at(-1) || new Set(roots).size < 2) return null;
    return readSongKey(roots[0], true);
}

function expandTabs(line) {
    let col = 0;
    return line.replace(/[^\t]+|\t/g, part => {
        const text = part === '\t' ? ' '.repeat(4 - col % 4) : part;
        col += text.length;
        return text;
    });
}

export function convertPastedChart(input) {
    const metadata = {};
    const chart = [], chords = [];
    let inHeader = true;
    let capo = '';
    const normalizeChord = (value) => value.replaceAll('♯', '#').replaceAll('♭', 'b');

    const lines = input.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
    for (const [i, original] of lines.entries()) {
        const line = original.replace(/\[\/?tab\]/gi, '').replace(/\u00a0/g, ' ')
            .replace(/^\s*\{(title|artist|key|tempo|capo):\s*([^{}]+)\}\s*$/i, '$1: $2');
        const trimmed = line.trim();

        if (inHeader) {
            const field = /^(title|song|artist|by|original key|key|tempo|bpm|capo)\s*[:=]\s*(.*)$/i.exec(trimmed);
            const webTitle = /^(.+?)\s+chords(?:\s+by\s+(.+))?$/i.exec(trimmed);
            const webArtist = metadata.title && /^by\s+(.+)$/i.exec(trimmed);
            const credit = !metadata.title && /^(.+?)\s+[-–—]\s+(.+)$/.exec(trimmed);
            if (credit && !field && !webTitle && !/^[>\[<]/.test(trimmed) &&
                !IMPORT_SECTION.test(trimmed) && !credit.slice(1).every(value => IMPORT_CHORD.test(value)) &&
                /^(?:key:|bpm:|tempo:|\[?(?:verse|intro|chorus)\b)/i.test(lines.slice(i+1).find(v => v.trim())?.trim() || '')) {
                metadata.title = credit[1];
                metadata.artist = credit[2];
                continue;
            }
            if (field) {
                const [, label, value] = field;
                switch (label.toLowerCase()) {
                    case 'title': case 'song': metadata.title = value; break;
                    case 'artist': case 'by': metadata.artist = value; break;
                    case 'original key': case 'key': metadata.key = readSongKey(value, true); break;
                    case 'tempo': case 'bpm': {
                        const tempo = /^(\d{2,3})\s*(?:bpm)?$/i.exec(value);
                        if (tempo && Number(tempo[1]) >= 30 && Number(tempo[1]) <= 300) metadata.bpm = Number(tempo[1]);
                        break;
                    }
                    case 'capo': capo = value; break;
                }
                continue;
            }
            if (webTitle) {
                metadata.title = webTitle[1];
                if (webTitle[2]) metadata.artist = webTitle[2];
                continue;
            }
            if (webArtist) {
                metadata.artist = webArtist[1];
                continue;
            }
            if (trimmed) inHeader = false;
        }

        const shorthand = /^\[?(V|CH|PC|BR)\s*(\d+)\]?:?$/i.exec(trimmed);
        if (shorthand) {
            const names = { V:'Verse', CH:'Chorus', PC:'Pre-Chorus', BR:'Bridge' };
            chart.push('[' + names[shorthand[1].toUpperCase()] + ' ' + shorthand[2] + ']');
            continue;
        }
        const heading = trimmed.replace(/:$/, '').trim();
        if (IMPORT_SECTION.test(heading)) {
            chart.push(`[${heading}]`);
            continue;
        }

        const tagged = line.replace(/\[ch\]([^\[\]]+)\[\/ch\]|\[([^\[\]]+)\]/gi, (tag, ug, bracket) => {
            const value = normalizeChord((ug || bracket).trim());
            return IMPORT_CHORD.test(value) ? '<' + value + '>' : tag;
        });
        const row = tagged.replace(/^\s*>/, '').replace(/<([^<>]+)>/g, (tag, value) =>
            IMPORT_CHORD.test(normalizeChord(value)) ? value : tag);
        const aligned = expandTabs(normalizeChord(row));
        const tokens = aligned.trim().split(/[\s|]+/).filter(Boolean);
        const valid = tokens.filter(token => IMPORT_CHORD.test(token));
        if (valid.length && tokens.every(token => IMPORT_CHORD.test(token) || /^(?:\(?[x×]\d+\)?|N\.?C\.?|[-–%]+)$/i.test(token))) {
            chords.push(...valid);
            chart.push((trimmed.startsWith('>') ? '>' : '> ') + aligned);
        } else {
            chart.push(tagged.replace(/<([^<>]+)>/g, (tag, value) => {
                const chord = normalizeChord(value);
                if (!IMPORT_CHORD.test(chord)) return tag;
                chords.push(chord);
                return '<' + chord + '>';
            }));
        }
    }

    while (chart.length && !chart[0].trim()) chart.shift();
    while (chart.length && !chart.at(-1).trim()) chart.pop();
    const suggestedKey = !metadata.key && !capo ? suggestKey(chords) : null;
    return { ...metadata, suggestedKey, capo, text: chart.join('\n') };
}

export function importDraft(raw) {
    if (raw.length > 40000 || raw.includes('\0')) throw Error('Use plain text up to 40,000 characters.');
    if (!raw.trim() || /^https?:\/\/\S+$/i.test(raw.trim())) throw Error('Paste the chart text, not a link.');
    const song = convertPastedChart(raw);
    if (!song.text.trim() || song.text.length > 30000) throw Error('Include chords or lyrics up to 30,000 converted characters.');
    return song;
}

export function sectionLinks(text) {
    return Array.from(text.matchAll(/^[ \t]*\[([^\]\n]+)\][ \t]*$/gm), match =>
        ({name: match[1].trim(), start: match.index, end: match.index + match[0].length}));
}

export const chartSources = [
    {name:'Genius', prefix:'https://genius.com/search?q='},
    {name:'ArkJuander', prefix:'https://www.google.com/search?q=site%3Aarkjuander.com%20'},
    {name:'WorshipChords', prefix:'https://www.google.com/search?q=site%3Aworshipchords.com%20'},
    {name:'Ultimate Guitar', prefix:'https://www.ultimate-guitar.com/search.php?search_type=title&value='}
];

export function initChartImport({panel, fields, heading, duplicate, visible}) {
    const original = heading.textContent;
    const mobile = window.worsyncMobile;
    panel.innerHTML = `
        <summary>Import a chord sheet</summary>
        <label for="chartQuery">Song title or artist</label>
        <div class="chart-actions">
            <input id="chartQuery" class="field" type="search" placeholder="Find a song" maxlength="200">
            <a id="chartSearch" class="btn btn-ghost btn-sm" target="_blank" rel="noopener noreferrer">${mobile ? 'Search' : 'Search ↗'}</a>
        </div>
        <div class="chart-sources" role="group" aria-label="Search source"></div>
        <p class="chart-help">${mobile?.browseCharts ? 'Copy a chart you can share and tap the floating Import button.' : 'Copy a chart you can share and return here to import.'} Import reads copied text. ArkJuander and WorshipChords use Google site search.</p>
        <div class="chart-actions">
            <button id="chartImport" class="btn btn-primary btn-sm" type="button">Import</button>
            <button id="chartFileButton" class="btn btn-ghost btn-sm" type="button">Open TXT</button>
            <input type="file" hidden id="chartFile" accept=".txt,text/plain">
        </div>
        <label for="songImportText">Or paste text here before tapping Import</label>
        <textarea id="songImportText" class="field" rows="5" wrap="off" spellcheck="false" placeholder="Title: …&#10;Artist: …&#10;Key: …&#10;[Verse 1]"></textarea>
        <p class="chart-help" role="alert"></p>`;
    const get = id => panel.querySelector('#' + id);
    const query = get('chartQuery'), search = get('chartSearch'), input = get('songImportText');
    const error = panel.querySelector('[role=alert]');
    const status = document.createElement('p');
    status.id = 'songImportStatus';
    status.className = 'chart-help';
    status.setAttribute('role','status');
    panel.after(status);
    const chips = document.createElement('div');
    chips.className = 'chart-sections';
    fields.text.before(chips);
    fields.text.wrap = 'off';
    fields.text.spellcheck = false;
    const render = () => {
        chips.replaceChildren();
        const links = sectionLinks(fields.text.value);
        if (links.length) {
            const count = document.createElement('span');
            count.textContent = links.length + (links.length === 1 ? ' section' : ' sections');
            chips.append(count);
        }
        const seen = new Map();
        for (const {name, start, end} of links) {
            const button = document.createElement('button');
            button.type = 'button';
            const occurrence = (seen.get(name) || 0) + 1;
            seen.set(name, occurrence);
            button.textContent = occurrence === 1 ? name : name + ' · ' + occurrence;
            button.onclick = () => {
                chips.querySelector('[aria-current]')?.removeAttribute('aria-current');
                button.setAttribute('aria-current', 'true');
                fields.text.focus();
                fields.text.setSelectionRange(start, end);
                const line = fields.text.value.slice(0, start).split('\n').length - 1;
                fields.text.scrollTop = line * parseFloat(getComputedStyle(fields.text).lineHeight);
                fields.text.scrollLeft = 0;
            };
            chips.append(button);
        }
    };
    fields.text.addEventListener('input', () => { revision++; render(); });
    let index = chartSources.length - 1;
    const tabs = chartSources.map(({name}, i) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.textContent = name;
        tab.onclick = () => { index = i; updateSearch(); };
        panel.querySelector('.chart-sources').append(tab);
        return tab;
    });
    function updateSearch() {
        search.href = chartSources[index].prefix + encodeURIComponent(query.value.trim());
        tabs.forEach((tab,i) => tab.setAttribute('aria-pressed', i === index));
    }
    search.onclick = async event => {
        error.textContent = '';
        if (!query.value.trim()) {
            event.preventDefault();
            query.focus();
            error.textContent = 'Enter a song title or artist to search.';
            return;
        }
        updateSearch();
        if (!mobile) return;
        event.preventDefault();
        query.blur();
        try {
            if (!mobile.browseCharts) return await mobile.openSongSearch(search.href);
            const request = ++revision;
            const result = await mobile.browseCharts({query:query.value.trim(), index, sources:chartSources});
            if (!visible() || request !== revision) return;
            query.value = result.query;
            if (Number.isInteger(result.index) && chartSources[result.index]) index = result.index;
            updateSearch();
            if (result.action === 'browser') await mobile.openSongSearch(search.href);
            if (result.action === 'paste') input.focus();
            if (result.action === 'import') read(clipboardText);
        }
        catch { error.textContent = 'Search unavailable. Try again online or paste your chart below.'; }
    };
    query.oninput = updateSearch;
    updateSearch();
    query.onkeydown = event => {
        if (event.key === 'Enter') { event.preventDefault(); search.click(); }
    };
    let revision = 0;
    function review(raw) {
        error.textContent = '';
        let song;
        try { song = importDraft(raw); }
        catch (e) { error.textContent = e.message; return; }
        const replacing = fields.text.value.trim() && fields.text.value !== song.text;
        if (replacing && !confirm('Replace the current chart and its song details?')) return;
        // The editor now holds the draft. Never reuse a previous import on the next tap.
        input.value = '';
        const notes = ['Review before saving to the shared library.'];
        const key = song.key || song.suggestedKey;
        for (const [name, value] of Object.entries({title:song.title, artist:song.artist, key, bpm:song.bpm})) {
            const field = fields[name];
            if (replacing || !field.value.trim() || field.value === field.defaultValue) field.value = value ?? field.defaultValue;
        }
        fields.text.value = song.text;
        fields.text.dispatchEvent(new Event('input'));
        if (!fields.key.value) notes.push('Enter the original key.');
        if (song.suggestedKey && fields.key.value === song.suggestedKey) notes.push('Estimated key ' + song.suggestedKey + '. Check it.');
        if (song.capo) notes.push('Source capo ' + song.capo + '. Verify the sounding key.');
        if (duplicate?.()) notes.push('Possible duplicate in the library.');
        status.textContent = notes.join(' ');
        heading.textContent = 'Check the song';
        panel.open = false;
        panel.closest('.sheet,dialog').scrollTop = 0;
    }
    input.oninput = () => { revision++; error.textContent = ''; };
    async function read(load) {
        const current = ++revision;
        error.textContent = '';
        try {
            const raw = await load();
            if (current === revision && visible()) review(raw);
        } catch (e) {
            if (current === revision) error.textContent = e.message;
        }
    }
    async function clipboardText() {
        let raw;
        try {
            raw = mobile ? await mobile.readChartText() : await navigator.clipboard.readText();
        } catch {
            throw Error('Clipboard unavailable. Paste the chart above and tap Import.');
        }
        if (!raw?.trim()) throw Error('Copy the chart text first or paste it above.');
        if (!raw.trim().includes('\n') && !/^https?:/i.test(raw.trim())) {
            throw Error('No multiline chart detected. To import a single line, paste it above.');
        }
        return raw;
    }
    get('chartImport').onclick = () => read(() => input.value.trim() ? input.value : clipboardText());
    const file = get('chartFile');
    get('chartFileButton').onclick = () => file.click();
    file.onchange = () => {
        const selected = file.files[0];
        file.value = '';
        if (selected) read(async () => {
            if (!/\.txt$/i.test(selected.name) || selected.size > 160000) throw Error('Choose a TXT file up to 160 KB.');
            return selected.text();
        });
    };
    return {
        cancelPending() { revision++; },
        restore() {
            render();
            panel.open = Boolean(input.value);
            if (fields.text.value) heading.textContent = 'Check the song';
        },
        open(value) {
            query.value = value || fields.title.value;
            updateSearch();
            panel.open = true;
            query.focus();
        },
        reset() {
            revision++;
            heading.textContent = original;
            panel.open = false;
            input.value = query.value = status.textContent = error.textContent = '';
            updateSearch();
            render();
        }
    };
}
