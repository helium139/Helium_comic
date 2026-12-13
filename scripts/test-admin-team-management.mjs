import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { createTeamsPage } from '../admin/team-management.mjs';

function node(tag='div') {
    const item={tag,value:'',textContent:'',children:[],events:{},dataset:{},hidden:false,
        append(...items){items.forEach(child=>this.appendChild(child));},
        appendChild(child){this.children.push(child);child.parent=this;return child;},
        prepend(child){this.children.unshift(child);child.parent=this;},
        replaceChildren(...items){this.children=[];this.append(...items);},
        replaceWith(child){const i=this.parent.children.indexOf(this);this.parent.children[i]=child;child.parent=this.parent;},
        addEventListener(type,fn){this.events[type]=fn;},
        setAttribute(name,value){this[name]=value;},
        querySelector(selector){return this.fields?.[selector.match(/name="([^"]+)"/)?.[1]]||null;}
    };
    return item;
}
function fixture() {
    const form=node('form'),fields={};
    for(const name of ['id','slug','name','avatar','description','leaderEmail','leader','active'])fields[name]=node('input');
    fields.active.checked=true;
    form.fields=fields;
    const nodes=new Map([
        ['teams-status',node('p')],['teams-content',node('div')],['team-list',node('div')],
        ['team-create-form',form],['teams-dashboard',node('main')],['teams-refresh',node('button')],
        ['team-leader-dialog',node('dialog')],['team-leader-modal-form',node('form')],
        ['team-leader-dialog-title',node('h2')],['team-leader-dialog-cancel',node('button')]
    ]);
    const dom={getElementById:id=>nodes.get(id),createElement:tag=>node(tag)};
    let teams=[{id:'one',slug:'one',name:'One',active:true},{id:'two',slug:'two',name:'Two',active:true}];
    let leaders=[{uid:'user-123',teamId:'one',version:1,email:'leader@example.test'}],access=[];
    const page=createTeamsPage({staff:{uid:'admin',role:'admin'},dom,
        listTeams:async()=>structuredClone(teams),listLeaders:async()=>structuredClone(leaders),
        createTeam:async data=>{teams.push({...data,active:true});},
        saveTeam:async data=>{teams=teams.map(team=>team.id===data.id?{...team,...data}:team);},
        changeAccess:async data=>{
            access.push(data);
            if(data.role==='team_leader')leaders=[...leaders.filter(row=>row.uid!==data.uid),{uid:data.uid,teamId:data.teamId,version:leaders.find(row=>row.uid===data.uid)?.version+1||1}];
            else leaders=leaders.filter(row=>row.uid!==data.uid);
        },
        resolveLeaderEmail:async email=>({uid:email==='leader@example.test'?'user-123':'new-account',email}),
        confirmAction:()=>true});
    const settle=()=>new Promise(resolve=>setImmediate(resolve));
    const submit=async element=>{await element.events.submit({preventDefault(){}});await settle();};
    const click=async element=>{await element.events.click();await settle();};
    return {page,dom,nodes,fields,teams:()=>teams,leaders:()=>leaders,access,submit,click};
}

test('team management UI creates teams with stable generated IDs and exposes leader dialog',async()=>{
    const f=fixture();
    await f.page.load();
    f.fields.name.value='New Team';
    await f.submit(f.nodes.get('team-create-form'));
    assert.equal(f.teams().some(team=>team.id==='new-team'),true);

    assert.equal(f.teams().some(team=>team.name==='New Team'),true);
    assert.ok(f.nodes.get('team-leader-dialog'));
});

test('team management page refuses non-admins and shows Authority/load errors',async()=>{
    const f=fixture();
    assert.throws(()=>createTeamsPage({staff:{uid:'leader',role:'team_leader'},dom:f.dom}),/admin/);
    const page=createTeamsPage({staff:{uid:'admin',role:'admin'},dom:f.dom,
        listTeams:async()=>{throw new Error('Authority unavailable');},listLeaders:async()=>[]});
    await page.load();
    assert.match(f.nodes.get('teams-status').textContent,/Authority unavailable/);
    assert.equal(f.nodes.get('teams-status').dataset.state,'error');
});

test('Team UI uses file avatars, create active toggle, and leader identity fallback',async()=>{
    const html=await readFile(new URL('../admin/teams/index.html',import.meta.url),'utf8');
    assert.doesNotMatch(html,/Ảnh đại diện \(URL\)/);
    assert.match(html,/team-avatar|type="file"|leaderEmail/);
    assert.match(html,/name="active"/);
    const manga=await readFile(new URL('../admin/manga.js',import.meta.url),'utf8');
    assert.match(manga,/leader-team-context/);
    assert.match(manga,/currentStaff.role==="team_leader"/);
    const dashboard=await readFile(new URL('../admin/dashboard.js',import.meta.url),'utf8');
    assert.match(dashboard,/leader-team-context/);
    assert.match(dashboard,/getDashboardScope\(currentStaff, "heliumtg"/);
    const teamPages=await readFile(new URL('../assets/js/team-pages.js',import.meta.url),'utf8');
    assert.match(teamPages,/\.innerHTML = activeTeams\.map\(team =>/);
    assert.match(teamPages,/teams\.filter\(team => team\.active\)/);
});

test('creating a team can assign an existing account and save only its public alias',async()=>{
    const f=fixture();
    await f.page.load();
    f.fields.name.value='New Team';
    f.fields.leaderEmail.value='other@example.test';
    f.fields.leader.value='Public Name';
    await f.submit(f.nodes.get('team-create-form'));
    assert.deepEqual(f.access,[{uid:'new-account',role:'team_leader',teamId:'new-team'}]);
    const team=f.teams().find(entry=>entry.id==='new-team');
    assert.equal(team.leader,'Public Name');
    assert.doesNotMatch(JSON.stringify(team),/@example/);
});
