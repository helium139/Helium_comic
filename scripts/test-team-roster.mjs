import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { manageTeamRoster } from '../worker/source/team-roster.js';
import { buildSnapshot } from '../functions/lib/reports/accounting.mjs';

test('private roster allows idempotent administration without changing access or reporting', async () => {
    const sqlite = new DatabaseSync(':memory:');
    try {
        sqlite.exec(`PRAGMA foreign_keys=ON;
            CREATE TABLE access_rows(uid TEXT PRIMARY KEY,role TEXT,state TEXT,version INTEGER DEFAULT 0);
            CREATE TABLE app_profiles(uid TEXT PRIMARY KEY,name TEXT,email TEXT);
            INSERT INTO access_rows(uid,role,state) VALUES ('admin','admin','active'),('reader','user','active');
            INSERT INTO app_profiles VALUES ('reader','Reader','reader@example.test');`);
        sqlite.exec(await readFile(new URL('../worker/source/team-roster.sql', import.meta.url), 'utf8'));
        const db = { prepare(query) {
            const statement = sqlite.prepare(query);
            return { all: () => ({results:statement.all()}), bind(...args) { return {
                first: () => statement.get(...args),
                all: () => ({results:statement.all(...args)}),
                run: () => statement.run(...args)
            }; } };
        } };
        const actor = {uid:'admin',role:'admin'};
        const teams = [{id:'heliumtg',name:'HeliumTG',active:true},{id:'testteam',name:'Test Team',active:false}];
        const call = (action, other = {}, user = actor) => manageTeamRoster(db,user,{action,...other},teams);
        const before = sqlite.prepare('SELECT * FROM access_rows').all();
        const report = () => buildSnapshot('2026-12',{teams,data:{},revision:'demo'},{validViews:0},[],[]);
        const priorReport = report();
        await assert.rejects(call('list',{}, {uid:'reader',role:'team_leader'}), {status:403});
        await assert.rejects(call('list',{}, {uid:'reader',role:'admin'}), {status:403});
        await assert.rejects(call('add',{teamId:'testteam',email:'reader@example.test'}), {status:409});
        await assert.rejects(call('add',{teamId:'heliumtg',email:'missing@example.test'}), {status:404});
        for (let i=0;i<2;i++) await call('add',{teamId:'heliumtg',email:'READER@example.test'});
        const members=(await call('list')).members;
        assert.equal(members.length,1);
        assert.equal(members[0].uid,'reader');
        await call('remove',{teamId:'testteam',uid:'reader'});
        assert.equal((await call('list')).members.length,1);
        await call('remove',{teamId:'heliumtg',uid:'reader'});
        assert.deepEqual((await call('list')).members,[]);
        assert.deepEqual(sqlite.prepare('SELECT * FROM access_rows').all(),before);
        assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
        assert.deepEqual(report(),priorReport);
    } finally { sqlite.close(); }
});
