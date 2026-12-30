import test from 'node:test';
import assert from 'node:assert/strict';
import {greeting, serviceDesign} from '../js/service-theme.js';

const theme = {church:'Our church',welcome:'Welcome friends',closing:'See you soon',
    first:'#222222',second:'#000000',motion:'still',speed:20,
    font:'Georgia',color:'#ffffff',lyrics:'Worship lyrics',scripture:'Bible passage',
    announcement:'Announcement',preserve:true,watermark:true};

test('service defaults layer below saved slide styles and never modify originals', () => {
    const saved = {color:'#abc123',media:'file'};
    const result = serviceDesign(theme,undefined,saved,'logo');
    assert.equal(result.color,saved.color);
    assert.equal(result.media,'file');
    assert.equal(result.watermark,'logo');
    assert.equal(result.backdrop.motion,'still');
    assert.equal(serviceDesign({...theme,preserve:false},undefined,saved,'logo').color,theme.color);
    assert.deepEqual(saved,{color:'#abc123',media:'file'});
    assert.equal(serviceDesign(null,undefined,saved),saved);
});

test('Bible and announcement presets, custom templates and standalone media', () => {
    assert.equal(serviceDesign(theme,'scripture').align,'left');
    assert.equal(serviceDesign(theme,'announcement').backAlpha,35);
    const custom = {...theme,watermark:false,templates:{scripture:{color:'#ffeedd'}}};
    assert.equal(serviceDesign(custom,'scripture',null,'logo').color,'#ffeedd');
    assert.equal(serviceDesign(custom,'scripture',null,'logo').watermark,'');
    for (const kind of ['image','video','deck']) assert.equal(serviceDesign(theme,kind,null,'logo'),null);
});

test('greetings become separate service cues without copying logo data', () => {
    const welcome = greeting(theme,'welcome'), closing = greeting(theme,'closing');
    assert.equal(welcome.title,theme.church);
    assert.equal(welcome.text,theme.welcome);
    assert.equal(closing.text,theme.closing);
    assert.notEqual(welcome.id, closing.id);
    assert.equal(closing.kind,'announcement');
});
