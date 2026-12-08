import {createClient} from 'npm:@supabase/supabase-js@2';
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json'};
const reply=(status:number,value:object)=>new Response(JSON.stringify(value),{status,headers});
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers});
 if(req.method!=='POST')return reply(405,{error:'Method not allowed'});
 const token=req.headers.get('Authorization')?.replace(/^Bearer\s+/i,'');
 if(!token)return reply(401,{error:'Войдите в кабинет'});
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!url||!key)return reply(500,{error:'Функция не настроена'});
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const {data:session,error:authError}=await db.auth.getUser(token);
  if(authError||!session.user)return reply(401,{error:'Сеанс истёк'});
  const actorId=session.user.id;
  const {data:actor,error:actorError}=await db.from('profiles').select('role,active').eq('id',actorId).single();
  if(actorError||!actor||actor.active===false||!['teacher','admin'].includes(actor.role))
   return reply(403,{error:'Доступен только преподавателю'});
  const input=await req.json();
  const studentId=String(input.student_id||'');
  if(!/^[0-9a-f-]{36}$/i.test(studentId))return reply(400,{error:'Выберите студента'});
  const {data:student,error:studentError}=await db.from('profiles').select('id,group_id,role').eq('id',studentId).single();
  if(studentError||student?.role!=='student'||!student.group_id)return reply(404,{error:'Студент не найден'});
  let allowedSubjectIds:string[]|null=null;
  if(actor.role!=='admin'){
   const {data:g}=await db.from('groups').select('owner_id,curator_id').eq('id',student.group_id).single();
   const {data:ss}=await db.from('subjects').select('id').eq('group_id',student.group_id);
   const ids=(ss||[]).map(x=>x.id);
   const {data:assignment}=ids.length?await db.from('subject_teachers').select('subject_id')
     .eq('teacher_id',actorId).in('subject_id',ids):{data:[]};
   if(g?.owner_id!==actorId&&g?.curator_id!==actorId&&!assignment?.length)
    return reply(403,{error:'Студент не принадлежит вашим группам'});
   if(g?.owner_id!==actorId&&g?.curator_id!==actorId)
    allowedSubjectIds=(assignment||[]).map(a=>a.subject_id);
  }
  const {data:subjects,error:subjectsError}=await db.from('subjects').select('id,name').eq('group_id',student.group_id);
  if(subjectsError)return reply(500,{error:'Предметы недоступны'});
  const visibleSubjects=(subjects||[]).filter(s=>allowedSubjectIds===null||allowedSubjectIds.includes(s.id));
  const subIds=visibleSubjects.map(s=>s.id);
  const {data:sections,error:sectionsError}=subIds.length?await db.from('sections').select('id,name,subject_id').in('subject_id',subIds):{data:[],error:null};
  if(sectionsError)return reply(500,{error:'Разделы недоступны'});
  const secIds=(sections||[]).map(s=>s.id);
  const {data:tasks,error:tasksError}=secIds.length?await db.from('tasks').select('id,section_id,status').in('section_id',secIds).in('status',['published','archived']):{data:[],error:null};
  if(tasksError)return reply(500,{error:'Задания недоступны'});
  const {data:attempts,error:attemptError}=await db.from('submissions')
    .select('task_id,score,graded').eq('student_id',studentId);
  if(attemptError)return reply(500,{error:'Оценки недоступны'});
  const visible=(tasks||[]),work=(attempts||[]).filter(a=>visible.some(t=>t.id===a.task_id));
  const stats=(sections||[]).map(s=>{
   const ts=visible.filter(t=>t.section_id===s.id);
   const graded=work.filter(a=>ts.some(t=>t.id===a.task_id)&&a.graded&&a.score!=null);
   const mean=graded.length?Math.round(graded.reduce((v,a)=>v+Number(a.score),0)/graded.length):null;
   return {subject:visibleSubjects.find(x=>x.id===s.subject_id)?.name||'Предмет',section:s.name,
    average:mean,completed:work.filter(a=>ts.some(t=>t.id===a.task_id)).length,total:ts.length};
  }).filter(s=>s.total>0);
  const mastered=stats.filter(s=>s.average!==null&&s.average>=80);
  const weak=stats.filter(s=>s.average!==null&&s.average<60);
  const recommendations=[...weak.map(s=>`Повторить раздел «${s.section}», затем выполнить короткое проверочное задание.`),
   ...stats.filter(s=>s.completed<s.total).map(s=>`Завершить задания раздела «${s.section}».`)];
  if(!stats.some(s=>s.average!==null))recommendations.push('Дать диагностическую работу: оценок пока недостаточно.');
  if(!recommendations.length)recommendations.push('Продолжить практику и предложить задания повышенной сложности.');
  const fallback={source:'rules',summary:weak.length?`Есть затруднения в ${weak.length} разделах.`:
    'По оценённым заданиям выраженных пробелов не обнаружено.',mastered,weak,recommendations:recommendations.slice(0,6)};
  const aiKey=Deno.env.get('DEEPSEEK_API_KEY');
  if(!aiKey)return reply(200,fallback);
  try{
   const response=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',
    headers:{'Authorization':'Bearer '+aiKey,'Content-Type':'application/json'},
    body:JSON.stringify({model:'deepseek-flash',thinking:{type:'disabled'},response_format:{type:'json_object'},max_tokens:700,
     messages:[{role:'system',content:'Ты методист колледжа. Ответь JSON с полями summary (до 250 символов) и recommendations (массив до 5 коротких рекомендаций). Анализируй только фактические оценки, не диагностируй личность, не выдавай безоценочные темы за освоенные. Не включай персональные данные.'},
       {role:'user',content:JSON.stringify({sections:stats,graded_count:work.filter(a=>a.graded).length})}]}),
    signal:AbortSignal.timeout(35000)});
   if(response.ok){const raw=await response.json(),parsed=JSON.parse(raw.choices?.[0]?.message?.content||'{}');
    if(typeof parsed.summary==='string'&&Array.isArray(parsed.recommendations))
     return reply(200,{...fallback,source:'deepseek',summary:parsed.summary.slice(0,250),
       recommendations:parsed.recommendations.filter((x:unknown)=>typeof x==='string').slice(0,5).map((x:string)=>x.slice(0,220))});
   }
   console.warn('AI insights fallback; DeepSeek status:',response.status);
  }catch(e){console.warn('AI insights fallback:',e instanceof Error?e.message:'error');}
  return reply(200,fallback);
 }catch(e){console.error('analyze-learning:',e);return reply(500,{error:'Не удалось подготовить анализ'});}
});
