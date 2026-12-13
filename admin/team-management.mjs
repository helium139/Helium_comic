export function createTeamsPage({staff, dom=document, listTeams, createTeam, saveTeam,
    listLeaders, changeAccess, resolveLeaderEmail, listMangas, uploadTeamAvatar, listMembers, updateMember, confirmAction=message=>window.confirm(message)}={}) {
    if (staff?.role !== 'admin') throw new Error('Quản lý team chỉ dành cho admin.');
    const status=dom.getElementById('teams-status'), content=dom.getElementById('teams-content'),
        list=dom.getElementById('team-list'), createForm=dom.getElementById('team-create-form');
    let teams=[], leaders=[], members=[], catalogue=null, busy=false;
    let previousLeader = null;

    function field(form,name) {
        return form.querySelector(`[name="${name}"]`);
    }
    function makeButton(text,action) {
        const button=dom.createElement('button');
        button.type='button';button.textContent=text;button.addEventListener('click',action);
        return button;
    }
    const defaultAvatar='/assets/images/helium_logo.webp';
    function avatarControl(form,input,manual='',fallback=defaultAvatar) {
        const preview=dom.createElement('img');
        preview.alt='Xem trước ảnh đại diện';
        preview.width=44;preview.height=44;
        preview.src=manual||fallback;
        let objectURL=null,removeManual=false;
        const clearPreview=()=>{
            if(objectURL)URL.revokeObjectURL(objectURL);
            objectURL=null;
        };
        const remove=makeButton('Bỏ ảnh đã chọn hoặc đã tải',()=>{
            clearPreview();
            input.value='';
            removeManual=true;
            preview.src=fallback;
        });
        input.addEventListener('change',()=>{
            clearPreview();
            const file=input.files?.[0];
            objectURL=file?URL.createObjectURL(file):null;
            preview.src=objectURL||(removeManual?'':manual)||fallback;
        });
        form.appendChild(preview);form.appendChild(remove);
        return {removed:()=>removeManual,dispose:clearPreview,reset(){
            clearPreview();
            input.value='';
            removeManual=false;
            preview.src=manual||fallback;
        }};
    }
    const currentAvatarControls=[];
    async function uploadAvatar(file,teamId) {
        return uploadTeamAvatar(file,teamId,{onProgress:stage=>{
            status.textContent=stage==='converting'?'Đang chuẩn bị ảnh…':
                stage==='uploaded'?'Đã tải ảnh. Đang lưu team…':'Đang tải ảnh lên…';
        }});
    }
    function showError(error) {
        status.textContent=`Không thể hoàn tất: ${error?.message||'Lỗi không xác định.'}`;
        status.dataset.state='error';
    }
    async function resolveAvailableLeader(email, teamId) {
        const resolved = await resolveLeaderEmail(email);
        if (leaders.some(leader => leader.uid === resolved.uid && leader.teamId !== teamId)) {
            throw new Error("Hãy thu hồi quyền Leader ở team cũ trước.");
        }
        return resolved;
    }
    function openLeaderDialog(team, current) {
        const dialog=dom.getElementById('team-leader-dialog');
        const form=dom.getElementById('team-leader-modal-form');
        if(!dialog||!form)return;
        previousLeader = current;
        const teamId=form.querySelector('[name="teamId"]');
        const email=form.querySelector('[name="email"]');
        const title=dom.getElementById('team-leader-dialog-title');
        if(teamId)teamId.value=team.id;
        if(email)email.value='';
        const publicName=field(form,'leader');
        if(publicName)publicName.value=team.leader||'';
        if(title)title.textContent=current?'Đổi Team Leader':'Gán Team Leader';
        dialog.showModal?.();
    }
    async function reload() {
        const [nextTeams,nextLeaders,nextMangas,nextMembers]=await Promise.all([listTeams(),listLeaders(),listMangas?listMangas():Promise.resolve(null),listMembers?listMembers():[]]);
        if(!Array.isArray(nextLeaders))throw new Error('Authority trả về danh sách leader không hợp lệ.');
        teams=nextTeams;leaders=nextLeaders;members=nextMembers;
        catalogue=nextMangas&&typeof nextMangas==='object'?nextMangas:null;render();content.hidden=false;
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
            try { await reload(); } catch { /* Keep the original operation error. */ }
            showError(error);
        } finally {
            busy=false;dom.getElementById('teams-dashboard').setAttribute('aria-busy','false');
        }
    }
    function render() {
        for(const control of currentAvatarControls.splice(0))control.dispose();
        list.replaceChildren();
        const leadersByTeam=new Map(teams.map(team=>[team.id,[]]));
        for(const leader of leaders) {
            if(!leadersByTeam.has(leader.teamId))leadersByTeam.set(leader.teamId,[]);
            leadersByTeam.get(leader.teamId).push(leader);
        }
        for(const team of teams) {
            const assigned=leadersByTeam.get(team.id)||[];
            const roster=members.filter(member=>member.teamId===team.id);
            const memberCount=new Set([...assigned,...roster].map(member=>member.uid)).size;
            const section=dom.createElement('section');section.className='team-card';
            const heading=dom.createElement('h3');
            heading.textContent=`${team.name} (${team.id})${team.active?'':' — không hoạt động'}`;
            section.appendChild(heading);
            const count=dom.createElement('p');
            const mangaCount=catalogue?Object.values(catalogue).filter(manga=>(manga.teamId||manga.team)===team.id||manga.team===team.name).length:0;
            count.textContent=`Số manga: ${mangaCount} | Thành viên: ${memberCount}`;
            section.appendChild(count);
            const form=dom.createElement('form');form.className='team-form';
            const name=dom.createElement('input');name.name='name';name.value=team.name;name.maxLength=120;name.required=true;
            const avatar=dom.createElement('input');avatar.name='avatar';avatar.type='file';avatar.accept='image/jpeg,image/png,image/webp,image/gif,image/avif';
            const description=dom.createElement('textarea');description.name='description';description.value=team.description||'';description.maxLength=500;
            const canonicalOnly = team.id === 'heliumtg';
            name.readOnly = canonicalOnly;
            const publicName=dom.createElement('input');publicName.name='leader';publicName.value=team.leader||'';publicName.maxLength=120;
            const active=dom.createElement('input');active.name='active';active.type='checkbox';active.checked=team.active!==false;active.disabled=canonicalOnly;
            for(const [labelText,input] of [['Tên hiển thị',name],['Ảnh đại diện',avatar],['Mô tả',description],['Tên Leader công khai',publicName]]) {
                const label=dom.createElement('label');label.textContent=labelText;label.appendChild(input);form.appendChild(label);
            }
            const avatarState=avatarControl(form,avatar,team.avatar,assigned.find(leader=>leader.avatar)?.avatar||defaultAvatar);
            currentAvatarControls.push(avatarState);
            const activeLabel=dom.createElement('label');activeLabel.textContent='Hoạt động';activeLabel.appendChild(active);form.appendChild(activeLabel);
            const activeHelp=dom.createElement('p');activeHelp.className='team-active-help';
            activeHelp.textContent='Khi tắt, Team Leader mất quyền quản trị team. Trang công khai, manga, chương, lịch sử lượt xem và báo cáo vẫn giữ nguyên.';
            form.appendChild(activeHelp);
            const save=dom.createElement('button');save.type='submit';save.textContent='Lưu thông tin';
            form.appendChild(save);
            form.addEventListener('submit',event=>{
                event.preventDefault();
                if(team.active!==false&&!active.checked&&!confirmAction(`Tắt hoạt động team ${team.name}? Team Leader sẽ mất quyền quản trị team.`))return;
                void runMutation(async()=>{
                    let avatarUrl=avatarState.removed()?'':team.avatar||'';
                    const file=avatar.files?.[0];
                    if(file&&uploadTeamAvatar)avatarUrl=(await uploadAvatar(file,team.id)).url;
                    await saveTeam({id:team.id,name:name.value,avatar:avatarUrl,description:description.value,leader:publicName.value.trim(),active:active.checked});
                },`Đã cập nhật ${team.name}.`);
            });
            section.appendChild(form);
            const leaderHeading=dom.createElement('h4');leaderHeading.textContent='Leader hiện tại';section.appendChild(leaderHeading);
            if(!assigned.length) {
                const empty=dom.createElement('p');empty.textContent='Chưa có leader.';section.appendChild(empty);
                if(team.active) section.appendChild(makeButton('Gán Leader',()=>openLeaderDialog(team,null)));
            }
            for(const current of assigned) {
                const row=dom.createElement('div');row.className='team-leader-row';
                const identity=dom.createElement('p');
                identity.textContent=`Leader: ${current.email||current.uid} · phiên bản ${current.version}`;
                row.appendChild(identity);
                if(team.active) row.appendChild(makeButton('Đổi Leader',()=>openLeaderDialog(team,current)));
                row.appendChild(makeButton('Thu hồi leader',()=>{
                    if(!confirmAction(`Thu hồi quyền team leader của ${current.uid}?`))return;
                    void runMutation(async()=>{
                        await changeAccess({uid:current.uid,role:'user'});
                        if(assigned.length===1 && team.leader) await saveTeam({id:team.id,leader:''});
                    },
                        `Đã thu hồi quyền leader của ${current.uid}.`);
                }));
                section.appendChild(row);
            }
            if(updateMember) renderMembers(section,team,roster);
            list.appendChild(section);
        }
        if(!teams.length) {
            const empty=dom.createElement('p');empty.textContent='Chưa có team.';list.appendChild(empty);
        }
    }
    function renderMembers(section,team,roster) {
        const heading=dom.createElement("h4");heading.textContent="Thành viên";section.appendChild(heading);
        for(const member of roster){
            const row=dom.createElement("div");row.className="team-leader-row";
            const name=dom.createElement("p");name.textContent=member.name||member.email||member.uid;
            row.appendChild(name);
            row.appendChild(makeButton("Xóa khỏi danh sách",()=>{
                if(confirmAction("Xóa thành viên khỏi nhóm?")) void runMutation(
                    ()=>updateMember({action:"remove",teamId:team.id,uid:member.uid}),"Đã xóa thành viên.");
            }));
            section.appendChild(row);
        }
        if(!team.active)return;
        const form=dom.createElement("form");form.className="team-form";
        const label=dom.createElement("label");label.textContent="Email tài khoản thành viên";
        const email=dom.createElement("input");email.type="email";email.required=true;
        label.appendChild(email);form.appendChild(label);
        const submit=dom.createElement("button");submit.type="submit";submit.textContent="Thêm thành viên";form.appendChild(submit);
        form.addEventListener("submit",event=>{
            event.preventDefault();
            void runMutation(()=>updateMember({action:"add",teamId:team.id,email:email.value.trim()}),"Đã thêm thành viên.");
        });
        section.appendChild(form);
    }
    const leaderDialog=dom.getElementById('team-leader-dialog');
    const leaderForm=dom.getElementById('team-leader-modal-form');
    if(leaderDialog&&leaderForm){
        const cancel=dom.getElementById('team-leader-dialog-cancel');
        cancel?.addEventListener('click',()=>leaderDialog.close?.());
        leaderForm.addEventListener('submit',event=>{
            event.preventDefault();
            const teamId=leaderForm.querySelector('[name="teamId"]')?.value;
            const email=leaderForm.querySelector('[name="email"]')?.value.trim();
            if(!teamId||!email)return;
            void runMutation(async()=>{
                const resolved=await resolveAvailableLeader(email,teamId);
                await changeAccess({uid:resolved.uid,role:'team_leader',teamId});
                if(previousLeader && previousLeader.uid!==resolved.uid) await changeAccess({uid:previousLeader.uid,role:'user'});
                await saveTeam({id:teamId,leader:field(leaderForm,'leader')?.value.trim()||''});
            },`Đã gán Leader ${email}.`).finally(()=>leaderDialog.close?.());
        });
    }
    const createAvatarInput=field(createForm,'avatar');
    const createAvatarState=createAvatarInput?avatarControl(createForm,createAvatarInput):null;
    createForm.addEventListener('submit',event=>{
        event.preventDefault();
        const name=field(createForm,'name').value.trim();
        const base=(name.normalize('NFKD').replace(/[^\w]+/g,'-').replace(/^-+|-+$/g,'').toLowerCase()||'team');
        const explicitId=field(createForm,'id')?.value.trim();
        let id=explicitId||base, suffix=2;
        const used=new Set(teams.map(team=>team.id));
        while(!explicitId&&used.has(id)){id=`${base}-${suffix++}`;}
        const avatarInput=field(createForm,'avatar');
        const avatarFile=avatarInput?.files?.[0]||null;
        const data={id,slug:id,name,
            avatar:'',
            description:field(createForm,'description').value.trim(),
            active:field(createForm,'active')?.checked ?? true};
        const leaderEmail=field(createForm,'leaderEmail')?.value.trim();
        if(leaderEmail&&!data.active){showError(new Error('Hãy kích hoạt team trước khi gán Leader.'));return;}
        void runMutation(async()=>{
            let leader=null;
            if(leaderEmail)leader=await resolveAvailableLeader(leaderEmail,id);
            await createTeam(data);
            if(avatarFile&&uploadTeamAvatar){
                try{
                    const uploaded=await uploadAvatar(avatarFile,id);
                    await saveTeam({id,name,avatar:uploaded.url,description:data.description,active:data.active});
                }catch(error){throw new Error(`Team đã tạo thành công nhưng tải ảnh thất bại: ${error.message||error}`);}
            }
            if(leader){
                try{
                    await changeAccess({uid:leader.uid,role:'team_leader',teamId:id});
                    await saveTeam({id,leader:field(createForm,'leader')?.value.trim()||''});
                }
                catch(error){throw new Error(`Team đã tạo thành công nhưng gán leader thất bại: ${error.message||error}`);}
            }
            createAvatarState?.reset();
            createForm.reset?.();
            return leader;
        },`Đã tạo team ${data.name}${leaderEmail?' và gán leader':''}.`);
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
