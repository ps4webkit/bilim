-- Run once after 001_college.sql. Safe to run again (IF NOT EXISTS / DROP POLICY IF EXISTS).
alter table public.profiles add column if not exists subjects_text text not null default '';
alter table public.profiles add column if not exists login_name text;
alter table public.groups add column if not exists sort_order int not null default 0;
alter table public.subjects add column if not exists sort_order int not null default 0;
grant update(subjects_text) on public.profiles to authenticated;
-- Keep login_name administrator-controlled. Backfill pilot users if present.
update public.profiles p set login_name=u.email from auth.users u where p.id=u.id and p.login_name is null;
-- Users created before the profile trigger was installed need a profile row.
insert into public.profiles(id,full_name,login_name)
select u.id,coalesce(u.raw_user_meta_data->>'full_name',''),u.email
from auth.users u left join public.profiles p on p.id=u.id where p.id is null;

insert into storage.buckets(id,name,public) values ('teacher-avatars','teacher-avatars',false)
on conflict (id) do nothing;
drop policy if exists avatar_read_own on storage.objects;
drop policy if exists avatar_insert_own on storage.objects;
drop policy if exists avatar_update_own on storage.objects;
drop policy if exists avatar_delete_own on storage.objects;
-- Paths: <teacher_uid>/<random_uuid>.<extension>. Private files only for account owner.
create policy avatar_read_own on storage.objects for select to authenticated using
 (bucket_id='teacher-avatars' and split_part(name,'/',1)=(select auth.uid())::text);
create policy avatar_insert_own on storage.objects for insert to authenticated with check
 (bucket_id='teacher-avatars' and split_part(name,'/',1)=(select auth.uid())::text);
create policy avatar_update_own on storage.objects for update to authenticated using
 (bucket_id='teacher-avatars' and split_part(name,'/',1)=(select auth.uid())::text) with check
 (bucket_id='teacher-avatars' and split_part(name,'/',1)=(select auth.uid())::text);
create policy avatar_delete_own on storage.objects for delete to authenticated using
 (bucket_id='teacher-avatars' and split_part(name,'/',1)=(select auth.uid())::text);
