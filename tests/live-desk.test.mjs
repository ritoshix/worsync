import {test} from 'node:test';
import assert from 'node:assert/strict';
import {schedule} from '../js/live-desk.js';

const minute = 60000;
const items = [{id:'a'},{id:'b',minutes:7}];

test('legacy items get five minutes, forecasts follow the live item', () => {
    assert.deepEqual(schedule(items,0,null,0,minute), {
        times:[0,5*minute], end:12*minute, drift:0, projected:12*minute
    });
    assert.equal(schedule(items,0,'b',3*minute,4*minute).drift,-2);
    assert.equal(schedule(items,0,'b',7*minute,8*minute).projected,14*minute);
});

test('overruns continue moving the estimated finish even across midnight', () => {
    const start = (24*60-10)*minute;
    const result = schedule(items,start,'a',start,start+8*minute);
    assert.equal(result.drift,3);
    assert.equal(result.projected,start+15*minute);
});
