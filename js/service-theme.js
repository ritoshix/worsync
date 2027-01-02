import {mediaCache, mediaEntry} from './media-library.js?v=1.7.5';

const $ = id => document.getElementById(id);
const key = 'worsync_service_theme';
const libraryKey = 'worsync_theme_library';
const palettes = {
    Ember: ['#3d211b','#151619','#ff985d','#ffffff'],
    Midnight: ['#153b65','#191333','#94cfff','#ffffff'],
    Forest: ['#10483e','#101b27','#ffd891','#fffdf4']
};
export const slideTemplates = {
    'Worship lyrics': {align:'center',spacing:130,shadow:7},
    'Bible passage': {align:'left',spacing:140,shadow:4},
    'Announcement': {align:'center',spacing:118,shadow:6,backColor:'#000000',backAlpha:35}
};
const kinds = ['lyrics','scripture','announcement'];
const initial = {
    church:'', welcome:'Welcome', closing:'Thank you for joining us', watermark:false,
    font:'system-ui',size:100,weight:750,motion:'drift',speed:18,media:'',preserve:true,
    first:'#3d211b',second:'#151619',accent:'#ff985d',color:'#ffffff',
    lyrics:'Worship lyrics',scripture:'Bible passage',announcement:'Announcement'
};

export function serviceDesign(theme, kind, custom, logo) {
    if (!theme || (kind && !kinds.includes(kind))) return custom;
    const type = kind || 'lyrics';
    const template = theme.templates?.[type] || slideTemplates[theme[type]];
    const {first,second,motion,speed,font,size,weight,color,accent,media} = theme;
    return {
        font,size,weight,color,align:'center',outline:0,shadow:5,media,opacity:100,brightness:65,
        ...template,...(theme.preserve ? custom : null),
        backdrop:{first,second,motion,speed}, accent, watermark:theme.watermark ? logo : ''
    };
}

export function greeting(theme, field) {
    const title = theme?.church || (field === 'welcome' ? 'Welcome' : 'Closing');
    const text = theme?.[field] || initial[field];
    return {id:'greeting-'+crypto.randomUUID(),kind:'announcement',title,text};
}

function read(name, fallback) {
    try { return JSON.parse(localStorage.getItem(name)) ?? fallback; } catch { return fallback; }
}

function readMap(name) {
    try { return new Map(read(name,[])); } catch { return new Map(); }
}

