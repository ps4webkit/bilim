(() => {
'use strict';
const config=window.BILIMAI_CONFIG||{};
const url=(config.url||'').replace(/\/$/,'');
const key=config.publishableKey||'';
const el=document.getElementById('app');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID();
const dates=v=>v?new Date(v).toLocaleString('ru-RU',{day:'numeric',month:'short',year:'numeric'}):'—';
const dateTime=v=>v?new Date(v).toLocaleString('ru-RU'):'—';
const initials=v=>String(v||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
const safeUrl=v=>{try{let u=new URL(v);return ['https:','http:'].includes(u.protocol)?u.href:'#'}catch{return '#'}};
const nav=[['dashboard','Обзор','▦'],['structure','Учебная структура','▤'],['materials','Теория и материалы','▧'],['tasks','Задания','☷'],['students','Студенты','♙'],['analytics','Аналитика','◫'],['inbox','Сообщения','✉'],['admin','Администрирование','⚑'],['settings','Настройки','⚙']];
const models={year:'academic_years',specialty:'specialties',group:'groups',subject:'subjects',section:'sections',material:'materials',task:'tasks'};
let session=JSON.parse(localStorage.getItem('bilimai_cloud_session')||'null');
let state={view:'dashboard',profile:null,years:[],specialties:[],groups:[],subjects:[],subjectTeachers:[],materials:[],tasks:[],sections:[],questions:[],keys:[],students:[],people:[],photoUrls:{},messages:[],submissions:[],tree:null,modal:null,theme:localStorage.getItem('bilimai_cloud_theme')||'light',busy:false,authTab:'login',msg:'',error:'',syncWarnings:[],groupFilter:'',trendGroup:'',taskFilter:'all',avatarUrl:'',pendingRole:false,accountTab:'teacher',accountQuery:'',chatOpen:false,chatRecipient:'',profileMenu:false,credentials:[]};
function saveSession(s){session=s;if(s)localStorage.setItem('bilimai_cloud_session',JSON.stringify(s));else localStorage.removeItem('bilimai_cloud_session')}
async function request(path,{method='GET',body,auth=true,headers={}}={}){
  if(auth)await ensureSession();
  let h={'apikey':key,...headers};if(auth&&session?.access_token)h.Authorization='Bearer '+session.access_token;
  let payload=body;if(body!==undefined&&!(body instanceof Blob)&&!(body instanceof File)){h['Content-Type']='application/json';payload=JSON.stringify(body)}
  const response=await fetch(url+path,{method,headers:h,body:payload});
  const data=await response.text();let result;try{result=data?JSON.parse(data):null}catch{result=data}
  if(!response.ok){
    let message=result?.message||result?.error_description||result?.msg||result?.error||('Ошибка '+response.status);
    if(/row.level security policy|permission denied for table/i.test(message))
      message+=' — проверьте роль и выполните supabase/007_admin_and_chat_repair.sql в SQL Editor.';
    if(path.includes('/portal_messages')&&/not found|schema cache|does not exist/i.test(message))
      message+=' — обновите правила чата файлом 007_admin_and_chat_repair.sql.';
    throw new Error(message);
  }
  return result;
}
async function ensureSession(){if(!session)throw new Error('Войдите в кабинет');if(Date.now()<session.expires_at-90000)return;
  try{const s=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token},auth:false});saveSession({...s,expires_at:Date.now()+s.expires_in*1000})}
  catch(e){saveSession(null);render();throw new Error('Сеанс истёк. Войдите снова.')}
}
async function rows(table,params={}){const q=new URLSearchParams(params);return request('/rest/v1/'+table+'?'+q.toString())}
async function write(table,method,obj,id){return request('/rest/v1/'+table+(id?'?id=eq.'+encodeURIComponent(id):''),{method,body:obj,headers:{Prefer:'return=representation'}})}
async function erase(table,id){return request('/rest/v1/'+table+'?id=eq.'+encodeURIComponent(id),{method:'DELETE'})}
const group=id=>state.groups.find(x=>x.id===id);
const subject=id=>state.subjects.find(x=>x.id===id);
const section=id=>state.sections.find(x=>x.id===id);
const task=id=>state.tasks.find(x=>x.id===id);
const material=id=>state.materials.find(x=>x.id===id);
const student=id=>state.students.find(x=>x.id===id);
const subOfTask=t=>subject(section(t?.section_id)?.subject_id);
const groupOfTask=t=>group(subOfTask(t)?.group_id);
const canManageGroup=g=>g?.owner_id===session?.user?.id||g?.curator_id===session?.user?.id||state.profile?.role==='admin';
const canTeachSubject=s=>!!s&&!!session&&(state.profile?.role==='admin'||group(s.group_id)?.owner_id===session.user.id||
  state.subjectTeachers.some(st=>st.subject_id===s.id&&st.teacher_id===session.user.id));
