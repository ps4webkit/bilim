-- BilimAI College: learning formats, archived tasks, secure student answer files.
-- Run once after 001-005. Re-running is safe.
alter table public.tasks drop constraint if exists tasks_kind_check;
alter table public.tasks add constraint tasks_kind_check check (kind in (
 'quiz','text','checklist','multi_select','true_false','matching','ordering',
 'fill_blank','image','calculation','situation','photo','voice','document','trainer'));
alter table public.tasks drop constraint if exists tasks_status_check;
alter table public.tasks add constraint tasks_status_check check (status in ('draft','published','archived'));
alter table public.task_answer_keys add column if not exists answer_json jsonb;
grant select on public.tasks,public.submissions,public.task_questions,
 public.task_answer_keys to service_role;
drop policy if exists student_archived_tasks_read on public.tasks;
create policy student_archived_tasks_read on public.tasks for select to authenticated
 using (status='archived' and exists (
  select 1 from public.submissions sub where sub.task_id=tasks.id
    and sub.student_id=(select auth.uid())));

insert into storage.buckets(id,name,public,file_size_limit)
 values ('student-answers','student-answers',false,15728640)
 on conflict (id) do update set public=false,file_size_limit=15728640;

create or replace function public.answer_file_task(path text) returns uuid
 language plpgsql immutable set search_path='' as $$
begin
 return split_part(path,'/',2)::uuid;
exception when invalid_text_representation then return null;
end $$;
create or replace function public.answer_file_for_teacher(path text) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.submissions sub
  where sub.student_id::text=split_part(path,'/',1)
    and sub.task_id=public.answer_file_task(path)
    and sub.answers @> jsonb_build_array(jsonb_build_object('path',path))
    and public.subject_teacher(public.section_subject(public.task_section(sub.task_id)))
 )
$$;
revoke all on function public.answer_file_for_teacher(text) from public;
grant execute on function public.answer_file_for_teacher(text) to authenticated;
drop policy if exists student_answer_upload on storage.objects;
create policy student_answer_upload on storage.objects for insert to authenticated
 with check (bucket_id='student-answers'
   and split_part(name,'/',1)=(select auth.uid())::text
   and public.answer_file_task(name) is not null
   and public.task_visible(public.answer_file_task(name)));
drop policy if exists student_answer_read on storage.objects;
create policy student_answer_read on storage.objects for select to authenticated
 using (bucket_id='student-answers' and
  (split_part(name,'/',1)=(select auth.uid())::text
   or public.answer_file_for_teacher(name)));

-- Scoring runs under the definer; answer keys are never exposed to students.
create or replace function public.submit_task(
 p_task_id uuid,p_answers jsonb,p_started_at timestamptz default null)
returns public.submissions language plpgsql security definer set search_path='' as $$
declare
 t public.tasks%rowtype;
 sub public.submissions%rowtype;
 q public.task_questions%rowtype;
 ans jsonb; expected jsonb; normalized jsonb;
 total int; matched int:=0; result_score int; i int; key_index int;
 numeric_answer numeric; numeric_expected numeric; tolerance numeric;
 file_path text;
