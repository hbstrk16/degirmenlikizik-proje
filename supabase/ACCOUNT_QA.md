# Student and parent account QA checklist

This checklist is for the live Supabase project after the teacher has provisioned test accounts. Do not use real student credentials in screenshots, logs, or issue comments.

## Preconditions

- [ ] Export a fresh teacher JSON backup and store it securely.
- [ ] Confirm the teacher account still has role `teacher`.
- [ ] Create one test student Auth user and one test parent Auth user through Supabase Authentication.
- [ ] Create matching `public.profiles` rows using each Auth user's exact UUID and role (`student` / `parent`).
- [ ] Use a designated test student record, not a real student's record, for the first end-to-end test.
- [ ] Link the student profile in **Öğrenciler → Öğrenci ve veli hesaplarını eşleştir**.
- [ ] Link the parent profile to the same designated test student.

## Teacher account

- [ ] Teacher can open the student list and account linking panel.
- [ ] Existing student profile appears under student account choices.
- [ ] Existing parent profile appears under parent account choices.
- [ ] Teacher can link the student profile to exactly one student row.
- [ ] The same student profile cannot be linked to a second student row.
- [ ] Teacher can link one parent to more than one student when explicitly intended.
- [ ] Teacher can remove a parent/student link after confirmation.
- [ ] Refreshing the page preserves saved links.
- [ ] No existing student, study, exam, reading, or attendance rows are changed by linking.

## Student account

- [ ] Student signs in with their own Auth credentials.
- [ ] Student sees only the student portal, not teacher navigation or data-entry controls.
- [ ] Student sees only the student record whose `auth_user_id` matches their Auth UUID.
- [ ] Study records, exam results, reading records, attendance, and targets load for the linked student.
- [ ] Student with no linked record sees the unlinked-account message.
- [ ] Student cannot insert, update, or delete any education record through the browser client.
- [ ] Signing out returns to the login screen.

## Parent account

- [ ] Parent signs in with their own Auth credentials.
- [ ] Parent sees only the parent portal, not teacher navigation or data-entry controls.
- [ ] Parent sees only students connected through `parent_student`.
- [ ] A parent linked to multiple children can switch between them.
- [ ] Weekly report uses reportable test-etüt records and the existing net formula.
- [ ] Parent with no links sees the unlinked-account message.
- [ ] Parent cannot insert, update, or delete education records through the browser client.
- [ ] Removing a parent link prevents that parent from reading the student's protected records after refresh/session re-query.
- [ ] Signing out returns to the login screen.

## Negative / isolation tests

- [ ] A student account cannot read another student's record by changing a URL, DOM value, or query parameter.
- [ ] A parent cannot read a student who is not linked to that parent.
- [ ] Student and parent accounts cannot SELECT legacy `values_records`; teacher access and JSON backup remain available.
- [ ] A parent cannot write to `parent_student`, `students`, or education tables.
- [ ] A student cannot write to `students`, `parent_student`, or education tables.
- [ ] An authenticated account without a valid `profiles` row cannot enter any portal.
- [ ] An account with an unknown role is rejected and signed out.
- [ ] A student-role profile cannot be used as a parent link, and a parent-role profile cannot be used as a student link.

## Completion criteria

Do not merge or deploy until all relevant checks above pass with test accounts and the teacher confirms the report/PDF flow on an iPhone browser. Record only pass/fail and sanitized error messages; never record passwords, access tokens, or full Auth UUIDs in the checklist.
