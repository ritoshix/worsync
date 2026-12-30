(function () {
            var root = document.documentElement;
            var $ = function (id) { return document.getElementById(id); };

            function paintTheme() {
                var light = root.getAttribute('data-theme') === 'light';
                document.querySelectorAll('.theme-icon').forEach(function (el) { el.textContent = light ? '☀️' : '🌙'; });
                var m = document.querySelector('meta[name="theme-color"]');
                if (m) m.setAttribute('content', light ? '#f8f7f5' : '#17181a');
            }
            window.toggleTheme = function () {
                var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
                root.setAttribute('data-theme', next);
                try { localStorage.setItem('worsync_theme', next); } catch (e) {}
                paintTheme();
            };
            paintTheme();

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
