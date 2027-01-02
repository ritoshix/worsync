import test from 'node:test';
import assert from 'node:assert/strict';
import { remember, indexedSongs, libraryPlan, appendSongs } from '../js/library-tools.js';

const a = { id:'a', text:'First', title:'First' };
const b = { id:'b', text:'Second', title:'Second' };

test('viewed charts are unique, most recent first, and bounded', () => {
    const ids = Array.from({ length: 24 }, (_, index) => String(index));
    const next = remember(ids, '8');
    assert.equal(next.length, 20);
    assert.equal(next[0], '8');
    assert.equal(new Set(next).size, 20);
});

test('lists ignore missing charts and resolve updated songs in saved order', () => {
    const edited = { ...a, title: 'Updated' };
    assert.deepEqual(indexedSongs(['b','missing','a'], [a,b], [edited]), [b,edited]);
});

test('plans preserve order and full offline charts in Presenter format', () => {
    let id = 0;
    const plan = libraryPlan('Sunday', '2026-10-04', [b,a], {id:'p'}, () => String(++id));
    assert.equal(plan.id, 'p');
    assert.deepEqual(plan.items, [{id:'1',chart:b},{id:'2',chart:a}]);
    assert.throws(() => libraryPlan('Empty', '', []));
});

test('room append skips existing songs, preserves live settings and handles legacy rooms', () => {
    const room = {setlist:['b'], setlistSongs:[b], currentSongId:'b', transposeOffset:2};
    assert.deepEqual(appendSongs(room,[a,b]), {setlist:['b','a'], setlistSongs:[b,a]});
    assert.equal(appendSongs(room,[b]), null);
    assert.deepEqual(appendSongs({setlist:['b']},[a]), {setlist:['b','a']});
    assert.deepEqual(appendSongs({setlist:[],setlistSongs:[b]},[a]), {setlist:['a'],setlistSongs:[a]});
    assert.equal(room.currentSongId,'b');
});

import { personalBackup, restoreBackup } from '../js/library-tools.js';
function store(seed) {
    const map = new Map(Object.entries(seed));
    return {map, getItem:key=>map.get(key) ?? null, setItem:(key,value)=>map.set(key,value), removeItem:key=>map.delete(key)};
}
test('portable backup merges songs, plans and settings without room, login or upload data', () => {
    const first = {...a, key:'C'}, second = {...b, key:'D'};
    const source = store({
        worsync_personal_setlist: JSON.stringify([first]),
        worsync_pending_songs: JSON.stringify([first,second]),
        worsync_service_plans:JSON.stringify([libraryPlan('Evening','',[second],null,()=> 'id')]),
        worsync_capo_fret:'3', worsync_active_room:'private', firebase:'private'
    });
    const backup = personalBackup(source);
    assert.doesNotMatch(JSON.stringify(backup), /private/);
    const target = store({worsync_personal_setlist:JSON.stringify([{...first,title:'Local'}])});
    assert.equal(restoreBackup(target,backup,()=>false),false);
    assert.equal(target.map.size,1);
    for (let i=0;i<2;i++) restoreBackup(target,backup,()=>true);
    assert.deepEqual(JSON.parse(target.getItem('worsync_personal_setlist')).map(s=>s.title),['Local','Second']);
    assert.equal(JSON.parse(target.getItem('worsync_service_plans')).length,1);
    assert.equal(target.getItem('worsync_capo_fret'),'3');
    assert.equal(target.getItem('worsync_pending_songs'),null);
});
test('restore validates before writing and rolls back on quota errors', () => {
    const target = store({worsync_capo_fret:'1'});
    const backup = personalBackup(target);
    assert.throws(()=>restoreBackup(target,{...backup,songs:[{}]},()=>true));
    backup.settings.worsync_capo_fret=4;
    const write = target.setItem;
    target.setItem=(key,value)=>{ if(key==='worsync_service_plans') throw Error(); write(key,value); };
    assert.throws(()=>restoreBackup(target,backup,()=>true),/storage/);
    assert.deepEqual([...target.map],[['worsync_capo_fret','1']]);
});
