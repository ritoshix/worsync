const EDITIONS = [
    { id: 'web', name: 'World English Bible', label: 'WEB', path: './bible/engwebp-2026-12-08.txt' },
    { id: 'tglulb', name: 'Tagalog Unlocked Literal Bible', label: 'Tagalog ULB', path: './bible/tglulb-2026-12-08.txt' }
];
const IMPORT_CACHE = 'worsync-bible-imports';
const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const BIBLE_CACHE = 'worsync-bible-web';
const BOOKS = {
    GEN:'Genesis', EXO:'Exodus', LEV:'Leviticus', NUM:'Numbers', DEU:'Deuteronomy',
    JOS:'Joshua', JDG:'Judges', RUT:'Ruth', '1SA':'1 Samuel', '2SA':'2 Samuel',
    '1KI':'1 Kings', '2KI':'2 Kings', '1CH':'1 Chronicles', '2CH':'2 Chronicles',
    EZR:'Ezra', NEH:'Nehemiah', EST:'Esther', JOB:'Job', PSA:'Psalms', PRO:'Proverbs',
    ECC:'Ecclesiastes', SOL:'Song of Solomon', ISA:'Isaiah', JER:'Jeremiah',
    LAM:'Lamentations', EZE:'Ezekiel', DAN:'Daniel', HOS:'Hosea', JOE:'Joel', AMO:'Amos',
    OBA:'Obadiah', JON:'Jonah', MIC:'Micah', NAH:'Nahum', HAB:'Habakkuk',
    ZEP:'Zephaniah', HAG:'Haggai', ZEC:'Zechariah', MAL:'Malachi', MAT:'Matthew',
    MAR:'Mark', LUK:'Luke', JOH:'John', ACT:'Acts', ROM:'Romans',
    '1CO':'1 Corinthians', '2CO':'2 Corinthians', GAL:'Galatians', EPH:'Ephesians',
    PHI:'Philippians', COL:'Colossians', '1TH':'1 Thessalonians', '2TH':'2 Thessalonians',
    '1TI':'1 Timothy', '2TI':'2 Timothy', TIT:'Titus', PHM:'Philemon', HEB:'Hebrews',
    JAM:'James', '1PE':'1 Peter', '2PE':'2 Peter', '1JO':'1 John', '2JO':'2 John',
    '3JO':'3 John', JUD:'Jude', REV:'Revelation'
};
// Book names supplied with the Tagalog ULB source edition.
const TAGALOG_BOOKS = {
    'GEN': 'Genesis', 'EXO': 'Exodo', 'LEV': 'Levitico', 'NUM': 'Mga Bilang',
    'DEU': 'Deuteronomio', 'JOS': 'Joshua', 'JDG': 'Mga Hukom', 'RUT': 'Ruth',
    '1SA': '1 Samuel', '2SA': '2 Samuel', '1KI': '1 Mga Hari', '2KI': '2 Mga Hari',
    '1CH': '1 Mga Cronica', '2CH': '2 Mga Cronica', 'EZR': 'Ezra', 'NEH': 'Nehemias',
    'EST': 'Ester', 'JOB': 'Job', 'PSA': 'Mga Awit', 'PRO': 'Mga Kawikaan',
    'ECC': 'Ang Mangangaral', 'SOL': 'Awit Ni Solomon', 'ISA': 'Isaias', 'JER': 'Jeremias',
    'LAM': 'Mga Panaghoy', 'EZE': 'Ezekiel', 'DAN': 'Daniel', 'HOS': 'Hosea',
    'JOE': 'Joel', 'AMO': 'Amos', 'OBA': 'Obadias', 'JON': 'Jonas',
    'MIC': 'Mikas', 'NAH': 'Nahum', 'HAB': 'Habakuk', 'ZEP': 'Zefanias',
    'HAG': 'Hagai', 'ZEC': 'Zacarias', 'MAL': 'Malakias', 'MAT': 'Mateo',
    'MAR': 'Marcos', 'LUK': 'Lucas', 'JOH': 'Juan', 'ACT': 'Mga Gawa',
    'ROM': 'Mga Taga-Roma', '1CO': '1 Corinto', '2CO': '2 Corinto', 'GAL': 'Mga Taga-Galacia',
    'EPH': 'Mga Taga-Efeso', 'PHI': 'Mga Taga-Filipos', 'COL': 'Mga Taga-Colosas', '1TH': '1 Tesalonica',
    '2TH': '2 Tesalonica', '1TI': '1 Timoteo', '2TI': '2 Timoteo', 'TIT': 'Tito',
    'PHM': 'Filemon', 'HEB': 'Mga Hebreo', 'JAM': 'Santiago', '1PE': '1 Pedro',
    '2PE': '2 Pedro', '1JO': '1 Juan', '2JO': '2 Juan', '3JO': '3 Juan',
    'JUD': 'Judas', 'REV': 'Pahayag',
};
const compact = (name) => name.toLowerCase().replace(/[\s.]/g, '');
const bookCodes = new Map([
    ...Object.entries(BOOKS).flatMap(([code, name]) => [[compact(code), code], [compact(name), code]]),
    ...Object.entries(TAGALOG_BOOKS).map(([code, name]) => [compact(name), code]),
    ['psalm', 'PSA'], ['ps', 'PSA'], ['songofsongs', 'SOL'], ['mt', 'MAT'],
    ['mk', 'MAR'], ['lk', 'LUK'], ['jn', 'JOH'], ['rev', 'REV'],
    ['jhn', 'JOH'], ['mrk', 'MAR'], ['ezk', 'EZE'], ['jol', 'JOE'], ['nam', 'NAH'], ['php', 'PHI'],
    ['jas', 'JAM'], ['sng', 'SOL'], ['1jn', '1JO'], ['2jn', '2JO'], ['3jn', '3JO'],
    ['juan', 'JOH'], ['1juan', '1JO'], ['2juan', '2JO'], ['3juan', '3JO'],
    ['mgaawit', 'PSA'], ['awit', 'PSA'], ['mateo', 'MAT'], ['marcos', 'MAR'],
    ['lucas', 'LUK'], ['lukas', 'LUK'], ['mgagawa', 'ACT'], ['roma', 'ROM'], ['mgatagaroma', 'ROM'],
    ['1corinto', '1CO'], ['2corinto', '2CO'], ['exodo', 'EXO'], ['eksodo', 'EXO'],
    ['levitico', 'LEV'], ['mganumero', 'NUM'], ['deuteronomio', 'DEU'],
    ['josue', 'JOS'], ['mgahukom', 'JDG'], ['mgakawikaan', 'PRO'], ['kawikaan', 'PRO'],
    ['isaias', 'ISA'], ['jeremias', 'JER'], ['ezekiel', 'EZE'], ['pahayag', 'REV'],
    ['filipos', 'PHI'], ['efeso', 'EPH'], ['galacia', 'GAL'], ['hebreo', 'HEB']
]);
const indexes = new Map();

