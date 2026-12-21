import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { consolidateTeams } from './prepare-team-consolidation.mjs';
import { buildSnapshot } from '../functions/lib/reports/accounting.mjs';

const helium = {id:'heliumtg', slug:'heliumtg', name:'HeliumTG', active:true, avatar:'/cover'};
const retired = {id:'testteam', slug:'testteam', name:'Test Team', active:true};

test('consolidation only changes ownership, retains the canonical team, is idempotent and rejects orphans', () => {
    const original = {dragon:{title:'Dragon', teamId:retired.id, team:retired.name, cover:'/cover',
        chapters:[{id:15, folder:'https://example.test/dragon/chap15', pages:2, images:['1.webp','2.webp']}]}};
    const output = consolidateTeams(original, [helium, retired]);
    assert.deepEqual(output.teams, [helium]);
    assert.deepEqual(output.legacyTeams, [retired]);
    assert.deepEqual(output.inventory.testteam, {comics:1, chapters:1, pages:2});
    assert.deepEqual(output.data, {dragon:{...original.dragon, teamId:'heliumtg', team:'HeliumTG'}});
    assert.equal(original.dragon.teamId, retired.id);
    const repeat = consolidateTeams(output.data, output.teams);
    assert.deepEqual(repeat.data, output.data);
    assert.deepEqual(repeat.teams, output.teams);
    assert.throws(() => consolidateTeams(original, [helium]), /Unresolved team ownership/);
});

test('checked-in catalogue still resolves every ownership reference', async () => {
    const catalogue = JSON.parse(await readFile(new URL('../assets/data/data.json', import.meta.url), 'utf8'));
    const teams = JSON.parse(await readFile(new URL('../assets/data/teams.json', import.meta.url), 'utf8'));
    const source = await readFile(new URL('../assets/js/teams.js', import.meta.url), 'utf8');
    const { validateCatalogue } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    assert.ok(teams.some(team => team.id === 'heliumtg' && team.active));
    assert.equal(validateCatalogue(catalogue, teams), Object.keys(catalogue).length);
});

test('reports retain historical team counts and names without zero rows for retired teams', () => {
    const month = '2026-12';
    const cat = {teams:[helium], data:{dragon:{title:'Dragon',teamId:'heliumtg'}},revision:'demo'};
    const teamRow = {teamId:'testteam', validViews:1, scopeId:'team:testteam',kind:'team',period:month,parentScopeId:'site'};
    const mangaRow = {teamId:'testteam', mangaId:'dragon', validViews:1, scopeId:'manga:testteam:dragon',
        kind:'manga', period:month, parentScopeId:'team:testteam'};
    const report = buildSnapshot(month,cat,{validViews:1},[teamRow],[mangaRow]);
    assert.equal(report.teams.find(team => team.teamId === 'testteam').teamName, 'Test Team');
    assert.equal(report.mangas[0].teamId, 'testteam');
    assert.equal(report.totalValidViews, 1);
    assert.deepEqual(buildSnapshot(month,cat,{validViews:0},[],[]).teams.map(team => team.teamId), ['heliumtg']);
});

import { DatabaseSync } from 'node:sqlite';
import { schema } from '../worker/view-runtime/schema.mjs';

test('consolidation leaves SQLite ledger events, saved reports, sessions and integrity unchanged', () => {
    const db = new DatabaseSync(':memory:');
    try {
        db.exec(schema);
        db.exec("INSERT INTO events VALUES ('event','testteam','dragon','1',NULL,'device',1,'2026-12',0,'v','rev','rev',1)");
        db.prepare('INSERT INTO reports VALUES (?,?,?)').run('2026-12','saved-hash',
            JSON.stringify({teams:[{teamId:'testteam',validViews:1}]}));
        const snapshot = () => ['events','reports','sessions'].map(table => db.prepare('SELECT * FROM ' + table).all());
        const before = snapshot();
        const source = {dragon:{teamId:'testteam',team:'Test Team',chapters:[{id:1,pages:1}]}};
        const updated = consolidateTeams(source,[helium,retired]);
        const repeated = consolidateTeams(updated.data,updated.teams);
        assert.deepEqual(repeated.data,updated.data);
        assert.deepEqual(snapshot(),before);
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
        assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
    } finally {
        db.close();
    }
});
