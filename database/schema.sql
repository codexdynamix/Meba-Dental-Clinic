-- MEBA Dental Clinic — Hostinger MySQL / MariaDB Schema
-- Compatible with MySQL 5.7+, MySQL 8.0+, and MariaDB 10.4+

CREATE TABLE IF NOT EXISTS clinic_enquiries (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(160) NOT NULL,
  note TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'New',
  source VARCHAR(64) NOT NULL DEFAULT 'Website form',
  appointment_id VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_enquiries_status_created (status, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_accounting_state (
  workspace_id VARCHAR(64) NOT NULL PRIMARY KEY,
  state_json LONGTEXT NOT NULL,
  updated_by VARCHAR(160) NOT NULL,
  updated_by_role VARCHAR(64) NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_accounting_audit (
  id VARCHAR(80) NOT NULL PRIMARY KEY,
  workspace_id VARCHAR(64) NOT NULL,
  occurred_on VARCHAR(20) NOT NULL,
  action VARCHAR(160) NOT NULL,
  record_type VARCHAR(80) NOT NULL,
  record_id VARCHAR(120) NOT NULL DEFAULT '',
  details TEXT NOT NULL,
  actor_name VARCHAR(160) NOT NULL,
  actor_role VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_accounting_audit_ws (workspace_id, occurred_on DESC, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_electronic_docs (
  id VARCHAR(80) NOT NULL PRIMARY KEY,
  workspace_id VARCHAR(64) NOT NULL DEFAULT 'meba-default',
  patient_id VARCHAR(80) NOT NULL DEFAULT '',
  patient_name VARCHAR(160) NOT NULL DEFAULT '',
  doc_type VARCHAR(40) NOT NULL,
  record_id VARCHAR(80) NOT NULL DEFAULT '',
  doc_code VARCHAR(80) NOT NULL DEFAULT '',
  title VARCHAR(220) NOT NULL DEFAULT '',
  channel VARCHAR(40) NOT NULL,
  recipient VARCHAR(180) NOT NULL DEFAULT '',
  status VARCHAR(64) NOT NULL,
  signed_by VARCHAR(160) NOT NULL DEFAULT '',
  stamped TINYINT(1) NOT NULL DEFAULT 0,
  summary TEXT NOT NULL,
  actor_name VARCHAR(160) NOT NULL DEFAULT '',
  actor_role VARCHAR(64) NOT NULL DEFAULT '',
  occurred_on VARCHAR(20) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_edocs_patient (patient_id, created_at DESC),
  INDEX idx_edocs_ws_created (workspace_id, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

