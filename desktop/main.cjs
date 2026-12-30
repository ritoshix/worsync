const { app, BrowserWindow, Menu, session, shell } = require('electron');
const path = require('node:path');
const { ORIGIN, isAppURL, isExternalURL } = require('./policy.cjs');
let main;
const {ipcMain,dialog} = require('electron');
const local = require('./local-room.cjs');
let room, starting = false, generation = 0;
function presenter(event) {
    if (!main || main.isDestroyed() || event.sender !== main.webContents ||
        !event.senderFrame || event.senderFrame !== main.webContents.mainFrame) return false;
    const url = new URL(event.senderFrame.url);
    return url.origin === ORIGIN && url.pathname === '/presenter.html' && !url.searchParams.has('output');
}
function stopLocal() {
    generation++;
    room?.stop();
    room = null;
}
ipcMain.handle('lan:networks',event=>presenter(event) ? local.networks() : []);
ipcMain.handle('lan:stop',event=>{ if (presenter(event)) stopLocal(); });
ipcMain.on('lan:cue',(event,state)=>{
    if (presenter(event) && room && state && typeof state === 'object') room.publish(state);
});
ipcMain.handle('lan:start',async (event,address,songs)=>{
    if (!presenter(event) || starting || room || !local.networks().some(n=>n.address===address))
        throw Error('Select an available private network and try again.');
    const attempt = ++generation;
    starting = true;
    try {
        const set = local.charts(songs);
        const {response} = await dialog.showMessageBox(main,{
            type:'question',buttons:['Cancel','Start local room'],defaultId:0,cancelId:0,
            message:'Share '+set.length+' song charts over '+address+'?',
            detail:'Use a trusted network. Local HTTP is unencrypted. Phones with the PIN can read these charts until you stop sharing or leave Presenter.'
        });
        if (response !== 1 || attempt !== generation || !presenter(event)) return null;
        const instance = await local.host({address,songs:set,shared:app.isPackaged
            ? path.join(process.resourcesPath,'lan-shared') : path.join(__dirname,'..','js')});
        if (generation !== attempt || !presenter(event)) { instance.stop(); return null; }
        room = instance;
        return room.invite;
    } finally { starting = false; }
});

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
        title: 'WorSync Presenter', backgroundColor: '#17181a', webPreferences: preferences() });
    main.webContents.on('did-start-navigation', ({isMainFrame,isSameDocument}) => {
        if (isMainFrame && !isSameDocument) stopLocal();
    });
    main.webContents.on('render-process-gone',stopLocal);
    main.on('closed',stopLocal);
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
