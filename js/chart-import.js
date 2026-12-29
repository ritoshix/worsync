import { readSongKey } from './chart-music.js';
const IMPORT_CHORD = /^[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|omit|no|m|M|Δ|°|ø|[+−-]|[#b]?\d+)|\((?:[#b]?\d+)(?:,[#b]?\d+)*\))*(?:\/[A-G][#b]?)?$/;
const IMPORT_SECTION = /^(intro|verse|pre[- ]?chorus|chorus|refrain|bridge|instrumental|interlude|breakdown|solo|tag|turnaround|outro|ending)(?:[\s-]+[A-Z0-9]+|\s*\(\d+\)|\s+x\d+)?$/i;

export function convertPastedChart(input) {
    const metadata = {};
    const chart = [];
    let inHeader = true;
    let capo = '';
    const normalizeChord = (value) => value.replaceAll('♯', '#').replaceAll('♭', 'b');

    for (const original of input.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')) {
        const line = original.replace(/\[\/?tab\]/gi, '');
        const trimmed = line.trim();

        if (inHeader) {
            const field = /^(title|song|artist|by|original key|key|tempo|bpm|capo)\s*[:=]\s*(.*)$/i.exec(trimmed);
            const webTitle = /^(.+?)\s+chords(?:\s+by\s+(.+))?$/i.exec(trimmed);
            const webArtist = metadata.title && /^by\s+(.+)$/i.exec(trimmed);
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

        const heading = trimmed.replace(/:$/, '').trim();
        if (IMPORT_SECTION.test(heading)) {
            chart.push(`[${heading}]`);
            continue;
        }

        const untagged = line.replace(/\[ch\]([^\[\]]+)\[\/ch\]/gi, (_, chord) => normalizeChord(chord));
        const chordTokens = untagged.trim().split(/[\s|]+/).filter(Boolean);
        if (!trimmed.startsWith('>') && chordTokens.some((token) => IMPORT_CHORD.test(normalizeChord(token))) &&
            chordTokens.every((token) => IMPORT_CHORD.test(normalizeChord(token)) || /^\(?[x×]\d+\)?$/i.test(token))) {
            chart.push('> ' + normalizeChord(untagged));
        } else {
            chart.push(line.replace(/\[ch\]([^\[\]]+)\[\/ch\]/gi, (tag, chord) => {
                const value = normalizeChord(chord.trim());
                return IMPORT_CHORD.test(value) ? `<${value}>` : tag;
            }));
        }
    }

    while (chart.length && !chart[0].trim()) chart.shift();
    while (chart.length && !chart.at(-1).trim()) chart.pop();
    return { ...metadata, capo, text: chart.join('\n') };
}
