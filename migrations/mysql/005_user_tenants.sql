-- S1: Per-user tenant scoping (NULL = all tenants, ADMIN-only)
ALTER TABLE portal_users ADD COLUMN tenant_id VARCHAR(100) NULL;
