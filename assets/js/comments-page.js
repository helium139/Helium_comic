import { getRouteParams, mangaUrl } from './routes.js';

const mangaId = getRouteParams().get('id');
const error = document.getElementById('comments-error');

if (!mangaId || mangaId === '.' || mangaId === '..' || /[/\\]/.test(mangaId)) {
    error.textContent = 'Hãy mở phần bình luận từ trang của truyện.';
    error.hidden = false;
} else {
    const back = document.getElementById('comments-back');
    back.href = mangaUrl(mangaId);
    back.textContent = '← Quay lại trang truyện';

    const login = document.getElementById('comments-login');
    const next = '/comments/?' + new URLSearchParams({ id: mangaId });
    login.href = '/login/?' + new URLSearchParams({ next });
    login.hidden = false;

    try {
        await globalThis.heliumAgeGateReady;
        await import('./comment.js?v=20261202-1');
        document.getElementById('comments-thread').hidden = false;
    } catch {
        error.textContent = 'Không thể mở bình luận. Vui lòng tải lại trang.';
        error.hidden = false;
    }
}
