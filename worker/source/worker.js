import { manageTeamRoster } from './team-roster.js';
import { setPick } from "../../assets/js/admin-picks-order.mjs";
import {communityGateway} from '../community/gateway.mjs';
export {CommunityRoom} from '../community/room.mjs';
import { verifyFirebaseToken } from "./firebase-auth.js";
import { imageFormat } from "./image-format.js";
import {
    promoteChapterPages, cleanupChapterSources, cleanupEditedChapterSources, stagingName, catalogueKeys
} from "./chapter-promotion.js";
import {
    HttpError, fail, safeSlug, chapterNumber, pageCount, validateRegistry,
    activeTeam, authorizeManga, imageName, uploadFolder, metadata, editorial,
    newTeamEntry, editTeamEntry
} from "./cms-authorization.js";

function rawFlag(body) {
    if (!Object.hasOwn(body, "isRawCaughtUp")) return {};
    if (typeof body.isRawCaughtUp !== "boolean") fail(400, "Invalid Ngang Raw flag");
    return { isRawCaughtUp: body.isRawCaughtUp };
}

const MUTATIONS = new Set([
    "/new-manga", "/edit-manga", "/delete-manga", "/new-chapter",
    "/edit-chapter", "/delete-chapter", "/upload", "/rename-images",
    "/new-team", "/edit-team", "/team-roster", "/team-registry"
]);
const PUBLIC = new Set(["/mangas", "/status"]);
const ORIGINS = new Set([
    "https://heliumtg.com", "https://www.heliumtg.com",
    "http://localhost:8000", "http://127.0.0.1:8000"
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
const STAGING_TTL = 24 * 60 * 60 * 1000;
const CHAPTER_EDIT_LOCK_TTL = 5 * 60 * 1000;
const DEFAULT_GITHUB_TIMEOUT_MS = 30_000;
const DEFAULT_R2_TIMEOUT_MS = 30_000;

function bounded(operation, timeoutMs, label) {
    let timer;
    return Promise.race([
        Promise.resolve().then(operation),
        new Promise((_, reject) => {
            timer = setTimeout(() => {
                const error = new Error(`${label} timed out`);
                error.name = 'TimeoutError';
                error.timeoutOperation = label;
                reject(error);
            }, timeoutMs);
        })
    ]).finally(() => clearTimeout(timer));
}

async function mapLimit(values, limit, callback) {
    const results = new Array(values.length);
    let next = 0;
    let failure;
    await Promise.all(Array.from({ length: Math.min(limit, values.length) }, async () => {
        while (!failure) {
            const index = next++;
            if (index >= values.length) return;
            try {
                results[index] = await callback(values[index], index);
            } catch (error) {
                failure ||= error;
            }
        }
    }));
    if (failure) throw failure;
    return results;
}

function chapterImages(images, count) {
    if (!Array.isArray(images) || images.length !== count || new Set(images).size !== count) fail(400, "Invalid chapter image list");
    return images.map((name, index) => {
        imageName(name);
        if (Number(name.split(/[.-]/)[0]) !== index + 1) fail(400, "Invalid page order");
        return name;
    });
}

// Dependency injection is code-level only; request/env data cannot replace verification.
export function createWorker({ verifyToken = verifyFirebaseToken, fetchImpl = (...args) => fetch(...args),
    resolveActor,
    log = (details) => console.error("CMS operation failed", details),
    githubTimeoutMs = DEFAULT_GITHUB_TIMEOUT_MS, r2TimeoutMs = DEFAULT_R2_TIMEOUT_MS } = {}) {

    let mangaOwnershipCache;

    async function fetchUpstream(url, options) {
        const controller = new AbortController();
        let timer;
        try {
            return await Promise.race([
                fetchImpl(url, { ...options, signal: controller.signal }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => {
                        controller.abort();
                        reject(new Error("GitHub request timed out"));
                    }, githubTimeoutMs);
                })
            ]);
        } catch (error) {
            if (controller.signal.aborted) {
                log({ service: "github", method: options.method, outcome: "timeout" });
                fail(503, "Publishing service timed out; retry the chapter update");
            }
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }

    async function githubFetch(env, path, method = "GET", body, accept = "application/vnd.github+json", etag) {
        const response = await fetchUpstream(`https://api.github.com${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${env.GITHUB_TOKEN}`,
                Accept: accept, "User-Agent": "HeliumCMS",
                "X-GitHub-Api-Version": "2022-11-28",
                ...(accept === "application/vnd.github.raw+json" ? { "Cache-Control": "no-cache" } : {}),
                ...(etag ? { "If-None-Match": etag } : {})
            },
            body: body === undefined ? undefined : JSON.stringify(body)
        });
        if (response.status === 304) return response;
        if (!response.ok) {
            // Never include upstream response bodies, headers or credentials in errors/logs.
            log({ service: "github", method, status: response.status });
            fail(response.status === 409 ? 409 : 502,
                response.status === 409 ? "Catalogue changed; reload before retrying" : "Publishing service unavailable");
        }
        return response;
    }

    async function githubRequest(env, path, method = "GET", body) {
        const response = await githubFetch(env, path, method, body);
        return bounded(() => response.json(), githubTimeoutMs, 'GitHub response body');
    }

    function repoPath(env, filename) {
        return `/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}` +
            `/contents/assets/data/${filename}`;
    }

    async function getFile(env, filename) {
        const file = await githubRequest(env, `${repoPath(env, filename)}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`);
        const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, "")), char => char.charCodeAt(0));
        return { sha: file.sha, data: JSON.parse(new TextDecoder().decode(bytes)) };
    }

    async function getPublicCatalogue(env) {
        const response = await githubFetch(env,
            `${repoPath(env, "data.json")}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`,
            "GET", undefined, "application/vnd.github.raw+json");
        if (!response.body) throw new Error("Catalogue response has no body");
        return response.body;
    }

    async function getMangaOwnership(env, slug, forceRefresh = false) {
        const cached = forceRefresh ? null : mangaOwnershipCache;
        const response = await githubFetch(env,
            `${repoPath(env, "data.json")}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`,
            "GET", undefined, "application/vnd.github.raw+json", cached?.etag);
        if (response.status === 304) {
            if (!cached) throw new Error("Unexpected not-modified catalogue response");
            if (mangaOwnershipCache !== cached) return getMangaOwnership(env, slug, true);
            const manga = cached.index[slug];
            if (!manga) fail(404, "Manga not found");
            return manga;
        }
        const catalogue = await response.json();
        if (!catalogue || typeof catalogue !== "object" || Array.isArray(catalogue)) {
            throw new Error("Invalid manga catalogue");
        }
        const index = Object.create(null);
        for (const [id, manga] of Object.entries(catalogue)) {
            index[id] = Object.freeze({ teamId: manga && typeof manga === "object" ? manga.teamId : undefined });
        }
        Object.freeze(index);
        const etag = response.headers.get("ETag");
        mangaOwnershipCache = etag ? { etag, index } : null;
        const manga = index[slug];
        if (!manga) fail(404, "Manga not found");
        return manga;
    }

    async function saveJson(env, filename, data, sha, message) {
        const bytes = new TextEncoder().encode(JSON.stringify(data, null, 4));
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        await githubRequest(env, repoPath(env, filename), "PUT", {
            message, content: btoa(binary), sha, branch: env.GITHUB_BRANCH
        });
        if (filename === "data.json") mangaOwnershipCache = null;
    }

    const saveData = (env, data, sha, message) => saveJson(env, "data.json", data, sha, message);

    async function readBody(request) {
        let body;
        try { body = await request.json(); } catch { fail(400, "Invalid JSON request"); }
        if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Invalid request");
        return body;
    }

    async function authenticate(request, env) {
        const match = /^Bearer ([^\s]+)$/i.exec(request.headers.get("Authorization") || "");
        if (!match || match[1].length > 16384) fail(401, "Authentication required");
        let actor;
        try { actor = await verifyToken(match[1]); } catch { fail(401, "Invalid authentication token"); }
        if (env.CURRENT_AUTHORITY_MODE && !['google','d1'].includes(env.CURRENT_AUTHORITY_MODE)) fail(403, 'Unknown authority mode');
        if (env.CURRENT_AUTHORITY_MODE === 'd1') {
            try {
                if (resolveActor) actor = await resolveActor(actor, match[1], env);
                else if (env.LEDGER) {
                    const uid = actor.uid;
                    const response = await env.LEDGER.fetch('https://ledger.internal/getCurrentAccess', {
                        method: 'POST',
                        headers: { Authorization: 'Bearer ' + match[1], 'Content-Type': 'application/json' },
                        body: JSON.stringify({ data: {} }),
                        signal: AbortSignal.timeout(10000),
                    });
                    if (!response.ok) fail(403, 'Current access verification failed');
                    actor = (await response.json()).result;
                    if (actor?.uid !== uid) fail(403, 'Current access verification failed');
                }
                else {
                    const { boundAuthority, requireFreeCapacity } = await import('../view-runtime/bindings.mjs');
                    await requireFreeCapacity(env.DB, ['authority']);
                    actor = await boundAuthority(env, { catalogue: async () => {
                        const [data, teams] = await Promise.all([getFile(env, "data.json"), getFile(env, "teams.json")]);
                        return {data: data.data, teams: validateRegistry(teams.data)};
                    }, fetchImpl }).resolve(actor, match[1]);
                }
            } catch { fail(403, 'Current access verification failed'); }
        }
        if (actor.role === "team_leader" && env.TEAM_DB) {
            const current = await env.TEAM_DB.prepare("SELECT role,team_id,state,version FROM access_rows WHERE uid=?")
                .bind(actor.uid).first();
            if (current?.state !== "active" || current.role !== "team_leader" || current.team_id !== actor.teamId ||
                (current.version !== (actor.accessVersion ?? 0))) fail(403, "Current team leader access is required");
        }
        if (!["admin", "team_leader"].includes(actor.role)) fail(403, "Permission denied");
        return actor;
    }

    async function requireTeamAdmin(env, actor) {
        if (actor.role !== "admin") fail(403, "Permission denied");
        if (env.TEAM_DB) {
            const row = await env.TEAM_DB.prepare("SELECT role,state,version FROM access_rows WHERE uid=?")
                .bind(actor.uid).first();
            if (row?.role !== "admin" || row.state !== "active" || row.version !== (actor.accessVersion ?? 0)) {
                fail(403, "Current administrator access is required");
            }
        }
    }

    function publicBase(env) {
        const value = typeof env.R2_PUBLIC_URL === "string" ? env.R2_PUBLIC_URL.trim().replace(/\/+$/, "") : "";
        let url;
        try { url = new URL(value); } catch { fail(503, "Image storage is not configured"); }
        if (!/^https:\/\//i.test(value) || /[?#\\]/.test(value) || url.username || url.password) {
            fail(503, "Image storage is not configured");
        }
        return url.href.replace(/\/+$/, "");
    }

    function writeUpload(env, key, file, options, operation) {
        return bounded(() => env.BUCKET.put(key, file.stream(), options), r2TimeoutMs, operation);
    }

    async function stagedKey(actor, ref) {
        if (typeof ref !== "string" || !UUID.test(ref)) fail(400, "Invalid staging reference");
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(actor.uid));
        const owner = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
        return `staging/manga-covers/${owner}/${ref}`;
    }

    async function validateFile(file) {
        if (!file || typeof file.stream !== "function" || !file.size || file.size > 32 * 1024 * 1024 ||
            !IMAGE_TYPES.has(file.type)) fail(400, "Invalid image upload");
        const format = imageFormat(new Uint8Array(await file.slice(0, 32).arrayBuffer()));
        if (!format) fail(400, "Unrecognized image bytes");
        return format;
    }

    async function upload(request, env, actor) {
        let form;
        try { form = await request.formData(); } catch { fail(400, "Invalid upload request"); }
        const file = form.get("file");
        const [extension, contentType] = await validateFile(file);
        const base = publicBase(env);
        if (typeof env.BUCKET?.put !== "function") fail(503, "Image storage is not configured");
        const teams = validateRegistry((await getFile(env, "teams.json")).data);
        if (actor.role === "team_leader") activeTeam(teams, actor.teamId);
        if (form.get("kind") === "team-avatar") {
            await requireTeamAdmin(env, actor);
            if (file.size > 8 * 1024 * 1024) fail(400, "Team cover must be at most 8 MB");
            const teamId=form.get("teamId");
            if(typeof teamId!=="string"||!teams.some(team=>team.id===teamId))fail(400,"Invalid team");
            const formats={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif'};
            const extension=formats[contentType];
            if(!extension)fail(400,"Invalid team avatar type");
            const key=`teams/${teamId}/avatar-${crypto.randomUUID()}.${extension}`;
            await writeUpload(env, key, file, {httpMetadata:{contentType}}, "R2 team avatar upload");
            return {success:true,key,url:`${base}/${key}`};
        }
        if (form.get("kind") === "new-manga-cover") {
            if (["folder", "filename", "key", "destination", "manga"].some(key => form.has(key))) {
                fail(400, "Invalid upload path");
            }
            const ref = crypto.randomUUID();
            const key = await stagedKey(actor, ref);
            await writeUpload(env, key, file, {
                httpMetadata: { contentType },
                customMetadata: { owner: actor.uid, createdAt: String(Date.now()) }
            }, "R2 staged cover upload");
            return { success: true, stagingRef: ref };
        }
        if (form.has("kind") || form.has("key") || form.has("destination")) fail(400, "Invalid upload path");
        const { slug, folder, chapterId } = uploadFolder(form.get("folder"));
        const filename = form.get("filename");
        if (chapterId === null) {
            if (!/^cover\.(webp|jpg|jpeg|png|gif|avif)$/.test(filename)) fail(400, "Invalid upload path");
        } else imageName(filename);
        const actualExtension = filename.split('.').pop();
        if (chapterId !== null && actualExtension.replace('jpeg', 'jpg') !== extension) fail(400, "Image extension does not match bytes");
        const manga = await getMangaOwnership(env, slug);
        authorizeManga(actor, { [slug]: manga }, slug, teams);
        // Never overwrite a live page/cover before a separate catalogue save succeeds.
        const stem = chapterId === null ? 'cover' : filename.split(/[.-]/)[0];
        const key = `${folder}/${stem}-${crypto.randomUUID()}.${extension}`;
        await writeUpload(env, key, file, {
            httpMetadata: { contentType },
            ...(chapterId !== null ? {
                customMetadata: { owner: actor.uid, createdAt: String(Date.now()) }
            } : {})
        }, chapterId === null ? "R2 manga cover upload" : "R2 chapter image upload");
        return { success: true, key, url: `${base}/${key}` };
    }

    async function newManga(body, env, actor, result, teams) {
        const slug = safeSlug(body.slug);
        if (Object.hasOwn(result.data, slug)) fail(409, "Manga already exists");
        const team = activeTeam(teams, actor.role === "admin" ? body.teamId : actor.teamId);
        const manga = {
            ...metadata(body), ...rawFlag(body), teamId: team.id, team: team.name,
            ...(actor.role === "admin" ? { ...editorial(body), adminPick: false, pickOrder: 999 } : { adminPick: false, pickOrder: 999 }),
            chapters: []
        };
        // New covers must be caller-owned staged objects, never arbitrary URLs/keys.
        if (body.cover) fail(400, "New manga cover requires staging");
        let stageKey, finalKey;
        if (body.coverStagingRef !== undefined) {
            stageKey = await stagedKey(actor, body.coverStagingRef);
            const stage = await env.BUCKET.get(stageKey);
            const createdAt = Number(stage?.customMetadata?.createdAt);
            if (!stage || stage.customMetadata?.owner !== actor.uid || !Number.isFinite(createdAt) ||
                createdAt > Date.now() || Date.now() - createdAt > STAGING_TTL) {
                fail(403, "Staged cover unavailable or expired");
            }
            // Unique filename prevents a losing concurrent create from overwriting a winner's cover.
            const formats = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
            const ext = formats[stage.httpMetadata?.contentType];
            if (!ext) fail(400, "Invalid staged image type");
            finalKey = `${slug}/cover-${body.coverStagingRef}.${ext}`;
            manga.cover = `${publicBase(env)}/${finalKey}`;
            await env.BUCKET.put(finalKey, stage.body, { httpMetadata: stage.httpMetadata });
        } else manga.cover = "";
        result.data[slug] = manga;
        if (actor.role === "admin" && Object.hasOwn(body, "adminPick")) setPick(result.data, slug, body.adminPick);
        // A failed response can be ambiguous: retain the unique final object in case GitHub committed.
        // Staging and any orphaned final cover can be reconciled by the documented cleanup job.
        await saveData(env, result.data, result.sha, `Create manga ${slug}`);
        if (stageKey) {
            try { await env.BUCKET.delete(stageKey); }
            catch { log({ service: "r2", operation: "staging-cleanup", outcome: "retry-required" }); }
        }
        return { success: true, cover: manga.cover };
    }

    async function editedCover(body, existing, slug, env) {
        if (body.coverStagingRef !== undefined) fail(400, "Staging is only supported for new manga covers");
        if (body.cover === undefined || body.cover === existing.cover) return existing.cover;
        const base = `${publicBase(env)}/${slug}/`;
        if (typeof body.cover !== 'string' || !body.cover.startsWith(base) ||
            !/^cover(?:-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?\.(webp|jpg|jpeg|png|gif|avif)$/.test(body.cover.slice(base.length))) fail(400, "Invalid cover path");
        if (!await env.BUCKET.head(body.cover.slice(publicBase(env).length + 1))) fail(400, "Cover image not uploaded");
        return body.cover;
    }

    async function renameImages(body, env, actor, data, teams) {
        const { slug, folder, chapterId } = uploadFolder(body.folder);
        authorizeManga(actor, data, slug, teams);
        if (chapterId === null || !Array.isArray(body.images) || !body.images.length ||
            body.images.length > 10000 || new Set(body.images).size !== body.images.length ||
            Object.keys(body).some(key => !["folder", "images"].includes(key))) fail(400, "Invalid rename request");
        // Validate the entire plan before touching R2. Neither sources nor destinations are paths from the client.
        const operation = crypto.randomUUID();
        const plan = body.images.map((name, index) => {
            imageName(name);
            const ext = name.split(".").pop();
            const destination = imageName(`${index + 1}-${operation}.${ext}`);
            return { source: `${folder}/${name}`, destination: `${folder}/${destination}`, ext };
        });
        for (const item of plan) {
            if (!await env.BUCKET.head(item.source)) fail(404, "Chapter image not found");
        }
        for (const item of plan) {
            const object = await env.BUCKET.get(item.source);
            if (!object) fail(409, "Chapter images changed; reload before retrying");
            await env.BUCKET.put(item.destination, object.body, { httpMetadata: object.httpMetadata });
            if (!await env.BUCKET.head(item.destination)) throw new Error("Missing reordered image");
        }
        return { success: true, images: plan.map(item => item.destination.slice(folder.length + 1)) };
    }

    async function acquireChapterEditLock(bucket, root) {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(root)));
        const lockId = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
        const key = `staging/chapter-edit-locks/${lockId}`;
        const owner = crypto.randomUUID();
        // R2 deletes are unconditional, so both acquisition and release use conditional puts.
        for (let attempt = 0; attempt < 3; attempt++) {
            let current;
            try {
                current = await bounded(() => bucket.get(key), r2TimeoutMs, 'Chapter edit lock read');
            } catch {
                fail(503, 'Chapter edit lock service timed out; retry shortly');
            }
            if (current && current.customMetadata?.state === 'active') {
                const createdAt = Number(current.customMetadata.createdAt);
                const age = Date.now() - createdAt;
                if (Number.isFinite(createdAt) && age >= -60_000 && age <= CHAPTER_EDIT_LOCK_TTL) {
                    fail(409, 'Chapter edit already in progress; retry after it finishes');
                }
            }
            let stored;
            try {
                stored = await bounded(() => bucket.put(key, owner, {
                    onlyIf: current ? { etagMatches: current.etag } : { etagDoesNotMatch: '*' },
                    customMetadata: { owner, state: 'active', createdAt: String(Date.now()) }
                }), r2TimeoutMs, 'Chapter edit lock write');
            } catch {
                fail(503, 'Chapter edit lock service timed out; retry shortly');
            }
            if (stored) {
                return async () => {
                    const lock = await bounded(() => bucket.get(key), r2TimeoutMs, 'Chapter edit lock release read');
                    if (lock?.customMetadata?.owner === owner && lock.etag) {
                        await bounded(() => bucket.put(key, 'released', {
                            onlyIf: { etagMatches: lock.etag },
                            customMetadata: { state: 'released', createdAt: String(Date.now()) }
                        }), r2TimeoutMs, 'Chapter edit lock release write');
                    }
                };
            }
        }
        fail(409, 'Chapter edit already in progress; retry after it finishes');
    }

    async function editChapter(body, env, actor, result, manga, slug, ctx, trace) {
        trace('chapter validation started');
        const id = chapterNumber(body.chapterId);
        const chapter = manga.chapters.find(item => Number(item.id) === id);
        if (!chapter) fail(404, "Chapter not found");
        if (typeof body.title !== "string" || !body.title.trim() ||
            typeof body.createAt !== "string" || !Number.isFinite(Date.parse(body.createAt))) fail(400, "Invalid chapter metadata");
        const pages = pageCount(body.pages);
        if (!Array.isArray(body.images) || body.images.length !== pages ||
            new Set(body.images.map(item => item && typeof item === 'object' ? item.name : String(item))).size !== pages) {
            fail(400, "Invalid chapter image list");
        }

        const root = `${slug}/chap${id}`;
        const base = publicBase(env);
        if (typeof chapter.folder !== "string" || !chapter.folder.startsWith(`${base}/`)) fail(400, "Invalid chapter folder");
        const oldFolder = chapter.folder.slice(base.length + 1);
        const revisionPrefix = `${root}/_revision-`;
        const oldRevision = oldFolder.startsWith(revisionPrefix) ? oldFolder.slice(revisionPrefix.length) : '';
        if (oldFolder !== root && !/^\d+(?:-\d+)?$/.test(oldRevision)) {
            fail(400, "Invalid chapter folder");
        }
        const oldNames = chapter.images || Array.from({ length: pageCount(chapter.pages) }, (_, index) => `${index + 1}.jpg`);
        if (!Array.isArray(oldNames) || new Set(oldNames).size !== oldNames.length) fail(400, "Invalid current chapter image list");
        for (const name of oldNames) imageName(name);

        const stagedNames = body.stagedImages === undefined ? [] : body.stagedImages;
        if (!Array.isArray(stagedNames) || stagedNames.length > 10000 ||
            new Set(stagedNames).size !== stagedNames.length ||
            stagedNames.some(name => typeof name !== 'string' || !stagingName.test(name))) {
            fail(400, "Invalid staged image list");
        }
        const sources = body.images.map(source => {
            if (!source || typeof source !== 'object' || Array.isArray(source) ||
                Object.keys(source).some(key => !['type', 'name'].includes(key)) ||
                typeof source.name !== 'string') fail(400, "Invalid chapter image source");
            imageName(source.name);
            if (source.type === 'existing' && oldNames.includes(source.name)) {
                return { ...source, sourceFolder: oldFolder };
            }
            if (source.type === 'staged' && stagingName.test(source.name) && stagedNames.includes(source.name)) {
                return { ...source, sourceFolder: root };
            }
            fail(400, "Invalid chapter image source");
        });
        const stagedSources = sources.filter(source => source.type === 'staged');
        await mapLimit(stagedSources, 3, async source => {
            const staged = await bounded(() => env.BUCKET.head(`${root}/${source.name}`),
                r2TimeoutMs, 'Staged image metadata validation');
            if (!staged || staged.customMetadata?.owner !== actor.uid) fail(400, 'Staged chapter image unavailable');
        });
        const names = sources.map(source => source.name);
        const sourceFolders = sources.map(source => source.sourceFolder);
        trace('sources validated');
        Object.assign(manga, rawFlag(body));
        const finalNames = names.map((name, index) =>
            `${index + 1}.${name.split('.').pop().replace('jpeg', 'jpg')}`);
        trace('lock acquisition started');
        const lockRelease = await acquireChapterEditLock(env.BUCKET, root);
        try {
            trace('lock acquired');
            trace('catalogue freshness check started');
            const latest = await getFile(env, "data.json");
            if (latest.sha !== result.sha) fail(409, "Catalogue changed while editing; reload the chapter and retry");
            trace('catalogue freshness check finished');
            let destinationFolder;
            // A distinct immutable revision keeps the currently published pages intact until commit.
            const revision = `${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0]}`;
            const candidate = `${root}/_revision-${revision}`;
            if (await bounded(() => env.BUCKET.head(`${candidate}/${finalNames[0]}`),
                r2TimeoutMs, 'Chapter revision reservation')) {
                fail(409, "Chapter revision collision; retry the edit");
            }
            destinationFolder = candidate;

            trace('promotion started', { pages });
            const promotedNames = await promoteChapterPages(env.BUCKET, root, names, {
                sourceFolders, destinationFolder, timeoutMs: r2TimeoutMs, concurrency: 4
            });
            trace('promotion finished', { pages });
            Object.assign(chapter, {
                title: body.title, createAt: body.createAt, pages, images: promotedNames,
                folder: `${base}/${destinationFolder}`
            });
            trace('catalogue save started');
            await saveData(env, result.data, result.sha, `Edit ${slug} chapter ${id}`);
            trace('catalogue save finished');

            trace('committed catalogue reread started');
            const committed = await getFile(env, "data.json");
            const saved = committed.data[slug]?.chapters?.find(item => Number(item.id) === id);
            if (!saved || saved.folder !== chapter.folder || saved.title !== chapter.title ||
                saved.createAt !== chapter.createAt || saved.pages !== chapter.pages ||
                JSON.stringify(saved.images) !== JSON.stringify(chapter.images)) {
                fail(409, "Committed chapter verification failed; old images retained");
            }
            trace('committed catalogue reread finished');
            trace('cleanup started');
            const cleanup = cleanupEditedChapterSources(env.BUCKET, {
                    root, oldFolder, oldNames, stagedNames, destinationFolder,
                    catalogue: committed.data, base, owner: actor.uid, timeoutMs: r2TimeoutMs
                }).then(() => trace('cleanup finished')).catch(() => {
                    trace('cleanup failed');
                    log({ service: "r2", operation: "chapter-edit-cleanup", outcome: "retry-required" });
                });
            trace('cleanup scheduled');
            if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(cleanup);
            else await cleanup;
            trace('response ready');
            return { success: true, chapter: saved };
        } finally {
            try { await bounded(lockRelease, r2TimeoutMs, 'Chapter edit lock release'); }
            catch { log({ service: "r2", operation: "chapter-edit-lock-release", outcome: "retry-required" }); }
        }
    }

    async function mutate(path, request, env, actor, ctx, trace = () => {}) {
        if (path === "/upload") return upload(request, env, actor);
        if (path === "/team-registry") {
            await requireTeamAdmin(env, actor);
            return { success: true, teams: validateRegistry((await getFile(env, "teams.json")).data) };
        }
        if (path === "/team-roster") {
            if (actor.role !== "admin") fail(403, "Permission denied");
            const body = await readBody(request);
            const teams = validateRegistry((await getFile(env, "teams.json")).data);
            return manageTeamRoster(env.TEAM_DB, actor, body, teams);
        }
        if (path === "/new-team" || path === "/edit-team") {
            await requireTeamAdmin(env, actor);
            const body = await readBody(request);
            const result = await getFile(env, "teams.json");
            const teams = validateRegistry(result.data);
            if (path === "/edit-team" && body?.id === "heliumtg" &&
                ((body.active !== undefined && body.active !== true) || (body.name !== undefined && body.name !== "HeliumTG"))) {
                fail(409, "HeliumTG must retain its name and remain active");
            }
            if (path === "/new-team" && body?.avatar) fail(400, "Create the team before uploading its cover");
            const updated = path === "/new-team"
                ? newTeamEntry(body, teams) : editTeamEntry(body, teams);
            const team = path === "/new-team"
                ? updated.at(-1) : updated.find(value => value.id === body.id);
            const previous = teams.find(value => value.id === team.id);
            if (team.avatar && team.avatar !== previous?.avatar) {
                const base = publicBase(env);
                const prefix = base + "/teams/" + team.id + "/";
                const name = team.avatar.slice(prefix.length);
                if (!team.avatar.startsWith(prefix) || !/^avatar-[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$/.test(name) ||
                    !await env.BUCKET.head("teams/" + team.id + "/" + name)) {
                    fail(400, "Team cover must be uploaded to this team");
                }
            }
            await saveJson(env, "teams.json", updated, result.sha,
                path === "/new-team" ? `Create team ${team.id}` : `Edit team ${team.id}`);
            return { success: true, team };
        }
        // Read the authoritative GitHub branch, not a browser snapshot/static CDN cache.
        trace('catalogue load started');
        const result = await getFile(env, "data.json");
        trace('catalogue loaded');
        trace('team registry load started');
        const teams = validateRegistry((await getFile(env, "teams.json")).data);
        trace('team registry loaded');
        if (actor.role === "team_leader") activeTeam(teams, actor.teamId);
        const body = await readBody(request);
        trace('request body parsed');
        if (path === "/new-manga") return newManga(body, env, actor, result, teams);
        if (path === "/rename-images") return renameImages(body, env, actor, result.data, teams);
        const slug = safeSlug(path.endsWith("manga") ? body.slug : body.manga);
        const manga = authorizeManga(actor, result.data, slug, teams);
        trace('ownership validated');
        if (path === "/edit-chapter") return editChapter(body, env, actor, result, manga, slug, ctx, trace);
        let response = { success: true };
        let message;
        let chapterCleanup;
        switch (path) {
            case "/edit-manga": {
                const team = actor.role === "admin" && body.teamId !== undefined && body.teamId !== manga.teamId
                    ? activeTeam(teams, body.teamId)
                    : teams.find(team => team.id === manga.teamId);
                if (actor.role === "admin") {
                    editorial(body);
                    if (Object.hasOwn(body, "adminPick")) setPick(result.data, slug, body.adminPick);
                }
                Object.assign(manga, metadata(body), rawFlag(body), {
                    cover: await editedCover(body, manga, slug, env), teamId: team.id, team: team.name
                });
                // chapters and unknown/global fields remain authoritative for every caller.
                message = `Edit manga ${slug}`;
                break;
            }
            case "/delete-manga":
                delete result.data[slug];
                message = `Delete manga ${slug}`;
                break;
            case "/new-chapter": {
                Object.assign(manga, rawFlag(body));
                const id = chapterNumber(body.chapterNumber);
                const existing = manga.chapters.find(chapter => Number(chapter.id) === id);
                if (existing) {
                    const names = chapterImages(body.images, pageCount(body.imageCount));
                    const finals = names.map((name, i) => `${i + 1}.${name.split('.').pop().replace('jpeg', 'jpg')}`);
                    if (existing.title !== body.title || JSON.stringify(existing.images) !== JSON.stringify(finals)) fail(409, "Chapter already exists");
                    const base = publicBase(env);
                    const root = `${slug}/chap${id}`;
                    if (typeof existing.folder !== 'string' || !existing.folder.startsWith(`${base}/`)) fail(400, 'Invalid chapter folder');
                    const destinationFolder = existing.folder.slice(base.length + 1);
                    const revisionPrefix = `${root}/_revision-`;
                    const destinationRevision = destinationFolder.startsWith(revisionPrefix)
                        ? destinationFolder.slice(revisionPrefix.length) : '';
                    if (destinationFolder !== root && !/^\d+(?:-\d+)?$/.test(destinationRevision)) {
                        fail(400, 'Invalid chapter folder');
                    }
                    await promoteChapterPages(env.BUCKET, root, names, {
                        committed: true, destinationFolder, timeoutMs: r2TimeoutMs
                    });
                    try {
                        await cleanupChapterSources(env.BUCKET, root, names, result.data, base, destinationFolder);
                    }
                    catch { log({ service: "r2", operation: "chapter-staging-cleanup", outcome: "retry-required" }); }
                    return { success: true, chapter: existing };
                }
                if (typeof body.title !== "string" || !body.title.trim()) fail(400, "Invalid chapter title");
                const root = `${slug}/chap${id}`;
                const revision = `${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0]}`;
                const destinationFolder = `${root}/_revision-${revision}`;
                if (await env.BUCKET.head(`${destinationFolder}/1.webp`)) fail(409, "Chapter revision collision; retry the publish");
                const chapter = {
                    id, title: body.title, createAt: new Date().toISOString(),
                    folder: `${publicBase(env)}/${destinationFolder}`, pages: pageCount(body.imageCount)
                };
                chapter.images = chapterImages(body.images, chapter.pages);
                for (const name of chapter.images) if (!await env.BUCKET.head(`${root}/${name}`)) fail(400, "Chapter image not uploaded");
                chapterCleanup = { folder: root, names: [...chapter.images], revision: true };
                const sourceFolders = chapter.images.map(() => root);
                chapter.images = await promoteChapterPages(env.BUCKET, root, chapter.images, {
                    sourceFolders, destinationFolder, timeoutMs: r2TimeoutMs
                });
                manga.chapters.push(chapter);
                manga.chapters.sort((a, b) => a.id - b.id);
                response.chapter = chapter;
                message = `Add ${slug} chapter ${id}`;
                break;
            }
            case "/delete-chapter": {
                const id = chapterNumber(body.chapterId);
                if (!manga.chapters.some(chapter => Number(chapter.id) === id)) fail(404, "Chapter not found");
                manga.chapters = manga.chapters.filter(chapter => Number(chapter.id) !== id);
                manga.chapters.sort((a, b) => a.id - b.id);
                message = `Delete ${slug} chapter ${id}`;
                break;
            }
        }
        await saveData(env, result.data, result.sha, message);
        if (chapterCleanup) {
            try {
                const committed = await getFile(env, "data.json");
                const saved = committed.data[slug]?.chapters?.find(chapter => chapter.folder === response.chapter.folder);
                if (JSON.stringify(saved?.images) !== JSON.stringify(response.chapter.images)) throw new Error("Catalogue verification failed");
                if(chapterCleanup.revision){
                    const used=catalogueKeys(committed.data,publicBase(env));
                    for(const name of chapterCleanup.names){
                        const key=`${chapterCleanup.folder}/${name}`;
                        if(!used.has(key)&&!used.has(name)&&stagingName.test(name)){
                            await env.BUCKET.delete(key);
                        }
                    }
                }else{
                    await cleanupChapterSources(env.BUCKET, chapterCleanup.folder, chapterCleanup.names, committed.data, publicBase(env));
                }
            } catch { log({ service: "r2", operation: "chapter-staging-cleanup", outcome: "retry-required" }); }
        }
        return response;
    }

    return {
        async fetch(request, env, ctx) {
            const path = new URL(request.url).pathname;
            const startedAt = Date.now();
            let lastTraceAt = startedAt;
            const trace = (phase, details = {}) => {
                if (path !== "/edit-chapter" || env.HELIUM_EDIT_DEBUG !== "true") return;
                const now = Date.now();
                log({
                    route: path, operation: "phase-timing", phase,
                    elapsedMs: now - startedAt, phaseMs: now - lastTraceAt, ...details
                });
                lastTraceAt = now;
            };
            const isPublic = PUBLIC.has(path);
            const origin = request.headers.get("Origin");
            const headers = { "Content-Type": "application/json", "Vary": "Origin" };
            if (isPublic) headers["Access-Control-Allow-Origin"] = "*";
            else if (ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
            const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
            try {
                if (!isPublic && !MUTATIONS.has(path)) return json({ success: false, error: "API not found" }, 404);
                if (request.method === "OPTIONS") {
                    if (!isPublic && !ORIGINS.has(origin)) fail(403, "Origin not allowed");
                    const method = request.headers.get("Access-Control-Request-Method");
                    if (!isPublic && method && method !== "POST") fail(405, "Method not allowed");
                    const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
                        .split(",").map(header => header.trim().toLowerCase()).filter(Boolean);
                    if (requestedHeaders.some(header => !["authorization", "content-type"].includes(header))) fail(403, "Header not allowed");
                    return new Response(null, { status: 204, headers: {
                        ...headers, "Access-Control-Allow-Methods": isPublic ? "GET,OPTIONS" : "POST,OPTIONS",
                        "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Max-Age": "600"
                    } });
                }
                if (path === "/status") return json({ success: true, message: "Helium CMS Online" });
                if (path === "/mangas") return new Response(await getPublicCatalogue(env), { status: 200, headers });
                if (request.method !== "POST") {
                    headers.Allow = "POST, OPTIONS";
                    fail(405, "Method not allowed");
                }
                trace('start');
                const actor = await authenticate(request, env);
                trace('auth ok');
                if (origin && !ORIGINS.has(origin)) fail(403, "Origin not allowed");
                const result = await mutate(path, request, env, actor, ctx, trace);
                trace('response');
                return json(result);
            } catch (error) {
                if (error instanceof HttpError) return json({ success: false, error: error.message, message: error.message }, error.status);
                if (error?.name === 'TimeoutError') {
                    log({
                        route: path, operation: "request", outcome: "timeout",
                        timeoutOperation: error.timeoutOperation || "unlabeled"
                    });
                    return json({
                        success: false,
                        error: "Image storage timed out",
                        message: "Image storage timed out; retry the chapter update"
                    }, 503);
                }
                // No raw messages/stack traces, request bodies, tokens or env values in logs/responses.
                log({ route: path, operation: "request", errorType: error?.name || "Error" });
                return json({ success: false, error: "CMS operation failed", message: "CMS operation failed" }, 500);
            }
        }
    };
}

const cms = createWorker();
export default {
    fetch(request, env, ctx) {
        return new URL(request.url).pathname.startsWith('/community/')
            ? communityGateway(request, env)
            : cms.fetch(request, env, ctx);
    },
};
