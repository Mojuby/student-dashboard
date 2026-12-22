const router = require('express').Router();
const { z } = require('zod');
const { query, tx } = require('../db');
const { audit } = require('../lib/audit');
const { wrap, httpError, uuid } = require('../lib/http');
const { MAX_SCORE, ATTENDANCE_POINTS } = require('../lib/gradeCalc');
const { loadCohortGrades } = require('../services/platformGrades');
const { syncQualification, safeSync } = require('../services/qualification');
const { performanceOf, suggestGroups } = require('../lib/groupBalance');

const log = (req, action, id, details) => audit({ actorId: req.user.id, action, entityType: 'cohort', entityId: id, details, ip: req.ip });
const cohortOf = async (id) => {
  const { rows: [c] } = await query('select id, number, name, status, grading_source from cohorts where id = $1', [id]);
  if (!c) throw httpError(404, 'Cohort not found');
  return c;
};

// Every learner's calculated grade, with the parts it is made of, plus the three scores an admin enters.
router.get('/scores', wrap(async (req, res) => {
  const c = await cohortOf(uuid(req.query.cohortId));
  const grades = await loadCohortGrades(c.id);
  const { rows: learners } = await query(
    `select l.id, l.full_name, s.name as stack from learners l join stacks s on s.id = l.stack_id where l.cohort_id = $1 and l.status <> 'withdrawn' order by s.name, l.full_name`, [c.id]);
  // Grades a facilitator saved but never published. They are NOT in the totals below until published.
  const { rows: drafts } = await query(
    `select s.learner_id, a.week_number from grades g join submissions s on s.id = g.submission_id join assessments a on a.id = s.assessment_id
     join learners l on l.id = s.learner_id
     where a.cohort_id = $1 and g.published_at is null and g.score is not null and l.status <> 'withdrawn'`, [c.id]);
  const draftBy = new Map();
  for (const d of drafts) draftBy.set(d.learner_id, [...(draftBy.get(d.learner_id) || []), d.week_number].sort((x, y) => x - y));
  res.json({
    cohort: { id: c.id, number: c.number, name: c.name, status: c.status, gradingSource: c.grading_source },
    unpublishedTotal: drafts.length,
    max: { softSkill: MAX_SCORE.soft_skill, bonus: MAX_SCORE.bonus_session, capstone: MAX_SCORE.capstone }, attendancePoints: ATTENDANCE_POINTS,
    learners: learners.map((l) => {
      const g = grades.get(l.id);
      return {
        id: l.id, name: l.full_name, stack: l.stack, attendanceStatus: g.attendanceStatus, attendance: g.attendance, assessments: g.assessments,
        softSkill: g.softSkillBonus, bonus: g.linkedinBonus, capstone: g.capstone,
        attendanceTotal: g.totals.attendance, assessmentTotal: g.totals.assessment, qualificationPoints: g.qualificationPoints,
        total: g.totals.total === null ? null : Number(g.totals.total), grade: g.totals.grade, qualified: g.qualifiedForCapstone,
        unpublishedWeeks: draftBy.get(l.id) || [],
      };
    }),
  });
}));

const num = (max) => z.number().min(0).max(max).nullable().optional();
const scoresSchema = z.object({
  scores: z.array(z.object({ learnerId: z.string().uuid(), softSkill: num(MAX_SCORE.soft_skill), bonus: num(MAX_SCORE.bonus_session), capstone: num(MAX_SCORE.capstone) })).min(1).max(500),
});

// Enter or clear soft-skill (max 2.5), bonus-session (max 2.5) and capstone (max 20) scores. A null clears; leaving a field out keeps it.
router.put('/scores', wrap(async (req, res) => {
  const c = await cohortOf(uuid(req.query.cohortId));
  if (c.status === 'archived') throw httpError(409, 'This cohort is archived, so scores can no longer be changed.');
  const p = scoresSchema.safeParse(req.body);
  if (!p.success) throw httpError(400, `Scores must be numbers: soft skill 0 to ${MAX_SCORE.soft_skill}, bonus session 0 to ${MAX_SCORE.bonus_session}, capstone 0 to ${MAX_SCORE.capstone}`);
  const ids = [...new Set(p.data.scores.map((s) => s.learnerId))];
  const { rows: ok } = await query(`select id from learners where cohort_id = $1 and status <> 'withdrawn' and id = any($2::uuid[])`, [c.id, ids]);
  if (ok.length !== ids.length) throw httpError(400, 'Some of those learners are not in this cohort, or have withdrawn.');
  const map = { softSkill: 'soft_skill', bonus: 'bonus_session', capstone: 'capstone' };
  const changed = await tx(async (client) => {
    let n = 0;
    for (const s of p.data.scores) {
      for (const [field, component] of Object.entries(map)) {
        if (s[field] === undefined) continue;
        if (s[field] === null) n += (await client.query('delete from learner_scores where learner_id = $1 and component = $2', [s.learnerId, component])).rowCount;
        else {
          await client.query(
            `insert into learner_scores (learner_id, component, score, updated_by) values ($1,$2,$3,$4)
             on conflict (learner_id, component) do update set score = excluded.score, updated_by = excluded.updated_by, updated_at = now()`, [s.learnerId, component, s[field], req.user.id]);
          n++;
        }
      }
    }
    await audit({ db: client, actorId: req.user.id, action: 'scores.save', entityType: 'cohort', entityId: c.id, details: { learners: ids.length, changes: n }, ip: req.ip });
    return n;
  });
  await safeSync(c.id);
  res.json({ ok: true, changes: changed });
}));

