const router = require('express').Router();
const { z } = require('zod');
const { query, tx } = require('../db');
const { audit } = require('../lib/audit');
const { wrap, httpError, uuid } = require('../lib/http');
const { loadProgress } = require('../services/progress');
const { safeSync } = require('../services/qualification');
const { notifyGraded } = require('../services/assessmentNotify');

// Read-only view of what facilitators see, across ALL stacks: how far grading has got for each assessment, and the
// per-learner submission, score, feedback and publish state. Admins see saved-but-unpublished grades here, labelled as such.
const STATE = (c) => (!c.submitted ? 'not_submitted' : c.gradeState === 'published' ? 'published' : c.gradeState === 'draft' ? 'draft' : 'not_graded');

async function cohortProgress(cohortId) {
  const p = await loadProgress({ cohortId });
  if (!p) throw httpError(404, 'Cohort not found');
  return { ...p, learners: p.learners.filter((l) => l.status !== 'withdrawn') };
}

// One row per assessment and stack: enrolled / submitted / not graded / saved, not published / published.
router.get('/grading/summary', wrap(async (req, res) => {
  const cohortId = uuid(req.query.cohortId);
  const p = await cohortProgress(cohortId);
  const out = new Map();
  for (const a of p.assessments) out.set(a.id, { assessmentId: a.id, weekNumber: a.weekNumber, title: a.title, kind: a.kind, maxScore: a.maxScore, isEnabled: a.isEnabled, stackId: a.stackId, rows: new Map() });
  for (const l of p.learners) {
    for (const c of l.cells) {
      const entry = out.get(c.assessmentId); if (!entry) continue;
      const r = entry.rows.get(l.stackId) || { stackId: l.stackId, stack: l.stack, enrolled: 0, submitted: 0, notGraded: 0, draft: 0, published: 0 };
      r.enrolled += 1;
      const s = STATE(c);
      if (s !== 'not_submitted') r.submitted += 1;
      if (s === 'not_graded') r.notGraded += 1;
      if (s === 'draft') r.draft += 1;
      if (s === 'published') r.published += 1;
      entry.rows.set(l.stackId, r);
    }
  }
  const assessments = [...out.values()].map((e) => ({ ...e, rows: [...e.rows.values()].sort((x, y) => x.stack.localeCompare(y.stack)) })).filter((e) => e.rows.length);
  const draftTotal = assessments.reduce((t, e) => t + e.rows.reduce((u, r) => u + r.draft, 0), 0);
  res.json({ cohort: { id: p.cohort.id, number: p.cohort.number }, draftTotal, assessments });
}));

// The facilitator's grading table for one assessment, optionally for one stack.
router.get('/grading/detail', wrap(async (req, res) => {
  const cohortId = uuid(req.query.cohortId);
  const assessmentId = uuid(req.query.assessmentId);
  const stackId = req.query.stackId ? uuid(req.query.stackId) : null;
  const p = await cohortProgress(cohortId);
  const a = p.assessments.find((x) => x.id === assessmentId);
  if (!a) throw httpError(404, 'Assessment not found');
  const { rows: peers } = await query(
    `select pp.reviewer_id, pl.full_name as partner_name, pd.url as partner_doc_url, sub.tagged_confirmed
     from peer_pairs pp join learners pl on pl.id = pp.partner_id
     left join peer_documents pd on pd.assessment_id = pp.assessment_id and pd.learner_id = pp.partner_id
     left join submissions sub on sub.assessment_id = pp.assessment_id and sub.learner_id = pp.reviewer_id
     where pp.assessment_id = $1`, [assessmentId]);
  const peerBy = new Map(peers.map((r) => [r.reviewer_id, r]));
  const learners = [];
  for (const l of p.learners) {
    if (stackId && l.stackId !== stackId) continue;
    const c = l.cells.find((x) => x.assessmentId === assessmentId);
    if (!c) continue; // the assessment does not apply to this learner's stack
    const pr = peerBy.get(l.id);
    learners.push({
      learnerId: l.id, submissionId: c.submissionId, name: l.name, stack: l.stack, state: STATE(c), url: c.url, submittedAt: c.submittedAt, resubmitted: c.resubmitted,
      score: c.score, maxScore: c.maxScore, feedback: c.feedback, gradedAt: c.gradedAt,
      peer: a.kind !== 'peer_review' ? null : { paired: !!pr, partnerName: pr?.partner_name || null, partnerDocUrl: pr?.partner_doc_url || null, tagged: !!pr?.tagged_confirmed },
    });
  }
  res.json({ assessment: { id: a.id, weekNumber: a.weekNumber, title: a.title, kind: a.kind, maxScore: a.maxScore }, learners });
}));

