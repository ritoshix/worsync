(function () {
            var root = document.documentElement;
            var $ = function (id) { return document.getElementById(id); };

            // Home screen: Join / Host tabs (remembers the last one)
            window.showSetupTab = function (name) {
                ['join', 'host', 'rooms'].forEach(function (tab) {
                    var active = tab === name;
                    $(tab === 'rooms' ? 'roomsPanel' : tab + 'Panel').classList.toggle('hidden', !active);
                    var button = $('tab' + tab[0].toUpperCase() + tab.slice(1));
                    button.classList.toggle('is-active', active);
                    button.setAttribute(tab === 'rooms' ? 'aria-pressed' : 'aria-selected', String(active));
                });
                window.dispatchEvent(new CustomEvent('worsync-setup-tab', { detail: name }));
                try { localStorage.setItem('worsync_setup_tab', name); } catch (e) {}
            };
            var savedTab = 'join';
            try { savedTab = localStorage.getItem('worsync_setup_tab') || 'join'; } catch (e) {}
            window.showSetupTab(['host', 'rooms'].includes(savedTab) ? savedTab : 'join');

            // Setlist: bottom sheet on phones
            var drawer = $('setlistDrawer'), backdrop = $('setlistBackdrop'), closeBtn = $('drawerCloseBtn');
            var phone = window.matchMedia('(max-width: 767px)');
            function syncClose() { closeBtn.style.display = phone.matches ? 'inline-flex' : 'none'; }
            syncClose();
            (phone.addEventListener ? phone.addEventListener('change', syncClose) : phone.addListener(syncClose));
            window.openSetlist = function () { drawer.classList.add('open'); backdrop.classList.remove('hidden'); };
            window.closeSetlist = function () { drawer.classList.remove('open'); backdrop.classList.add('hidden'); };
            $('songList').addEventListener('click', function (e) {
                if (!e.target.closest('.setlist-item')) return;
                if (phone.matches) window.closeSetlist();
            });

            // Lyrics text size (saved on this device)
            var size = 15;
            try { size = parseInt(localStorage.getItem('worsync_lyric_size'), 10) || 15; } catch (e) {}
            function applySize() { root.style.setProperty('--lyric-size', size + 'px'); }
            window.changeLyricSize = function (d) {
                size = Math.min(26, Math.max(11, size + d));
                applySize();
                try { localStorage.setItem('worsync_lyric_size', String(size)); } catch (e) {}
            };
            applySize();
            window.addEventListener('worsync-preferences-applied', () => {
                size = Number(localStorage.worsync_lyric_size);
                applySize();
            });

            window.openWorSyncDashboard = function () {
                if (!root.classList.contains('show-public-landing')) return;
                root.classList.remove('show-public-landing');
                try { localStorage.setItem('worsync_visited_app', '1'); } catch (e) {}
                window.scrollTo({ top: 0, behavior: 'instant' });
                $('tabJoin').focus({ preventScroll: true });
                window.dispatchEvent(new Event('worsync:open-dashboard'));
            };
            $('openWorSync').addEventListener('click', window.openWorSyncDashboard);

            // Show release notes on the welcome screen once per version.
            var releaseNotes = $('releaseNotes');
            var releaseVersion = $('appVersion').textContent;
            document.querySelectorAll('[data-app-credit]').forEach(function (el) {
                el.textContent = '© 2026 WorSync ' + releaseVersion + ' · Christian Javier';
            });
            var releaseKey = 'worsync_seen_release';
            $('releaseNotesButton').addEventListener('click', function () {
                releaseNotes.showModal();
            });
            releaseNotes.addEventListener('close', function () {
                try { localStorage.setItem(releaseKey, releaseVersion); } catch (e) {}
            });
            try {
                if (!root.classList.contains('show-public-landing') && !sessionStorage.getItem('worsync_active_room') && localStorage.getItem(releaseKey) !== releaseVersion) {
                    releaseNotes.showModal();
                }
            } catch (e) {}
        })();

// Personal performance controls never write to the room.
(() => {
    const lyricsButtons = document.querySelectorAll('[data-lyrics-only]');
    function setLyricsOnly(enabled) {
        document.body.classList.toggle('lyrics-only', enabled);
        lyricsButtons.forEach(button => button.setAttribute('aria-pressed', enabled));
    }
    try { setLyricsOnly(localStorage.getItem('worsync_lyrics_only') === '1'); } catch {}
    window.addEventListener('worsync-preferences-applied', () => setLyricsOnly(localStorage.worsync_lyrics_only === '1'));
    lyricsButtons.forEach(button => button.addEventListener('click', () => {
        const enabled = !document.body.classList.contains('lyrics-only');
        setLyricsOnly(enabled);
        try { localStorage.setItem('worsync_lyrics_only', enabled ? '1' : '0'); } catch {}
    }));

    const controls = document.querySelectorAll('[data-awake]');
    const requestLock = window.worsyncMobile?.requestScreenLock ||
        (navigator.wakeLock && (() => navigator.wakeLock.request('screen')));
    let wanted = false;
    let pending = false;
    let lock = null;
    function paint(label) {
        controls.forEach(button => {
            button.setAttribute('aria-pressed', Boolean(lock));
            button.textContent = label;
            button.disabled = pending || !requestLock;
        });
    }
    if (!requestLock) {
        paint('Keep awake unavailable');
        return;
    }

    function release() {
        const previous = lock;
        lock = null;
        previous?.release().catch(() => {});
        paint('Keep awake');
    }

    async function acquire() {
        if (!wanted || document.hidden || lock || pending) return;
        pending = true;
        paint('Requesting…');
        try {
            const next = await requestLock();
            if (!wanted || document.hidden) {
                next.release().catch(() => {});
                return;
            }
            if (next.released) throw new Error('Screen lock released');
            lock = next;
            next.addEventListener('release', () => {
                if (lock !== next) return;
                lock = null;
                if (!document.hidden) wanted = false;
                paint('Keep awake');
            }, { once: true });
        } catch {
            if (!document.hidden) wanted = false;
        } finally {
            pending = false;
            paint(lock ? 'Screen awake' : wanted ? 'Keep awake' : 'Keep awake failed · Retry');
        }
    }

    controls.forEach(button => button.addEventListener('click', () => {
        wanted = !wanted;
        if (wanted) acquire();
        else release();
    }));
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) release();
        else acquire();
    });
    window.addEventListener('pagehide', () => {
        wanted = false;
        release();
    });
})();

// Keep installation independent of Firebase startup and room state.
(function () {
    if (window.worsyncMobile) return;
    const buttons = document.querySelectorAll('[data-install]');
    const standalone = matchMedia('(display-mode: standalone)');
    const android = /Android/i.test(navigator.userAgent);
    let pending;
    let installed = false;

    function render() {
        const hide = installed || standalone.matches || (!android && !pending);
        buttons.forEach(button => button.classList.toggle('hidden', hide));
    }

    window.addEventListener('beforeinstallprompt', event => {
        event.preventDefault();
        pending = event;
        render();
    });
    window.addEventListener('appinstalled', () => {
        installed = true;
        pending = null;
        document.getElementById('installHelp').close();
        render();
    });
    standalone.addEventListener('change', render);
    buttons.forEach(button => button.addEventListener('click', async () => {
        const promptEvent = pending;
        pending = null; // Each browser prompt can only be opened once.
        if (promptEvent) {
            try {
                await promptEvent.prompt();
                if ((await promptEvent.userChoice).outcome === 'accepted') installed = true;
                render();
                return;
            } catch {
                render();
            }
        }
        if (android && !installed) document.getElementById('installHelp').showModal();
    }));
    render();
})();
