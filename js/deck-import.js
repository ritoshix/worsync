import {mediaCache} from './media-library.js?v=1.6.5';

const $ = id => document.getElementById(id);
const prefix = '/service-decks/';
const path = id => '/studio-media/' + id;
const maxPages = 150;

export function deckSlides(deck) {
    if (!Array.isArray(deck.pages) || deck.pages.length > maxPages) return [];
    return deck.pages.map((mediaId,index) => ({
        mediaId, section:deck.format === 'PDF' ? 'Page' : 'Slide',
        text:(deck.format === 'PDF' ? 'Page ' : 'Slide ') + (index+1) + ' of ' + deck.pages.length
    }));
}

export function dimensions(width,height) {
    if (!(width > 0 && height > 0 && Number.isFinite(width+height))) throw Error('Invalid page size.');
    const scale = Math.min(1920/width,1920/height);
    return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale)),scale};
}

// Load the selected renderer only when importing. Saved decks need only images.
async function render(file, format, signal, store) {
    const canvas = document.createElement('canvas');
    let close, count, draw;
    try {
        if (format === 'PDF') {
            const pdf = await import('./vendor/pdf.min.mjs?v=6.5.438');
            pdf.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs?v=6.5.438',import.meta.url).href;
            const task = pdf.getDocument({data:await file.arrayBuffer(),useWasm:false,
                isEvalSupported:false,disableWorkerRendering:true,maxImageSize:32000000});
            close = () => task.destroy();
            const doc = await task.promise;
            count = doc.numPages;
            draw = async index => {
                const page = await doc.getPage(index+1);
                const {width,height} = page.getViewport({scale:1});
                const size = dimensions(width,height);
                canvas.width = size.width;
                canvas.height = size.height;
                await page.render({canvas,viewport:page.getViewport({scale:size.scale})}).promise;
                page.cleanup();
            };
        } else {
            const {PptxRenderer} = await import('./vendor/pptx.min.js?v=4.1.5');
            const doc = new PptxRenderer();
            close = () => doc.destroy();
            await doc.load(file);
            count = doc.slideCount;
            const {cx,cy} = doc.slideSize;
            const size = dimensions(cx,cy);
            if (Math.min(size.width,size.height) < 64) throw Error('Unsupported slide dimensions.');
            draw = index => doc.renderSlide(index,canvas,size.width);
        }
        if (!count || count > maxPages) throw new RangeError('Choose a document with 1–150 pages.');
        for (let index = 0; index < count; index++) {
            signal.throwIfAborted();
            $('deckStatus').textContent = 'Preparing ' + (index+1) + ' of ' + count + '…';
            await draw(index);
            signal.throwIfAborted();
            const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/webp',.94));
            if (!blob) throw Error('Image conversion failed.');
            await store(blob);
        }
    } finally {
        canvas.width = canvas.height = 0;
        await close?.();
    }
}

async function convert(file, signal) {
    const format = file.name.split('.').pop().toUpperCase();
    if (!['PPTX','PDF'].includes(format)) throw Error('Choose PDF or PPTX. Save older PPT files as PPTX first.');
    if (!file.size || file.size > 64*1024*1024) throw Error('Choose a non-empty document up to 64 MB.');
    const cache = await caches.open(mediaCache);
    const id = 'deck-' + crypto.randomUUID();
    const deck = {id,format,title:file.name,kind:'deck',text:file.name,pages:[],mediaId:id+'-0'};
    try {
        await render(file,format,signal,async blob => {
            const key = id + '-' + deck.pages.length;
            await cache.put(path(key),new Response(blob));
            deck.pages.push(key);
        });
        signal.throwIfAborted();
        await cache.put(prefix+id,Response.json(deck));
        return deck;
    } catch (error) {
        await Promise.allSettled(deck.pages.map(key => cache.delete(path(key))));
        if (error.name === 'QuotaExceededError') throw Error('Device storage full. Remove unused documents and retry.');
        if (error.name === 'PasswordException') throw Error('Save an unlocked copy of this PDF first.');
        if (error instanceof RangeError) throw Error('Split the document into smaller files of up to 150 pages.');
        if (signal.aborted) throw Error('Import cancelled.');
        if (error instanceof TypeError && !navigator.onLine) throw Error('Connect once to load the document reader, then retry.');
        throw Error('Could not read this file. Try exporting a new PDF.');
    }
}

export function initDecks(choose) {
    const dialog = $('deckDialog'), file = $('deckFile'), list = $('deckList'), status = $('deckStatus');
    let job;
    const report = error => { status.textContent = error.message; };
    function select(deck) {
        dialog.close();
        choose(deck);
    }
    async function refresh() {
        list.replaceChildren();
        const cache = await caches.open(mediaCache);
        const entries = (await cache.keys()).filter(req => new URL(req.url).pathname.startsWith(prefix));
        for (const req of entries.reverse()) {
            const response = await cache.match(req);
            if (!response) continue;
            const deck = await response.json();
            const row = document.createElement('div');
            const open = document.createElement('button'), remove = document.createElement('button');
            open.className = remove.className = 'btn btn-ghost btn-sm';
            open.textContent = deck.title + ' · ' + deck.pages.length + ' slides';
            open.onclick = () => select(deck);
            remove.textContent = 'Delete';
            remove.onclick = async () => {
                if (!confirm('Delete ' + deck.title + ' from this browser? Saved plans that use it will lose these pages.')) return;
                try {
                    await Promise.all(deck.pages.map(key=>cache.delete(path(key))));
                    await cache.delete(req);
                    row.remove();
                } catch(error) { report(error); }
            };
            row.append(open,remove);
            list.append(row);
        }
    }
    $('addDeck').onclick = () => {
        status.textContent = '';
        dialog.showModal();
        refresh().catch(report);
    };
    dialog.oncancel = event => {
        if (job) { event.preventDefault(); job.abort(); }
    };
    $('closeDeck').onclick = () => job ? job.abort() : dialog.close();
    file.onchange = async () => {
        const source = file.files[0];
        if (!source || job) return;
        job = new AbortController();
        file.disabled = list.inert = true;
        $('closeDeck').textContent = 'Cancel import';
        status.textContent = 'Opening document…';
        try { select(await convert(source,job.signal)); }
        catch (error) { report(error); }
        finally {
            file.disabled = list.inert = false;
            file.value = '';
            job = null;
            $('closeDeck').textContent = 'Close';
        }
    };
}

// Decode small operator thumbnails without retaining full-resolution object URLs.
export async function thumbnailSlides(container) {
    const cache = await caches.open(mediaCache);
    for (const preview of container.querySelectorAll('[data-deck-page]')) {
        if (!preview.isConnected) break;
        try {
            const response = await cache.match(path(preview.dataset.deckPage));
            const image = await createImageBitmap(await response.blob());
            const canvas = document.createElement('canvas');
            const scale = 320 / Math.max(image.width,image.height);
            canvas.width = Math.max(1,Math.round(image.width*scale));
            canvas.height = Math.max(1,Math.round(image.height*scale));
            canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
            image.close();
            preview.replaceChildren(canvas);
        } catch { preview.textContent = 'Page unavailable'; }
    }
}
