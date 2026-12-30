const {contextBridge,ipcRenderer} = require('electron');
const localRoom = {
    networks:()=>ipcRenderer.invoke('lan:networks'),
    start:(address,songs)=>ipcRenderer.invoke('lan:start',address,songs),
    publish:state=>ipcRenderer.send('lan:cue',state),
    stop:()=>ipcRenderer.invoke('lan:stop')
};
contextBridge.exposeInMainWorld('worsyncDesktop', {version:'1.6.7',localRoom});
