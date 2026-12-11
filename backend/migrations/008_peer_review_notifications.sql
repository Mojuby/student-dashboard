-- 008: peer review assessments + a log of notification emails (graded / submitted).
-- ADDITIVE ONLY. Preconditions: 001-007 applied. Rollback: backend/migrations/rollback/008_rollback.sql
-- Existing assessments, submissions and grades are not modified. Existing rows keep kind 'assignment' or 'quiz'.

-- 1) A third assessment kind. The CHECK constraint on assessments.kind is replaced, whatever it was named.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'assessments'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%kind%' and pg_get_constraintdef(oid) ilike '%assignment%'
  loop execute format('alter table assessments drop constraint %I', c); end loop;
end $$;
alter table assessments add constraint assessments_kind_check check (kind in ('assignment', 'quiz', 'peer_review'));

-- 2) Pairs: who reviews whose document, per peer review assessment. Set by facilitators.
create table peer_pairs (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references assessments(id) on delete cascade,
  reviewer_id uuid not null references learners(id) on delete cascade,
  partner_id uuid not null references learners(id) on delete cascade,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (assessment_id, reviewer_id),
  check (reviewer_id <> partner_id)
);
create index peer_pairs_partner_idx on peer_pairs (assessment_id, partner_id);

-- 3) Each learner's OWN project document for a peer review assessment (the one their partner edits).
create table peer_documents (
  assessment_id uuid not null references assessments(id) on delete cascade,
  learner_id uuid not null references learners(id) on delete cascade,
  url text not null,
  updated_at timestamptz not null default now(),
  primary key (assessment_id, learner_id)
);

-- 4) The reviewer ticks "I tagged my contributions" when submitting the partner's document link.
alter table submissions add column tagged_confirmed boolean not null default false;

-- 5) One row per notification email already handled, so a repeat publish / resave never emails twice.
-- kind: 'graded' (to the learner), 'submitted' / 'resubmitted' (to facilitators). ref_id = the submission id.
create table notification_log (
  kind text not null check (kind in ('graded', 'submitted', 'resubmitted')),
  ref_id uuid not null,
  recipient text not null,
  status text not null check (status in ('sent', 'dry_run', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  primary key (kind, ref_id, recipient)
);
