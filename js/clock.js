// One minute-aligned timer for every view on this device.
const clocks = document.querySelectorAll('time.local-clock');
let timer;
function refresh() {
    clearTimeout(timer);
    if (document.hidden) return;
    const now = new Date();
    const display = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    for (const clock of clocks) {
        clock.dateTime = now.toISOString();
        clock.textContent = display;
    }
    timer = setTimeout(refresh, 60000 - Date.now() % 60000);
}
if (clocks.length && !new URLSearchParams(location.search).has('output')) {
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    refresh();
}
