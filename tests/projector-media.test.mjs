import test from 'node:test';
import assert from 'node:assert/strict';
import { isMedia, positionAt } from '../js/projector-media.js';

test('cached photo, video and document cues use standalone projection', () => {
    for (const kind of ['image', 'video', 'deck']) {
        assert.equal(isMedia({kind, mediaId:'file_123-abc'}), true);
        assert.equal(isMedia({kind, mediaId:'../file'}), false);
        assert.equal(isMedia({kind}), false);
    }
    assert.equal(isMedia({kind:'announcement', mediaId:'photo'}), false);
    assert.equal(isMedia(null), false);
});

test('projector windows share elapsed playback time and pause position', () => {
    assert.equal(positionAt(null), 0);
    assert.equal(positionAt({offset:3, start:0}, 5000), 3);
    assert.equal(positionAt({offset:3, start:1000}, 2500), 4.5);
    assert.equal(positionAt({offset:3, start:1000}, 900), 3);
});
