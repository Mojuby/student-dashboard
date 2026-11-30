require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPlatformData, finalize, ATTENDANCE_POINTS, MAX_SCORE } = require('../src/lib/gradeCalc');
const { suggestGroups, performanceOf } = require('../src/lib/groupBalance');

const grade = (o) => finalize(buildPlatformData({ name: 'A', email: 'a@x.test', stack: 'PM', cohortNumber: 10, ...o }));
const all = (status, weeks = [1, 2, 3, 4, 5, 6]) => Object.fromEntries(weeks.map((w) => [w, status]));

test('attendance points: present 5, late 4, excused 3, absent 0; not recorded stays empty (never zero)', () => {
  assert.deepEqual(ATTENDANCE_POINTS, { present: 5, late: 4, excused: 3, absent: 0 });
  const g = grade({ attendance: { 1: 'present', 2: 'late', 3: 'excused', 4: 'absent' } });
  assert.deepEqual(g.attendance, { class1: 5, class2: 4, class3: 3, class4: 0, class5: null, class6: null });
  assert.equal(g.totals.attendance, 12);
});

test('total score is SUM(D:Q): attendance W1-6 + assessments W1-5 + soft skill + bonus session + capstone', () => {
  const g = grade({ attendance: all('present'), assessments: { 1: 5, 2: 10, 3: 10, 4: 10, 5: 10 }, scores: { soft_skill: 2.5, bonus_session: 2.5, capstone: 20 } });
  assert.equal(g.totals.total, '100.00');
  const half = grade({ attendance: all('late', [1, 2]), assessments: { 1: 3 }, scores: { capstone: 7.5 } });
  assert.equal(half.totals.total, '18.50'); // 4 + 4 + 3 + 7.5
});

test('final grade: A >= 70, B >= 50, C >= 40, otherwise Fail (the boundaries are inclusive)', () => {
  const six = [1, 2, 3, 4, 5, 6]; // six present = 30 points
  const total = (asm, cap = 0) => grade({ attendance: all('present', six), assessments: asm, scores: { capstone: cap } }).totals;
  assert.equal(total({ 1: 5, 2: 10, 3: 10, 4: 10, 5: 10 }).total, '75.00');
  assert.equal(total({ 1: 5, 2: 10, 3: 10, 4: 10, 5: 5 }).grade, 'A', '70 exactly');
  assert.equal(total({ 1: 5, 2: 10, 3: 10, 4: 10, 5: 4.5 }).grade, 'B', '69.5');
  assert.equal(total({}, 20).grade, 'B', '50 exactly');
  assert.equal(total({}, 19.5).grade, 'C', '49.5');
  assert.equal(total({}, 10).grade, 'C', '40 exactly');
  assert.equal(total({}, 9.5).grade, 'Fail', '39.5');
});

test('qualified for capstone = attendance W1-5 + assessments W1-4 + soft skill >= 30 (inclusive; W6 attendance and W5 assessment do not count)', () => {
  // 25 (five present) + 5 (assessment 1) = exactly 30
  assert.equal(grade({ attendance: all('present', [1, 2, 3, 4, 5]), assessments: { 1: 5 } }).qualifiedForCapstone, true);
  assert.equal(grade({ attendance: all('present', [1, 2, 3, 4, 5]), assessments: { 1: 4.9 } }).qualifiedForCapstone, false);
  assert.equal(grade({ attendance: all('present', [1, 2, 3, 4, 5]), assessments: { 1: 4 }, scores: { soft_skill: 1 } }).qualifiedForCapstone, true, 'soft skill counts');
  const w6w5 = grade({ attendance: all('present', [1, 2, 3, 4, 6]), assessments: { 5: 10, 1: 4 } }); // W5 attendance missing; W6 and AS5 are ignored
  assert.equal(w6w5.qualificationPoints, 20 + 4); assert.equal(w6w5.qualifiedForCapstone, false);
  assert.equal(grade({ attendance: all('present', [1, 2, 3, 4, 5, 6]), assessments: { 1: 5, 2: 10, 3: 10, 4: 10 }, scores: { bonus_session: 2.5, capstone: 20 } }).qualifiedForCapstone, true, 'bonus and capstone are not part of the test, but do no harm');
  assert.equal(grade({ attendance: all('excused', [1, 2, 3, 4, 5]), assessments: { 1: 5, 2: 10 } }).qualifiedForCapstone, true, '15 + 15 = 30');
});

test('nothing recorded yet: no total, no grade and "not determined" (never a silent not-qualified)', () => {
  const g = grade({});
  assert.equal(g.hasScores, false); assert.equal(g.totals.total, null); assert.equal(g.finalGrade, ''); assert.equal(g.qualifiedForCapstone, null);
  assert.equal(grade({ attendance: { 1: 'absent' } }).qualifiedForCapstone, false, 'a recorded absence is a recorded result');
});

test('entered scores have limits: soft skill 2.5, bonus 2.5, capstone 20', () => {
  assert.deepEqual(MAX_SCORE, { soft_skill: 2.5, bonus_session: 2.5, capstone: 20 });
});

test('balanced capstone groups: mixed performance, sizes within one, stacks spread, stack-limited groups respected', () => {
  const ppl = [];
  const names = 'ABCDEFGHIJKL'.split('');
  names.forEach((n, i) => ppl.push({ id: n, name: n, stack: i % 3 === 0 ? 'PM' : i % 3 === 1 ? 'DA' : 'SM', stackId: i % 3, score: 90 - i * 5 }));
  const groups = [1, 2, 3].map((n) => ({ id: `g${n}`, name: `Group ${n}`, stackId: null, members: [] }));
  const r = suggestGroups(groups, ppl);
  assert.deepEqual(r.groups.map((g) => g.size), [4, 4, 4]);
  const avgs = r.groups.map((g) => g.average);
  assert.ok(Math.max(...avgs) - Math.min(...avgs) <= 4, `averages should be close: ${avgs}`);
  for (const g of r.groups) { const tops = g.add.filter((l) => l.score >= 70).length; assert.ok(tops >= 1 && tops <= 3, 'every group gets some strong and some weaker learners'); }
  for (const g of r.groups) assert.ok(Object.values(g.stackMix).every((n) => n <= 2), 'no group is dominated by one stack');
  assert.equal(new Set(r.groups.flatMap((g) => g.add.map((l) => l.id))).size, 12, 'everyone placed exactly once');
  // existing members count, and a stack-limited group only takes its own stack
  const withExisting = suggestGroups([{ id: 'x', name: 'X', stackId: null, members: [{ stack: 'PM', score: 95 }, { stack: 'PM', score: 90 }] }, { id: 'y', name: 'Y', stackId: 1, members: [] }], ppl.slice(0, 4));
  assert.ok(withExisting.groups.find((g) => g.id === 'y').add.every((l) => l.stackId === 1));
  assert.ok(withExisting.groups.find((g) => g.id === 'y').add.length >= 1);
  assert.deepEqual(suggestGroups([{ id: 'only', name: 'O', stackId: 99, members: [] }], ppl.slice(0, 2)).unplaced.length, 2, 'learners that fit no group are reported');
  assert.equal(performanceOf({ totals: { total: '60.50' }, capstone: 10 }), 50.5, 'capstone is excluded');
  assert.equal(performanceOf({ totals: { total: null } }), null);
});