const writableSections=()=>state.sections.filter(sec=>canTeachSubject(subject(sec.subject_id)));
const assignmentHint='Администратор должен назначить вас преподавателем этого предмета: Учебная структура → предмет → Изменить → Преподаватель.';
const avatar=(name,img)=>img?`<img class="avatar" src="${esc(img)}" alt="">`:`<span class="avatar">${esc(initials(name))}</span>`;
function notice(message,bad=false){state.msg=message;state.error=bad?message:'';document.querySelector('.toast')?.remove();const n=document.createElement('div');n.className='toast';n.textContent=message;document.body.append(n);setTimeout(()=>n.remove(),4500)}
function btn(label,act,cls='secondary',extra=''){return `<button class="btn ${cls}" type="button" data-action="${esc(act)}" ${extra}>${label}</button>`}
function heading(ey,title,sub,actions=''){return `<div class="heading"><div><p class="eyebrow">${ey}</p><h1 class="page-title">${title}</h1><p class="sub">${sub}</p></div><div class="actions">${actions}</div></div>`}
function empty(msg){return `<div class="empty"><strong>${esc(msg)}</strong><span>Используйте кнопку добавления, чтобы начать.</span></div>`}
function modal(title,body,footer){state.modal={title,body,footer};render()}
function close(){state.modal=null;render()}
function formField(label,name,value='',type='text',opts=''){return `<label>${label}<input name="${esc(name)}" type="${type}" value="${esc(value)}" ${opts}></label>`}
function formSelect(label,name,items,selected=''){return `<label>${label}<select name="${name}" required>${items.map(x=>`<option value="${esc(x.id)}" ${x.id===selected?'selected':''}>${esc(x.name||x.label)}</option>`).join('')}</select></label>`}
function authView(){const signup=state.authTab==='register';return `<div class="auth-screen"><div class="auth-left"><div class="brand"><img class="college-logo" src="college-logo.webp" alt="Герб Федоровского сельскохозяйственного колледжа"><div><strong>КГКП «Федоровский сельскохозяйственный колледж»</strong><small>Платформа для образования · BilimAI College</small></div></div><div><p class="eyebrow" style="color:#8fb3ff">КАБИНЕТ КОЛЛЕДЖА</p><h1>Обучение в одном пространстве.</h1><p>Учебные группы, задания и результаты студентов связаны с общей базой.</p></div><small>BilimAI College · облачная версия</small></div><div class="auth-right"><div class="auth-box"><p class="eyebrow">ВХОД В КАБИНЕТ</p><h2>${signup?'Создать аккаунт':'С возвращением'}</h2><p>${signup?'После регистрации администратор колледжа назначит роль преподавателя.':'Используйте учётную запись колледжа из Supabase.'}</p>${state.error?`<div class="cloud-alert">${esc(state.error)}</div>`:''}<form id="cloud-auth" class="cloud-form">${signup?formField('ФИО','full_name','','text','required'):''}${formField('Электронная почта','email','','email','required autocomplete="username"')}${formField('Пароль','password','','password','required minlength="6" autocomplete="'+(signup?'new-password':'current-password')+'"')}<button class="btn primary" type="submit" ${state.busy?'disabled':''}>${state.busy?'Подождите...':signup?'Зарегистрироваться':'Войти'}</button></form><div style="margin-top:18px">${btn(signup?'Уже есть аккаунт? Войти':'Создать аккаунт','auth-tab','soft sm')}</div><p class="cloud-login-note">Учётные записи преподавателей и администрации выдаёт колледж. Демонстрация прежнего интерфейса доступна <a href="demo.html" style="color:#285bda;text-decoration:underline">по этой ссылке</a>.</p></div></div></div>`}
function shell(){
 const p=state.profile,admin=p.role==='admin';
 const visible=nav.filter(n=>n[0]!=='admin'||admin);
 const top=visible.filter(n=>['dashboard','structure','materials','tasks'].includes(n[0]));
 const bottom=visible.filter(n=>!top.includes(n));
 const view=window.portalExt?.view(state.view)??({dashboard,structure,materials,tasks,students,analytics,settings})[state.view]?.()??'';
 const extras=state.view==='dashboard'?(window.portalExt?.announcements()||''):'';
 const unread=state.messages.filter(m=>m.recipient_id===session.user.id&&!m.read_at).length;
 return `<div class="shell ${state.theme==='dark'?'theme-dark':''}"><aside class="sidebar"><div class="brand"><img class="college-logo" src="college-logo.webp" alt="Герб колледжа"><div><strong>КГКП «Федоровский сельскохозяйственный колледж»</strong><small>Платформа для образования</small></div></div><nav><div class="nav-label">Рабочее пространство</div>${top.map(navItem).join('')}<div class="nav-label">Управление</div>${bottom.map(navItem).join('')}</nav><div class="sidebar-bottom"><div class="profile-mini" data-action="profile-menu" role="button" tabindex="0">${avatar(p.full_name,state.avatarUrl)}<div><strong>${esc(p.full_name||'Преподаватель')}</strong><small>${admin?'Администратор':'Преподаватель'} · Профиль</small></div></div></div></aside><div class="main"><header class="topbar"><div class="crumb">Кабинет ${admin?'администратора':'преподавателя'} &nbsp;/&nbsp; <b>${esc(nav.find(n=>n[0]===state.view)?.[1])}</b></div><div class="top-actions"><button class="icon-btn" data-action="view:inbox" title="Сообщения">✉${unread?`<span class="cloud-unread">${unread}</span>`:''}</button><button class="icon-btn" data-action="theme" title="Сменить тему">${state.theme==='dark'?'☀':'☾'}</button><button class="cloud-profile-trigger" data-action="profile-menu" title="Профиль">${avatar(p.full_name,state.avatarUrl)}</button>${state.profileMenu?`<div class="cloud-profile-menu">${btn('Настройки','view:settings','soft sm')}${btn('Выйти','logout','secondary sm')}</div>`:''}</div></header><main class="content">${state.syncWarnings.map(x=>`<div class="cloud-alert">${esc(x)}</div>`).join('')}${extras}${view}</main></div></div>${window.portalExt?.chatWidget()||''}${state.modal?`<div class="modal-backdrop" id="overlay"><div class="modal cloud-modal" role="dialog" aria-modal="true"><div class="modal-head"><h2>${esc(state.modal.title)}</h2><button class="close" data-action="close">×</button></div><div class="modal-body">${state.modal.body}</div><div class="modal-foot">${state.modal.footer||btn('Закрыть','close')}</div></div></div>`:''}`;
}
function navItem(n){return `<button class="nav-btn ${state.view===n[0]?'active':''}" data-view="${n[0]}"><span class="nav-icon">${n[2]}</span>${n[1]}</button>`}
function render(){document.title='Федоровский сельскохозяйственный колледж · BilimAI College';if(!url||!key){el.innerHTML=`<div class="auth-screen"><div class="auth-left"><div class="brand"><img class="college-logo" src="college-logo.webp" alt="Герб Федоровского сельскохозяйственного колледжа"><strong>BilimAI College</strong></div><h1>Подключение к Supabase</h1><small>Настройка общего кабинета</small></div><div class="auth-right"><div class="auth-box"><h2>Нужны параметры проекта</h2><p>Добавьте Project URL и publishable key в файл config.js, затем обновите страницу.</p><a class="btn secondary" href="demo.html">Открыть прежнее демо</a></div></div></div>`;return}if(!session){el.innerHTML=authView();return}if(!state.profile){el.innerHTML=state.pendingRole?`<div class="auth-screen"><div class="auth-left"><h1>Доступ ожидает подтверждения</h1></div><div class="auth-right"><div class="auth-box"><h2>Роль преподавателя ещё не назначена</h2><p>Попросите администратора проверить роль teacher в таблице profiles.</p>${btn('Проверить снова','refresh','primary')}${btn('Выйти','logout')}</div></div></div>`:'<div class="cloud-loader">Загружаем кабинет...</div>';return}el.innerHTML=shell()}
async function refresh(){if(!session)return;state.busy=true;render();try{
  state.syncWarnings=[];
  const uid=session.user.id;
  let profiles;try{profiles=await rows('profiles',{select:'id,full_name,role,group_id,avatar_path,subjects_text,login_name,category,phone,position,active',id:'eq.'+uid})}catch(e){if(!/column|schema cache/i.test(e.message))throw e;profiles=await rows('profiles',{select:'id,full_name,role,group_id,avatar_path,subjects_text,login_name',id:'eq.'+uid})}
  if(!profiles.length)throw new Error('Профиль не найден. Попросите администратора проверить таблицу profiles.');
  state.profile=profiles[0];
  if(state.profile.active===false)throw new Error('Учётная запись деактивирована администратором');if(!['teacher','admin'].includes(state.profile.role)){state.pendingRole=true;state.profile=null;return}state.pendingRole=false;
  const [years,specialties,groups,subjects,sections,materials,tasks,questions,keys,students,submissions]=await Promise.all([
    rows('academic_years',{select:'id,label,owner_id',order:'created_at.desc'}),
    rows('specialties',{select:'id,code,name,owner_id'}),
    rows('groups',{select:'id,name,year_id,specialty_id,owner_id,curator_id,sort_order',order:'sort_order.asc'}).catch(e=>/column|schema cache/i.test(e.message)?rows('groups',{select:'id,name,year_id,specialty_id,owner_id,sort_order',order:'sort_order.asc'}):Promise.reject(e)),
    rows('subjects',{select:'id,name,group_id,created_by,sort_order',order:'sort_order.asc'}),
    rows('sections',{select:'id,name,subject_id,sort_order',order:'sort_order.asc'}),
    rows('materials',{select:'id,title,body,source_url,file_path,section_id,created_by,created_at',order:'created_at.desc'}),
    rows('tasks',{select:'id,title,kind,instruction,items,status,due_at,section_id,created_at,created_by',order:'created_at.desc'}),
    rows('task_questions',{select:'id,task_id,position,prompt,options',order:'position.asc'}),
     rows('task_answer_keys',{select:'question_id,correct_index,answer_json'})
       .catch(e=>/column|schema cache/i.test(e.message)?rows('task_answer_keys',{select:'question_id,correct_index'}):Promise.reject(e)),
    rows('profiles',{select:'id,full_name,role,group_id,login_name,avatar_path',role:'eq.student'}),
    rows('submissions',{select:'id,task_id,student_id,answers,score,graded,started_at,submitted_at',order:'submitted_at.desc'})
  ]);
  Object.assign(state,{years,specialties,groups,subjects,sections,materials,tasks,questions,keys,students,submissions});
  try{state.people=await rows('profiles',{select:'id,full_name,role,group_id,login_name,avatar_path,category,phone,position,active',order:'full_name.asc'})}catch(e){state.people=students;state.syncWarnings.push('Справочник сотрудников недоступен: '+e.message)}
  try{state.subjectTeachers=await rows('subject_teachers',{select:'subject_id,teacher_id'})}catch(e){state.subjectTeachers=[];state.syncWarnings.push('Назначения преподавателей недоступны: '+e.message)}
  try{state.messages=await rows('portal_messages',{select:'id,sender_id,recipient_id,subject_id,body,file_path,file_name,is_announcement,read_at,created_at',order:'created_at.desc',limit:'300'})}catch(e){state.messages=[];state.syncWarnings.push('Чат не загружен: '+e.message)}
  if(!state.tree||!getEntity(state.tree.kind,state.tree.id))state.tree={kind:'year',id:years[0]?.id||''};
  if(state.profile.avatar_path){try{const r=await request('/storage/v1/object/sign/teacher-avatars/'+encodePath(state.profile.avatar_path),{method:'POST',body:{expiresIn:3600}});state.avatarUrl=url+(r.signedURL||r.signedUrl||'')}catch{state.avatarUrl=''}}
  await Promise.allSettled(students.filter(p=>p.avatar_path&&!state.photoUrls[p.id+':'+p.avatar_path]).map(async p=>{const r=await request('/storage/v1/object/sign/student-photos/'+encodePath(p.avatar_path),{method:'POST',body:{expiresIn:3600}});state.photoUrls[p.id+':'+p.avatar_path]=url+(r.signedURL||r.signedUrl||'')}));
  state.error='';
 }catch(e){state.error=e.message;notice(e.message,true)}finally{state.busy=false;render()}}
