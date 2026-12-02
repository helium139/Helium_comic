import {verifyFirebaseToken} from '../source/firebase-auth.js';

const origins = new Set(['https://heliumtg.com', 'https://www.heliumtg.com']);
const actions = new Set(['delete', 'mute', 'unmute', 'ban', 'unban']);
const subject = /^[a-f0-9]{64}$/;
const messageId = /^[a-f0-9-]{36}$/;

export async function boundedJSON(request, limit = 2048) {
    const stream = request.body?.getReader();
    if (!stream) throw new Error('Empty request');
    let bytes = 0, text = '';
    const decoder = new TextDecoder('utf-8', {fatal: true});
    try {
        while (true) {
            const {done, value} = await stream.read();
            if (done) return JSON.parse(text + decoder.decode());
            bytes += value.byteLength;
            if (bytes > limit) { await stream.cancel(); throw new Error('Payload too large'); }
            text += decoder.decode(value, {stream: true});
        }
    } finally { stream.releaseLock(); }
}

export async function communityGateway(request, env, verifyToken = verifyFirebaseToken) {
    const path = new URL(request.url).pathname;
    const origin = request.headers.get('Origin');
    const headers = {'Cache-Control': 'no-store', 'Vary': 'Origin'};
    if (!origins.has(origin) && (!env.CHAT_LOCAL_ORIGIN || origin !== env.CHAT_LOCAL_ORIGIN)) {
        return new Response(null, {status: 403, headers});
    }
    headers['Access-Control-Allow-Origin'] = origin;
    const respond = (status, error) => Response.json({error}, {status, headers});
    if (env.CHAT_ENABLED !== 'true' || !env.CHAT_ROOM) return respond(404, 'disabled');
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: {
        ...headers, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST',
    }});
    const room = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('global'));
    if (path === '/community/socket' && request.method === 'GET') {
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return respond(426, 'websocket');
        const ip = request.headers.get('CF-Connecting-IP');
        if (!ip) return respond(403, 'edge');
        return room.fetch('https://room.internal/socket', {headers: {Upgrade: 'websocket', 'X-Chat-Network': ip}});
    }
    if (path !== '/community/moderation' || request.method !== 'POST') return respond(404, 'not-found');
    const bearer = /^Bearer ([^\s]{1,8192})$/.exec(request.headers.get('Authorization') ?? '');
    if (!bearer) return respond(401, 'unauthenticated');
    let actor;
    try {
        const identity = await verifyToken(bearer[1]);
        const current = await env.LEDGER.fetch('https://ledger.internal/getCurrentAccess', {
            method: 'POST', headers: {Authorization: bearer[0], 'Content-Type': 'application/json'},
            body: JSON.stringify({data: {}}), signal: AbortSignal.timeout(8000),
        });
        if (!current.ok) return respond(403, 'forbidden');
        actor = (await current.json()).result;
        if (actor?.uid !== identity.uid || actor.role !== 'admin') return respond(403, 'forbidden');
    } catch { return respond(403, 'forbidden'); }
    let input;
    try { input = await boundedJSON(request); } catch { return respond(400, 'invalid'); }
    if (!input || input.action !== 'list' && (!actions.has(input.action) ||
        (input.action === 'delete' ? !messageId.test(input.id) : !subject.test(input.subject)))) {
        return respond(400, 'invalid');
    }
    const result = await room.fetch('https://room.internal/moderation', {
        method: 'POST', body: JSON.stringify({action: input.action, id: input.id, subject: input.subject, actor: actor.uid}),
    });
    return new Response(result.body, {status: result.status, headers: {...headers, 'Content-Type': 'application/json'}});
}
