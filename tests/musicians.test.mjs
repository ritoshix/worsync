import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeProfile, validProfile } from '../js/musicians.js';

const base = {name:'Player', instrument:'Drums', capo:0, transpose:-1, size:14, lyrics:false,
    theme:'dark', dark:'#111111,#ffffff', light:'', favorites:['a','b']};

test('first sync imports the account profile without losing local favorites', () => {
    const result = mergeProfile({...base, capo:4, favorites:['x']},base);
    assert.deepEqual(result,{...base,favorites:['x','a','b']});
});

test('independent preference edits, stars and removals merge across browsers', () => {
    const result = mergeProfile({...base,capo:3,favorites:['a','c']},
        {...base,size:22,favorites:['b','d']},base);
    assert.deepEqual(result,{...base,capo:3,size:22,favorites:['c','d']});
});

test('overlapping edits require a choice, without discarding unrelated edits', () => {
    const local = {...base,capo:3,size:20}, cloud = {...base,capo:1,lyrics:true};
    assert.throws(()=>mergeProfile(local,cloud,base),/conflict/);
    assert.deepEqual(mergeProfile(local,cloud,base,'device'),{...local,lyrics:true});
    assert.deepEqual(mergeProfile(local,cloud,base,'cloud'),{...cloud,size:20});
});

test('reject unsafe or unsupported profile data before applying it', () => {
    for (const edit of [{favorites:[{}]}, {dark:'bad'}, {size:55}, {instrument:'unknown'}, {capo:-3}])
        assert.equal(validProfile({...base,...edit}),false);
});
