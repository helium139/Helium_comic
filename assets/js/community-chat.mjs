import {COMMUNITY_ENABLED, COMMUNITY_ORIGIN} from './community-config.mjs?v=20261202c';

const maximum = 30;
const groupingWindow = 2 * 60 * 1000;
const refreshAfter = 4 * 60 * 1000;
const defaultAvatar = '/assets/images/helium_logo.webp';

export function updateChatWindow(messages, event) {
    if (event.type === 'delete') return messages.filter(item => item.id !== event.id);
    const incoming = event.type === 'history' ? event.messages : [...messages, event.message];
    return [...new Map(incoming.filter(item => typeof item?.id === 'string').map(item => [item.id, item])).values()]
        .sort((a, b) => a.at - b.at).slice(-maximum);
}

export function areChatMessagesGrouped(previous, current) {
    return Boolean(previous?.sender && current?.sender && previous.sender === current.sender &&
        Number.isFinite(previous.at) && Number.isFinite(current.at) &&
        current.at >= previous.at && current.at - previous.at <= groupingWindow);
}

export function wantsChatSend(event) {
    return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229;
}

function messageNode(message, report) {
    const item = document.createElement('li');
    item.dataset.messageId = message.id;
    item.className = 'community-message';
    const avatarSlot = document.createElement('span');
    avatarSlot.className = 'community-message-avatar';
    const avatar = document.createElement('img');
    avatar.src = defaultAvatar; avatar.alt = ''; avatar.loading = 'lazy'; avatar.referrerPolicy = 'no-referrer';
    try {
        const url = new URL(message.avatar);
        if (url.protocol === 'https:' && url.hostname === 'lh3.googleusercontent.com') avatar.src = url.href;
    } catch { /* Use the default. */ }
    avatarSlot.append(avatar);
    const body = document.createElement('div');
    body.className = 'community-message-body';
    const metadata = document.createElement('div');
    metadata.className = 'community-message-meta';
    metadata.dataset.chatMeta = '';
    const name = document.createElement('strong');
    name.className = 'community-message-name';
    name.textContent = message.name;
    metadata.append(name);
    if (message.badge === 'admin' || message.badge === 'team_leader') {
        const badge = document.createElement('span');
        badge.className = 'community-badge'; badge.textContent = message.badge === 'admin' ? 'Admin' : 'Team Leader';
        metadata.append(badge);
    }
    const time = document.createElement('time');
    const at = new Date(message.at);
    time.dateTime = at.toISOString();
    time.textContent = at.toLocaleTimeString('vi', {hour:'2-digit', minute:'2-digit'});
    metadata.append(time);
    body.append(metadata);
    const copy = document.createElement('p');
    copy.className = 'community-message-text';
    copy.textContent = message.text;
    body.append(copy);
    if (report) {
        const actions = document.createElement('details');
        actions.className = 'community-message-actions';
        actions.dataset.chatReportActions = '';
        const trigger = document.createElement('summary');
        trigger.setAttribute('aria-label', 'Tùy chọn tin nhắn');
        trigger.title = 'Tùy chọn tin nhắn';
        trigger.textContent = '⋯';
        const reportButton = document.createElement('button');
        reportButton.type = 'button';
        reportButton.className = 'community-report-action';
        const flag = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        flag.setAttribute('viewBox', '0 0 24 24');
        flag.setAttribute('aria-hidden', 'true');
        flag.setAttribute('focusable', 'false');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M5 3v18m0-16c5-3 9 4 14 0v9c-5 4-9-3-14 0');
        flag.append(path);
        reportButton.append(flag, document.createTextNode('Báo cáo tin nhắn'));
        reportButton.addEventListener('click', () => {
            actions.open = false;
            report(message.id);
        });
        actions.append(trigger, reportButton);
        body.classList.add('has-chat-actions');
        body.append(actions);
    }
    item.append(avatarSlot, body);
    return item;
}

