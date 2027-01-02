import test from 'node:test';
import assert from 'node:assert/strict';
import { cueLabel, presenceLabel } from '../js/performance.js';
import { convertPastedChart, duplicateChart } from '../js/chart-import.js';

test('room messages expire and a count-in belongs to the active song only', () => {
    const cue = {type:'count', songId:'a', until:5000};
    assert.equal(cueLabel(cue,'a',2200),'Start in 3');
    assert.equal(cueLabel(cue,'b',2200),'');
    assert.equal(cueLabel(cue,'a',5050),'Go');
    assert.equal(cueLabel(cue,'a',6300),'');
    const message = {type:'message', text:'Watch the leader', until:8000};
    assert.equal(cueLabel(message,'a',4000),message.text);
    assert.equal(cueLabel(message,'a',8000),'');
    assert.equal(cueLabel({until:'bad'},'a',100),'');
});

test('check-in age does not imply permanent disconnect', () => {
    assert.deepEqual([15000,50000,70000].map(presenceLabel), ['Recent','Delayed','Inactive']);
});

test('converter keeps tab columns and separates inferred keys from metadata', () => {
    const chart = convertPastedChart('Trial – Team\nTempo: 95 BPM\nV1\nC\tG/B\tC\n[C]Test [G]line\nPre Chorus 2 x2\n[ch]F♯m[/ch] text\nC');
    assert.equal(chart.title,'Trial');
    assert.equal(chart.artist,'Team');
    assert.equal(chart.bpm,95);
    assert.equal(chart.key,undefined);
    assert.equal(chart.suggestedKey,'C');
    assert.equal(chart.text,'[Verse 1]\n> C   G/B C\n<C>Test <G>line\n[Pre Chorus 2 x2]\n<F#m> text\n> C');
    assert.equal(convertPastedChart(chart.text).text,chart.text);
});

test('explicit metadata, existing charts, capo and duplicate handling', () => {
    const source = '{title: Trial}\n{artist: Team}\n{key: Bb}\n[Verse]\n> C  G/B C\nTest';
    const chart = convertPastedChart(source);
    assert.equal(chart.key,'Bb');
    assert.equal(chart.suggestedKey,null);
    assert.equal(convertPastedChart('Capo: 2\nAm G Am').suggestedKey,null);
    assert.equal(duplicateChart(chart,[{title:'Trial!',artist:'TEAM'}]),true);
    assert.equal(duplicateChart(chart,[{title:'Trial',artist:'Other'}]),false);
});

test('import review rejects links, binary and oversize input and targets repeated sections', async () => {
    const { importDraft, sectionLinks } = await import('../js/chart-import.js');
    for (const invalid of ['https://example.org/chart', 'Title: Empty', 'a\0b', 'a'.repeat(30001)]) {
        assert.throws(() => importDraft(invalid));
    }
    const song = importDraft('Example Chords by Team\r\nKey: Bb\nBPM: 98\nChorus\nFirst line\nChorus\nLast line');
    assert.deepEqual([song.title, song.artist, song.key, song.bpm], ['Example', 'Team', 'Bb', 98]);
    const links = sectionLinks(song.text);
    assert.deepEqual(links.map(link => link.name), ['Chorus','Chorus']);
    assert.equal(song.text.slice(links[1].start), '[Chorus]\nLast line');
});

test('song searches keep special characters in the query and only use approved HTTPS sources', async () => {
    const {chartSources} = await import('../js/chart-import.js');
    assert.equal(chartSources.length,4);
    for (const source of chartSources) {
        const term = 'Title & artist #1?';
        const url = new URL(source.prefix + encodeURIComponent(term));
        assert.ok(['https://www.ultimate-guitar.com','https://genius.com','https://www.google.com'].includes(url.origin));
        assert.ok((url.searchParams.get('q') || url.searchParams.get('value')).endsWith(term));
    }
});
