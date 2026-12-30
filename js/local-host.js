import {shiftedKeyName} from './chart-music.js';

const $ = id=>document.getElementById(id);
export function localCharts(songs) {
    const byId = new Map();
    for (const chart of songs) {
        if (!chart || chart.kind || !chart.id || typeof chart.text !== 'string') continue;
        const {id,title,key,text,bpm} = chart;
        if (!byId.has(id)) byId.set(id,{id,title,key,text,bpm});
    }
    return [...byId.values()];
}

export function initLocalHost({read,begin,change}) {
    const bridge = window.worsyncDesktop?.localRoom;
    if (!bridge) return {active:()=>false, stop:()=>{}, publish:()=>{}, allows:()=>true};
    const panel = $('localHost'), network = $('lanNetwork'), info = $('lanInfo');
    panel.hidden = false;
    let charts, pending = false, last, follow = true;
    async function scan() {
        network.replaceChildren();
        try {
            const addresses = await bridge.networks();
            for (const {name,address} of addresses) network.add(new Option(name+' · '+address,address));
            info.textContent = addresses.length ? 'Use trusted Wi-Fi. Local HTTP traffic is unencrypted.' : 'Join a private Wi-Fi network or start a hotspot, then rescan.';
        } catch { info.textContent = 'Unable to list networks.'; }
    }
    panel.ontoggle = () => { if (panel.open && !charts && !pending) scan(); };
    $('lanScan').onclick = scan;
    function publish() {
        if (!charts) return;
        const {room} = read();
        const song = charts.find(s=>s.id === room?.currentSongId);
        const state = {id:song?.id,section:room?.activeSection,shift:room?.transposeOffset || 0,
            bpm:room?.songBpm || song?.bpm || 120,follow};
        const signature = JSON.stringify(state);
        if (last === signature) return;
        last = signature;
        $('lanCurrent').textContent = song ? song.title+' · '+(state.section || 'Ready') : 'Choose a song and go live.';
        $('lanKey').textContent = song ? shiftedKeyName(song.key,state.shift) : '—';
        $('lanBpm').value = state.bpm;
        for (const id of ['lanUp','lanDown','lanBpm','lanTempo']) $(id).disabled = !song;
        $('lanFollow').textContent = follow ? 'Follow on' : 'Follow off';
        $('lanFollow').setAttribute('aria-pressed',String(follow));
        bridge.publish(state);
    }
    function stop() {
        if (!charts) return;
        charts = last = null;
        bridge.stop().catch(()=>{});
        $('lanInvite').hidden = true;
        $('lanSetup').hidden = false;
        $('lanQR').removeAttribute('src');
        $('lanPin').textContent = $('lanUrl').textContent = '';
        info.textContent = 'Local sharing stopped.';
    }
    $('lanStop').onclick = () => {
        stop();
        change({});
    };
    $('lanStart').onclick = async () => {
        if (!network.value || pending || charts) return;
        const before = read();
        if (before.cloud) {
            info.textContent = 'Save your set, then choose Open saved set to leave cloud sync first.';
            return;
        }
        const usePlaylist = $('lanSource').value === 'playlist';
        const selected = localCharts(usePlaylist ? before.playlist : before.saved);
        if (!selected.length) {
            info.textContent = usePlaylist ? 'Add songs to your service playlist first.' : 'Save an offline room set while online first.';
            return;
        }
        pending = true;
        $('lanStart').disabled = true;
        try {
            const invite = await bridge.start(network.value,selected);
            if (!invite) return;
            if (read().cloud || read().generation !== before.generation) {
                await bridge.stop();
                info.textContent = 'Room changed. Start again.';
                return;
            }
            charts = selected;
            begin(selected,usePlaylist);
            last = null;
            follow = true;
            $('lanQR').src = invite.qr;
            $('lanUrl').textContent = invite.origin;
            $('lanPin').textContent = invite.pin;
            $('lanSetup').hidden = true;
            $('lanInvite').hidden = false;
            info.textContent = selected.length+' songs shared. Scan or open this address on the same Wi-Fi and enter the PIN.';
            publish();
            change({});
        } catch (error) {
            stop();
            info.textContent = /EADDRINUSE/.test(error.message) ? 'Port 41867 is already in use.' : 'Could not start local sharing. Check the selected network and set size.';
        } finally { pending = false; $('lanStart').disabled = false; }
    };
    $('lanFollow').onclick = () => { follow = !follow; publish(); };
    $('lanTempo').onclick = () => {
        if ($('lanBpm').reportValidity()) change({songBpm:Number($('lanBpm').value)});
    };
    for (const [button,step] of [['lanUp',1],['lanDown',-1]]) {
        $(button).onclick = () => change({transposeOffset:((Number(read().room.transposeOffset)||0)+step+12)%12});
    }
    return {active:()=>!!charts,stop,publish,allows:id=>!charts || charts.some(chart=>chart.id===id)};
}
