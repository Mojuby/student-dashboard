# Update: peer review assessments and assessment emails

Branch `feature/peer-review-notifications`, based on `cohort10-stabilization` (99174e5). Migration **008** (additive).

## What changed
- **Peer review** is a third assessment type next to assignment and quiz. Choose it in Admin > Assessments > Create. It works for any stack and any week; for Content Writing week 5, create a Content Writing-only Week 5 peer review (a stack-specific assessment replaces the cohort-wide one for that stack only). Existing Cohort 10 assessments are not modified.
- **Pairs** are set by facilitators (Grading tab, shown when a peer review is selected): "Suggest balanced pairs" (stronger with weaker, same stack, odd one out becomes a trio reviewing in a circle), edit by hand, Save. A learner who already submitted keeps their partner.
- **Learner**: sees their partner, adds their own project document link, opens the partner's document, edits and tags the facilitator on contributions, then submits the partner-document link and ticks "I tagged my facilitator".
- **Facilitator grading**: each row shows who the learner reviewed, the partner's original document, the edited document, and whether the learner confirmed tagging. Scoring, feedback and publishing are the normal flow (score out of the assessment's max), so it feeds the grade like any other assessment.
- **Emails**: the learner is emailed when a grade is **published** (once per submission; no score in the email; drafts send nothing). Facilitators of the learner's cohort and stack are emailed when a learner **submits** (once), and once more if the learner edits after it was graded. Mail failures never block a submit or a grade; a failed send is retried the next time the grade is published.

## Deploy
1. Back up the database.
2. `npm.cmd run migrate` in `backend` (applies `008_peer_review_notifications.sql`; rollback in `backend/migrations/rollback/008_rollback.sql`).
3. Deploy the backend, then the frontend.

## Not tested
Real Supabase Storage, real Resend delivery (tests use a fake mail provider), a real browser, Google comment tagging (tagging is the learner's confirmation; the facilitator checks the comments in the document). The 008 rollback script has not been executed.
