// Run from the repository root after npm --prefix mobile run build.
// Use an existing Playwright installation. All requests stay in the local bundle.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const { version } = require('../mobile/package.json');

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        for (const platform of ['android', 'ios']) {
            const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
            const errors = [];
            page.on('pageerror', e => errors.push(e.message));
            await page.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.origin !== 'https://localhost') return route.abort();
                return route.fulfill({ path: process.cwd() + '/mobile/www' + url.pathname });
            });
            await page.addInitScript(({platform, version}) => {
                Object.defineProperty(navigator, 'onLine', { get: () => false });
                if (platform === 'android') window.androidBridge = {};
                else window.webkit = { messageHandlers: { bridge: {} } };
                window.Capacitor = {
                    PluginHeaders: [
                        {name:'App', methods:[{name:'addListener', rtype:'callback'}]},
                        ...['SongSearch','Browser'].map(name => ({name, methods:[{name:'open', rtype:'promise'}]}))
                    ],
                    nativeCallback: () => 1,
                    nativePromise: async (name, action, data) => {
                        if (name === 'SongSearch') return {...data, action:'browser'};
                        if (name === 'Browser') window.retryUrl = data.url;
                    }
                };
                localStorage.worsync_seen_release = 'v' + version;
                localStorage.worsync_visited_app = '1';
            }, {platform, version});
            await page.goto('https://localhost/index.html#library');
            await page.click('#libraryImport');
            await page.fill('#chartQuery', 'Trial & test');
            await page.click('#chartSearch');
            await page.waitForFunction(() => !!window.retryUrl);
            assert.equal(new URL(await page.evaluate(() => window.retryUrl)).searchParams.get('value'), 'Trial & test');
            await page.fill('#songImportText', 'Title: Trial\nArtist: Team\nKey: G\nChorus\nFirst\nChorus\nSecond');
            await page.click('#chartImport');
            await page.fill('#newSongArtist','Draft test');
            await page.reload();
            await page.click('#libraryCreate');
            assert.equal(await page.inputValue('#newSongArtist'), 'Draft test');
            assert.equal(await page.innerText('#draftNotice'), 'Draft restored on this device');
            assert.equal(await page.innerText('.chart-sections span'), '2 sections');
            await page.getByRole('button',{name:'Chorus · 2'}).click();
            assert.equal(await page.innerText('.chart-sections [aria-current]'), 'Chorus · 2');
            await page.getByRole('button',{name:'Save song',exact:true}).click();
            assert.equal(await page.evaluate(() => localStorage.getItem('worsync_song_draft_guest')), null);
            await page.click('#libraryCreate');
            await page.fill('#newSongTitle','Test');
            page.once('dialog', dialog => dialog.accept());
            await page.click('#discardDraft');
            assert.equal(await page.inputValue('#newSongTitle'), '');
            assert.equal(await page.evaluate(() => localStorage.getItem('worsync_song_draft_guest')), null);
            assert.deepEqual(errors, []);
            console.log(platform, 'draft recovery and search fallback passed');
            await page.close();
        }
    } finally {
        await browser.close();
    }
})();
