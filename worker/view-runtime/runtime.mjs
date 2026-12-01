import {createD1Views} from './service.mjs';
import {createD1ReportJobs} from './report-jobs.mjs';
import {authorizeAnalytics,deny,validSlug} from '../../functions/lib/views/policy.mjs';
import {requireAdmin} from '../../functions/lib/reports/accounting.mjs';
import {utcMonths} from '../../functions/lib/reports/utc-months.mjs';
import {verifyFirebaseToken} from '../source/firebase-auth.js';
import {publishedCatalogue} from '../../functions/lib/views/catalogue.mjs';
import {createGoogleExporter} from '../../functions/lib/reports/google.mjs';
import {boundAuthority,requireFreeCapacity,requirePaidReadiness,requirePaidWriterReadiness} from './bindings.mjs';
import {verifyAppCheck} from './app-check.mjs';
import {verifyBridge} from '../../functions/lib/views/migration-bridge.mjs';
import {currentFirebaseActor} from './current-firebase-actor.mjs';
import {handleProductionDelta} from './production-delta.mjs';
import nativeCounter from './native-counter.mjs';
import appData,{appDataWriterDatabase} from '../app-data/runtime.mjs';
import {createAuthority} from './authority.mjs';

const origins=new Set(['https://heliumtg.com','https://www.heliumtg.com','http://localhost:8000','http://127.0.0.1:8000']);
const names=new Set(['startChapterViewSession','recordChapterView','getChapterViewAnalytics','getMonthlyViewDashboard','getMonthlyViewReports','generateMonthlyViewReport','retryMonthlyViewReport','setUserAccess','getCurrentAccess','listTeamLeaders','resolveTeamLeaderEmail']);

