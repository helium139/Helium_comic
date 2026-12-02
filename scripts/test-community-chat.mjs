import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {areChatMessagesGrouped, updateChatWindow, wantsChatSend} from '../assets/js/community-chat.mjs';
import {CommunityRoom, chatText, nextMessageWindow} from '../worker/community/room.mjs';
import {communityGateway} from '../worker/community/gateway.mjs';

test('shared rolling window deduplicates replay and keeps newest 30 in order', () => {
    let rows = [];
    for (let at=1; at<=31; at++) rows = updateChatWindow(rows, {type:'message', message:{id:String(at), at}});
    assert.equal(rows.length, 30);
    assert.equal(rows[0].id, '2');
    assert.deepEqual(updateChatWindow(rows, {type:'history', messages:[...rows].reverse().concat(rows[15])}), rows);
    assert.equal(updateChatWindow(rows, {type:'delete', id:'20'}).length, 29);
});

test('message grouping uses stable sender identity and a two-minute window', () => {
    const first = {sender:'hashed-sender', at:1000};
    assert.equal(areChatMessagesGrouped(first, {sender:first.sender, at:121000}), true);
    assert.equal(areChatMessagesGrouped(first, {sender:'other-sender', at:2000}), false);
    assert.equal(areChatMessagesGrouped(first, {sender:first.sender, at:121001}), false);
    assert.equal(areChatMessagesGrouped(first, {sender:first.sender, at:999}), false);
    assert.equal(areChatMessagesGrouped(first, {at:2000}), false);
});

test('input limits preserve Unicode and do not send during Vietnamese IME composition', () => {
    assert.equal(chatText(''), null);
    assert.equal(chatText('á'.repeat(301)), null);
    assert.equal(chatText('spam link', ['spam']), null);
    assert.equal(chatText('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>');
    assert.equal(wantsChatSend({key:'Enter', isComposing:true}), false);
    assert.equal(wantsChatSend({key:'Enter', shiftKey:true}), false);
    assert.equal(wantsChatSend({key:'Enter'}), true);
    assert.equal(nextMessageWindow([1000], 2000), null);
    assert.equal(nextMessageWindow(Array.from({length:20},(_,i)=>2000*i), 42000), null);
});

test('gateway rejects closed features, foreign origins, and anonymous moderation', async () => {
    const request = (origin, path) => new Request('https://worker.test/community/' + path,{
        method:'POST', headers:{Origin:origin},
    });
    const env = {CHAT_ENABLED:'true', CHAT_ROOM:{idFromName:()=>1,get:()=>({})}};
    assert.equal((await communityGateway(request('https://foreign.test','moderation'), env)).status,403);
    assert.equal((await communityGateway(request('https://heliumtg.com','moderation'), {})).status,404);
    assert.equal((await communityGateway(request('https://heliumtg.com','moderation'), env)).status,401);
});

test('disabled community chat hides its UI without opening a socket', async () => {
    const root = {hidden:false, dataset:{community:'room'}};
    const previousDocument = globalThis.document;
    const previousWebSocket = globalThis.WebSocket;
    let socketAttempts = 0;
    globalThis.document = {querySelector:selector => selector === '[data-community]' ? root : null};
    globalThis.WebSocket = class { constructor() { socketAttempts++; } };
    try {
        await import('../assets/js/community-chat.mjs?disabled-check');
        assert.equal(root.hidden, true);
        assert.equal(socketAttempts, 0);
    } finally {
        if (previousDocument === undefined) delete globalThis.document;
        else globalThis.document = previousDocument;
        if (previousWebSocket === undefined) delete globalThis.WebSocket;
        else globalThis.WebSocket = previousWebSocket;
    }
});

function socket(attachment = {lastAuth:0}) {
    return {
        events:[], closed:false,
        send(data){this.events.push(JSON.parse(data));},
        close(){this.closed = true;},
        serializeAttachment(value){attachment=value;},
        deserializeAttachment(){return attachment;},
    };
}

test('authenticated chat events identify the current pseudonymous sender', async t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const sql = {exec(query,...args){
        if (query.startsWith('CREATE TABLE')) {db.exec(query);return;}
        const rows=db.prepare(query).all(...args);
        return {toArray:()=>rows,one:()=>rows[0]};
    }};
    const client = socket();
    const state = {getWebSockets:()=>[client],storage:{sql,async getAlarm(){return 1;}}};
    const room = new CommunityRoom(state,{FIREBASE_WEB_API_KEY:'fixture'},{
        verifyToken:async()=>({uid:'fixture-user',role:'user'}),
        fetchImpl:async()=>Response.json({users:[{localId:'fixture-user',validSince:'1'}]}),
    });
    const now = Math.floor(Date.now()/1000);
    const payload = Buffer.from(JSON.stringify({sub:'fixture-user',auth_time:now,exp:now+300})).toString('base64url');
    const token = `e30.${payload}.fixture`;
    await room.webSocketMessage(client,JSON.stringify({type:'auth',token}));
    const authenticated = client.events.find(event=>event.type==='authenticated');
    assert.equal(typeof authenticated.sender,'string');
    assert.notEqual(authenticated.sender,'fixture-user');
    await room.webSocketMessage(client,JSON.stringify({
        type:'message',text:'fixture message',nonce:crypto.randomUUID(),
    }));
    assert.equal(client.events.find(event=>event.type==='message').message.sender,authenticated.sender);
});