export function initServiceTheme({logo, paint, refresh, choose, sample}) {
    const dialog = $('themeManager'), form = $('serviceStyle'), controls = form.elements;
    const note = $('themeNote'), library = $('themeLibrary');
    let active = read(key,null), saved = readMap(libraryKey);
    let templates, draftBase, generation = 0;
    function setActive(theme) {
        try { localStorage.setItem(key,JSON.stringify(theme)); }
        catch { note.textContent = 'Could not save this theme. Check browser storage.'; return false; }
        active = theme;
        indicate();
        return true;
    }
    function indicate() {
        $('openTheme').textContent = active ? 'Service theme · On' : 'Service theme';
        $('openTheme').setAttribute('aria-pressed',String(!!active));
        $('removeTheme').disabled = !active;
    }
    indicate();
    function values() {
        const value = {...Object.fromEntries(new FormData(form)),templates:{}};
        for (const name of ['watermark','preserve']) value[name] = controls[name].checked;
        for (const kind of kinds) {
            const name = value[kind];
            if (name.startsWith('saved:')) value.templates[kind] = name === draftBase[kind]
                ? draftBase.templates?.[kind] || templates.get(name.slice(6)) : templates.get(name.slice(6));
        }
        return value;
    }
    function preview() {
        if (!dialog.open) return;
        const theme = values();
        const field = $('themeSample').value;
        const cue = sample();
        const current = field === 'current' && cue;
        const type = current ? cue.kind || 'lyrics' : kinds.includes(field) ? field : 'announcement';
        const text = current ? cue.text : ({
            lyrics:'Together in worship\nOne voice, one heart', scripture:'Your selected passage will appear here.',
            announcement:'Join us this Sunday', welcome:theme.welcome, closing:theme.closing
        })[field];
        const caption = current ? cue.caption : type === 'scripture' ? 'Bible reference' : theme.church;
        const design = serviceDesign(theme,type,current ? cue.design : null,logo());
        paint({text:text || initial[field],caption,design,mode:type === 'lyrics' ? 'lyrics' : 'service',blank:false});
        $('themeScale').textContent = theme.size + '%';
        $('markHint').textContent = theme.watermark && !logo() ? 'Upload a logo in Projector settings to show the watermark.' : '';
    }
    function fill(theme) {
        draftBase = {...initial,...theme};
        for (const [name,value] of Object.entries(draftBase)) {
            const field = controls.namedItem(name);
            if (!field) continue;
            if (field.type === 'checkbox') field.checked = value;
            else {
                if (field.tagName === 'SELECT' && value && !Array.from(field.options).some(option=>option.value === String(value)))
                    field.add(new Option(name === 'media' ? 'Saved background' : String(value).slice(6),value));
                field.value = value;
            }
        }
        preview();
    }
    function names(selected = '') {
        library.replaceChildren(new Option('Choose saved theme',''), ...Array.from(saved.keys(),name => new Option(name,name)));
        library.value = selected;
        $('deleteTheme').disabled = !selected;
    }
    async function backgrounds(token) {
        const cache = await caches.open(mediaCache);
        const entries = await cache.keys();
        for (const request of entries.reverse()) {
            const path = new URL(request.url).pathname;
            if (!path.startsWith('/studio-media/') || path.startsWith('/studio-media/deck-')) continue;
            const response = await cache.match(request);
            if (token !== generation) return;
            if (!response) continue;
            const item = mediaEntry(path,response.headers);
            const field = controls.media;
            const existing = Array.from(field.options).find(option=>option.value === item.id);
            const label = (item.kind === 'video' ? 'Loop · ' : 'Photo · ') + item.name;
            if (existing) existing.text = label;
            else field.add(new Option(label,item.id));
        }
    }
    $('openTheme').onclick = () => {
        templates = readMap('worsync_templates');
        saved = readMap(libraryKey);
        for (const kind of kinds) controls[kind].replaceChildren(new Option('Global style',''),
            ...Object.keys(slideTemplates).map(name=>new Option(name,name)),
            ...Array.from(templates.keys(),name=>new Option('Saved · '+name,'saved:'+name)));
        controls.media.replaceChildren(new Option('Motion colors',''));
        names();
        $('themeName').value = note.textContent = '';
        $('themeSample').options[0].disabled = !sample();
        $('themeSample').value = sample() ? 'current' : 'welcome';
        dialog.showModal();
        fill(active || read('worsync_last_theme',null));
        backgrounds(++generation).catch(()=>note.textContent='Saved media unavailable.');
    };
    dialog.onclose = () => { generation++; paint({blank:true}); };
    $('cancelTheme').onclick = () => dialog.close();
    $('themeSample').onchange = preview;
    form.oninput = ({target}) => {
        if (['welcome','closing',...kinds].includes(target.name)) $('themeSample').value = target.name;
        if (target.name === 'church' && !['welcome','closing'].includes($('themeSample').value))
            $('themeSample').value = 'welcome';
        preview();
    };
    form.onsubmit = event => event.preventDefault();
    new ResizeObserver(preview).observe($('themePreview'));
    for (const [name,colors] of Object.entries(palettes)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-ghost btn-sm';
        button.style.borderLeft = '6px solid '+colors[2];
        button.textContent = name;
        button.onclick = () => {
            ['first','second','accent','color'].forEach((key,index)=>controls[key].value=colors[index]);
            preview();
        };
        $('themePalettes').append(button);
    }
    library.onchange = () => {
        $('deleteTheme').disabled = !library.value;
        $('themeName').value = library.value;
        if (library.value) fill(saved.get(library.value));
    };
    function persist(next, name, message) {
        try {
            localStorage.setItem(libraryKey,JSON.stringify([...next]));
            saved = next;
            names(name);
            note.textContent = message;
        } catch { note.textContent = 'Unable to save. Check browser storage.'; }
    }
    $('saveTheme').onclick = () => {
        const name = $('themeName').value.trim();
        if (!name) return note.textContent = 'Enter a theme name.';
        if (saved.has(name) && !confirm('Replace the saved theme “'+name+'”?')) return;
        persist(new Map(saved).set(name,values()),name,'Saved on this device. Apply to use for this service.');
    };
    $('deleteTheme').onclick = () => {
        if (!library.value || !confirm('Delete this saved theme? The active service will stay unchanged.')) return;
        const next = new Map(saved);
        next.delete(library.value);
        persist(next,'','Saved theme removed.');
    };
    function apply(theme) {
        if (!setActive(theme)) return;
        if (theme) {
            try { localStorage.setItem('worsync_last_theme',JSON.stringify(theme)); } catch {}
        }
        dialog.close();
        refresh(theme ? 'Theme applied to previews. Go live to project the new style.' : 'Service theme off. Original slide designs restored in preview.');
    }
    $('applyTheme').onclick = () => apply(values());
    $('removeTheme').onclick = () => apply(null);
    for (const field of ['welcome','closing']) {
        $(field+'Cue').onclick = () => choose(greeting(active || read('worsync_last_theme',null),field));
    }
    return {current:()=>active,restore:setActive};
}