function addVerse(chapters, book, chapter, verse, text) {
    if (!book || !Number.isInteger(chapter) || !Number.isInteger(verse) || chapter < 1 || verse < 1 || !text) return;
    const key = `${book}:${chapter}`;
    if (!chapters.has(key)) chapters.set(key, new Map());
    chapters.get(key).set(verse, text);
}

export function indexBible(source) {
    const chapters = new Map();
    for (const line of source.split('\n')) {
        const entry = /^(.+?)\s+(\d+):(\d+)\s+(.+)$/.exec(line.trim());
        if (!entry) continue;
        const [, name, chapter, verse, text] = entry;
        addVerse(chapters, bookCodes.get(compact(name)), Number(chapter), Number(verse), text);
    }
    return chapters;
}

export function findPassage(index, reference, names = BOOKS) {
    const parts = /^(.*?\D)\s*(\d+)(?:\s*:\s*(\d+)(?:\s*[-–—]\s*(\d+))?)?$/.exec(reference.trim());
    if (!parts) throw new Error('Enter a reference such as John 3:16 or Psalm 23.');
    const [, name, chapterInput, firstInput, lastInput] = parts;
    const code = bookCodes.get(compact(name));
    if (!code) throw new Error('Use the full book name, such as 1 Corinthians or John.');
    const chapter = Number(chapterInput);
    const verses = index.get(`${code}:${chapter}`);
    if (!verses?.size) throw new Error('That chapter wasn’t found.');
    const first = Number(firstInput), last = Number(lastInput || firstInput);
    if (firstInput && (!verses.has(first) || !verses.has(last) || last < first)) {
        throw new Error('Check the verse number or range.');
    }
    const text = [...verses].sort(([a], [b]) => a - b)
        .filter(([verse]) => !firstInput || (verse >= first && verse <= last))
        .map(([, verse]) => verse).join('\n\n');
    const verseLabel = firstInput ? `:${first}${last !== first ? `–${last}` : ''}` : '';
    return { title: `${names[code] || BOOKS[code]} ${chapter}${verseLabel}`, text };
}

async function importStore() {
    if (!('caches' in window)) throw new Error('Bible imports require browser storage.');
    return caches.open(IMPORT_CACHE);
}

