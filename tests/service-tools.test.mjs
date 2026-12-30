import test from 'node:test';
import assert from 'node:assert/strict';
import { remaining, timerLabel, monitorCue } from '../js/service-tools.js';

test('running countdown tracks the deadline across delayed updates and holds at zero', t => {
    const clock = t.mock.method(Date, 'now', () => 1000);
    const timer = { end: 61001 };
    assert.equal(timerLabel(remaining(timer)), '01:01');
    clock.mock.mockImplementation(() => 61000);
    assert.equal(timerLabel(remaining(timer)), '00:01');
    clock.mock.mockImplementation(() => 65000);
    assert.equal(timerLabel(remaining(timer)), '00:00');
});

test('paused countdown keeps the saved duration', () => {
    assert.equal(timerLabel(remaining({ end: null, seconds: 5999 })), '99:59');
});

test('monitor looks ahead only when the visible slide and design match the selection', () => {
    const slides = [{ uid: 'a', text: 'Intro' }, { uid: 'b', text: 'Verse' }, { uid: 'c', text: 'End' }];
    const live = { ...slides[0], songId: 'song', design: { size: 120 } };
    const state = monitorCue(slides, 0, 'song', live, { size: 120 });
    assert.deepEqual(state, { liveIndex: 0, nextIndex: 1, lookAhead: true, cue: slides[1] });
    assert.equal(monitorCue(slides, 2, 'song', live, live.design).cue, slides[2]);
    assert.equal(monitorCue(slides, 0, 'song', live, { size: 130 }).cue, slides[0]);
    assert.equal(monitorCue(slides, 0, 'song', null).liveIndex, -1);
    assert.equal(monitorCue(slides, 0, 'other', live).nextIndex, -1);
    assert.equal(monitorCue(slides, 2, 'song', { ...live, ...slides[2] }).nextIndex, -1);
});
