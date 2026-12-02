import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {generateKeyPair, exportJWK, SignJWT} from '../worker/node_modules/jose/dist/webapi/index.js';

const toolDir = process.env.HELIUM_WRANGLER_MODULES;
test('real local WebSockets share history, verify Firebase signatures, moderate, and retain limits', {skip:!toolDir}, async t=>{
    const require = createRequire(resolve(toolDir,'wrangler/package.json'));
    const {build} = require('esbuild');
    const {Miniflare} = require('miniflare');
    const {privateKey, publicKey} = await generateKeyPair('RS256', {extractable:true});
    const keys = {keys:[{...await exportJWK(publicKey),kid:'local-chat-fixture'}]};
    const token = (sub, role) => {
        const now = Math.floor(Date.now()/1000);
        return new SignJWT({role, auth_time:now}).setSubject(sub).setProtectedHeader({alg:'RS256',kid:'local-chat-fixture'})
            .setIssuer('https://securetoken.google.com/helium-team-d7f80').setAudience('helium-team-d7f80')
            .setIssuedAt(now).setExpirationTime(now+300).sign(privateKey);
    };
    const {outputFiles} = await build({stdin:{resolveDir:resolve('worker'),contents:`
        import {createLocalJWKSet} from 'jose';
        import {CommunityRoom} from './community/room.mjs';
        import {communityGateway} from './community/gateway.mjs';
        import {verifyFirebaseToken} from './source/firebase-auth.js';
        const jwks=createLocalJWKSet(${JSON.stringify(keys)});
        const verify=token=>verifyFirebaseToken(token,jwks);
        const ledger={async fetch(url,request){
            const user=await verify(request.headers.Authorization.slice(7));
            return Response.json({result:user});
        }};
        export class FixtureRoom extends CommunityRoom {
            constructor(state,env){super(state,{...env,LEDGER:ledger},{
                verifyToken:verify,async fetchImpl(url,opts){
                    const u=await verify(JSON.parse(opts.body).idToken);
                    return Response.json({users:[{localId:u.uid,validSince:'1',displayName:'Fixture Reader'}]});
                }
            });}
        }
        export default {fetch(r,env){return communityGateway(r,{...env,LEDGER:ledger},verify);}};
    `},bundle:true,write:false,format:'esm',platform:'browser',external:['node:*']});
    const {convertV4MiniflareOptions} = require('miniflare');
    const mf = new Miniflare(convertV4MiniflareOptions({
        modules:true,script:outputFiles[0].text,compatibilityDate:'2026-10-19',
        durableObjects:{CHAT_ROOM:{className:'FixtureRoom',useSQLite:true}},
        bindings:{CHAT_ENABLED:'true',FIREBASE_WEB_API_KEY:'local-test'},
    }));
    t.after(()=>mf.dispose());
    const connect = async ip => {
        const response = await mf.dispatchFetch('https://example.test/community/socket', {
            headers:{Upgrade:'websocket',Origin:'https://heliumtg.com','CF-Connecting-IP':ip},
        });
        assert.equal(response.status,101);
        const socket=response.webSocket;
        const events=[];
        socket.addEventListener('message', e=>events.push(JSON.parse(e.data)));
        socket.accept();
        return {socket,events,send:packet=>socket.send(JSON.stringify(packet))};
    };
    const event = async (client,type) => {
        for(let i=0;i<80;i++){
            const index=client.events.findIndex(e=>e.type===type);
            if(index>=0)return client.events.splice(index,1)[0];
            await wait(25);
        }
        assert.fail('Missing WebSocket event '+type);
    };
    const moderate = (identity,input)=>mf.dispatchFetch('https://example.test/community/moderation',{
        method:'POST',headers:{Origin:'https://heliumtg.com',Authorization:'Bearer '+identity,'Content-Type':'application/json'},
        body:JSON.stringify(input),
    });
    const reader=await connect('192.0.2.1'), preview=await connect('192.0.2.2'), anon=await connect('192.0.2.3');
    assert.deepEqual((await event(preview,'history')).messages,[]);
    let message={type:'message',nonce:crypto.randomUUID(),text:'<img onerror=alert(1)>',role:'admin',name:'spoof'};
    anon.send(message);
    assert.match((await event(anon,'error')).message,/đăng nhập/);
    const userJWT=await token('fixture-reader','user');
    reader.send({type:'auth',token:userJWT});
    const authenticated=await event(reader,'authenticated');
    assert.equal(typeof authenticated.sender,'string');
    reader.send(message);
    const {message:posted}=await event(preview,'message');
    assert.equal(posted.sender,authenticated.sender);
    assert.equal(posted.name,'Fixture Reader');
    assert.equal(posted.text,message.text);
    assert.equal(posted.badge,null);
    assert.equal((await event(reader,'message')).message.id,posted.id);
    reader.send({...message,nonce:crypto.randomUUID()});
    assert.match((await event(reader,'error')).message,/quá nhanh/);
    const reconnect=await connect('192.0.2.4');
    assert.deepEqual((await event(reconnect,'history')).messages.map(m=>m.id),[posted.id]);
    assert.equal((await moderate(await token('fixture-leader','team_leader'),{action:'list'})).status,403);
    const admin=await token('fixture-admin','admin');
    assert.equal((await moderate(admin,{action:'mute',subject:posted.sender})).status,200);
    reconnect.send({type:'auth',token:userJWT});await event(reconnect,'authenticated');
    reconnect.send({...message,nonce:crypto.randomUUID()});
    assert.match((await event(reconnect,'error')).message,/hạn chế/);
    assert.equal((await moderate(admin,{action:'ban',subject:posted.sender})).status,200);
    const banned=await connect('192.0.2.5');reader.socket.close();
    banned.send({type:'auth',token:userJWT});await event(banned,'authenticated');
    banned.send({...message,nonce:crypto.randomUUID()});assert.match((await event(banned,'error')).message,/hạn chế/);
    assert.equal((await moderate(admin,{action:'unban',subject:posted.sender})).status,200);
    assert.equal((await moderate(admin,{action:'delete',id:posted.id})).status,200);
    assert.equal((await event(preview,'delete')).id,posted.id);
});
