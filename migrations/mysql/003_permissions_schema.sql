-- MySQL Schema Migration for Granular Page-Action Permissions

ALTER TABLE portal_users ADD COLUMN permissions TEXT NULL;
