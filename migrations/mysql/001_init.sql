-- MySQL Schema for Fluxlog Portal
--
-- NOTE: Applied by the versioned migration runner (server/db/init.ts) which
-- tracks applied files in the `schema_migrations` table. New schema changes
-- must be new .sql files (002+, sorted by name) — never edit applied ones.

CREATE TABLE IF NOT EXISTS portal_clients (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL, -- e.g. 'Client A'
    tenant_id VARCHAR(100) UNIQUE NOT NULL, -- The ID the app sends in the payload
    api_key VARCHAR(255) UNIQUE NOT NULL, -- Secret key for the SDK to authenticate uploads
    is_active TINYINT(1) DEFAULT 1,
    allowed_origins TEXT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS portal_users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM(
        'ADMIN',
        'DEVELOPER',
        'TESTER'
    ) NOT NULL,
    created_by INT UNSIGNED,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_active TINYINT(1) DEFAULT 1,
    permissions TEXT NULL, -- JSON array of granular permission keys ('' / NULL = none)
    FOREIGN KEY (created_by) REFERENCES portal_users (id) ON DELETE SET NULL
);

-- Seed default Super Admin.
-- The hash below is the bcrypt(10) hash seeded for this account. The plaintext
-- credential is never documented here; the seeded admin is forced to change its
-- password on first login (see 008_force_seed_password_change.sql).
-- UPDATE on duplicate fixes legacy installs that were seeded with a fake hash.
INSERT INTO
    portal_users (
        id,
        email,
        password_hash,
        role,
        permissions
    )
VALUES (
        1,
        'admin@rohit.com',
        '$2b$10$Wyb.FIOpKzgOt8CxScBfQe5yH5InawDqwrQwdpRN9dXdi.qVw0c8O',
        'ADMIN',
        NULL
    )
ON DUPLICATE KEY UPDATE
    password_hash = VALUES(password_hash);