import test from 'node:test';
import assert from 'node:assert/strict';
import { renderChartBody } from '../js/chart-music.js';

test('standalone chords own their newline and inline chords preserve lyric spacing', () => {
    const html = renderChartBody('  > C G/B\nOne <Am>two\n\nThree', 2, false);
    assert.equal(html, '<span class="chord-row"><span class="chord-line"> D A/C#</span>\n</span>One <span class="chord-line font-bold">Bm</span>two\n\nThree');
});

test('chart markup escapes song content and keeps the final row intact', () => {
    const html = renderChartBody('A & B\n> C <script>', 0, false);
    assert.equal(html, 'A &amp; B\n<span class="chord-row"><span class="chord-line"> C &lt;script&gt;</span></span>');
});
