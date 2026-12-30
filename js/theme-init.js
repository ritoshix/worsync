(() => {
    const root = document.documentElement;
    const presets = [
        ['Charcoal', '#17181a', '#f17642'],
        ['Midnight', '#10192e', '#74acff'],
        ['Forest', '#102522', '#50d8af'],
        ['Plum', '#261932', '#d3a0ff'],
        ['Sand', '#fff3df', '#a84923'],
        ['Cloud', '#f8f7f5', '#b74315']
    ];
    const defaults = { dark: presets[0].slice(1), light: presets[5].slice(1) };
    const key = 'worsync_colors_';
    const read = name => {
        try { return localStorage.getItem(name); } catch { return null; }
    };
    let visited = read('worsync_visited_app') || read('worsync_personal_setlist');
    try { visited ||= sessionStorage.getItem('worsync_active_room'); } catch {}
    if (!visited && document.querySelector('meta[name="theme-color"]')) root.classList.add('show-public-landing');

    const rgb = hex => hex.slice(1).match(/../g).map(n => parseInt(n, 16));
    function luminance(hex) {
        const [r, g, b] = rgb(hex).map(n => {
            const c = n / 255;
            return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
        });
        return .2126*r + .7152*g + .0722*b;
    }
    const modeFor = bg => luminance(bg) > .179 ? 'light' : 'dark';
    const ink = bg => modeFor(bg) === 'light' ? '#000000' : '#ffffff';
    function mix(a, b, amount) {
        const end = rgb(b);
        return '#' + rgb(a).map((v,i) => Math.round(v + (end[i]-v)*amount).toString(16).padStart(2,'0')).join('');
    }
    function palette(bg, accent) {
        const text = ink(bg);
        const base = mix(bg, text === '#ffffff' ? '#000000' : '#ffffff', .32);
        const surface = mix(base, text, .06);
        const soft = mix(base, accent, .14);
        // Keep the exact button fill, adjusting only foreground highlights for contrast.
        let highlight = accent;
        for (let i = 1; i <= 10; i++) {
            const readable = [bg, surface, soft].every(color => {
                const ratio = (luminance(color)+.05)/(luminance(highlight)+.05);
                return Math.max(ratio, 1/ratio) >= 4.5;
            });
            if (readable) break;
            highlight = mix(accent, text, i/10);
        }
        return {
            bg, 'bg-soft': base, surface, 'surface-2': mix(base,text,.10),
            'surface-3': mix(base,text,.16), border: mix(base,text,.24),
            text, muted: mix(base,text,.79), faint: mix(base,text,.75),
            accent, 'accent-text': highlight, 'accent-soft': soft,
            'accent-ink': ink(accent), chord: highlight, glass: surface+'f5'
        };
    }
    const overrides = document.createElement('style');
    document.head.append(overrides);
    function saved(mode) {
        const value = read(key + mode);
        if (!/^#[\da-f]{6},#[\da-f]{6}$/i.test(value)) return null;
        const pair = value.split(',');
        return modeFor(pair[0]) === mode ? pair : null;
    }
    function render(mode, pair = saved(mode)) {
        root.dataset.theme = mode;
        const rules = colors => colors ? Object.entries(palette(...colors))
            .map(([name,value]) => '--' + name + ':' + value).join(';') : '';
        const dark = mode === 'dark' ? pair : saved('dark');
        overrides.textContent = 'html:root[data-theme]{' + rules(pair) +
            '}html body.stage-mode,html .force-dark{' + rules(dark) + '}';
        const light = mode === 'light';
        document.querySelectorAll('.theme-icon').forEach(el => el.textContent = light ? '☀️' : '🌙');
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', pair?.[0] || (light ? '#f8f7f5' : '#17181a'));
    }
    const current = () => read('worsync_theme') === 'light' ? 'light' : 'dark';
    render(current());
    window.addEventListener('worsync-preferences-applied', () => render(current()));
    window.toggleTheme = () => {
        const next = root.dataset.theme === 'light' ? 'dark' : 'light';
        try { localStorage.setItem('worsync_theme', next); } catch {}
        render(next);
    };

    document.addEventListener('DOMContentLoaded', () => {
        render(root.dataset.theme);
        const dialog = document.createElement('dialog');
        dialog.id = 'appearance';
        dialog.setAttribute('aria-labelledby','appearanceTitle');
        dialog.innerHTML = `
            <h2 id="appearanceTitle">Appearance</h2>
            <p>Personal colors for WorSync and Presenter in this browser. Projected slides stay unchanged.</p>
            <div class="palettes"></div>
            <div class="colors">
                <label>Background<input type="color" name="background"><output></output></label>
                <label>Buttons<input type="color" name="buttons"><output></output></label>
            </div>
            <p>Light and dark backgrounds save separately.</p>
            <p role="alert"></p>
            <div class="color-actions">
                <button class="btn btn-ghost" data-reset>Reset all</button>
                <button class="btn btn-ghost" data-cancel>Cancel</button>
                <button class="btn btn-primary" data-save>Save</button>
            </div>`;
        document.body.append(dialog);
        const [background, buttons] = dialog.querySelectorAll('input');
        const error = dialog.querySelector('[role=alert]');
        const choices = presets.map(([name,bg,accent]) => {
            const button = document.createElement('button');
            button.textContent = name;
            button.style.setProperty('--sample', bg);
            button.style.setProperty('--dot', accent);
            button.style.color = ink(bg);
            button.onclick = () => preview(bg, accent);
            dialog.querySelector('.palettes').append(button);
            return button;
        });
        let original;
        function isDefault(mode) {
            return defaults[mode][0] === background.value && defaults[mode][1] === buttons.value;
        }
        function preview(bg, accent) {
            background.value = bg;
            buttons.value = accent;
            for (const input of [background,buttons]) input.nextElementSibling.textContent = input.value;
            choices.forEach((choice,i) => choice.setAttribute('aria-pressed', presets[i][1] === bg && presets[i][2] === accent));
            const mode = modeFor(bg);
            render(mode, isDefault(mode) ? null : [bg,accent]);
        }
        dialog.oninput = () => preview(background.value, buttons.value);
        document.querySelectorAll('[data-appearance]').forEach(button => button.onclick = () => {
            original = root.dataset.theme;
            error.textContent = '';
            const pair = saved(original) || defaults[original];
            preview(...pair);
            dialog.showModal();
        });
        dialog.onclose = () => render(original);
        dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
        function save(reset) {
            const mode = reset ? 'dark' : modeFor(background.value);
            try {
                if (reset) {
                    localStorage.removeItem(key+'light');
                    localStorage.removeItem(key+'dark');
                } else if (isDefault(mode)) {
                    localStorage.removeItem(key+mode);
                } else {
                    localStorage.setItem(key+mode, [background.value,buttons.value].join(','));
                }
                localStorage.setItem('worsync_theme', mode);
                original = mode;
                dialog.close();
            } catch {
                error.textContent = 'Allow browser storage to save your colors.';
            }
        }
        dialog.querySelector('[data-save]').onclick = () => save(false);
        dialog.querySelector('[data-reset]').onclick = () => save(true);
        window.addEventListener('storage', e => {
            if (!dialog.open && (e.key === 'worsync_theme' || e.key?.startsWith(key))) render(current());
        });
    });
})();
