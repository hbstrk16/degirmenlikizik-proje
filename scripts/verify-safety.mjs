import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/migrations/202611300001_harden_can_access_student_role.sql', import.meta.url), 'utf8');
const readme = readFileSync(new URL('../supabase/README.md', import.meta.url), 'utf8');
const legacyPolicyMigration = readFileSync(new URL('../supabase/migrations/202611300002_restrict_legacy_values_records_to_teacher.sql', import.meta.url), 'utf8');

const inlineScripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
  .map((match) => match[1])
  .filter((source) => source.trim());
for (const source of inlineScripts) new Function(source);

function extractAsyncFunction(signature) {
  const start = html.indexOf(signature);
  assert.notEqual(start, -1, 'Missing function: ' + signature);
  const next = html.indexOf('\nasync function ', start + signature.length);
  return html.slice(start, next === -1 ? html.length : next);
}

const studentPortal = extractAsyncFunction('async function renderStudentPortal');
const parentPortal = extractAsyncFunction('async function renderParentPortal');
const parentChildReport = extractAsyncFunction('async function loadParentChild');

const noWrites = (source) => !/\.(insert|update|upsert|delete)\s*\(/.test(source);
assert.ok(noWrites(studentPortal), 'Student portal must remain read-only');
assert.ok(noWrites(parentPortal + parentChildReport), 'Parent portal and report must remain read-only');
assert.match(parentPortal, /parent_user_id',userId/, 'Parent relationship query must be scoped to the signed-in user');
assert.match(parentPortal, /\.in\('id',ids\)/, 'Parent student query must be restricted to linked student IDs');

for (const table of ['study_records', 'exam_results', 'attendance_records', 'reading_records']) {
  assert.ok(parentChildReport.includes(table), 'Parent report is missing expected table: ' + table);
}
assert.match(studentPortal, /isReportableEtutRecord\(x\)/, 'Student portal must use the reportable etüt filter');
assert.match(parentChildReport, /isReportableEtutRecord\(x\)/, 'Parent report must use the reportable etüt filter');
assert.match(html, /correct-wrong\/3|Number\(x\.wrong\|\|0\)\/3/, 'Net formula must remain correct - wrong / 3');

for (const name of ['saveStudentAccountLink', 'addParentAccountLink', 'removeParentAccountLink']) {
  assert.match(extractAsyncFunction('async function ' + name), /await ensureTeacherSession\(\)/, name + ' must require a teacher session');
}
assert.match(migration, /current_user_role\(\) = 'student'/, 'Migration must check the student role');
assert.match(migration, /current_user_role\(\) = 'parent'/, 'Migration must check the parent role');
assert.match(readme, /has \*\*not\*\* been applied to the live database/i, 'Documentation must state that the migration is not live');
assert.match(legacyPolicyMigration, /drop policy if exists "authorized read values_records"/i, 'Legacy values policy must be replaced');
assert.match(legacyPolicyMigration, /using \(\(select private\.current_user_role\(\)\) = 'teacher'\)/i, 'Legacy values records must become teacher-readable only');
assert.match(html, /values_records:values/, 'Teacher JSON backup must continue preserving legacy values records');
assert.doesNotMatch(html, /service_role|sb_secret_/, 'Browser code must not contain a service-role or secret key');

console.log('Safety checks passed: JavaScript syntax, read-only portals, parent scoping, etüt filter, net formula, teacher-only account linking, role migration, and no service-role secret.');
