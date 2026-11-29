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

This migration is prepared in the repository only. It has **not** been applied to the live database. Before applying it, take a fresh backup, review the SQL against the current live function and RLS policies, then run the account QA checklist in [ACCOUNT_QA.md](./ACCOUNT_QA.md). The migration uses `CREATE OR REPLACE FUNCTION` and does not alter student records or table structure.
