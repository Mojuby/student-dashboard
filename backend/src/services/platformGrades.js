const { query } = require('../db');
const { buildPlatformData, finalize } = require('../lib/gradeCalc');

// Calculates grades from what the platform records. Returns Map(learnerId -> grade object in the grade page's shape).
// A learner only ever gets PUBLISHED grades (and finished quizzes); attendance comes from the admin's weekly class records.
async function loadCohortGrades(cohortId, { learnerId = null } = {}) {
  const { rows: learners } = await query(
    `select l.id, l.full_name, l.email::text as email, s.name as stack, c.number from learners l
     join stacks s on s.id = l.stack_id join cohorts c on c.id = l.cohort_id
     where l.cohort_id = $1 and l.status <> 'withdrawn' and ($2::uuid is null or l.id = $2)`, [cohortId, learnerId]);
  if (!learners.length) return new Map();
  const [att, asm, man] = await Promise.all([
    query(
      `select r.learner_id, s.week_number, r.status from attendance_records r join attendance_sessions s on s.id = r.session_id
       where s.cohort_id = $1 and s.kind = 'weekly' and ($2::uuid is null or r.learner_id = $2)`, [cohortId, learnerId]),
    query(
      `select x.learner_id, x.week_number, x.score from (
         select s.learner_id, a.week_number, g.score from grades g join submissions s on s.id = g.submission_id join assessments a on a.id = s.assessment_id
          where a.cohort_id = $1 and g.published_at is not null
         union all
         select qa.learner_id, a.week_number, qa.score from quiz_attempts qa join assessments a on a.id = qa.assessment_id where a.cohort_id = $1
       ) x where x.week_number between 1 and 5 and ($2::uuid is null or x.learner_id = $2)`, [cohortId, learnerId]),
    query(
      `select ls.learner_id, ls.component, ls.score from learner_scores ls join learners l on l.id = ls.learner_id
       where l.cohort_id = $1 and ($2::uuid is null or ls.learner_id = $2)`, [cohortId, learnerId]),
  ]);
  const by = (rows) => rows.reduce((m, r) => m.set(r.learner_id, [...(m.get(r.learner_id) || []), r]), new Map());
  const attBy = by(att.rows); const asmBy = by(asm.rows); const manBy = by(man.rows);
  const out = new Map();
  for (const l of learners) {
    const attendance = {}; for (const r of attBy.get(l.id) || []) attendance[r.week_number] = r.status;
    const assessments = {}; for (const r of asmBy.get(l.id) || []) assessments[r.week_number] = Number(r.score);
    const scores = {}; for (const r of manBy.get(l.id) || []) scores[r.component] = Number(r.score);
    out.set(l.id, finalize(buildPlatformData({ name: l.full_name, email: l.email, stack: l.stack, cohortNumber: l.number, attendance, assessments, scores })));
  }
  return out;
}

module.exports = { loadCohortGrades };
