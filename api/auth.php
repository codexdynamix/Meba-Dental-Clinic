<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

if (strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
}

start_staff_session();
$action = clean_line($_POST['action'] ?? '');
$csrf = clean_line($_POST['csrf'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ''));
$expectedCsrf = (string)($_SESSION['csrf_token'] ?? '');
if ($csrf === '' || $expectedCsrf === '' || !hash_equals($expectedCsrf, $csrf)) {
    json_response(403, ['ok' => false, 'error' => 'Security token expired. Refresh the page and try again.']);
}

if ($action === 'logout') {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], '', $params['secure'], $params['httponly']);
    }
    session_destroy();
    json_response(200, ['ok' => true]);
}

$cfg = get_app_config();
if ($action === 'setup') {
    if ($cfg['staff_setup_token'] === '') {
        json_response(503, ['ok' => false, 'error' => 'Staff setup is disabled until the owner configures a one-time setup token.']);
    }

    $setupToken = (string)($_POST['setup_token'] ?? '');
    $username = strtolower(clean_line($_POST['username'] ?? ''));
    $name = clean_line($_POST['name'] ?? '');
    $email = strtolower(clean_line($_POST['email'] ?? ''));
    $password = (string)($_POST['password'] ?? '');

    if (!hash_equals($cfg['staff_setup_token'], $setupToken)) {
        usleep(250000);
        json_response(403, ['ok' => false, 'error' => 'The setup token is not valid.']);
    }
    if (!preg_match('/^[a-z0-9._-]{3,80}$/', $username)) {
        json_response(400, ['ok' => false, 'error' => 'Use a username with 3–80 letters, numbers, dots, underscores, or hyphens.']);
    }
    if ($name === '' || strlen($name) > 160 || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 180) {
        json_response(400, ['ok' => false, 'error' => 'Enter a staff name and valid work email.']);
    }
    if (strlen($password) < 12 || strlen($password) > 200) {
        json_response(400, ['ok' => false, 'error' => 'Choose a password with at least 12 characters.']);
    }

    try {
        $pdo = get_pdo();
        $bootstrapLock = (int)$pdo->query("SELECT GET_LOCK('meba_staff_bootstrap', 5)")->fetchColumn();
        if ($bootstrapLock !== 1) {
            json_response(503, ['ok' => false, 'error' => 'Initial account setup is busy. Try again shortly.']);
        }
        $pdo->beginTransaction();
        $count = (int)$pdo->query('SELECT COUNT(*) FROM clinic_staff_users')->fetchColumn();
        if ($count !== 0) {
            $pdo->rollBack();
            $pdo->query("SELECT RELEASE_LOCK('meba_staff_bootstrap')");
            json_response(409, ['ok' => false, 'error' => 'Initial setup has already been completed. Sign in instead.']);
        }
        $stmt = $pdo->prepare(
            'INSERT INTO clinic_staff_users (username, name, email, role, password_hash, active)
             VALUES (:username, :name, :email, :role, :password_hash, 1)'
        );
        $stmt->execute([
            ':username' => $username,
            ':name' => $name,
            ':email' => $email,
            ':role' => 'Practice owner',
            ':password_hash' => password_hash($password, PASSWORD_DEFAULT),
        ]);
        $pdo->commit();
        $pdo->query("SELECT RELEASE_LOCK('meba_staff_bootstrap')");
    } catch (Throwable $error) {
        if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if (!empty($bootstrapLock) && isset($pdo) && $pdo instanceof PDO) {
            $pdo->query("SELECT RELEASE_LOCK('meba_staff_bootstrap')");
        }
        error_log('Initial MEBA staff account setup failed: ' . $error->getMessage());
        json_response(500, ['ok' => false, 'error' => 'The owner account could not be created. Check server configuration.']);
    }

    header('Location: /admin?setup=complete', true, 303);
    exit;
}

if ($action !== 'login') {
    json_response(400, ['ok' => false, 'error' => 'Unknown authentication action.']);
}

$username = strtolower(clean_line($_POST['username'] ?? ''));
$password = (string)($_POST['password'] ?? '');
$remoteAddress = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
$ipHash = hash_hmac('sha256', $remoteAddress, $cfg['db_pass'] ?: $cfg['staff_setup_token']);

try {
    $pdo = get_pdo();
    $attempt = $pdo->prepare(
        'SELECT attempts, window_started_at, blocked_until
         FROM clinic_staff_login_attempts WHERE ip_hash = :ip_hash LIMIT 1'
    );
    $attempt->execute([':ip_hash' => $ipHash]);
    $limit = $attempt->fetch();
    if ($limit && $limit['blocked_until'] && strtotime((string)$limit['blocked_until'] . ' UTC') > time()) {
        json_response(429, ['ok' => false, 'error' => 'Too many sign-in attempts. Try again later.']);
    }

    $userQuery = $pdo->prepare(
        'SELECT id, username, name, email, role, password_hash
         FROM clinic_staff_users WHERE username = :username AND active = 1 LIMIT 1'
    );
    $userQuery->execute([':username' => $username]);
    $user = $userQuery->fetch();

    if (!$user || !password_verify($password, (string)$user['password_hash'])) {
        $windowStart = $limit ? strtotime((string)$limit['window_started_at'] . ' UTC') : false;
        $attempts = $limit && $windowStart && $windowStart > time() - 900
            ? (int)$limit['attempts'] + 1
            : 1;
        $blockedUntil = $attempts >= 5 ? gmdate('Y-m-d H:i:s', time() + 900) : null;
        $saveAttempt = $pdo->prepare(
            'INSERT INTO clinic_staff_login_attempts (ip_hash, attempts, window_started_at, blocked_until)
             VALUES (:ip_hash, :attempts, NOW(), :blocked_until)
             ON DUPLICATE KEY UPDATE attempts = VALUES(attempts), window_started_at = VALUES(window_started_at), blocked_until = VALUES(blocked_until)'
        );
        $saveAttempt->execute([
            ':ip_hash' => $ipHash,
            ':attempts' => $attempts,
            ':blocked_until' => $blockedUntil,
        ]);
        usleep(250000);
        header('Location: /admin?error=1', true, 303);
        exit;
    }

    $pdo->prepare('DELETE FROM clinic_staff_login_attempts WHERE ip_hash = :ip_hash')
        ->execute([':ip_hash' => $ipHash]);
    session_regenerate_id(true);
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    $_SESSION['staff_user'] = [
        'id' => (int)$user['id'],
        'username' => (string)$user['username'],
        'name' => (string)$user['name'],
        'email' => (string)$user['email'],
        'role' => (string)$user['role'],
    ];
    $_SESSION['last_activity'] = time();
    header('Location: /admin', true, 303);
    exit;
} catch (Throwable $error) {
    error_log('MEBA staff sign-in failed: ' . $error->getMessage());
    json_response(503, ['ok' => false, 'error' => 'Staff sign-in is temporarily unavailable.']);
}
