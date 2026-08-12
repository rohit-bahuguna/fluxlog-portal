-- 002: Repair the default admin seed hash on legacy installs.
--
-- Some installs created before versioned migrations were seeded with a fake /
-- non-valid bcrypt hash (a keyboard-smashed placeholder), so EVERY password
-- failed bcrypt.compare() and the login endpoint then surfaced a 500.
--
-- This is idempotent and re-points the account back to a real bcrypt(10) of
-- the default 'admin123' (same value 001 now seeds for fresh installs).
-- Change the password after first login; do not keep the default secret.
UPDATE portal_users
SET password_hash = '$2b$10$Wyb.FIOpKzgOt8CxScBfQe5yH5InawDqwrQwdpRN9dXdi.qVw0c8O'
WHERE email = 'admin@rohit.com' AND id = 1;
