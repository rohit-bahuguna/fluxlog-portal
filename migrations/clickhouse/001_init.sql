-- ClickHouse DDL Schema for Diagnostic Events & Action Logs

CREATE TABLE IF NOT EXISTS diagnostic_events
(
  timestamp         DateTime64(3) CODEC(DoubleDelta),
  tenant_id         LowCardinality(String),
  session_id        String,
  event_type        LowCardinality(String),
  url               String,
  memory_mb         UInt16,
  dom_nodes         UInt32,
  duration_ms       UInt32,
  element           String,
  text              String,
  error_message     String,
  error_stack       String,
  http_status       UInt16,
  http_method       String,
  browser           String,
  screen            String,
  sync_trigger      LowCardinality(String),
  active_components String,
  raw_payload       String
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(timestamp)
ORDER BY (tenant_id, timestamp, event_type)
TTL timestamp + INTERVAL 90 DAY;

CREATE TABLE IF NOT EXISTS action_logs
(
  timestamp   DateTime64(3) CODEC(DoubleDelta),
  tenant_id   LowCardinality(String),
  user_id     String,
  action      LowCardinality(String),
  module      LowCardinality(String),
  entity      String,
  entity_id   String,
  payload     String,
  ip_address  String
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(timestamp)
ORDER BY (tenant_id, timestamp, action)
TTL timestamp + INTERVAL 90 DAY;
