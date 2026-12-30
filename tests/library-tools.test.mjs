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
