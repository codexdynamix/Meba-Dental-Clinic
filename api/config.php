<?php
declare(strict_types=1);

const ALLOWED_ROLES = [
    'Practice owner',
    'Front desk',
    'Dentist',
    'Dental hygienist',
];

const WRITE_ROLES = [
    'Practice owner',
    'Front desk',
];

const OWNER_ONLY_SCOPES = [
    'settings',
    'budgets',
    'delete-goal',
];

const ALLOWED_ENQUIRY_STATUSES = [
    'New',
    'Contacted',
    'Scheduled',
    'Archived',
];

function get_app_config(): array
{
    $localFile = __DIR__ . '/config.local.php';
    $local = is_file($localFile) ? (require $localFile) : [];
    if (!is_array($local)) {
        $local = [];
    }

    return [
        'db_host' => (string)($local['db_host'] ?? getenv('DB_HOST') ?: 'localhost'),
        'db_port' => (string)($local['db_port'] ?? getenv('DB_PORT') ?: '3306'),
        'db_name' => (string)($local['db_name'] ?? getenv('DB_NAME') ?: ''),
        'db_user' => (string)($local['db_user'] ?? getenv('DB_USER') ?: ''),
        'db_pass' => (string)($local['db_pass'] ?? getenv('DB_PASS') ?: ''),
        'form_origin' => (string)($local['form_origin'] ?? getenv('FORM_ORIGIN') ?: 'https://meba.dental'),
        'mail_from' => (string)($local['mail_from'] ?? getenv('MAIL_FROM') ?: 'noreply@meba.dental'),
        'mail_from_name' => (string)($local['mail_from_name'] ?? getenv('MAIL_FROM_NAME') ?: 'MEBA Dental Clinic'),
        'mail_reply_to' => (string)($local['mail_reply_to'] ?? getenv('MAIL_REPLY_TO') ?: 'meba9893@gmail.com'),
        'staff_setup_token' => (string)($local['staff_setup_token'] ?? getenv('STAFF_SETUP_TOKEN') ?: ''),
        'whatsapp_enabled' => filter_var($local['whatsapp_enabled'] ?? getenv('WHATSAPP_ENABLED') ?: false, FILTER_VALIDATE_BOOLEAN),
        'whatsapp_access_token' => (string)($local['whatsapp_access_token'] ?? getenv('WHATSAPP_ACCESS_TOKEN') ?: ''),
        'whatsapp_phone_number_id' => (string)(($local['whatsapp_phone_number_id'] ?? getenv('WHATSAPP_PHONE_NUMBER_ID')) ?: '1477636402105721'),
        'whatsapp_app_secret' => (string)($local['whatsapp_app_secret'] ?? getenv('WHATSAPP_APP_SECRET') ?: ''),
        'whatsapp_webhook_verify_token' => (string)($local['whatsapp_webhook_verify_token'] ?? getenv('WHATSAPP_WEBHOOK_VERIFY_TOKEN') ?: ''),
        'whatsapp_patient_template_name' => trim((string)($local['whatsapp_patient_template_name'] ?? getenv('WHATSAPP_PATIENT_TEMPLATE_NAME') ?: 'meba_patient_appointment_reminder')),
        'whatsapp_provider_template_name' => trim((string)($local['whatsapp_provider_template_name'] ?? getenv('WHATSAPP_PROVIDER_TEMPLATE_NAME') ?: 'meba_provider_appointment_alert')),
        'whatsapp_staff_template_name' => trim((string)($local['whatsapp_staff_template_name'] ?? getenv('WHATSAPP_STAFF_TEMPLATE_NAME') ?: 'meba_staff_appointment_alert')),
        'whatsapp_time_proposal_template_name' => trim((string)($local['whatsapp_time_proposal_template_name'] ?? getenv('WHATSAPP_TIME_PROPOSAL_TEMPLATE_NAME') ?: 'meba_patient_time_proposal')),
        'whatsapp_reschedule_confirmation_template_name' => trim((string)($local['whatsapp_reschedule_confirmation_template_name'] ?? getenv('WHATSAPP_RESCHEDULE_CONFIRMATION_TEMPLATE_NAME') ?: 'meba_patient_reschedule_confirmation')),
        'whatsapp_cancellation_confirmation_template_name' => trim((string)($local['whatsapp_cancellation_confirmation_template_name'] ?? getenv('WHATSAPP_CANCELLATION_CONFIRMATION_TEMPLATE_NAME') ?: 'meba_patient_cancellation_confirmation')),
        'whatsapp_booking_confirmation_template_name' => trim((string)($local['whatsapp_booking_confirmation_template_name'] ?? getenv('WHATSAPP_BOOKING_CONFIRMATION_TEMPLATE_NAME') ?: 'meba_patient_booking_confirmation')),
        'whatsapp_template_language' => trim((string)($local['whatsapp_template_language'] ?? getenv('WHATSAPP_TEMPLATE_LANGUAGE') ?: 'en')),
        'whatsapp_graph_api_version' => (string)($local['whatsapp_graph_api_version'] ?? getenv('WHATSAPP_GRAPH_API_VERSION') ?: 'v24.0'),
        'whatsapp_default_country_code' => (string)($local['whatsapp_default_country_code'] ?? getenv('WHATSAPP_DEFAULT_COUNTRY_CODE') ?: '+91'),
        'clinic_timezone' => (string)($local['clinic_timezone'] ?? getenv('CLINIC_TIMEZONE') ?: 'Asia/Kolkata'),
    ];
}

