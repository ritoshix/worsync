const BIBLE_TEXT = './bible/engwebp-2026-12-08.txt';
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
const compact = (name) => name.toLowerCase().replace(/\s/g, '');
const bookCodes = new Map([
    ...Object.entries(BOOKS).flatMap(([code, name]) => [[compact(code), code], [compact(name), code]]),
    ['psalm', 'PSA'], ['ps', 'PSA'], ['songofsongs', 'SOL'], ['mt', 'MAT'],
    ['mk', 'MAR'], ['lk', 'LUK'], ['jn', 'JOH'], ['rev', 'REV']
]);
let bibleIndex;

export function indexBible(source) {
    const chapters = new Map();
    for (const line of source.split('\n')) {
        const entry = /^([A-Z0-9]{3}) (\d+):(\d+) (.+)$/.exec(line.trim());
        if (!entry || !BOOKS[entry[1]]) continue;
        const [, book, chapter, verse, text] = entry;
        const key = `${book}:${chapter}`;
        if (!chapters.has(key)) chapters.set(key, new Map());
        chapters.get(key).set(Number(verse), text);
    }
    return chapters;
}

export function findPassage(index, reference) {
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
    const text = [...verses].filter(([verse]) => !firstInput || (verse >= first && verse <= last))
        .map(([, verse]) => verse).join('\n\n');
    const verseLabel = firstInput ? `:${first}${last !== first ? `–${last}` : ''}` : '';
    return { title: `${BOOKS[code]} ${chapter}${verseLabel}`, text };
}

export async function lookupPassage(reference) {
    if (!bibleIndex) {
        bibleIndex = (async () => {
            const cache = 'caches' in window ? await caches.open(BIBLE_CACHE).catch(() => null) : null;
            const saved = await cache?.match(BIBLE_TEXT);
            if (saved) return indexBible(await saved.text());
            let response;
            try {
                response = await fetch(BIBLE_TEXT);
                if (!response.ok) throw new Error();
            } catch {
                throw new Error('Open Bible lookup online once to download the Bible for offline use.');
            }
            if (cache) await cache.put(BIBLE_TEXT, response.clone()).catch(() => {});
            return indexBible(await response.text());
        })().catch((error) => {
            bibleIndex = null;
            throw error;
        });
    }
    return findPassage(await bibleIndex, reference);
}