test('durable storage enforces sender gates across reconnects and broadcasts deletion', async t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const sql = {exec(query,...args){
        if (query.startsWith('CREATE TABLE')) {db.exec(query);return;}
        const rows=db.prepare(query).all(...args);
        return {toArray:()=>rows,one:()=>rows[0]};
    }};
    const guests=[socket(),socket()];
    const active = {sender:'a'.repeat(64),name:'Bạn đọc',badge:null,avatar:null,lastAuth:Date.now(),validUntil:Date.now()+100000};
    const reader=socket(active), sockets=[...guests,reader];
    const state={getWebSockets:()=>sockets,storage:{sql,async getAlarm(){return 1;}}};
    const room=new CommunityRoom(state,{CHAT_HISTORY_LIMIT:'30'});
    const frame = JSON.stringify({type:'message',text:'Xin chào',nonce:crypto.randomUUID(),role:'admin',name:'spoof'});
    await room.webSocketMessage(guests[0],frame);
    assert.equal(guests[0].closed,true);
    await room.webSocketMessage(reader,frame);
    assert.equal(room.recent().length,1);
    assert.equal(guests[1].events.at(-1).message.name,'Bạn đọc');
    assert.equal(guests[1].events.at(-1).message.badge,null);
    assert.equal(reader.events.some(e=>e.type==='message'),true);
    const replay=socket(active);
    const reloaded=new CommunityRoom(state,{});
    await reloaded.webSocketMessage(replay,frame);
    assert.equal(reloaded.recent().length,1);
    assert.equal(replay.events.at(-1).type,'error');
    await reloaded.moderate({action:'mute',subject:active.sender,actor:'admin'});
    await room.webSocketMessage(socket(active),frame);
    assert.equal(room.recent().length,1);
    await reloaded.moderate({action:'ban',subject:active.sender,actor:'admin'});
    const afterBan=socket(active);
    await room.webSocketMessage(afterBan,frame);
    assert.match(afterBan.events.at(-1).message,/hạn chế/);
    await reloaded.moderate({action:'unban',subject:active.sender,actor:'admin'});
    const id=room.recent()[0].id;
    await reloaded.moderate({action:'delete',id,actor:'admin'});
    assert.deepEqual(guests[1].events.at(-1),{type:'delete',id});
    assert.equal(room.recent().length,0);
});
