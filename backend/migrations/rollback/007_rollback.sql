-- ROLLBACK for 007. NOT run automatically. Back up first.
-- DROPS all entered soft-skill / bonus / capstone scores. Cohorts go back to reading the sheet.
-- psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f 007_rollback.sql
-- Groups created without a WhatsApp link get a placeholder so the NOT NULL rule can be restored; replace it by hand afterwards.
update capstone_groups set whatsapp_url = 'https://chat.whatsapp.com/ADDLINKHERE0000' where whatsapp_url is null;
alter table capstone_groups alter column whatsapp_url set not null;
drop table if exists learner_scores cascade;
alter table cohorts drop column if exists grading_source;
delete from schema_migrations where name = '007_platform_grading.sql';