function getEntity(kind,id){return ({year:state.years,specialty:state.specialties,group:state.groups,subject:state.subjects,section:state.sections})[kind]?.find(x=>x.id===id)}
function encodePath(p){return p.split('/').map(encodeURIComponent).join('/')}
function sectionGroup(sec){return group(subject(section(sec)?.subject_id)?.group_id)}
function dashboard(){let pub=state.tasks.filter(x=>x.status==='published'),graded=state.submissions.filter(x=>x.graded);let avg=graded.length?Math.round(graded.reduce((a,x)=>a+x.score,0)/graded.length):0;return heading('Главная / сегодня','Добрый день, '+esc((state.profile.full_name||'Преподаватель').split(' ')[0])+'!','Материалы и результаты всех ваших предметов.',btn('＋ Создать задание','new-task','primary')+btn('Обновить','refresh'))+`<div class="grid stats"><div class="card stat"><span class="stat-icon">▤</span><span class="label">Учебные группы</span><strong>${state.groups.length}</strong><small>${state.years.length} учебных лет</small></div><div class="card stat"><span class="stat-icon">♙</span><span class="label">Студенты</span><strong>${state.students.length}</strong><small>В доступных группах</small></div><div class="card stat"><span class="stat-icon">☷</span><span class="label">Задания</span><strong>${pub.length}</strong><small>${state.tasks.filter(t=>t.status==='draft').length} черновиков</small></div><div class="card stat"><span class="stat-icon">◫</span><span class="label">Сдано работ</span><strong>${state.submissions.length}</strong><small>Средняя оценка ${avg}%</small></div></div><div class="layout-2"><div class="card panel"><div class="panel-header"><h2>Мои предметы</h2>${btn('Структура','view:structure','soft sm')}</div>${state.subjects.map(s=>`<div class="cloud-subject" data-open-subject="${s.id}"><span class="course-icon">▤</span><div class="grow"><strong>${esc(s.name)}</strong><small>${esc(group(s.group_id)?.name||'')} · ${state.sections.filter(x=>x.subject_id===s.id).length} разделов</small></div><span class="badge">${esc(group(s.group_id)?.name||'')}</span></div>`).join('')||empty('Предметов пока нет')}</div><div class="card panel"><div class="panel-header"><h2>Последние результаты</h2>${btn('Весь журнал','view:analytics','soft sm')}</div>${state.submissions.slice(0,5).map(a=>`<div class="activity-row">${avatar(student(a.student_id)?.full_name)}<div><strong>${esc(student(a.student_id)?.full_name||'Студент')}</strong><small>${esc(task(a.task_id)?.title||'Задание')}</small></div><span class="badge ${a.graded?'green':'orange'}">${a.graded?a.score+'%':'На проверке'}</span></div>`).join('')||'<p class="muted">Новых работ пока нет.</p>'}</div></div>`}
function structure(){let t=state.tree||{kind:'year',id:''},item=getEntity(t.kind,t.id);let children=t.kind==='year'?state.groups.filter(g=>g.year_id===t.id):t.kind==='specialty'?state.groups.filter(g=>g.specialty_id===t.id):t.kind==='group'?state.subjects.filter(s=>s.group_id===t.id):t.kind==='subject'?state.sections.filter(s=>s.subject_id===t.id):[];let childKind=({year:'group',specialty:'group',group:'subject',subject:'section'})[t.kind];let names={year:'Учебный год',specialty:'Специальность',group:'Группа',subject:'Предмет',section:'Раздел'};let own=t.kind==='year'||t.kind==='specialty'?item?.owner_id===session.user.id:t.kind==='group'?canManageGroup(item):t.kind==='subject'?true:t.kind==='section'?true:false;return heading('Организация обучения','Учебная структура','Учебный год → группа и специальность → предмет → раздел.',btn('＋ Учебный год','new:year','primary')+btn('＋ Специальность','new:specialty'))+`<div class="cloud-layout"><aside class="card tree cloud-tree"><div class="tree-title">Навигация</div>${state.years.map(y=>`<button class="tree-row ${t.id===y.id?'selected':''}" data-tree="year:${y.id}">▦ ${esc(y.label)}</button>${state.groups.filter(g=>g.year_id===y.id).map(g=>`<button class="tree-row level1 ${t.id===g.id?'selected':''}" data-tree="group:${g.id}">▣ ${esc(g.name)}</button>${state.subjects.filter(s=>s.group_id===g.id).map(s=>`<button class="tree-row level2 ${t.id===s.id?'selected':''}" data-tree="subject:${s.id}">◧ ${esc(s.name)}</button>${state.sections.filter(c=>c.subject_id===s.id).map(c=>`<button class="tree-row level3 ${t.id===c.id?'selected':''}" data-tree="section:${c.id}">· ${esc(c.name)}</button>`).join('')}`).join('')}`).join('')}`).join('')}<div class="tree-title" style="margin-top:20px">Специальности</div>${state.specialties.map(x=>`<button class="tree-row ${t.id===x.id?'selected':''}" data-tree="specialty:${x.id}">◈ ${esc(x.code?x.code+' — ':'')}${esc(x.name)}</button>`).join('')}${btn('＋ Добавить группу','new:group','soft sm')}</aside><div class="card panel"><div class="panel-header"><div><span class="badge gray">${names[t.kind]||'Структура'}</span><h2 style="margin-top:9px">${esc(item?.label||item?.name||'Выберите элемент слева')}</h2>${t.kind==='group'&&item?`<p class="tiny">${esc(state.specialties.find(x=>x.id===item.specialty_id)?.name||'')} · ${state.students.filter(x=>x.group_id===item.id).length} студентов</p>`:''}</div><div class="actions">${item&&own?btn('Изменить','edit:'+t.kind+':'+t.id,'secondary sm')+btn('Удалить','delete:'+t.kind+':'+t.id,'danger sm'):''}</div></div>${childKind?`<div class="panel-header" style="margin-top:24px"><h2>${({group:'Группы',subject:'Предметы',section:'Разделы'})[childKind]}</h2>${btn('＋ Добавить','new:'+childKind,'primary sm')}</div>${children.map((x,i)=>`<div class="cloud-item"><span class="course-icon">${childKind==='group'?'▣':childKind==='subject'?'◧':'▤'}</span><div class="grow" data-tree="${childKind}:${x.id}" style="cursor:pointer"><strong>${esc(x.name)}</strong><small>${childKind==='group'?state.students.filter(z=>z.group_id===x.id).length+' студентов':childKind==='subject'?state.sections.filter(z=>z.subject_id===x.id).length+' разделов':state.materials.filter(z=>z.section_id===x.id).length+' материалов'}</small></div><div class="row-actions">${childKind!=='group'?`<button title="Вверх" data-action="move:${childKind}:${x.id}:-1" ${i===0?'disabled':''}>↑</button><button title="Вниз" data-action="move:${childKind}:${x.id}:1" ${i===children.length-1?'disabled':''}>↓</button>`:''}<button data-action="edit:${childKind}:${x.id}" title="Изменить">✎</button><button data-action="delete:${childKind}:${x.id}" title="Удалить">×</button></div></div>`).join('')||empty('Здесь пока пусто')}`:`<div class="cloud-note" style="margin-top:20px">Теория: ${state.materials.filter(x=>x.section_id===t.id).length} · задания: ${state.tasks.filter(x=>x.section_id===t.id).length}</div><div class="actions" style="margin-top:15px">${btn('Добавить теорию','new-material','primary sm')}${btn('Создать задание','new-task','secondary sm')}</div>`}</div></div>`}
function materials(){return heading('Библиотека / теория','Теория и материалы','Студент увидит материал в своём разделе после сохранения.',btn('＋ Добавить материал','new-material','primary'))+`<div class="toolbar"><select class="cloud-selector" id="material-filter"><option value="">Все предметы</option>${state.subjects.map(s=>`<option value="${s.id}" ${state.materialFilter===s.id?'selected':''}>${esc(s.name)} · ${esc(group(s.group_id)?.name||'')}</option>`).join('')}</select><span class="muted tiny">${state.materials.length} материалов</span></div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(275px,1fr))">${state.materials.filter(m=>!state.materialFilter||section(m.section_id)?.subject_id===state.materialFilter).map(m=>`<div class="card panel"><span class="course-icon">▧</span><h2 style="margin:16px 0 5px">${esc(m.title)}</h2><p class="tiny">${esc(subject(section(m.section_id)?.subject_id)?.name||'')} · ${esc(section(m.section_id)?.name||'')}</p><p style="font-size:13px;min-height:50px">${esc(m.body||'').slice(0,145)}${(m.body||'').length>145?'…':''}</p><div class="actions">${btn('Открыть','view-material:'+m.id,'soft sm')}${btn('Изменить','edit-material:'+m.id,'secondary sm')}${btn('Удалить','delete-material:'+m.id,'danger sm')}</div></div>`).join('')||empty('Материалов пока нет')}</div>`}
const typeLabel={quiz:'Один ответ',multi_select:'Несколько ответов',true_false:'Верно / неверно',matching:'Сопоставление',ordering:'Порядок действий',fill_blank:'Пропуски в тексте',image:'Задание по изображению',calculation:'Расчётная задача',situation:'Ситуационная задача',photo:'Фотоотчёт',voice:'Голосовой ответ',document:'Работа с документом',trainer:'Мини-тренажёр',text:'Развёрнутый ответ',checklist:'Практический чек-лист'};
function tasks(){const filtered=state.tasks.filter(t=>state.taskFilter==='all'||t.status===state.taskFilter);return heading('Учебные задания','Задания и тесты','Опубликованные задания сразу доступны студентам в Android-приложении.',btn('✦ Создать с ИИ','ai','soft')+btn('＋ Создать задание','new-task','primary'))+`<div class="tabbar">${[['all','Все задания'],['published','Опубликованы'],['draft','Черновики'],['archived','Архив']].map(x=>`<button class="${state.taskFilter===x[0]?'active':''}" data-task-filter="${x[0]}">${x[1]}</button>`).join('')}</div>${filtered.map(t=>`<div class="card task-card"><span class="course-icon">${t.kind==='quiz'?'☷':t.kind==='text'?'✎':'☑'}</span><div class="body"><h3>${esc(t.title)}</h3><p>${esc(subOfTask(t)?.name||'')} · ${esc(section(t.section_id)?.name||'')} · ${esc(groupOfTask(t)?.name||'')}</p><div class="meta"><span class="badge ${t.status==='published'?'green':'gray'}">${t.status==='published'?'Опубликовано':t.status==='archived'?'В архиве':'Черновик'}</span><span class="badge">${typeLabel[t.kind]}</span><span class="tiny muted">Сдали: ${state.submissions.filter(x=>x.task_id===t.id).length}/${state.students.filter(s=>s.group_id===groupOfTask(t)?.id).length}</span></div></div><div class="actions">${btn('Просмотр','view-task:'+t.id,'secondary sm')}${btn('Изменить','edit-task:'+t.id,'secondary sm')}${t.status==='archived'?btn('Вернуть','restore-task:'+t.id,'secondary sm'):btn('Удалить','delete-task:'+t.id,'danger sm')}</div></div>`).join('')||empty('Заданий пока нет')}`}
function students(){let listed=state.students.filter(s=>!state.groupFilter||s.group_id===state.groupFilter);return heading('Участники обучения','Студенты','Данные групп и сдачи загружаются из общей базы Supabase.',btn('＋ Добавить студента','new-student','primary'))+`<div class="card panel"><div class="panel-header"><h2>Состав групп</h2><select class="cloud-selector" id="group-filter"><option value="">Все группы</option>${state.groups.map(g=>`<option value="${g.id}" ${g.id===state.groupFilter?'selected':''}>${esc(g.name)}</option>`).join('')}</select></div><div class="table-wrap"><table class="table"><thead><tr><th>Студент</th><th>Группа</th><th>Логин</th><th>Выполнено</th><th>Средний балл</th><th>Действия</th></tr></thead><tbody>${listed.map(s=>{let a=state.submissions.filter(x=>x.student_id===s.id),grades=a.filter(x=>x.graded),count=state.tasks.filter(t=>t.status==='published'&&groupOfTask(t)?.id===s.group_id).length;return `<tr><td><div class="person">${avatar(s.full_name,state.photoUrls[s.id+':'+s.avatar_path])}<strong>${esc(s.full_name||'Без имени')}</strong></div></td><td>${esc(group(s.group_id)?.name||'—')}</td><td>${esc(s.login_name||'—')}</td><td>${a.length} / ${count}</td><td><span class="badge ${grades.length?'green':'gray'}">${grades.length?Math.round(grades.reduce((n,x)=>n+x.score,0)/grades.length)+'%':'—'}</span></td><td>${btn('Результаты','student:'+s.id,'secondary sm')}${canManageGroup(group(s.group_id))?btn('Изменить','edit-student:'+s.id,'secondary sm'):''}</td></tr>`}).join('')||'<tr><td colspan="6">Пока нет студентов. Создайте аккаунт для группы.</td></tr>'}</tbody></table></div></div><p class="tiny muted">Студентов создаёт защищённая серверная функция. Пароли не сохраняются на сайте.</p>`}
function learningStats(stu,scope=state.tasks){
 const assigned=scope.filter(t=>groupOfTask(t)?.id===stu.group_id&&t.status!=='draft');
 const attempts=state.submissions.filter(a=>a.student_id===stu.id&&assigned.some(t=>t.id===a.task_id));
 const scored=attempts.filter(a=>a.graded&&Number.isFinite(Number(a.score)));
 const average=scored.length?Math.round(scored.reduce((n,a)=>n+Number(a.score),0)/scored.length):null;
 return {assigned,attempts,scored,average,completion:assigned.length?Math.round(attempts.length*100/assigned.length):0};
}
function scoreRow(title,value,note=''){
 return `<div class="insight-row"><div class="insight-title"><strong>${esc(title)}</strong><span>${value==null?'Нет оценок':value+'%'}</span></div><div class="insight-track"><span style="width:${Math.min(100,Math.max(0,value||0))}%;background:${value==null?'#bcc3d1':value<60?'#d75a58':value<80?'#d69b34':'#2a9d71'}"></span></div>${note?`<small>${esc(note)}</small>`:''}</div>`;
}
function gradeTrend(attempts){
 const daily=new Map();
 for(const a of attempts){
  if(!a.graded||a.score==null||!a.submitted_at)continue;
  const date=a.submitted_at.slice(0,10),scores=daily.get(date)||[];
  scores.push(Number(a.score));daily.set(date,scores);
 }
 const points=[...daily].sort(([a],[b])=>a.localeCompare(b)).slice(-12)
  .map(([date,scores])=>({date,value:Math.round(scores.reduce((n,x)=>n+x,0)/scores.length),count:scores.length}));
 if(!points.length)return '<p class="muted">График появится после первой оценённой работы.</p>';
 const x=i=>50+(points.length===1?290:i*580/(points.length-1));
 const y=value=>174-value*1.45;
 const line=points.map((p,i)=>`${i?'L':'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
 const area=line+` L${x(points.length-1).toFixed(1)} 174 L${x(0).toFixed(1)} 174 Z`;
 const date=d=>new Date(d+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
 return `<div class="trend-wrap"><svg class="trend-chart" viewBox="0 0 680 216" role="img" aria-label="Динамика средних оценок по датам">
  <line x1="50" y1="29" x2="630" y2="29"/><line x1="50" y1="101.5" x2="630" y2="101.5"/><line x1="50" y1="174" x2="630" y2="174"/>
  <text x="7" y="33">100%</text><text x="14" y="105">50%</text><text x="22" y="178">0%</text>
  <path class="trend-fill" d="${area}"/><path class="trend-line" d="${line}"/>
  ${points.map((p,i)=>`<circle cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="5"><title>${esc(date(p.date))}: ${p.value}% · ${p.count} оценок</title></circle>`).join('')}
  <text class="trend-date" x="50" y="207">${esc(date(points[0].date))}</text><text class="trend-date" x="630" y="207" text-anchor="end">${esc(date(points.at(-1).date))}</text>
 </svg><p class="tiny muted">По оси времени — дата сдачи, по вертикали — средняя оценка за день. Учтены только проверенные работы${points.length===1?'; следующая оценка соединит точки линией':''}.</p></div>`;
}
function studentBreakdown(stu){
 const st=learningStats(stu);
 const sections=state.sections.filter(sec=>st.assigned.some(t=>t.section_id===sec.id));
 const detail=sections.map(sec=>{
  const ts=st.assigned.filter(t=>t.section_id===sec.id);
  const attempts=st.attempts.filter(a=>ts.some(t=>t.id===a.task_id));
  const graded=attempts.filter(a=>a.graded&&a.score!=null);
  const avg=graded.length?Math.round(graded.reduce((v,a)=>v+Number(a.score),0)/graded.length):null;
  return {sec,subject:subject(sec.subject_id),tasks:ts,attempts,avg};
 });
 const weak=detail.filter(d=>d.avg!=null&&d.avg<60);
 const mastered=detail.filter(d=>d.avg!=null&&d.avg>=80);
 const errors=[];
 for(const a of st.attempts){
  const t=task(a.task_id);if(!t||!Array.isArray(a.answers))continue;
  for(const q of state.questions.filter(q=>q.task_id===t.id)){
   const k=state.keys.find(x=>x.question_id===q.id),ans=a.answers[q.position];
   if(!k)continue;
   let correct;
   if(['quiz','true_false','matching','image'].includes(t.kind))correct=ans===k.correct_index;
   else if(t.kind==='multi_select')correct=JSON.stringify([...(ans||[])].sort())===JSON.stringify([...(k.answer_json||[])].sort());
   else if(t.kind==='fill_blank')correct=String(ans||'').trim().toLowerCase()===String(k.answer_json||'').trim().toLowerCase();
   else if(t.kind==='ordering')correct=JSON.stringify(ans)===JSON.stringify(k.answer_json);
   else if(t.kind==='calculation')correct=Number.isFinite(Number(ans?.value))&&Math.abs(Number(ans.value)-Number(k.answer_json?.value))<=Number(k.answer_json?.tolerance||0)&&String(ans.unit||'').trim().toLowerCase()===String(k.answer_json?.unit||'').trim().toLowerCase();
   if(correct===false)errors.push({question:q.prompt,section:section(t.section_id)?.name||'',task:t.title});
  }
 }
 const recommendations=[...weak.map(d=>`Повторить раздел «${d.sec.name}» по предмету «${d.subject?.name||''}», затем дать короткий тренировочный тест.`),
  ...detail.filter(d=>d.attempts.length<d.tasks.length).map(d=>`Завершить оставшиеся задания раздела «${d.sec.name}».`)];
 if(!st.scored.length)recommendations.push('Провести диагностическое задание: оценок для вывода о знаниях пока нет.');
 if(errors.length)recommendations.push(`Разобрать ошибки в вопросах: ${errors.slice(0,2).map(e=>e.question).join('; ')}.`);
 if(!recommendations.length)recommendations.push('Продолжить практику и предложить задания повышенной сложности.');
 return {...st,detail,weak,mastered,errors,recommendations};
}
function analytics(){
 const groups=state.groups.map(g=>{
  const ss=state.students.filter(s=>s.group_id===g.id), stats=ss.map(s=>learningStats(s));
  const scores=stats.flatMap(x=>x.scored).map(x=>Number(x.score));
  return {g,students:ss.length,attempts:stats.reduce((n,x)=>n+x.attempts.length,0),
   average:scores.length?Math.round(scores.reduce((n,x)=>n+x,0)/scores.length):null,
   completion:stats.length?Math.round(stats.reduce((n,x)=>n+x.completion,0)/stats.length):0};
 });
 const ranked=state.students.map(s=>({s,stats:learningStats(s)}))
  .sort((a,b)=>(b.stats.average??-1)-(a.stats.average??-1));
 const all=state.submissions,graded=all.filter(x=>x.graded&&x.score!=null);
 const avg=graded.length?Math.round(graded.reduce((n,x)=>n+Number(x.score),0)/graded.length):null;
 const trend=state.trendGroup?graded.filter(a=>groupOfTask(task(a.task_id))?.id===state.trendGroup):graded;
 return heading('Данные обучения','Аналитика и оценки','Результаты вычисляются из реальных работ. Разделы без оценок не считаются освоенными.',btn('Экспорт CSV','export-csv'))+
 `<div class="grid stats"><div class="card stat"><span class="label">Сдано работ</span><strong>${all.length}</strong></div><div class="card stat"><span class="label">Средний балл</span><strong>${avg==null?'—':avg+'%'}</strong></div><div class="card stat"><span class="label">Ожидают проверки</span><strong>${all.filter(x=>!x.graded).length}</strong></div><div class="card stat"><span class="label">Студентов с результатами</span><strong>${new Set(all.map(x=>x.student_id)).size}</strong></div></div>`+
 `<div class="card panel trend-panel"><div class="panel-header"><div><h2>Динамика успеваемости</h2><p class="tiny muted">Линейный график по группе и дате</p></div><label>Группа <select class="cloud-selector" id="trend-group"><option value="">Все группы</option>${state.groups.map(g=>`<option value="${esc(g.id)}" ${state.trendGroup===g.id?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label></div>${gradeTrend(trend)}</div>`+
 `<div class="layout-2"><div class="card panel"><h2>Группы</h2>${groups.map(x=>scoreRow(x.g.name,x.completion,`${x.students} студентов · ${x.attempts} работ · средняя оценка ${x.average==null?'—':x.average+'%'}`)).join('')||empty('Добавьте группу')}</div>`+
 `<div class="card panel"><h2>Рейтинг по оценённым работам</h2>${ranked.map((x,i)=>`<button class="insight-person" data-action="student:${x.s.id}"><b>${i+1}</b>${avatar(x.s.full_name)}<span><strong>${esc(x.s.full_name)}</strong><small>${esc(group(x.s.group_id)?.name||'')} · ${x.stats.scored.length} оценок</small></span><em>${x.stats.average==null?'Без оценок':x.stats.average+'%'}</em></button>`).join('')}</div></div>`+
 `<div class="card panel" style="margin-top:20px"><h2>Предметы и разделы</h2>${state.subjects.map(s=>{
  const ss=state.students.filter(p=>p.group_id===s.group_id),secs=state.sections.filter(x=>x.subject_id===s.id), ts=state.tasks.filter(t=>secs.some(sec=>sec.id===t.section_id)&&t.status!=='draft');
  const grades=state.submissions.filter(a=>ts.some(t=>t.id===a.task_id)&&a.graded&&a.score!=null);
  const average=grades.length?Math.round(grades.reduce((n,a)=>n+Number(a.score),0)/grades.length):null;
  return `<details class="insight-subject"><summary><strong>${esc(s.name)} · ${esc(group(s.group_id)?.name||'')}</strong><span>${average==null?'Нет оценок':average+'%'} · ${ss.length} студентов</span></summary>${secs.map(sec=>{
   const st=ts.filter(t=>t.section_id===sec.id),a=grades.filter(x=>st.some(t=>t.id===x.task_id));
   const score=a.length?Math.round(a.reduce((n,x)=>n+Number(x.score),0)/a.length):null;
   return scoreRow(sec.name,score,`${a.length} оценок · ${st.length} заданий`);
  }).join('')||'<p>Разделов пока нет.</p>'}</details>`}).join('')||empty('Предметов пока нет')}</div>`+
 `<div class="card panel" style="margin-top:20px"><h2>Журнал и проверка</h2><div class="table-wrap"><table class="table"><thead><tr><th>Студент</th><th>Задание / раздел</th><th>Сдано</th><th>Оценка</th></tr></thead><tbody>${all.map(a=>`<tr><td>${btn(esc(student(a.student_id)?.full_name||'Студент'),'student:'+a.student_id,'soft sm')}</td><td>${esc(task(a.task_id)?.title||'Задание')}<br><small>${esc(section(task(a.task_id)?.section_id)?.name||'')}</small></td><td>${dateTime(a.submitted_at)}</td><td>${a.graded?a.score+'%':btn('Оценить','grade:'+a.id,'soft sm')}</td></tr>`).join('')||'<tr><td colspan="4">Сданных работ пока нет.</td></tr>'}</tbody></table></div></div>`;
}
function settings(){const p=state.profile;return heading('Личный кабинет','Настройки профиля','Данные профиля синхронизируются между устройствами.')+`<div class="layout-2"><div class="card panel"><h2 style="margin-bottom:18px">Данные преподавателя</h2><form id="profile-form" class="cloud-form">${formField('ФИО','full_name',p.full_name||'','text','required')}${formField('Преподаваемые предметы','subjects_text',p.subjects_text||'')}${formField('Категория','category',p.category||'')}${formField('Телефон','phone',p.phone||'','tel')}${p.role==='admin'?formField('Должность','position',p.position||''):''}<label>Фото профиля<input type="file" name="photo" accept="image/*"><span class="tiny muted">Фото сохраняется в закрытом хранилище Supabase.</span></label><button class="btn primary" type="submit">Сохранить профиль</button></form></div><div class="card panel"><h2>Оформление</h2><p class="muted">Выберите тему рабочего пространства.</p><div class="actions">${btn('☀ Светлая','theme:light',state.theme==='light'?'primary':'secondary')}${btn('☾ Тёмная','theme:dark',state.theme==='dark'?'primary':'secondary')}</div><hr style="border:0;border-top:1px solid var(--line);margin:27px 0"><p class="tiny muted">${esc(session.user.email||'')}</p>${btn('Выйти из кабинета','logout','secondary')}</div></div>`}
function entityForm(kind,item){const titles={year:'учебный год',specialty:'специальность',group:'группу',subject:'предмет',section:'раздел'};let body=`<form class="cloud-form" id="entity-form" data-kind="${kind}" data-id="${item?.id||''}">`;if(kind==='year')body+=formField('Учебный год','label',item?.label||'','text','required placeholder="2026–2027"');else if(kind==='specialty')body+=formField('Код специальности','code',item?.code||'','text','placeholder="07130100"')+formField('Название специальности','name',item?.name||'','text','required');else body+=formField('Название','name',item?.name||'','text','required');if(kind==='group')body+=formSelect('Учебный год','year_id',state.years,item?.year_id||state.tree?.kind==='year'&&state.tree.id||'')+formSelect('Специальность','specialty_id',state.specialties,item?.specialty_id||'')+(state.profile.role==='admin'?'<label>Куратор<select name="curator_id"><option value="">Не назначен</option>'+state.people.filter(p=>p.role==='teacher').map(p=>'<option value="'+esc(p.id)+'" '+(p.id===item?.curator_id?'selected':'')+'>'+esc(p.full_name)+'</option>').join('')+'</select></label>':'');if(kind==='subject')body+=formSelect('Группа','group_id',state.groups,item?.group_id||state.tree?.kind==='group'&&state.tree.id||'')+(state.profile.role==='admin'?'<label>Преподаватель<select name="teacher_id"><option value="">Не назначен</option>'+state.people.filter(p=>p.role==='teacher'&&p.active!==false).map(p=>'<option value="'+esc(p.id)+'" '+(state.subjectTeachers.some(st=>st.subject_id===item?.id&&st.teacher_id===p.id)?'selected':'')+'>'+esc(p.full_name)+'</option>').join('')+'</select></label>':'');if(kind==='section')body+=formSelect('Предмет','subject_id',state.subjects,item?.subject_id||state.tree?.kind==='subject'&&state.tree.id||'');body+='</form>';modal((item?'Изменить ':'Добавить ')+titles[kind],body,btn('Отмена','close')+'<button class="btn primary" form="entity-form">Сохранить</button>')}
function materialForm(m){const allowed=writableSections();if(!allowed.length){notice(assignmentHint,true);return}if(m&&!allowed.some(sec=>sec.id===m.section_id)){notice(assignmentHint,true);return}modal(m?'Изменить материал':'Добавить теорию',`<form id="material-form" class="cloud-form" data-id="${m?.id||''}">${formField('Заголовок','title',m?.title||'','text','required')}${formSelect('Раздел','section_id',allowed.map(s=>({...s,name:subject(s.subject_id)?.name+' / '+s.name})),m?.section_id||allowed.some(sec=>sec.id===state.tree?.id)&&state.tree.id||'')}<label>Теоретический текст<textarea name="body" required>${esc(m?.body||'')}</textarea></label>${formField('Ссылка на источник','source_url',m?.source_url||'','url','placeholder="https://..."')}<label>Файл для студентов<input type="file" name="file"><span class="tiny muted">${m?.file_path?'Файл уже прикреплён. Выберите новый для замены.':'Необязательно, до 15 МБ.'}</span></label></form>`,btn('Отмена','close')+'<button class="btn primary" form="material-form">Сохранить</button>')}
const questionKinds=['quiz','multi_select','true_false','matching','ordering','fill_blank','image','calculation'];
function questionForm(q,i,kind='quiz'){
 const key=state.keys.find(x=>x.question_id===q?.id);
 const expected=q?.answer_json??key?.answer_json;
 const label=kind==='matching'?'Понятие':kind==='ordering'?'Инструкция к этапам':'Вопрос';
 let inputs=formField(label,`q${i}_prompt`,q?.prompt||'','text','required');
 if(['quiz','multi_select','matching','image'].includes(kind)){
  inputs+='<div class="cloud-quiz-options">'+[0,1,2].map(j=>
   formField('Вариант '+(j+1),`q${i}_option${j}`,q?.options?.[j]||'','text','required')).join('')+'</div>';
 }
 if(kind==='true_false')inputs+='<p>Ответ: 1 — верно, 2 — неверно.</p>';
 if(['quiz','matching','image','true_false'].includes(kind))
  inputs+=formField('Номер правильного варианта (1–'+(kind==='true_false'?'2':'3')+')',
   `q${i}_correct`,q?.correct_index!=null?Number(q.correct_index)+1:1,'number',
   'min="1" max="'+(kind==='true_false'?'2':'3')+'" required');
 if(kind==='multi_select')inputs+=formField('Все верные номера через запятую (например, 1,3)',
  `q${i}_correct`,Array.isArray(expected)?expected.map(x=>x+1).join(','):'','text','required');
 if(kind==='fill_blank')inputs+=formField('Правильное слово или фраза',
  `q${i}_answer`,typeof expected==='string'?expected:'','text','required');
 if(kind==='ordering'){
  const ordered=Array.isArray(expected)?expected.map(x=>q.options?.[x]):q?.options;
  inputs+=`<label>Этапы в правильном порядке (каждый с новой строки)<textarea name="q${i}_steps" required>${esc((ordered||[]).join('\n'))}</textarea></label>`;
 }
 if(kind==='calculation')inputs+=formField('Правильное число',`q${i}_value`,expected?.value??'','text','required')+
  formField('Единица измерения',`q${i}_unit`,expected?.unit??'','text')+
  formField('Допустимая погрешность',`q${i}_tolerance`,expected?.tolerance??0,'number','min="0" step="any"');
 return `<div class="cloud-task-question"><strong>Вопрос ${i+1}</strong><div class="cloud-form" style="margin-top:9px">${inputs}</div></div>`;
}
function typeFields(t){
 const k=t?.kind||'quiz';
 const instructions=`<label>Инструкция для студента<textarea name="instruction" rows="3">${esc(t?.instruction||'')}</textarea></label>`;
 if(questionKinds.includes(k)){
  const qs=t?.generated_questions|| (t?.id?state.questions.filter(q=>q.task_id===t.id)
    .sort((a,b)=>a.position-b.position).map(q=>({...q,...state.keys.find(x=>x.question_id===q.id)})):[]);
  return instructions+(k==='image'?formField('HTTPS-ссылка на учебное изображение','image_url',t?.items?.[0]?.image_url||'','url','required'):'' )+
   '<p class="tiny muted">Правильные ответы сохраняются отдельно и недоступны студенту.</p>'+
   `<div id="question-list">${(qs.length?qs:[{}]).map((q,i)=>questionForm(q,i,k)).join('')}</div>`+
   '<button class="btn soft sm" type="button" data-action="add-question">＋ Добавить вопрос</button>';
 }
 if(['text','situation','photo','voice','document'].includes(k))
  return `<label>Условие задания<textarea name="instruction" required>${esc(t?.instruction||'')}</textarea></label>`+
   (k==='document'?formField('HTTPS-ссылка на шаблон документа','template_url',t?.items?.[0]?.template_url||'','url','required'):'')+
   (k==='situation'?`<label>Варианты решения (каждый с новой строки)<textarea name="scenario_choices" required>${esc((t?.items||[]).join('\n'))}</textarea></label>`:'')+
   '<p class="tiny muted">Ответ, фото, голос или документ оценивает преподаватель.</p>';
 return instructions+`<label>Пункты работы (каждый с новой строки; тренажёр: шаг | подсказка)<textarea name="items" required>${esc((t?.items||[]).map(x=>typeof x==='string'?x:x.text+' | '+(x.hint||'')).join('\n'))}</textarea></label>`;
}
function taskForm(t){
 const allowed=writableSections();if(!allowed.length){notice(assignmentHint,true);return}if(t?.section_id&&!allowed.some(sec=>sec.id===t.section_id)){notice(assignmentHint,true);return}
 if(t&&state.submissions.some(x=>x.task_id===t.id)){notice('У задания есть результаты. Создайте новую версию, чтобы сохранить историю оценок.',true);return}
 const currentSection=allowed.find(sec=>sec.id===t?.section_id)||
   allowed.find(sec=>sec.id===state.tree?.id)||allowed[0];
 const currentSubject=subject(currentSection.subject_id);
 const writableSubjects=state.subjects.filter(canTeachSubject);
 const names=[...new Set(writableSubjects.map(s=>s.name))];
 const groupSubjects=writableSubjects.filter(s=>s.name===currentSubject?.name);
 const availableSections=allowed.filter(s=>s.subject_id===currentSubject?.id);
 const selectName='<label>Предмет<select id="task-subject" name="subject_name">'+names.map(n=>'<option value="'+esc(n)+'" '+(n===currentSubject?.name?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label>';
 const selectGroup='<label>Группа<select id="task-group" name="group_subject_id">'+groupSubjects.map(s=>'<option value="'+esc(s.id)+'" '+(s.id===currentSubject?.id?'selected':'')+'>'+esc(group(s.group_id)?.name||'Группа')+'</option>').join('')+'</select></label>';
 modal(t&&t.id?'Изменить задание':'Создать задание',`<form id="task-form" class="cloud-form" data-id="${t?.id||''}">${formField('Название','title',t?.title||'','text','required')}<div class="two">${selectName}${selectGroup}</div>${formSelect('Раздел','section_id',availableSections,currentSection?.id||'')}<div class="two"><label>Тип<select name="kind" id="task-kind">${Object.entries(typeLabel).map(([key,label])=>`<option value="${key}" ${t?.kind===key?'selected':''}>${label}</option>`).join('')}</select></label>${formField('Срок сдачи','due_at',t?.due_at?.slice(0,10)||'','date')}</div><div id="task-type-fields">${typeFields(t)}</div><label>Доступность<select name="status"><option value="draft" ${t?.status==='draft'?'selected':''}>Черновик</option><option value="published" ${t?.status==='published'?'selected':''}>Опубликовать для студентов</option></select></label></form>`,btn('Отмена','close')+'<button class="btn primary" form="task-form">Сохранить задание</button>')
}
function updateTaskParents(changed){
 const name=document.getElementById('task-subject')?.value;
 const groups=document.getElementById('task-group');
 if(changed==='task-subject'){
  const filtered=state.subjects.filter(s=>s.name===name&&canTeachSubject(s));
  groups.replaceChildren(...filtered.map(s=>new Option(group(s.group_id)?.name||'Группа',s.id)));
 }
 const sections=document.querySelector('#task-form select[name="section_id"]');
  const filtered=writableSections().filter(s=>s.subject_id===groups.value);
 sections.replaceChildren(...filtered.map(s=>new Option(s.name,s.id)));
}
function studentForm(s){const own=state.groups.filter(canManageGroup);if(!own.length){notice('Сначала назначьте группу или куратора',true);return}modal(s?'Изменить студента':'Добавить студента',`<form id="student-form" class="cloud-form" data-id="${s?.id||''}">${formField('ФИО','full_name',s?.full_name||'','text','required')}${formField('Логин (пусто — создать student0001@fshk.kz)','email',s?.login_name||'','email')}${formField(s?'Новый пароль (необязательно)':'Временный пароль (пусто — создать безопасный)','password','','password','minlength="8"')}${formSelect('Группа','group_id',own,s?.group_id||'')}</form>`,btn('Отмена','close')+'<button class="btn primary" form="student-form">'+(s?'Сохранить':'Создать аккаунт')+'</button>')}
function viewMaterial(m){modal(m.title,`<p class="tiny muted">${esc(subject(section(m.section_id)?.subject_id)?.name||'')} · ${esc(section(m.section_id)?.name||'')}</p><div class="cloud-text">${esc(m.body)}</div>${window.portalExt?.videoEmbed(m.source_url)||''}${m.source_url?`<p><a href="${esc(safeUrl(m.source_url))}" target="_blank" rel="noopener noreferrer" style="color:#285bda">Открыть источник ↗</a></p>`:''}${m.file_path?btn('Открыть файл','open-file:'+m.id,'soft sm'):''}`)}
function viewTask(t){
 const qs=state.questions.filter(q=>q.task_id===t.id).sort((a,b)=>a.position-b.position);
 modal(t.title,`<p class="tiny muted">${esc(typeLabel[t.kind]||t.kind)} · ${esc(section(t.section_id)?.name||'')} · ${t.status==='published'?'Опубликовано':t.status==='archived'?'В архиве':'Черновик'}</p>
 <p class="cloud-text">${esc(t.instruction||'')}</p>
 ${qs.map((q,i)=>{const key=state.keys.find(x=>x.question_id===q.id);
   return `<div class="cloud-task-question"><strong>${i+1}. ${esc(q.prompt)}</strong>
   ${(q.options||[]).map((o,j)=>`<div class="choice" style="color:${key?.correct_index===j?'#1b9a71':''}">${key?.correct_index===j?'✓':'○'} ${esc(o)}</div>`).join('')}
   ${key?.answer_json!=null?`<small>Эталон: ${esc(JSON.stringify(key.answer_json))}</small>`:''}</div>`;
 }).join('')}
 ${['checklist','trainer','situation'].includes(t.kind)?(t.items||[]).map(x=>`<p>• ${esc(typeof x==='string'?x:x.text||'')}</p>`).join(''):''}`,
 btn('Закрыть','close')+(t.status!=='archived'?btn('Редактировать','edit-task:'+t.id,'primary'):''));
}
function gradeForm(a){
 if(!a)return;
 const t=task(a.task_id),answers=Array.isArray(a.answers)?a.answers:[];
 const attachment=answers.filter(x=>x&&typeof x==='object'&&x.path);
 const text=answers.map(x=>typeof x==='string'?x:x?.explanation||'').filter(Boolean);
 modal('Проверка: '+(student(a.student_id)?.full_name||'Студент'),
 `<p><strong>${esc(t?.title||'Задание')}</strong> · ${esc(section(t?.section_id)?.name||'')}</p>
 <p class="tiny muted">Сдано ${dateTime(a.submitted_at)}</p>
 ${text.map(x=>`<p class="cloud-text">${esc(x)}</p>`).join('')}
 ${attachment.map((x,i)=>btn('📎 Открыть '+esc(x.name||'файл'),'answer-file:'+a.id+':'+i,'soft sm')).join(' ')}
 <form id="grade-form" data-id="${esc(a.id)}" class="cloud-form">
 ${formField('Оценка от 0 до 100','score',a.score??'','number','min="0" max="100" required')}
 </form>`,btn('Отмена','close')+'<button class="btn primary" form="grade-form">Сохранить оценку</button>');
}
async function openAnswerFile(submissionId,index){
 const a=state.submissions.find(x=>x.id===submissionId),file=a?.answers?.filter(x=>x&&typeof x==='object'&&x.path)?.[Number(index)];
 if(!file?.path)throw new Error('Файл не найден');
 const r=await request('/storage/v1/object/sign/student-answers/'+encodePath(file.path),
  {method:'POST',body:{expiresIn:120}});
 window.open(url+(r.signedURL||r.signedUrl||''),'_blank','noopener');
}
function studentDetail(s){
 const report=studentBreakdown(s),overall=report.average;
 modal('Успеваемость: '+s.full_name,
 `<div class="insight-summary"><strong>${overall==null?'Нет оценок':overall+'%'}</strong><span>Средний балл · ${report.attempts.length}/${report.assigned.length} заданий выполнено · ${report.scored.length} оценено</span></div>
 <h3>Динамика оценок студента</h3>${gradeTrend(report.scored)}
 <div class="insight-grid"><div><h3>Освоено хорошо</h3>${report.mastered.map(x=>`<p>✓ ${esc(x.subject?.name||'')} / ${esc(x.sec.name)} (${x.avg}%)</p>`).join('')||'<p>Пока недостаточно результатов.</p>'}</div>
 <div><h3>Нужна помощь</h3>${report.weak.map(x=>`<p>● ${esc(x.subject?.name||'')} / ${esc(x.sec.name)} (${x.avg}%)</p>`).join('')||'<p>Разделов с баллом ниже 60% нет.</p>'}</div></div>
 <h3>Предметы и разделы</h3>${report.detail.map(x=>scoreRow(`${x.subject?.name||''} / ${x.sec.name}`,x.avg,`${x.attempts.length}/${x.tasks.length} выполнено`)).join('')||'<p>Заданий пока нет.</p>'}
 <h3>Ошибки в ответах</h3>${report.errors.slice(0,12).map(x=>`<div class="insight-error"><strong>${esc(x.section)} · ${esc(x.task)}</strong><p>${esc(x.question)}</p></div>`).join('')||'<p>Ошибок в проверяемых вопросах не обнаружено или ответ ещё на проверке.</p>'}
 <h3>Рекомендации преподавателю</h3><ol>${report.recommendations.slice(0,6).map(x=>`<li>${esc(x)}</li>`).join('')}</ol>
 <p class="tiny muted">Вывод основан на оценённых работах. Неоценённые ответы не считаются освоенными.</p>`,
 btn('Закрыть','close')+btn('ИИ-рекомендации','ai-insights:'+s.id,'primary'));
}
function template(){const allowed=writableSections();if(!allowed.length){notice(assignmentHint,true);return}modal('Шаблон задания по теме',`<p class="tiny muted">Генератор создаёт заготовку для редактирования. ИИ пока не подключён.</p><form id="template-form" class="cloud-form">${formField('Тема','topic','','text','required placeholder="Например, силовой трансформатор"')}${formSelect('Раздел','section_id',allowed.map(s=>({...s,name:subject(s.subject_id)?.name+' / '+s.name})))}</form>`,btn('Отмена','close')+'<button class="btn primary" form="template-form">Создать заготовку</button>')}
async function saveEntity(f,v){const kind=f.dataset.kind,old=f.dataset.id?getEntity(kind,f.dataset.id):null,me=session.user.id;let obj;if(kind==='year')obj={label:v.label.trim(),owner_id:old?.owner_id||me};if(kind==='specialty')obj={code:v.code.trim(),name:v.name.trim(),owner_id:old?.owner_id||me};if(kind==='group')obj={name:v.name.trim(),year_id:v.year_id,specialty_id:v.specialty_id,owner_id:old?.owner_id||me,sort_order:old?.sort_order??state.groups.length};if(state.profile.role==='admin'&&kind==='group')obj.curator_id=v.curator_id||null;if(kind==='subject')obj={name:v.name.trim(),group_id:v.group_id,created_by:old?.created_by||me,sort_order:old?.sort_order??state.subjects.length};if(kind==='section')obj={name:v.name.trim(),subject_id:v.subject_id,sort_order:old?.sort_order??state.sections.length};const r=await write(models[kind],old?'PATCH':'POST',obj,old?.id);const entity=r?.[0];if(!entity?.id)throw new Error('Не удалось сохранить элемент структуры');if(kind==='subject'){const teacherId=state.profile.role==='admin'?v.teacher_id:session.user.id;if(teacherId&&(!old||!state.subjectTeachers.some(st=>st.subject_id===entity.id&&st.teacher_id===teacherId)))await request('/rest/v1/subject_teachers',{method:'POST',body:{subject_id:entity.id,teacher_id:teacherId}})}state.tree={kind,id:entity.id};state.modal=null;await refresh();notice('Структура сохранена')}
async function saveMaterial(f,v){if(!writableSections().some(sec=>sec.id===v.section_id))throw new Error(assignmentHint);let old=material(f.dataset.id),path=old?.file_path||null;const file=f.elements.file.files[0];if(file){if(file.size>15*1024*1024)throw new Error('Выберите файл размером до 15 МБ');const sec=section(v.section_id),subjectId=sec?.subject_id;if(!subjectId)throw new Error('Раздел не найден');const safeName=file.name.replace(/[^\w.\-а-яА-ЯёЁ]/g,'_').slice(0,80);path=subjectId+'/'+uid()+'/'+safeName;await request('/storage/v1/object/course-files/'+encodePath(path),{method:'POST',body:file,headers:{'Content-Type':file.type||'application/octet-stream','x-upsert':'false'}})}
  const obj={title:v.title.trim(),section_id:v.section_id,body:v.body,source_url:v.source_url||null,file_path:path,created_by:old?.created_by||session.user.id};await write('materials',old?'PATCH':'POST',obj,old?.id);state.modal=null;await refresh();notice('Материал сохранён и доступен студентам')}
async function saveTask(f,v){if(!writableSections().some(sec=>sec.id===v.section_id))throw new Error(assignmentHint);const old=task(f.dataset.id),kind=v.kind;let questions=[];
   if(questionKinds.includes(kind)){
    for(let i=0;`q${i}_prompt` in v;i++){
     let options=[],correct_index=0,answer_json=null;
     if(['quiz','multi_select','matching','image'].includes(kind))
      options=[0,1,2].map(j=>(v[`q${i}_option${j}`]||'').trim());
     if(kind==='true_false')options=['Верно','Неверно'];
     if(['quiz','matching','image','true_false'].includes(kind))
      correct_index=Number(v[`q${i}_correct`])-1;
     if(kind==='multi_select'){
      answer_json=[...new Set((v[`q${i}_correct`]||'').split(',').map(x=>Number(x.trim())-1))].sort();
      if(!answer_json.length||answer_json.some(x=>!Number.isInteger(x)||x<0||x>2))
       throw new Error('Укажите верные варианты цифрами от 1 до 3');
     }
     if(kind==='fill_blank')answer_json=(v[`q${i}_answer`]||'').trim();
     if(kind==='calculation'){
      const value=Number(String(v[`q${i}_value`]||'').replace(',','.'));
      if(!Number.isFinite(value))throw new Error('Введите число для расчётной задачи');
      answer_json={value,unit:(v[`q${i}_unit`]||'').trim(),
       tolerance:Math.max(0,Number(v[`q${i}_tolerance`]||0))};
     }
     if(kind==='ordering'){
      const steps=(v[`q${i}_steps`]||'').split('\n').map(x=>x.trim()).filter(Boolean);
      if(steps.length<2)throw new Error('Для порядка действий нужны хотя бы два этапа');
      options=[...steps].reverse();
      answer_json=steps.map((_,j)=>steps.length-j-1);
     }
     if(['quiz','multi_select','matching','image'].includes(kind)&&options.some(x=>!x))
      throw new Error('Заполните все варианты ответа');
     if(['quiz','matching','image','true_false'].includes(kind)&&
        (!Number.isInteger(correct_index)||correct_index<0||correct_index>=options.length))
      throw new Error('Укажите правильный вариант ответа');
     if(kind==='fill_blank'&&!answer_json)throw new Error('Укажите правильный ответ');
     questions.push({prompt:(v[`q${i}_prompt`]||'').trim(),options,correct_index,answer_json});
    }
    if(!questions.length||questions.some(q=>!q.prompt))throw new Error('Добавьте вопрос и формулировку');
   }
   if(['checklist','trainer'].includes(kind)&&!v.items?.trim())throw new Error('Добавьте пункты работы');
   let items=[];
   if(['checklist','trainer'].includes(kind))
    items=v.items.split('\n').map(x=>x.trim()).filter(Boolean).map(x=>kind==='trainer'
     ?{text:x.split('|')[0].trim(),hint:x.split('|').slice(1).join('|').trim()}:x);
   if(kind==='image')items=[{image_url:v.image_url}];
   if(kind==='situation')items=(v.scenario_choices||'').split('\n').map(x=>x.trim()).filter(Boolean);
   if(kind==='document')items=[{template_url:v.template_url}];
   const data={section_id:v.section_id,title:v.title.trim(),kind,instruction:v.instruction||null,items,
    due_at:v.due_at?new Date(v.due_at+'T23:59:59').toISOString():null,status:'draft',
    created_by:old?.created_by||session.user.id};
  const saved=await write('tasks',old?'PATCH':'POST',data,old?.id);const taskId=saved?.[0]?.id||old?.id;if(!taskId)throw new Error('Не удалось создать задание');
  if(old){for(const q of state.questions.filter(q=>q.task_id===old.id))await erase('task_questions',q.id)}
   for(let i=0;i<questions.length;i++){const q=questions[i];const result=await write('task_questions','POST',{task_id:taskId,position:i,prompt:q.prompt,options:q.options});await write('task_answer_keys','POST',{question_id:result[0].id,correct_index:q.correct_index,answer_json:q.answer_json})}
  if(v.status==='published')await write('tasks','PATCH',{status:'published'},taskId);
  state.modal=null;await refresh();notice(v.status==='published'?'Задание опубликовано: студент видит его в приложении':'Черновик сохранён')}
async function saveStudent(f,v){const old=student(f.dataset.id);const payload={action:old?'update':'create',id:old?.id,role:'student',full_name:v.full_name.trim(),email:v.email.trim(),password:v.password,group_id:v.group_id};let result;try{result=await request('/functions/v1/manage-accounts',{method:'POST',body:payload})}catch(e){if(/404|Function not found|not found/i.test(e.message)&&state.profile.active===undefined){if(!old&&(!v.email||!v.password))throw new Error('Для автоматического логина и пароля выполните шаги из PORTAL_SETUP.md.');await request('/functions/v1/create-student',{method:'POST',body:old?{action:'update',student_id:old.id,full_name:v.full_name.trim(),group_id:v.group_id}:{action:'create',full_name:v.full_name.trim(),email:v.email.trim(),password:v.password,group_id:v.group_id}});await refresh();notice('Данные студента сохранены');return}if(/404|Function not found|not found/i.test(e.message))throw new Error('Функция manage-accounts ещё не опубликована в Supabase. См. PORTAL_SETUP.md.');throw e}state.modal=null;await refresh();if(!old)window.portalExt?.credentialsView([result]);else notice('Данные студента обновлены')}
async function saveGrade(f,v){await request('/rest/v1/submissions?id=eq.'+encodeURIComponent(f.dataset.id),{method:'PATCH',body:{score:Number(v.score),graded:true},headers:{Prefer:'return=minimal'}});state.modal=null;await refresh();notice('Оценка сохранена и видна студенту')}
async function saveProfile(f,v){let avatar_path=state.profile.avatar_path||null;const file=f.elements.photo.files[0];if(file){if(!file.type.startsWith('image/'))throw new Error('Выберите изображение');if(file.size>5*1024*1024)throw new Error('Фото должно быть меньше 5 МБ');const ext=(file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,5);avatar_path=session.user.id+'/'+uid()+'.'+ext;await request('/storage/v1/object/teacher-avatars/'+encodePath(avatar_path),{method:'POST',body:file,headers:{'Content-Type':file.type||'image/jpeg'}})}await request('/rest/v1/profiles?id=eq.'+encodeURIComponent(session.user.id),{method:'PATCH',body:{full_name:v.full_name.trim(),subjects_text:v.subjects_text,...(state.profile.active===undefined?{}:{category:v.category||'',phone:v.phone||'',...(state.profile.role==='admin'?{position:v.position||''}:{})}),avatar_path}});await refresh();notice('Профиль обновлён')}
function exportCsv(){const lines=[['ФИО','Группа','Задание','Дата и время','Время, мин','Балл'],...state.submissions.map(a=>[student(a.student_id)?.full_name||'',group(student(a.student_id)?.group_id)?.name||'',task(a.task_id)?.title||'',dateTime(a.submitted_at),a.started_at?Math.max(1,Math.ceil((new Date(a.submitted_at)-new Date(a.started_at))/60000)):'',a.graded?a.score:'На проверке'])];const csv='\ufeff'+lines.map(r=>r.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(';')).join('\r\n');let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='bilimai-results.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)}
async function deleteEntity(kind,id){const x=kind==='material'?material(id):kind==='task'?task(id):getEntity(kind,id);if(!x)return;if(kind==='task'&&state.submissions.some(a=>a.task_id===id)){if(!confirm('Убрать задание из списка студентов? Оценки и работы останутся в журнале.'))return;await write('tasks','PATCH',{status:'archived'},id);await refresh();notice('Задание убрано в архив; оценки сохранены');return;}if(!confirm('Удалить «'+(x.name||x.label||x.title)+'»?'))return;await erase(models[kind]||kind,id);state.tree={kind:'year',id:state.years[0]?.id||''};await refresh();notice('Удалено')}
async function move(kind,id,direction){const list=kind==='section'?state.sections:kind==='subject'?state.subjects:[],item=list.find(x=>x.id===id);if(!item)return;let key=kind==='section'?'subject_id':'group_id',peers=list.filter(x=>x[key]===item[key]),idx=peers.findIndex(x=>x.id===id);if(idx+direction<0||idx+direction>=peers.length)return;[peers[idx],peers[idx+direction]]=[peers[idx+direction],peers[idx]];for(let i=0;i<peers.length;i++)if(peers[i].sort_order!==i)await write(models[kind],'PATCH',{sort_order:i},peers[i].id);await refresh()}
async function openFile(id){const m=material(id);if(!m?.file_path)return;const r=await request('/storage/v1/object/sign/course-files/'+encodePath(m.file_path),{method:'POST',body:{expiresIn:60}});window.open(url+(r.signedURL||r.signedUrl||''),'_blank','noopener')}
async function signIn(v){const s=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:v.email.trim(),password:v.password},auth:false});saveSession({...s,expires_at:Date.now()+s.expires_in*1000});state.error='';await refresh()}
async function signup(v){await request('/auth/v1/signup',{method:'POST',body:{email:v.email.trim(),password:v.password,data:{full_name:v.full_name.trim()}},auth:false});state.authTab='login';state.error='';render();notice('Проверьте электронную почту. Администратор должен назначить роль преподавателя.')}
async function logout(){try{await request('/auth/v1/logout',{method:'POST'})}catch{}saveSession(null);state.profile=null;state.modal=null;state.error='';render()}
function perform(act,trigger){let [op,a,b,c]=act.split(':');if(op==='close'){close();return}if(op==='logout'){logout();return}if(op==='refresh'){refresh();return}if(op==='theme'){state.theme=a|| (state.theme==='light'?'dark':'light');localStorage.setItem('bilimai_cloud_theme',state.theme);render();return}if(op==='view'){state.view=a;state.profileMenu=false;render();return}if(op==='profile-menu'){state.profileMenu=!state.profileMenu;render();return}if(op==='auth-tab'){state.authTab=state.authTab==='login'?'register':'login';state.error='';render();return}if(op==='new'){if(a==='group'&&(!state.years.length||!state.specialties.length)){notice('Сначала добавьте учебный год и специальность',true);return}if(a==='subject'&&!state.groups.length||a==='section'&&!state.subjects.length){notice('Сначала добавьте родительский элемент',true);return}entityForm(a);return}if(op==='edit'&&models[a]){entityForm(a,getEntity(a,b));return}if(op==='delete'&&models[a]){deleteEntity(a,b).catch(e=>notice(e.message,true));return}if(op==='move'){move(a,b,Number(c)).catch(e=>notice(e.message,true));return}if(act==='new-material'){materialForm();return}if(op==='edit-material'){materialForm(material(a));return}if(op==='view-material'){viewMaterial(material(a));return}if(op==='delete-material'){deleteEntity('material',a).catch(e=>notice(e.message,true));return}if(act==='new-task'){taskForm();return}if(op==='edit-task'){taskForm(task(a));return}if(op==='view-task'){viewTask(task(a));return}if(op==='delete-task'){deleteEntity('task',a).catch(e=>notice(e.message,true));return}if(op==='restore-task'){write('tasks','PATCH',{status:'published'},a).then(refresh).catch(e=>notice(e.message,true));return}if(act==='new-student'){studentForm();return}if(op==='edit-student'){studentForm(student(a));return}if(op==='student'){studentDetail(student(a));return}if(op==='grade'){gradeForm(state.submissions.find(x=>x.id===a));return}if(op==='answer-file'){openAnswerFile(a,b).catch(e=>notice(e.message,true));return}if(op==='ai-insights'){request('/functions/v1/analyze-learning',{method:'POST',body:{student_id:a}}).then(r=>modal('Рекомендации: '+(student(a)?.full_name||'Студент'),`<p class="cloud-note">${r.source==='deepseek'?'Анализ DeepSeek':'Анализ по оценкам без ИИ'}</p><h3>${esc(r.summary)}</h3><p><strong>Освоено хорошо:</strong> ${esc(r.mastered?.map(x=>x.section).join(', ')||'Пока нет оценок')}</p><p><strong>Пробелы:</strong> ${esc(r.weak?.map(x=>x.section).join(', ')||'Не обнаружены по оценённым заданиям')}</p><ol>${(r.recommendations||[]).map(x=>`<li>${esc(x)}</li>`).join('')}</ol>`,btn('Закрыть','close'))).catch(e=>notice(e.message.includes('404')?'Опубликуйте функцию analyze-learning из GitHub в Supabase.':e.message,true));return}if(op==='open-file'){openFile(a).catch(e=>notice(e.message,true));return}if(act==='add-question'){const list=document.getElementById('question-list');list.insertAdjacentHTML('beforeend',questionForm({},list.children.length,document.getElementById('task-kind').value));return}if(act==='template'){template();return}if(act==='export-csv'){exportCsv();return}if(window.portalExt?.perform(act,trigger))return}
window.addEventListener('click',e=>{const n=e.target.closest('[data-view],[data-tree],[data-action],[data-open-subject],[data-task-filter]');if(!n){if(e.target.id==='overlay')close();return}if(n.dataset.view){state.view=n.dataset.view;render();return}if(n.dataset.tree){let [kind,id]=n.dataset.tree.split(':');state.tree={kind,id};state.view='structure';render();return}if(n.dataset.openSubject){state.tree={kind:'subject',id:n.dataset.openSubject};state.view='structure';render();return}if(n.dataset.taskFilter){state.taskFilter=n.dataset.taskFilter;render();return}if(n.dataset.action)perform(n.dataset.action,n)});
window.addEventListener('change',e=>{if(e.target.id==='group-filter'){state.groupFilter=e.target.value;render()}if(e.target.id==='trend-group'){state.trendGroup=e.target.value;render()}if(e.target.id==='material-filter'){state.materialFilter=e.target.value;render()}if(e.target.id==='task-kind'){document.getElementById('task-type-fields').innerHTML=typeFields({kind:e.target.value})}if(['task-subject','task-group'].includes(e.target.id))updateTaskParents(e.target.id)});
window.addEventListener('submit',async e=>{let f=e.target;if(!['cloud-auth','entity-form','material-form','task-form','student-form','grade-form','profile-form','template-form'].includes(f.id))return;e.preventDefault();const v=Object.fromEntries(new FormData(f));const submit=f.querySelector('[type="submit"]')||document.querySelector('[form="'+f.id+'"]');if(submit)submit.disabled=true;try{if(f.id==='cloud-auth'){if(state.authTab==='register')await signup(v);else await signIn(v)}if(f.id==='entity-form')await saveEntity(f,v);if(f.id==='material-form')await saveMaterial(f,v);if(f.id==='task-form')await saveTask(f,v);if(f.id==='student-form')await saveStudent(f,v);if(f.id==='grade-form')await saveGrade(f,v);if(f.id==='profile-form')await saveProfile(f,v);if(f.id==='template-form'){state.modal=null;taskForm({title:'Тест: '+v.topic,section_id:v.section_id,kind:'quiz',status:'draft',id:'',instruction:null,due_at:null});notice('Заполните и проверьте вопросы по теме «'+v.topic+'»')}}catch(err){state.error=err.message;notice(err.message,true);if(f.id==='cloud-auth')render();else if(submit)submit.disabled=false}});
window.BILIMAI_PORTAL={state,request,rows,write,erase,refresh,render,esc,btn,heading,empty,modal,close,formField,formSelect,notice,group,subject,section,taskForm,encodePath,uid,canManageGroup,canTeachSubject,saveSession,session:()=>session};
if(session)refresh();else render();
})();

