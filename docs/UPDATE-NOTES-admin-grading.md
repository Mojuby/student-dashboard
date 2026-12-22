# Update: admin grading view, honest "saved, not published" labels

Branch `fix/admin-grading-visibility`. **No migration.** Deploy backend, then frontend.

## Why
Staff screens (admin Learners list and learner detail, facilitator learner list) called a saved-but-unpublished grade "Graded" and showed its score. Scores and learners only count PUBLISHED grades, so a learner could look graded while their Scores row showed dashes. (Found on Khadija Garba Yusuf, Cohort 10: Weeks 2 to 5 were saved, not published.)

## What changed
- Staff screens now show **"Saved, not published"** for unpublished grades. Learners are unchanged (they never see drafts).
- **Scores** page: a warning with the number of saved-but-unpublished grades (link to Grading), and "Not published: W2, W3" under each affected learner.
- New admin page **Grading** (sidebar): progress for every assessment and stack (enrolled, submitted, not graded, saved not published, published), and the facilitator's table for any assessment and stack: submission link, score, feedback, status, peer review pairing.
- Admins can **publish** saved grades (one, selected, a stack, an assessment, or all saved grades in the cohort, with a confirmation) and **retract** published grades (named submissions only, with a confirmation). Publishing emails learners once, like a facilitator publish. Every change is revisioned and audited.
- Admins cannot change a score or feedback. Archived cohorts cannot be changed.

## Not tested
A real browser, real email delivery, and the production data. Tested with the automated suite on a local database.
