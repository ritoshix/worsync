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