// Admins can publish or retract a facilitator's saved grade, but never change the score or feedback: grading stays with the
// facilitator. Every change is revisioned and audited.
const actCohort = async (id) => {
  const { rows: [c] } = await query('select id, status from cohorts where id = $1', [id]);
  if (!c) throw httpError(404, 'Cohort not found');
  if (c.status === 'archived') throw httpError(409, 'This cohort is archived, so grades can no longer be changed.');
  return c;
};

const publishSchema = z.object({
  cohortId: z.string().uuid(),
  assessmentId: z.string().uuid().optional(),
  stackId: z.string().uuid().optional(),
  submissionIds: z.array(z.string().uuid()).max(500).optional(),
  all: z.literal(true).optional(), // every saved grade in the cohort: must be asked for explicitly
}).refine((b) => b.assessmentId || b.submissionIds?.length || b.all, { message: 'Choose an assessment, specific submissions, or all' });

// Publishes saved grades in bulk: everything in the cohort (all), one assessment (optionally one stack), or chosen submissions.
router.post('/grading/publish', wrap(async (req, res) => {
  const p = publishSchema.safeParse(req.body);
  if (!p.success) throw httpError(400, p.error.issues[0]?.message || 'Invalid request');
  const b = p.data;
  await actCohort(b.cohortId);
  const rows = await tx(async (c) => {
    const { rows: done } = await c.query(
      `update grades g set published_at = now(), published_by = $2, updated_at = now()
       from submissions sub join assessments a on a.id = sub.assessment_id join learners l on l.id = sub.learner_id
       where g.submission_id = sub.id and a.cohort_id = $1 and g.published_at is null and l.status <> 'withdrawn'
         and ($3::uuid is null or a.id = $3) and ($4::uuid is null or l.stack_id = $4)
         and ($5::uuid[] is null or sub.id = any($5::uuid[]))
       returning g.id, g.score, g.feedback, g.submission_id`, [b.cohortId, req.user.id, b.assessmentId || null, b.stackId || null, b.submissionIds || null]);
    for (const g of done) await c.query('insert into grade_revisions (grade_id, score, feedback, published, changed_by) values ($1,$2,$3,true,$4)', [g.id, g.score, g.feedback, req.user.id]);
    await audit({ db: c, actorId: req.user.id, action: 'grade.publish_admin', entityType: 'cohort', entityId: b.cohortId, details: { count: done.length, assessmentId: b.assessmentId || null, stackId: b.stackId || null }, ip: req.ip });
    return done;
  });
  await safeSync(b.cohortId);
  await notifyGraded(rows.map((g) => g.submission_id)); // learners are emailed once; never blocks the publish
  res.json({ ok: true, published: rows.length });
}));

// Takes published grades back to "saved, not published" (the learner stops seeing them and they leave the totals).
// Always named submissions, never a whole assessment, so it cannot be done by accident.
router.post('/grading/unpublish', wrap(async (req, res) => {
  const p = z.object({ cohortId: z.string().uuid(), submissionIds: z.array(z.string().uuid()).min(1).max(200) }).safeParse(req.body);
  if (!p.success) throw httpError(400, 'Choose at least one submission');
  await actCohort(p.data.cohortId);
  const rows = await tx(async (c) => {
    const { rows: done } = await c.query(
      `update grades g set published_at = null, published_by = null, updated_at = now()
       from submissions sub join assessments a on a.id = sub.assessment_id
       where g.submission_id = sub.id and a.cohort_id = $1 and g.published_at is not null and sub.id = any($2::uuid[])
       returning g.id, g.score, g.feedback`, [p.data.cohortId, p.data.submissionIds]);
    for (const g of done) await c.query('insert into grade_revisions (grade_id, score, feedback, published, changed_by) values ($1,$2,$3,false,$4)', [g.id, g.score, g.feedback, req.user.id]);
    await audit({ db: c, actorId: req.user.id, action: 'grade.unpublish_admin', entityType: 'cohort', entityId: p.data.cohortId, details: { count: done.length }, ip: req.ip });
    return done;
  });
  await safeSync(p.data.cohortId);
  res.json({ ok: true, unpublished: rows.length });
}));

module.exports = router;
