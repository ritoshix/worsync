const { app, BrowserWindow, Menu, session, shell } = require('electron');
const path = require('node:path');
const { ORIGIN, isAppURL, isExternalURL } = require('./policy.cjs');
let main;
const preferences = () => ({
    partition: 'persist:worsync', preload: path.join(__dirname, 'preload.cjs'),
    nodeIntegration: false, contextIsolation: true, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false
});
function openExternal(url) {
    if (isExternalURL(url)) shell.openExternal(url).catch(() => {});
}
function protect(contents) {
    contents.on('will-attach-webview', event => event.preventDefault());
    contents.on('will-navigate', (event, url) => {
        if (!isAppURL(url)) { event.preventDefault(); openExternal(url); }
    });
    contents.on('will-redirect', (event, url) => {
        if (!isAppURL(url)) { event.preventDefault(); }
    });
    contents.setWindowOpenHandler(({ url }) => {
        if (!isAppURL(url)) { openExternal(url); return { action: 'deny' }; }
        return { action: 'allow', overrideBrowserWindowOptions: {
            width: 1100, height: 720, autoHideMenuBar: true, backgroundColor: '#000000',
            webPreferences: preferences()
        } };
    });
}
async function loadPresenter() {
    try { await main.loadURL(`${ORIGIN}/presenter.html`); }
    catch { if (!main.isDestroyed()) await main.loadFile(path.join(__dirname, 'offline.html')); }
}
function createWindow() {
    main = new BrowserWindow({ width: 1440, height: 900, minWidth: 800, minHeight: 600,
        title: 'WorSync Presenter', backgroundColor: '#0b1120', webPreferences: preferences() });
    loadPresenter();
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.on('second-instance', () => { if (main) { if (main.isMinimized()) main.restore(); main.focus(); } });
    app.on('web-contents-created', (_, contents) => protect(contents));
    app.whenReady().then(() => {
        const store = session.fromPartition('persist:worsync');
        store.setPermissionRequestHandler((_, permission, callback) => callback(permission === 'fullscreen'));
        store.setPermissionCheckHandler((_, permission) => permission === 'fullscreen');
        Menu.setApplicationMenu(Menu.buildFromTemplate([
            ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
            { label: 'WorSync', submenu: [
                { label: 'Open Presenter / Retry', click: () => { if (!main || main.isDestroyed()) createWindow(); else loadPresenter(); } },
                { label: 'Sign in with email', click: () => main.loadURL(`${ORIGIN}/`).catch(() => {}) },
                { label: 'Open website in browser', click: () => openExternal(ORIGIN) },
                { type: 'separator' }, { role: 'quit' }
            ] },
            { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }
        ]));
        createWindow();
        app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
    });
    app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
