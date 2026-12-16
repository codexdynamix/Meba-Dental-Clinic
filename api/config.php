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

function ensure_mysql_schema(PDO $pdo): void
{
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

    ensure_mysql_schema($pdo);
    return $pdo;
}
