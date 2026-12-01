import {importPKCS8,SignJWT} from 'jose';

// Secret-store input only. No account/key is created, fetched or logged here.
const authScope='https://www.googleapis.com/auth/identitytoolkit';
export function firebaseAuthAccessTokenSupplier({project,serviceAccountJSON,fetchImpl=fetch,clock=Date.now}){
 if(!/^[a-z][a-z0-9-]{4,29}$/.test(project??''))throw Error('Explicit Firebase Auth project required');
 return createSupplier({serviceAccountJSON,fetchImpl,clock,scope:authScope,project});
}
export function googleAccessTokenSupplier({serviceAccountJSON,fetchImpl=fetch,clock=Date.now}){
 return createSupplier({serviceAccountJSON,fetchImpl,clock,scope:authScope+' https://www.googleapis.com/auth/datastore'});
}
function createSupplier({serviceAccountJSON,fetchImpl,clock,scope,project}){
 let cached,expires=0,pending,key;
 return async()=>{
  if(cached&&expires>clock()+60000)return cached;
  if(pending)return pending;
  pending=(async()=>{
   let account;try{account=JSON.parse(serviceAccountJSON);}catch{throw Error('Backend Google credential unavailable');}
   if(account.type!=='service_account'||!account.client_email?.endsWith('.gserviceaccount.com')||!account.private_key?.includes('PRIVATE KEY'))throw Error('Backend Google credential unavailable');
   if(project&&(account.project_id!==project||!account.client_email.endsWith('@'+project+'.iam.gserviceaccount.com')))throw Error('Firebase Auth credential project mismatch');
   try{key ||= await importPKCS8(account.private_key,'RS256');}
   catch{throw Error('Backend Google credential key unavailable');}
   const issued=Math.floor(clock()/1000);
   let assertion;
   try{assertion=await new SignJWT({scope})
    .setProtectedHeader({alg:'RS256',typ:'JWT',...(account.private_key_id?{kid:account.private_key_id}:{})})
    .setIssuer(account.client_email).setAudience('https://oauth2.googleapis.com/token').setIssuedAt(issued).setExpirationTime(issued+3600).sign(key);}
   catch{throw Error('Backend Google credential assertion unavailable');}
   let response;
   for(let attempt=0;attempt<3&&!response;attempt++){
    try{response=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});}
    catch{if(attempt===2)throw Error('Backend Google authorization unavailable');}
   }
   if(!response.ok)throw Error('Backend Google authorization rejected');
   const body=await response.json();if(!body.access_token||!Number.isFinite(Number(body.expires_in)))throw Error('Backend Google authorization unavailable');
   cached=body.access_token;expires=clock()+Math.max(0,Number(body.expires_in))*1000;return cached;
  })().finally(()=>{pending=null;});return pending;
 };
}
