import { appDataOrigin } from './migration-routing.js';

// Existing public popularity counts, not private trusted accounting totals.
const pending = new Map();
let memoryCache;
const schema = 3;
const cacheMs = 60000;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function statsURL(path) {
    const url = new URL("/api/manga-stats/" + path, appDataOrigin(globalThis.location, globalThis.HELIUM_APP_DATA_URL));
    if (url.protocol !== "https:" && url.origin !== location.origin) {
        throw new Error("Stats API requires HTTPS");
    }
    return url;
}

function validCache(cached, endpoint) {
    const age = Date.now() - cached?.at;
    return cached?.schema === schema && cached.endpoint === endpoint &&
        typeof cached.at === 'number' && Number.isFinite(cached.at) && age >= 0 && age < cacheMs &&
        Array.isArray(cached.stats) && cached.stats.every(item =>
            typeof item?.id === 'string' && slug.test(item.id) && Number.isSafeInteger(item.views) && item.views >= 0);
}
function cachedPopularity(cacheKey, endpoint) {
    if (validCache(memoryCache, endpoint)) return memoryCache;
    try {
        const cached = JSON.parse(sessionStorage.getItem(cacheKey));
        if (validCache(cached, endpoint)) return cached;
    } catch { /* Storage may be disabled or contain an obsolete value. */ }
    return null;
}

function requestStats(url) {
    return fetch(url, { credentials: "same-origin", redirect: "error", cache: "no-store" });
}

export async function getMangaStats(mangaId) {
    if (typeof mangaId !== "string" || mangaId.length > 200 || !slug.test(mangaId)) {
        throw new Error("Invalid manga ID");
    }
    const response = await requestStats(statsURL(mangaId));
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Stats API HTTP " + response.status);
    return response.json();
}

async function fetchRanking(url) {
    url.searchParams.set("limit", "50");
    const stats = new Map();
    let cursor = null;
    do {
        if (cursor) {
            url.searchParams.set("afterViews", String(cursor.views));
            url.searchParams.set("afterId", cursor.mangaId);
        }
        const response = await requestStats(url);
        if (!response.ok) throw new Error("Ranking API HTTP " + response.status);
        const {items, next} = await response.json();
        for (const {mangaId, views} of items) {
            if (!stats.has(mangaId)) stats.set(mangaId, {id: mangaId, views});
        }
        if (next !== null && (!next || next.mangaId !== items.at(-1)?.mangaId ||
            next.views !== items.at(-1)?.views || (cursor &&
                (next.views > cursor.views || (next.views === cursor.views && next.mangaId <= cursor.mangaId))))) {
            throw new Error("Invalid ranking cursor");
        }
        cursor = next;
    } while (cursor);
    return [...stats.values()];
}

export function loadPopularity() {
    const url = statsURL("ranking");
    const endpoint = url.href;
    if (pending.has(endpoint)) return pending.get(endpoint);
    const cacheKey = `helium:public-popularity:${encodeURIComponent(endpoint)}:v${schema}`;
    const cached = cachedPopularity(cacheKey, endpoint);
    if (cached) { memoryCache = cached; return Promise.resolve(cached.stats.map(item => ({id: item.id, views: item.views}))); }
    const request = fetchRanking(url)
        .then(stats => {
            const fresh = {schema, endpoint, at: Date.now(), stats};
            if (!validCache(fresh, endpoint)) throw new Error("Invalid ranking data");
            memoryCache = {...fresh, stats: stats.map(item => ({id: item.id, views: item.views}))};
            try { sessionStorage.setItem(cacheKey, JSON.stringify(fresh)); }
            catch { /* A cache failure must not hide successful fresh data. */ }
            return stats;
        })
        .finally(() => { pending.delete(endpoint); });
    pending.set(endpoint, request);
    return request;
}
