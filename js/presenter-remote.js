// One outstanding command per host. No polling, additional listeners or slide content.
const $ = id => document.getElementById(id);
const sessionLife = 4 * 60 * 60 * 1000;
const timeout = 10000;
const actions = ['slidePrevious','slideNext','takeLive','playlistPrevious','playlistNext',
    'blankProjector','clearText','freezeOutput','showLogo','pauseMovie','restartMovie'];

export function activeHost(room,user) {
    return !!user?.uid && !user.isAnonymous && room?.hostUid === user.uid &&
        !['ended','deleting'].includes(room.status);
}

export function validCommand(remote, session, now = Date.now()) {
    const request = remote?.request;
    return !!session && remote?.session === session && remote.until > now &&
        typeof request?.id === 'string' && !!request.id && request.id !== remote.reply?.id &&
        (request.action === 'check' || actions.includes(request.action)) &&
        Number.isFinite(request.at) && Math.abs(now - request.at) < timeout;
}

// Check the room owner and session again inside every transaction, including retries.
async function change(context, build) {
    const {db, ref, user, runTransaction} = context();
    if (!ref || !navigator.onLine) throw Error('Live connection required.');
    await runTransaction(db, async tx => {
        const room = (await tx.get(ref)).data();
        const current = context();
        if (!navigator.onLine || current.ref?.id !== ref.id || current.user?.uid !== user?.uid ||
            !activeHost(room,current.user)) throw Error('Host connection changed.');
        const next = build(room.presenterRemote);
        if (next !== undefined) tx.update(ref, {presenterRemote:next});
    });
}

export function initReceiver(context, read, perform) {
    const toggle = $('enableRemote'), note = $('receiverStatus');
    let session, last, timer, switching = false, operating = false;
    let revision, signature, waiting;
    function state() {
        const {index,total,item,count,studio,video,logo,identity} = read();
        const enabled = actions.filter(id => !$(id).disabled &&
            (!['pauseMovie','restartMovie'].includes(id) || video) && (id !== 'showLogo' || logo));
        const pressed = enabled.filter(id => $(id).getAttribute('aria-pressed') === 'true');
        const summary = {index,total,item,count,studio,enabled,pressed,
            output:$('outputState').textContent,play:video ? $('pauseMovie').textContent : ''};
        // Only a random revision leaves the laptop, never the chart or filename.
        const next = JSON.stringify([identity,summary]);
        if (next !== signature) {
            signature = next;
            revision = crypto.randomUUID();
        }
        return {...summary, revision};
    }
    function draw() {
        toggle.textContent = session ? 'Disable phone remote' : 'Enable phone remote';
        toggle.setAttribute('aria-pressed',String(!!session));
        toggle.disabled = switching || (!session && !context().ref);
    }
    function reset(message = 'Off · Sign in to the same host account on both devices.') {
        clearTimeout(timer);
        session = last = waiting = null;
        note.textContent = message;
        draw();
    }
    function disable() {
        const old = session;
        reset();
        if (old) change(context, remote => remote?.session === old ? null : undefined).catch(()=>{});
    }
    toggle.onclick = async () => {
        if (session) return disable();
        if (context().user?.isAnonymous) {
            note.textContent = 'Sign in to WorSync on both devices before hosting the room.';
            return;
        }
        switching = true;
        draw();
        const id = crypto.randomUUID();
        const until = Date.now()+sessionLife;
        session = id;
        try {
            await change(context, () => {
                if (session !== id) throw Error();
                return {session:id,until};
            });
            if (session !== id) return;
            note.textContent = 'Enabled for 4 hours. Open Remote on the host phone.';
            timer = setTimeout(disable,sessionLife);
        } catch {
            if (session === id) reset('Could not enable the remote. Check the host connection.');
        } finally { switching = false; draw(); }
    };
    async function receive(remote) {
        if (!session || switching) return;
        if (remote?.session !== session || remote.until <= Date.now()) return reset('Remote session ended.');
        if (!validCommand(remote,session) || last === remote.request.id || !navigator.onLine) return;
        // A phone can see the acknowledgement just before our transaction resolves.
        if (operating) { waiting = remote; return; }
        const {id,action,revision:expected} = remote.request;
        last = id;
        operating = true;
        const target = session;
        let result = 'Ready';
        try {
            const before = state();
            if (action !== 'check') {
                if (expected !== before.revision) result = 'Presenter changed. Check the new position and try again.';
                else if (!before.enabled.includes(action) || document.querySelector('dialog[open]') || context().busy)
                    result = 'Presenter busy or control unavailable.';
                else {
                    try { result = await perform(action) ? 'Done' : 'Could not complete the action.'; }
                    catch { result = 'Presenter could not complete the action.'; }
                }
            }
            if (target !== session) return;
            const reply = {id,result,...state()};
            await change(context, current => {
                if (target !== session || current?.session !== target || current.request?.id !== id) return;
                return {session:target,until:current.until,reply};
            });
            if (target === session) note.textContent = 'Phone remote enabled · '+result;
        } catch {
            if (target === session) reset('Remote disconnected. Enable again to reconnect.');
        } finally {
            operating = false;
            if (waiting) {
                const next = waiting;
                waiting = null;
                receive(next);
            }
        }
    }
    window.addEventListener('offline',()=>reset('Offline. Enable again after reconnecting.'));
    window.addEventListener('pagehide',disable);
    reset();
    return {draw,receive,reset};
}

