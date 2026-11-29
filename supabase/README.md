# Supabase project notes

## Live project safety

The SQL in [schema.sql](./schema.sql) is a historical bootstrap draft. **Do not run it against the live project.** The live database has evolved beyond that file and contains additional tables and columns.

Current live tables include:

- `students`, `profiles`, `parent_student`
- `study_records`, `exam_results`, `exam_targets`, `exam_target_snapshots`
- `reading_records`, `attendance_records`, `saturday_lesson_ratings`
- `exam_comparison_groups`, `teacher_study_plans`, `values_records`

The application uses Supabase project ref `rcznuwejtkwgdruegspi`. The live database is managed separately from this GitHub repository.

## Change policy

1. Never drop or recreate live tables to refresh the application.
2. Inspect the current columns, constraints, indexes, and RLS policies before changing the database.
3. Prefer additive, reversible migrations.
4. Back up the education records before a schema change.
5. Verify RLS and application reads/writes after each migration.

The teacher dashboard's JSON backup export is intended as an additional application-level backup. Store exported files securely because they contain student information.

## Student and parent account setup

The teacher panel can link existing Auth accounts to student records. It does not create Auth users or set passwords from the browser.

1. In Supabase Dashboard, open **Authentication → Users** and invite/create the student or parent user using the institution's approved process.
2. Copy that Auth user's UUID.
3. In **Table Editor → public.profiles**, insert a row with:
   - `id`: the exact Auth user UUID
   - `full_name`: the display name
   - `role`: exactly `student` or `parent`
   - `created_at`: leave the default
4. Sign in to the site with the teacher account and use **Öğrenciler → Öğrenci ve veli hesaplarını eşleştir**.
5. Link a student profile to the matching student. Link a parent profile to one or more student records as appropriate.

Important safeguards:

- Never change the teacher profile's role as part of account setup.
- Never place a Supabase service-role key in GitHub Pages or browser JavaScript.
- Never store or share passwords in `profiles` or student records. Use Supabase Auth invitations/password-reset flows.
- A profile row must reference an existing Auth user UUID; do not invent UUIDs.
- The student account link is stored in `students.auth_user_id`; parent links are stored in `parent_student`.
- Do not execute the historical `schema.sql` against the live project to create these records.

## Prepared account-access hardening migration

`migrations/202611300001_harden_can_access_student_role.sql` tightens the existing `private.can_access_student(uuid)` helper so:
- teachers retain access to all student records;
- a student can access a student row only when the profile role is `student` and `students.auth_user_id = auth.uid()`;
- a parent can access a student row only when the profile role is `parent` and a matching `parent_student` link exists.

**Applied to the live database on 2026-11-30.** Post-application verification confirmed teacher/student/parent role checks, `anon` EXECUTE denied, and `authenticated` EXECUTE retained. The migration does not alter student records or table structure. Complete the account QA checklist in [ACCOUNT_QA.md](./ACCOUNT_QA.md) before creating student/parent accounts.

## Read-only RLS review (2026-11-30)

A read-only inspection of the live database confirmed that every public base table currently has row-level security enabled. The active access model is:

- Student-linked education tables use `private.can_access_student(student_id)` for SELECT; INSERT, UPDATE, and DELETE policies are teacher-role-only.
- The `students` table uses the same helper for SELECT and teacher-only write policies.
- `parent_student` lets a parent read only their own relationship rows; relationship writes are teacher-only.
- `profiles` allows a user to read their own profile and teachers to read profiles; profile writes are teacher-only.
- `exam_comparison_groups` is scoped to the owning teacher account.
- `teacher_study_plans` and `saturday_lesson_ratings` are teacher-only.

The live `private.can_access_student(uuid)` function is currently SECURITY DEFINER, STABLE, owned by `postgres`, and configured with an empty search path. Its current ACL denies EXECUTE to `anon` and grants it to `authenticated`. The prepared `CREATE OR REPLACE FUNCTION` migration keeps the existing signature, so PostgreSQL preserves the function's existing owner and privileges; review those again after any future replacement.

One legacy-data observation: `values_records` still has a linked-student/parent SELECT policy through `private.can_access_student(student_id)`, even though the current student and parent portal code does not query or display that table. Its rows are retained and the teacher backup still exports them. The migration `migrations/202611300002_restrict_legacy_values_records_to_teacher.sql` replaced that SELECT policy with a teacher-only policy on 2026-11-30. Post-application verification confirmed that the only SELECT policy is teacher-only. It preserves every existing row and keeps teacher backup access.

The audit used read-only catalog queries only. No live tables, policies, functions, or records were modified.

## Prepared legacy-record access migration

`migrations/202611300002_restrict_legacy_values_records_to_teacher.sql` removes linked student/parent SELECT access to the retired `values_records` section and grants SELECT to teachers only. It does not delete or modify records. The teacher's JSON backup continues to include this historical table. **Applied to the live database on 2026-11-30.** The policy was queried after application to confirm teacher-only SELECT access. Existing rows were not deleted or modified.

## Supabase advisor findings (2026-11-30)

- **Security warning:** leaked-password protection is disabled. This does not mean a password was leaked; it means Auth is not rejecting passwords already found in breach datasets. Supabase documents this option as available on Pro plans and above. If the project is on the Free plan, keep the warning documented and strengthen the available password settings (minimum length of at least 8 characters and the strongest available character requirements). Do not place password values in source control or chat.
- **Performance information:** the advisor reported eight unused indexes. These are informational findings, not proof that the indexes are unnecessary. Do not drop them without a longer usage review and query-plan analysis.

No Auth configuration or indexes were changed during this review.


## Live deployment status (2026-11-30)

- Application changes from PR #25 were squash-merged into `main` (merge commit `b3532e295efba7e850a722248343b38609564693`).
- Both access-control migrations were applied to Supabase project `rcznuwejtkwgdruegspi` and verified from the live catalog.
- No student or parent Auth users were created; the project currently has one teacher profile and no student/parent profiles.
- Existing student records, exam results, attendance, reading data, and study records were not modified by these migrations.
- Browser/iPhone visual verification remains a manual follow-up.
