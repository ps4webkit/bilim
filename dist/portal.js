(() => {
  'use strict';
  const api = window.BILIMAI_PORTAL;
  if (!api) return;
  const {state,request,rows,write,refresh,render,esc,btn,heading,empty,modal,close,
    formField,formSelect,notice,group,subject,section,uid,encodePath,canManageGroup,canTeachSubject} = api;
  const me = () => api.session()?.user?.id;
  const person = id => state.people.find(p => p.id === id) || state.students.find(p => p.id === id);
  const roleName = {teacher:'Преподаватели',student:'Студенты',admin:'Администрация'};
  const accountGroups = () => state.profile?.role === 'admin' ? state.groups : state.groups.filter(canManageGroup);
  const staff = () => state.people.filter(p => p.role === 'teacher' || p.role === 'admin');
  const date = value => value ? new Date(value).toLocaleString('ru-RU') : '—';
  const openError = e => notice(e.message || String(e), true);

  function adminView(){
    if(state.profile.role !== 'admin') return empty('Доступно только администрации');
    const tab=state.accountTab, q=state.accountQuery.toLowerCase();
    const listed=state.people.filter(p=>p.role===tab&&
      (!q||[p.full_name,p.login_name,group(p.group_id)?.name,p.position].some(v=>String(v||'').toLowerCase().includes(q))));
    const tabs=Object.entries(roleName).map(([key,label])=>
      `<button class="${tab===key?'active':''}" data-action="account-tab:${key}">${label} (${state.people.filter(p=>p.role===key).length})</button>`).join('');
    return heading('Управление колледжем','Администрирование','Учётные записи, группы и кураторы. Доступно только администраторам.',
      btn('＋ Добавить '+({teacher:'преподавателя',student:'студента',admin:'сотрудника'}[tab]),'account-new','primary')+
      (tab==='student'?btn('Импорт списка','account-import','secondary'):''))+
      `<div class="tabbar">${tabs}</div><div class="card panel"><div class="panel-header"><h2>${roleName[tab]}</h2>
      <input class="cloud-selector cloud-search" id="account-search" value="${esc(state.accountQuery)}" placeholder="Поиск по фамилии, логину или группе"></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>ФИО</th><th>Логин</th><th>${tab==='student'?'Группа':'Должность / категория'}</th><th>Состояние</th><th>Действия</th></tr></thead><tbody>
      ${listed.map(p=>`<tr><td><strong>${esc(p.full_name||'Без имени')}</strong></td><td>${esc(p.login_name||'—')}</td>
      <td>${tab==='student'?esc(group(p.group_id)?.name||'—'):esc(p.position||p.category||'—')}</td>
      <td><span class="cloud-pill ${p.active===false?'draft':''}">${p.active===false?'Отключён':'Активен'}</span></td>
      <td class="cloud-table-actions">${btn('Изменить','account-edit:'+p.id,'secondary sm')}
      ${p.id===me()?'':btn(p.active===false?'Восстановить':'Отключить',p.active===false?'account-enable:'+p.id:'account-disable:'+p.id,'soft sm')}</td></tr>`).join('')||'<tr><td colspan="5">Записей пока нет.</td></tr>'}
      </tbody></table></div></div><p class="tiny muted">Отключение сохраняет историю заданий и оценок. Логины и новые временные пароли показываются только после создания.</p>`;
  }
  function accountsForm(p){
    const role=p?.role||state.accountTab;
    const groups=accountGroups();
    const roleSelect=state.profile.role==='admin'
      ?formSelect('Роль','role',[{id:'teacher',name:'Преподаватель'},{id:'student',name:'Студент'},{id:'admin',name:'Администрация'}],role)
      :'<input type="hidden" name="role" value="student">';
    modal(p?'Изменить учётную запись':'Новая учётная запись',
      `<form id="account-form" class="cloud-form" data-id="${p?.id||''}">
      ${formField('ФИО','full_name',p?.full_name||'','text','required')}
      ${roleSelect}
      <div id="account-group-wrap">${role==='student'?formSelect('Группа','group_id',groups,p?.group_id||''):''}</div>
      ${formField('Логин (email); студенту можно оставить пустым','email',p?.login_name||'','email',role==='student'?'':'required')}
      ${formField(p?'Новый пароль (оставьте пустым, если не меняете)':'Временный пароль (пусто — сгенерировать)','password','','password','autocomplete="new-password" minlength="8"')}
      ${formField('Должность','position',p?.position||'')}
      ${formField('Категория','category',p?.category||'')}
      </form>`,btn('Отмена','close')+'<button class="btn primary" form="account-form">Сохранить</button>');
  }
  function importForm(){
    const groups=accountGroups();
    if(!groups.length){notice('Сначала создайте группу',true);return}
    modal('Импорт студентов',`<form id="import-form" class="cloud-form">
      ${formSelect('Группа','group_id',groups)}
      <label>Список из Excel или таблицы Word<textarea name="list" placeholder="ФИО [Tab] логин (необязательно) [Tab] пароль (необязательно)\nИванов Иван Иванович"></textarea></label>
      <label>Или CSV-файл, сохранённый из Excel<input type="file" name="csv" accept=".csv,.txt,text/csv"></label>
      <p class="tiny muted">До 50 студентов за раз. Можно вставить один столбец ФИО: логины и безопасные временные пароли создаст сервер. Файл .xlsx/.docx сначала откройте и скопируйте таблицу сюда.</p>
      </form>`,btn('Отмена','close')+'<button class="btn primary" form="import-form">Создать учётные записи</button>');
  }
  function parseList(input){
    const lines=input.replace(/^\uFEFF/,'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    return lines.map((line,i)=>{
      let fields=line.includes('\t')?line.split('\t'):line.includes(';')?line.split(';'):line.split(',');
      fields=fields.map(x=>x.trim().replace(/^"(.*)"$/,'$1').replace(/""/g,'"'));
      if(i===0&&/^(фио|ф\.и\.о|full.?name)$/i.test(fields[0]))return null;
      return {full_name:fields[0],email:fields[1]||'',password:fields[2]||''};
    }).filter(p=>p&&p.full_name);
  }
  function credentialsView(created,errors=[]){
    state.credentials=created;
    modal('Учётные записи созданы',`<p>Создано: <strong>${created.length}</strong>. Ошибок: <strong>${errors.length}</strong>.</p>
      ${created.length?`<div class="table-wrap"><table class="table"><thead><tr><th>ФИО</th><th>Логин</th><th>Временный пароль</th></tr></thead><tbody>
      ${created.map(p=>`<tr><td>${esc(p.full_name)}</td><td>${esc(p.email)}</td><td><code>${esc(p.password)}</code></td></tr>`).join('')}</tbody></table></div>`:''}
      ${errors.length?`<div class="cloud-alert">${errors.map(e=>`Строка ${e.row}: ${esc(e.message)}`).join('<br>')}</div>`:''}
      <p class="tiny muted">Сохраните эти данные сейчас и передайте каждому студенту только его логин и пароль. После закрытия пароли не сохраняются в кабинете.</p>`,
      btn('Закрыть','close')+(created.length?btn('Скачать CSV','credentials-export','primary'):''));
  }
  async function manage(payload){return request('/functions/v1/manage-accounts',{method:'POST',body:payload})}
  async function saveAccount(form,v){
    const id=form.dataset.id;
    const role=v.role||'student';
    const result=await manage({action:id?'update':'create',id:id||undefined,role,
      full_name:v.full_name,email:v.email,password:v.password,group_id:role==='student'?v.group_id:null,
      position:v.position,category:v.category});
    await refresh();
    if(!id)credentialsView([result]);
    else if(result.password)credentialsView([{full_name:v.full_name,email:v.email,password:result.password}]);
    else{close();notice('Учётная запись обновлена')}
  }
  async function saveImport(form,v){
    const file=form.elements.csv.files[0];
    const list=(file?await file.text():v.list||'').trim();
    const people=parseList(list);
    if(!people.length||people.length>50)throw new Error('Вставьте от 1 до 50 строк с ФИО');
    const result=await manage({action:'batch',group_id:v.group_id,people});
    await refresh();
    credentialsView(result.created||[],result.errors||[]);
  }
  function exportCredentials(){
    const rows=[['ФИО','Логин','Временный пароль'],...state.credentials.map(x=>[x.full_name,x.email,x.password])];
    const csv='\uFEFF'+rows.map(line=>line.map(x=>'"'+String(x||'').replaceAll('"','""')+'"').join(';')).join('\r\n');
    const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    link.download='bilimai-credentials.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }

  function structureView(){
    const tree=state.tree||{kind:'year',id:''};
    const entity={year:state.years,specialty:state.specialties,group:state.groups,
      subject:state.subjects,section:state.sections}[tree.kind]?.find(x=>x.id===tree.id);
    const years=state.years.map(y=>{
      const groups=state.groups.filter(g=>g.year_id===y.id);
      const names=[...new Set(groups.flatMap(g=>state.subjects.filter(s=>s.group_id===g.id).map(s=>s.name)))];
      return `<details class="cloud-folder" open><summary><span>▦ ${esc(y.label)}</span><span data-tree="year:${y.id}">Выбрать</span></summary>
      ${names.map(name=>`<details class="cloud-folder nested"><summary>▤ ${esc(name)}</summary>
      ${groups.filter(g=>state.subjects.some(s=>s.group_id===g.id&&s.name===name)).map(g=>{
        const s=state.subjects.find(x=>x.group_id===g.id&&x.name===name);
        return `<details class="cloud-folder nested"><summary>▣ ${esc(g.name)}</summary>
          <button class="tree-row" data-tree="group:${g.id}">Группа ${esc(g.name)}</button>
          <button class="tree-row" data-tree="subject:${s.id}">Предмет ${esc(s.name)}</button>
          ${state.sections.filter(x=>x.subject_id===s.id).map(sec=>
            `<button class="tree-row" data-tree="section:${sec.id}">· ${esc(sec.name)}</button>`).join('')}
          </details>`}).join('')}</details>`).join('')}
      ${groups.filter(g=>!state.subjects.some(s=>s.group_id===g.id)).map(g=>
        `<button class="tree-row" data-tree="group:${g.id}">▣ ${esc(g.name)} · нет предметов</button>`).join('')}
      </details>`;
    }).join('');
    const next={year:'group',specialty:'group',group:'subject',subject:'section'};
    const childKind=next[tree.kind],children=childKind==='group'
      ?state.groups.filter(g=>tree.kind==='year'?g.year_id===tree.id:g.specialty_id===tree.id)
      :childKind==='subject'?state.subjects.filter(s=>s.group_id===tree.id)
      :childKind==='section'?state.sections.filter(s=>s.subject_id===tree.id):[];
    const title=entity?.label||entity?.name||'Выберите элемент слева';
    const canEdit=entity&&(state.profile.role==='admin'||tree.kind==='group'
      ?(state.profile.role==='admin'||entity?.owner_id===me())
      :tree.kind==='year'||tree.kind==='specialty'?entity.owner_id===me():true);
    return heading('Организация обучения','Учебная структура',
      'Учебный год → предмет → группа → раздел. Структура открывается по нажатию.',
      btn('＋ Учебный год','new:year','primary')+btn('＋ Специальность','new:specialty'))+
      `<div class="cloud-layout"><aside class="card tree cloud-tree"><div class="tree-title">Навигация</div>
      ${years||empty('Создайте учебный год')}<div class="tree-title" style="margin-top:18px">Специальности</div>
      ${state.specialties.map(sp=>`<button class="tree-row" data-tree="specialty:${sp.id}">◈ ${esc(sp.name)}</button>`).join('')}
      ${btn('＋ Группа','new:group','soft sm')}</aside><div class="card panel">
      <div class="panel-header"><div><span class="badge gray">${esc(({year:'Учебный год',group:'Группа',
        subject:'Предмет',section:'Раздел',specialty:'Специальность'})[tree.kind]||'Структура')}</span>
      <h2 style="margin-top:10px">${esc(title)}</h2></div><div class="actions">${entity&&canEdit?
        btn('Изменить',`edit:${tree.kind}:${tree.id}`,'secondary sm')+
        (['year','group'].includes(tree.kind)?btn('Копировать',`copy:${tree.kind}:${tree.id}`,'soft sm'):'')+
        btn('Удалить',`delete:${tree.kind}:${tree.id}`,'danger sm'):''}</div></div>
      ${childKind?`<div class="panel-header" style="margin-top:24px"><h2>${({group:'Группы',subject:'Предметы',section:'Разделы'})[childKind]}</h2>
        ${btn('＋ Добавить','new:'+childKind,'primary sm')}</div>
        ${children.map(x=>`<div class="cloud-item"><div class="grow" data-tree="${childKind}:${x.id}" style="cursor:pointer">
          <strong>${esc(x.name)}</strong><small>Открыть</small></div>
          ${btn('Изменить',`edit:${childKind}:${x.id}`,'soft sm')}</div>`).join('')||empty('Здесь пока пусто')}`
        :`<div class="cloud-note">Материалов: ${state.materials.filter(x=>x.section_id===tree.id).length} ·
         заданий: ${state.tasks.filter(x=>x.section_id===tree.id).length}</div>
         <div class="actions" style="margin-top:16px">${btn('Добавить теорию','new-material','primary sm')}${btn('Создать задание','new-task','secondary sm')}</div>`}
      </div></div>`;
  }
  async function copyStructure(kind,id){
    const old=kind==='year'?state.years.find(x=>x.id===id):group(id);
    if(!old)return;
    const label=prompt(kind==='year'?'Название нового учебного года':'Название новой группы',
      kind==='year'?old.label.replace(/\d{4}/g,x=>String(Number(x)+1)):old.name);
    if(!label?.trim())return;
    if(kind==='year'){
      const year=(await write('academic_years','POST',{label:label.trim(),owner_id:me()}))[0];
      for(const g of state.groups.filter(x=>x.year_id===id))await duplicateGroup(g,year.id,g.name);
      state.tree={kind:'year',id:year.id};
    }else{
      const g=await duplicateGroup(old,old.year_id,label.trim());
      state.tree={kind:'group',id:g.id};
    }
    await refresh();notice('Скопированы группы, предметы и разделы. Студенты и результаты не копировались.');
  }
  async function duplicateGroup(g,yearId,name){
    const next=(await write('groups','POST',{name,year_id:yearId,specialty_id:g.specialty_id,
      owner_id:me(),curator_id:g.curator_id||null,sort_order:state.groups.length}))[0];
    for(const oldSubject of state.subjects.filter(s=>s.group_id===g.id)){
      const subjectCopy=(await write('subjects','POST',{name:oldSubject.name,group_id:next.id,
        created_by:me(),sort_order:oldSubject.sort_order||0}))[0];
      const teachers=state.subjectTeachers.filter(st=>st.subject_id===oldSubject.id).map(st=>st.teacher_id);
      for(const teacherId of teachers.length?teachers:[me()])
        await write('subject_teachers','POST',{subject_id:subjectCopy.id,teacher_id:teacherId});
      for(const sec of state.sections.filter(s=>s.subject_id===oldSubject.id))
        await write('sections','POST',{name:sec.name,subject_id:subjectCopy.id,sort_order:sec.sort_order||0});
    }
    return next;
  }

  function announcements(){
    const messages=state.messages.filter(m=>m.is_announcement&&m.recipient_id===me()).slice(0,3);
    return messages.map(m=>`<div class="cloud-announcement"><strong>Сообщение администрации</strong>
      <span>${esc(person(m.sender_id)?.full_name||'Администрация')} · ${date(m.created_at)}</span>
      <p>${esc(m.body)}</p></div>`).join('');
  }
  function contacts(){
    return state.people.filter(p => {
      if(p.id===me()||p.active===false)return false;
      if(p.role!=='student'||state.profile.role==='admin')return true;
      const g=group(p.group_id);
      return !!g&&(canManageGroup(g)||state.subjects.some(s=>s.group_id===g.id));
    });
  }
function chatView(compact=false){
 const chatWarning=state.syncWarnings.find(x=>x.startsWith('Чат не загружен:'));
 if(chatWarning)return `<div class="cloud-alert chat-warning"><strong>Сообщения пока недоступны.</strong><p>${esc(chatWarning)}</p>${btn('Проверить снова','refresh','secondary sm')}</div>`;
 const people=contacts();const ids=new Set([...people.map(p=>p.id),...state.messages.map(m=>m.sender_id===me()?m.recipient_id:m.sender_id)]);
 const ordered=[...ids].filter(id=>id&&id!==me()).map(id=>{
   const p=person(id)||{id,full_name:'Сотрудник'};
   const thread=state.messages.filter(m=>(m.sender_id===me()&&m.recipient_id===id)||(m.sender_id===id&&m.recipient_id===me()));
   return {p,thread,last:thread[0]?.created_at||'',unread:thread.filter(m=>m.recipient_id===me()&&!m.read_at).length};
 }).sort((a,b)=>b.last.localeCompare(a.last));
 const target=ordered.find(x=>x.p.id===state.chatTo)||ordered[0];
 const history=[...(target?.thread||[])].sort((a,b)=>a.created_at.localeCompare(b.created_at));
 return `<div class="messenger ${compact?'compact':''}"><aside class="messenger-contacts"><div class="messenger-label">Переписка ${btn('＋','compose','soft sm')}</div>
 ${ordered.map(x=>`<button class="messenger-contact ${target?.p.id===x.p.id?'selected':''}" data-action="chat-to:${x.p.id}">
 ${avatar(x.p.full_name)}<span><strong>${esc(x.p.full_name||'Сотрудник')}</strong><small>${esc(x.thread[0]?.body||x.thread[0]?.file_name||'Начать переписку')}</small></span>${x.unread?`<b>${x.unread}</b>`:''}</button>`).join('')||'<p class="muted">Пока нет адресатов.</p>'}</aside>
 <section class="messenger-conversation">${target?`<header><strong>${esc(target.p.full_name||'Сотрудник')}</strong><small>${esc(target.p.role==='student'?group(target.p.group_id)?.name||'Студент':target.p.position||'Преподаватель')}</small></header>
 <div class="messenger-history" id="messenger-history">${history.map(m=>`<div class="messenger-bubble ${m.sender_id===me()?'mine':'theirs'} ${m.is_announcement?'priority':''}">
 ${m.is_announcement?'<strong>📣 Важное сообщение администрации</strong>':''}<p>${esc(m.body||'')}</p>
 ${m.file_path?btn('📎 '+esc(m.file_name||'Документ'),'message-file:'+m.id,'soft sm'):''}
 <small>${date(m.created_at)}${m.sender_id===me()?(m.read_at?' · Прочитано':' · Отправлено'):''}</small></div>`).join('')||'<p class="messenger-empty">Начните переписку с этим сотрудником.</p>'}</div>
 <form class="messenger-compose" id="chat-form" data-recipient="${esc(target.p.id)}"><textarea name="body" rows="2" maxlength="4000" placeholder="Напишите сообщение..." aria-label="Сообщение"></textarea><label class="messenger-attach" title="Прикрепить файл">📎<input type="file" name="file"></label><button class="btn primary" type="button" data-action="chat-send">Отправить</button></form>`:'<div class="messenger-empty">Выберите адресата.</div>'}</section></div>`;
}
function chatWidget(){
 const unread=state.messages.filter(m=>m.recipient_id===me()&&!m.read_at).length;
 return `<div class="cloud-chat-widget">${state.chatOpen?`<div class="cloud-chat-pane"><div class="cloud-chat-head"><strong>Чат ${unread?'('+unread+')':''}</strong>${btn('Свернуть','chat-toggle','soft sm')}</div>${chatView(true)}<div class="cloud-chat-foot">${btn('Открыть все','view:inbox','secondary sm')}</div></div>`:
 `<button class="cloud-chat-button" data-action="chat-toggle">✉ <span>Чат</span> ${unread?'<b>'+unread+'</b>':''}</button>`}</div>`;
}
function inboxView(){return heading('Общение','Сообщения','Диалоги с преподавателями, студентами и администрацией.',btn('＋ Написать','compose','primary')+btn('Обновить','refresh'))+announcements()+chatView();}
async function sendChat(form){
 const recipient=form.dataset.recipient,body=form.elements.body.value.trim(),file=form.elements.file.files[0];
 if(!recipient||(!body&&!file))throw new Error('Напишите сообщение или прикрепите файл');
 let filePath=null,fileName=null;
 if(file){if(file.size>10*1024*1024)throw new Error('Файл должен быть меньше 10 МБ');
  fileName=file.name.slice(0,120);filePath=me()+'/'+uid()+'/'+fileName.replace(/[^\w.\-а-яА-ЯёЁ]/g,'_');
  await request('/storage/v1/object/portal-chat-files/'+encodePath(filePath),{method:'POST',body:file,headers:{'Content-Type':file.type||'application/octet-stream'}});
 }
 await request('/rest/v1/portal_messages',{method:'POST',body:{sender_id:me(),recipient_id:recipient,subject_id:null,body,file_path:filePath,file_name:fileName},headers:{Prefer:'return=representation'}});
 state.chatTo=recipient;await refresh();notice('Сообщение отправлено');
}
  function compose(){
    const people=contacts();
    if(!people.length){notice('Пока нет доступных адресатов',true);return}
    modal('Новое сообщение',`<form id="message-form" class="cloud-form">
      <label>Адресаты <input id="recipient-search" placeholder="Поиск по фамилии"></label>
      <div class="cloud-recipients" id="recipient-list">${people.map(p=>`<label><input type="checkbox" name="recipient" value="${esc(p.id)}">
      ${esc(p.full_name||p.login_name)} <small>${esc(p.role==='student'?group(p.group_id)?.name||'Студент':p.position||'Преподаватель')}</small></label>`).join('')}</div>
      ${state.profile.role==='admin'?'<label class="cloud-inline"><input type="checkbox" name="announcement" value="yes"> Важное сообщение администрации</label>':''}
      <label>Предмет (если сообщение по уроку)<select name="subject_id"><option value="">Без предмета</option>
        ${state.subjects.map(s=>`<option value="${esc(s.id)}">${esc(s.name)} · ${esc(group(s.group_id)?.name||'')}</option>`).join('')}</select></label>
      <label>Текст сообщения<textarea name="body" maxlength="4000" placeholder="Напишите сообщение..."></textarea></label>
      <label>Документ (необязательно, до 10 МБ)<input type="file" name="file"></label></form>`,
      btn('Отмена','close')+'<button class="btn primary" type="button" data-action="message-send">Отправить выбранным</button>');
  }
  async function saveMessage(form,v){
    const recipients=[...form.querySelectorAll('[name="recipient"]:checked')].map(x=>x.value);
    if(!recipients.length)throw new Error('Отметьте хотя бы одного адресата');
    const file=form.elements.file.files[0];
    let filePath=null,fileName=null;
    if(file){
      if(file.size>10*1024*1024)throw new Error('Документ должен быть меньше 10 МБ');
      fileName=file.name.slice(0,120);
      filePath=me()+'/'+uid()+'/'+fileName.replace(/[^\w.\-а-яА-ЯёЁ]/g,'_');
      await request('/storage/v1/object/portal-chat-files/'+encodePath(filePath),{
        method:'POST',body:file,headers:{'Content-Type':file.type||'application/octet-stream'}});
    }
    const messages=recipients.map(recipient_id=>({sender_id:me(),recipient_id,
      subject_id:v.subject_id||null,body:v.body?.trim()||'',file_path:filePath,file_name:fileName,
      is_announcement:v.announcement==='yes'}));
    if(!messages[0].body&&!filePath)throw new Error('Напишите текст или прикрепите документ');
    await request('/rest/v1/portal_messages',{method:'POST',body:messages,headers:{Prefer:'return=representation'}});
    close();await refresh();notice('Сообщение отправлено '+recipients.length+' адресатам');
  }
  async function showMessage(id){
    const m=state.messages.find(x=>x.id===id);if(!m)return;
    if(m.recipient_id===me()&&!m.read_at){
      await write('portal_messages','PATCH',{read_at:new Date().toISOString()},id);
      m.read_at=new Date().toISOString();
    }
    modal('Сообщение',`<p class="tiny muted">${esc(person(m.sender_id)?.full_name||'')} → ${esc(person(m.recipient_id)?.full_name||'')} · ${date(m.created_at)}</p>
      ${m.is_announcement?'<strong class="cloud-priority">Важное сообщение администрации</strong>':''}
      <p class="cloud-text">${esc(m.body)}</p>${m.file_path?btn('Открыть документ','message-file:'+id,'soft sm'):''}`,
      btn('Закрыть','close')+btn('Ответить','reply:'+(m.sender_id===me()?m.recipient_id:m.sender_id),'primary'));
  }
  async function openFile(id){
    const m=state.messages.find(x=>x.id===id);if(!m?.file_path)return;
    const r=await request('/storage/v1/object/sign/portal-chat-files/'+encodePath(m.file_path),
      {method:'POST',body:{expiresIn:90}});
    window.open((window.BILIMAI_CONFIG?.url||'')+(r.signedURL||r.signedUrl||''),'_blank','noopener');
  }
  function videoEmbed(source){
    if(!source)return '';
    try{
      const u=new URL(source),host=u.hostname.replace(/^www\./,'');
      const id=host==='youtu.be'?u.pathname.slice(1):
        ['youtube.com','m.youtube.com'].includes(host)?u.searchParams.get('v')||u.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1]:null;
      if(id&&/^[\w-]{11}$/.test(id))
        return `<div class="cloud-video"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="Учебное видео" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`;
    }catch{}
    return '';
  }
  function aiForm(){
    const allowed=state.sections.filter(sec=>canTeachSubject(subject(sec.subject_id)));
    if(!allowed.length){notice('Администратор должен назначить вас преподавателем предмета в Учебной структуре.',true);return}
    modal('Создать задание с DeepSeek',
      `<p class="cloud-note">ИИ подготовит черновик. Перед публикацией проверьте формулировки и правильные ответы.</p>
      <form id="ai-form" class="cloud-form">
      ${formSelect('Раздел (предмет / группа)','section_id',allowed.map(sec=>({
        id:sec.id,name:(subject(sec.subject_id)?.name||'')+' / '+
          (group(subject(sec.subject_id)?.group_id)?.name||'')+' / '+sec.name
      })),state.tree?.kind==='section'?state.tree.id:'')}
      ${formField('Тема и требования','topic','','text','required placeholder="Например: 5 вопросов по устройству силового трансформатора"')}
      <div class="two"><label>Вид задания<select name="kind">
        <option value="quiz">Тест</option><option value="text">Развёрнутый ответ</option>
        <option value="checklist">Практический чек-лист</option></select></label>
      ${formField('Количество вопросов / пунктов','count',5,'number','min="2" max="10"')}</div></form>`,
      btn('Отмена','close')+'<button class="btn primary" form="ai-form">Подготовить черновик</button>');
  }
  async function generate(form,v){
    const result=await request('/functions/v1/generate-assignment',{method:'POST',
      body:{section_id:v.section_id,topic:v.topic.trim(),kind:v.kind,count:Number(v.count)}});
    const draft=result?.draft;
    if(!draft||!draft.section_id)throw new Error('Не удалось подготовить черновик');
    close();
    api.taskForm({id:'',section_id:draft.section_id,title:draft.title,kind:draft.kind,
      instruction:draft.instruction||'',items:draft.items||[],
      generated_questions:draft.questions||[],status:'draft'});
    notice('Черновик готов. Проверьте ответы и выберите «Опубликовать», когда он подойдёт.');
  }
  async function poll(){
    if(!api.session()||document.hidden||state.modal||document.activeElement?.matches('input,textarea,select'))return;
    try{
      const updated=await rows('portal_messages',{select:'id,sender_id,recipient_id,subject_id,body,file_path,file_name,is_announcement,read_at,created_at',order:'created_at.desc',limit:'300'});
      if(JSON.stringify(updated)!==JSON.stringify(state.messages)){
        const old=state.messages.filter(x=>x.recipient_id===me()&&!x.read_at).length;
        state.messages=updated;render();
        const count=updated.filter(x=>x.recipient_id===me()&&!x.read_at).length;
        if(count>old)notice('Новое сообщение: '+(count-old));
      }
    }catch{}
  }
  setInterval(poll,30000);

  async function submitMessageForm(form,kind){
    if(!form||form.dataset.sending==='1')return;
    const button=kind==='chat'?form.querySelector('[data-action="chat-send"]'):
      document.querySelector('[data-action="message-send"]');
    const label=button?.textContent;
    form.dataset.sending='1';
    form.querySelector('.chat-submit-error')?.remove();
    if(button){button.disabled=true;button.textContent='Отправляем…'}
    try{
      if(kind==='chat')await sendChat(form);
      else await saveMessage(form,Object.fromEntries(new FormData(form)));
    }catch(error){
      let alert=form.querySelector('.chat-submit-error');
      if(!alert){alert=document.createElement('p');alert.className='cloud-alert chat-submit-error';form.prepend(alert)}
      alert.textContent='Сообщение не отправлено: '+(error?.message||String(error));
    }finally{
      delete form.dataset.sending;
      if(button?.isConnected){button.disabled=false;button.textContent=label}
    }
  }

  window.portalExt={
    view:key=>key==='admin'?adminView():key==='inbox'?inboxView():key==='structure'?structureView():null,
    chatWidget,videoEmbed,announcements,credentialsView,
    perform(action,trigger){
      const [op,arg,id]=action.split(':');
      if(op==='ai'){aiForm();return true}
      if(op==='chat-send'){submitMessageForm(trigger?.closest('form'),'chat');return true}
      if(op==='message-send'){submitMessageForm(document.getElementById('message-form'),'message');return true}
      if(op==='chat-toggle'){state.chatOpen=!state.chatOpen;render();return true}if(op==='chat-to'){state.chatTo=arg;render();Promise.all(state.messages.filter(m=>m.sender_id===arg&&m.recipient_id===me()&&!m.read_at).map(m=>write('portal_messages','PATCH',{read_at:new Date().toISOString()},m.id))).then(refresh).catch(openError);return true}
      if(op==='account-tab'){state.accountTab=arg;state.accountQuery='';render();return true}
      if(op==='account-new'){accountsForm();return true}
      if(op==='account-edit'){accountsForm(person(arg));return true}
      if(op==='account-import'){importForm();return true}
      if(op==='credentials-export'){exportCredentials();return true}
      if(op==='account-disable'||op==='account-enable'){
        const target=person(arg);
        if(!target)return true;
        if(op==='account-disable'&&!confirm('Отключить вход для «'+target.full_name+'»? Результаты сохранятся.'))return true;
        manage({action:op==='account-disable'?'disable':'enable',id:arg})
          .then(refresh).then(()=>notice('Состояние учётной записи обновлено')).catch(openError);return true;
      }
      if(op==='copy'){copyStructure(arg,id).catch(openError);return true}
      if(op==='compose'){compose();return true}
      if(op==='reply'){compose();const box=document.querySelector('[name="recipient"][value="'+arg+'"]');if(box)box.checked=true;return true}
      if(op==='message'){showMessage(arg).catch(openError);return true}
      if(op==='message-file'){openFile(arg).catch(openError);return true}
      return false;
    }
  };
  window.addEventListener('input',e=>{
    if(e.target.id==='account-search'){state.accountQuery=e.target.value;
      const caret=e.target.selectionStart;render();
      const field=document.getElementById('account-search');field?.focus();field?.setSelectionRange(caret,caret)}
    if(e.target.id==='recipient-search'){
      const q=e.target.value.toLowerCase();
      document.querySelectorAll('#recipient-list label').forEach(x=>x.hidden=!x.textContent.toLowerCase().includes(q));
    }
  });
  window.addEventListener('change',e=>{
    if(e.target.name==='role'&&e.target.closest('#account-form')){
      const wrap=document.getElementById('account-group-wrap');
      wrap.innerHTML=e.target.value==='student'?formSelect('Группа','group_id',accountGroups()):'';
      e.target.form.elements.email.required=e.target.value!=='student';
    }
  });
  window.addEventListener('submit',async e=>{
    const form=e.target;if(!['account-form','import-form','message-form','ai-form','chat-form'].includes(form.id))return;
    e.preventDefault();
    if(form.id==='chat-form'||form.id==='message-form'){
      await submitMessageForm(form,form.id==='chat-form'?'chat':'message');return;
    }
    const v=Object.fromEntries(new FormData(form));
    const button=document.querySelector('[form="'+form.id+'"]');if(button)button.disabled=true;
    try{
      if(form.id==='account-form')await saveAccount(form,v);
      if(form.id==='import-form')await saveImport(form,v);
      if(form.id==='ai-form')await generate(form,v);
    }catch(error){
      openError(error);
      if(button)button.disabled=false;
    }
  });
})();

