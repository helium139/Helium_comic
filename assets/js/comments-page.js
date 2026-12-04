import { getRouteParams, mangaUrl } from './routes.js';

const params = getRouteParams();
const mangaId = params.get('id');
const reply = params.get('reply');
const error = document.getElementById('comments-error');

if (!mangaId || mangaId === '.' || mangaId === '..' || /[/\\]/.test(mangaId) ||
    (reply !== null && !/^[A-Za-z0-9_-]{1,200}$/.test(reply))) {
    error.textContent = 'Hãy mở phần bình luận từ trang của truyện.';
    error.hidden = false;
} else {
    const back = document.getElementById('comments-back');
    back.href = mangaUrl(mangaId) + '#manga-comments';
    back.textContent = '← Quay lại trang truyện';

    const login = document.getElementById('comments-login');
    const next = '/comments/?' + new URLSearchParams({ id: mangaId, ...(reply ? { reply } : {}) });
    if (reply) document.getElementById('comments-title').textContent = 'Viết câu trả lời';
    login.href = '/login/?' + new URLSearchParams({ next });
    login.hidden = false;

    try {
        await globalThis.heliumAgeGateReady;
        await import('./comment.js?v=20261204-1');
        document.getElementById('comments-thread').hidden = false;
    } catch {
        error.textContent = 'Không thể mở bình luận. Vui lòng tải lại trang.';
        error.hidden = false;
    }
}