function json_response(int $status, array $payload): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if (!is_string($raw) || trim($raw) === '') {
        return [];
    }
    $parsed = json_decode($raw, true);
    return is_array($parsed) ? $parsed : [];
}

function clean_line($value): string
{
    return trim(str_replace(["\r", "\n", "\0"], '', (string)$value));
}

function whatsapp_normalize_phone(string $input, string $defaultCountryCode): ?string
{
    $input = trim($input);
    if ($input === '') {
        return null;
    }

    $digits = preg_replace('/\D+/', '', $input) ?? '';
    $countryDigits = preg_replace('/\D+/', '', $defaultCountryCode) ?? '';
    if ($digits === '') {
        return null;
    }
    if (str_starts_with($input, '+')) {
        $number = $digits;
    } elseif (strlen($digits) === 10 && $countryDigits !== '') {
        $number = $countryDigits . $digits;
    } elseif (strlen($digits) >= 11 && strlen($digits) <= 15) {
        $number = $digits;
    } else {
        return null;
    }

    return strlen($number) >= 8 && strlen($number) <= 15 ? '+' . $number : null;
}

function start_staff_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    session_name('meba_staff');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();

    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
}

function current_staff_user(): ?array
{
    start_staff_session();
    if (!empty($_SESSION['staff_user']) && (int)($_SESSION['last_activity'] ?? 0) < time() - 1800) {
        unset($_SESSION['staff_user']);
        session_regenerate_id(true);
    }
    $user = $_SESSION['staff_user'] ?? null;
    if (is_array($user)) {
        $_SESSION['last_activity'] = time();
    }
    return is_array($user) ? $user : null;
}

function require_staff_session(bool $requireCsrf = false, array $allowedRoles = []): array
{
    $user = current_staff_user();
    if (!$user || empty($user['id']) || empty($user['role'])) {
        json_response(401, ['ok' => false, 'error' => 'Sign in to the clinic backoffice.']);
    }

    if ($allowedRoles && !in_array($user['role'], $allowedRoles, true)) {
        json_response(403, ['ok' => false, 'error' => 'Your staff role cannot perform this action.']);
    }

    if ($requireCsrf) {
        $token = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
        $expected = (string)($_SESSION['csrf_token'] ?? '');
        if ($token === '' || $expected === '' || !hash_equals($expected, $token)) {
            json_response(403, ['ok' => false, 'error' => 'Security token expired. Refresh the page and try again.']);
        }
    }

    return $user;
}

