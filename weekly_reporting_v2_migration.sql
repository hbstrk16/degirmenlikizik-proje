-- Weekly student reporting v2: period, Sunday return, teacher review, and delivery queue.
-- Additive only: existing student, study, exam, reading, and attendance records are untouched.

create table if not exists public.weekly_report_periods (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'open'
    check (status in ('open','closed','review','approved','sending','sent','needs_attention')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint weekly_report_periods_valid_range check (starts_at < ends_at),
  constraint weekly_report_periods_unique_range unique (starts_at, ends_at)
);

create table if not exists public.weekly_permission_returns (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.weekly_report_periods(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  return_status text not null check (return_status in ('on_time','late','absent')),
  return_at timestamptz,
  permission_status text not null default 'permitted'
    check (permission_status in ('permitted','unpermitted','not_applicable')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (period_id, student_id),
  constraint weekly_permission_return_time_check check (
    (return_status = 'absent' and return_at is null)
    or (return_status in ('on_time','late') and return_at is not null)
  )
);

create table if not exists public.weekly_parent_contacts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null unique references public.students(id) on delete cascade,
  parent_name text,
  email text,
  phone_e164 text,
  email_enabled boolean not null default false,
  whatsapp_enabled boolean not null default false,
  email_consent_at timestamptz,
  whatsapp_consent_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint weekly_parent_contact_email_format check (
    email is null or email = '' or position('@' in email) > 1
  ),
  constraint weekly_parent_contact_phone_length check (
    phone_e164 is null or phone_e164 = '' or length(phone_e164) between 8 and 20
  )
);

create table if not exists public.weekly_student_reports (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.weekly_report_periods(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  report_payload jsonb not null default '{}'::jsonb,
  html_snapshot text,
  teacher_evaluation text not null default '',
  next_week_goal text not null default '',
  status text not null default 'draft'
    check (status in ('draft','pending_review','approved','sent','needs_attention')),
  generated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (period_id, student_id)
);

create table if not exists public.weekly_group_reports (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null unique references public.weekly_report_periods(id) on delete cascade,
  report_payload jsonb not null default '{}'::jsonb,
  html_snapshot text,
  status text not null default 'draft'
    check (status in ('draft','pending_review','approved','sent','needs_attention')),
  generated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.weekly_report_deliveries (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.weekly_student_reports(id) on delete cascade,
  channel text not null check (channel in ('email','whatsapp')),
  recipient text not null,
  status text not null default 'queued'
    check (status in ('queued','sent','failed','skipped')),
  provider_message_id text,
  error_message text,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  queued_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (report_id, channel)
);

create index if not exists weekly_permission_returns_period_idx
  on public.weekly_permission_returns(period_id, student_id);
create index if not exists weekly_student_reports_period_idx
  on public.weekly_student_reports(period_id, student_id);
create index if not exists weekly_report_deliveries_status_idx
  on public.weekly_report_deliveries(status, queued_at);

alter table public.weekly_report_periods enable row level security;
alter table public.weekly_permission_returns enable row level security;
alter table public.weekly_parent_contacts enable row level security;
alter table public.weekly_student_reports enable row level security;
alter table public.weekly_group_reports enable row level security;
alter table public.weekly_report_deliveries enable row level security;

grant select, insert, update, delete on table
  public.weekly_report_periods,
  public.weekly_permission_returns,
  public.weekly_parent_contacts,
  public.weekly_student_reports,
  public.weekly_group_reports,
  public.weekly_report_deliveries
to authenticated;
revoke all on table
  public.weekly_report_periods,
  public.weekly_permission_returns,
  public.weekly_parent_contacts,
  public.weekly_student_reports,
  public.weekly_group_reports,
  public.weekly_report_deliveries
from anon;

drop policy if exists "teacher manages weekly report periods" on public.weekly_report_periods;
create policy "teacher manages weekly report periods"
on public.weekly_report_periods for all to authenticated
using (private.current_user_role() = 'teacher')
with check (private.current_user_role() = 'teacher');

drop policy if exists "teacher manages weekly permission returns" on public.weekly_permission_returns;
create policy "teacher manages weekly permission returns"
on public.weekly_permission_returns for all to authenticated
using (private.current_user_role() = 'teacher')
with check (private.current_user_role() = 'teacher');

drop policy if exists "teacher manages weekly parent contacts" on public.weekly_parent_contacts;
create policy "teacher manages weekly parent contacts"
on public.weekly_parent_contacts for all to authenticated
using (private.current_user_role() = 'teacher')
with check (private.current_user_role() = 'teacher');

drop policy if exists "teacher manages weekly student reports" on public.weekly_student_reports;
create policy "teacher manages weekly student reports"
on public.weekly_student_reports for all to authenticated
using (private.current_user_role() = 'teacher')
with check (private.current_user_role() = 'teacher');

drop policy if exists "linked parent reads sent weekly student reports" on public.weekly_student_reports;
create policy "linked parent reads sent weekly student reports"
on public.weekly_student_reports for select to authenticated
using (
  status = 'sent'
  and private.can_access_student(student_id)
  and private.current_user_role() in ('parent','student')
);

drop policy if exists "teacher manages weekly group reports" on public.weekly_group_reports;
create policy "teacher manages weekly group reports"
on public.weekly_group_reports for all to authenticated
using (private.current_user_role() = 'teacher')
with check (private.current_user_role() = 'teacher');

drop policy if exists "teacher manages weekly report deliveries" on public.weekly_report_deliveries;
create policy "teacher manages weekly report deliveries"
on public.weekly_report_deliveries for all to authenticated
using (private.current_user_role() = 'teacher')
with check (private.current_user_role() = 'teacher');
