# Update notes: platform grading, attendance points, capstone groups

Applies on top of branch `cohort10-stabilization` at commit `92aaa49`.

## Deploy order
1. Back up the database.
2. In `backend`: `npm.cmd run migrate`. It applies `007_platform_grading.sql` (additive: one new table, one new cohort setting, and the capstone group WhatsApp link may now be empty). Rollback: `backend/migrations/rollback/007_rollback.sql`.
3. Deploy the backend, then the frontend.
4. **Cohort 10 and newer are graded by the platform automatically. Cohorts numbered below 10 (Cohort 9 and earlier) stay on the grading sheet** so their existing results are not wiped. To move Cohort 9 over too: Admin > Scores > "Switch to platform grading".
5. First time on Cohort 10: record attendance (Attendance page), make sure facilitators have published grades, enter soft skill / bonus session / capstone scores on **Scores**, then press **Recalculate capstone qualification**.

## The rules (exactly as you gave them)
- Attendance per weekly class: present 5, late 4, excused 3, absent 0. Recorded by the admin; this is what learners see.
- Total score = attendance W1-6 + assessments W1-5 + soft skill + bonus session II + capstone (your `SUM(D:Q)`).
- Final grade: A from 70, B from 50, C from 40, otherwise Fail.
- Qualified for capstone = attendance W1-5 + assessments W1-4 + soft skill is 30 or more.

## What changed
- Learners' dashboards, the admin Learners list (new Total and Grade columns), capstone events, groups and the cohort report all use these calculations for platform-graded cohorts. The grading sheet is not read for them.
- New admin page **Scores**: every learner's attendance, assessment scores, total, grade and qualification, plus boxes for soft skill (max 2.5), bonus session II (max 2.5) and capstone (max 20).
- Capstone qualification updates by itself whenever attendance is marked, a grade is published, a quiz is finished or a score is entered. It cannot be set by hand for platform-graded cohorts.
- **Capstone groups:** only qualified learners can be assigned. Groups are cross-functional by default (any stack). You can create several at once ("Group 1", "Group 2", ...), with the WhatsApp link added later. The page shows each learner's performance and each group's average, and **Suggest balanced groups** proposes placements so groups have similar size, average performance (high and low mixed) and stack mix. It only suggests; you review and apply.

## Please confirm
1. **Soft skill, bonus session II and capstone scores** used to be typed into the sheet, so they are now entered by an admin on the Scores page.
2. **Extra classes do not count towards attendance points** (only the six weekly classes do). They are still recorded and reported.
3. **Only weeks 1 to 5 assessments count towards the total**, as in your sheet. Scores are used as entered, so keep each assessment's maximum equal to its weight (5, 10, 10, 10, 10).
4. **"Not yet determined":** a learner with nothing recorded yet shows no total and is not marked "not qualified". Once anything is recorded, the 30-point rule applies.
5. **Performance for balancing** is the total score so far without the capstone.

## Not verified
Real browser use, real email, real Supabase. Automated tests cover the calculations (including the exact 30, 40, 50 and 70 boundaries), the capstone group rules and the balancing.
