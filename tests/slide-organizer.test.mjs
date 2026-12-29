import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangedSlides } from '../js/slide-organizer.js';

const song = { id: 'example', text: 'Original' };
const slides = [
    { section: 'Verse', text: 'First line', raw: ['> G', 'First line'] },
    { section: 'Bridge', text: 'Second line', raw: ['Second line'] }
];
const items = [
    { source: 1, uid: '1', text: 'Second line' },
    { source: 0, uid: 'copy', text: 'Edited line' }
];

test('a saved local arrangement keeps original sections and chord lines', () => {
    const saved = JSON.stringify({ text: song.text, items });
    globalThis.localStorage = { getItem: key => key === 'worsync_arrangement_example' ? saved : null };
    const result = arrangedSlides(song, slides);
    assert.deepEqual(result.map(s => s.section), ['Bridge', 'Verse']);
    assert.equal(result[1].text, 'Edited line');
    assert.equal(result[1].edited, true);
    assert.deepEqual(result[1].raw, slides[0].raw);
    assert.equal(slides[0].text, 'First line');
    for (const other of [{ ...song, text: 'Changed' }, { ...song, id: 'different' }]) {
        assert.equal(arrangedSlides(other, slides)[0].text, 'First line');
    }
});

test('invalid local drafts fall back to the original deck', () => {
    for (const saved of ['{', JSON.stringify({text: song.text, items: [{ ...items[0], source: 8 }]})]) {
        globalThis.localStorage = { getItem: () => saved };
        assert.deepEqual(arrangedSlides(song, slides).map(s => s.uid), ['0', '1']);
    }
});
