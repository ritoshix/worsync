const $ = id => document.getElementById(id);
const roles = ['Vocals','Acoustic guitar','Electric guitar','Bass','Keys','Drums','Worship leader','Other'];
const personalKey = uid => 'worsync_musician_' + uid;
const syncKey = uid => 'worsync_last_sync_' + uid;
const validPalette = value => !value || /^#[\da-f]{6},#[\da-f]{6}$/i.test(value);
const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const read = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};

export function validProfile(p) {
    return p && typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 50 &&
        roles.includes(p.instrument) && inRange(p.capo,0,11) && inRange(p.transpose,-6,5) &&
        inRange(p.size,11,26) && typeof p.lyrics === 'boolean' && ['dark','light'].includes(p.theme) &&
        ['dark','light'].every(k => typeof p[k] === 'string' && validPalette(p[k])) &&
        Array.isArray(p.favorites) && p.favorites.length <= 2000 &&
        p.favorites.every(id => typeof id === 'string' && id.length > 0 && id.length <= 1500);
}

// The first pull uses the existing cloud profile and combines stars. Later
// syncs preserve independent edits, including unstars from either device.
export function mergeProfile(local, remote, base, conflictChoice) {
    if (!validProfile(local) || (remote && !validProfile(remote))) throw Error('invalid-profile');
    if (!remote) return local;
    const prior = validProfile(base) ? base : null;
    const result = {};
    for (const field of ['name','instrument','capo','transpose','size','lyrics','theme','dark','light']) {
        const mine = prior && local[field] !== prior[field];
        const conflict = mine && remote[field] !== prior[field] && remote[field] !== local[field];
        if (conflict && !conflictChoice) throw Error('conflict');
        result[field] = mine && (!conflict || conflictChoice === 'device') ? local[field] : remote[field];
    }
    const before = new Set(prior?.favorites), here = new Set(local.favorites), there = new Set(remote.favorites);
    result.favorites = [...new Set([...here,...there])].filter(id => !before.has(id) || (here.has(id) && there.has(id)));
    if (!validProfile(result)) throw Error('invalid-profile');
    return result;
}

