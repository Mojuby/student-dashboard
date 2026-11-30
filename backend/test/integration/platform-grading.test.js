const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, actor } = require('../helpers/harness');

const skip = !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set (needs a LOCAL Postgres whose name contains "test")';
const PW = 'Grading-Pass-12345';
const WA = 'https://chat.whatsapp.com/ABCDEFGHIJKLMNOP';
const ok = (res, code = 200) => assert.equal(res.status, code, `expected ${code}, got ${res.status}: ${res.text}`);
const DOC = (n) => `https://docs.google.com/document/d/grading${n}doc000001`;

describe('the platform calculates grades, attendance and capstone qualification (no sheet)', { skip }, () => {
  let h; let admin; let cohortId; let pm; let da; let sessions;
  const L = {}; const A = {}; const F = {};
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
  const mark = (week, byKey) => admin.put(`/api/admin/attendance/sessions/${sessions[week - 1].id}/records`, { records: Object.entries(byKey).map(([k, status]) => ({ learnerId: L[k], status })) });
  const dash = async (key) => (await A[key].get('/api/learner/dashboard')).body;
  const qualCol = async (key) => (await h.db.query('select capstone_qualified from learners where id = $1', [L[key]])).rows[0].capstone_qualified;
  const w1 = async () => (await h.db.query(`select id from assessments where cohort_id = $1 and week_number = 1 and stack_id is null`, [cohortId])).rows[0].id;

  before(async () => {
    h = await boot();
    await mkUser('admin@example.test', 'Admin Person', 'admin');
    pm = (await h.db.query(`insert into stacks (name) values ('Product Management') returning id`)).rows[0].id;
    da = (await h.db.query(`insert into stacks (name) values ('Data Analysis') returning id`)).rows[0].id;
    admin = actor(h.base); ok(await admin.post('/api/auth/admin/login', { email: 'admin@example.test', password: PW }));
    const c = await admin.post('/api/admin/cohorts', { number: 41, week1ClassDate: '2026-10-03', stackIds: [pm, da] }); ok(c, 201); cohortId = c.body.cohort.id;
    ok(await admin.post(`/api/admin/cohorts/${cohortId}/status`, { status: 'active' }));
    await addLearner('a', 'Ada Alpha', pm); await addLearner('b', 'Bola Bravo', pm); await addLearner('c', 'Chidi Charlie', da); await addLearner('d', 'Dayo Delta', da);
    await addFac('fpm', pm); await addFac('fda', da);
    await h.db.query(`update assessments set opens_at = now() - interval '1 day', due_at = now() + interval '5 day' where cohort_id = $1`, [cohortId]);
    ok(await admin.post(`/api/admin/attendance/sessions/ensure?cohortId=${cohortId}`, {}));
    sessions = (await admin.get(`/api/admin/attendance/sessions?cohortId=${cohortId}`)).body.sessions.filter((s) => s.kind === 'weekly');
  });
  after(async () => { if (h) await h.close(); });

  it('new cohorts are graded by the platform; the migration leaves older cohorts on the sheet', async () => {
    assert.equal((await h.db.query('select grading_source from cohorts where id = $1', [cohortId])).rows[0].grading_source, 'platform');
  });

  describe('attendance recorded by the admin is what learners see (present 5, late 4, excused 3, absent 0)', () => {
    it('calculates points per week without reading any sheet', async () => {
      // no grading sheet exists for this cohort in the test: the dashboard must not need one
      await mark(1, { a: 'present' }); await mark(2, { a: 'late' }); await mark(3, { a: 'excused' }); await mark(4, { a: 'absent' }); await mark(5, { a: 'present' }); await mark(6, { a: 'present' });
      const d = await dash('a');
      assert.deepEqual(d.attendance, { class1: 5, class2: 4, class3: 3, class4: 0, class5: 5, class6: 5 });
      assert.deepEqual(d.attendanceStatus, { class1: 'present', class2: 'late', class3: 'excused', class4: 'absent', class5: 'present', class6: 'present' });
      assert.equal(d.totals.attendance, 22); assert.equal(d.totals.total, '22.00'); assert.equal(d.hasScores, true);
      assert.equal(d.qualificationPoints, 17, 'week 6 attendance is not part of the qualification points');
      assert.equal(d.qualifiedForCapstone, false);
    });
    it('shows "nothing recorded" as nothing, never as zero or as not-qualified', async () => {
      const d = await dash('c');
      assert.equal(d.hasScores, false); assert.equal(d.totals.total, null); assert.equal(d.totals.grade, null);
      assert.equal(d.attendance.class1, null); assert.equal(d.qualifiedForCapstone, null);
      assert.equal(await qualCol('c'), null);
    });
  });

  describe('assessments: only PUBLISHED grades count, and the capstone threshold is exactly 30', () => {
    it('counts a published grade, ignores a draft, and flips to qualified at exactly 30 points', async () => {
      await mark(1, { b: 'present' }); await mark(2, { b: 'present' }); await mark(3, { b: 'present' }); await mark(4, { b: 'present' }); await mark(5, { b: 'present' }); // 25
      const asm = await w1();
      ok(await A.b.put(`/api/learner/assessments/${asm}/submission`, { url: DOC(1) }));
      const sub = (await h.db.query('select id from submissions where learner_id = $1', [L.b])).rows[0].id;
      ok(await F.fpm.put(`/api/facilitator/submissions/${sub}/grade`, { score: 5 })); // saved as a draft
      assert.equal((await dash('b')).assessments.w1, null, 'a draft is invisible to the learner and to the total');
      assert.equal(await qualCol('b'), false);
      ok(await F.fpm.put(`/api/facilitator/submissions/${sub}/grade`, { score: 4, publish: true }));
      assert.equal((await dash('b')).qualificationPoints, 29); assert.equal(await qualCol('b'), false, '29 is not enough');
      ok(await F.fpm.put(`/api/facilitator/submissions/${sub}/grade`, { score: 5, publish: true }));
      const d = await dash('b');
      assert.equal(d.qualificationPoints, 30); assert.equal(d.qualifiedForCapstone, true, '30 is enough (inclusive)'); assert.equal(await qualCol('b'), true);
      assert.equal(d.totals.total, '30.00');
    });
    it('counts a finished quiz', async () => {
      const q = (await admin.post(`/api/admin/assessments?cohortId=${cohortId}`, { weekNumber: 2, stackId: da, kind: 'quiz', title: 'DA quiz', maxScore: 10, opensAtLocal: '2026-10-10T00:00', dueAtLocal: '2026-10-25T23:59' })).body.id;
      await h.db.query(`update assessments set opens_at = now() - interval '1 day', due_at = now() + interval '5 day' where id = $1`, [q]);
      ok(await admin.put(`/api/admin/assessments/${q}/quiz`, { questions: [{ prompt: 'Pick the right one', qtype: 'single', options: [{ id: 'a', text: 'Right' }, { id: 'b', text: 'Wrong' }], correct: ['a'], points: 1 }] }));
      const qs = (await A.c.get(`/api/learner/assessments/${q}/quiz`)).body.questions;
      ok(await A.c.post(`/api/learner/assessments/${q}/quiz`, { answers: { [qs[0].id]: ['a'] } }), 201);
      assert.equal((await dash('c')).assessments.w2, 10);
    });
  });

  describe('scores only an admin can enter: soft skill, bonus session and capstone', () => {
    it('validates the limits and rejects strangers', async () => {
      const put = (scores) => admin.put(`/api/admin/scores?cohortId=${cohortId}`, { scores });
      assert.equal((await put([{ learnerId: L.a, capstone: 21 }])).status, 400, 'capstone is out of 20');
      assert.equal((await put([{ learnerId: L.a, softSkill: 2.6 }])).status, 400, 'soft skill is out of 2.5');
      assert.equal((await put([{ learnerId: L.a, bonus: -1 }])).status, 400);
      assert.equal((await put([{ learnerId: '00000000-0000-0000-0000-000000000000', capstone: 5 }])).status, 400);
      assert.equal((await A.a.put(`/api/admin/scores?cohortId=${cohortId}`, { scores: [{ learnerId: L.a, capstone: 5 }] })).status, 401, 'learners cannot');
    });
    it('adds them to the total and the final grade, and lets an admin clear them', async () => {
      ok(await admin.put(`/api/admin/scores?cohortId=${cohortId}`, { scores: [{ learnerId: L.a, softSkill: 2.5, bonus: 2.5, capstone: 20 }] }));
      const d = await dash('a');
      assert.equal(d.totals.total, '47.00'); // 22 attendance + 2.5 + 2.5 + 20
      assert.equal(d.finalGrade, 'C'); assert.equal(d.softSkillBonus, 2.5); assert.equal(d.capstone, 20);
      const row = (await admin.get(`/api/admin/scores?cohortId=${cohortId}`)).body.learners.find((x) => x.name === 'Ada Alpha');
      assert.deepEqual({ total: row.total, grade: row.grade, pts: row.qualificationPoints, soft: row.softSkill, cap: row.capstone }, { total: 47, grade: 'C', pts: 19.5, soft: 2.5, cap: 20 });
      ok(await admin.put(`/api/admin/scores?cohortId=${cohortId}`, { scores: [{ learnerId: L.a, capstone: null }] }));
      assert.equal((await dash('a')).capstone, null); assert.equal((await dash('a')).totals.total, '27.00');
      // keep Ada as the "not qualified" learner for the group tests (19.5 points)
    });
  });

  describe('qualification is calculated, not typed in', () => {
    it('cannot be set by hand, and can be recalculated', async () => {
      assert.equal((await admin.patch(`/api/admin/learners/${L.b}/capstone`, { qualified: false })).status, 409);
      const r = await admin.post(`/api/admin/cohorts/${cohortId}/capstone-qualification/sync`, {}); ok(r);
      assert.ok(r.body.qualified >= 1 && r.body.qualified + r.body.notQualified + r.body.unknown === 4);
      assert.deepEqual((await admin.post(`/api/admin/cohorts/${cohortId}/recalculate`, {})).body.qualified, r.body.qualified);
    });
    it('makes Chidi (Data Analysis) qualified too, so a mixed-stack group is possible', async () => {
      for (const w of [1, 2, 3, 4, 5]) await mark(w, { c: 'present' }); // 25 + quiz 10 (week 2) = 35
      assert.equal(await qualCol('c'), true);
    });
  });

  describe('capstone groups: cross-functional, qualified learners only', () => {
    let g1; let g2;
    it('assigns qualified learners from different stacks to one group, and refuses anyone not qualified', async () => {
      g1 = (await admin.post(`/api/admin/groups?cohortId=${cohortId}`, { name: 'Group 1', whatsappUrl: WA, stackId: null })).body.id;
      g2 = (await admin.post(`/api/admin/groups?cohortId=${cohortId}`, { name: 'Group 2', whatsappUrl: WA, stackId: null })).body.id;
      ok(await admin.put(`/api/admin/groups/${g1}/members`, { learnerIds: [L.b, L.c] }));
      const bad = await admin.put(`/api/admin/groups/${g1}/members`, { learnerIds: [L.a, L.d] });
      assert.equal(bad.status, 400); assert.match(bad.body.error, /Only learners who qualified/); assert.match(bad.body.error, /Ada Alpha/); assert.match(bad.body.error, /Dayo Delta/);
      const mixed = await admin.put(`/api/admin/groups/${g2}/members`, { learnerIds: [L.b, L.a] });
      assert.equal(mixed.status, 400, 'one unqualified learner rejects the whole request');
      const gs = (await admin.get(`/api/admin/groups?cohortId=${cohortId}`)).body;
      assert.deepEqual(gs.groups.find((g) => g.id === g1).members.map((m) => m.full_name).sort(), ['Bola Bravo', 'Chidi Charlie']);
      assert.equal(gs.groups.find((g) => g.id === g2).members.length, 0, 'nothing from the rejected request was saved');
      assert.ok(gs.learners.find((l) => l.full_name === 'Bola Bravo').performance > 0, 'performance is shown so groups can be balanced');
    });
    it('suggests balanced placements for qualified learners who have no group, and changes nothing', async () => {
      const extra = [['e', 30], ['f', 20], ['g', 10]]; // present in this many weeks, so different performance
      for (const [k, weeks] of extra) {
        const pid = await mkUser(`${k}@example.test`, `Extra ${k.toUpperCase()}`, 'learner');
        L[k] = (await h.db.query(`insert into learners (cohort_id,stack_id,full_name,email,profile_id,status,capstone_qualified) values ($1,$2,$3,$4,$5,'active',true) returning id`, [cohortId, k === 'f' ? da : pm, `Extra ${k.toUpperCase()}`, `${k}@example.test`, pid])).rows[0].id;
        for (let w = 1; w <= weeks / 5; w++) await h.db.query(`insert into attendance_records (session_id, learner_id, status) values ($1,$2,'present')`, [sessions[w - 1].id, L[k]]);
      }
      const r = (await admin.get(`/api/admin/groups/suggestion?cohortId=${cohortId}`)).body;
      assert.equal(r.qualifiedWaiting, 3); assert.ok(r.notQualified >= 2);
      const placed = r.groups.flatMap((g) => g.add.map((l) => l.name));
      assert.deepEqual(placed.sort(), ['Extra E', 'Extra F', 'Extra G']);
      const sizes = r.groups.map((g) => g.size).sort();
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `group sizes stay within one: ${sizes}`);
      const after = (await admin.get(`/api/admin/groups?cohortId=${cohortId}`)).body.groups;
      assert.deepEqual(after.map((g) => g.members.length), [2, 0], 'a suggestion saves nothing');
    });
  });

  describe('creating groups the way this cohort works', () => {
    it('creates several cross-functional groups at once, with no WhatsApp link needed up front', async () => {
      const r = await admin.post(`/api/admin/groups/bulk?cohortId=${cohortId}`, { count: 2 }); ok(r, 201);
      assert.deepEqual(r.body.groups.map((g) => g.name), ['Group 3', 'Group 4'], 'numbering continues after the existing groups');
      const gs = (await admin.get(`/api/admin/groups?cohortId=${cohortId}`)).body.groups.filter((g) => ['Group 3', 'Group 4'].includes(g.name));
      assert.ok(gs.every((g) => g.stack_id === null && g.whatsapp_url === null), 'open to every stack, link still empty');
      assert.equal((await admin.post(`/api/admin/groups/bulk?cohortId=${cohortId}`, { count: 99 })).status, 400);
      const single = await admin.post(`/api/admin/groups?cohortId=${cohortId}`, { name: 'Group X' }); ok(single, 201);
      assert.equal((await admin.post(`/api/admin/groups?cohortId=${cohortId}`, { name: 'Group Y', whatsappUrl: 'https://example.com/nope' })).status, 400, 'a link, if given, must be a real WhatsApp invite');
      ok(await admin.put(`/api/admin/groups/${gs[0].id}`, { name: gs[0].name, whatsappUrl: WA, stackId: null }));
      assert.equal((await admin.get(`/api/admin/groups?cohortId=${cohortId}`)).body.groups.find((g) => g.id === gs[0].id).whatsapp_url, WA);
    });
  });

  describe('everything else follows the calculation', () => {
    it('capstone events are visible only to learners the platform calculated as qualified', async () => {
      ok(await admin.post(`/api/admin/events?cohortId=${cohortId}`, { title: 'Capstone kickoff', eventType: 'capstone_milestone', startsAtLocal: '2026-12-19T10:00' }), 201);
      assert.ok((await A.b.get('/api/learner/events')).body.events.some((e) => e.title === 'Capstone kickoff'));
      assert.ok(!(await A.a.get('/api/learner/events')).body.events.some((e) => e.title === 'Capstone kickoff'));
    });
    it('the cohort report uses the calculated totals', async () => {
      const rep = (await admin.post(`/api/admin/reports?cohortId=${cohortId}`, {})).body.report;
      const d = (await admin.get(`/api/admin/reports/${rep.id}/data`)).body.data;
      assert.match(d.performance.noteSheet, /calculated by the platform/); assert.equal(d.notices.length, 0, 'no sheet needed, so no sheet warning');
      assert.ok(d.performance.scored >= 3);
    });
    it('the admin learners list shows each learner\'s calculated total and grade', async () => {
      const l = (await admin.get(`/api/admin/learners-overview?cohortId=${cohortId}`)).body.learners.find((x) => x.name === 'Bola Bravo');
      assert.equal(l.total, '30.00'); assert.equal(l.grade, 'Fail'); assert.equal(l.capstoneQualified, true); assert.equal(l.gradingSource, 'platform');
    });
    it('a cohort can be switched back to the grading sheet, and forward again', async () => {
      ok(await admin.post(`/api/admin/cohorts/${cohortId}/grading-source`, { source: 'sheet' }));
      assert.equal((await admin.post(`/api/admin/cohorts/${cohortId}/recalculate`, {})).status, 409);
      assert.equal((await admin.get(`/api/admin/groups/suggestion?cohortId=${cohortId}`)).status, 409);
      h.sheetData.set(41, [['Name', 'Email', 'Stack'], ['x', 'b@example.test', 'Product Management', '5', '5', '5', '5', '5', '5', '', '', '', '', '', '', '', '', '30', 'FAIL', 'NOT QUALIFIED']]);
      const d = await dash('b');
      assert.equal(d.attendance.class1, 5); assert.equal(d.attendanceStatus, undefined, 'sheet mode is the old behaviour');
      ok(await admin.post(`/api/admin/cohorts/${cohortId}/grading-source`, { source: 'platform' }));
      assert.equal((await dash('b')).attendanceStatus.class1, 'present');
    });
  });

  it('Cohort 9 canary: nothing here touched an older cohort', async () => {
    assert.equal((await h.db.query(`select count(*)::int n from cohorts where number < 10 and grading_source <> 'sheet'`)).rows[0].n, 0);
  });
});
