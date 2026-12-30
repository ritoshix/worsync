import {parseSections} from './chart-sections.js';
import {renderChartBody,shiftedKeyName,keyUsesFlats} from './chart-music.js';

const $ = id=>document.getElementById(id);
let stream, watchdog, charts = [], cue, selected = -1, following = true, revision = 0;
const controls = ['mode','capo','shift','size'];
for (let i=0;i<=11;i++) $('capo').add(new Option(i,i));
for (let i=-11;i<=11;i++) $('shift').add(new Option(i>0 ? '+'+i : i,i));
$('shift').value = '0';
for (const id of controls) {
    try { $(id).value = localStorage.getItem('local-'+id) ?? $(id).value; } catch {}
    $(id).oninput = () => {
        try { localStorage.setItem('local-'+id,$(id).value); } catch {}
        render(id === 'mode');
    };
}

function status(text,lost=false) {
    $('status').textContent = text;
    $('status').dataset.lost = String(lost);
}
function render(scroll) {
    if (!cue) return;
    if (cue.follow) following = true;
    if (following) selected = cue.index;
    const song = charts[selected], live = selected === cue.index;
    $('tools').hidden = false;
    $('songs').selectedIndex = selected+1;
    $('songs').disabled = cue.follow;
    $('follow').setAttribute('aria-pressed',String(following));
    $('follow').textContent = following ? 'Following' : 'Follow';
    $('follow').disabled = cue.follow;
    const drums = $('mode').value === 'Drummer';
    const lyrics = $('mode').value === 'Lyrics';
    const chart = $('chart');
    chart.hidden = drums;
    $('drums').hidden = !drums;
    chart.replaceChildren();
    $('beat').classList.toggle('running',!!song && drums);
    const section = live && song ? cue.section : '';
    $('section').textContent = section || (song ? 'Browsing' : 'Standby');
    if (!song) {
        $('key').textContent = $('tempo').textContent = $('beat').textContent = $('upcoming').textContent = '';
        chart.textContent = $('drumSection').textContent = 'Waiting for the first song…';
        return;
    }
    const shift = live ? cue.shift : 0;
    const personal = shift + Number($('shift').value) - Number($('capo').value);
    const key = shiftedKeyName(song.key,shift), shape = shiftedKeyName(song.key,personal);
    $('key').textContent = 'Key '+key+(key !== shape && !drums && !lyrics ? ' · Shapes '+shape : '');
    const bpm = live ? cue.bpm : song.bpm;
    $('tempo').textContent = bpm+' BPM';
    const sections = parseSections(song.text);
    if (drums) {
        $('beat').textContent = bpm;
        $('beat').style.animationDuration = 60/bpm+'s';
        $('drumSection').textContent = section || song.title;
        const i = sections.findIndex(s=>s.key===section);
        $('upcoming').textContent = sections[i+1] ? 'Next · '+sections[i+1].key : 'End of chart';
        if (scroll) window.scrollTo(0,0);
        return;
    }
    chart.classList.toggle('lyrics',lyrics);
    for (const item of sections) {
        const box = document.createElement('section');
        box.classList.toggle('active',item.key === section);
        const heading = document.createElement('h2'), body = document.createElement('pre');
        heading.textContent = item.key;
        body.style.fontSize = $('size').value+'px';
        body.innerHTML = renderChartBody(item.text,personal,keyUsesFlats(shape));
        box.append(heading,body);
        chart.append(box);
    }
    if (scroll) {
        const node = chart.querySelector('.active') || chart;
        window.scrollTo(0,window.scrollY+node.getBoundingClientRect().top-$('tools').parentElement.offsetHeight);
    }
}
$('songs').onchange = event => {
    if (cue.follow) return;
    following = false;
    selected = event.target.selectedIndex-1;
    render(true);
};
$('follow').onclick = () => { following = !following; render(following); };

function leave(text) {
    stream?.close();
    clearTimeout(watchdog);
    stream = cue = null;
    charts = [];
    selected = -1;
    following = true;
    try { sessionStorage.removeItem('localTicket'); } catch {}
    $('leave').hidden = true;
    $('join').hidden = false;
    $('tools').hidden = $('drums').hidden = $('chart').hidden = true;
    $('songs').replaceChildren();
    $('chart').replaceChildren();
    $('beat').classList.remove('running');
    $('error').textContent = text;
    status('Local room');
}
$('leave').onclick = ()=>leave('');
function connect(ticket) {
    stream?.close();
    const source = stream = new EventSource('/events?'+ticket);
    $('join').hidden = true;
    $('leave').hidden = false;
    status('Connecting…');
    const watch = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(()=>{
            if (stream !== source || document.hidden) return;
            connect(ticket);
            status('Disconnected · Retrying…',true);
        },30000);
    };
    watch();
    source.addEventListener('alive',watch);
    source.addEventListener('charts',event=>{
        watch();
        revision = 0;
        charts = JSON.parse(event.data);
        $('songs').replaceChildren(new Option('Waiting for Presenter'),...charts.map((s,i)=>new Option((i+1)+'. '+s.title)));
        $('songs').options[0].disabled = true;
    });
    source.addEventListener('cue',event=>{
        const next = JSON.parse(event.data);
        if (next.revision <= revision) return;
        revision = next.revision;
        const move = !cue || cue.index !== next.index || cue.section !== next.section || cue.follow !== next.follow;
        cue = next;
        status('Local · Connected');
        render(move && (following || cue.follow));
    });
    source.onerror = ()=>status('Disconnected · Retrying…',true);
    source.addEventListener('ended',()=>leave('Local room ended. Ask the host for the new PIN.'));
    source.addEventListener('full',()=>leave('Room full. Try again later.'));
}
$('join').onsubmit = async event => {
    event.preventDefault();
    const button = $('join').querySelector('button');
    button.disabled = true;
    try {
        const res = await fetch('/join',{method:'POST',headers:{'X-WorSync-Pin':$('pin').value},signal:AbortSignal.timeout(8000)});
        if (!res.ok) return leave(res.status===429 ? 'Wait a minute before trying again.' : 'Check the PIN and try again.');
        const ticket = await res.text();
        $('pin').value = '';
        try { sessionStorage.setItem('localTicket',ticket); } catch {}
        connect(ticket);
    } catch { leave('Check your Wi-Fi connection and try again.'); }
    finally { button.disabled = false; }
};
document.addEventListener('visibilitychange',()=>{
    if (!document.hidden && stream) {
        try { const ticket = sessionStorage.getItem('localTicket'); if (ticket) connect(ticket); } catch {}
    }
});
try { const ticket = sessionStorage.getItem('localTicket'); if (ticket) connect(ticket); } catch {}
