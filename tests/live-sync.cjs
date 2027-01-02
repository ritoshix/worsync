// Chromium integration checks with a local app and controlled Firestore events.
// Run with the same Playwright environment as mobile-drafts.cjs.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const sdk = `
    export const initializeApp = () => ({}), getFirestore = initializeApp;
    export const getAuth = () => ({currentUser:{uid:'player'}, authStateReady:async()=>{}});
    export const signInAnonymously=0, onAuthStateChanged=()=>{}, GoogleAuthProvider=0,
        signInWithPopup=0, linkWithPopup=0, EmailAuthProvider=0, linkWithCredential=0,
        signInWithEmailAndPassword=0, createUserWithEmailAndPassword=0, sendPasswordResetEmail=0,
        sendEmailVerification=0, reload=0, signOut=0, getDocFromServer=0, getDocsFromServer=0,
        updateDoc=0, deleteDoc=0, runTransaction=0;
    export const collection=()=>({}), query=collection, orderBy=collection, limit=collection;
    export const doc=(_,table,id)=>({table,id});
    export const onSnapshot=(_,opts,callback)=>{window.recent=callback;return ()=>{}};
    export const getDoc=ref=>window.load(ref.id);
    export const setDoc=(ref,song)=>window.upload(song.id);
`;
const fixture = `
    window.roomUpdate = data => {currentRoomId='TEST';handleRoomData(data)};
    window.listenLibrary = attachLibraryListener;
    window.enqueue = id => { pendingSongs.push({id}); return uploadPendingSongs(); };
    window.queueSize = () => pendingSongs.length;
`;
(async () => {
    const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
    try {
        const p = await browser.newPage({ serviceWorkers:'block' });
        const errors = [];
        p.on('pageerror', e=>errors.push(e.message));
        await p.route('**/*', route => {
            const url = new URL(route.request().url());
            const js = body => route.fulfill({body, contentType:'text/javascript'});
            if (url.hostname === 'www.gstatic.com') return js(sdk);
            if (url.origin !== 'https://localhost') return route.abort();
            if (url.pathname === '/js/app.js') return js(fs.readFileSync('js/app.js','utf8') + fixture);
            return route.fulfill({path:process.cwd()+url.pathname});
        });
        await p.goto('https://localhost/index.html');
        assert.deepEqual(errors, []);
        const result = await p.evaluate(async () => {
            const song = {id:'one',title:'First',artist:'Test',key:'C',bpm:90,text:'[Verse]\nFirst'};
            const room = {setlist:['one'], currentSongId:'one', hostForceFollow:true,
                liveStageEnabled:true, songBpm:118, activeSection:'Verse', transposeOffset:2};
            let reads=0;
            window.load=async id=>{ reads++; return {exists:()=>true,id,data:()=>song}; };
            window.roomUpdate(room);
            await new Promise(resolve=>setTimeout(resolve,20));
            const edited = {...song,title:'Revised',text:'[Verse]\nOther'};
            const update = {...room,setlistSongs:[edited]};
            window.roomUpdate(update);
            const first = lyricsContainer.firstElementChild;
            window.roomUpdate(structuredClone(update));
            const output = {
                reads, title:songTitle.textContent, changed:lyricsContainer.textContent.includes('Other'),
                stage:stageLyricsContainer.textContent.includes('Other'), key:currentKey.textContent,
                stable:first===lyricsContainer.firstElementChild
            };
            window.roomUpdate({...update, setlistSongs:[{...edited,text:song.text}]});
            output.textOnly = stageLyricsContainer.textContent.includes('First');
            window.roomUpdate({...update,hostForceFollow:false});
            window.handleSectionClick('Chorus');
            output.liveSection = drummerCurrentSection.textContent;
            const intervals = [];
            const originalInterval = window.setInterval;
            window.setInterval = (callback, delay) => {
                intervals.push(delay);
                return originalInterval(callback,delay);
            };
            window.toggleAutoScroll();
            window.roomUpdate({...update, songBpm:150});
            output.scroll = intervals.includes(80);
            output.beat = intervals.includes(400);
            output.drummer = drummerBpm.textContent;
            window.roomUpdate({...update, currentSongId:''});
            output.cleared = !stageSongKey.textContent && !stageSongBpm.textContent;
            const uploads = [];
            let release;
            window.upload = id => {
                uploads.push(id);
                if(id==='one') return new Promise(resolve=>release=resolve);
            };
            const firstUpload = window.enqueue('one');
            await new Promise(resolve=>setTimeout(resolve,0));
            await window.enqueue('two');
            release();
            await firstUpload;
            const pending = window.queueSize();
            const attempts = [];
            window.upload = async id => { attempts.push(id); if (id === 'failed') throw Error('simulated failure'); };
            await window.enqueue('failed');
            output.retryQueue = window.queueSize();
            window.upload = async id => attempts.push(id);
            await window.enqueue('third');
            output.attempts = attempts;
            output.retried = window.queueSize();
            let cacheWrites = 0;
            const write = Storage.prototype.setItem;
            Storage.prototype.setItem = function(key,value) {
                if(key==='worsync_cloud_cache') cacheWrites++;
                return write.call(this,key,value);
            };
            window.listenLibrary();
            const docs = Array.from({length:6}, (_,i)=>({id:String(i),data:()=>({...song,id:String(i),createdAt:i})}));
            for(const fromCache of [true,false,false]) window.recent({docs,metadata:{fromCache,hasPendingWrites:false}});
            return {...output,uploads,pending,cacheWrites};
        });
        assert.deepEqual(errors, []);
        assert.deepEqual(result,{reads:1,title:'Revised',changed:true,stage:true,key:'D',stable:true,
            textOnly:true,liveSection:'Verse',retryQueue:1,attempts:['failed','failed','third'],retried:0,
            scroll:true,beat:true,drummer:'150',cleared:true,uploads:['one','two'],pending:0,cacheWrites:1});
        console.log('Room edits, stage, read coalescing, upload queue and metadata checks passed');
    } finally { await browser.close(); }
})();