export function initPhoneRemote(context) {
    const dialog = $('remoteDialog'), status = $('remoteStatus'), button = $('phoneRemote');
    const buttons = [...dialog.querySelectorAll('[data-remote]')];
    let pending, timer, expiry, session, state, online = false;
    function render(message) {
        if (message) status.textContent = message;
        $('remotePosition').textContent = state ? [
            state.item && 'Item '+state.item+' / '+state.count,
            state.total && 'Slide '+state.index+' / '+state.total,
            state.output
        ].filter(Boolean).join(' · ') : 'Presenter';
        $('remoteMode').textContent = !state ? '' : state.studio
            ? 'Studio on · Arrows preview slides. Tap Go live to show them.'
            : 'Direct live · Arrows change the audience screen immediately.';
        for (const control of buttons) {
            const id = control.dataset.remote;
            control.disabled = !!pending || !online || !session || (id !== 'check' && !state?.enabled.includes(id));
            if (['blankProjector','showLogo','freezeOutput','clearText'].includes(id))
                control.setAttribute('aria-pressed',String(!!state?.pressed.includes(id)));
            if (id === 'pauseMovie') control.textContent = state?.play || 'Pause';
            if (['pauseMovie','restartMovie'].includes(id)) control.hidden = !state?.play;
        }
    }
    function stop(message) {
        clearTimeout(timer);
        state = pending = null;
        render(message);
    }
    function offline() {
        online = false;
        stop('Remote unavailable while disconnected.');
    }
    function sync(room) {
        const {user,ref} = context();
        const eligible = !!ref && activeHost(room,user);
        button.classList.toggle('hidden',!eligible);
        if (!eligible) {
            clearTimeout(expiry);
            session = null;
            dialog.close();
            return offline();
        }
        const reconnecting = !online;
        online = navigator.onLine;
        const remote = room.presenterRemote;
        const next = remote?.until > Date.now() ? remote.session : null;
        if (session !== next || reconnecting) {
            clearTimeout(expiry);
            if (next) expiry = setTimeout(() => {
                session = null;
                stop('Remote expired. Enable it again on the laptop.');
            },Math.min(sessionLife,remote.until-Date.now()));
            session = next;
            stop(next ? 'Tap Refresh to check Presenter.' : 'Enable phone remote under Room and host controls on the laptop.');
        }
        if (!session) return render('Enable phone remote under Room and host controls on the laptop.');
        if (pending && remote.reply?.id === pending) {
            clearTimeout(timer);
            pending = null;
            state = remote.reply;
            render(state.result);
        } else render();
    }
    async function send(action) {
        if (pending || !session || !online || !navigator.onLine) return;
        const target = session;
        const request = {action,id:crypto.randomUUID(),at:Date.now(),revision:state?.revision || ''};
        pending = request.id;
        render('Waiting for Presenter…');
        timer = setTimeout(()=>stop('No confirmation. Check Presenter and refresh before retrying.'),timeout);
        try {
            await change(context, remote => {
                if (!online || pending !== request.id || target !== remote?.session ||
                    !validCommand({...remote,request},target) || validCommand(remote,target)) throw Error();
                return {session:target,until:remote.until,request};
            });
        } catch {
            if (pending === request.id) stop('Remote unavailable. Check the laptop and refresh.');
        }
    }
    for (const control of buttons) control.onclick = () => send(control.dataset.remote);
    button.onclick = () => {
        dialog.showModal();
        if (online && session && !pending) send('check');
    };
    window.addEventListener('offline',offline);
    return {sync,offline};
}
