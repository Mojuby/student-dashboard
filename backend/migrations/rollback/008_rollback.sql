-- Rollback for 008. Run only if no peer_review assessments exist (delete them first), otherwise the CHECK cannot be restored.
drop table if exists notification_log;
alter table submissions drop column if exists tagged_confirmed;
drop table if exists peer_documents;
drop table if exists peer_pairs;
alter table assessments drop constraint if exists assessments_kind_check;
alter table assessments add constraint assessments_kind_check check (kind in ('assignment', 'quiz'));
delete from schema_migrations where name = '008_peer_review_notifications.sql';
