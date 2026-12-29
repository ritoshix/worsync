import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDesign, designSlideKey } from '../js/studio.js';

const slide = { uid: '1', section: 'Verse' };
const duplicate = { uid: 'copy', section: 'Verse' };

test('legacy styles still apply to all slides', () => {
    assert.deepEqual(resolveDesign({ size: '110' }, slide), { size: '110' });
});

test('per-slide styles stay isolated and notes never enter the projector design', () => {
    const id = designSlideKey(slide);
    const saved = { color: 'white', scopedOnly: true, notes: { [id]: 'private' },
        overrides: { [id]: { color: 'gold' } } };
    assert.deepEqual(resolveDesign(saved, slide), { color: 'gold' });
    assert.equal(resolveDesign(saved, duplicate), null);
    saved.scopedOnly = false;
    assert.deepEqual(resolveDesign(saved, duplicate), { color: 'white' });
});
