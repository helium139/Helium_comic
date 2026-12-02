import {COMMUNITY_ENABLED, COMMUNITY_ORIGIN} from '../assets/js/community-config.mjs?v=20261202a';
import {requireStaff} from '../assets/js/adminGuard.js';
import {auth} from '../assets/js/firebase-session.js';

const get = id => document.getElementById(id);
const status = get('chat-admin-status');
let busy = false;
const labels = {
    delete: 'Xóa tin nhắn', mute: 'Tắt tiếng 15 phút', ban: 'Cấm chat',
    unmute: 'Bỏ tắt tiếng', unban: 'Bỏ cấm chat',
};

async function request(data) {
    const user = auth.currentUser;
    if (!user) throw new Error('Phiên đăng nhập đã hết hạn.');
    const token = await user.getIdToken();
    if (user !== auth.currentUser) throw new Error('Phiên đăng nhập đã thay đổi.');
    const result = await fetch(new URL('/community/moderation', COMMUNITY_ORIGIN), {
        method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit',
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify(data), signal: AbortSignal.timeout(12000),
    });
    if (!result.ok || auth.currentUser !== user) throw new Error('Không tải được dữ liệu kiểm duyệt.');
    return result.json();
}

function button(action, fields) {
    const control = document.createElement('button');
    control.type = 'button'; control.textContent = labels[action];
    control.addEventListener('click', () => {
        if (window.confirm(labels[action] + '?')) void refresh({action, ...fields});
    });
    return control;
}

function text(value) {
    const item = document.createElement('li');
    item.textContent = value;
    return item;
}

async function refresh(change) {
    if (busy) return;
    busy = true;
    status.textContent = 'Đang tải…';
    try {
        if (change) await request(change);
        const {messages, audit, reports, restrictions} = await request({action: 'list'});
        const flags = new Map(reports.map(row => [row.id, row.count]));
        get('chat-admin-messages').replaceChildren(...messages.map(message => {
            const row = text(`${message.name} · ${message.text} · ${flags.get(message.id) ?? 0} báo cáo`);
            row.append(button('delete', {id: message.id}), button('mute', {subject: message.sender}),
                button('ban', {subject: message.sender}));
            return row;
        }));
        get('chat-admin-restrictions').replaceChildren(...restrictions.map(restriction => {
            const row = text(restriction.subject.slice(0, 10) + ' · ' + (restriction.kind === 'ban' ? 'Cấm chat' : 'Tắt tiếng'));
            row.append(button(restriction.kind === 'ban' ? 'unban' : 'unmute', {subject: restriction.subject}));
            return row;
        }));
        get('chat-admin-audit').replaceChildren(...audit.map(row =>
            text(`${labels[row.action] ?? row.action} · ${row.subject.slice(0, 10)} · ${new Date(row.at).toLocaleString('vi')}`)));
        status.textContent = 'Đã cập nhật.';
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; }
}

if (COMMUNITY_ENABLED) {
    try {
        const actor = await requireStaff();
        if (actor.role !== 'admin') throw new Error('Chỉ Admin có quyền kiểm duyệt chat.');
        get('chat-admin-controls').hidden = false;
        get('chat-admin-refresh').addEventListener('click', () => void refresh());
        await refresh();
    } catch (error) { status.textContent = error.message; }
}
