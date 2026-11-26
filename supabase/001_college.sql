-- BilimAI College: run once in Supabase SQL Editor on a NEW project.
-- All student data requires Auth. Promote teachers using the SQL in SETUP.md.
create extension if not exists pgcrypto;

create table public.academic_years (
  id uuid primary key default gen_random_uuid(), label text not null,
  owner_id uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table public.specialties (
  id uuid primary key default gen_random_uuid(), code text, name text not null,
  owner_id uuid not null references auth.users(id)
);
create table public.groups (
  id uuid primary key default gen_random_uuid(), name text not null,
  year_id uuid not null references public.academic_years(id),
  specialty_id uuid not null references public.specialties(id),
  owner_id uuid not null references auth.users(id)
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '', role text not null default 'student'
    check (role in ('teacher','student','admin')),
  group_id uuid references public.groups(id), avatar_path text,
  created_at timestamptz not null default now()
);
create table public.subjects (
  id uuid primary key default gen_random_uuid(), group_id uuid not null references public.groups(id),
  name text not null, created_by uuid not null references auth.users(id)
);
create table public.subject_teachers (
  subject_id uuid not null references public.subjects(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id),
  primary key (subject_id, teacher_id)
);
create table public.sections (
  id uuid primary key default gen_random_uuid(), subject_id uuid not null references public.subjects(id),
  name text not null, sort_order int not null default 0
);
create table public.materials (
  id uuid primary key default gen_random_uuid(), section_id uuid not null references public.sections(id),
  title text not null, body text not null default '', source_url text, file_path text,
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(), section_id uuid not null references public.sections(id),
  title text not null, kind text not null check (kind in ('quiz','text','checklist')),
  instruction text, items jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft','published')),
  due_at timestamptz, created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table public.task_questions (
  id uuid primary key default gen_random_uuid(), task_id uuid not null references public.tasks(id) on delete cascade,
  position int not null, prompt text not null, options jsonb not null,
  unique(task_id,position), check (jsonb_typeof(options) = 'array')
);
-- The correct answers MUST be separate from student-readable questions.
create table public.task_answer_keys (
  question_id uuid primary key references public.task_questions(id) on delete cascade,
  correct_index int not null check (correct_index >= 0)
);
create table public.task_reads (
  student_id uuid not null references public.profiles(id),
  task_id uuid not null references public.tasks(id) on delete cascade,
  first_opened_at timestamptz not null default now(), primary key(student_id,task_id)
);
create table public.submissions (
  id uuid primary key default gen_random_uuid(), task_id uuid not null references public.tasks(id),
  student_id uuid not null references public.profiles(id), answers jsonb not null,
  score int check (score between 0 and 100), graded boolean not null default false,
  started_at timestamptz, submitted_at timestamptz not null default now(),
  unique(task_id,student_id)
);
create index on public.profiles(group_id);
create index on public.subjects(group_id);
create index on public.sections(subject_id);
create index on public.materials(section_id);
create index on public.tasks(section_id,status);
create index on public.submissions(student_id);

-- A signup creates a student profile. Only an administrator promotes a teacher.
create function public.create_profile_for_user() returns trigger language plpgsql security definer
set search_path = '' as $$ begin
  insert into public.profiles(id,full_name) values (new.id,coalesce(new.raw_user_meta_data->>'full_name',''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.create_profile_for_user();

-- SECURITY DEFINER helpers run without RLS recursion; keep search_path fixed.
create function public.my_role() returns text language sql stable security definer set search_path = ''
as $$ select role from public.profiles where id = (select auth.uid()) $$;
create function public.my_group() returns uuid language sql stable security definer set search_path = ''
as $$ select group_id from public.profiles where id = (select auth.uid()) $$;
create function public.group_teacher(gid uuid) returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.groups g where g.id=gid and g.owner_id=(select auth.uid()))
 or exists(select 1 from public.subjects s join public.subject_teachers st on st.subject_id=s.id
 where s.group_id=gid and st.teacher_id=(select auth.uid())) $$;
create function public.subject_teacher(sid uuid) returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.subjects s join public.groups g on g.id=s.group_id
 where s.id=sid and g.owner_id=(select auth.uid())) or exists(
 select 1 from public.subject_teachers st where st.subject_id=sid and st.teacher_id=(select auth.uid())) $$;
create function public.section_subject(sec uuid) returns uuid language sql stable security definer set search_path = ''
as $$ select subject_id from public.sections where id=sec $$;
create function public.subject_group(sid uuid) returns uuid language sql stable security definer set search_path = ''
as $$ select group_id from public.subjects where id=sid $$;
create function public.task_section(tid uuid) returns uuid language sql stable security definer set search_path = ''
as $$ select section_id from public.tasks where id=tid $$;
create function public.task_visible(tid uuid) returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.tasks t join public.sections sec on sec.id=t.section_id
 join public.subjects s on s.id=sec.subject_id where t.id=tid and
 (public.subject_teacher(s.id) or (t.status='published' and s.group_id=public.my_group()))) $$;

alter table public.academic_years enable row level security;
alter table public.specialties enable row level security;
alter table public.groups enable row level security;
alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.subject_teachers enable row level security;
alter table public.sections enable row level security;
alter table public.materials enable row level security;
alter table public.tasks enable row level security;
alter table public.task_questions enable row level security;
alter table public.task_answer_keys enable row level security;
alter table public.task_reads enable row level security;
alter table public.submissions enable row level security;

create policy year_read on public.academic_years for select to authenticated using (
 owner_id=(select auth.uid()) or id in (select year_id from public.groups where id=public.my_group())
 or id in (select year_id from public.groups where public.group_teacher(id)));
create policy year_write on public.academic_years for all to authenticated using
 (owner_id=(select auth.uid()) and public.my_role()='teacher') with check
 (owner_id=(select auth.uid()) and public.my_role()='teacher');
create policy specialty_read on public.specialties for select to authenticated using (
 owner_id=(select auth.uid()) or id in (select specialty_id from public.groups where id=public.my_group())
 or id in (select specialty_id from public.groups where public.group_teacher(id)));
create policy specialty_write on public.specialties for all to authenticated using
 (owner_id=(select auth.uid()) and public.my_role()='teacher') with check
 (owner_id=(select auth.uid()) and public.my_role()='teacher');
create policy group_read on public.groups for select to authenticated using
 (id=public.my_group() or public.group_teacher(id));
create policy group_write on public.groups for all to authenticated using
 (owner_id=(select auth.uid()) and public.my_role()='teacher') with check
 (owner_id=(select auth.uid()) and public.my_role()='teacher'
 and exists(select 1 from public.academic_years y where y.id=year_id and y.owner_id=(select auth.uid()))
 and exists(select 1 from public.specialties sp where sp.id=specialty_id and sp.owner_id=(select auth.uid())));
create policy profile_read on public.profiles for select to authenticated using
 (id=(select auth.uid()) or (group_id is not null and public.group_teacher(group_id)));
create policy profile_update_own on public.profiles for update to authenticated using
 (id=(select auth.uid())) with check (id=(select auth.uid()));
create policy subject_read on public.subjects for select to authenticated using
 (group_id=public.my_group() or public.group_teacher(group_id));
create policy subject_write on public.subjects for all to authenticated using
 (public.group_teacher(group_id) and public.my_role()='teacher') with check
 (public.group_teacher(group_id) and public.my_role()='teacher' and created_by=(select auth.uid()));
create policy subject_teachers_read on public.subject_teachers for select to authenticated using
 (teacher_id=(select auth.uid()) or public.subject_teacher(subject_id));
create policy subject_teachers_write on public.subject_teachers for all to authenticated using
 (exists(select 1 from public.subjects s join public.groups g on g.id=s.group_id
 where s.id=subject_id and g.owner_id=(select auth.uid()))) with check
 (exists(select 1 from public.subjects s join public.groups g on g.id=s.group_id
 where s.id=subject_id and g.owner_id=(select auth.uid()))
 and exists(select 1 from public.profiles p where p.id=teacher_id and p.role='teacher'));
create policy section_read on public.sections for select to authenticated using
 (public.subject_teacher(subject_id) or public.subject_group(subject_id)=public.my_group());
create policy section_write on public.sections for all to authenticated using
 (public.subject_teacher(subject_id)) with check (public.subject_teacher(subject_id));
create policy material_read on public.materials for select to authenticated using
 (public.subject_teacher(public.section_subject(section_id)) or
 public.subject_group(public.section_subject(section_id))=public.my_group());
create policy material_write on public.materials for all to authenticated using
 (public.subject_teacher(public.section_subject(section_id))) with check
 (public.subject_teacher(public.section_subject(section_id)) and created_by=(select auth.uid()));
create policy task_read on public.tasks for select to authenticated using
 (public.subject_teacher(public.section_subject(section_id)) or
 (status='published' and public.subject_group(public.section_subject(section_id))=public.my_group()));
create policy task_write on public.tasks for all to authenticated using
 (public.subject_teacher(public.section_subject(section_id))) with check
 (public.subject_teacher(public.section_subject(section_id)) and created_by=(select auth.uid()));
create policy question_read on public.task_questions for select to authenticated using
 (public.task_visible(task_id));
create policy question_write on public.task_questions for all to authenticated using
 (public.subject_teacher(public.section_subject(public.task_section(task_id)))) with check
 (public.subject_teacher(public.section_subject(public.task_section(task_id))));
create policy key_teacher_only on public.task_answer_keys for all to authenticated using
 (public.subject_teacher(public.section_subject(public.task_section(
 (select task_id from public.task_questions q where q.id=question_id))))) with check
 (public.subject_teacher(public.section_subject(public.task_section(
 (select task_id from public.task_questions q where q.id=question_id)))));
create policy reads_select on public.task_reads for select to authenticated using
 (student_id=(select auth.uid()) or public.subject_teacher(public.section_subject(public.task_section(task_id))));
create policy reads_insert on public.task_reads for insert to authenticated with check
 (student_id=(select auth.uid()) and public.task_visible(task_id) and public.my_role()='student');
create policy submission_read on public.submissions for select to authenticated using
 (student_id=(select auth.uid()) or public.subject_teacher(public.section_subject(public.task_section(task_id))));
create policy submission_grade on public.submissions for update to authenticated using
 (public.subject_teacher(public.section_subject(public.task_section(task_id)))) with check
 (public.subject_teacher(public.section_subject(public.task_section(task_id))));

-- Limit profile edits to non-privileged columns; RLS alone does not protect role updates.
revoke all on public.academic_years,public.specialties,public.groups,public.profiles,
 public.subjects,public.subject_teachers,public.sections,public.materials,public.tasks,
 public.task_questions,public.task_answer_keys,public.task_reads,public.submissions
 from anon, authenticated;
grant select,insert,update,delete on public.academic_years,public.specialties,public.groups,
 public.subjects,public.subject_teachers,public.sections,public.materials,public.tasks,
 public.task_questions,public.task_answer_keys to authenticated;
grant select on public.profiles to authenticated;
grant update(full_name,avatar_path) on public.profiles to authenticated;
grant select,insert on public.task_reads to authenticated;
grant select on public.submissions to authenticated;
grant update(score,graded) on public.submissions to authenticated;

-- Grade quiz answers on the SERVER; students never receive task_answer_keys.
create function public.submit_task(p_task_id uuid,p_answers jsonb,p_started_at timestamptz default null)
returns public.submissions language plpgsql security definer set search_path = '' as $$
declare t public.tasks%rowtype; sub public.submissions%rowtype;
  total int; matched int; chosen int; result_score int; i int;
begin
  if (select auth.uid()) is null or public.my_role()<>'student' then
    raise exception 'Student sign-in required'; end if;
  select * into t from public.tasks where id=p_task_id and status='published';
  if not found or public.subject_group(public.section_subject(t.section_id))<>public.my_group() then
    raise exception 'Task is unavailable'; end if;
  if t.due_at is not null and now()>t.due_at then raise exception 'Deadline passed'; end if;
  if jsonb_typeof(p_answers)<>'array' then raise exception 'Answers must be an array'; end if;
  if t.kind='quiz' then
    select count(*) into total from public.task_questions where task_id=t.id;
    if total=0 or jsonb_array_length(p_answers)<>total then raise exception 'Incomplete quiz'; end if;
    matched:=0;
    for i in 0..total-1 loop
      if p_answers->>i !~ '^[0-9]+$' then raise exception 'Invalid answer'; end if;
      chosen:=(p_answers->>i)::int;
      if not exists (select 1 from public.task_questions q where q.task_id=t.id and q.position=i
                     and chosen<jsonb_array_length(q.options)) then raise exception 'Invalid option'; end if;
      if exists (select 1 from public.task_questions q join public.task_answer_keys k on k.question_id=q.id
                 where q.task_id=t.id and q.position=i and k.correct_index=chosen) then matched:=matched+1; end if;
    end loop;
    result_score:=round(100.0*matched/total);
  elsif t.kind='checklist' then
    total:=jsonb_array_length(t.items);
    if total=0 or jsonb_array_length(p_answers)<>total then raise exception 'Incomplete checklist'; end if;
    for i in 0..total-1 loop
      if jsonb_typeof(p_answers->i)<>'boolean' then raise exception 'Invalid checklist answer'; end if;
    end loop;
    select count(*) into matched from jsonb_array_elements(p_answers) a where a.value='true'::jsonb;
    result_score:=round(100.0*matched/total);
  else
    if jsonb_array_length(p_answers)<>1 or length(trim(p_answers->>0))<5 then
      raise exception 'Answer too short'; end if;
    result_score:=null;
  end if;
  insert into public.submissions(task_id,student_id,answers,score,graded,started_at)
  values(t.id,(select auth.uid()),p_answers,result_score,t.kind<>'text',p_started_at)
  returning * into sub;
  return sub;
end $$;
revoke all on function public.submit_task(uuid,jsonb,timestamptz) from public;
grant execute on function public.submit_task(uuid,jsonb,timestamptz) to authenticated;

-- Private files use <subject_uuid>/<file_uuid>/<original_filename> as their object path.
insert into storage.buckets(id,name,public) values ('course-files','course-files',false)
on conflict (id) do nothing;
create function public.path_subject(path text) returns uuid language plpgsql immutable set search_path = ''
as $$ begin return split_part(path,'/',1)::uuid; exception when invalid_text_representation then return null; end $$;
create policy course_files_read on storage.objects for select to authenticated using
 (bucket_id='course-files' and (public.subject_teacher(public.path_subject(name)) or
 public.subject_group(public.path_subject(name))=public.my_group()));
create policy course_files_insert on storage.objects for insert to authenticated with check
 (bucket_id='course-files' and public.subject_teacher(public.path_subject(name)));
create policy course_files_update on storage.objects for update to authenticated using
 (bucket_id='course-files' and public.subject_teacher(public.path_subject(name))) with check
 (bucket_id='course-files' and public.subject_teacher(public.path_subject(name)));
create policy course_files_delete on storage.objects for delete to authenticated using
 (bucket_id='course-files' and public.subject_teacher(public.path_subject(name)));
