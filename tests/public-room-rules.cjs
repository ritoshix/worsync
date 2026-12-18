const assert=require('node:assert/strict');
const base='http://127.0.0.1:8089/v1/projects/demo-worsync/databases/(default)/documents';
const enc=d=>Buffer.from(JSON.stringify(d)).toString('base64url');
const token=uid=>`${enc({alg:'none',typ:'JWT'})}.${enc({iss:'https://securetoken.google.com/demo-worsync',aud:'demo-worsync',sub:uid,user_id:uid,iat:0,exp:4102444800,firebase:{sign_in_provider:'custom',identities:{}}})}.`;
const field=v=>typeof v==='boolean'?{booleanValue:v}:v instanceof Date?{timestampValue:v.toISOString()}:{stringValue:v};
async function call(path,uid,method,data,expected){const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token(uid),'Content-Type':'application/json'},...(data?{body:JSON.stringify({fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,field(v)]))})}:{})});const body=await r.text();assert.equal(r.status,expected,`${method} ${path}: ${body}`);return body;}
(async()=>{
const id=crypto.randomUUID(), code='SECRET7K';
await call('/jamRooms/'+code,'host','PATCH',{hostUid:'host',status:'active',publicListingId:id},200);
await call('/publicRoomLinks/'+id,'host','PATCH',{hostUid:'host',roomCode:code},200);
await call('/publicRooms/'+id,'host','PATCH',{hostUid:'host',label:'******7K',enabled:true,expiresAt:new Date(Date.now()+3600000)},200);
const listing=await call('/publicRooms','guest','GET',null,200);assert.ok(!listing.includes(code));
await call('/publicRoomLinks/'+id,'guest','GET',null,403);
await call('/jamRooms','guest','GET',null,403);
await call('/jamRooms/'+code,'guest','GET',null,200);
await call('/publicRooms/'+id+'/requests/guest','guest','PATCH',{name:'Musician',status:'pending'},200);
await call('/publicRooms/'+id+'/requests/guest','intruder','GET',null,403);
await call('/publicRooms/'+id+'/requests/guest','guest','PATCH',{name:'Musician',status:'approved',roomCode:code},403);
await call('/publicRooms/'+id+'/requests/guest','host','PATCH',{name:'Musician',status:'approved',roomCode:code},200);
assert.ok((await call('/publicRooms/'+id+'/requests/guest','guest','GET',null,200)).includes(code));
await call('/publicRooms/'+id+'/requests/second','second','PATCH',{name:'Second',status:'pending'},200);
await call('/publicRooms/'+id+'?updateMask.fieldPaths=enabled','host','PATCH',{enabled:false},200);
await call('/publicRooms/'+id+'/requests/third','third','PATCH',{name:'Third',status:'pending'},403);
await call('/publicRooms/'+id+'/requests/second','host','PATCH',{name:'Second',status:'approved',roomCode:code},403);
await call('/publicRooms/'+id+'?updateMask.fieldPaths=label','host','PATCH',{label:code},403);
console.log('PASS: masked directory, code secrecy, direct-code join, owner approval, requester isolation, private-room request denial');
})().catch(e=>{console.error(e);process.exitCode=1});
