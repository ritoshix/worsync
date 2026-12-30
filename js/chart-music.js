export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT  = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const MAJOR_FLAT_PCS = new Set([1, 3, 5, 8, 10]);      // Db Eb F Ab Bb
const MINOR_FLAT_PCS = new Set([0, 2, 3, 5, 7, 10]);   // Cm Dm Ebm Fm Gm Bbm
const mod12 = (n) => ((n % 12) + 12) % 12;
const noteIndex = (n) => { const i = SHARP.indexOf(n); return i !== -1 ? i : FLAT.indexOf(n); };

function readSongKey(raw, strict = false) {
    const key = String(raw ?? '').trim().replaceAll('♯', '#').replaceAll('♭', 'b');
    const match = (strict ? /^([A-G])([#b]?)(m?)$/i : /^([A-Ga-g])([#bB]?)(m?)/).exec(key);
    if (!match) return null;
    const root = match[1].toUpperCase() + match[2].toLowerCase();
    return noteIndex(root) === -1 ? null : root + match[3].toLowerCase();
}

function normalizeKey(raw) {
    return readSongKey(raw) || 'C';
}

function parseKey(key) {
    const m = /^([A-G][#b]?)(m?)/.exec(normalizeKey(key));
    return { root: m[1], minor: m[2] === 'm' };
}

const semitoneOf = (key) => noteIndex(parseKey(key).root);

function keyUsesFlats(keyName) {
    const { root, minor } = parseKey(keyName);
    const pc = noteIndex(root);
    return minor ? MINOR_FLAT_PCS.has(pc) : MAJOR_FLAT_PCS.has(pc);
}

function shiftedKeyName(key, shift) {
    if (mod12(shift) === 0) return normalizeKey(key);
    const { root, minor } = parseKey(key);
    const pc = mod12(noteIndex(root) + shift);
    const flats = minor ? MINOR_FLAT_PCS.has(pc) : MAJOR_FLAT_PCS.has(pc);
    return (flats ? FLAT : SHARP)[pc] + (minor ? 'm' : '');
}

const CHORD_RE = /^([A-G][#b]?)([^\s\/]*)(?:\/([A-G][#b]?))?$/;

// Transposes the root AND the bass note of slash chords (C/E -> D/F#), keeps any suffix (m7b5, sus4, #9 ...)
function transposeChordToken(tok, shift, flats) {
    const m = CHORD_RE.exec(tok);
    if (!m) return tok;
    const rootIdx = noteIndex(m[1]);
    if (rootIdx === -1) return tok;
    const names = flats ? FLAT : SHARP;
    let out = names[mod12(rootIdx + shift)] + m[2];
    if (m[3]) {
        const bassIdx = noteIndex(m[3]);
        out += '/' + (bassIdx === -1 ? m[3] : names[mod12(bassIdx + shift)]);
    }
    return out;
}

// Transposes a ">" chord line and keeps chords lined up over the lyrics
function transposeChordLine(line, shift, flats) {
    return line.replace(/([^\s|]+)([ \t]*)/g, (full, tok, sp) => {
        const t = transposeChordToken(tok, shift, flats);
        if (t === tok) return full;
        const diff = t.length - tok.length;
        let spaces = sp;
        if (sp.length) {
            spaces = diff > 0 ? sp.slice(0, Math.max(1, sp.length - diff)) : sp + ' '.repeat(-diff);
        }
        return t + spaces;
    });
}

function renderLyricLine(line, shift, flats) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('>')) {
        const raw = trimmed.slice(1);
        const body = shift ? transposeChordLine(raw, shift, flats) : raw;
        return `<span class="chord-line">${esc(body)}</span>`;
    }
    let out = '', last = 0, m;
    const re = /<([^<>]+)>/g;
    while ((m = re.exec(line))) {
        out += esc(line.slice(last, m.index));
        const chords = shift ? m[1].replace(/\S+/g, (t) => transposeChordToken(t, shift, flats)) : m[1];
        out += `<span class="chord-line font-bold">${esc(chords)}</span>`;
        last = re.lastIndex;
    }
    return out + esc(line.slice(last));
}

export { SHARP, mod12, readSongKey, normalizeKey, semitoneOf, keyUsesFlats, shiftedKeyName, transposeChordLine, transposeChordToken, renderLyricLine };

// Keep a standalone chord row and its line break together so vocalists
// can collapse the row without changing the stored chart or section IDs.
export function renderChartBody(text, shift, flats) {
    return text.split('\n').map((line, index, lines) => {
        const html = renderLyricLine(line, shift, flats);
        const end = index === lines.length - 1 ? '' : '\n';
        return line.trimStart().startsWith('>')
            ? '<span class="chord-row">' + html + end + '</span>'
            : html + end;
    }).join('');
}
