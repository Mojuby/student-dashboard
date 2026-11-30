const { computeTotals } = require('./grading');

// Attendance points for one weekly class (each of the six weekly classes is worth 5%).
const ATTENDANCE_POINTS = { present: 5, late: 4, excused: 3, absent: 0 };
// The most each entered score can be (these mirror the grading scheme's 2.5%, 2.5% and 20%).
const MAX_SCORE = { soft_skill: 2.5, bonus_session: 2.5, capstone: 20 };
const QUALIFY_POINTS = 30;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const sum = (vals) => vals.reduce((a, v) => a + (isNum(v) ? v : 0), 0);

// Builds the same shape the grade page has always used, from platform data.
//   attendance:  { 1..6: 'present'|'late'|'excused'|'absent' }   (missing = not recorded yet)
//   assessments: { 1..5: score }                                  (published grades and quiz scores; missing = none yet)
//   scores:      { soft_skill, bonus_session, capstone }
function buildPlatformData({ name, email, stack, cohortNumber, attendance = {}, assessments = {}, scores = {} }) {
  const pts = {}; const status = {}; const asm = {};
  for (let w = 1; w <= 6; w++) {
    const s = attendance[w];
    status[`class${w}`] = s || null;
    pts[`class${w}`] = s ? ATTENDANCE_POINTS[s] : null;
  }
  for (let w = 1; w <= 5; w++) asm[`w${w}`] = isNum(assessments[w]) ? assessments[w] : null;
  return {
    name, email, stack, cohortNumber: String(cohortNumber),
    attendance: pts, attendanceStatus: status, assessments: asm,
    softSkillBonus: isNum(scores.soft_skill) ? scores.soft_skill : null,
    linkedinBonus: isNum(scores.bonus_session) ? scores.bonus_session : null, // "Bonus Session II"
    capstone: isNum(scores.capstone) ? scores.capstone : null,
  };
}

// Total score = SUM(D:Q): attendance W1-W6 + assessments W1-W5 + soft skill + bonus session II + capstone.
// Final grade: A >= 70, B >= 50, C >= 40, otherwise Fail.
// Qualified for capstone = (attendance W1-W5 + assessments W1-W4 + soft skill) >= 30.
function finalize(data) {
  const totals = computeTotals(data);
  const points = sum([data.attendance.class1, data.attendance.class2, data.attendance.class3, data.attendance.class4, data.attendance.class5,
    data.assessments.w1, data.assessments.w2, data.assessments.w3, data.assessments.w4, data.softSkillBonus]);
  return {
    ...data, totals, hasScores: totals.hasScores,
    finalGrade: totals.grade ?? '',
    qualificationPoints: Math.round(points * 100) / 100, qualificationThreshold: QUALIFY_POINTS,
    // Nothing recorded yet means "not determined", never a silent "not qualified".
    qualifiedForCapstone: totals.hasScores ? points >= QUALIFY_POINTS : null,
  };
}

module.exports = { ATTENDANCE_POINTS, MAX_SCORE, QUALIFY_POINTS, buildPlatformData, finalize };
