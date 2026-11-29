-- Keep legacy values-education records available to teachers for historical review and backup,
-- but remove student/parent SELECT access because this section is no longer part of their portals.
-- This migration changes access policy only; it does not delete or modify any records.
begin;

drop policy if exists "authorized read values_records" on public.values_records;

create policy "teacher reads values_records"
on public.values_records
for select
to authenticated
using ((select private.current_user_role()) = 'teacher');

commit;
