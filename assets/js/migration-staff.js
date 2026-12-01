import {viewCallable} from "./view-callables.js";
export async function currentStaffClaims(user){
 const current=await viewCallable('getCurrentAccess')({});
 if(current.uid!==user.uid)throw Error('Authority identity mismatch');
 const matches=claims=>{
  const claimVersion=claims.accessVersion;
  const compatibleVersion=current.accessVersion===0
   ?claimVersion===0||claimVersion===undefined
   :claimVersion===current.accessVersion;
  return compatibleVersion&&(claims.role||'user')===current.role&&(claims.teamId||null)===(current.teamId||null);
 };
 let token=await user.getIdTokenResult();
 if(!matches(token.claims))token=await user.getIdTokenResult(true);
 if(!matches(token.claims))throw Error('Access synchronization pending; refresh before staff operations');
 return token.claims;
}
