const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, actor } = require('../helpers/harness');

const skip = !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set (needs a LOCAL Postgres whose name contains "test")';
const PW = 'Peer-Review-Pass-12345';
const ok = (res, code = 200) => assert.equal(res.status, code, `expected ${code}, got ${res.status}: ${res.text}`);
const DOC = (n) => `https://docs.google.com/document/d/peerreview${n}doc000001`;

describe('peer review assessments and assessment emails', { skip }, () => {
  let h; let admin; let cohortId; let cw; let pm; let peerId; let w2Id;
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
  const inbox = (to) => h.mail.sent.filter((m) => m.to === to);
  const cell = async (key, id) => (await A[key].get('/api/learner/overview')).body.assessments.find((a) => a.id === id);

  before(async () => {
    h = await boot();
    await mkUser('admin@example.test', 'Admin Person', 'admin');
    cw = (await h.db.query(`insert into stacks (name) values ('Content Writing') returning id`)).rows[0].id;
    pm = (await h.db.query(`insert into stacks (name) values ('Product Management') returning id`)).rows[0].id;
    admin = actor(h.base); ok(await admin.post('/api/auth/admin/login', { email: 'admin@example.test', password: PW }));
    const c = await admin.post('/api/admin/cohorts', { number: 51, week1ClassDate: '2026-10-03', stackIds: [cw, pm] }); ok(c, 201); cohortId = c.body.cohort.id;
    ok(await admin.post(`/api/admin/cohorts/${cohortId}/status`, { status: 'active' }));
    await addLearner('a', 'Ada Alpha', cw); await addLearner('b', 'Bola Bravo', cw); await addLearner('c', 'Chidi Charlie', cw); await addLearner('p', 'Pat Pm', pm);
    await addFac('fcw', cw); await addFac('fpm', pm);
    // Week 5 for Content Writing becomes a peer review (stack-specific); every other assessment stays exactly as created.
    const r = await admin.post(`/api/admin/assessments?cohortId=${cohortId}`, { weekNumber: 5, stackId: cw, kind: 'peer_review', title: 'Editing and proofreading', maxScore: 10, opensAtLocal: '2026-12-01T00:00', dueAtLocal: '2026-12-30T23:59', instructions: 'Edit your partner\'s project and tag your facilitator.' });
    ok(r, 201); peerId = r.body.id;
    w2Id = (await h.db.query(`select id from assessments where cohort_id = $1 and week_number = 2 and stack_id is null`, [cohortId])).rows[0].id;
    await h.db.query(`update assessments set opens_at = now() - interval '1 day', due_at = now() + interval '5 day' where cohort_id = $1`, [cohortId]);
  });
  after(async () => { if (h) await h.close(); });

  describe('peer review is a third assessment type', () => {
    it('is created for one stack and leaves the cohort-wide week 5 untouched for other stacks', async () => {
      assert.equal((await h.db.query('select kind from assessments where id = $1', [peerId])).rows[0].kind, 'peer_review');
      const pmCell = (await A.p.get('/api/learner/overview')).body.assessments.find((x) => x.weekNumber === 5);
      assert.equal(pmCell.kind, 'assignment'); assert.equal(pmCell.peer, null);
      const cwCell = await cell('a', peerId);
      assert.equal(cwCell.kind, 'peer_review'); assert.equal(cwCell.peer.paired, false);
    });
    it('rejects an unknown kind', async () => {
      ok(await admin.post(`/api/admin/assessments?cohortId=${cohortId}`, { weekNumber: 4, stackId: cw, kind: 'essay', title: 'x y', maxScore: 10, opensAtLocal: '2026-12-01T00:00', dueAtLocal: '2026-12-30T23:59' }), 400);
    });
  });

  describe('facilitators pair learners', () => {
    it('a learner cannot submit before being paired', async () => {
      const r = await A.a.put(`/api/learner/assessments/${peerId}/submission`, { url: DOC(1), tagged: true }); ok(r, 409);
    });
    it('suggests balanced pairs inside the stack without saving anything', async () => {
      const r = await F.fcw.post(`/api/facilitator/assessments/${peerId}/pairs/suggest`, {}); ok(r);
      assert.equal(r.body.pairs.length, 3, 'three learners form one trio'); assert.deepEqual(r.body.unpaired, []);
      assert.equal((await h.db.query('select count(*)::int as n from peer_pairs')).rows[0].n, 0);
    });
    it('saves pairs, and rejects self-review, cross-stack pairs and a facilitator outside the stack', async () => {
      const bad = (pairs, who = 'fcw') => F[who].put(`/api/facilitator/assessments/${peerId}/pairs`, { pairs });
      ok(await bad([{ reviewerId: L.a, partnerId: L.a }]), 400);
      ok(await bad([{ reviewerId: L.a, partnerId: L.p }]), 400);
      ok(await bad([{ reviewerId: L.a, partnerId: L.b }], 'fpm'), 404);
      ok(await bad([{ reviewerId: L.a, partnerId: L.b }, { reviewerId: L.b, partnerId: L.c }, { reviewerId: L.c, partnerId: L.a }]));
      const g = await F.fcw.get(`/api/facilitator/assessments/${peerId}/pairs`); ok(g);
      assert.equal(g.body.pairs.length, 3); assert.equal(g.body.learners.length, 3, 'only the facilitator\'s own stack');
    });
    it('a learner sees only their partner and the partner\'s document once added', async () => {
      let c = await cell('a', peerId);
      assert.equal(c.peer.paired, true); assert.equal(c.peer.partnerName, 'Bola Bravo'); assert.equal(c.peer.partnerDocUrl, null);
      ok(await A.b.put(`/api/learner/assessments/${peerId}/peer-document`, { url: DOC('b') }));
      c = await cell('a', peerId);
      assert.equal(c.peer.partnerDocUrl, DOC('b'));
      ok(await A.a.put(`/api/learner/assessments/${peerId}/peer-document`, { url: 'https://example.com/not-google' }), 400);
    });
  });

  describe('submitting and grading a peer review', () => {
    it('requires the tagged confirmation', async () => {
      ok(await A.a.put(`/api/learner/assessments/${peerId}/submission`, { url: DOC('a-edit') }), 400);
      assert.equal(inbox('fcw@example.test').length, 0);
    });
    it('emails the facilitator once on submit; edits before grading do not email again', async () => {
      ok(await A.a.put(`/api/learner/assessments/${peerId}/submission`, { url: DOC('a-edit'), tagged: true }));
      let mails = inbox('fcw@example.test');
      assert.equal(mails.length, 1); assert.match(mails[0].subject, /Ada Alpha submitted Editing and proofreading/);
      assert.match(mails[0].text, /peer review/); assert.match(mails[0].text, /https:\/\/app\.test\/facilitator/);
      ok(await A.a.put(`/api/learner/assessments/${peerId}/submission`, { url: DOC('a-edit2'), tagged: true }));
      assert.equal(inbox('fcw@example.test').length, 1);
      assert.equal(inbox('fpm@example.test').length, 0, 'facilitators of other stacks are not told');
    });
    it('the facilitator sees the reviewer, partner, partner document and tagged confirmation', async () => {
      const r = await F.fcw.get(`/api/facilitator/submissions?assessmentId=${peerId}`); ok(r);
      const row = r.body.submissions.find((s) => s.name === 'Ada Alpha');
      assert.equal(row.peer.partnerName, 'Bola Bravo'); assert.equal(row.peer.partnerDocUrl, DOC('b')); assert.equal(row.peer.tagged, true);
      assert.equal(row.url, DOC('a-edit2'));
      assert.equal(r.body.submissions.find((s) => s.name === 'Bola Bravo').submissionId, null);
    });
    it('a pair cannot change after the reviewer submitted', async () => {
      const r = await F.fcw.put(`/api/facilitator/assessments/${peerId}/pairs`, { pairs: [{ reviewerId: L.a, partnerId: L.c }, { reviewerId: L.c, partnerId: L.a }] });
      ok(r, 409);
    });
    it('saving a draft grade sends nothing; publishing emails the learner once, without the score', async () => {
      const sid = (await F.fcw.get(`/api/facilitator/submissions?assessmentId=${peerId}`)).body.submissions.find((s) => s.name === 'Ada Alpha').submissionId;
      ok(await F.fcw.put(`/api/facilitator/submissions/${sid}/grade`, { score: 8, feedback: 'Good edits', publish: false }));
      assert.equal(inbox('a@example.test').length, 0);
      ok(await F.fcw.put(`/api/facilitator/submissions/${sid}/grade`, { score: 8, feedback: 'Good edits', publish: true }));
      const mails = inbox('a@example.test');
      assert.equal(mails.length, 1); assert.match(mails[0].subject, /Your Editing and proofreading has been graded/);
      assert.match(mails[0].text, /https:\/\/app\.test\/assessments/); assert.doesNotMatch(mails[0].text, /\b8\b/);
      ok(await F.fcw.put(`/api/facilitator/submissions/${sid}/grade`, { score: 9, feedback: 'Better', publish: true }));
      assert.equal(inbox('a@example.test').length, 1, 're-publishing a correction does not email again');
      const c = await cell('a', peerId); assert.equal(c.score, 9);
    });
    it('editing after it was graded tells the facilitator once more', async () => {
      const before = inbox('fcw@example.test').length;
      ok(await A.a.put(`/api/learner/assessments/${peerId}/submission`, { url: DOC('a-edit3'), tagged: true }));
      ok(await A.a.put(`/api/learner/assessments/${peerId}/submission`, { url: DOC('a-edit4'), tagged: true }));
      const mails = inbox('fcw@example.test');
      assert.equal(mails.length, before + 1); assert.match(mails[mails.length - 1].subject, /updated their submission/);
    });
  });

  describe('assignments get the same emails, and mail failures never break the work', () => {
    it('bulk publish emails each learner once', async () => {
      ok(await A.p.put(`/api/learner/assessments/${w2Id}/submission`, { url: DOC('p2') }));
      assert.equal(inbox('fpm@example.test').length, 1);
      const sid = (await h.db.query('select id from submissions where assessment_id = $1', [w2Id])).rows[0].id;
      ok(await F.fpm.put(`/api/facilitator/submissions/${sid}/grade`, { score: 7, publish: false }));
      assert.equal(inbox('p@example.test').length, 0);
      const r = await F.fpm.post(`/api/facilitator/assessments/${w2Id}/publish`, { cohortId }); ok(r);
      assert.equal(r.body.published, 1); assert.equal(inbox('p@example.test').length, 1);
      ok(await F.fpm.post(`/api/facilitator/assessments/${w2Id}/publish`, { cohortId }));
      assert.equal(inbox('p@example.test').length, 1);
    });
    it('a failing mail provider does not fail the submission or the grade, and a later publish retries', async () => {
      const w3 = (await h.db.query(`select id from assessments where cohort_id = $1 and week_number = 3 and stack_id is null`, [cohortId])).rows[0].id;
      h.mail.mode = 'fail';
      try {
        ok(await A.p.put(`/api/learner/assessments/${w3}/submission`, { url: DOC('p3') }));
        const sid = (await h.db.query('select id from submissions where assessment_id = $1', [w3])).rows[0].id;
        ok(await F.fpm.put(`/api/facilitator/submissions/${sid}/grade`, { score: 6, publish: true }));
        assert.equal(inbox('p@example.test').filter((m) => /Week 3|graded/.test(m.subject) && /Week 3/.test(m.text)).length, 0);
      } finally { h.mail.mode = 'ok'; }
      const sid = (await h.db.query('select id from submissions where assessment_id = $1', [w3])).rows[0].id;
      ok(await F.fpm.put(`/api/facilitator/submissions/${sid}/grade`, { score: 6, publish: true }));
      assert.ok(inbox('p@example.test').some((m) => /Week 3/.test(m.text)), 'the retry after the outage sends the email');
    });
    it('every assessment other than the new peer review is still a cohort-wide assignment', async () => {
      const { rows } = await h.db.query(`select kind, stack_id from assessments where cohort_id = $1 and id <> $2`, [cohortId, peerId]);
      assert.ok(rows.length >= 5);
      assert.ok(rows.every((r) => r.kind === 'assignment' && r.stack_id === null));
    });
  });
});
