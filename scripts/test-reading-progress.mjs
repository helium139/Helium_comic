import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// The VM strips imports; supply the real shared badge dependency used by follow.js.
const cardSource = (await readFile(new URL('../assets/js/manga-card.js', import.meta.url), 'utf8'))
    .replace('"./route-urls.mjs"', JSON.stringify(new URL('../assets/js/route-urls.mjs', import.meta.url).href));
const { rawBadge } = await import('data:text/javascript;base64,' + Buffer.from(cardSource).toString('base64'));

const source = (await readFile(new URL('../assets/js/reading-progress.js', import.meta.url), 'utf8'))
    .replace(/^import[\s\S]*?from "[^"]+";\r?\n/gm, '')
    .replace(/export /g, '');
function helpers(overrides = {}) {
    const context = {
        db: {}, doc: (...parts) => parts.slice(1).join('/'),
        collection: (...parts) => parts.slice(1).join('/'),
        serverTimestamp: () => 'server-time', ...overrides
    };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context;
}
const manga = { chapters: [0, 1, 2, 10, 10.5, 'extra', 'special'].map(id => ({ id })) };

test('never-read, latest, new publication, decimals, zero and special IDs follow catalogue order', () => {
    const h = helpers();
    assert.equal(h.hasUnreadChapter(manga, null), true);
    assert.equal(h.isChapterRead(manga, 0, { chapterId: 0 }), true);
    assert.equal(h.isChapterRead(manga, 10.5, { chapterId: 10 }), false);
    assert.equal(h.isChapterRead(manga, 2, { chapterId: '10.5' }), true);
    assert.equal(h.isChapterRead(manga, 'extra', { chapterId: 'special' }), true);
    assert.equal(h.hasUnreadChapter(manga, { chapterId: 'special' }), false);
    const published = { chapters: [...manga.chapters, { id: 'afterword' }] };
    assert.equal(h.hasUnreadChapter(published, { chapterId: 'special' }), true);
    assert.equal(h.hasUnreadChapter({ chapters: [] }, null), false);
    assert.equal(h.isChapterRead(manga, 'missing', { chapterId: 'special' }), false);
});

test('progress writes go to the Worker with opaque chapter IDs and skip unknown chapters', async () => {
    const calls = [];
    const h = helpers({readerRequest: async (...args) => { calls.push(args); return {updated:true}; }});
    assert.equal(await h.markChapterRead('u', 'm', manga, 'unknown'), false);
    assert.equal(await h.markChapterRead('u', 'm', manga, 10.5), true);
    assert.equal(await h.markChapterRead('u', 'm', manga, 'special'), true);
    assert.deepEqual(calls, [
        ['u','/api/me/history/m?chapter=10.5','PATCH'],
        ['u','/api/me/history/m?chapter=special','PATCH'],
    ]);
});

test('history follows pagination, coalesces pending requests and separates accounts', async () => {
    const calls = [];
    const h = helpers({readerRequest: async (uid, path) => {
        calls.push([uid,path]);
        if (path.endsWith('?cursor=m')) return {items:[{id:'n',chapterId:2}],nextCursor:null};
        return {items:[{id:'m',chapterId:10}],nextCursor:'m'};
    }});
    const first = h.getReadingProgressMap('u');
    assert.equal(first, h.getReadingProgressMap('u'));
    assert.equal((await first).get('n').chapterId, 2);
    await h.getReadingProgressMap('other');
    assert.deepEqual(calls.map(call => call[0]), ['u','u','other','other']);
});

test('failed reads evict pending cache; failed writes propagate without false success', async () => {
    let reads = 0;
    const h = helpers({readerRequest: async (uid,path,method) => {
        if(method==='PATCH')throw Error('offline');
        if(++reads===1)throw Error('permission-denied');
        return {items:[],nextCursor:null};
    }});
    await assert.rejects(h.getReadingProgressMap('u'), /permission-denied/);
    assert.equal((await h.getReadingProgressMap('u')).size, 0);
    await assert.rejects(h.markChapterRead('u', 'm', manga, 10), /offline/);
});

