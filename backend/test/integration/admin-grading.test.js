const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, actor } = require('../helpers/harness');

const skip = !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set (needs a LOCAL Postgres whose name contains "test")';
const PW = 'Admin-Grading-Pass-12345';
const ok = (res, code = 200) => assert.equal(res.status, code, `expected ${code}, got ${res.status}: ${res.text}`);
const DOC = (n) => `https://docs.google.com/document/d/admingrading${n}doc000001`;

describe('admin sees and publishes what facilitators grade', { skip }, () => {
  let h; let admin; let cohortId; let bd; let cw; const L = {}; const A = {}; const F = {}; const W = {}; const SUB = {};
  const mkUser = async (email, name, role) => {
    const u = await h.fake.addUser(email, PW);
    await h.db.query('insert into profiles (id,email,full_name,role) values ($1,$2,$3,$4)', [u.id, email, name, role]);
    return u.id;
  };
  const addLearner = async (key, name, stackId) => {
    const email = `${key}@example.test`; const pid = await mkUser(email, name, 'learner');
    L[key] = (await h.db.query(`insert into learners (cohort_id,stack_id,full_name,email,profile_id,status) values ($1,$2,$3,$4,$5,'active') returning id`, [cohortId, stackId, name, email, pid])).rows[0].id;
    A[key] = actor(h.base); ok(await A[key].post('/api/auth/learner/login', { email, password: PW }));
  };
  const addFac = async (key, stackId) => {
    const id = await mkUser(`${key}@example.test`, `Facilitator ${key}`, 'facilitator');
    await h.db.query('insert into facilitator_assignments (facilitator_id, cohort_id, stack_id) values ($1,$2,$3)', [id, cohortId, stackId]);
    F[key] = actor(h.base); ok(await F[key].post('/api/auth/facilitator/login', { email: `${key}@example.test`, password: PW }));
  };
  const week = async (n) => (await h.db.query('select id from assessments where cohort_id = $1 and week_number = $2 and stack_id is null', [cohortId, n])).rows[0].id;
  const inbox = (to) => h.mail.sent.filter((m) => m.to === to);
  const scoresRow = async (key) => (await admin.get(`/api/admin/scores?cohortId=${cohortId}`)).body.learners.find((l) => l.id === L[key]);
  const summary = async () => (await admin.get(`/api/admin/grading/summary?cohortId=${cohortId}`)).body;

  before(async () => {
    h = await boot();
    await mkUser('admin@example.test', 'Admin Person', 'admin');
    bd = (await h.db.query(`insert into stacks (name) values ('Business Development') returning id`)).rows[0].id;
    cw = (await h.db.query(`insert into stacks (name) values ('Content Writing') returning id`)).rows[0].id;
    admin = actor(h.base); ok(await admin.post('/api/auth/admin/login', { email: 'admin@example.test', password: PW }));
    const c = await admin.post('/api/admin/cohorts', { number: 52, week1ClassDate: '2026-10-03', stackIds: [bd, cw] }); ok(c, 201); cohortId = c.body.cohort.id;
    ok(await admin.post(`/api/admin/cohorts/${cohortId}/status`, { status: 'active' }));
    await addLearner('k', 'Khadija Test', bd); await addLearner('m', 'Amidat Test', bd); await addLearner('c', 'Blossom Test', cw);
    await addFac('fbd', bd); await addFac('fcw', cw);
    for (const n of [1, 2, 3]) W[n] = await week(n);
    await h.db.query(`update assessments set opens_at = now() - interval '1 day', due_at = now() + interval '5 day' where cohort_id = $1`, [cohortId]);
    for (const k of ['k', 'm', 'c']) for (const n of [1, 2, 3]) ok(await A[k].put(`/api/learner/assessments/${W[n]}/submission`, { url: DOC(`${k}${n}`) }));
    for (const k of ['k', 'm', 'c']) for (const n of [1, 2, 3]) SUB[`${k}${n}`] = (await h.db.query('select id from submissions where assessment_id = $1 and learner_id = $2', [W[n], L[k]])).rows[0].id;
    const grade = (f, key, score, publish) => f.put(`/api/facilitator/submissions/${SUB[key]}/grade`, { score, feedback: 'ok', publish });
    ok(await grade(F.fbd, 'k1', 4, true));
    for (const key of ['k2', 'k3']) ok(await grade(F.fbd, key, 8, false)); // saved, never published
    ok(await grade(F.fbd, 'm2', 7, false));
    ok(await grade(F.fcw, 'c3', 9, false));
  });
  after(async () => { if (h) await h.close(); });

  it('staff screens call a saved grade "draft", not "graded", while the learner still sees nothing', async () => {
    const d = (await admin.get(`/api/admin/learners/${L.k}`)).body.learner.cells;
    assert.equal(d.find((c) => c.weekNumber === 1).status, 'graded');
    assert.equal(d.find((c) => c.weekNumber === 2).status, 'draft');
    assert.equal(d.find((c) => c.weekNumber === 2).gradeState, 'draft');
    const own = (await A.k.get('/api/learner/overview')).body.assessments;
    assert.notEqual(own.find((c) => c.weekNumber === 2).status, 'graded');
    assert.equal(own.find((c) => c.weekNumber === 2).score, null);
  });

  it('Scores counts only published grades and says which weeks are saved but not published', async () => {
    const r = await scoresRow('k');
    assert.deepEqual([r.assessments.w1, r.assessments.w2, r.assessments.w3], [4, null, null]);
    assert.deepEqual(r.unpublishedWeeks, [2, 3]);
    assert.equal((await admin.get(`/api/admin/scores?cohortId=${cohortId}`)).body.unpublishedTotal, 4);
  });

  it('the grading summary shows every stack with submitted / not graded / saved / published counts', async () => {
    const s = await summary();
    assert.equal(s.draftTotal, 4);
    const w2 = s.assessments.find((a) => a.weekNumber === 2);
    const bdRow = w2.rows.find((r) => r.stack === 'Business Development');
    assert.deepEqual([bdRow.enrolled, bdRow.submitted, bdRow.notGraded, bdRow.draft, bdRow.published], [2, 2, 0, 2, 0]);
    const w1 = s.assessments.find((a) => a.weekNumber === 1).rows.find((r) => r.stack === 'Business Development');
    assert.deepEqual([w1.notGraded, w1.draft, w1.published], [1, 0, 1]);
  });

  it('the detail view shows the facilitator table including saved grades and feedback', async () => {
    const r = await admin.get(`/api/admin/grading/detail?cohortId=${cohortId}&assessmentId=${W[2]}&stackId=${bd}`); ok(r);
    assert.equal(r.body.learners.length, 2);
    const k = r.body.learners.find((l) => l.name === 'Khadija Test');
    assert.deepEqual([k.state, k.score, k.maxScore, k.feedback], ['draft', 8, 10, 'ok']);
    assert.ok(k.submissionId);
  });

  it('only admins can use these routes', async () => {
    for (const f of [F.fbd, A.k]) {
      assert.ok([401, 403].includes((await f.get(`/api/admin/grading/summary?cohortId=${cohortId}`)).status));
      assert.ok([401, 403].includes((await f.post('/api/admin/grading/publish', { cohortId, all: true })).status));
    }
    assert.equal((await summary()).draftTotal, 4, 'nothing changed');
  });

  it('admin can publish selected submissions; the learner is emailed once and the scores update', async () => {
    const before = inbox('k@example.test').length; // the facilitator already published week 1, which emailed once
    ok(await admin.post('/api/admin/grading/publish', { cohortId, submissionIds: [SUB.k2] }));
    assert.equal((await scoresRow('k')).assessments.w2, 8);
    assert.equal(inbox('k@example.test').length, before + 1);
    assert.match(inbox('k@example.test').pop().subject, /graded/);
    assert.deepEqual((await scoresRow('k')).unpublishedWeeks, [3]);
  });

  it('bulk publish by assessment and stack only touches that stack', async () => {
    const r = await admin.post('/api/admin/grading/publish', { cohortId, assessmentId: W[3], stackId: bd }); ok(r);
    assert.equal(r.body.published, 1);
    assert.equal((await scoresRow('k')).assessments.w3, 8);
    assert.equal((await scoresRow('c')).assessments.w3, null, 'Content Writing is untouched');
  });

  it('publish all needs "all: true", then publishes everything saved in the cohort', async () => {
    ok(await admin.post('/api/admin/grading/publish', { cohortId }), 400);
    const r = await admin.post('/api/admin/grading/publish', { cohortId, all: true }); ok(r);
    assert.equal(r.body.published, 2);
    assert.equal((await scoresRow('c')).assessments.w3, 9);
    assert.equal((await summary()).draftTotal, 0);
    ok(await admin.post('/api/admin/grading/publish', { cohortId, all: true })); // nothing left, harmless
    assert.equal(inbox('k@example.test').length, 3, 'week 1, week 2 and week 3: one email per published grade, none repeated');
  });

  it('admin can retract published grades; they leave the scores and the learner view', async () => {
    const r = await admin.post('/api/admin/grading/unpublish', { cohortId, submissionIds: [SUB.k2, SUB.c3] }); ok(r);
    assert.equal(r.body.unpublished, 2);
    assert.equal((await scoresRow('k')).assessments.w2, null);
    assert.equal((await A.k.get('/api/learner/overview')).body.assessments.find((c) => c.weekNumber === 2).score, null);
    assert.equal((await summary()).draftTotal, 2);
    ok(await admin.post('/api/admin/grading/unpublish', { cohortId, submissionIds: [] }), 400);
  });

  it('every admin change is revisioned and audited, and scores cannot be edited by admin', async () => {
    const rev = (await h.db.query(`select count(*)::int as n from grade_revisions gr join grades g on g.id = gr.grade_id where g.submission_id = $1`, [SUB.k2])).rows[0].n;
    assert.equal(rev, 3, 'saved, published, retracted');
    const a = (await h.db.query(`select action from audit_log where action like 'grade.%admin' order by created_at`)).rows.map((x) => x.action);
    assert.ok(a.includes('grade.publish_admin') && a.includes('grade.unpublish_admin'));
    assert.equal((await admin.put(`/api/admin/grading/${SUB.k2}`, { score: 1 })).status, 404);
    assert.equal((await h.db.query('select score::float as s from grades where submission_id = $1', [SUB.k2])).rows[0].s, 8, 'score untouched');
  });

  it('an archived cohort cannot be changed', async () => {
    await h.db.query(`update cohorts set status = 'archived', is_active = false where id = $1`, [cohortId]);
    ok(await admin.post('/api/admin/grading/publish', { cohortId, all: true }), 409);
  });
});
