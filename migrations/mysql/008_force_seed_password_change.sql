-- S7: Force the seeded default admin to set a new password on first login.
-- Runs after 006 (which adds must_change_password) so the column always exists.
UPDATE portal_users
SET must_change_password = 1
WHERE email = 'admin@rohit.com' AND id = 1;
