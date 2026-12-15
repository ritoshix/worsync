const { contextBridge } = require('electron');
// A marker only: no filesystem, IPC, token, or native shell access is exposed.
contextBridge.exposeInMainWorld('worsyncDesktop', Object.freeze({ version: '1.3.2' }));
