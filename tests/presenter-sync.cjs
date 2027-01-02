// Exercise both windows against controlled room snapshots. Same setup as live-sync.cjs.
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const sdk = `
    const user={uid:'host'};
    const room={hostUid:'host',status:'active',currentSongId:'one',activeSection:'Verse',
        setlist:['one','two'],setlistSongs:[{id:'one',title:'First',key:'G',text:'[Verse]\\nBefore'}]};
    const snapshot=data=>({exists:()=>true,data:()=>data,metadata:{}});
    export const initializeApp=()=>({}),getFirestore=initializeApp,doc=(_,table,id)=>({id}),
        getAuth=()=>({currentUser:user,authStateReady:async()=>{}}),onAuthStateChanged=()=>{};
    export function onSnapshot(ref,opts,fn){
        window.emit=changes=>fn(snapshot(Object.assign(room,changes)));
        queueMicrotask(()=>emit({}));
        return ()=>{};
    }
    window.reads=0;
    export function getDoc(){
        window.reads++;
        return new Promise(resolve=>window.finish=()=>resolve(snapshot({
            title:'Second',text:'[Verse]\\nOther\\n[Bridge]\\nEnd'
        })));
    }
`;
(async()=>{
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
    try {
        const context=await browser.newContext({serviceWorkers:'block'});
        const errors=[];
        context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
        context.setDefaultTimeout(5000);
        await context.route('**/*',route=>{
            const url=new URL(route.request().url());
            if(url.hostname==='www.gstatic.com') return route.fulfill({body:sdk,contentType:'text/javascript'});
            if(url.origin!=='https://localhost') return route.abort();
            return route.fulfill({path:process.cwd()+url.pathname});
        });
        const page=await context.newPage();
        await page.goto('https://localhost/presenter.html?room=TEST');
        await page.locator('#livePreviewLyrics').filter({hasText:'Before'}).waitFor({state:'attached'});
        const [output]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Open projector'}).click()]);
        const projected=text=>output.waitForFunction(t=>document.querySelector('#projectorLyrics')?.textContent===t,text);
        await projected('Before');
        await page.evaluate(()=>emit({setlistSongs:[{id:'one',title:'First',key:'G',text:'[Verse]\nEdited'}]}));
        assert.equal(await page.textContent('#livePreviewLyrics'),'Edited');
        await projected('Edited');
        await page.evaluate(async()=>{
            emit({currentSongId:'two'});
            emit({activeSection:'Bridge'});
            emit({currentSongId:'one',activeSection:'Verse'});
            finish();
            await new Promise(resolve=>setTimeout(resolve,30));
        });
        assert.equal(await page.evaluate(()=>reads),1);
        assert.equal(await page.textContent('#presenterChartTitle'),'First');
        await projected('Edited');
        await page.evaluate(()=>emit({setlistSongs:[
            {id:'one',title:'First',key:'G',text:'[Verse]\nEdited'},
            {id:'two',title:'Preview',text:'[Verse]\nLater'}
        ]}));
        await page.locator('[data-song-id="two"]').evaluate(button=>button.click());
        await page.evaluate(()=>emit({setlistSongs:[
            {id:'one',title:'First',key:'G',text:'[Verse]\nLatest'},
            {id:'two',title:'Preview',text:'[Verse]\nLater'}
        ]}));
        await projected('Latest');
        assert.equal(await page.textContent('#presenterChartTitle'),'Preview');
        assert.deepEqual(errors,[]);
        console.log('Presenter live edits, projector, shared reads and stale cue checks passed');
    } finally {await browser.close();}
})();
