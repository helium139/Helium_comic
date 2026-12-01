import {createCipheriv,createDecipheriv,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';

export function probeAllowed(proof, expected) {
    return /^[a-f0-9]{64}$/.test(proof??'')&&/^[a-f0-9]{64}$/.test(expected??'')&&
        timingSafeEqual(Buffer.from(proof),Buffer.from(expected));
}

const keyFor=(secret,nonce)=>createHmac('sha256',secret).update('transport-identity-probe-v1:'+nonce).digest();
const fields=identity=>[identity.deviceHash,identity.accountHash,identity.networkHash];
export function sealProbeIdentity(secret,nonce,identity) {
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyFor(secret,nonce),iv);
    const bytes=Buffer.concat([cipher.update(JSON.stringify([Date.now(),...fields(identity)])),cipher.final()]);
    return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64url');
}
export function compareProbeIdentity(secret,nonce,sealed,identity) {
    if(typeof sealed!=='string'||!/^[A-Za-z0-9_-]{60,512}$/.test(sealed))throw Error('Invalid probe envelope');
    const bytes=Buffer.from(sealed,'base64url');
    const decoder=createDecipheriv('aes-256-gcm',keyFor(secret,nonce),bytes.subarray(0,12));
    decoder.setAuthTag(bytes.subarray(12,28));
    const [at,device,account,network]=JSON.parse(Buffer.concat([decoder.update(bytes.subarray(28)),decoder.final()]));
    if(!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>30000)throw Error('Probe envelope expired');
    return {readerMatch:device===identity.deviceHash&&account===identity.accountHash,networkMatch:network===identity.networkHash};
}
