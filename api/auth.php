<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

function staff_recovery_ip_hash(array $config): string
{
    $secret = $config['db_pass'] !== '' ? $config['db_pass'] : $config['staff_setup_token'];
    return hash_hmac(
        'sha256',
        'staff-recovery:' . (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown'),
        $secret
    );
}

function allow_staff_recovery_attempt(PDO $pdo, string $ipHash): bool
{
    $attempt = $pdo->prepare(
        'SELECT attempts, window_started_at, blocked_until
         FROM clinic_staff_recovery_attempts WHERE ip_hash = :ip_hash LIMIT 1'
    );
    $attempt->execute([':ip_hash' => $ipHash]);
    $limit = $attempt->fetch();
    if ($limit && $limit['blocked_until'] && strtotime((string)$limit['blocked_until'] . ' UTC') > time()) {
        return false;
    }

    $windowStart = $limit ? strtotime((string)$limit['window_started_at'] . ' UTC') : false;
    $withinWindow = $windowStart && $windowStart > time() - 900;
    $attempts = $withinWindow ? (int)$limit['attempts'] + 1 : 1;
    $windowStartedAt = $withinWindow ? (string)$limit['window_started_at'] : gmdate('Y-m-d H:i:s');
    $blockedUntil = $attempts >= 5 ? gmdate('Y-m-d H:i:s', time() + 900) : null;
    $saveAttempt = $pdo->prepare(
        'INSERT INTO clinic_staff_recovery_attempts (ip_hash, attempts, window_started_at, blocked_until)
         VALUES (:ip_hash, :attempts, :window_started_at, :blocked_until)
         ON DUPLICATE KEY UPDATE attempts = VALUES(attempts), window_started_at = VALUES(window_started_at), blocked_until = VALUES(blocked_until)'
    );
    $saveAttempt->execute([
        ':ip_hash' => $ipHash,
        ':attempts' => $attempts,
        ':window_started_at' => $windowStartedAt,
        ':blocked_until' => $blockedUntil,
    ]);

    return $attempts < 5;
}

function send_staff_password_reset_email(array $config, string $recipient, string $token): bool
{
    if (!function_exists('mail')) {
        return false;
    }

    $fromEmail = filter_var($config['mail_from'], FILTER_VALIDATE_EMAIL) ? $config['mail_from'] : 'noreply@meba.dental';
    $fromName = clean_line($config['mail_from_name'] ?: 'MEBA Dental Clinic');
    $fromName = str_replace(['"', '<', '>'], '', $fromName);
    $replyTo = filter_var($config['mail_reply_to'], FILTER_VALIDATE_EMAIL) ? $config['mail_reply_to'] : $fromEmail;
    $resetUrl = 'https://mebadentalclinic.com/admin?recover=1#reset=' . rawurlencode($token);
    $subject = 'MEBA Dental Clinic password reset';
    $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
    $headers = [
        sprintf('From: "%s" <%s>', $fromName, $fromEmail),
        sprintf('Reply-To: %s', $replyTo),
        'Content-Type: text/plain; charset=UTF-8',
        'X-Mailer: MEBA-Dental-Backoffice',
    ];
    $body = "A password reset was requested for your MEBA staff account.\n\n"
        . "Use this link within 30 minutes to set a new password:\n"
        . $resetUrl . "\n\n"
        . "If you did not request this, you can ignore this email.";

    $emailed = @mail($recipient, $encodedSubject, $body, implode("\r\n", $headers), '-f' . $fromEmail);
    if (!$emailed) {
        $emailed = @mail($recipient, $encodedSubject, $body, implode("\r\n", $headers));
    }

    return $emailed;
}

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
if ($action === 'forgot') {
    $email = strtolower(clean_line($_POST['email'] ?? ''));
    try {
        $pdo = get_pdo();
        if (allow_staff_recovery_attempt($pdo, staff_recovery_ip_hash($cfg))
            && filter_var($email, FILTER_VALIDATE_EMAIL)
            && strlen($email) <= 180) {
            $userQuery = $pdo->prepare(
                'SELECT id, email FROM clinic_staff_users WHERE email = :email AND active = 1 LIMIT 2'
            );
            $userQuery->execute([':email' => $email]);
            $users = $userQuery->fetchAll();

            if (count($users) === 1) {
                $staffUserId = (int)$users[0]['id'];
                $pdo->beginTransaction();
                $userLock = $pdo->prepare(
                    'SELECT id FROM clinic_staff_users WHERE id = :id AND active = 1 FOR UPDATE'
                );
                $userLock->execute([':id' => $staffUserId]);

                if ($userLock->fetchColumn() !== false) {
                    $recentRequests = $pdo->prepare(
                        'SELECT COUNT(*) FROM clinic_staff_password_resets
                         WHERE staff_user_id = :staff_user_id
                           AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 15 MINUTE)'
                    );
                    $recentRequests->execute([':staff_user_id' => $staffUserId]);
                    if ((int)$recentRequests->fetchColumn() < 3) {
                        $pdo->prepare(
                            'UPDATE clinic_staff_password_resets
                             SET consumed_at = UTC_TIMESTAMP()
                             WHERE staff_user_id = :staff_user_id AND consumed_at IS NULL'
                        )->execute([':staff_user_id' => $staffUserId]);

                        $token = bin2hex(random_bytes(32));
                        $insertReset = $pdo->prepare(
                            'INSERT INTO clinic_staff_password_resets (staff_user_id, token_hash, expires_at)
                             VALUES (:staff_user_id, :token_hash, :expires_at)'
                        );
                        $insertReset->execute([
                            ':staff_user_id' => $staffUserId,
                            ':token_hash' => hash('sha256', $token),
                            ':expires_at' => gmdate('Y-m-d H:i:s', time() + 1800),
                        ]);
                        $pdo->commit();

                        if (!send_staff_password_reset_email($cfg, $email, $token)) {
                            error_log('MEBA staff password reset email could not be delivered.');
                        }
                    } else {
                        $pdo->rollBack();
                    }
                } else {
                    $pdo->rollBack();
                }
            }
        }
    } catch (Throwable $error) {
        if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('MEBA staff password recovery request failed: ' . $error->getMessage());
        header('Location: /admin?recover=1&forgot=unavailable', true, 303);
        exit;
    }

    header('Location: /admin?recover=1&forgot=sent', true, 303);
    exit;
}