export function initMusicians({ sdk, db, auth, apply, favoritesKey }) {
    const dialog = $('musicianDialog'), status = $('musicianStatus');
    const { doc, collection, runTransaction, query, where, getDocsFromServer, setDoc } = sdk;
    let account, busy = false;
    const options = (id, items) => $(id).replaceChildren(...items.map(v => new Option(v, v)));
    options('musicianRole', roles);
    options('profileCapo', Array.from({length:12}, (_,i) => i));
    options('profileShift', Array.from({length:12}, (_,i) => i-6));
    options('profileSize', Array.from({length:16}, (_,i) => i+11));
    function fill(p) {
        $('musicianName').value = p.name || '';
        $('musicianRole').value = p.instrument || 'Vocals';
        $('profileCapo').value = p.capo;
        $('profileShift').value = p.transpose;
        $('profileSize').value = p.size;
        $('profileLyrics').checked = p.lyrics;
        const time = read(syncKey(account), {}).time;
        $('profileSyncInfo').textContent = time ? 'Last sync · ' + new Date(time).toLocaleString() : 'Not synced in this browser.';
    }
    function identity() {
        const name = $('musicianName').value.trim();
        if (!name) throw Error('name');
        return { name, instrument: $('musicianRole').value };
    }
    function draft() {
        return {
            name: $('musicianName').value.trim(), instrument: $('musicianRole').value, capo: +$('profileCapo').value, transpose: +$('profileShift').value,
            size: +$('profileSize').value, lyrics: $('profileLyrics').checked,
            theme: document.documentElement.dataset.theme,
            dark: localStorage.getItem('worsync_colors_dark') || '',
            light: localStorage.getItem('worsync_colors_light') || '',
            favorites: read(favoritesKey(), [])
        };
    }
    function save(p, synced) {
        localStorage.setItem(personalKey(account), JSON.stringify({name:p.name, instrument:p.instrument}));
        if (synced) {
            localStorage.setItem('worsync_theme', p.theme);
            for (const mode of ['dark','light']) localStorage.setItem('worsync_colors_'+mode, p[mode]);
            localStorage.setItem('worsync_favorites_'+account, JSON.stringify(p.favorites));
        }
        localStorage.setItem('worsync_capo_fret', p.capo);
        localStorage.setItem('worsync_personal_transpose', p.transpose);
        localStorage.setItem('worsync_lyric_size', p.size);
        localStorage.setItem('worsync_lyrics_only', p.lyrics ? '1' : '0');
        if (synced) localStorage.setItem(syncKey(account), JSON.stringify({data:p,time:Date.now()}));
        apply(p);
        fill(p);
    }
    function check(uid) {
        if (!uid || auth.currentUser?.uid !== uid || auth.currentUser.isAnonymous || account !== uid) throw Error('account');
    }
    async function run(task, online = true) {
        if (busy) return;
        const uid = account;
        busy = true;
        $('musicianFields').disabled = true;
        status.textContent = 'Working…';
        try {
            check(uid);
            if (online && !navigator.onLine) throw Error('offline');
            const message = await task(uid);
            check(uid);
            status.textContent = message || '';
        } catch (err) {
            const messages = {
                name:'Enter your display name first.', offline:'Reconnect to use cloud features.',
                account:'Sign in again.', 'invalid-profile':'Check your profile and the 2,000 favorite limit.',
                team:'Enter both the church and team names.', code:'Paste the complete team code.',
                'permission-denied':'Access denied. Check the team code, membership and deployed Firestore rules.',
                full:'This team already has 100 members.', outdated:'Team changed. Refresh and try again.',
                QuotaExceededError:'Device storage is full. Free space and retry.'
            };
            if (account === uid) status.textContent = messages[err.name] || messages[err.code] || messages[err.message]
                || 'Could not complete this action. Check your connection and try again.';
        } finally { busy = false; $('musicianFields').disabled = false; }
    }
    $('openMusician').onclick = () => {
        const user = auth.currentUser;
        if (!user || user.isAnonymous || busy) return;
        account = user.uid;
        $('churchPanel').open = false;
        $('myTeams').replaceChildren();
        for (const id of ['churchName','bandName','teamCode']) $(id).value = '';
        status.textContent = '';
        fill({name: user.displayName, ...read(personalKey(account), {}),
            capo: Number(localStorage.worsync_capo_fret || 0), transpose: Number(localStorage.worsync_personal_transpose || 0),
            size: Number(localStorage.worsync_lyric_size || 15), lyrics: localStorage.worsync_lyrics_only === '1'});
        dialog.showModal();
    };
    window.addEventListener('worsync-account-change', () => {
        if (account && auth.currentUser?.uid !== account) {
            account = null;
            dialog.close();
            $('myTeams').replaceChildren();
        }
    });
    $('saveMusician').onclick = () => run(() => {
        identity();
        save(draft(), false);
        return 'Saved on this device.';
    }, false);
    $('syncMusician').onclick = () => run(async uid => {
        const previous = read(syncKey(uid), {}).data;
        if (!previous && !confirm('Combine this device’s favorites with your account? If a cloud profile exists, its settings will be applied here. Otherwise your current settings will be uploaded.')) return;
        const local = draft();
        const ref = doc(db,'musicianProfiles',uid);
        const sync = choice => runTransaction(db, async tx => {
            const remote = (await tx.get(ref)).data();
            check(uid);
            if (!local.name && !remote?.name) throw Error('name');
            const merged = mergeProfile({...local,name:local.name || remote.name}, remote, previous, choice);
            if (!remote || Object.keys(merged).some(k => JSON.stringify(merged[k]) !== JSON.stringify(remote[k])))
                tx.set(ref,merged);
            return merged;
        });
        let result;
        try { result = await sync(); }
        catch (error) {
            if (error.message !== 'conflict') throw error;
            check(uid);
            const mine = confirm('Some settings changed on both devices. OK keeps this device’s conflicting values. Cancel uses the cloud values.');
            result = await sync(mine ? 'device' : 'cloud');
        }
        check(uid);
        save(result, true);
        return 'Synced · ' + result.favorites.length + ' favorites.';
    });

    const teamRef = id => doc(db,'worshipTeams',id);
    const request = (id,uid) => doc(db,'worshipTeams',id,'requests',uid);
    const text = (tag,value) => {
        const el = document.createElement(tag);
        el.textContent = value;
        return el;
    };
    function action(parent, label, task) {
        const button = text('button',label);
        button.className = 'btn btn-ghost btn-sm';
        button.onclick = () => run(task);
        parent.append(button);
    }
    async function changeTeam(uid, id, member, action) {
        await runTransaction(db, async tx => {
            const ref = teamRef(id);
            const team = (await tx.get(ref)).data();
            check(uid);
            if (!team || (team.owner !== uid && (member !== uid || action !== 'remove'))) throw Error('outdated');
            const ids = team.ids.filter(value => value !== member);
            const members = {...team.members};
            if (action === 'remove') {
                if (member === team.owner) throw Error('outdated');
                delete members[member];
            } else {
                const pending = request(id,member);
                const data = (await tx.get(pending)).data();
                if (!data) throw Error('outdated');
                tx.delete(pending);
                if (action === 'decline') return;
                if (ids.length >= 100) throw Error('full');
                ids.push(member);
                members[member] = data;
            }
            tx.update(ref,{ids,members});
        });
        await refresh(uid);
        return 'Roster updated.';
    }
    async function refresh(uid) {
        const snapshot = await getDocsFromServer(query(collection(db,'worshipTeams'),where('ids','array-contains',uid)));
        check(uid);
        const list = $('myTeams');
        list.replaceChildren();
        if (!snapshot.size) list.append(text('p','No teams yet. Create one or request to join.'));
        for (const entry of snapshot.docs) {
            const team = entry.data(), owner = team.owner === uid;
            const card = document.createElement('article');
            card.append(text('strong', team.name),text('p',team.church+' · '+team.ids.length+' members'));
            if (owner) {
                card.append(text('p','Private team code'),text('code',entry.id));
                action(card,'Copy code',async () => {
                    await navigator.clipboard.writeText(entry.id);
                    return 'Code copied. Share privately.';
                });
            }
            function row(person, id, pending) {
                const el = document.createElement('div');
                el.className = 'person';
                el.append(text('span',String(person?.name || 'Member')+' · '+String(person?.instrument || '')+(id === team.owner ? ' · Leader' : '')));
                if (pending) {
                    action(el,'Approve',() => changeTeam(uid,entry.id,id,'approve'));
                    action(el,'Decline',() => changeTeam(uid,entry.id,id,'decline'));
                } else if (id !== team.owner && (owner || uid === id)) {
                    const label = owner ? 'Remove' : 'Leave';
                    action(el,label,() => confirm(label+' this membership?') ? changeTeam(uid,entry.id,id,'remove') : '');
                }
                card.append(el);
            }
            for (const id of team.ids) row(team.members[id],id,false);
            action(card,'Update my role',async () => {
                const person = identity();
                const ref = teamRef(entry.id);
                await runTransaction(db, async tx => {
                    const latest = (await tx.get(ref)).data();
                    check(uid);
                    if (!latest?.ids.includes(uid)) throw Error('outdated');
                    tx.update(ref,{members:{...latest.members,[uid]:person}});
                });
                await refresh(uid);
                return 'Name and instrument updated for this team.';
            });
            if (owner) {
                action(card,'Rename',async () => {
                    const name = prompt('Team name', team.name)?.trim();
                    if (!name || name === team.name) return;
                    if (name.length > 60) return 'Please use 60 characters or fewer.';
                    await sdk.updateDoc(teamRef(entry.id),{name});
                    await refresh(uid);
                    return 'Team renamed.';
                });
                action(card,'Review requests',async () => {
                    const requests = await getDocsFromServer(collection(db,'worshipTeams',entry.id,'requests'));
                    check(uid);
                    card.querySelectorAll('[data-request]').forEach(el => el.remove());
                    for (const doc of requests.docs) {
                        row(doc.data(),doc.id,true);
                        card.lastElementChild.dataset.request = '';
                    }
                    return requests.size ? 'Review requests below.' : 'No pending requests.';
                });
            }
            list.append(card);
        }
    }
    $('refreshTeams').onclick = () => run(refresh);
    $('churchPanel').ontoggle = () => { if ($('churchPanel').open) run(refresh); };
    $('createTeam').onclick = () => run(async uid => {
        const church = $('churchName').value.trim(), name = $('bandName').value.trim();
        if (!church || !name) throw Error('team');
        const person = identity();
        await setDoc(teamRef(crypto.randomUUID()), {church,name,owner:uid,ids:[uid],members:{[uid]:person}});
        $('churchName').value = $('bandName').value = '';
        await refresh(uid);
        return 'Team created. Share its code privately.';
    });
    $('joinTeam').onclick = () => run(async uid => {
        const code = $('teamCode').value.trim().toLowerCase();
        if (!/^[a-f0-9-]{36}$/.test(code)) throw Error('code');
        await setDoc(request(code,uid),identity());
        $('teamCode').value = '';
        return 'Request sent. Refresh teams after leader approval.';
    });
}
