-- C8: detector per-ticket watermark to prevent double-counting across overlap scans
ALTER TABLE issue_tickets ADD COLUMN last_scanned_ts DATETIME NULL;
