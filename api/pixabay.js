const { createHmac, timingSafeEqual } = require('node:crypto');
const chunkSize = 4 * 1024 * 1024;
const maxSize = 100 * 1024 * 1024;

function trusted(value) {
    try {
        const url = new URL(value);
        return ['https://pixabay.com', 'https://cdn.pixabay.com'].includes(url.origin)
            && !url.username && !url.password;
    } catch { return false; }
}

function sign(key, url, expires) {
    return createHmac('sha256', key).update(expires + '\n' + url).digest('hex');
}

// Relay only signed search hits. Byte ranges keep large video responses below Vercel's limit.
async function download(req, res, key) {
    const { media, expires, token, offset } = req.query;
    const start = Number(offset);
    if (!trusted(media) || !Number.isInteger(start) || start < 0 || start >= maxSize ||
        !Number.isFinite(Number(expires)) || Number(expires) <= Date.now() ||
        !/^[a-f0-9]{64}$/.test(token) ||
        !timingSafeEqual(Buffer.from(token), Buffer.from(sign(key, media, expires)))) {
        return res.status(403).end();
    }
    const options = { redirect: 'manual', signal: AbortSignal.timeout(20000),
        headers: { Range: 'bytes=' + start + '-' + (start + chunkSize - 1) } };
    if (new URL(media).pathname.startsWith('/get/')) delete options.headers;
    let file = await fetch(media, options);
    if (file.status >= 300 && file.status < 400 && file.headers.has('location')) {
        const next = new URL(file.headers.get('location'), media).href;
        if (!trusted(next)) return res.status(403).end();
        file = await fetch(next, options);
    }
    const type = file.headers.get('content-type')?.split(';')[0];
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(file.headers.get('content-range'));
    let total = range ? Number(range[3]) : Number(file.headers.get('content-length'));
    if (!file.ok || !['video/mp4','image/jpeg','image/png','image/webp'].includes(type) ||
        total > maxSize || (range ? Number(range[1]) !== start : start || total > chunkSize))
        return res.status(422).end();
    const chunks = [];
    let length = 0;
    for await (const chunk of file.body) {
        length += chunk.length;
        if (length > chunkSize) return res.status(422).end();
        chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (!range) total = bytes.length;
    if (!bytes.length || bytes.length > chunkSize || bytes.length + start > total) return res.status(422).end();
    res.setHeader('Content-Type', type);
    res.setHeader('X-Media-Size', total);
    res.setHeader('Cache-Control','private, no-store');
    return res.status(200).end(bytes);
}

module.exports = async (req, res) => {
    if (req.method !== 'GET') return res.status(405).end();
    const key = process.env.PIXABAY_API_KEY;
    if (!key) return res.status(503).json({ error: 'Pixabay search is awaiting setup. You can still use local files.' });
    try {
        if (req.query.media) return await download(req, res, key);
        const { q, kind } = req.query;
        if (typeof q !== 'string' || !q.trim() || q.length > 100 || !['image','video'].includes(kind))
            return res.status(400).json({ error: 'Enter a search term.' });
        const video = kind === 'video';
        const url = new URL(video ? 'https://pixabay.com/api/videos/' : 'https://pixabay.com/api/');
        url.search = new URLSearchParams({ key, q: q.trim(), safesearch:'true', per_page:'12',
            ...(video ? {} : { orientation:'horizontal', image_type:'photo' }) });
        const result = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (result.status === 429) return res.status(429).json({ error: 'Pixabay search limit reached. Try again later.' });
        if (!result.ok) throw new Error();
        const expires = Date.now() + 26 * 3600000;
        const hits = (await result.json()).hits.flatMap(hit => {
            const clips = ['medium','small','tiny'].map(k => hit.videos?.[k])
                .filter(v => v?.url && v.size <= maxSize);
            const clip = clips.find(v => v.size <= chunkSize) || clips[0];
            const media = video ? clip?.url : hit.largeImageURL || hit.webformatURL;
            const thumb = video ? clip?.thumbnail : hit.previewURL;
            if (!trusted(media) || !trusted(thumb) || !trusted(hit.pageURL)) return [];
            const relay = url => '/api/pixabay?' + new URLSearchParams({ media: url, expires, token: sign(key, url, expires) });
            const fallback = !video && media !== hit.webformatURL && trusted(hit.webformatURL)
                ? relay(hit.webformatURL) : null;
            return [{ thumb, page: hit.pageURL, author: hit.user, tags: hit.tags,
                duration: video ? hit.duration : 0, source: relay(media), fallback }];
        });
        res.setHeader('Cache-Control','public, max-age=86400, s-maxage=86400');
        return res.status(200).json({ hits });
    } catch { return res.status(502).json({ error:'Pixabay is unavailable. Please try again later.' }); }
};
