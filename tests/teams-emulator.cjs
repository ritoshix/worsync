// Run with node tests/teams-emulator.cjs against the local demo emulator only.
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8089/v1/projects/demo-worsync/databases/(default)/documents';
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
function token(uid) {
    const firebase = { sign_in_provider: uid === 'guest' ? 'anonymous' : 'password', identities: {} };
    return encode({alg:'none',typ:'JWT'}) + '.' + encode({iss:'https://securetoken.google.com/demo-worsync',
        aud:'demo-worsync',sub:uid,user_id:uid,iat:0,exp:4102444800,firebase}) + '.';
}
const fields = data => Object.fromEntries(Object.entries(data).map(([key,value]) => [key,field(value)]));
function field(value) {
    if (Array.isArray(value)) return {arrayValue:{values:value.map(field)}};
    if (typeof value === 'object') return {mapValue:{fields:fields(value)}};
    if (typeof value === 'number') return {integerValue:String(value)};
    return {[typeof value+'Value']:value};
}
async function check(path, uid, method, data, expected = 200) {
    const response = await fetch(base+path,{method,headers:{Authorization:'Bearer '+token(uid),'Content-Type':'application/json'},
        body:data ? JSON.stringify(method === 'POST' ? data : {fields:fields(data)}) : undefined});
    const body = await response.text();
    assert.equal(response.status,expected,method+' '+path+' '+uid+' '+body);
    return body;
}
(async () => {
    const id = crypto.randomUUID(), team = '/worshipTeams/'+id;
    const profile = {name:'Player',instrument:'Bass',capo:2,transpose:-1,size:16,lyrics:false,
        theme:'dark',dark:'#102030,#aabbcc',light:'',favorites:['a','b']};
    const path = '/musicianProfiles/one';
    await check(path,'one','PATCH',profile);
    await check(path,'two','GET',null,403);
    await check(path,'two','PATCH',profile,403);
    await check('/musicianProfiles/guest','guest','PATCH',profile,403);
    await check(path,'one','PATCH',{...profile,capo:12},403);
    await check(path,'one','PATCH',{...profile,admin:true},403);
    const leader = { name:'Leader',instrument:'Keys' }, player = {name:'Player',instrument:'Bass'};
    const initial = { church:'Test',name:'Band',owner:'one',ids:['one'],members:{one:leader} };
    await check(team,'one','PATCH',initial);
    await check(team,'two','GET',null,403);
    await check('/worshipTeams','two','GET',null,403);
    await check(team,'one','PATCH',{...initial,ids:['one','two'],members:{one:leader,two:player}},403);
    await check(team+'/requests/two','two','PATCH',player);
    await check(team+'/requests/two','three','GET',null,403);
    await check(team+'/requests','one','GET');
    const joined = {...initial,ids:['one','two'],members:{one:leader,two:player}};
    await check(team,'two','PATCH',joined,403);
    await check(team,'one','PATCH',joined);
    await check(team+'/requests/two','one','DELETE');
    await check(team,'two','GET');
    const query = {structuredQuery:{from:[{collectionId:'worshipTeams'}],where:{fieldFilter:{
        field:{fieldPath:'ids'},op:'ARRAY_CONTAINS',value:field('two')}}}};
    assert.ok((await check(':runQuery','two','POST',query)).includes(id));
    await check(team,'two','PATCH',{...joined,name:'Changed'},403);
    await check(team,'two','PATCH',{...joined,owner:'two'},403);
    await check(team,'two','PATCH',{...joined,members:{one:player,two:player}},403);
    await check(team,'two','PATCH',{...joined,members:{one:leader,two:{...player,instrument:'Drums'}}});
    await check(team,'two','DELETE',null,403);
    await check(team,'two','PATCH',initial);
    await check(team,'two','GET',null,403);
    await check(team,'one','DELETE');
    console.log('Profile and team Firestore access tests passed');
})().catch(error=>{console.error(error); process.exitCode=1;});
