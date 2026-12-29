const $ = id => document.getElementById(id);

async function loadMedia(source, signal, status) {
    let size, offset = 0, type;
    const parts = [];
    do {
        const response = await fetch(source + '&offset=' + offset, { signal });
        if (!response.ok) throw new Error('Download failed. Try a different result or use the creator link to download manually.');
        const total = Number(response.headers.get('X-Media-Size'));
        const blob = await response.blob();
        if (!total || !blob.size || (size && total !== size) || offset + blob.size > total)
            throw new Error('Incomplete download. Try another background.');
        size = total;
        type = blob.type;
        parts.push(blob);
        offset += blob.size;
        status.textContent = 'Downloading ' + Math.round(offset * 100 / size) + '%';
    } while (offset < size);
    return new Blob(parts, { type });
}

export function initPixabay(store) {
    const search = $('pixSearch'), results = $('pixResults'), status = $('pixStatus');
    let active;
    function cancel() {
        active?.abort();
        active = null;
        search.querySelector('button').disabled = false;
        results.inert = false;
        status.textContent = '';
    }
    async function run(task) {
        cancel();
        if (!navigator.onLine) return status.textContent = 'Connect to the internet to use Pixabay.';
        const job = active = new AbortController();
        const timer = setTimeout(() => job.abort(), 120000);
        search.querySelector('button').disabled = true;
        results.inert = true;
        try { await task(job.signal); }
        catch (error) {
            if (active === job) status.textContent = job.signal.aborted ? 'Timed out. Try again.' : error.message;
        } finally {
            clearTimeout(timer);
            if (active === job) {
                search.querySelector('button').disabled = false;
                results.inert = false;
                active = null;
            }
        }
    }
    search.onsubmit = event => {
        event.preventDefault();
        const q = $('pixQuery').value.trim().toLowerCase();
        if (!q) return;
        run(async signal => {
            results.replaceChildren();
            status.textContent = 'Searching Pixabay…';
            const params = new URLSearchParams({ q, kind: $('pixKind').value });
            const response = await fetch('/api/pixabay?' + params, { signal });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Search failed.');
            status.textContent = data.hits.length ? 'Select a background to download and preview.' : 'No matches. Try another search.';
            for (const hit of data.hits) {
                const card = document.createElement('div');
                const button = document.createElement('button');
                button.type = 'button';
                const image = document.createElement('img');
                image.loading = 'lazy';
                image.src = hit.thumb;
                image.alt = hit.tags;
                button.append(image, hit.duration ? 'Loop · ' + hit.duration + ' s' : 'Use photo');
                button.onclick = () => run(async signal => {
                    status.textContent = 'Downloading…';
                    let blob;
                    try { blob = await loadMedia(hit.source, signal, status); }
                    catch (error) {
                        if (!hit.fallback || signal.aborted) throw error;
                        blob = await loadMedia(hit.fallback, signal, status);
                    }
                    if (signal.aborted) return;
                    await store(blob, () => !signal.aborted, hit);
                    if (signal.aborted) return;
                    status.textContent = '';
                    $('pixPanel').open = false;
                    $('designPreview').scrollIntoView({ block:'nearest' });
                });
                const link = document.createElement('a');
                link.href = hit.page;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = hit.author + ' ↗';
                card.append(button, link);
                results.append(card);
            }
        });
    };
    $('designDialog').addEventListener('close', cancel);
    return cancel;
}
