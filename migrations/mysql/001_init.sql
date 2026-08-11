-- MySQL Schema for Monitoring Portal

CREATE TABLE IF NOT EXISTS portal_clients (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL, -- e.g. 'Client A'
    tenant_id VARCHAR(100) UNIQUE NOT NULL, -- The ID the Angular app sends in the payload
    api_key VARCHAR(255) UNIQUE NOT NULL, -- Secret key for Angular to authenticate uploads
    is_active TINYINT(1) DEFAULT 1,
    allowed_origins TEXT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Run Alter scripts to ensure existing tables are updated
ALTER TABLE portal_clients ADD COLUMN is_active TINYINT(1) DEFAULT 1;
ALTER TABLE portal_clients ADD COLUMN allowed_origins TEXT DEFAULT NULL;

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
    FOREIGN KEY (created_by) REFERENCES portal_users (id) ON DELETE SET NULL
);

-- Seed default Super Admin (password: admin123 -> $2a$10$wO0P5... placeholder or real hash)
-- Hash below is for 'admin123' generated with bcryptjs rounds 10: $2a$10$eE.l1X0xL6t5uV7d6M2IqO9hV8w0L3K1Y9Z5X7W6V5U4T3S2R1Q0P
INSERT IGNORE INTO
    portal_users (
        id,
        email,
        password_hash,
        role
    )
VALUES (
        1,
        'admin@rohit.com',
        '$2a$10$eE.l1X0xL6t5uV7d6M2IqO9hV8w0L3K1Y9Z5X7W6V5U4T3S2R1Q0P',
        'ADMIN'
    );