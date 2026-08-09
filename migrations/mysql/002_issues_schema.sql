-- MySQL Schema for Issue & Ticket System

CREATE TABLE IF NOT EXISTS issue_tickets (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_key       VARCHAR(50) UNIQUE NOT NULL,        -- e.g. 'ISSUE-101'
  title            VARCHAR(255) NOT NULL,              -- e.g. "Http Failure (500 Internal Server Error)"
  description      TEXT,                               -- V8 stack trace / memory leak breakdown / route details
  tenant_id        VARCHAR(100) NOT NULL,              -- Client tenant ID
  route_url        VARCHAR(500),                       -- Application route or endpoint URL
  error_key        VARCHAR(255) NOT NULL,              -- Deduplication key (error_message or route_url)
  event_type       VARCHAR(50) NOT NULL,               -- 'error', 'network_error', 'memory_leak_warning', 'ui_freeze'
  severity         ENUM('CRITICAL', 'HIGH', 'MEDIUM', 'LOW') DEFAULT 'HIGH',
  status           ENUM('OPEN', 'IN_PROGRESS', 'PENDING', 'RESOLVED', 'CLOSED') DEFAULT 'OPEN',
  assigned_to      INT UNSIGNED NULL,                  -- Foreign key to portal_users(id)
  created_by       VARCHAR(100) DEFAULT 'AUTOMATED',   -- 'AUTOMATED' or user email
  occurrence_count INT UNSIGNED DEFAULT 1,            -- Accumulated count of occurrences
  session_id       VARCHAR(100),                       -- Direct link to Session Replay
  last_occurred_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (assigned_to) REFERENCES portal_users(id) ON DELETE SET NULL,
  INDEX idx_tenant_status (tenant_id, status),
  INDEX idx_error_key (error_key)
);
