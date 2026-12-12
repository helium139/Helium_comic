export function createTeamsPage({staff, dom=document, listTeams, createTeam, saveTeam,
    listLeaders, changeAccess, resolveLeaderEmail, listMangas, uploadTeamAvatar, confirmAction=message=>window.confirm(message)}={}) {
    if (staff?.role !== 'admin') throw new Error('Quản lý team chỉ dành cho admin.');
    const status=dom.getElementById('teams-status'), content=dom.getElementById('teams-content'),
        list=dom.getElementById('team-list'), createForm=dom.getElementById('team-create-form');
    let teams=[], leaders=[], catalogue=null, busy=false;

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
    function openLeaderDialog(team, current) {
        const dialog=dom.getElementById('team-leader-dialog');
        const form=dom.getElementById('team-leader-modal-form');
        if(!dialog||!form)return;
        const teamId=form.querySelector('[name="teamId"]');
        const email=form.querySelector('[name="email"]');
        const title=dom.getElementById('team-leader-dialog-title');
        if(teamId)teamId.value=team.id;
        if(email)email.value=current?.email||'';
        if(title)title.textContent=current?'Đổi Team Leader':'Gán Team Leader';
        dialog.showModal?.();
    }
    async function reload() {
        const [nextTeams,nextLeaders,nextMangas]=await Promise.all([listTeams(),listLeaders(),listMangas?listMangas():Promise.resolve(null)]);
        if(!Array.isArray(nextLeaders))throw new Error('Authority trả về danh sách leader không hợp lệ.');
        teams=nextTeams;leaders=nextLeaders;
        const createSection = createForm.closest?.('section');
        if (createSection) createSection.hidden = teams.length === 1 && teams[0].id === 'heliumtg';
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
            const section=dom.createElement('section');section.className='team-card';
            const heading=dom.createElement('h3');
            heading.textContent=`${team.name} (${team.id})${team.active?'':' — không hoạt động'}`;
            section.appendChild(heading);
            const count=dom.createElement('p');
            const mangaCount=catalogue?Object.values(catalogue).filter(manga=>(manga.teamId||manga.team)===team.id||manga.team===team.name).length:0;
            count.textContent=`Số manga: ${mangaCount}`;
            section.appendChild(count);
            const form=dom.createElement('form');form.className='team-form';
            const name=dom.createElement('input');name.name='name';name.value=team.name;name.maxLength=120;name.required=true;
            const avatar=dom.createElement('input');avatar.name='avatar';avatar.type='file';avatar.accept='image/jpeg,image/png,image/webp,image/gif,image/avif';
            const description=dom.createElement('textarea');description.name='description';description.value=team.description||'';description.maxLength=500;
            const canonicalOnly = teams.length === 1 && team.id === 'heliumtg';
            name.readOnly = canonicalOnly;
            const active=dom.createElement('input');active.name='active';active.type='checkbox';active.checked=team.active!==false;active.disabled=canonicalOnly;
            for(const [labelText,input] of [['Tên hiển thị',name],['Ảnh đại diện',avatar],['Mô tả',description]]) {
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
                    await saveTeam({id:team.id,name:name.value,avatar:avatarUrl,description:description.value,active:active.checked});
                },`Đã cập nhật ${team.name}.`);
            });
            section.appendChild(form);
            const leaderHeading=dom.createElement('h4');leaderHeading.textContent='Leader hiện tại';section.appendChild(leaderHeading);
            if(!assigned.length) {
                const empty=dom.createElement('p');empty.textContent='Chưa có leader.';section.appendChild(empty);
                section.appendChild(makeButton('Gán Leader',()=>openLeaderDialog(team,null)));
            }
            for(const current of assigned) {
                const row=dom.createElement('div');row.className='team-leader-row';
                const identity=dom.createElement('p');
                identity.textContent=`Leader: ${current.email||current.uid} · phiên bản ${current.version}`;
                row.appendChild(identity);
                row.appendChild(makeButton('Đổi Leader',()=>openLeaderDialog(team,current)));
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
                const resolved=await resolveLeaderEmail(email);
                await changeAccess({uid:resolved.uid,role:'team_leader',teamId});
                return resolved;
            },`Đã gán Leader ${email}.`).finally(()=>leaderDialog.close?.());
        });
    }
    const createAvatarInput=field(createForm,'avatar');
    const createAvatarState=createAvatarInput?avatarControl(createForm,createAvatarInput):null;
    createForm.addEventListener('submit',event=>{
        event.preventDefault();
        const name=field(createForm,'name').value.trim();
        const base=(name.normalize('NFKD').replace(/[^\w]+/g,'-').replace(/^-+|-+$/g,'').toLowerCase()||'team');
        let id=base, suffix=2;
        const used=new Set(teams.map(team=>team.id));
        while(used.has(id)){id=`${base}-${suffix++}`;}
        const avatarInput=field(createForm,'avatar');
        const avatarFile=avatarInput?.files?.[0]||null;
        const data={id,slug:id,name,
            avatar:'',
            description:field(createForm,'description').value.trim(),
            active:true};
        const leaderEmail=field(createForm,'leaderEmail')?.value.trim();
        void runMutation(async()=>{
            let leader=null;
            if(leaderEmail)leader=await resolveLeaderEmail(leaderEmail);
            await createTeam(data);
            if(avatarFile&&uploadTeamAvatar){
                try{
                    const uploaded=await uploadAvatar(avatarFile,id);
                    await saveTeam({id,name,avatar:uploaded.url,description:data.description,active:true});
                }catch(error){throw new Error(`Team đã tạo thành công nhưng tải ảnh thất bại: ${error.message||error}`);}
            }
            if(leader){
                try{await changeAccess({uid:leader.uid,role:'team_leader',teamId:id});}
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