begin
 if (select auth.uid()) is null or public.my_role()<>'student' then
  raise exception 'Student sign-in required'; end if;
 select * into t from public.tasks where id=p_task_id and status='published';
 if not found or public.subject_group(public.section_subject(t.section_id))<>public.my_group() then
  raise exception 'Task is unavailable'; end if;
 if t.due_at is not null and now()>t.due_at then raise exception 'Deadline passed'; end if;
 if jsonb_typeof(p_answers)<>'array' then raise exception 'Answers must be an array'; end if;
 if exists(select 1 from public.submissions where task_id=t.id and student_id=(select auth.uid()))
  then raise exception 'Task already submitted'; end if;

 if t.kind in ('quiz','multi_select','true_false','matching','ordering',
               'fill_blank','image','calculation') then
   select count(*) into total from public.task_questions where task_id=t.id;
   if total=0 or jsonb_array_length(p_answers)<>total then
    raise exception 'Incomplete answers'; end if;
   for q in select * from public.task_questions where task_id=t.id order by position loop
    ans:=p_answers->q.position;
    select k.correct_index,k.answer_json into key_index,expected
      from public.task_answer_keys k where k.question_id=q.id;
    if not found then raise exception 'Answer key missing'; end if;
    if t.kind in ('quiz','true_false','matching','image') then
      if jsonb_typeof(ans)<>'number' or ans::text !~ '^[0-9]+$'
        or (ans::text)::int>=jsonb_array_length(q.options) then
        raise exception 'Invalid option'; end if;
      if (ans::text)::int=key_index then matched:=matched+1; end if;
    elsif t.kind='multi_select' then
      if jsonb_typeof(ans)<>'array' or jsonb_array_length(ans)=0 then
       raise exception 'Select at least one option'; end if;
      if exists(select 1 from jsonb_array_elements_text(ans) x
        where x !~ '^[0-9]+$' or x::int>=jsonb_array_length(q.options))
        then raise exception 'Invalid option'; end if;
      select coalesce(jsonb_agg(x::int order by x::int),'[]'::jsonb) into normalized
        from jsonb_array_elements_text(ans) x;
      if normalized=expected and jsonb_array_length(normalized)=
        (select count(distinct x) from jsonb_array_elements_text(ans) x)
        then matched:=matched+1; end if;
    elsif t.kind='ordering' then
      if jsonb_typeof(ans)='array' and ans=expected then
        matched:=matched+1; end if;
    elsif t.kind='fill_blank' then
      if jsonb_typeof(ans)='string' and
        lower(btrim(ans #>> '{}'))=lower(btrim(expected #>> '{}'))
        then matched:=matched+1; end if;
    elsif t.kind='calculation' then
      if jsonb_typeof(ans)='object'
       and (ans->>'value') ~ '^-?[0-9]+([.,][0-9]+)?$'
       and (expected->>'value') ~ '^-?[0-9]+([.,][0-9]+)?$' then
        numeric_answer:=replace(ans->>'value',',','.')::numeric;
        numeric_expected:=replace(expected->>'value',',','.')::numeric;
        tolerance:=coalesce((expected->>'tolerance')::numeric,0);
        if abs(numeric_answer-numeric_expected)<=tolerance
         and lower(btrim(coalesce(ans->>'unit','')))=
             lower(btrim(coalesce(expected->>'unit','')))
         then matched:=matched+1; end if;
      end if;
    end if;
   end loop;
   result_score:=round(100.0*matched/total);
 elsif t.kind in ('checklist','trainer') then
   total:=jsonb_array_length(t.items);
   if total=0 or jsonb_array_length(p_answers)<>total then
    raise exception 'Incomplete checklist'; end if;
   for i in 0..total-1 loop
    if jsonb_typeof(p_answers->i)<>'boolean' then
     raise exception 'Invalid checklist answer'; end if;
   end loop;
   select count(*) into matched from jsonb_array_elements(p_answers) x
      where x.value='true'::jsonb;
   result_score:=round(100.0*matched/total);
 elsif t.kind in ('photo','voice','document') then
   if jsonb_array_length(p_answers)<1 or jsonb_array_length(p_answers)>
      case when t.kind='photo' then 5 else 1 end
      then raise exception 'Attachment required'; end if;
   for i in 0..jsonb_array_length(p_answers)-1 loop
    if jsonb_typeof(p_answers->i)<>'object' then raise exception 'Invalid attachment'; end if;
    file_path:=p_answers->i->>'path';
    if file_path is null or split_part(file_path,'/',1)<>(select auth.uid())::text
     or public.answer_file_task(file_path)<>t.id
     or not exists (select 1 from storage.objects o
        where o.bucket_id='student-answers' and o.name=file_path)
     then raise exception 'Attachment is unavailable'; end if;
   end loop;
   result_score:=null;
 elsif t.kind='situation' then
   if jsonb_array_length(p_answers)<>1 or jsonb_typeof(p_answers->0)<>'object'
      or length(btrim(p_answers->0->>'explanation'))<5
      or not exists(select 1 from jsonb_array_elements_text(t.items) as choice(value)
          where choice.value=p_answers->0->>'choice') then
     raise exception 'Choose a decision and explain it'; end if;
   result_score:=null;
 elsif t.kind='text' then
   if jsonb_array_length(p_answers)<>1
      or length(btrim(p_answers->>0))<5 then
    raise exception 'Answer too short'; end if;
   result_score:=null;
 else raise exception 'Unsupported task type';
 end if;
 insert into public.submissions(task_id,student_id,answers,score,graded,started_at)
 values(t.id,(select auth.uid()),p_answers,result_score,result_score is not null,p_started_at)
 returning * into sub;
 return sub;
end $$;
revoke all on function public.submit_task(uuid,jsonb,timestamptz) from public;
grant execute on function public.submit_task(uuid,jsonb,timestamptz) to authenticated;

