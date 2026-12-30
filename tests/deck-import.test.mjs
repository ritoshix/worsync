import test from 'node:test';
import assert from 'node:assert/strict';
import { dimensions, deckSlides } from '../js/deck-import.js';
import { arrangedSlides } from '../js/slide-organizer.js';

test('scale landscape and portrait pages without cropping', () => {
    assert.deepEqual(dimensions(640,360), {width:1920,height:1080,scale:3});
    assert.deepEqual(dimensions(480,640), {width:1440,height:1920,scale:3});
    assert.throws(() => dimensions(0,1));
    assert.throws(() => dimensions(Infinity,1));
});

test('one deck retains page order and distinct slide IDs in Presenter', () => {
    const deck = {id:'deck-test',pages:['deck-test-0','deck-test-1'],format:'PDF'};
    const slides = arrangedSlides(deck,deckSlides(deck));
    assert.deepEqual(slides.map(item=>item.mediaId),deck.pages);
    assert.notEqual(slides[0].uid,slides[1].uid);
    assert.equal(slides[1].text,'Page 2 of 2');
    assert.equal(deckSlides({...deck,format:'PPTX'})[1].text,'Slide 2 of 2');
    assert.deepEqual(deckSlides({...deck,pages:new Array(151)}),[]);
});
