const duration = 3000;
const inspectorKeys = new Set(['i', 'j', 'c']);

export function isInspectorShortcut(event) {
    if (event.isComposing || event.defaultPrevented) return false;
    if (event.key === 'F12') return !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
    return inspectorKeys.has(event.key?.toLowerCase()) && Boolean(
        (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey)
        || (event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey)
    );
}

export function installDevToolsNotice(win = window, doc = document) {
    if (/^\/admin(?:[/.]|$)/i.test(win.location.pathname)) return;
    let toast, timer, stylesLoaded = false;
    win.addEventListener('keydown', event => {
        if (!isInspectorShortcut(event)) return;
        if (event.cancelable) event.preventDefault();
        if (toast || !doc.body) return;
        if (!stylesLoaded) {
            const style = doc.createElement('link');
            style.rel = 'stylesheet';
            style.href = '/assets/css/devtools-notice.css';
            doc.head.append(style);
            stylesLoaded = true;
        }
        toast = doc.createElement('div');
        toast.className = 'devtools-notice';
        const icon = doc.createElement('span');
        icon.textContent = '🛡';
        icon.setAttribute('aria-hidden', 'true');
        const copy = doc.createElement('div');
        copy.setAttribute('role', 'status');
        const heading = doc.createElement('strong');
        heading.textContent = 'Cảnh báo bảo mật';
        const message = doc.createElement('p');
        message.textContent = 'Vì lý do bảo mật, thao tác mở công cụ dành cho nhà phát triển đã bị hạn chế trên website.';
        copy.append(heading, message);
        const close = doc.createElement('button');
        close.type = 'button';
        close.textContent = '×';
        close.setAttribute('aria-label', 'Đóng cảnh báo');
        function dismiss() {
            win.clearTimeout(timer);
            toast?.remove();
            toast = null;
        }
        close.addEventListener('click', dismiss);
        const progress = doc.createElement('span');
        progress.className = 'devtools-notice-progress';
        progress.setAttribute('aria-hidden', 'true');
        toast.append(icon, copy, close, progress);
        doc.body.append(toast);
        timer = win.setTimeout(dismiss, duration);
    });
}
