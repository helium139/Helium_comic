import { readerRequest } from "./reader-api.js";

// The catalogue array is the reading order used by previous/next navigation.
// Keep IDs opaque: decimal IDs and special chapter names need no parsing.
export function chapterIndex(manga, chapterId) {
    if (chapterId === null || chapterId === undefined) return -1;
    return (manga.chapters || []).findIndex(chapter => String(chapter.id) === String(chapterId));
}

export function isChapterRead(manga, chapterId, progress) {
    const index = chapterIndex(manga, chapterId);
    return index >= 0 && index <= chapterIndex(manga, progress?.chapterId);
}

export function hasUnreadChapter(manga, progress) {
    const chapters = manga.chapters || [];
    return chapters.length > 0 && !isChapterRead(manga, chapters[chapters.length - 1].id, progress);
}

// Only share requests while pending. A new page/restore must see fresh progress.
const pending = new Map();
function share(key, request) {
    if (!pending.has(key)) {
        pending.set(key, request().finally(() => pending.delete(key)));
    }
    return pending.get(key);
}

export function getReadingProgress(uid, mangaId) {
    return readerRequest(uid, "/api/me/history/" + encodeURIComponent(mangaId))
        .then(result => result.item);
}

export function getReadingProgressMap(uid) {
    return share(uid, async () => {
        const entries = new Map();
        let cursor = null;
        do {
            const query = cursor === null ? "" : "?cursor=" + encodeURIComponent(cursor);
            const page = await readerRequest(uid, "/api/me/history" + query);
            for (const item of page.items) entries.set(item.id, item);
            if (page.nextCursor !== null && (typeof page.nextCursor !== "string" ||
                !page.nextCursor || cursor === page.nextCursor)) {
                throw new Error("Invalid reading history cursor");
            }
            cursor = page.nextCursor;
        } while (cursor !== null);
        return entries;
    });
}

export async function markChapterRead(uid, mangaId, manga, chapterId) {
    if (chapterIndex(manga, chapterId) < 0) return false;
    const path = "/api/me/history/" + encodeURIComponent(mangaId) +
        "?chapter=" + encodeURIComponent(chapterId);
    const result = await readerRequest(uid, path, "PATCH");
    return result.updated;
}

export function showProgressError(container, message) {
    let notice = container.querySelector(".reading-progress-status");
    if (!notice) {
        notice = document.createElement("p");
        notice.className = "reading-progress-status";
        notice.setAttribute("role", "status");
        container.prepend(notice);
    }
    notice.textContent = message;
}
