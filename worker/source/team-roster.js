import { fail, safeSlug } from './cms-authorization.js';

export async function manageTeamRoster(db, actor, body, teams) {
    if (actor.role !== 'admin') fail(403, 'Permission denied');
    if (!db) fail(503, 'Team roster storage is not configured');
    const admin = await db.prepare("SELECT version FROM access_rows WHERE uid=? AND role='admin' AND state='active'")
        .bind(actor.uid).first();
    if (!admin || admin.version !== (actor.accessVersion ?? 0)) fail(403, 'Current administrator access is required');
    if (body?.action === 'list' && Object.keys(body).length === 1) {
        const { results } = await db.prepare(
            'SELECT m.team_id AS teamId,m.uid,p.name,p.email FROM cms_team_members m LEFT JOIN app_profiles p ON p.uid=m.uid ORDER BY m.team_id,p.name,m.uid'
        ).all();
        const activeIds = new Set(teams.map(team => team.id));
        return { success: true, members: results.filter(row => activeIds.has(row.teamId)) };
    }
    if (!['add', 'remove'].includes(body?.action) ||
        Object.keys(body).some(key => !['action', 'teamId', 'uid', 'email'].includes(key))) fail(400, 'Invalid roster action');
    const teamId = safeSlug(body.teamId);
    const team = teams.find(entry => entry.id === teamId);
    if (!team) fail(404, 'Team not found');
    if (body.action === 'remove') {
        if (typeof body.uid !== 'string' || !body.uid || body.uid.length > 128 || body.email !== undefined) fail(400, 'Invalid member');
        await db.prepare('DELETE FROM cms_team_members WHERE team_id=? AND uid=? AND EXISTS(SELECT 1 FROM access_rows WHERE uid=? AND role=\'admin\' AND state=\'active\')')
            .bind(teamId, body.uid, actor.uid).run();
        return { success: true };
    }
    if (!team.active) fail(409, 'Inactive teams cannot accept members');
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (body.uid !== undefined || email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Valid account email required');
    const { results } = await db.prepare("SELECT p.uid FROM app_profiles p JOIN access_rows a ON a.uid=p.uid WHERE lower(p.email)=? AND a.state='active' LIMIT 2")
        .bind(email).all();
    if (results.length !== 1) fail(404, 'Registered account not found');
    await db.prepare("INSERT INTO cms_team_members(team_id,uid) SELECT ?,? WHERE EXISTS(SELECT 1 FROM access_rows WHERE uid=? AND role='admin' AND state='active') ON CONFLICT DO NOTHING")
        .bind(teamId, results[0].uid, actor.uid).run();
    return { success: true };
}
