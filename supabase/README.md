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
