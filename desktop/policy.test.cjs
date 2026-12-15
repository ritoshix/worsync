const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isAppURL, isExternalURL } = require('./policy.cjs');
test('only production origin can open privileged app windows', () => {
    assert.ok(isAppURL('https://worsync.vercel.app/presenter.html?output=abc'));
    for (const url of ['http://worsync.vercel.app', 'https://worsync.vercel.app.evil.test', 'https://worsync.vercel.app@evil.test', 'file:///etc/passwd', 'javascript:alert(1)', 'invalid']) assert.equal(isAppURL(url), false);
});
test('external links cannot launch local files or arbitrary protocols', () => {
    assert.ok(isExternalURL('https://ebible.org'));
    for (const url of ['file:///tmp/test', 'javascript:alert(1)', 'ms-settings:test', 'data:text/html,test']) assert.equal(isExternalURL(url), false);
});
