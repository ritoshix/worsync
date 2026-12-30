const http = require('node:http');
const { networkInterfaces } = require('node:os');
const { randomBytes, randomInt } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');

function privateIP(ip) {
    return /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip);
}

function networks() {
    return Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
        (addresses || []).filter(a => !a.internal && a.family === 'IPv4' && privateIP(a.address))
            .map(a => ({name,address:a.address})));
}

// Only the fields needed to play the selected charts cross the LAN.
function charts(input) {
    if (!Array.isArray(input) || !input.length || input.length > 150) throw Error('Choose 1–150 songs.');
    let bytes = 0;
    return input.map(song => {
        if (song.kind || typeof song.id !== 'string' || !song.id || song.id.length > 512 ||
            typeof song.text !== 'string' || (bytes += Buffer.byteLength(song.text)) > 4000000)
            throw Error('Use a smaller set of saved song charts (up to 4 MB).');
        return {id:song.id, title:String(song.title || 'Untitled').slice(0,250),
            key:String(song.key || '').slice(0,10), bpm:Number(song.bpm)||120, text:song.text};
    });
}

async function host({address,songs,shared,port=41867}) {
    const set = charts(songs);
    const pin = String(randomInt(10000000,100000000));
    const token = randomBytes(24).toString('hex');
    const streams = new Set(), attempts = new Map();
    const files = new Map();
    for (const name of ['index.html','phone.css','phone.js','chart-music.js','chart-sections.js']) {
        const root = name.startsWith('chart-') ? shared : path.join(__dirname,'phone');
        const type = name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html';
        files.set(name === 'index.html' ? '/' : '/'+name, {type,data:readFileSync(path.join(root,name))});
    }
    let origin, closed = false, latest = '', revision = 0;
    const packet = (event,data) => 'event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n';
    const initial = packet('charts',set);
    const server = http.createServer((req,res) => {
        const end = (code,body='') => { res.writeHead(code); res.end(body); };
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
        if (closed || !origin || 'http://'+req.headers.host !== origin ||
            (req.headers.origin && req.headers.origin !== origin) ||
            (address !== '127.0.0.1' && !privateIP(req.socket.remoteAddress))) return end(403);
        if (req.method === 'POST' && req.url === '/join') {
            if (req.headers.origin !== origin || !req.headers['x-worsync-pin']) return end(403);
            const ip = req.socket.remoteAddress;
            const count = attempts.get(ip) || 0;
            if (count >= 8) return end(429);
            if (req.headers['x-worsync-pin'] !== pin) {
                attempts.set(ip,count+1);
                return end(403);
            }
            attempts.delete(ip);
            return end(200,token);
        }
        if (req.method !== 'GET') return end(405);
        const file = files.get(req.url);
        if (file) {
            res.setHeader('Content-Type',file.type+'; charset=utf-8');
            return end(200,file.data);
        }
        if (!req.url.startsWith('/events?')) return end(404);
        res.setHeader('Content-Type','text/event-stream');
        if (req.url !== '/events?'+token) return end(200,packet('ended',null));
        if (streams.size >= 64) return end(200,packet('full',null));
        streams.add(res);
        res.on('close',()=>streams.delete(res));
        res.write('retry: 2000\n\n'+initial+latest);
    });
    server.maxConnections = 90;
    await new Promise((resolve,reject)=>{
        server.once('error',reject);
        server.listen(port,address,resolve);
    });
    origin = 'http://'+address+':'+server.address().port;
    const beat = setInterval(()=>{
        for (const stream of streams) {
            if (stream.writableLength > 5000000) stream.destroy();
            else stream.write(packet('alive',null));
        }
    },12000);
    const reset = setInterval(()=>attempts.clear(),60000);
    function stop() {
        if (closed) return;
        closed = true;
        clearInterval(reset);
        clearInterval(beat);
        for (const stream of streams) stream.end(packet('ended',null));
        streams.clear();
        server.close();
        setTimeout(()=>server.closeAllConnections(),1000).unref();
    }
    function publish(input) {
        if (closed) return;
        const index = set.findIndex(song=>song.id === input.id);
        const state = {index,section:String(input.section||'').slice(0,256),
            shift:Math.trunc(Number(input.shift)||0)%12,
            bpm:Math.min(300,Math.max(30,Math.round(Number(input.bpm)||120))),
            follow:input.follow !== false};
        latest = packet('cue',{...state,revision:++revision});
        for (const stream of streams) stream.write(latest);
    }
    try {
        const qr = await QRCode.toDataURL(origin+'/',{width:256,margin:3});
        return {invite:{origin,pin,qr},publish,stop};
    } catch (error) { stop(); throw error; }
}

module.exports = {host,networks,privateIP,charts};
