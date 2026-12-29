import test from 'node:test';
import assert from 'node:assert/strict';
import { remaining, timerLabel } from '../js/service-tools.js';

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
