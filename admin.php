<?php
declare(strict_types=1);

require_once __DIR__ . '/api/config.php';
start_staff_session();

function render_admin_gate(int $status, string $title, string $content): void
{
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    $csrf = htmlspecialchars((string)($_SESSION['csrf_token'] ?? ''), ENT_QUOTES, 'UTF-8');
    echo '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'
        . htmlspecialchars($title, ENT_QUOTES, 'UTF-8')
        . ' · MEBA Admin</title><style>body{font:16px system-ui,sans-serif;background:#f4f3f8;color:#172445;margin:0;min-height:100vh;display:grid;place-items:center}.card{width:min(440px,calc(100% - 32px));background:white;border:1px solid #e5e5ea;border-radius:16px;padding:28px;box-shadow:0 12px 32px #17244514}h1{font-size:22px;margin:0 0 8px}p{line-height:1.55;color:#596380}label{display:block;font-weight:600;margin:14px 0 6px}input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #c9cbd4;border-radius:9px;font:inherit}button{margin-top:18px;padding:12px 16px;border:0;border-radius:9px;background:#233368;color:white;font:inherit;font-weight:600;cursor:pointer}.error{color:#a12727}.hint{font-size:13px}</style><main class="card"><h1>'
        . htmlspecialchars($title, ENT_QUOTES, 'UTF-8')
        . '</h1><input type="hidden" name="csrf" value="' . $csrf . '">'
        . $content . '</main></html>';
    exit;
}

$config = get_app_config();
if ($config['db_name'] === '' || $config['db_user'] === '') {
    render_admin_gate(503, 'Backoffice setup required', '<p>Configure the Hostinger MySQL settings in the private server config, then reload this page.</p>');
}

try {
    $pdo = get_pdo();
    $staffCount = (int)$pdo->query('SELECT COUNT(*) FROM clinic_staff_users')->fetchColumn();
} catch (Throwable $error) {
    error_log('MEBA admin sign-in page could not access MySQL: ' . $error->getMessage());
    render_admin_gate(503, 'Backoffice unavailable', '<p>Staff sign-in is temporarily unavailable. Check the server database connection.</p>');
}

$user = current_staff_user();
$recoveryMode = clean_line($_GET['recover'] ?? '') === '1';
if ($staffCount === 0) {
    if ($config['staff_setup_token'] === '') {
        render_admin_gate(503, 'Owner setup required', '<p>Set a strong one-time <code>staff_setup_token</code> in the private Hostinger config before creating the first owner account.</p>');
    }
    $error = isset($_GET['error']) ? '<p class="error">Account setup failed. Review the fields and try again.</p>' : '';
    $content = $error . '<p>Create the first Practice owner account. The one-time setup token is configured on the server and is not included in this repository.</p><form method="post" action="/api/auth"><input type="hidden" name="csrf" value="' . htmlspecialchars((string)$_SESSION['csrf_token'], ENT_QUOTES, 'UTF-8') . '"><input type="hidden" name="action" value="setup"><label for="setup_token">One-time setup token</label><input id="setup_token" name="setup_token" type="password" autocomplete="off" required><label for="name">Full name</label><input id="name" name="name" autocomplete="name" required><label for="email">Work email</label><input id="email" name="email" type="email" autocomplete="email" required><label for="username">Username</label><input id="username" name="username" autocomplete="username" required><label for="password">Password (8+ characters)</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="8" required><button type="submit">Create owner account</button></form>';
    render_admin_gate(200, 'Create owner account', $content);
}

if (!$user || $recoveryMode) {
    $forgotState = clean_line($_GET['forgot'] ?? '');
    if ($forgotState !== '') {
        $notice = '';
        if ($forgotState === 'sent') {
            $notice = '<p>If an active staff account matches that email, reset instructions will be sent.</p>';
        } elseif ($forgotState === 'unavailable') {
            $notice = '<p class="error">The reset request could not be processed. Try again later.</p>';
        }
        $content = $notice
            . '<form method="post" action="/api/auth"><input type="hidden" name="csrf" value="' . htmlspecialchars((string)$_SESSION['csrf_token'], ENT_QUOTES, 'UTF-8') . '"><input type="hidden" name="action" value="forgot"><label for="recovery_email">Work email</label><input id="recovery_email" name="email" type="email" maxlength="180" autocomplete="email" required><button type="submit">Send reset link</button></form><p><a href="/admin">Back to sign in</a></p>';
        render_admin_gate(200, 'Forgot password', $content);
    }

    $resetState = clean_line($_GET['reset'] ?? '');
    $resetNotice = '';
    if ($resetState === 'complete') {
        $resetNotice = '<p>Password updated. Sign in with your new password.</p>';
    } elseif ($resetState === 'invalid') {
        $resetNotice = '<p class="error">That reset link is invalid or expired. Request a new one.</p>';
    } elseif ($resetState === 'weak') {
        $resetNotice = '<p class="error">Choose a password with 8 to 200 characters.</p>';
    } elseif ($resetState === 'unavailable') {
        $resetNotice = '<p class="error">The password could not be reset. Request a new link and try again.</p>';
    }
    $error = isset($_GET['error']) ? '<p class="error">Email/username or password is incorrect.</p>' : '';
    $csrf = htmlspecialchars((string)$_SESSION['csrf_token'], ENT_QUOTES, 'UTF-8');
    $content = $error . $resetNotice
        . '<p>Sign in with your MEBA staff account.</p><form id="login-form" method="post" action="/api/auth"><input type="hidden" name="csrf" value="' . $csrf . '"><input type="hidden" name="action" value="login"><label for="username">Email or username</label><input id="username" name="username" maxlength="180" autocomplete="username" required><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><button type="submit">Sign in</button></form><p id="forgot-link"><a href="/admin?recover=1&forgot=1">Forgot password?</a></p>'
        . '<p id="reset-link-error" class="error" hidden>This reset link is invalid. Request a new one.</p><form id="password-reset-form" method="post" action="/api/auth" hidden><input type="hidden" name="csrf" value="' . $csrf . '"><input type="hidden" name="action" value="reset"><input id="reset-token" type="hidden" name="reset_token"><label for="reset-password">New password (8+ characters)</label><input id="reset-password" name="password" type="password" minlength="8" maxlength="200" autocomplete="new-password" required><button type="submit">Update password</button><p><a href="/admin">Back to sign in</a></p></form>'
        . '<script>(()=>{const hash=location.hash.slice(1);if(!hash)return;const token=new URLSearchParams(hash).get("reset");history.replaceState(null,"",location.pathname+location.search);if(!token||!/^[a-f0-9]{64}$/.test(token)){document.getElementById("reset-link-error").hidden=false;return;}document.getElementById("login-form").hidden=true;document.getElementById("forgot-link").hidden=true;document.getElementById("password-reset-form").hidden=false;document.getElementById("reset-token").value=token;})();</script>';
    render_admin_gate(200, 'MEBA Backoffice sign in', $content);
}

$indexPath = __DIR__ . '/backoffice/index.html';
$html = file_get_contents($indexPath);
if (!is_string($html)) {
    render_admin_gate(500, 'Backoffice unavailable', '<p>The backoffice page could not be loaded.</p>');
}
$csrf = htmlspecialchars((string)($_SESSION['csrf_token'] ?? ''), ENT_QUOTES, 'UTF-8');
$safeUser = json_encode($user, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
$html = str_replace('</head>', '<meta name="csrf-token" content="' . $csrf . '"><script>window.MEBA_STAFF_USER=' . $safeUser . ';</script></head>', $html);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');
echo $html;
