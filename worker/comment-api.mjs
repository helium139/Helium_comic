import {CommentError,createCommentService} from '../functions/lib/comments/service.mjs';
import {verifyFirebaseToken} from './source/firebase-auth.js';

const methods=new Map([['listComments','list'],['createComment','create'],['editComment','edit'],
    ['deleteComment','remove'],['moderateComment','moderate']]);
const statuses={unauthenticated:401,'permission-denied':403,'invalid-argument':400,
    'not-found':404,'already-exists':409,'failed-precondition':400,'resource-exhausted':429};
const publicOrigins=new Set(['https://heliumtg.com','https://www.heliumtg.com']);

async function readPayload(request){
    const limit=24576;
    if(Number(request.headers.get('Content-Length'))>limit)throw new CommentError('invalid-argument','Payload too large');
    const stream=request.body?.getReader();
    if(!stream)throw new CommentError('invalid-argument','Expected callable data');
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let bytes=0,text='';
    try{
        for(;;){
            const {done,value}=await stream.read();
            if(done)return text+decoder.decode();
            bytes+=value.byteLength;
            if(bytes>limit){
                await stream.cancel();
                throw new CommentError('invalid-argument','Payload too large');
            }
            text+=decoder.decode(value,{stream:true});
        }
    }catch(error){
        if(error instanceof CommentError)throw error;
        throw new CommentError('invalid-argument','Invalid request body');
    }finally{stream.releaseLock();}
}

export function createCommentWorker({serviceOptions,service=createCommentService(serviceOptions),
    resolveActor,verifyToken=verifyFirebaseToken,frontendOrigin}){
    if(typeof resolveActor!=='function')throw Error('Fresh Firebase authority resolver required');
    const guestRequests=new Map();
    return {async fetch(request){
        const method=methods.get(new URL(request.url).pathname.split('/').at(-1));
        if(!method)return new Response(null,{status:404});
        const origin=request.headers.get('Origin');
        if(origin&&!publicOrigins.has(origin)&&origin!==frontendOrigin)return new Response(null,{status:403});
        const headers=new Headers({'Cache-Control':'private, no-store'});
        if(origin){
            headers.set('Vary','Origin');
            headers.set('Access-Control-Allow-Origin',origin);
        }
        if(request.method==='OPTIONS'){
            headers.set('Access-Control-Allow-Headers','Content-Type, Authorization');
            headers.set('Access-Control-Allow-Methods','POST');
            return new Response(null,{status:204,headers});
        }
        if(request.method!=='POST')return new Response(null,{status:405,headers});
        try{
            const input=await readPayload(request);
            let body;
            try{body=JSON.parse(input);}catch{throw new CommentError('invalid-argument','Invalid JSON');}
            if(!body?.data||typeof body.data!=='object'||Array.isArray(body.data)||Object.keys(body).length!==1){
                throw new CommentError('invalid-argument','Expected callable data');
            }
            const authorization=request.headers.get('Authorization');
            let actor={};
            if(authorization){
                const match=/^Bearer ([^\s]{1,8192})$/.exec(authorization);
                let identity;
                try{if(match)identity=await verifyToken(match[1]);}catch{}
                if(!identity?.uid){
                    if(method==='list')actor={};
                    else throw new CommentError('unauthenticated','Invalid authentication');
                }else{
                    try{actor=await resolveActor(identity,match[1]);}
                    catch(error){
                        if(method==='list')actor={};
                        else if(['unauthenticated','permission-denied'].includes(error?.code)){
                            throw new CommentError(error.code,'Current account denied');
                        }else throw error;
                    }
                    if(method!=='list'&&actor?.uid!==identity.uid)throw new CommentError('permission-denied','Invalid authority');
                    if(method==='list'&&actor?.uid!==identity.uid)actor={};
                }
            }else if(method!=='list'){
                throw new CommentError('unauthenticated','Sign in to comment');
            }
            let result;
            if(method==='list'&&!authorization&&guestRequests.size<128){
                let pending=guestRequests.get(input);
                if(!pending){
                    pending=service.list(body.data,actor).finally(()=>{
                        if(guestRequests.get(input)===pending)guestRequests.delete(input);
                    });
                    guestRequests.set(input,pending);
                }
                result=await pending;
            }else{
                result=await service[method](body.data,actor);
                if(method!=='list')guestRequests.clear();
            }
            return Response.json({result},{headers});
        }catch(error){
            const known=error instanceof CommentError;
            const code=known?error.code:'unavailable';
            return Response.json({error:{status:code.replaceAll('-','_').toUpperCase(),
                message:known?error.message:'Comments temporarily unavailable'}},{status:statuses[code]??503,headers});
        }
    }};
}
