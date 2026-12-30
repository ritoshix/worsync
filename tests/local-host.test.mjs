import test from 'node:test';
import assert from 'node:assert/strict';
import {localCharts} from '../js/local-host.js';

test('LAN sets exclude non-song service items, private metadata and duplicate songs', () => {
    const song={id:'a',title:'A',key:'D',text:'[Intro]',bpm:105};
    assert.deepEqual(localCharts([{...song,notes:'private'}, {...song,kind:'scripture',id:'b'},song,{id:'c'}]),[song]);
});
