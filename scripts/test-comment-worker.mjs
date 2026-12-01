import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommentWorker} from '../worker/comment-api.mjs';

test('coalesces guest list calls only and validates authenticated authority',async()=>{
    let queries=0;
    let release;
    const ready=new Promise(resolve=>{release=resolve;});
    const db={
        doc:()=>({get:async()=>({data:()=>({rootsReady:true})})}),
        collection:()=>{
            const query={where:()=>query,orderBy:()=>query,limit:()=>query,get:async()=>{
                queries++;
                await ready;
                return {docs:[]};
            }};
            return query;
        },
    };
    const worker=createCommentWorker({
        serviceOptions:{db,catalogue:async()=>({data:{fixture:{teamId:'test-team'}},teams:[{id:'test-team'}]})},
        verifyToken:async token=>token==='valid'?{uid:'reader',role:'admin'}:null,
        resolveActor:async()=>({uid:'reader',role:'user'}),
    });
    const call=(name,authorization)=>worker.fetch(new Request('https://worker.test/'+name,{
        method:'POST',headers:{Origin:'https://heliumtg.com',...(authorization?{Authorization:authorization}:{})},
        body:JSON.stringify({data:{mangaId:'fixture'}}),
    }));
    const first=call('listComments'),second=call('listComments');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(queries,1);
    release();
    for(const result of await Promise.all([first,second])){
        assert.equal(result.status,200);
        assert.equal((await result.json()).result.canModerate,false);
        assert.equal(result.headers.get('Cache-Control'),'private, no-store');
    }
    const authenticated=await call('listComments','Bearer valid');
    assert.equal((await authenticated.json()).result.canModerate,false);
    assert.equal(queries,2);
    assert.equal((await call('listComments','Bearer invalid')).status,200);
    assert.equal((await call('createComment')).status,401);
});
