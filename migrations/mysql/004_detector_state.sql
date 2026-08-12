-- MySQL Schema for Automated Issue Detector state (watermark bookkeeping)

CREATE TABLE IF NOT EXISTS detector_state (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    detector_key VARCHAR(100) UNIQUE NOT NULL, -- e.g. 'historical_issue_scan'
    last_run_at DATETIME NOT NULL
);
