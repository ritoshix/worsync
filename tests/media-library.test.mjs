import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaEntry, mediaResponse } from '../js/media-library.js';

test('older downloads keep their type and can be selected by their original key', () => {
    const item = mediaEntry('/studio-media/abc123', new Headers({'content-type':'video/webm'}));
    assert.equal(item.id, 'abc123');
    assert.equal(item.kind, 'video');
    assert.equal(item.source, 'Earlier download');
});

test('Pixabay credits survive caching without saving relay URLs', () => {
    const response = mediaResponse(new Blob(['data'], {type:'video/mp4'}),
        { tags:'sunrise', duration:7, author:'José', source:'unused-relay' });
    assert.equal(response.headers.get('content-type'), 'video/mp4');
    assert.doesNotMatch(response.headers.get('x-worsync-media'), /unused-relay/);
    const item = mediaEntry('/studio-media/file', response.headers);
    assert.equal(item.author, 'José');
    assert.equal(item.duration, 7);
    assert.equal(item.source, 'Pixabay');
});

test('local files preserve their original names', () => {
    const file = new File(['data'], 'Worship 🌤.png', { type: 'image/png' });
    const item = mediaEntry('/studio-media/image', mediaResponse(file).headers);
    assert.equal(item.name, file.name);
    assert.equal(item.kind, 'image');
    assert.equal(item.source, 'Local');
});
