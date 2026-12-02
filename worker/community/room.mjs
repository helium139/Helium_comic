import {decodeJwt} from 'jose';
import {verifyFirebaseToken} from '../source/firebase-auth.js';

export const historyLimit = 30;
const day = 86400000;
const hour = 3600000;
const expires = 5 * 60000;
const uuid = /^[a-f0-9-]{36}$/;
const maximum = (value, fallback, ceiling) => Math.min(ceiling, Math.max(1, Number.parseInt(value, 10) || fallback));
const digest = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
const notices = {
    auth: 'Bạn cần đăng nhập lại để gửi tin nhắn.',
    spam: 'Tin nhắn trùng lặp hoặc chứa nội dung không được phép.',
    slow: 'Bạn đang gửi quá nhanh. Vui lòng đợi một chút.',
    muted: 'Tài khoản đang bị hạn chế gửi tin nhắn.',
    invalid: 'Tin nhắn phải có nội dung và tối đa 300 ký tự.',
};

export function chatText(value, blocked = []) {
    if (typeof value !== 'string') return null;
    const text = value.normalize('NFC').trim();
    if (!text || [...text].length > 300 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(text)) return null;
    const lower = text.toLowerCase();
    return blocked.some(term => lower.includes(term)) ? null : text;
}

export function nextMessageWindow(times, now, max = 20, interval = 2000) {
    const recent = times.filter(at => at > now - 60000);
    if (recent.length >= max || now - (recent.at(-1) ?? -Infinity) < interval) return null;
    return [...recent, now];
}

export class CommunityRoom {
    constructor(state, env, {verifyToken = verifyFirebaseToken, fetchImpl = (...args) => fetch(...args)} = {}) {
        this.state = state;
        this.env = env;
        this.sql = state.storage.sql;
        this.verifyToken = verifyToken;
        this.fetchImpl = fetchImpl;
        this.limit = maximum(env.CHAT_HISTORY_LIMIT, 1500, 10000);
        this.connectionLimit = maximum(env.CHAT_CONNECTION_LIMIT, 250, 1000);
        this.sendLimit = maximum(env.CHAT_SEND_PER_MINUTE, 20, 60);
        this.sendInterval = Math.max(1000, maximum(env.CHAT_SEND_INTERVAL_MS, 2000, 10000));
        this.blocked = String(env.CHAT_BLOCKED_TERMS ?? '').split(',').map(s => s.trim().normalize('NFC').toLowerCase()).filter(Boolean);
        this.sql.exec(`CREATE TABLE IF NOT EXISTS messages(
            seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, sender TEXT NOT NULL, name TEXT NOT NULL,
            avatar TEXT, badge TEXT, text TEXT NOT NULL, at INTEGER NOT NULL, nonce TEXT NOT NULL, UNIQUE(sender,nonce));
            CREATE TABLE IF NOT EXISTS traffic (key TEXT PRIMARY KEY, at INTEGER NOT NULL, times TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS restrictions (subject TEXT PRIMARY KEY, kind TEXT NOT NULL, until INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, subject TEXT NOT NULL,
            actor TEXT NOT NULL, at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS reports (reporter TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(reporter,id));
            CREATE TABLE IF NOT EXISTS room_setting (id INTEGER PRIMARY KEY, salt TEXT NOT NULL)`);
        this.sql.exec('INSERT OR IGNORE INTO room_setting VALUES(1,?)', crypto.randomUUID());
        this.salt = this.sql.exec('SELECT salt FROM room_setting WHERE id=1').one().salt;
    }

    recent(now = Date.now()) {
        return this.sql.exec(`SELECT id,sender,name,avatar,badge,text,at FROM messages
            WHERE at>? ORDER BY seq DESC LIMIT ?`, now - day, historyLimit).toArray().reverse();
    }

    send(socket, value) {
        try { socket.send(JSON.stringify(value)); } catch { /* Client went away. */ }
    }

    broadcast(event) {
        for (const socket of this.state.getWebSockets()) this.send(socket, event);
    }

    async arm() {
        if (await this.state.storage.getAlarm() === null) await this.state.storage.setAlarm(Date.now() + hour);
    }

