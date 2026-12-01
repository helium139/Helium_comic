import test from 'node:test';
import assert from 'node:assert/strict';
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
    for(const name of ['id','slug','name','avatar','description','leaderEmail','active'])fields[name]=node('input');
    fields.active.checked=true;
    form.fields=fields;
    const nodes=new Map([
        ['teams-status',node('p')],['teams-content',node('div')],['team-list',node('div')],
        ['team-create-form',form],['teams-dashboard',node('main')],['teams-refresh',node('button')]
    ]);
    const dom={getElementById:id=>nodes.get(id),createElement:tag=>node(tag)};
    let teams=[{id:'one',slug:'one',name:'One',active:true},{id:'two',slug:'two',name:'Two',active:true}];
    let leaders=[],access=[];
    const page=createTeamsPage({staff:{uid:'admin',role:'admin'},dom,
        listTeams:async()=>structuredClone(teams),listLeaders:async()=>structuredClone(leaders),
        createTeam:async data=>{teams.push({...data,active:true});},
        saveTeam:async data=>{teams=teams.map(team=>team.id===data.id?{...team,...data}:team);},
        changeAccess:async data=>{
            access.push(data);
            if(data.role==='team_leader')leaders=[...leaders.filter(row=>row.uid!==data.uid),{uid:data.uid,teamId:data.teamId,version:leaders.find(row=>row.uid===data.uid)?.version+1||1}];
            else leaders=leaders.filter(row=>row.uid!==data.uid);
        },
        resolveLeaderEmail:async email=>({uid:'user-123',email}),
        confirmAction:()=>true});
    const settle=()=>new Promise(resolve=>setImmediate(resolve));
    const submit=async element=>{await element.events.submit({preventDefault(){}});await settle();};
    const click=async element=>{await element.events.click();await settle();};
    return {page,dom,nodes,fields,teams:()=>teams,leaders:()=>leaders,access,submit,click};
}

test('team management UI creates/edits teams and assigns, transfers, and revokes leaders through Authority',async()=>{
    const f=fixture();
    await f.page.load();
    f.fields.name.value='New Team';
    await f.submit(f.nodes.get('team-create-form'));
    assert.equal(f.teams().some(team=>team.id==='new-team'),true);

    let list=f.nodes.get('team-list'),teamCard=list.children.find(item=>item.className==='team-card');
    const editForm=teamCard.children.find(item=>item.tag==='form'),name=editForm.children[0].children[0];
    name.value='Renamed';
    await f.submit(editForm);
    assert.equal(f.teams()[0].name,'Renamed');

    const assign=list.children.find(item=>item.id==='team-leader-form');
    const email=assign.children.flatMap(label=>label.children).find(input=>input.name==='email');email.value='leader@example.test';
    const teamSelect=assign.children[0].children[0];teamSelect.value='one';
    await f.submit(assign);
    assert.deepEqual(f.access[0],{uid:'user-123',role:'team_leader',teamId:'one'});
    assert.equal(f.leaders()[0].teamId,'one');

    list=f.nodes.get('team-list');
    const leaderCard=list.children.find(item=>item.className==='team-card');
    const row=leaderCard.children.find(item=>item.className==='team-leader-row');
    row.children[1].value='two';
    await f.click(row.children[2]);
    assert.deepEqual(f.access[1],{uid:'user-123',role:'team_leader',teamId:'two'});
    assert.equal(f.leaders()[0].teamId,'two');

    list=f.nodes.get('team-list');
    const revoke=list.children.find(item=>item.className==='team-card'&&item.children.some(child=>child.className==='team-leader-row')).children
        .find(item=>item.className==='team-leader-row').children[3];
    await f.click(revoke);
    assert.deepEqual(f.access[2],{uid:'user-123',role:'user'});
    assert.equal(f.leaders().length,0);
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
