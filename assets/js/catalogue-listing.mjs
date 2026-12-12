export function matchesCatalogueSearch(manga, search) {
    const needle = search.trim().toLocaleLowerCase('vi');
    return [manga.title, manga.original_title, manga.author, ...(manga.tags ?? [])]
        .join(' ').toLocaleLowerCase('vi').includes(needle);
}

export function latestCatalogueEntries(catalogue) {
    const updated = manga => Date.parse(manga.chapters?.at(-1)?.createAt) || 0;
    return Object.entries(catalogue).sort(([aId, a], [bId, b]) =>
        updated(b) - updated(a) || (aId < bId ? -1 : aId > bId ? 1 : 0));
}