const flush = () => new Promise(resolve => setImmediate(resolve));
test('reader waits for image success and auth; duplicate callbacks and guest visits do not write', async () => {
    const readerSource = (await readFile(new URL('../assets/js/comicchap.js', import.meta.url), 'utf8'))
        .replace(/^import[\s\S]*?from\s*"[^"]+";\s*/gm, '');
    let authChanged;
    let imageLoaded;
    let writes = 0;
    const image = { complete: false, addEventListener(type, callback) { imageLoaded = callback; } };
    const elements = new Map();
    const element = id => {
        if (!elements.has(id)) elements.set(id, {
            innerHTML: '', style: {}, classList: { add() {}, remove() {} },
            addEventListener() {}, querySelector: () => image
        });
        return elements.get(id);
    };
    const chapterManga = { title: 'Test', cover: 'cover', chapters: [
        { id: 10.5, title: 'Decimal', createAt: '2026-10-18T00:00:00Z', pages: 2, folder: 'images' }
    ] };
    const context = {
        auth: {}, db: {},
        onAuthStateChanged(auth, callback) { authChanged = callback; },
        getRouteParams: () => new URLSearchParams('id=m&chap=10.5'),
        mangaUrl: () => '/manga/m/', rawBadge, chapterUrl: () => '/manga/m/chapter/10.5/',
        localStorage: { getItem: () => '1', setItem() {} },
        fetch: async () => ({ json: async () => ({ m: chapterManga }) }),
        document: { getElementById: element, querySelector: () => ({}), documentElement: { removeAttribute() {} } },
        location: { href: '/manga/m/chapter/10.5/', origin: 'https://example.com' },
        window: { addEventListener() {} },
        startChapterViews() {}, recordChapterPopularity() {},
        markChapterRead: async (uid, id, data, chapter) => {
            assert.equal(chapter, '10.5');
            writes++;
        },
        showProgressError() { assert.fail('unexpected reader error'); }
    };
    vm.runInNewContext(readerSource, context);
    await authChanged({ uid: 'u' });
    await flush();
    assert.equal(writes, 0);
    imageLoaded();
    await flush();
    assert.equal(writes, 1);
    await authChanged({ uid: 'u' });
    assert.equal(writes, 1);
    await authChanged(null);
    imageLoaded();
    assert.equal(writes, 1);
});

test('follow renders existing UP component, clears it after reading, and handles progress failure', async () => {
    const followSource = (await readFile(new URL('../assets/js/follow.js', import.meta.url), 'utf8'))
        .replace(/^import .*;\r?\n/gm, '');
    let authChanged;
    let restore;
    let progress = null;
    let fail = false;
    let queries = 0;
    let errors = 0;
    const container = { innerHTML: '', insertAdjacentHTML(position, html) { this.innerHTML += html; } };
    const element = { addEventListener() {}, classList: { add() {}, remove() {} } };
    const context = {
        auth: {}, onAuthStateChanged(auth, callback) { authChanged = callback; },
        getUserSnapshot: async () => ({ data: () => ({ follows: ['m'] }) }),
        getReadingProgressMap: async () => {
            queries++;
            if (fail) throw new Error('offline');
            return new Map([['m', progress]]);
        },
        hasUnreadChapter: helpers().hasUnreadChapter,
        showProgressError() { errors++; },
        fetch: async () => ({ ok: true, json: async () => ({ m: { ...manga, title: 'Test', cover: 'cover' } }) }),
        mangaUrl: () => '/manga/m/', rawBadge,
        document: { getElementById: id => id === 'follow-list' ? container : element, documentElement: { removeAttribute() {} } },
        window: { addEventListener(type, callback) { restore = callback; } },
        location: {}, localStorage: { getItem() {}, setItem() {} }
    };
    vm.runInNewContext(followSource, context);
    await authChanged({ uid: 'u' });
    assert.match(container.innerHTML, /class="new-chapter-badge">UP/);
    assert.equal(queries, 1);
    progress = { chapterId: 'special' };
    restore({ persisted: true });
    await flush();
    assert.doesNotMatch(container.innerHTML, /new-chapter-badge/);
    fail = true;
    restore({ persisted: true });
    await flush();
    assert.match(container.innerHTML, /Test/);
    assert.doesNotMatch(container.innerHTML, /new-chapter-badge/);
    assert.equal(errors, 1);
    await authChanged(null);
    assert.equal(context.location.href, '/login/');
    assert.equal(container.innerHTML, '');
});