if ($action === 'reset') {
    $token = clean_line($_POST['reset_token'] ?? '');
    $password = (string)($_POST['password'] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
        header('Location: /admin?recover=1&reset=invalid', true, 303);
        exit;
    }
    if (strlen($password) < 8 || strlen($password) > 200) {
        header('Location: /admin?recover=1&reset=weak', true, 303);
        exit;
    }

    try {
        $pdo = get_pdo();
        if (!allow_staff_recovery_attempt($pdo, staff_recovery_ip_hash($cfg))) {
            header('Location: /admin?recover=1&reset=invalid', true, 303);
            exit;
        }

        $pdo->beginTransaction();
        $resetQuery = $pdo->prepare(
            'SELECT resets.staff_user_id
             FROM clinic_staff_password_resets AS resets
             INNER JOIN clinic_staff_users AS staff ON staff.id = resets.staff_user_id
             WHERE resets.token_hash = :token_hash
               AND resets.consumed_at IS NULL
               AND resets.expires_at > UTC_TIMESTAMP()
               AND staff.active = 1
             FOR UPDATE'
        );
        $resetQuery->execute([':token_hash' => hash('sha256', $token)]);
        $reset = $resetQuery->fetch();
        if (!$reset) {
            $pdo->rollBack();
            header('Location: /admin?recover=1&reset=invalid', true, 303);
            exit;
        }

        $staffUserId = (int)$reset['staff_user_id'];
        $updatePassword = $pdo->prepare(
            'UPDATE clinic_staff_users SET password_hash = :password_hash WHERE id = :id AND active = 1'
        );
        $updatePassword->execute([
            ':password_hash' => password_hash($password, PASSWORD_DEFAULT),
            ':id' => $staffUserId,
        ]);
        if ($updatePassword->rowCount() !== 1) {
            throw new RuntimeException('Staff password reset did not update an active account.');
        }
        $pdo->prepare(
            'UPDATE clinic_staff_password_resets
             SET consumed_at = UTC_TIMESTAMP()
             WHERE staff_user_id = :staff_user_id AND consumed_at IS NULL'
        )->execute([':staff_user_id' => $staffUserId]);
        $clearCurrentSession = (int)($_SESSION['staff_user']['id'] ?? 0) === $staffUserId;
        $newCsrfToken = $clearCurrentSession ? bin2hex(random_bytes(32)) : null;
        $pdo->commit();
        if ($clearCurrentSession) {
            unset($_SESSION['staff_user'], $_SESSION['last_activity']);
            session_regenerate_id(true);
            $_SESSION['csrf_token'] = $newCsrfToken;
        }
    } catch (Throwable $error) {
        if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('MEBA staff password reset failed: ' . $error->getMessage());
        header('Location: /admin?recover=1&reset=unavailable', true, 303);
        exit;
    }

    header('Location: /admin?recover=1&reset=complete', true, 303);
    exit;
}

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
    if (strlen($password) < 8 || strlen($password) > 200) {
        json_response(400, ['ok' => false, 'error' => 'Choose a password with at least 8 characters.']);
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

$identifier = strtolower(clean_line($_POST['username'] ?? ''));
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

    if (filter_var($identifier, FILTER_VALIDATE_EMAIL)) {
        $userQuery = $pdo->prepare(
            'SELECT id, username, name, email, role, password_hash
             FROM clinic_staff_users WHERE email = :email AND active = 1 LIMIT 2'
        );
        $userQuery->execute([':email' => $identifier]);
        $emailMatches = $userQuery->fetchAll();
        $user = count($emailMatches) === 1 ? $emailMatches[0] : false;
    } else {
        $userQuery = $pdo->prepare(
            'SELECT id, username, name, email, role, password_hash
             FROM clinic_staff_users WHERE username = :username AND active = 1 LIMIT 1'
        );
        $userQuery->execute([':username' => $identifier]);
        $user = $userQuery->fetch();
    }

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