function ensure_mysql_schema(PDO $pdo): void
{
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_staff_users (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            username VARCHAR(80) NOT NULL UNIQUE,
            name VARCHAR(160) NOT NULL,
            email VARCHAR(180) NOT NULL DEFAULT '',
            role VARCHAR(64) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            whatsapp_phone_e164 VARCHAR(20) NULL,
            whatsapp_opted_in TINYINT(1) NOT NULL DEFAULT 0,
            whatsapp_opted_in_at DATETIME NULL,
            whatsapp_inbox_enabled TINYINT(1) NOT NULL DEFAULT 0,
            active TINYINT(1) NOT NULL DEFAULT 1,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_staff_active_role (active, role)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_staff_login_attempts (
            ip_hash CHAR(64) NOT NULL PRIMARY KEY,
            attempts INT UNSIGNED NOT NULL DEFAULT 0,
            window_started_at DATETIME NOT NULL,
            blocked_until DATETIME NULL,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_staff_attempts_blocked (blocked_until)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_staff_password_resets (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            staff_user_id BIGINT UNSIGNED NOT NULL,
            token_hash CHAR(64) NOT NULL,
            expires_at DATETIME NOT NULL,
            consumed_at DATETIME NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_staff_password_reset_token (token_hash),
            INDEX idx_staff_password_reset_user_created (staff_user_id, created_at),
            INDEX idx_staff_password_reset_expiry (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_staff_recovery_attempts (
            ip_hash CHAR(64) NOT NULL PRIMARY KEY,
            attempts INT UNSIGNED NOT NULL DEFAULT 0,
            window_started_at DATETIME NOT NULL,
            blocked_until DATETIME NULL,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_staff_recovery_blocked (blocked_until)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_enquiries (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_accounting_state (
            workspace_id VARCHAR(64) NOT NULL PRIMARY KEY,
            state_json LONGTEXT NOT NULL,
            updated_by VARCHAR(160) NOT NULL,
            updated_by_role VARCHAR(64) NOT NULL,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_schedule_state (
            workspace_id VARCHAR(64) NOT NULL PRIMARY KEY,
            state_json LONGTEXT NOT NULL,
            revision BIGINT UNSIGNED NOT NULL DEFAULT 0,
            updated_by VARCHAR(160) NOT NULL DEFAULT '',
            updated_by_role VARCHAR(64) NOT NULL DEFAULT '',
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_accounting_audit (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_electronic_docs (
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
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_consents (
            phone_e164 VARCHAR(20) NOT NULL PRIMARY KEY,
            opted_in TINYINT(1) NOT NULL DEFAULT 0,
            consent_event_id VARCHAR(80) NOT NULL DEFAULT '',
            consent_source VARCHAR(40) NOT NULL DEFAULT '',
            consent_at DATETIME NULL,
            opted_out_at DATETIME NULL,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_consent_events (
            event_id VARCHAR(80) NOT NULL PRIMARY KEY,
            phone_e164 VARCHAR(20) NOT NULL,
            action VARCHAR(16) NOT NULL,
            source VARCHAR(40) NOT NULL,
            occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_whatsapp_consent_phone (phone_e164, occurred_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_appointments (
            appointment_id VARCHAR(64) NOT NULL PRIMARY KEY,
            phone_e164 VARCHAR(20) NULL,
            patient_name VARCHAR(160) NOT NULL DEFAULT '',
            appointment_at_utc DATETIME NOT NULL,
            clinic_timezone VARCHAR(64) NOT NULL,
            status VARCHAR(32) NOT NULL,
            consent_event_id VARCHAR(80) NULL,
            provider_name VARCHAR(160) NOT NULL DEFAULT '',
            provider_staff_user_id BIGINT UNSIGNED NULL,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_whatsapp_appointment_due (status, appointment_at_utc),
            INDEX idx_whatsapp_appointment_phone (phone_e164)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_messages (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            appointment_id VARCHAR(64) NOT NULL,
            appointment_at_utc DATETIME NOT NULL,
            reminder_offset SMALLINT UNSIGNED NOT NULL,
            audience VARCHAR(16) NOT NULL DEFAULT 'patient',
            recipient_staff_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
            phone_e164 VARCHAR(20) NOT NULL,
            patient_name VARCHAR(160) NOT NULL DEFAULT '',
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
            next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            whatsapp_message_id VARCHAR(160) NULL,
            provider_status VARCHAR(32) NOT NULL DEFAULT '',
            last_error VARCHAR(255) NOT NULL DEFAULT '',
            sent_at DATETIME NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_whatsapp_reminder_recipient (appointment_id, appointment_at_utc, reminder_offset, audience, recipient_staff_user_id, phone_e164),
            INDEX idx_whatsapp_message_lookup (whatsapp_message_id),
            INDEX idx_whatsapp_message_due (status, next_attempt_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_reschedule_requests (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            appointment_id VARCHAR(64) NOT NULL,
            patient_phone_e164 VARCHAR(20) NOT NULL,
            patient_name VARCHAR(160) NOT NULL DEFAULT '',
            original_appointment_at_utc DATETIME NOT NULL,
            inbound_message_id VARCHAR(160) NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            handled_at DATETIME NULL,
            handled_by_staff_user_id BIGINT UNSIGNED NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_whatsapp_reschedule_inbound (inbound_message_id),
            INDEX idx_whatsapp_reschedule_status_created (status, requested_at),
            INDEX idx_whatsapp_reschedule_appointment (appointment_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_conversations (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            phone_e164 VARCHAR(20) NOT NULL,
            contact_name VARCHAR(160) NOT NULL DEFAULT '',
            status VARCHAR(16) NOT NULL DEFAULT 'open',
            assigned_staff_user_id BIGINT UNSIGNED NULL,
            human_handling TINYINT(1) NOT NULL DEFAULT 1,
            intent VARCHAR(32) NOT NULL DEFAULT '',
            bot_last_reply_at DATETIME NULL,
            service_window_expires_at DATETIME NULL,
            last_message_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_message_preview VARCHAR(500) NOT NULL DEFAULT '',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_whatsapp_conversation_phone (phone_e164),
            INDEX idx_whatsapp_conversation_status_activity (status, last_message_at),
            INDEX idx_whatsapp_conversation_assignee_activity (assigned_staff_user_id, last_message_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_inbox_messages (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            conversation_id BIGINT UNSIGNED NOT NULL,
            appointment_id VARCHAR(64) NULL,
            template_key VARCHAR(64) NOT NULL DEFAULT '',
            idempotency_key VARCHAR(100) NULL,
            whatsapp_message_id VARCHAR(160) NULL,
            direction VARCHAR(16) NOT NULL,
            message_type VARCHAR(32) NOT NULL DEFAULT 'text',
            body TEXT NOT NULL,
            media_id VARCHAR(160) NULL,
            media_mime_type VARCHAR(127) NOT NULL DEFAULT '',
            media_filename VARCHAR(255) NOT NULL DEFAULT '',
            media_sha256 CHAR(64) NOT NULL DEFAULT '',
            status VARCHAR(20) NOT NULL DEFAULT 'received',
            sender_staff_user_id BIGINT UNSIGNED NULL,
            last_error VARCHAR(255) NOT NULL DEFAULT '',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_whatsapp_inbox_message_wamid (whatsapp_message_id),
            UNIQUE KEY uq_whatsapp_inbox_idempotency (idempotency_key),
            INDEX idx_whatsapp_inbox_appointment_template (appointment_id, template_key),
            INDEX idx_whatsapp_inbox_message_conversation (conversation_id, created_at, id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_inbox_audit (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            conversation_id BIGINT UNSIGNED NOT NULL,
            staff_user_id BIGINT UNSIGNED NOT NULL,
            event_type VARCHAR(24) NOT NULL,
            details VARCHAR(255) NOT NULL DEFAULT '',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_whatsapp_inbox_audit_conversation (conversation_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS clinic_whatsapp_bot_replies (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            conversation_id BIGINT UNSIGNED NOT NULL,
            inbound_message_id VARCHAR(160) NOT NULL,
            inbox_message_id BIGINT UNSIGNED NULL,
            phone_e164 VARCHAR(20) NOT NULL,
            message_type VARCHAR(16) NOT NULL,
            body TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
            next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            whatsapp_message_id VARCHAR(160) NULL,
            last_error VARCHAR(255) NOT NULL DEFAULT '',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_whatsapp_bot_reply_inbound (inbound_message_id),
            UNIQUE KEY uq_whatsapp_bot_reply_inbox_message (inbox_message_id),
            INDEX idx_whatsapp_bot_reply_due (status, next_attempt_at),
            INDEX idx_whatsapp_bot_reply_wamid (whatsapp_message_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );

    foreach ([
        ['clinic_whatsapp_inbox_messages', 'idx_whatsapp_inbox_message_created'],
        ['clinic_whatsapp_bot_replies', 'idx_whatsapp_bot_reply_created'],
        ['clinic_whatsapp_conversations', 'idx_whatsapp_conversation_last_message'],
    ] as [$table, $index]) {
        if (!$pdo->query("SHOW INDEX FROM `{$table}` WHERE Key_name = " . $pdo->quote($index))->fetch()) {
            $column = $table === 'clinic_whatsapp_conversations' ? 'last_message_at' : 'created_at';
            $pdo->exec("ALTER TABLE `{$table}` ADD INDEX `{$index}` (`{$column}`)");
        }
    }

    foreach ([
        ['clinic_staff_users', 'whatsapp_phone_e164', 'VARCHAR(20) NULL'],
        ['clinic_staff_users', 'whatsapp_opted_in', 'TINYINT(1) NOT NULL DEFAULT 0'],
        ['clinic_staff_users', 'whatsapp_opted_in_at', 'DATETIME NULL'],
        ['clinic_staff_users', 'whatsapp_inbox_enabled', 'TINYINT(1) NOT NULL DEFAULT 0'],
        ['clinic_whatsapp_conversations', 'human_handling', 'TINYINT(1) NOT NULL DEFAULT 1'],
        ['clinic_whatsapp_conversations', 'intent', "VARCHAR(32) NOT NULL DEFAULT ''"],
        ['clinic_whatsapp_conversations', 'bot_last_reply_at', 'DATETIME NULL'],
        ['clinic_whatsapp_inbox_messages', 'appointment_id', 'VARCHAR(64) NULL'],
        ['clinic_whatsapp_inbox_messages', 'template_key', "VARCHAR(64) NOT NULL DEFAULT ''"],
        ['clinic_whatsapp_inbox_messages', 'idempotency_key', 'VARCHAR(100) NULL'],
        ['clinic_whatsapp_inbox_messages', 'media_id', 'VARCHAR(160) NULL'],
        ['clinic_whatsapp_inbox_messages', 'media_mime_type', "VARCHAR(127) NOT NULL DEFAULT ''"],
        ['clinic_whatsapp_inbox_messages', 'media_filename', "VARCHAR(255) NOT NULL DEFAULT ''"],
        ['clinic_whatsapp_inbox_messages', 'media_sha256', "CHAR(64) NOT NULL DEFAULT ''"],
        ['clinic_whatsapp_inbox_messages', 'hidden_in_inbox', 'TINYINT(1) NOT NULL DEFAULT 0'],
        ['clinic_whatsapp_appointments', 'patient_name', "VARCHAR(160) NOT NULL DEFAULT ''"],
        ['clinic_whatsapp_appointments', 'provider_name', "VARCHAR(160) NOT NULL DEFAULT ''"],
        ['clinic_whatsapp_appointments', 'provider_staff_user_id', 'BIGINT UNSIGNED NULL'],
        ['clinic_whatsapp_messages', 'audience', "VARCHAR(16) NOT NULL DEFAULT 'patient'"],
        ['clinic_whatsapp_messages', 'recipient_staff_user_id', 'BIGINT UNSIGNED NOT NULL DEFAULT 0'],
        ['clinic_whatsapp_messages', 'patient_name', "VARCHAR(160) NOT NULL DEFAULT ''"],
    ] as [$table, $column, $definition]) {
        if (!$pdo->query("SHOW COLUMNS FROM `{$table}` LIKE " . $pdo->quote($column))->fetch()) {
            $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$definition}");
        }
    }

    if (!$pdo->query(
        "SHOW INDEX FROM clinic_whatsapp_inbox_messages WHERE Key_name = 'uq_whatsapp_inbox_idempotency'"
    )->fetch()) {
        $pdo->exec(
            'ALTER TABLE clinic_whatsapp_inbox_messages
             ADD UNIQUE KEY uq_whatsapp_inbox_idempotency (idempotency_key)'
        );
    }

    if (!$pdo->query(
        "SHOW INDEX FROM clinic_whatsapp_inbox_messages WHERE Key_name = 'idx_whatsapp_inbox_appointment_template'"
    )->fetch()) {
        $pdo->exec(
            'ALTER TABLE clinic_whatsapp_inbox_messages
             ADD INDEX idx_whatsapp_inbox_appointment_template (appointment_id, template_key)'
        );
    }

    $legacyReminderIndex = $pdo->query(
        "SHOW INDEX FROM clinic_whatsapp_messages WHERE Key_name = 'uq_whatsapp_reminder'"
    )->fetch();
    if ($legacyReminderIndex) {
        $pdo->exec(
            "UPDATE clinic_whatsapp_messages
             SET status = 'cancelled', patient_name = ''
             WHERE status IN ('pending', 'retry', 'sending')"
        );
        $pdo->exec('ALTER TABLE clinic_whatsapp_messages DROP INDEX uq_whatsapp_reminder');
    }
    if (!$pdo->query("SHOW INDEX FROM clinic_whatsapp_messages WHERE Key_name = 'uq_whatsapp_reminder_recipient'")->fetch()) {
        $pdo->exec(
            'ALTER TABLE clinic_whatsapp_messages
             ADD UNIQUE KEY uq_whatsapp_reminder_recipient
               (appointment_id, appointment_at_utc, reminder_offset, audience, recipient_staff_user_id, phone_e164)'
        );
    }
    if (!$pdo->query("SHOW INDEX FROM clinic_whatsapp_messages WHERE Key_name = 'idx_whatsapp_message_lookup'")->fetch()) {
        $pdo->exec('ALTER TABLE clinic_whatsapp_messages ADD INDEX idx_whatsapp_message_lookup (whatsapp_message_id)');
    }
}

function get_pdo(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $cfg = get_app_config();
    if ($cfg['db_name'] === '' || $cfg['db_user'] === '') {
        throw new RuntimeException('MySQL database credentials are not configured in api/config.local.php.');
    }

    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
        $cfg['db_host'],
        $cfg['db_port'],
        $cfg['db_name']
    );

    $pdo = new PDO($dsn, $cfg['db_user'], $cfg['db_pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);

    $pdo->exec("SET time_zone = '+00:00'");
    ensure_mysql_schema($pdo);
    return $pdo;
}
