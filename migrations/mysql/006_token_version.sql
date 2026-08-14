-- S4: Token version (JWT invalidation on role/permission/active/password changes)
ALTER TABLE portal_users ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0;

-- S8: Force new users to change their generated default password on first login
ALTER TABLE portal_users ADD COLUMN must_change_password TINYINT NOT NULL DEFAULT 0;