// Where this cohort's grades come from. Switching to the platform recalculates immediately.
router.post('/cohorts/:id/grading-source', wrap(async (req, res) => {
  const c = await cohortOf(uuid(req.params.id));
  const p = z.object({ source: z.enum(['sheet', 'platform']) }).safeParse(req.body);
  if (!p.success) throw httpError(400, 'Choose sheet or platform');
  await query('update cohorts set grading_source = $2 where id = $1', [c.id, p.data.source]);
  await log(req, 'cohort.grading_source', c.id, { from: c.grading_source, to: p.data.source });
  const counts = p.data.source === 'platform' ? await safeSync(c.id) : null;
  res.json({ ok: true, source: p.data.source, ...(counts || {}) });
}));

router.post('/cohorts/:id/recalculate', wrap(async (req, res) => {
  const c = await cohortOf(uuid(req.params.id));
  if (c.grading_source !== 'platform') throw httpError(409, 'This cohort still uses the grading sheet. Switch it to platform grading first.');
  const counts = await syncQualification(c.id);
  await log(req, 'cohort.recalculate', c.id, counts);
  res.json({ ok: true, ...counts });
}));

// Creates several CROSS-FUNCTIONAL groups (open to every stack) in one go: "Group 1", "Group 2", ... Links can be added afterwards.
router.post('/groups/bulk', wrap(async (req, res) => {
  const c = await cohortOf(uuid(req.query.cohortId));
  if (c.status === 'archived') throw httpError(409, 'This cohort is archived.');
  const p = z.object({ count: z.number().int().min(1).max(20), prefix: z.string().trim().min(1).max(60).default('Group') }).safeParse(req.body);
  if (!p.success) throw httpError(400, 'Choose how many groups to create (1 to 20)');
  const created = await tx(async (client) => {
    const { rows } = await client.query('select name from capstone_groups where cohort_id = $1', [c.id]);
    const taken = new Set(rows.map((r) => r.name)); const out = [];
    for (let n = 1; out.length < p.data.count && n < 200; n++) {
      const name = `${p.data.prefix} ${n}`;
      if (taken.has(name)) continue;
      const { rows: [g] } = await client.query('insert into capstone_groups (cohort_id, stack_id, name) values ($1, null, $2) returning id, name', [c.id, name]);
      out.push(g);
    }
    await audit({ db: client, actorId: req.user.id, action: 'group.create_bulk', entityType: 'cohort', entityId: c.id, details: { count: out.length }, ip: req.ip });
    return out;
  });
  res.status(201).json({ groups: created });
}));

// A SUGGESTION only (nothing is saved): where the qualified learners who have no group yet could go so that every group has a similar
// size, a similar average performance and a mix of stacks. The admin reviews it and applies it with the normal assign action.
router.get('/groups/suggestion', wrap(async (req, res) => {
  const c = await cohortOf(uuid(req.query.cohortId));
  if (c.grading_source !== 'platform') throw httpError(409, 'Suggestions use the platform\'s calculated scores. Switch this cohort to platform grading first.');
  const [grades, groups, members, learners] = await Promise.all([
    loadCohortGrades(c.id),
    query('select id, name, stack_id from capstone_groups where cohort_id = $1 order by created_at', [c.id]),
    query(`select m.group_id, m.learner_id, s.name as stack from capstone_members m join learners l on l.id = m.learner_id join stacks s on s.id = l.stack_id where l.cohort_id = $1`, [c.id]),
    query(`select l.id, l.full_name, l.stack_id, s.name as stack, l.capstone_qualified,
                  exists (select 1 from capstone_members m where m.learner_id = l.id) as grouped
           from learners l join stacks s on s.id = l.stack_id where l.cohort_id = $1 and l.status <> 'withdrawn'`, [c.id]),
  ]);
  if (!groups.rows.length) throw httpError(409, 'Create the groups first, then ask for a suggestion.');
  const waiting = learners.rows.filter((l) => l.capstone_qualified === true && !l.grouped)
    .map((l) => ({ id: l.id, name: l.full_name, stack: l.stack, stackId: l.stack_id, score: performanceOf(grades.get(l.id)) ?? 0 }));
  const result = suggestGroups(
    groups.rows.map((g) => ({ id: g.id, name: g.name, stackId: g.stack_id, members: members.rows.filter((m) => m.group_id === g.id).map((m) => ({ stack: m.stack, score: performanceOf(grades.get(m.learner_id)) ?? 0 })) })),
    waiting);
  res.json({ ...result, qualifiedWaiting: waiting.length, notQualified: learners.rows.filter((l) => l.capstone_qualified !== true).length });
}));

module.exports = router;
