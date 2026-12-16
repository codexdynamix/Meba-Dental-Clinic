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

CREATE TABLE IF NOT EXISTS clinic_staff_users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(180) NOT NULL DEFAULT '',
  role VARCHAR(64) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_staff_active_role (active, role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_staff_login_attempts (
  ip_hash CHAR(64) NOT NULL PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  window_started_at DATETIME NOT NULL,
  blocked_until DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_staff_attempts_blocked (blocked_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_staff_password_resets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  staff_user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_staff_password_reset_token (token_hash),
  INDEX idx_staff_password_reset_user_created (staff_user_id, created_at),
  INDEX idx_staff_password_reset_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_staff_recovery_attempts (
  ip_hash CHAR(64) NOT NULL PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  window_started_at DATETIME NOT NULL,
  blocked_until DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_staff_recovery_blocked (blocked_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_whatsapp_consents (
  phone_e164 VARCHAR(20) NOT NULL PRIMARY KEY,
  opted_in TINYINT(1) NOT NULL DEFAULT 0,
  consent_event_id VARCHAR(80) NOT NULL DEFAULT '',
  consent_source VARCHAR(40) NOT NULL DEFAULT '',
  consent_at DATETIME NULL,
  opted_out_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_whatsapp_consent_events (
  event_id VARCHAR(80) NOT NULL PRIMARY KEY,
  phone_e164 VARCHAR(20) NOT NULL,
  action VARCHAR(16) NOT NULL,
  source VARCHAR(40) NOT NULL,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_whatsapp_consent_phone (phone_e164, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_whatsapp_appointments (
  appointment_id VARCHAR(64) NOT NULL PRIMARY KEY,
  phone_e164 VARCHAR(20) NULL,
  appointment_at_utc DATETIME NOT NULL,
  clinic_timezone VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL,
  consent_event_id VARCHAR(80) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_whatsapp_appointment_due (status, appointment_at_utc),
  INDEX idx_whatsapp_appointment_phone (phone_e164)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinic_whatsapp_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  appointment_id VARCHAR(64) NOT NULL,
  appointment_at_utc DATETIME NOT NULL,
  reminder_offset SMALLINT UNSIGNED NOT NULL,
  phone_e164 VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  whatsapp_message_id VARCHAR(160) NULL,
  provider_status VARCHAR(32) NOT NULL DEFAULT '',
  last_error VARCHAR(255) NOT NULL DEFAULT '',
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_whatsapp_reminder (appointment_id, appointment_at_utc, reminder_offset),
  INDEX idx_whatsapp_message_due (status, next_attempt_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