// Privileged authority is code-injected and must resolve current server authority,
// never a browser role. No default adapter silently falls back to stale claims.
export function createMigrationRuntime({verifyToken=verifyFirebaseToken,catalogue=publishedCatalogue,authority,exporterFactory,appCheck=verifyAppCheck,clock=Date.now}={}) {
 const appDataEnvironments=new WeakMap();
 const claimsAuthorities=new WeakMap();
 const requireReadiness=(env,features)=>env.VIEW_WORKERS_PLAN==='paid'&&features.includes('views')?
  requirePaidWriterReadiness(env.DB,env.VIEW_WRITER_EPOCH,clock):
  (env.VIEW_WORKERS_PLAN==='paid'?requirePaidReadiness:requireFreeCapacity)(env.DB,features,clock);
 const services=env=>{
  const writerEpoch=env.VIEW_WORKERS_PLAN==='paid'?(env.VIEW_WRITER_EPOCH??null):undefined;
  const views=createD1Views({db:env.DB,secret:env.VIEW_READER_HMAC_KEY,catalogue,clock,writerEpoch,requireEvidence:env.VIEW_WORKERS_PLAN==='paid'});
  const exporter=exporterFactory?exporterFactory(env):createGoogleExporter({clientId:env.GOOGLE_REPORT_CLIENT_ID,clientSecret:env.GOOGLE_REPORT_CLIENT_SECRET,refreshToken:env.GOOGLE_REPORT_REFRESH_TOKEN,atomicSnapshot:true});
  return {views,reports:createD1ReportJobs({db:env.DB,views,exporter,folderId:env.GOOGLE_REPORT_FOLDER_ID,clock,writerEpoch,
   reportScheduler:env.VIEW_REPORT_SCHEDULER})};
 };
 async function analytics(data,actor,env,views){
  const scope=authorizeAnalytics(actor,data.scopeId),parts=data.scopeId.split(':');
  const months=utcMonths(clock()),config=await env.DB.prepare('SELECT * FROM config WHERE id=1').first();
  const total=await views.analytics({...data,period:'all'},actor),monthly=await views.analytics({...data,period:months.currentPeriod},actor);
  const children=[];let nextCursor=null;
  if(data.includeChildren&&scope.kind!=='chapter'){
   const where=[],args=[];
   if(scope.teamId){where.push('team=?');args.push(scope.teamId);}
   if(scope.kind==='manga'){where.push('manga=?');args.push(parts[2]);}
   const period=data.period||'all';
   if(period!=='all'){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))deny('invalid-argument','Invalid period');where.push('month=?');args.push(period);}
   const cursor=data.cursor||'';if(typeof cursor!=='string'||cursor.length>650)deny('invalid-argument','Invalid cursor');
   const field=scope.kind==='site'?'team':scope.kind==='team'?'manga':'chapter';
   const prefix=scope.kind==='site'?"'team:'||team":scope.kind==='team'?"'manga:'||team||':'||manga":"'chapter:'||team||':'||manga||':'||chapter";
   const sql=`SELECT team,${scope.kind==='site'?"NULL AS manga":'manga'},${scope.kind==='manga'?'chapter':"NULL AS chapter"},${prefix} AS scopeId,count(*) AS validViews FROM events ${where.length?'WHERE '+where.join(' AND '):''} GROUP BY ${field} HAVING scopeId>? ORDER BY scopeId LIMIT 26`;
   const rows=(await env.DB.prepare(sql).bind(...args,cursor).all()).results;
   children.push(...rows.slice(0,25).map(r=>({scopeId:r.scopeId,kind:scope.kind==='site'?'team':scope.kind==='team'?'manga':'chapter',teamId:r.team,mangaId:r.manga||null,chapterId:r.chapter??null,validViews:r.validViews})));
   if(rows.length>25)nextCursor=rows[24].scopeId;
  }
  return {scopeId:data.scopeId,period:data.period||'all',month:months.currentPeriod,total:total.validViews,monthly:monthly.validViews,active:!!config?.enabled&&config.activation<=clock(),activationAt:config?.activation??null,children,nextCursor};
 }
 async function resolveCurrentAuthority(env,verified,token,claimsOnly=false){
  let provider;
  if(claimsOnly){
   if(!claimsAuthorities.has(env))claimsAuthorities.set(env,createAuthority({db:env.DB,bridge:null,catalogue,clock,mirrorRenewal:'explicit',authOnly:true,authClaimsOnly:true}));
   provider=claimsAuthorities.get(env);
  }else provider=authority||boundAuthority(env,{catalogue,clock});
  const actor=await provider.resolve(verified,token);
  if(!actor||actor.uid!==verified.uid||actor.disabled)deny('permission-denied','Current access denied');
  return actor;
 }
 async function freshActor(request,env,claimsOnly=false){
  const header=request.headers.get('authorization');if(!header?.startsWith('Bearer '))deny('unauthenticated','Sign in required');
  const token=header.slice(7);
  let verified;try{verified=await verifyToken(token,undefined,env.FIREBASE_PROJECT_ID);}catch{deny('unauthenticated','Sign in required');}
  return resolveCurrentAuthority(env,verified,token,claimsOnly);
 }
 return {
  async fetch(request,env){
   const path=new URL(request.url).pathname;
   const migration=await handleProductionDelta(request,env);
   if(migration)return migration;
   const origin=request.headers.get('origin');if(origin&&!origins.has(origin)&&origin!==env.VIEW_FRONTEND_ORIGIN)return new Response('Origin denied',{status:403});
   const headers={'Cache-Control':'no-store',...(origin?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})};
   if(path.startsWith('/api/views/')){
    if(env.CUTOVER_ENABLED!=='true'||env.FIREBASE_PROJECT_ID!=='helium-team-d7f80'||env.VIEW_WORKERS_PLAN!=='paid')return new Response(null,{status:503,headers});
    try{
     await requirePaidWriterReadiness(env.DB,env.VIEW_WRITER_EPOCH,clock);
     const active=await env.DB.prepare('SELECT c.enabled,g.verified FROM config c JOIN migration_gate g ON g.id=c.id WHERE c.id=1').first();
     if(active?.enabled!==1||active.verified!==1)return new Response(null,{status:503,headers});
    }catch{return new Response(null,{status:503,headers});}
    return nativeCounter.fetch(request,env);
   }
   if(path==='/api/me'||path.startsWith('/api/me/')||path.startsWith('/api/comments/')||path.startsWith('/api/manga-stats/')){
    if(env.CUTOVER_ENABLED!=='true'||env.FIREBASE_PROJECT_ID!=='helium-team-d7f80'||env.VIEW_WORKERS_PLAN!=='paid'){
     return new Response(null,{status:503,headers});
    }
    try{
     await requirePaidWriterReadiness(env.DB,env.VIEW_WRITER_EPOCH,clock);
     const active=await env.DB.prepare('SELECT c.enabled,g.verified FROM config c JOIN migration_gate g ON g.id=c.id WHERE c.id=1').first();
     if(active?.enabled!==1||active.verified!==1)return new Response(null,{status:503,headers});
    }catch{return new Response(null,{status:503,headers});}
    let appEnv=appDataEnvironments.get(env);
    if(!appEnv){
     appEnv=Object.create(env,{
      DB:{value:appDataWriterDatabase(env.DB,env.VIEW_WRITER_EPOCH)},
      resolveStaffAuthority:{value:(verified,token)=>resolveCurrentAuthority(env,verified,token)},
     });
     appDataEnvironments.set(env,appEnv);
    }
    return appData.fetch(request,appEnv);
   }
   if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Headers':'Authorization, Content-Type, X-Firebase-AppCheck','Access-Control-Allow-Methods':'POST'}});
   if(env.CUTOVER_ENABLED!=='true')return Response.json({error:{status:'UNAVAILABLE',message:'Migration routing disabled'}},{status:503,headers});
   if(request.method!=='POST')return new Response('Method not allowed',{status:405});
   try{
    const name=path.split('/').at(-1);if(!names.has(name))return new Response('Not found',{status:404});
    const feature=['startChapterViewSession','recordChapterView'].includes(name)?'views':name.includes('Report')?'reports':name==='setUserAccess'||name==='getCurrentAccess'||name==='listTeamLeaders'?'authority':'analytics';
    if(['setUserAccess','getCurrentAccess','listTeamLeaders'].includes(name)&&
       !/^Bearer [^\s]{1,8192}$/.test(request.headers.get('authorization')??'')){
     deny('unauthenticated','Sign in required');
    }
    await requireReadiness(env,feature==='views'?['views']:[feature,'authority']);
    if(env.ENFORCE_APP_CHECK==='true')try{await appCheck(request.headers.get('X-Firebase-AppCheck'),{projectNumber:env.FIREBASE_PROJECT_NUMBER,appId:env.FIREBASE_APP_ID});}catch{deny('unauthenticated','App Check required');}
    // A staging-only injection is not enough: the real deployment also needs a
    // reviewed/imported migration checkpoint before this flag may be enabled.
    const rawBody=await request.text();if(rawBody.length>16384)deny('invalid-argument','Callable payload too large');
    const body=JSON.parse(rawBody);if(!body||Object.keys(body).some(k=>k!=='data'))deny('invalid-argument','Callable data required');
    const data=body.data||{}, {views,reports}=services(env);let result;
    if(name==='startChapterViewSession'||name==='recordChapterView'){
     const bearer=request.headers.get('authorization');let actor={};
     if(bearer){
      const token=/^Bearer ([^\s]{1,8192})$/.exec(bearer)?.[1];
      if(!token)deny('unauthenticated','Sign in required');
      try{actor=await verifyToken(token,undefined,env.FIREBASE_PROJECT_ID);}
      catch{deny('unauthenticated','Sign in required');}
      if(env.VIEW_WORKERS_PLAN==='paid')actor=await currentFirebaseActor(actor,token,{apiKey:env.FIREBASE_WEB_API_KEY});
     }
     const bridge=verifyBridge(env.VIEW_READER_HMAC_KEY,name,rawBody,request.headers,clock());
     if(bridge&&(bridge.uid||null)!==(actor.uid||null))deny('unauthenticated','Bridge identity mismatch');
     if(env.VIEW_WORKERS_PLAN==='paid'&&(!/^d1-[a-z0-9-]{1,64}$/.test(env.VIEW_WRITER_EPOCH??'')||
        bridge&&bridge.epoch!==env.VIEW_WRITER_EPOCH))deny('failed-precondition','D1 writer epoch is closed');
     const network=bridge?.network||request.headers.get('CF-Connecting-IP');
     if(!network)deny('failed-precondition','Trusted edge IP missing');
     result=await views[name==='startChapterViewSession'?'start':'record'](data,{...actor,network:network.toLowerCase().replace(/^::ffff:/,'')});
    }else{
     const actor=await freshActor(request,env,name!=='setUserAccess');
     if(name==='getCurrentAccess')result=actor;
     if(name==='listTeamLeaders'){
      if(Object.keys(data).length)deny('invalid-argument','Team leader listing takes no arguments');
      result=await (authority||boundAuthority(env,{catalogue,clock})).listTeamLeaders(actor);
     }
     if(name==='resolveTeamLeaderEmail'){
      requireAdmin(actor);
      if(typeof data.email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)||Object.keys(data).length!==1){
       deny('invalid-argument','Valid email required');
      }
      const email=data.email.trim().toLowerCase();
      const rows=(await env.DB.prepare('SELECT uid,email,name FROM app_profiles WHERE lower(email)=? LIMIT 2').bind(email).all()).results;
      if(rows.length!==1)deny('not-found','Firebase account not found');
      result={uid:rows[0].uid,email:rows[0].email||email,name:rows[0].name||null};
     }
     if(name==='getChapterViewAnalytics')result=await analytics(data,actor,env,views);
     if(name==='getMonthlyViewDashboard'){
      const scopeId=actor.role==='team_leader'?`team:${actor.teamId}`:data.scopeId;
      if(actor.role==='team_leader'&&data.scopeId&&data.scopeId!==scopeId)deny('permission-denied','Foreign dashboard');
      if(scopeId!=='site'&&!scopeId?.startsWith('team:'))deny('invalid-argument','Invalid dashboard scope');
      const current=await analytics({scopeId},actor,env,views),months=utcMonths(clock());
      const previous=await views.analytics({scopeId,period:months.previousPeriod},actor);
      result={...current,...months,serverNow:clock(),previousMonthly:previous.validViews};
     }
     if(name==='getMonthlyViewReports')result=await reports.history(data,actor);
     if(name==='generateMonthlyViewReport')result=await reports.generate(data,actor);
     if(name==='retryMonthlyViewReport')result=await reports.retry(data,actor);
     if(name==='setUserAccess'){
      requireAdmin(actor);
      if(!data.uid||!['user','admin','team_leader'].includes(data.role)||Object.keys(data).some(k=>!['uid','role','teamId'].includes(k)))deny('invalid-argument','Invalid access change');
      if(data.role==='team_leader'&&(!validSlug(data.teamId)||!(await catalogue()).teams.some(t=>t.id===data.teamId&&t.active)))deny('invalid-argument','Invalid active team');
      result=await (authority||boundAuthority(env,{catalogue,clock})).changeAccess(data,actor);
     }
    }
    return Response.json({result},{headers});
   }catch(error){const code=error.code||'unavailable';return Response.json({error:{status:code.replaceAll('-','_').toUpperCase(),message:'Operation failed: '+code}},{status:code==='unauthenticated'?401:code==='permission-denied'?403:code==='unavailable'?503:400,headers});}
  },
  async scheduled(controller,env,ctx){if(env.CUTOVER_ENABLED!=='true'||env.VIEW_REPORT_SCHEDULER!=='cloudflare')return;try{await requireReadiness(env,['reports']);}catch{return;}ctx.waitUntil(services(env).reports.scheduled());}
 };
}
export default createMigrationRuntime();
