const { query, tx } = require('../db');
const logger = require('../lib/logger');
const { loadCohortGrades } = require('./platformGrades');

// For a cohort graded by the platform, copies each learner's CALCULATED capstone qualification onto learners.capstone_qualified
// (true / false / null = nothing recorded yet), which capstone groups, capstone events and reports all read. Cohorts that
// still use the grading sheet are left alone.
async function syncQualification(cohortId, learnerId = null) {
  const { rows: [c] } = await query('select grading_source from cohorts where id = $1', [cohortId]);
  if (!c || c.grading_source !== 'platform') return null;
  const grades = await loadCohortGrades(cohortId, { learnerId });
  await tx(async (client) => {
    for (const [id, g] of grades) {
      await client.query('update learners set capstone_qualified = $2 where id = $1 and capstone_qualified is distinct from $2', [id, g.qualifiedForCapstone]);
    }
  });
  const v = [...grades.values()];
  return { qualified: v.filter((g) => g.qualifiedForCapstone === true).length, notQualified: v.filter((g) => g.qualifiedForCapstone === false).length, unknown: v.filter((g) => g.qualifiedForCapstone === null).length };
}

// Never lets a recalculation problem break the action that triggered it (saving a grade, marking attendance ...).
async function safeSync(cohortId, learnerId = null) {
  try { return await syncQualification(cohortId, learnerId); } catch (e) { logger.error('qualification.sync_failed', { cohortId, message: e.message }); return null; }
}

module.exports = { syncQualification, safeSync };
