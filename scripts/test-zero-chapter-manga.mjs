import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');

test('shared card renders zero-chapter manga with latest fallback',async()=>{
 const source=(await read('assets/js/manga-card.js')).replace('"./route-urls.mjs"',JSON.stringify(new URL('../assets/js/route-urls.mjs',import.meta.url).href));
 const mod=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const html=mod.renderMangaCard('empty',{title:'No Chapters',cover:'',status:'Ongoing',chapters:[]},Date.now());
 assert.match(html,/\/manga\/empty\//);
 assert.match(html,/Chưa có chương/);
 assert.doesNotMatch(html,/NaN|Invalid Date/);
});

test('homepage sorting treats empty chapter arrays safely',async()=>{
 const source=await read('assets/js/script.js');
 assert.match(source,/Array\.isArray\(a\.chapters\)/);
 assert.match(source,/bTime - aTime/);
 assert.doesNotMatch(source,/a\.chapters\[a\.chapters\.length - 1\]\.createAt/);
});

test('manga detail hides reading URL and shows Vietnamese empty state',async()=>{
 const source=await read('assets/js/comicpage.js');
 assert.match(source,/readFirst\.hidden = true/);
 assert.match(source,/chapterContainer\.innerHTML = '<p class="chapter-empty">Chưa có chương nào/);
 assert.match(source,/chapters = Array\.isArray\(manga\.chapters\)/);
 assert.doesNotMatch(source,/const firstChapter = manga\.chapters\[0\]/);
});

test('CMS Manga Manager treats missing chapters as zero',async()=>{
 const source=await read('admin/manga.js');
 assert.match(source,/Array\.isArray\(manga\.chapters\) \? manga\.chapters : \[\]/);
});
