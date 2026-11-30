-- Run once after the existing BilimAI migrations. Safe to run again.
-- Edge Functions query these tables using the service role.
grant select, update on public.profiles to service_role;
grant select on public.sections, public.subjects, public.groups,
 public.subject_teachers to service_role;
