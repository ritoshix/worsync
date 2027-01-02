import { initMediaLibrary, mediaCache, mediaResponse } from './media-library.js?v=1.7.6';
import { timerLabel } from './service-tools.js?v=1.7.6';

const $ = id => document.getElementById(id);
const types = { image: ['image/jpeg','image/png','image/webp'], video: ['video/mp4','video/webm'] };
export const isMedia = chart => ['image','video','deck'].includes(chart?.kind) && /^[\w-]+$/.test(chart.mediaId || '');

export async function getAsset(id) {
    const response = await (await caches.open(mediaCache)).match('/studio-media/' + id);
    if (!response) throw Error('File unavailable in this browser. Choose the file again.');
    return response.blob();
}

// Check the browser can decode the file before touching the live output.
async function checkAsset(file, kind) {
    if (!types[kind]?.includes(file.type)) throw Error('Choose a JPG, PNG, WebP, MP4 or WebM file.');
    const node = document.createElement(kind === 'video' ? 'video' : 'img');
    const url = URL.createObjectURL(file);
    let timer;
    try {
        await new Promise((resolve,reject) => {
            const fail = () => reject(Error('Cannot preview this file. Check its format or codec.'));
            timer = setTimeout(fail,15000);
            node.onerror = fail;
            node.onload = node.onloadeddata = resolve;
            node.src = url;
        });
    } finally {
        clearTimeout(timer);
        node.onerror = null;
        node.removeAttribute('src');
        if (kind === 'video') node.load();
        URL.revokeObjectURL(url);
    }
}

export function initProjectMedia(select) {
    const dialog = $('projectMedia'), file = $('projectFile'), status = $('projectFileStatus');
    let generation = 0;
    const library = initMediaLibrary((id, item) => choose(item), () => '', 'show');
    async function choose({id,name,kind}, upload) {
        const token = ++generation;
        status.textContent = 'Preparing preview…';
        try {
            const blob = upload || await getAsset(id);
            await checkAsset(blob,kind);
            if (generation !== token || !dialog.open) return;
            if (upload) {
                const cache = await caches.open(mediaCache);
                await cache.put('/studio-media/' + id, mediaResponse(upload));
            }
            if (generation !== token || !dialog.open) return;
            dialog.close();
            select({id:'asset-'+id, kind, mediaId:id, title:name, text:name});
        } catch (error) {
            if (token === generation) status.textContent = error.name === 'QuotaExceededError'
                ? 'Storage full. Free space and try again.' : error.message;
        }
    }
    dialog.onclose = () => { generation++; library.close(); file.value = ''; };
    for (const [button,kind] of [['addPhoto','image'],['addVideo','video']]) {
        $(button).onclick = () => {
            $('assetTitle').textContent = kind === 'video' ? 'Project a video' : 'Project a photo';
            file.accept = types[kind].join(',');
            status.textContent = '';
            dialog.showModal();
            library.open();
            $('showmediaFilter').value = kind;
        };
    }
    file.onchange = () => {
        const upload = file.files[0];
        if (upload) choose({id:crypto.randomUUID(), name:upload.name, kind:upload.type.split('/')[0]}, upload);
    };
}

export function positionAt(playback, now = Date.now()) {
    return playback ? playback.offset + (playback.start ? Math.max(0,now-playback.start)/1000 : 0) : 0;
}

// Every window owns its media element. Broadcast only the cached ID and playhead.
export async function paintAsset(frame, asset, playback) {
    const output = frame.id === 'projectorFrame';
    const key = asset?.mediaId;
    const previous = frame.assetState;
    // Keep the last projected page in place while decoding the next page.
    const page = output && key?.startsWith('deck-');
    function releasePage() {
        if (!frame.previousPage) return;
        URL.revokeObjectURL(frame.previousPage.src);
        frame.previousPage.remove();
        frame.previousPage = null;
    }
    if (!page) releasePage();
    if (previous && previous.key !== key) {
        if (output) $('projectorAudio').onclick = null;
        const node = previous.node;
        if (page && previous.key.startsWith('deck-') && node?.isConnected) {
            releasePage();
            frame.previousPage = node;
        } else if (node) {
            if (node.tagName === 'VIDEO') node.pause();
            URL.revokeObjectURL(node.src);
            node.remove();
        }
        frame.assetState = null;
    }
    if (output) $('projectorAudio').classList.toggle('hidden', asset?.kind !== 'video');
    if (!key) return;
    if (frame.assetState) {
        frame.assetState.playback = playback;
        frame.assetState.apply?.();
        return;
    }
    const state = frame.assetState = {key,playback};
    const video = asset.kind === 'video';
    function fail() {
        if (frame.assetState !== state) return;
        if (!output) $('presenterStatus').textContent = 'Media unavailable. Choose another file before going live.';
    }
    try {
        const blob = await getAsset(key);
        if (frame.assetState !== state) return;
        const node = state.node = document.createElement(video ? 'video' : 'img');
        node.className = 'projected-asset';
        node.onerror = fail;
        if (video) {
            node.playsInline = node.muted = true;
            const audio = $('projectorAudio');
            if (output) {
                audio.textContent = 'Enable sound';
                audio.onclick = () => {
                    node.muted = !node.muted;
                    audio.textContent = node.muted ? 'Enable sound' : 'Mute';
                    if (state.playback?.start && !node.ended) node.play().catch(fail);
                };
            }
            const update = () => {
                if (frame.id !== 'livePreview' || state !== frame.assetState) return;
                $('seekMovie').max = node.duration || 1;
                if (!$('seekMovie').matches(':active')) $('seekMovie').value = node.currentTime;
                $('movieTime').textContent = timerLabel(Math.floor(node.currentTime)) + ' / ' + timerLabel(Math.floor(node.duration || 0));
                if (node.ended) $('pauseMovie').textContent = 'Replay';
            };
            node.ontimeupdate = node.onended = update;
            node.onloadedmetadata = () => {
                if (frame.assetState !== state) return;
                state.apply = () => {
                    const seconds = Math.min(positionAt(state.playback), node.duration);
                    if (Math.abs(node.currentTime-seconds) > .12) node.currentTime = seconds;
                    if (state.playback?.start && seconds < node.duration) node.play().catch(error => {
                        if (error.name !== 'AbortError') fail();
                    });
                    else node.pause();
                };
                state.apply();
                update();
            };
        } else node.alt = asset.title;
        node.src = URL.createObjectURL(blob);
        if (page) {
            await node.decode();
            if (frame.assetState !== state) return;
            releasePage();
        }
        frame.append(node);
    } catch { fail(); }
}
