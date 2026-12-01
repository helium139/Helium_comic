import {viewCallable} from "./view-callables.js";
export async function currentStaffClaims(user){
 const current=await viewCallable('getCurrentAccess')({});
 if(current.uid!==user.uid)throw Error('Authority identity mismatch');
 const matches=claims=>claims.accessVersion===current.accessVersion&&(claims.role||'user')===current.role&&(claims.teamId||null)===(current.teamId||null);
 let token=await user.getIdTokenResult();
 if(!matches(token.claims))token=await user.getIdTokenResult(true);
 if(!matches(token.claims))throw Error('Access synchronization pending; refresh before staff operations');
 return token.claims;
}
