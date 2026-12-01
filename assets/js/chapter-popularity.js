import { appDataOrigin } from './migration-routing.js';

// Historical mangaStats.views is popularity only, never payroll/accounting.
const submitted = new Set();
export function recordChapterPopularity({ mangaId, chapterId, firstImage }) {
    if (!firstImage || !(firstImage.naturalWidth > 0)) return;
    const key = JSON.stringify([mangaId, String(chapterId)]);
    if (submitted.has(key)) return;
    submitted.add(key); // One attempt per successfully opened chapter per page lifecycle.
    const url = new URL("/api/manga-stats/popularity", appDataOrigin(location, globalThis.HELIUM_APP_DATA_URL));
    url.searchParams.set("manga", mangaId);
    url.searchParams.set("chapter", String(chapterId));
    void fetch(url, {method: "POST", redirect: "error", credentials: "same-origin"}).catch(() => {
        // Popularity failures must never interfere with reading or accounting.
    });
}
