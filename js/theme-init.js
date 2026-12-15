(function () {
            var theme = 'dark';
            try { theme = localStorage.getItem('worsync_theme') || 'dark'; } catch (e) {}
            document.documentElement.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark');
            var visited = false;
            try {
                visited = !!(localStorage.getItem('worsync_visited_app') ||
                    localStorage.getItem('worsync_personal_setlist') ||
                    sessionStorage.getItem('worsync_active_room'));
            } catch (e) {}
            if (!visited) document.documentElement.classList.add('show-public-landing');
            var m = document.querySelector('meta[name="theme-color"]');
            if (m) m.setAttribute('content', theme === 'light' ? '#f3f5fb' : '#0a0f1d');
        })();
