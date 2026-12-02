import { requireStaff } from '../assets/js/adminGuard.js';
import { showStaffAccessError } from '../assets/js/staff-access.js';
import { getTeams } from '../assets/js/teams.js';
import { editTeam, newTeam } from './api/github.js';
import { viewCallable } from '../assets/js/view-callables.js';
import { createTeamsPage } from './team-management.mjs';
import { getMangas } from './api/manga.js';
import { uploadTeamAvatar } from './api/upload.js';

const staff=await requireStaff();
if(staff.role!=='admin')showStaffAccessError(new Error('Quản lý team chỉ dành cho admin.'));
else {
    const listLeaders=viewCallable('listTeamLeaders'),changeAccess=viewCallable('setUserAccess'),
        resolveLeader=viewCallable('resolveTeamLeaderEmail');
    const page=createTeamsPage({staff,listTeams:()=>getTeams(true),createTeam:newTeam,saveTeam:editTeam,
        listLeaders:()=>listLeaders({}),changeAccess:data=>changeAccess(data),
        resolveLeaderEmail:email=>resolveLeader({email}),listMangas:getMangas,uploadTeamAvatar});
    document.getElementById('teams-content').hidden=false;
    document.getElementById('teams-dashboard').setAttribute('aria-busy','false');
    await page.load();
}
