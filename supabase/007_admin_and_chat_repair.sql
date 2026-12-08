-- BilimAI College: restore administrator writes and messaging on existing projects.
-- Safe to run again. Run after 001 and 003. Does not remove learning records.
alter table public.profiles add column if not exists active boolean not null default true;
alter table public.profiles add column if not exists category text not null default '';
alter table public.profiles add column if not exists phone text not null default '';
alter table public.profiles add column if not exists position text not null default '';
alter table public.profiles add column if not exists subjects_text text not null default '';
alter table public.profiles add column if not exists login_name text;
alter table public.groups add column if not exists curator_id uuid references public.profiles(id) on delete set null;
alter table public.groups add column if not exists sort_order int not null default 0;
alter table public.subjects add column if not exists sort_order int not null default 0;

-- RLS helpers must read profiles as the function owner, independent of the
-- caller's table grants and of the profiles policy itself.
create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles
  where id=(select auth.uid()) and active is true
$$;
create or replace function public.my_group() returns uuid
language sql stable security definer set search_path = '' as $$
  select group_id from public.profiles
  where id=(select auth.uid()) and active is true
$$;
create or replace function public.group_teacher(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when public.my_role()='admin' then
    exists(select 1 from public.groups where id=gid)
  when public.my_role()='teacher' then
    exists(select 1 from public.groups g where g.id=gid
      and (g.owner_id=(select auth.uid()) or g.curator_id=(select auth.uid())))
    or exists(select 1 from public.subjects s
      join public.subject_teachers st on st.subject_id=s.id
      where s.group_id=gid and st.teacher_id=(select auth.uid()))
  else false end
$$;
create or replace function public.subject_teacher(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when public.my_role()='admin' then
    exists(select 1 from public.subjects where id=sid)
  when public.my_role()='teacher' then
    exists(select 1 from public.subjects s
      join public.groups g on g.id=s.group_id
      where s.id=sid and g.owner_id=(select auth.uid()))
    or exists(select 1 from public.subject_teachers st
      where st.subject_id=sid and st.teacher_id=(select auth.uid()))
  else false end
$$;
revoke all on function public.my_role(), public.my_group(),
  public.group_teacher(uuid), public.subject_teacher(uuid) from public;
grant execute on function public.my_role(), public.my_group(),
  public.group_teacher(uuid), public.subject_teacher(uuid) to authenticated;

grant select on public.profiles to authenticated;
grant update(subjects_text,category,phone,position) on public.profiles to authenticated;
grant select,update on public.profiles to service_role;
grant select,insert,update,delete on public.academic_years,public.specialties,
 public.groups,public.subjects,public.subject_teachers,public.sections,
 public.materials,public.tasks,public.task_questions,public.task_answer_keys
 to authenticated;
grant select on public.sections,public.subjects,public.groups,
 public.subject_teachers to service_role;

alter table public.academic_years enable row level security;
alter table public.specialties enable row level security;
alter table public.groups enable row level security;
alter table public.subjects enable row level security;
alter table public.subject_teachers enable row level security;
alter table public.sections enable row level security;
alter table public.materials enable row level security;
alter table public.tasks enable row level security;
alter table public.task_questions enable row level security;
alter table public.task_answer_keys enable row level security;
alter table public.profiles enable row level security;

-- Policies are permissive by default. Existing teacher and student rules stay.
drop policy if exists admin_profiles_read on public.profiles;
create policy admin_profiles_read on public.profiles for select to authenticated
  using (public.my_role()='admin');
drop policy if exists staff_directory_read on public.profiles;
create policy staff_directory_read on public.profiles for select to authenticated
 using (
   (public.my_role() in ('teacher','admin') and role in ('teacher','admin'))
   or (public.my_role()='student' and role='admin')
   or (public.my_role()='student' and role='teacher' and exists (
     select 1 from public.groups g where g.id=public.my_group()
       and (g.owner_id=profiles.id or g.curator_id=profiles.id
         or exists (select 1 from public.subjects s
            join public.subject_teachers st on st.subject_id=s.id
            where s.group_id=g.id and st.teacher_id=profiles.id)))));
drop policy if exists admin_years on public.academic_years;
create policy admin_years on public.academic_years for all to authenticated
  using (public.my_role()='admin') with check (public.my_role()='admin');
drop policy if exists admin_specialties on public.specialties;
create policy admin_specialties on public.specialties for all to authenticated
  using (public.my_role()='admin') with check (public.my_role()='admin');
drop policy if exists admin_groups on public.groups;
create policy admin_groups on public.groups for all to authenticated
  using (public.my_role()='admin') with check (public.my_role()='admin');
drop policy if exists admin_subjects on public.subjects;
create policy admin_subjects on public.subjects for all to authenticated
  using (public.my_role()='admin') with check (public.my_role()='admin');
drop policy if exists admin_sections on public.sections;
create policy admin_sections on public.sections for all to authenticated
  using (public.my_role()='admin') with check (public.my_role()='admin');
drop policy if exists admin_subject_teachers on public.subject_teachers;
create policy admin_subject_teachers on public.subject_teachers for all to authenticated
  using (public.my_role()='admin') with check (
    public.my_role()='admin' and exists (
      select 1 from public.profiles p where p.id=teacher_id
      and p.role='teacher' and p.active));
drop policy if exists curator_group_read on public.groups;
create policy curator_group_read on public.groups for select to authenticated
 using (curator_id=(select auth.uid()));
drop policy if exists curator_profiles_read on public.profiles;
create policy curator_profiles_read on public.profiles for select to authenticated
 using (public.my_role()='teacher' and group_id in
   (select id from public.groups where curator_id=(select auth.uid())));
drop policy if exists student_subject_teachers_read on public.subject_teachers;
create policy student_subject_teachers_read on public.subject_teachers for select to authenticated
 using (public.my_role()='student'
   and public.subject_group(subject_id)=public.my_group());
-- Admin content is available through subject_teacher, including keys and grading.

create table if not exists public.portal_messages (
 id uuid primary key default gen_random_uuid(),
 sender_id uuid not null references public.profiles(id),
 recipient_id uuid not null references public.profiles(id),
 subject_id uuid references public.subjects(id) on delete set null,
 body text not null default '', file_path text, file_name text,
 is_announcement boolean not null default false,
 read_at timestamptz, created_at timestamptz not null default now(),
 constraint message_has_content check (length(trim(body))>0 or file_path is not null),
 constraint message_body_limit check (length(body)<=4000)
);
create index if not exists portal_messages_recipient_idx
 on public.portal_messages(recipient_id,created_at desc);
create index if not exists portal_messages_sender_idx
 on public.portal_messages(sender_id,created_at desc);

create or replace function public.can_portal_message(target uuid, selected_subject uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.profiles sender
 join public.profiles receiver on receiver.id=target
 where sender.id=(select auth.uid()) and sender.active and receiver.active
 and sender.id<>receiver.id and (
   sender.role='admin'
   or (sender.role='teacher' and (
      receiver.role in ('teacher','admin')
      or (receiver.role='student' and exists (
        select 1 from public.groups g where g.id=receiver.group_id
        and (g.owner_id=sender.id or g.curator_id=sender.id
         or exists(select 1 from public.subjects s
           join public.subject_teachers st on st.subject_id=s.id
           where s.group_id=g.id and st.teacher_id=sender.id))))))
   or (sender.role='student' and (
      receiver.role='admin'
      or (receiver.role='teacher' and selected_subject is not null
        and exists(select 1 from public.subjects s
          join public.groups g on g.id=s.group_id
          where s.id=selected_subject and g.id=sender.group_id
          and (g.owner_id=receiver.id or g.curator_id=receiver.id
            or exists(select 1 from public.subject_teachers st
              where st.subject_id=s.id and st.teacher_id=receiver.id))))))
 ))
$$;
revoke all on function public.can_portal_message(uuid,uuid) from public;
grant execute on function public.can_portal_message(uuid,uuid) to authenticated;
alter table public.portal_messages enable row level security;
drop policy if exists message_read_participant on public.portal_messages;
create policy message_read_participant on public.portal_messages for select to authenticated
 using (sender_id=(select auth.uid()) or recipient_id=(select auth.uid()));
drop policy if exists message_send_allowed on public.portal_messages;
create policy message_send_allowed on public.portal_messages for insert to authenticated
 with check (sender_id=(select auth.uid())
   and public.can_portal_message(recipient_id,subject_id)
   and (not is_announcement or public.my_role()='admin')
   and (file_path is null or split_part(file_path,'/',1)=(select auth.uid())::text));
drop policy if exists message_mark_read on public.portal_messages;
create policy message_mark_read on public.portal_messages for update to authenticated
 using (recipient_id=(select auth.uid()))
 with check (recipient_id=(select auth.uid()));
revoke all on public.portal_messages from anon,authenticated;
grant select,insert on public.portal_messages to authenticated;
grant update(read_at) on public.portal_messages to authenticated;

insert into storage.buckets(id,name,public,file_size_limit)
 values ('portal-chat-files','portal-chat-files',false,10485760)
 on conflict(id) do update set public=false,file_size_limit=10485760;
drop policy if exists portal_file_upload on storage.objects;
create policy portal_file_upload on storage.objects for insert to authenticated
 with check (bucket_id='portal-chat-files'
   and split_part(name,'/',1)=(select auth.uid())::text);
drop policy if exists portal_file_read on storage.objects;
create policy portal_file_read on storage.objects for select to authenticated
 using (bucket_id='portal-chat-files' and exists (
   select 1 from public.portal_messages m where m.file_path=name
     and (m.sender_id=(select auth.uid()) or m.recipient_id=(select auth.uid()))));
