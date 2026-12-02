import { mangaUrl } from "./route-urls.mjs";

export const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g,
    char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

export function imageURL(value) {
    try {
        const url = new URL(value, "https://heliumtg.com/");
        return ["http:", "https:"].includes(url.protocol) && typeof value === "string" && value.trim()
            ? value : "/assets/images/helium_logo.webp";
    } catch { return "/assets/images/helium_logo.webp"; }
}

// One delegated handler covers lazy/dynamically inserted images and stops retry loops.
export function installCoverFallback(root, selector = 'img', onFallback) {
    root.addEventListener('error', event => {
        const img = event.target;
        if (!img.matches?.(selector)) return;
        if (img.dataset.fallback) { img.hidden = true; return; }
        img.dataset.fallback = 'true';
        img.src = '/assets/images/helium_logo.webp';
        onFallback?.(img);
    }, true);
}

export function rawBadge(manga) {
    return manga.isRawCaughtUp === true ? '<span class="raw-caught-up-badge">Ngang Raw</span>' : '';
}

// The homepage card is shared with team listings, including its existing CSS classes.
export function renderMangaCard(slug, manga, now = Date.now()) {
    const chapters = Array.isArray(manga.chapters) ? manga.chapters : [];
    const chapter = chapters.at(-1);
    const timestamp = chapter?.createAt ? Date.parse(chapter.createAt) : NaN;
    const age = Number.isFinite(timestamp) ? now - timestamp : NaN;
    return `<a href="${escapeHTML(mangaUrl(slug))}" class="comic-item">
        <div class="comic-poster">
            ${rawBadge(manga)}
            ${manga.status === "Completed" ? '<span class="comic-end-badge">END</span>' : ''}
            ${age >= 0 && age <= 172800000 ? '<span class="new-chapter-badge">UP</span>' : ''}
            <img src="${escapeHTML(imageURL(manga.cover))}" alt="${escapeHTML(manga.title)}" loading="lazy" decoding="async">
        </div>
        <div class="comic-info"><h3 class="comic-name">${escapeHTML(manga.title)}</h3>
        <span class="comic-chapter">${escapeHTML(chapter?.title || "Chưa có chương")}</span></div>
    </a>`;
}
