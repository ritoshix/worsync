const ORIGIN = 'https://worsync.vercel.app';
function isAppURL(value) {
    try { return new URL(value).origin === ORIGIN; } catch { return false; }
}
function isExternalURL(value) {
    try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; }
}
module.exports = { ORIGIN, isAppURL, isExternalURL };
