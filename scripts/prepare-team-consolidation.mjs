import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateRegistry } from '../worker/source/cms-authorization.js';

const canonicalId = 'heliumtg';

export function consolidateTeams(catalogue, registry) {
    const teams = validateRegistry(registry);
    const canonical = registry.find(team => team.id === canonicalId);
    if (!canonical?.active || canonical.name !== 'HeliumTG') throw new Error('Missing active canonical HeliumTG team');
    const known = new Set(teams.map(team => team.id));
    const inventory = Object.fromEntries(teams.map(team => [team.id, { comics: 0, chapters: 0, pages: 0 }]));
    const data = Object.fromEntries(Object.entries(catalogue).map(([id, manga]) => {
        if (!known.has(manga.teamId)) throw new Error('Unresolved team ownership for ' + id);
        const counts = inventory[manga.teamId];
        counts.comics++;
        for (const chapter of manga.chapters ?? []) {
            counts.chapters++;
            counts.pages += Number(chapter.pages) || 0;
        }
        return [id, { ...manga, teamId: canonical.id, team: canonical.name }];
    }));
    return { data, teams: [canonical], legacyTeams: registry.filter(team => team.id !== canonicalId), inventory };
}

async function main([source, output]) {
    if (!source || !output || resolve(source) === resolve(output)) {
        throw new Error('Usage: node scripts/prepare-team-consolidation.mjs <input-dir> <new-output-dir>');
    }
    const names = ['data.json', 'teams.json'];
    const originals = await Promise.all(names.map(name => readFile(join(source, name), 'utf8')));
    const result = consolidateTeams(...originals.map(text => JSON.parse(text)));
    await mkdir(output);
    const backup = join(output, 'backup');
    await mkdir(backup);
    await Promise.all([
        ...names.map((name, i) => writeFile(join(backup, name), originals[i], {flag:'wx'})),
        writeFile(join(output, 'data.json'), JSON.stringify(result.data, null, 4) + '\n', {flag:'wx'}),
        writeFile(join(output, 'teams.json'), JSON.stringify(result.teams, null, 4) + '\n', {flag:'wx'}),
        writeFile(join(output, 'inventory.json'), JSON.stringify({ teams: result.inventory, retired: result.legacyTeams }, null, 2) + '\n', {flag:'wx'})
    ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main(process.argv.slice(2)).catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
