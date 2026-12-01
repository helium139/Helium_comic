import {createAuthority} from './authority.mjs';
import {createGoogleIdentityBridge} from './google-identity-bridge.mjs';
import {firebaseAuthAccessTokenSupplier} from './google-access-token.mjs';
const cache=new WeakMap();
export function boundAuthority(env,{catalogue,fetchImpl=fetch,clock=Date.now}={}){
 if(!cache.has(env)){
  const project=env.FIREBASE_PROJECT_ID;
  if(!/^[a-z][a-z0-9-]{4,29}$/.test(project??''))throw Error('Explicit Firebase Auth project required');
  const getAccessToken=firebaseAuthAccessTokenSupplier({project,serviceAccountJSON:env.GOOGLE_IDENTITY_SERVICE_ACCOUNT_JSON,fetchImpl,clock});
  const bridge=createGoogleIdentityBridge({project,getAccessToken,fetchImpl});
  cache.set(env,createAuthority({db:env.DB,bridge,catalogue,clock,mirrorRenewal:'explicit',authOnly:true}));
 }
 return cache.get(env);
}
export async function requireFreeCapacity(db,features,clock=Date.now){
 const row=await db.prepare('SELECT verified,evidence_hash,free_features,free_expires FROM migration_gate WHERE id=1').first();
 let enabled=[];try{enabled=JSON.parse(row?.free_features||'[]');}catch{}
 if(row?.verified!==1||!/^[a-f0-9]{64}$/.test(row.evidence_hash||'')||row.free_expires<=clock()||!features.every(f=>enabled.includes(f))){
  const e=new Error('Verified restore and Free capacity evidence required');e.code='failed-precondition';throw e;
 }
 return row;
}

export async function installPaidReadiness(db) {
    await db.prepare(`CREATE TABLE IF NOT EXISTS paid_migration_gate (
        id INTEGER PRIMARY KEY CHECK(id=1), plan TEXT NOT NULL CHECK(plan='paid'),
        restore_hash TEXT NOT NULL, rollback_hash TEXT NOT NULL, capacity_hash TEXT NOT NULL,
        features TEXT NOT NULL, expires_at INTEGER NOT NULL
    )`).run();
    await db.prepare(`CREATE TABLE IF NOT EXISTS paid_writer_readiness (
        id INTEGER PRIMARY KEY CHECK(id=1), epoch TEXT NOT NULL, restore_hash TEXT NOT NULL, read_time TEXT NOT NULL
    )`).run();
}

export async function requirePaidWriterReadiness(db, epoch, clock=Date.now) {
    const gates=await requirePaidReadiness(db,['views'],clock);
    const row=await db.prepare(`SELECT w.epoch,w.restore_hash,w.read_time
        FROM paid_writer_readiness w JOIN restore_watermark r
        ON r.id=w.id AND r.backup_hash=w.restore_hash AND r.read_time=w.read_time
        JOIN view_writer v ON v.id=w.id AND v.epoch=w.epoch WHERE w.id=1`).first();
    if(!/^d1-[a-z0-9-]{1,64}$/.test(epoch??'')||row?.epoch!==epoch||row?.restore_hash!==gates.restore_hash){
        const error=new Error('Paid writer readiness does not match T1 and epoch');
        error.code='failed-precondition';throw error;
    }
    return row;
}

export async function requirePaidReadiness(db, features, clock = Date.now) {
    const row = await db.prepare('SELECT * FROM paid_migration_gate WHERE id=1').first();
    let ready;
    try { ready = JSON.parse(row?.features ?? '[]'); } catch { ready = []; }
    const hashes = [row?.restore_hash, row?.rollback_hash, row?.capacity_hash];
    const active = await db.prepare("SELECT c.enabled,g.verified FROM config c JOIN migration_gate g ON g.id=c.id WHERE c.id=1").first();
    if (!Array.isArray(ready) || row?.plan !== 'paid' ||
        hashes.some(hash => !/^[a-f0-9]{64}$/.test(hash ?? '')) ||
        active?.enabled !== 1 || active?.verified !== 1 ||
        !features.every(feature => ready.includes(feature))) {
        const error = new Error('Paid migration readiness evidence required');
        error.code = 'failed-precondition';
        throw error;
    }
    return row;
}
