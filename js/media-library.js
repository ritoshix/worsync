export const mediaCache = 'worsync-studio-media';
const prefix = '/studio-media/';
const $ = id => document.getElementById(id);

// Keep the searchable label with the cached file, even if localStorage is cleared.
export function mediaResponse(file, hit) {
    const info = hit
        ? { source: 'Pixabay', name: hit.tags, author: hit.author, duration: hit.duration }
        : { source: 'Local', name: file.name };
    return new Response(file, { headers: {
        'X-WorSync-Media': encodeURIComponent(JSON.stringify(info))
    } });
}

export function mediaEntry(path, headers) {
    const id = path.slice(prefix.length);
    const video = headers.get('content-type')?.startsWith('video/');
    let info;
    try { info = JSON.parse(decodeURIComponent(headers.get('X-WorSync-Media'))); } catch {}
    return {
        id, path, kind: video ? 'video' : 'image',
        name: info?.name || (video ? 'Video ' : 'Image ') + id.slice(0, 6),
        source: info?.source || 'Earlier download',
        author: info?.author || '', duration: info?.duration || 0
    };
}

export function initMediaLibrary(use, selected, prefixId = '') {
    const control = id => $(prefixId + id);
    const grid = control('mediaGrid'), status = control('mediaStatus'), query = control('mediaQuery');
    let items = [], generation = 0, cache;
    const previews = new Map();

    function release(button) {
        const node = previews.get(button);
        previews.delete(button);
        if (!node) return;
        const url = node.src;
        node.removeAttribute('src');
        if (node.tagName === 'VIDEO') node.load();
        URL.revokeObjectURL(url);
        node.remove();
    }
    async function thumbnail(button) {
        if (previews.has(button)) return;
        const item = items[Number(button.dataset.index)];
        const node = document.createElement(item.kind === 'video' ? 'video' : 'img');
        previews.set(button, node);
        try {
            const response = await cache.match(item.path);
            const blob = await response.blob();
            if (previews.get(button) !== node) return;
            node.setAttribute('aria-hidden','true');
            if (item.kind === 'video') {
                node.muted = node.playsInline = true;
                node.preload = 'auto';
            }
            node.src = URL.createObjectURL(blob);
            button.querySelector('span').replaceChildren(node);
        } catch {
            if (previews.get(button) === node) button.querySelector('span').textContent = 'Preview unavailable';
        }
    }
    // Only keep video decoders and object URLs for visible cards.
    const observer = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) {
            if (!grid.contains(target)) continue;
            if (isIntersecting) thumbnail(target);
            else release(target);
        }
    });
    function clear() {
        observer.disconnect();
        for (const button of previews.keys()) release(button);
        grid.replaceChildren();
    }
    function highlight() {
        for (const button of grid.children)
            button.setAttribute('aria-pressed', String(button.dataset.media === selected()));
    }
    function render() {
        clear();
        const term = query.value.trim().toLowerCase();
        const kind = control('mediaFilter').value;
        items.forEach((item, index) => {
            if (kind && item.kind !== kind) return;
            if (![item.name, item.source, item.author].join(' ').toLowerCase().includes(term)) return;
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.media = item.id;
            button.dataset.index = index;
            const art = document.createElement('span');
            art.textContent = item.kind === 'video' ? '▶' : '▧';
            const name = document.createElement('strong');
            name.textContent = item.name;
            const info = document.createElement('small');
            info.textContent = [item.kind === 'video' ? 'Video' : 'Image', item.duration && item.duration + ' s',
                item.source, item.author].filter(Boolean).join(' · ');
            button.title = 'Use ' + item.name;
            button.append(art, name, info);
            button.onclick = () => use(item.id, item);
            grid.append(button);
            observer.observe(button);
        });
        highlight();
        status.textContent = !items.length ? (prefixId ? 'No saved media yet. Choose a file above.' : 'No saved backgrounds here yet. Add one from Pixabay or this device.')
            : !grid.childElementCount ? 'No matches. Try another search or filter.'
            : grid.childElementCount + ' of ' + items.length + ' saved here · Newest first';
    }
    function close() {
        generation++;
        clear();
        items = [];
    }
    async function open() {
        close();
        const token = generation;
        query.value = control('mediaFilter').value = '';
        status.textContent = 'Loading saved media…';
        try {
            cache = await caches.open(mediaCache);
            const paths = (await cache.keys()).map(request => new URL(request.url).pathname)
                .filter(path => path.startsWith(prefix) && !path.startsWith(prefix + 'deck-')).reverse();
            for (let i = 0; i < paths.length; i += 12) {
                const batch = await Promise.all(paths.slice(i, i + 12).map(async path => {
                    const response = await cache.match(path);
                    return response && mediaEntry(path, response.headers);
                }));
                if (generation !== token) return;
                items.push(...batch.filter(Boolean));
            }
            if (generation === token) render();
        } catch {
            if (generation === token) status.textContent = 'Cannot read this browser’s saved media. Check site storage permissions.';
        }
    }
    query.oninput = control('mediaFilter').onchange = render;
    return { open, close, highlight };
}
