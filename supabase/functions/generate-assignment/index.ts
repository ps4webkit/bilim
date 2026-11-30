import { createClient } from 'npm:@supabase/supabase-js@2';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const reply = (status: number, value: object) =>
  new Response(JSON.stringify(value), { status, headers });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Sign in required' });
  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const deepseekKey = Deno.env.get('DEEPSEEK_API_KEY');
  if (!projectUrl || !serviceKey) return reply(500, { error: 'Server is not configured' });
  if (!deepseekKey) return reply(503, { error: 'Ключ DeepSeek ещё не добавлен в секреты Supabase.' });
  const admin = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signedIn, error: authError } = await admin.auth.getUser(token);
  if (authError || !signedIn.user) return reply(401, { error: 'Invalid session' });
  const { data: actor, error: profileError } = await admin.from('profiles')
    .select('role,active').eq('id', signedIn.user.id).maybeSingle();
  if (profileError) {
    console.error('generate-assignment profile lookup failed:', profileError);
    return reply(500, { error: 'Не удалось проверить роль пользователя: ' + profileError.message });
  }
  const account = signedIn.user.email || signedIn.user.id;
  if (!actor) return reply(403, { error: 'Профиль для ' + account + ' не найден.' });
  if (!actor.active) return reply(403, { error: 'Учётная запись ' + account + ' отключена.' });
  if (!['teacher','admin'].includes(actor.role))
    return reply(403, { error: 'Вход выполнен как ' + account + '. Текущая роль: ' + actor.role + '. Нужна роль teacher или admin.' });
  try {
    const input = await req.json();
    const sectionId = String(input.section_id||'');
    const topic = String(input.topic||'').trim().slice(0,700);
    const kind = String(input.kind||'quiz');
    const count = Math.min(10, Math.max(2, Number(input.count)||5));
    if (!topic || !['quiz','text','checklist'].includes(kind))
      return reply(400, { error: 'Укажите тему и вид задания.' });
    const { data: sec, error: secError } = await admin.from('sections').select('id,name,subject_id')
      .eq('id', sectionId).maybeSingle();
    if (secError) return reply(500, { error: 'Не удалось прочитать раздел: ' + secError.message });
    if (!sec) return reply(404, { error: 'Раздел не найден. Обновите страницу и выберите раздел снова.' });
    const { data: course, error: courseError } = await admin.from('subjects').select('id,name,group_id')
      .eq('id', sec.subject_id).maybeSingle();
    if (courseError) return reply(500, { error: 'Не удалось прочитать предмет: ' + courseError.message });
    if (!course) return reply(404, { error: 'Предмет раздела не найден' });
    if (actor.role !== 'admin') {
      const { data: group, error: groupError } = await admin.from('groups').select('owner_id')
        .eq('id', course.group_id).maybeSingle();
      if (groupError) return reply(500, { error: 'Не удалось прочитать группу: ' + groupError.message });
      const { data: assignment, error: assignmentError } = await admin.from('subject_teachers').select('teacher_id')
        .eq('subject_id', course.id).eq('teacher_id', signedIn.user.id).maybeSingle();
      if (assignmentError) return reply(500, { error: 'Не удалось проверить назначение преподавателя: ' + assignmentError.message });
      if (group?.owner_id !== signedIn.user.id && !assignment)
        return reply(403, { error: 'Предмет вам не назначен' });
    }

    const schema = kind==='quiz'
      ? '{ "title":"...", "instruction":"...", "questions":[{"prompt":"...","options":["...","...","..."],"correct_index":0}] }'
      : kind==='checklist'
      ? '{ "title":"...", "items":["шаг 1","шаг 2","шаг 3"] }'
      : '{ "title":"...", "instruction":"Развёрнутая задача с критериями выполнения" }';
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method:'POST',
      headers:{'Authorization':'Bearer '+deepseekKey,'Content-Type':'application/json'},
      body:JSON.stringify({
        model:'deepseek-flash', thinking:{type:'disabled'},
        messages:[
          {role:'system',content:'Ты методист колледжа Казахстана. Ответь строго JSON по образцу: '+schema+
            '. Составь корректное учебное задание на русском языке. Не включай данные студентов. Для опасных производственных действий делай акцент на правилах безопасности. Правильные варианты распределяй случайно.'},
          {role:'user',content:`Предмет: ${course.name}. Раздел: ${sec.name}. Тема и требования преподавателя: ${topic}. Вид: ${kind}. Количество вопросов или пунктов: ${count}. Верни JSON.`},
        ],
        response_format:{type:'json_object'}, max_tokens:3500, stream:false,
      }),
      signal:AbortSignal.timeout(90000),
    });
    if (!response.ok) {
      let apiError: { error?: { message?: string } } | null = null;
      try { apiError = await response.json(); } catch { /* Upstream may return non-JSON. */ }
      const detail = String(apiError?.error?.message || '').trim().slice(0, 240);
      const reason = ({
        400:'Параметры запроса не приняты.',
        401:'Авторизация API отклонена. Проверьте ключ в Edge Functions → Secrets.',
        402:'На балансе API DeepSeek недостаточно средств.',
        422:'Параметры запроса не поддерживаются.',
        429:'Превышен лимит запросов. Повторите позже.',
      } as Record<number,string>)[response.status] || 'Сервис временно недоступен.';
      console.error('DeepSeek API error:', response.status, detail);
      return reply(502, { error: `DeepSeek (HTTP ${response.status}): ${reason}${detail ? ' ' + detail : ''}` });
    }
    const result = await response.json();
    if (result.choices?.[0]?.finish_reason==='length')
      return reply(502, { error: 'Ответ ИИ слишком длинный. Уменьшите количество вопросов.' });
    const content = result.choices?.[0]?.message?.content;
    if (!content?.trim()) return reply(502, { error: 'ИИ вернул пустой ответ. Повторите запрос.' });
    const draft = JSON.parse(content);
    if (!draft || typeof draft.title!=='string' || !draft.title.trim())
      throw new Error('Некорректный заголовок');
    const clean: Record<string,unknown> = {
      section_id:sectionId,kind,title:draft.title.trim().slice(0,160),
      instruction:String(draft.instruction||'').trim().slice(0,3000),status:'draft',
    };
    if(kind==='quiz'){
      if(!Array.isArray(draft.questions)||draft.questions.length<1||draft.questions.length>10)
        throw new Error('Некорректный список вопросов');
      clean.questions=draft.questions.map((q: Record<string,unknown>)=>{
        const options=Array.isArray(q.options)?q.options.map(x=>String(x).trim().slice(0,300)):[];
        const index=Number(q.correct_index);
        if(!String(q.prompt||'').trim()||options.length!==3||options.some(x=>!x)||
           !Number.isInteger(index)||index<0||index>2)
          throw new Error('Некорректный вопрос или правильный ответ');
        return {prompt:String(q.prompt).trim().slice(0,450),options,correct_index:index};
      });
    } else if(kind==='checklist'){
      if(!Array.isArray(draft.items)||draft.items.length<2||draft.items.length>12)
        throw new Error('Некорректный чек-лист');
      clean.items=draft.items.map((x:unknown)=>String(x).trim().slice(0,300)).filter(Boolean);
    } else if(String(clean.instruction).length<20)throw new Error('Условие задания слишком короткое');
    return reply(200, { draft:clean });
  } catch (e) {
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
      return reply(504, { error: 'DeepSeek не ответил за 90 секунд. Повторите запрос с меньшим числом вопросов.' });
    return reply(502, { error:'Не удалось подготовить черновик: '+(e instanceof Error?e.message:'Ошибка') });
  }
});
