-- 007: the platform calculates grades itself (attendance, assessments, bonus and capstone scores) instead of reading the sheet.
-- ADDITIVE ONLY. Preconditions: 001-006 applied. Rollback: backend/migrations/rollback/007_rollback.sql
--
-- cohorts.grading_source says where a cohort's grades come from:
--   'platform' = calculated here from recorded attendance, published grades, quiz scores and entered scores
--   'sheet'    = the old behaviour (read from the grading sheet)
-- Cohorts numbered below 10 keep 'sheet' so their existing results are not wiped; cohort 10 onwards, and every new cohort,
-- use 'platform'. An admin can switch any cohort either way.

alter table cohorts add column grading_source text not null default 'platform' check (grading_source in ('sheet', 'platform'));
update cohorts set grading_source = 'sheet' where number < 10;

-- The three scores that used to be typed into the sheet and cannot be derived from anything else the platform records.
create table learner_scores (
  learner_id uuid not null references learners(id) on delete cascade,
  component text not null check (component in ('soft_skill', 'bonus_session', 'capstone')),
  score numeric(5, 2) not null check (score >= 0),
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now(),
  primary key (learner_id, component),
  check ((component = 'capstone' and score <= 20) or (component <> 'capstone' and score <= 2.5))
);

alter table learner_scores enable row level security;

-- A capstone group can be created first and its WhatsApp link added afterwards (so groups can be created, balanced, then linked).
alter table capstone_groups alter column whatsapp_url drop not null;
