import test from 'node:test';
import assert from 'node:assert/strict';
import {activeHost, validCommand} from '../js/presenter-remote.js';

const room = {hostUid:'leader',status:'active'};
const user = {uid:'leader',isAnonymous:false};

test('only a signed-in host in an active room can use the phone remote', () => {
    assert.ok(activeHost(room,user));
    assert.equal(activeHost(room,{uid:'musician'}),false);
    assert.equal(activeHost(room,{...user,isAnonymous:true}),false);
    assert.equal(activeHost(room,null),false);
    for (const status of ['ended','deleting']) assert.equal(activeHost({...room,status},user),false);
});

test('reject stale, foreign, duplicate, future and unexpected commands', () => {
    const now = 20000;
    const request = {action:'slideNext',id:'one',at:now};
    const remote = {request,session:'current',until:now+20000};
    const valid = data => validCommand(data,'current',now);
    assert.ok(valid(remote));
    assert.equal(valid(null),false);
    assert.equal(valid({...remote,session:'previous'}),false);
    assert.equal(valid({...remote,reply:{id:'one'}}),false);
    assert.equal(valid({...remote,until:now}),false);
    for (const patch of [{at:now-10000},{at:now+10001},{at:null},{action:'presenterEndRoom'},{id:''}])
        assert.equal(valid({...remote,request:{...request,...patch}}),false);
});
