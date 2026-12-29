// An arrangement only overrides projected lyrics and order. Section IDs and
// chord lines always come from the chart, including after a room reconnect.
const keyFor = song => 'worsync_arrangement_' + song.id;
const $ = id => document.getElementById(id);

const withIDs = original => original.map((slide, source) => ({ ...slide, source, uid: String(source) }));
const label = (slide, index) => (index + 1) + ' · ' + slide.section + ' — ' + (slide.text || 'Instrumental');

export function arrangedSlides(song, original) {
    const defaults = withIDs(original);
    try {
        const saved = JSON.parse(localStorage.getItem(keyFor(song)));
        if (saved?.text !== song.text || !saved.items?.length) return defaults;
        return saved.items.map(({ source, uid, text }) => {
            if (!defaults[source] || typeof text !== 'string' || typeof uid !== 'string') throw Error();
            return { ...defaults[source], uid, text, edited: text !== defaults[source].text };
        });
    } catch { return defaults; }
}

export function organizeSlides(song, slides, selected, original, apply) {
    const dialog = $('slideOrganizer'), list = $('arrangementList'), editor = $('arrangementText');
    let draft = slides.map(slide => ({ ...slide }));
    let index = selected;
    let dragging;
    let reset = false;

    function move(from, to) {
        if (!draft[from] || !draft[to] || from === to) return;
        draft.splice(to, 0, draft.splice(from, 1)[0]);
        reset = false;
        render(to);
    }

    function render(next) {
        index = next;
        editor.value = draft[index].text;
        $('moveEarlier').disabled = index === 0;
        $('moveLater').disabled = index === draft.length - 1;
        $('removeSlide').disabled = draft.length === 1;
        list.replaceChildren(...draft.map((slide, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-ghost btn-sm';
            button.textContent = label(slide, i);
            button.setAttribute('aria-pressed', String(i === index));
            button.onclick = () => render(i);
            button.draggable = true;
            button.ondragstart = event => {
                dragging = i;
                event.dataTransfer.setData('text/plain', String(i));
                event.dataTransfer.effectAllowed = 'move';
            };
            button.ondragend = () => { dragging = undefined; };
            button.ondragover = event => {
                if (dragging === undefined) return;
                event.preventDefault();
                button.classList.add('drop-target');
            };
            button.ondragleave = () => button.classList.remove('drop-target');
            button.ondrop = event => {
                event.preventDefault();
                button.classList.remove('drop-target');
                move(dragging, i);
                dragging = undefined;
            };
            return button;
        }));
        list.children[index].scrollIntoView({ block: 'nearest' });
    }

    editor.oninput = () => {
        reset = false;
        const slide = draft[index];
        slide.text = editor.value;
        slide.edited = slide.text !== original[slide.source].text;
        list.children[index].textContent = label(slide, index);
    };
    $('moveEarlier').onclick = () => move(index, index - 1);
    $('moveLater').onclick = () => move(index, index + 1);
    $('copySlide').onclick = () => {
        draft.splice(index + 1, 0, { ...draft[index], uid: crypto.randomUUID() });
        reset = false;
        render(index + 1);
    };
    $('removeSlide').onclick = () => {
        draft.splice(index, 1);
        reset = false;
        render(Math.min(index, draft.length - 1));
    };
    $('resetSlides').onclick = () => {
        draft = withIDs(original);
        reset = true;
        render(0);
    };
    $('saveSlides').onclick = () => {
        const long = draft.findIndex(slide => slide.edited && (slide.text.length > 500 || slide.text.split('\n').length > 12));
        if (long >= 0) {
            render(long);
            $('arrangementStatus').textContent = 'Keep each slide within 12 lines and 500 characters. Duplicate it to split longer text.';
            return;
        }
        if (song.kind && draft.some(slide => !slide.text.trim())) {
            $('arrangementStatus').textContent = 'Enter text for every service slide.';
            return;
        }
        const items = draft.map(({ source, uid, text }) => ({ source, uid, text }));
        try {
            if (reset) localStorage.removeItem(keyFor(song));
            else localStorage.setItem(keyFor(song), JSON.stringify({ text: song.text, items }));
        } catch {
            $('arrangementStatus').textContent = 'Could not save. Check available device storage.';
            return;
        }
        apply(draft, index);
        dialog.close();
    };
    $('arrangementStatus').textContent = '';
    dialog.showModal();
    render(index);
}