async function mount(root) {
    const preview = root.dataset.community === 'preview';
    const feed = root.querySelector('[data-chat-feed]');
    const empty = root.querySelector('[data-chat-empty]');
    const indicator = root.querySelector('[data-chat-status]');
    const latest = root.querySelector('[data-chat-latest]');
    const form = root.querySelector('[data-chat-form]');
    const loginPrompt = root.querySelector('[data-chat-login]');
    const feedback = root.querySelector('[data-chat-feedback]');
    const counter = root.querySelector('[data-chat-count]');
    const input = form?.querySelector('textarea');
    const submit = form?.querySelector('[type="submit"]');
    const {auth, onAuthStateChanged} = await import('./firebase-session.js');
    await auth.authStateReady();
    const login = '/login/?next=%2Fchat%2F';
    const join = root.querySelector('[data-chat-join]');
    if (join) join.addEventListener('click', () => { join.href = auth.currentUser ? '/chat/' : login; });
    if (form) form.hidden = !auth.currentUser;
    if (loginPrompt) loginPrompt.hidden = Boolean(auth.currentUser);
    root.hidden = false;

    let messages = [], socket, timer, retries = 0, visible = !preview, authenticatedAt = 0;
    let pending, authPending = false, authenticatedSender = null;
    function status(text, online = false) {
        indicator.textContent = text;
        indicator.dataset.online = String(online);
        indicator.dataset.state = online ? 'online' : text.startsWith('Đang') ? 'connecting' :
            text === 'Đã tạm dừng' ? 'paused' : 'offline';
    }
    function bottom() { feed.scrollTop = feed.scrollHeight; latest.hidden = true; }
    function report(id) { void send({type: 'report', id}); }
    function refreshComposer() {
        const text = input?.value ?? '';
        if (counter) counter.textContent = `${[...text].length}/300`;
        if (submit) submit.disabled = !authenticatedSender || !socket || socket.readyState !== WebSocket.OPEN ||
            Boolean(pending) || !text.trim() || [...text].length > 300;
    }
    function render(event) {
        const near = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 48;
        const anchor = [...feed.children].find(item => item.offsetTop + item.offsetHeight > feed.scrollTop + feed.offsetTop);
        const offset = anchor?.getBoundingClientRect().top;
        if (event) messages = updateChatWindow(messages, event);
        if (empty) empty.hidden = messages.length > 0;
        const kept = new Set(messages.map(message => message.id));
        for (const item of [...feed.children]) if (!kept.has(item.dataset.messageId)) item.remove();
        const shown = new Map([...feed.children].map(item => [item.dataset.messageId, item]));
        for (const [index, message] of messages.entries()) {
            const node = shown.get(message.id) ?? messageNode(message, preview ? null : report);
            const grouped = areChatMessagesGrouped(messages[index - 1], message);
            node.classList.toggle('is-grouped', grouped);
            node.dataset.chatGrouped = String(grouped);
            const metadata = node.querySelector('[data-chat-meta]');
            if (metadata) metadata.hidden = grouped;
            const actions = node.querySelector('[data-chat-report-actions]');
            if (actions) actions.hidden = !authenticatedSender || message.sender === authenticatedSender;
            if (feed.children[index] !== node) feed.insertBefore(node, feed.children[index] ?? null);
        }
        if (near) bottom();
        else {
            if (anchor?.isConnected) feed.scrollTop += anchor.getBoundingClientRect().top - offset;
            if (event?.type === 'message') latest.hidden = false;
        }
    }
    async function authenticate(current) {
        if (preview || authPending) return;
        const user = auth.currentUser;
        if (!user || current.readyState !== WebSocket.OPEN) return;
        authPending = true;
        try {
            const token = await user.getIdToken();
            if (auth.currentUser !== user || socket !== current || current.readyState !== WebSocket.OPEN) return;
            current.send(JSON.stringify({type: 'auth', token}));
        } catch {
            authPending = false; pending = null; refreshComposer();
            if (feedback) feedback.textContent = 'Không xác thực được tài khoản.';
        }
    }
    async function send(frame) {
        if (preview || !socket || socket.readyState !== WebSocket.OPEN || pending) return;
        if (Date.now() - authenticatedAt > refreshAfter) {
            pending = frame; refreshComposer(); await authenticate(socket); return;
        }
        socket.send(JSON.stringify(frame));
    }
    function connect() {
        clearTimeout(timer);
        if (document.hidden || !visible || socket) return;
        status('Đang kết nối…');
        const url = new URL('/community/socket', COMMUNITY_ORIGIN);
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        const current = new WebSocket(url);
        socket = current;
        current.addEventListener('open', () => { void authenticate(current); });
        current.addEventListener('message', e => {
            if (socket !== current) return;
            let event;
            try { event = JSON.parse(e.data); } catch { return; }
            if (event.type === 'history') { retries = 0; status('Đã kết nối', true); render(event); }
            if (event.type === 'message' || event.type === 'delete') render(event);
            if (event.type === 'authenticated') {
                authPending = false; authenticatedAt = Date.now();
                authenticatedSender = typeof event.sender === 'string' ? event.sender : null;
                if (pending) { const frame = pending; pending = null; void send(frame); }
                refreshComposer(); render();
            }
            if (event.type === 'sent' && input && input.value.trim() === event.text) {
                input.value = '';
                refreshComposer();
            }
            if (event.type === 'error') {
                authPending = false; pending = null;
                if (feedback) {
                    feedback.textContent = event.message;
                    feedback.dataset.state = /quá nhanh/i.test(event.message) ? 'rate-limit' : 'error';
                }
                refreshComposer();
            }
            if (event.type === 'reported' && feedback) feedback.textContent = 'Đã gửi báo cáo.';
        });
        current.addEventListener('close', () => {
            if (socket !== current) return;
            socket = null; pending = null; authenticatedAt = 0; authPending = false; authenticatedSender = null;
            refreshComposer();
            status('Mất kết nối');
            if (!document.hidden && visible) timer = setTimeout(connect, Math.min(30000, 1200 * (2 ** retries++)) + Math.random() * 500);
        });
    }
    function visibility() {
        if (visible && !document.hidden) return connect();
        clearTimeout(timer);
        socket?.close(); socket = null; authPending = false; authenticatedAt = 0; pending = null; authenticatedSender = null;
        refreshComposer();
        status('Đã tạm dừng');
    }
    latest.addEventListener('click', bottom);
    feed.addEventListener('scroll', () => { if (feed.scrollHeight - feed.scrollTop - feed.clientHeight < 48) latest.hidden = true; });
    form?.addEventListener('submit', event => {
        event.preventDefault();
        const text = input.value.normalize('NFC').trim();
        if (!text || [...text].length > 300) {
            feedback.textContent = 'Tin nhắn phải có nội dung và tối đa 300 ký tự.';
            feedback.dataset.state = 'error';
            return;
        }
        feedback.textContent = '';
        feedback.dataset.state = '';
        void send({type: 'message', text, nonce: crypto.randomUUID()});
    });
    input?.addEventListener('keydown', event => {
        if (!wantsChatSend(event)) return;
        event.preventDefault();
        if (!submit.disabled) form.requestSubmit();
    });
    input?.addEventListener('input', () => {
        if (feedback) { feedback.textContent = ''; feedback.dataset.state = ''; }
        refreshComposer();
    });
    root.querySelectorAll('[data-chat-emoji]').forEach(button => button.addEventListener('click', () => {
        const emoji = button.dataset.chatEmoji;
        if (!input || [...input.value].length + [...emoji].length > 300) return;
        const start = input.selectionStart, end = input.selectionEnd;
        input.setRangeText(emoji, start, end, 'end');
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.focus();
        button.closest('details').open = false;
    }));
    document.addEventListener('visibilitychange', visibility);
    if (!preview) {
        let currentUid = auth.currentUser?.uid ?? null;
        onAuthStateChanged(auth, user => {
            if ((user?.uid ?? null) === currentUid) return;
            currentUid = user?.uid ?? null;
            if (form) form.hidden = !user;
            if (loginPrompt) loginPrompt.hidden = Boolean(user);
            socket?.close(); socket = null; authPending = false; authenticatedAt = 0; pending = null; authenticatedSender = null;
            refreshComposer(); render();
            visibility();
        });
    }
    refreshComposer();
    if (preview && 'IntersectionObserver' in window) {
        const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; visibility(); });
        observer.observe(root);
    } else { visible = true; visibility(); }
}

if (typeof document !== 'undefined') {
    const root = document.querySelector('[data-community]');
    if (root && COMMUNITY_ENABLED) {
        if (root.dataset.community === 'preview') {
            const style = document.createElement('link');
            style.rel = 'stylesheet'; style.href = '/assets/css/community-chat.css?v=20261202c'; document.head.append(style);
        }
        void mount(root).catch(() => { root.querySelector('[data-chat-status]').textContent = 'Chat chưa sẵn sàng.'; });
    } else if (root) root.hidden = true;
}
