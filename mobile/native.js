import { App } from '@capacitor/app';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { KeepAwake } from '@capacitor-community/keep-awake';

if (Capacitor.isNativePlatform()) {
    window.worsyncMobile = {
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
