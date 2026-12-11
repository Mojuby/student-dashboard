const { query } = require('../db');
const config = require('../config');
const logger = require('../lib/logger');
const { sendEmail } = require('./mailer');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const base = () => config.app.url.replace(/\/$/, '');

// Claims one (kind, ref, recipient) in notification_log, so a repeat publish, resave or retry never emails twice, then sends.
// If sending fails the claim is released so a later attempt can retry. Never throws: mail must not break a grade or a submission.
async function sendOnce({ kind, refId, to, subject, html, text }) {
  try {
    const { rowCount } = await query(
      `insert into notification_log (kind, ref_id, recipient, status) values ($1,$2,$3,'dry_run') on conflict do nothing`, [kind, refId, to.toLowerCase()]);
    if (!rowCount) return 'skipped';
    let status;
    try {
      ({ status } = await sendEmail({ to, subject, html, text }));
    } catch (e) {
      await query('delete from notification_log where kind = $1 and ref_id = $2 and recipient = $3', [kind, refId, to.toLowerCase()]);
      logger.warn('assessment.notify_failed', { kind, message: String(e.message).slice(0, 200) });
      return 'failed';
    }
    if (status !== 'dry_run') await query('update notification_log set status = $4 where kind = $1 and ref_id = $2 and recipient = $3', [kind, refId, to.toLowerCase(), status]);
    return status;
  } catch (e) {
    logger.warn('assessment.notify_error', { kind, message: String(e.message).slice(0, 200) });
    return 'failed';
  }
}

// Learner: "your <assessment> has been graded". Sent once per submission, only for PUBLISHED grades. No score in the email.
async function notifyGraded(submissionIds) {
  if (!submissionIds?.length) return [];
  const { rows } = await query(
    `select sub.id, l.full_name, l.email::text as email, l.profile_id, a.title, a.week_number
     from submissions sub join assessments a on a.id = sub.assessment_id join learners l on l.id = sub.learner_id
     join grades g on g.submission_id = sub.id
     where sub.id = any($1::uuid[]) and g.published_at is not null and l.status <> 'withdrawn'`, [submissionIds]);
  const out = [];
  for (const r of rows) {
    const first = r.full_name.split(' ')[0];
    const link = `${base()}/assessments`;
    out.push(await sendOnce({
      kind: 'graded', refId: r.id, to: r.email, subject: `Your ${r.title} has been graded`,
      html: `<p>Hi ${esc(first)},</p><p>Your <strong>${esc(r.title)}</strong> (Week ${r.week_number}) has been graded and your feedback is ready.</p><p><a href="${esc(link)}">View your grade and feedback</a></p><p>FUSE Varsity</p>`,
      text: `Hi ${first},\n\nYour ${r.title} (Week ${r.week_number}) has been graded and your feedback is ready.\nView it here: ${link}\n\nFUSE Varsity`,
    }));
  }
  return out;
}

// Facilitators assigned to the learner's cohort and stack: "<learner> submitted <assessment>". kind 'submitted' is sent once per
// submission; 'resubmitted' once more if the learner edits AFTER it was graded (edits before grading never spam).
async function notifySubmitted(submissionId, { resubmitted = false } = {}) {
  const { rows } = await query(
    `select sub.id, l.full_name as learner, a.title, a.week_number, a.kind, p.email::text as fac_email, p.full_name as fac_name
     from submissions sub join assessments a on a.id = sub.assessment_id join learners l on l.id = sub.learner_id
     join facilitator_assignments fa on fa.cohort_id = l.cohort_id and fa.stack_id = l.stack_id
     join profiles p on p.id = fa.facilitator_id and p.is_active
     where sub.id = $1`, [submissionId]);
  const out = [];
  for (const r of rows) {
    const first = r.fac_name.split(' ')[0];
    const link = `${base()}/facilitator`;
    const what = r.kind === 'peer_review' ? 'peer review' : 'assessment';
    const verb = resubmitted ? 'updated their submission for' : 'submitted';
    out.push(await sendOnce({
      kind: resubmitted ? 'resubmitted' : 'submitted', refId: r.id, to: r.fac_email,
      subject: `${r.learner} ${verb} ${r.title}`,
      html: `<p>Hi ${esc(first)},</p><p><strong>${esc(r.learner)}</strong> ${verb} the Week ${r.week_number} ${what}, <strong>${esc(r.title)}</strong>.</p><p><a href="${esc(link)}">Open grading</a></p><p>FUSE Varsity</p>`,
      text: `Hi ${first},\n\n${r.learner} ${verb} the Week ${r.week_number} ${what}, ${r.title}.\nOpen grading: ${link}\n\nFUSE Varsity`,
    }));
  }
  return out;
}

module.exports = { notifyGraded, notifySubmitted };