    async fetch(request) {
        if (new URL(request.url).pathname === '/moderation' && request.method === 'POST') {
            return this.moderate(await request.json());
        }
        const ip = request.headers.get('X-Chat-Network');
        if (!ip || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response(null, {status: 400});
        const network = 'ip:' + await digest(this.salt + ip);
        const now = Date.now();
        const last = this.sql.exec('SELECT at FROM traffic WHERE key=?', network).toArray()[0]?.at ?? 0;
        if (now - last < 1200 || this.state.getWebSockets(network).length >= 5 ||
            this.state.getWebSockets().length >= this.connectionLimit) return new Response(null, {status: 429});
        this.recordTraffic(network, now, []);
        const {0: client, 1: server} = new WebSocketPair();
        this.state.acceptWebSocket(server, [network]);
        server.serializeAttachment({lastAuth: 0});
        this.send(server, {type: 'history', messages: this.recent()});
        await this.arm();
        return new Response(null, {status: 101, webSocket: client});
    }

    recordTraffic(key, at, times) {
        this.sql.exec('INSERT INTO traffic VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET at=excluded.at,times=excluded.times',
            key, at, JSON.stringify(times));
    }

    async authenticate(socket, token, state, now) {
        if (typeof token !== 'string' || token.length > 8192 || now - state.lastAuth < 30000) return;
        socket.serializeAttachment({lastAuth: now});
        try {
            const identity = await this.verifyToken(token);
            const payload = decodeJwt(token);
            const endpoint = new URL('https://identitytoolkit.googleapis.com/v1/accounts:lookup');
            endpoint.searchParams.set('key', this.env.FIREBASE_WEB_API_KEY);
            const response = await this.fetchImpl(endpoint, {method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
                headers: {'Content-Type': 'application/json'}, body: JSON.stringify({idToken: token})});
            if (!response.ok) throw new Error('Identity check failed');
            const {users} = await response.json();
            const current = users?.length === 1 ? users[0] : null;
            if (current?.localId !== identity.uid || current.disabled || !/^\d+$/.test(current.validSince ?? '') ||
                payload.auth_time < Number(current.validSince)) throw new Error('Identity revoked');
            const sender = await digest(this.salt + ':' + identity.uid);
            if (this.state.getWebSockets().filter(ws => ws !== socket && ws.deserializeAttachment()?.sender === sender).length >= 2) {
                socket.close(1008, 'Connection limit');
                return;
            }
            let avatar = null, badge = null;
            if (current.photoUrl) {
                try {
                    const url = new URL(current.photoUrl);
                    if (url.protocol === 'https:' && url.hostname === 'lh3.googleusercontent.com' && !url.username && !url.password) avatar = url.href;
                } catch { /* Fall back to the site avatar. */ }
            }
            const displayName = [...String(current.displayName ?? '').trim()].slice(0, 60).join('');
            const name = !displayName || displayName.includes('@') || /https?:\/\//i.test(displayName) ? 'Bạn đọc' : displayName;
            if (['admin', 'team_leader'].includes(identity.role) && this.env.LEDGER) {
                const staff = await this.env.LEDGER.fetch('https://ledger.internal/getCurrentAccess', {
                    method: 'POST', headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
                    body: '{"data":{}}', signal: AbortSignal.timeout(5000),
                });
                if (staff.ok) {
                    const b = (await staff.json()).result;
                    if (b.uid === identity.uid && ['admin', 'team_leader'].includes(b.role)) badge = b.role;
                }
            }
            socket.serializeAttachment({sender, name, avatar, badge, lastAuth: now,
                validUntil: Math.min(payload.exp * 1000, now + expires)});
            this.send(socket, {type: 'authenticated', sender});
        } catch { this.send(socket, {type: 'error', message: notices.auth}); }
    }

    async webSocketMessage(socket, raw) {
        if (typeof raw !== 'string' || raw.length > 12288 || new TextEncoder().encode(raw).byteLength > 12288) {
            socket.close(1009, 'Invalid frame'); return;
        }
        let frame;
        try { frame = JSON.parse(raw); } catch { socket.close(1007, 'Invalid frame'); return; }
        if (!frame || typeof frame !== 'object' || Array.isArray(frame)) { socket.close(1007, 'Invalid frame'); return; }
        const now = Date.now(), state = socket.deserializeAttachment();
        if (frame?.type === 'auth') return this.authenticate(socket, frame.token, state, now);
        if (!state?.sender || state.validUntil <= now) {
            this.send(socket, {type: 'error', message: notices.auth});
            socket.close(1008, 'Authentication required'); return;
        }
        const reject = code => this.send(socket, {type: 'error', message: notices[code]});
        const restriction = this.sql.exec('SELECT kind,until FROM restrictions WHERE subject=?', state.sender).toArray()[0];
        if (restriction && (restriction.kind === 'ban' || restriction.until > now)) return reject('muted');
        const key = 'user:' + state.sender;
        const traffic = this.sql.exec('SELECT times FROM traffic WHERE key=?', key).toArray()[0];
        const window = nextMessageWindow(traffic ? JSON.parse(traffic.times) : [], now, this.sendLimit, this.sendInterval);
        if (!window) {
            const failures = (state.failures ?? 0) + 1;
            socket.serializeAttachment({...state, failures});
            if (failures >= 6) socket.close(1008, 'Rate limit'); else reject('slow');
            return;
        }
        this.recordTraffic(key, now, window);
        if (state.failures) socket.serializeAttachment({...state, failures: 0});
        if (frame.type === 'report' && uuid.test(frame.id)) {
            this.sql.exec(`INSERT OR IGNORE INTO reports SELECT ?,id,? FROM messages WHERE id=? AND (SELECT count(*) FROM reports)<5000`, state.sender, now, frame.id);
            this.send(socket, {type: 'reported'});
            return;
        }
        if (frame.type !== 'message' || !uuid.test(frame.nonce)) return reject('invalid');
        const text = chatText(frame.text, this.blocked);
        if (!text) return reject(chatText(frame.text) ? 'spam' : 'invalid');
        if (this.sql.exec('SELECT 1 FROM messages WHERE sender=? AND (nonce=? OR (at>? AND text=?)) LIMIT 1',
            state.sender, frame.nonce, now - 30000, text).toArray().length) return reject('spam');
        const message = {id: crypto.randomUUID(), sender: state.sender, name: state.name, avatar: state.avatar, badge: state.badge, text, at: now};
        const inserted = this.sql.exec('INSERT INTO messages(id,sender,name,avatar,badge,text,at,nonce) VALUES(?,?,?,?,?,?,?,?) RETURNING seq',
            message.id, message.sender, message.name, message.avatar, message.badge, text, now, frame.nonce).one();
        this.sql.exec('DELETE FROM messages WHERE seq<=?', inserted.seq - this.limit);
        this.broadcast({type: 'message', message});
        this.send(socket, {type: 'sent', text});
    }

    async moderate({action, id, subject, actor}) {
        if (action === 'list') return Response.json({
            messages: this.recent(),
            audit: this.sql.exec('SELECT action,subject,at FROM audit ORDER BY seq DESC LIMIT 50').toArray(),
            reports: this.sql.exec('SELECT id,count(*) AS count FROM reports GROUP BY id ORDER BY max(at) DESC LIMIT 50').toArray(),
            restrictions: this.sql.exec("SELECT subject,kind,until FROM restrictions WHERE kind='ban' OR until>? LIMIT 200", Date.now()).toArray(),
        });
        const now = Date.now();
        if (action === 'delete') {
            this.sql.exec('DELETE FROM messages WHERE id=?', id);
            this.broadcast({type: 'delete', id});
        } else if (action === 'mute' || action === 'ban') {
            if (this.sql.exec('SELECT count(*) AS n FROM restrictions').one().n >= 10000 &&
                !this.sql.exec('SELECT 1 FROM restrictions WHERE subject=?', subject).toArray().length) return Response.json({error: 'limit'}, {status: 409});
            this.sql.exec('INSERT INTO restrictions VALUES(?,?,?) ON CONFLICT(subject) DO UPDATE SET kind=excluded.kind,until=excluded.until',
                subject, action, action === 'mute' ? now + 15 * 60000 : 0);
        } else if (action === 'unmute' || action === 'unban') {
            this.sql.exec('DELETE FROM restrictions WHERE subject=? AND kind=?', subject, action === 'unmute' ? 'mute' : 'ban');
        } else return Response.json({error: 'invalid'}, {status: 400});
        const audit = this.sql.exec('INSERT INTO audit(action,subject,actor,at) VALUES(?,?,?,?) RETURNING seq',
            action, subject ?? id, actor, now).one();
        this.sql.exec('DELETE FROM audit WHERE seq<=?', audit.seq - 3000);
        await this.arm();
        return Response.json({ok: true});
    }

    async alarm() {
        const now = Date.now();
        this.sql.exec('DELETE FROM messages WHERE at<=?', now - day);
        this.sql.exec('DELETE FROM traffic WHERE at<=?', now - hour);
        this.sql.exec('DELETE FROM reports WHERE at<=?', now - 7 * day);
        this.sql.exec('DELETE FROM audit WHERE at<=?', now - 30 * day);
        this.sql.exec("DELETE FROM restrictions WHERE kind='mute' AND until<=?", now);
        const next = this.sql.exec('SELECT min(due) AS due FROM (SELECT min(at)+? AS due FROM messages UNION ALL SELECT min(at)+? FROM traffic UNION ALL SELECT min(at)+? FROM reports UNION ALL SELECT min(at)+? FROM audit UNION ALL SELECT min(until) FROM restrictions WHERE kind=\'mute\')',
            day, hour, 7 * day, 30 * day).one().due;
        if (next !== null) await this.state.storage.setAlarm(Math.max(now + 60000, next));
    }

    webSocketClose(socket, code) { socket.close(code === 1006 ? 1011 : code); }
    webSocketError(socket) { socket.close(1011, 'Connection error'); }
}
