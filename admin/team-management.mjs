export function createTeamsPage({staff, dom=document, listTeams, createTeam, saveTeam,
    listLeaders, changeAccess, confirmAction=message=>window.confirm(message)}={}) {
    if (staff?.role !== 'admin') throw new Error('Quản lý team chỉ dành cho admin.');
    const status=dom.getElementById('teams-status'), content=dom.getElementById('teams-content'),
        list=dom.getElementById('team-list'), createForm=dom.getElementById('team-create-form');
    let teams=[], leaders=[], busy=false;

    function field(form,name) {
        return form.querySelector(`[name="${name}"]`);
    }
    function makeButton(text,action) {
        const button=dom.createElement('button');
        button.type='button';button.textContent=text;button.addEventListener('click',action);
        return button;
    }
    function showError(error) {
        status.textContent=`Không thể hoàn tất: ${error?.message||'Lỗi không xác định.'}`;
        status.dataset.state='error';
    }
    async function reload() {
        const [nextTeams,nextLeaders]=await Promise.all([listTeams(),listLeaders()]);
        if(!Array.isArray(nextLeaders))throw new Error('Authority trả về danh sách leader không hợp lệ.');
        teams=nextTeams;leaders=nextLeaders;render();content.hidden=false;
    }
    async function runMutation(action,success) {
        if(busy)return;
        busy=true;status.dataset.state='pending';status.textContent='Đang cập nhật…';
        dom.getElementById('teams-dashboard').setAttribute('aria-busy','true');
        try {
            await action();
            try {
                await reload();
                status.textContent=success;status.dataset.state='success';
            } catch(error) {
                showError(new Error(`Thay đổi đã gửi nhưng không xác minh được trạng thái mới: ${error.message}`));
            }
        } catch(error) {
            showError(error);
        } finally {
            busy=false;dom.getElementById('teams-dashboard').setAttribute('aria-busy','false');
        }
    }
    function render() {
        list.replaceChildren();
        const leadersByTeam=new Map(teams.map(team=>[team.id,[]]));
        for(const leader of leaders) {
            if(!leadersByTeam.has(leader.teamId))leadersByTeam.set(leader.teamId,[]);
            leadersByTeam.get(leader.teamId).push(leader);
        }
        for(const team of teams) {
            const section=dom.createElement('section');section.className='team-card';
            const heading=dom.createElement('h3');
            heading.textContent=`${team.name} (${team.id})${team.active?'':' — không hoạt động'}`;
            section.appendChild(heading);
            const form=dom.createElement('form');form.className='team-form';
            const name=dom.createElement('input');name.name='name';name.value=team.name;name.maxLength=120;name.required=true;
            const avatar=dom.createElement('input');avatar.name='avatar';avatar.value=team.avatar||'';avatar.maxLength=500;
            const description=dom.createElement('textarea');description.name='description';description.value=team.description||'';description.maxLength=500;
            for(const [labelText,input] of [['Tên hiển thị',name],['Ảnh đại diện (URL)',avatar],['Mô tả',description]]) {
                const label=dom.createElement('label');label.textContent=labelText;label.appendChild(input);form.appendChild(label);
            }
            const save=dom.createElement('button');save.type='submit';save.textContent='Lưu thông tin';
            form.appendChild(save);
            form.addEventListener('submit',event=>{
                event.preventDefault();
                void runMutation(()=>saveTeam({id:team.id,name:name.value,avatar:avatar.value,description:description.value}),
                    `Đã cập nhật ${team.name}.`);
            });
            section.appendChild(form);
            const leaderHeading=dom.createElement('h4');leaderHeading.textContent='Leader hiện tại';section.appendChild(leaderHeading);
            const assigned=leadersByTeam.get(team.id)||[];
            if(!assigned.length) {
                const empty=dom.createElement('p');empty.textContent='Chưa có leader.';section.appendChild(empty);
            }
            for(const current of assigned) {
                const row=dom.createElement('div');row.className='team-leader-row';
                const identity=dom.createElement('code');identity.textContent=`${current.uid} · phiên bản ${current.version}`;row.appendChild(identity);
                const destination=dom.createElement('select');destination.setAttribute('aria-label',`Team mới cho ${current.uid}`);
                for(const optionTeam of teams.filter(item=>item.active)) {
                    const option=dom.createElement('option');option.value=optionTeam.id;option.textContent=optionTeam.name;
                    destination.appendChild(option);
                }
                destination.value=current.teamId;row.appendChild(destination);
                row.appendChild(makeButton('Chuyển team',()=>void runMutation(
                    ()=>changeAccess({uid:current.uid,role:'team_leader',teamId:destination.value}),
                    `Đã cập nhật quyền leader cho ${current.uid}.`)));
                row.appendChild(makeButton('Thu hồi leader',()=>{
                    if(!confirmAction(`Thu hồi quyền team leader của ${current.uid}?`))return;
                    void runMutation(()=>changeAccess({uid:current.uid,role:'user'}),
                        `Đã thu hồi quyền leader của ${current.uid}.`);
                }));
                section.appendChild(row);
            }
            list.appendChild(section);
        }
        if(!teams.length) {
            const empty=dom.createElement('p');empty.textContent='Chưa có team.';list.appendChild(empty);
        }
        const form=dom.getElementById('team-create-form');
        const assign=dom.createElement('form');assign.id='team-leader-form';assign.className='team-form';
        const teamSelect=dom.createElement('select');teamSelect.name='teamId';teamSelect.required=true;
        for(const team of teams.filter(item=>item.active)) {
            const option=dom.createElement('option');option.value=team.id;option.textContent=team.name;teamSelect.appendChild(option);
        }
        const uid=dom.createElement('input');uid.name='uid';uid.maxLength=128;uid.required=true;uid.autocomplete='off';
        const teamLabel=dom.createElement('label');teamLabel.textContent='Team';teamLabel.appendChild(teamSelect);
        const uidLabel=dom.createElement('label');uidLabel.textContent='Firebase UID (đã được nhập vào Authority)';uidLabel.appendChild(uid);
        assign.append(teamLabel,uidLabel);
        const assignButton=dom.createElement('button');assignButton.type='submit';assignButton.textContent='Gán / chuyển leader';
        assign.appendChild(assignButton);
        assign.addEventListener('submit',event=>{
            event.preventDefault();
            void runMutation(()=>changeAccess({uid:uid.value.trim(),role:'team_leader',teamId:teamSelect.value}),
                `Đã gán quyền leader cho ${uid.value.trim()}.`);
        });
        const existing=dom.getElementById('team-leader-form');
        if(existing)existing.replaceWith(assign);
        else list.prepend(assign);
    }
    createForm.addEventListener('submit',event=>{
        event.preventDefault();
        const data=Object.fromEntries(['id','slug','name','avatar','description'].map(name=>[name,field(createForm,name).value.trim()]).filter(([,value])=>value));
        void runMutation(()=>createTeam(data),`Đã tạo team ${data.name}.`);
    });
    dom.getElementById('teams-refresh').addEventListener('click',async()=>{
        if(busy)return;
        status.dataset.state='pending';status.textContent='Đang tải lại…';
        try{await reload();status.textContent='Đã tải dữ liệu mới nhất.';status.dataset.state='success';}
        catch(error){showError(error);}
    });
    return {load:async()=>{try{await reload();status.textContent='Đã tải dữ liệu mới nhất.';status.dataset.state='success';}
        catch(error){showError(error);}},reload};
}
