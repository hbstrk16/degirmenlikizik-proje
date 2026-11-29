-- Harden row access so account-role mismatches cannot grant student data access.
-- Review and back up the live project before applying. This file is NOT auto-applied.
begin;

create or replace function private.can_access_student(target_student uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select
    private.current_user_role() = 'teacher'
    or (
      private.current_user_role() = 'student'
      and exists (
        select 1
        from public.students as s
        where s.id = target_student
          and s.auth_user_id = (select auth.uid())
      )
    )
    or (
      private.current_user_role() = 'parent'
      and exists (
        select 1
        from public.parent_student as ps
        where ps.student_id = target_student
          and ps.parent_user_id = (select auth.uid())
      )
    );
$function$;

commit;