export async function listBibleTranslations() {
    let imported = [];
    try {
        const cache = await importStore();
        imported = (await cache.keys()).map((request) => {
            const url = new URL(request.url);
            const name = url.searchParams.get('name');
            return { id: url.pathname.split('/').at(-1), name, label: name, path: request.url, custom: true };
        }).filter(({ name }) => name);
    } catch {}
    return [...EDITIONS, ...imported];
}

function indexXml(source) {
    if (/<!\s*(?:doctype|entity)/i.test(source)) throw new Error('Import an XML export without a document type declaration.');
    const document = new DOMParser().parseFromString(source, 'application/xml');
    if (document.querySelector('parsererror')) throw new Error('That Bible XML file could not be read.');
    const root = document.documentElement;
    const zefania = root.localName.toLowerCase() === 'xmlbible';
    const opensong = root.localName.toLowerCase() === 'bible';
    if (!zefania && !opensong) throw new Error('Use a Zefania or OpenSong Bible XML export.');

    const directChildren = (node, tag) => [...node.children].filter((item) => item.localName.toLowerCase() === tag);
    const chapters = new Map();
    const canonical = Object.keys(BOOKS);
    for (const book of directChildren(root, zefania ? 'biblebook' : 'b')) {
        const name = book.getAttribute(zefania ? 'bname' : 'n') || book.getAttribute('bsname') || '';
        const code = bookCodes.get(compact(name)) || (zefania ? canonical[Number(book.getAttribute('bnumber')) - 1] : null);
        for (const chapter of directChildren(book, zefania ? 'chapter' : 'c')) {
            const chapterNumber = Number(chapter.getAttribute(zefania ? 'cnumber' : 'n'));
            for (const verse of directChildren(chapter, zefania ? 'vers' : 'v')) {
                const verseNumber = Number(verse.getAttribute(zefania ? 'vnumber' : 'n'));
                verse.querySelectorAll('NOTE, note').forEach((note) => note.remove());
                addVerse(chapters, code, chapterNumber, verseNumber, verse.textContent.replace(/\s+/g, ' ').trim());
            }
        }
    }
    return chapters;
}

export async function importBibleTranslation(name, file) {
    const label = name.trim();
    if (!label || label.length > 60) throw new Error('Enter a translation name up to 60 characters.');
    if (!file || file.size > MAX_IMPORT_BYTES) throw new Error('Choose a Bible TXT or XML file under 20 MB.');
    if ((await listBibleTranslations()).some((edition) => edition.name.toLowerCase() === label.toLowerCase())) {
        throw new Error('A translation with that name is already available.');
    }
    const source = (await file.text()).trim();
    const index = source.startsWith('<') ? indexXml(source) : indexBible(source);
    if (!index.size) throw new Error('No verses found. Use TXT lines like GEN 1:1 followed by the verse, or import supported Bible XML.');

    const text = [...index].flatMap(([chapter, verses]) => {
        const [book, number] = chapter.split(':');
        return [...verses].map(([verse, content]) => `${book} ${number}:${verse} ${content}`);
    }).join('\n');
    const id = crypto.randomUUID();
    const url = new URL(`./bible/imports/${id}`, location.href);
    url.searchParams.set('name', label);
    const cache = await importStore();
    await cache.put(url, new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
    indexes.set(id, Promise.resolve(index));
    return id;
}

export async function removeBibleTranslation(id) {
    const edition = (await listBibleTranslations()).find((item) => item.id === id && item.custom);
    if (!edition) return;
    await (await importStore()).delete(edition.path);
    indexes.delete(id);
}

async function loadEdition(edition) {
    const cache = edition.custom
        ? await importStore()
        : ('caches' in window ? await caches.open(BIBLE_CACHE).catch(() => null) : null);
    const saved = await cache?.match(edition.path);
    if (saved) return indexBible(await saved.text());
    if (edition.custom) throw new Error('This translation is no longer stored on this laptop.');

    let response;
    try {
        response = await fetch(edition.path);
        if (!response.ok) throw new Error();
    } catch {
        throw new Error('Look up this translation online once to download it for offline use.');
    }
    if (cache) await cache.put(edition.path, response.clone()).catch(() => {});
    return indexBible(await response.text());
}

export async function lookupPassage(reference, translationId = 'web') {
    const edition = (await listBibleTranslations()).find(({ id }) => id === translationId);
    if (!edition) throw new Error('Select a Bible translation.');
    if (!indexes.has(edition.id)) {
        indexes.set(edition.id, loadEdition(edition).catch((error) => {
            indexes.delete(edition.id);
            throw error;
        }));
    }
    return { ...findPassage(await indexes.get(edition.id), reference, edition.id === 'tglulb' ? TAGALOG_BOOKS : BOOKS), translation: edition.label };
}
