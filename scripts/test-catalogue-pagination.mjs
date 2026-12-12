import test from 'node:test';
import assert from 'node:assert/strict';
import { cataloguePage, pageNumbers, pageURL } from '../assets/js/catalogue-pagination.mjs';
import { latestCatalogueEntries, matchesCatalogueSearch } from '../assets/js/catalogue-listing.mjs';
import { completedEntries } from '../assets/js/completed-catalogue.mjs';

test('URL pagination defaults, clamps, and preserves unrelated query parameters and fragments', () => {
    const entries = Array.from({length: 53}, (_, index) => index);
    for (const invalid of [null, '', '-2', '1.5', '2e1', 'NaN']) {
        assert.equal(cataloguePage(entries, invalid).page, 1);
    }
    assert.equal(cataloguePage(entries, '99999').page, 3);
    const url = pageURL('https://helium.test/comics/?q=dragon&sort=za&tag=a&tag=b#list', 2);
    assert.equal(url.searchParams.get('page'), '2');
    assert.equal(url.searchParams.get('q'), 'dragon');
    assert.equal(url.searchParams.get('sort'), 'za');
    assert.deepEqual(url.searchParams.getAll('tag'), ['a','b']);
    assert.equal(url.hash, '#list');
    assert.deepEqual(cataloguePage(entries, url.searchParams.get('page')).items, entries.slice(24, 48));
    assert.equal(pageURL(url, 1).searchParams.has('page'), false);
    assert.deepEqual(cataloguePage([], '99'), {page: 1, total: 1, items: []});
    assert.deepEqual(pageNumbers(30, 50), [1,29,30,31,50]);
});

test('equal ranking keys preserve stable pagination across input ordering and filters', () => {
    const data = Object.fromEntries(Array.from({length: 60}, (_, i) =>
        ['comic-' + String(i).padStart(2, '0'), {title: 'Dragon', author: 'Helium', status: 'Completed'}]).reverse());
    const all = latestCatalogueEntries(data);
    assert.deepEqual(all.map(([id]) => id), Object.keys(data).sort());
    assert.deepEqual([1,2,3].flatMap(page => cataloguePage(all, String(page)).items), all);
    assert.equal(matchesCatalogueSearch(data['comic-00'], 'helium'), true);
    assert.deepEqual(completedEntries(data, [], 'dragon', 'az'), completedEntries(data, [], 'dragon', 'za'));
    assert.equal(completedEntries(data, [], 'missing', 'hot').length, 0);
});
