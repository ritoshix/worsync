import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Browser } from '@capacitor/browser';
import { Clipboard } from '@capacitor/clipboard';
import { App } from '@capacitor/app';
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { KeepAwake } from '@capacitor-community/keep-awake';

if (Capacitor.isNativePlatform()) {
    const browser = registerPlugin('SongSearch');
    window.worsyncMobile = {
        browseCharts: Capacitor.isPluginAvailable('SongSearch') ? options => browser.open(options) : null,
        async shareBackup(path, data) {
            const {uri} = await Filesystem.writeFile({path, data, directory:Directory.Cache, encoding:Encoding.UTF8});
            await Share.share({files:[uri], title:'Save WorSync backup'});
        },
        openSongSearch(url) {
            return Browser.open({ url, toolbarColor: '#17181a', presentationStyle: 'fullscreen' });
        },
        async readChartText() {
            const {type, value} = await Clipboard.read();
            return type?.startsWith('text/') ? value : '';
        },
        async requestScreenLock() {
            await KeepAwake.keepAwake();
            const lock = new EventTarget();
            lock.release = () => KeepAwake.allowSleep();
            return lock;
        },
        async listUsers(options) {
            const result = await CapacitorHttp.post({
                url: 'https://worsync.vercel.app/api/admin-users',
                headers: options.headers,
                data: JSON.parse(options.body)
            });
            return new Response(JSON.stringify(result.data), { status: result.status });
        }
    };

    if (Capacitor.getPlatform() === 'android') {
        App.addListener('backButton', () => {
            const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
            if (dialog) {
                if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
            } else if (document.querySelector('#addSongModal:not(.hidden)')) {
                window.closeAddSongModal();
            } else if (document.querySelector('#setlistDrawer.open')) {
                window.closeSetlist();
            } else if (location.hash === '#library') {
                document.getElementById('libraryBack').click();
            } else {
                App.minimizeApp();
            }
        });
    }
}
