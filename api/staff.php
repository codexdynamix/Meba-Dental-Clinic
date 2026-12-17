<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$staff = require_staff_session($method !== 'GET');

if ($method === 'GET') {
    try {
        $pdo = get_pdo();
        $rows = $pdo->query(
            'SELECT id, username, name, email, role, active, created_at,
                    whatsapp_phone_e164, whatsapp_opted_in, whatsapp_inbox_enabled
             FROM clinic_staff_users ORDER BY name ASC'
        )->fetchAll();
    } catch (Throwable $error) {
        error_log('MEBA staff list could not be loaded: ' . $error->getMessage());
        json_response(500, ['ok' => false, 'error' => 'Staff accounts could not be loaded.']);
    }
    $isOwner = $staff['role'] === 'Practice owner';
    $accounts = array_map(static function (array $row) use ($isOwner): array {
        $account = [
            'id' => (int)$row['id'],
            'username' => (string)$row['username'],
            'name' => (string)$row['name'],
            'email' => (string)$row['email'],
            'role' => (string)$row['role'],
            'active' => (bool)$row['active'],
            'createdAt' => gmdate('c', strtotime((string)$row['created_at']) ?: time()),
            'whatsappOptedIn' => (bool)$row['whatsapp_opted_in'],
            'whatsappConfigured' => (bool)$row['whatsapp_opted_in'] && (string)($row['whatsapp_phone_e164'] ?? '') !== '',
            'whatsappInboxEnabled' => (bool)$row['whatsapp_inbox_enabled'] || $row['role'] === 'Practice owner',
        ];
        if ($isOwner) {
            $account['whatsappPhone'] = (string)($row['whatsapp_phone_e164'] ?? '');
        }
        return $account;
    }, $rows);
    json_response(200, ['ok' => true, 'staff' => $accounts]);
}

if ($staff['role'] !== 'Practice owner') {
    json_response(403, ['ok' => false, 'error' => 'Only a Practice owner can manage staff accounts and WhatsApp contacts.']);
}

if ($method === 'PATCH') {
    $body = read_json_body();
    $id = filter_var($body['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false || $id === null) {
        json_response(400, ['ok' => false, 'error' => 'Choose a valid staff account.']);
    }

    $phoneInput = clean_line($body['whatsappPhone'] ?? '');
    $cfg = get_app_config();
    $phone = $phoneInput === '' ? null : whatsapp_normalize_phone($phoneInput, $cfg['whatsapp_default_country_code']);
    if ($phoneInput !== '' && $phone === null) {
        json_response(400, ['ok' => false, 'error' => 'Enter a valid international WhatsApp number.']);
    }
    $optedIn = filter_var($body['whatsappOptedIn'] ?? false, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
    $inboxEnabled = array_key_exists('whatsappInboxEnabled', $body)
        ? filter_var($body['whatsappInboxEnabled'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE)
        : null;
    if ($optedIn === null) {
        json_response(400, ['ok' => false, 'error' => 'Confirm whether this staff member has opted in to WhatsApp alerts.']);
    }
    if ($optedIn && $phone === null) {
        json_response(400, ['ok' => false, 'error' => 'A WhatsApp number is required before recording opt-in.']);
    }
    if (array_key_exists('whatsappInboxEnabled', $body) && $inboxEnabled === null) {
        json_response(400, ['ok' => false, 'error' => 'Choose whether this staff member can access the WhatsApp inbox.']);
    }

    try {
        $pdo = get_pdo();
        $accountQuery = $pdo->prepare('SELECT id, role FROM clinic_staff_users WHERE id = :id LIMIT 1');
        $accountQuery->execute([':id' => $id]);
        $existingAccount = $accountQuery->fetch();
        if (!$existingAccount) {
            json_response(404, ['ok' => false, 'error' => 'That staff account could not be found.']);
        }
        if ($existingAccount['role'] === 'Practice owner' && $inboxEnabled === false) {
            json_response(400, ['ok' => false, 'error' => 'Practice owners always retain access to the shared inbox.']);
        }
        $pdo->beginTransaction();
        $update = $pdo->prepare(
            'UPDATE clinic_staff_users
             SET whatsapp_phone_e164 = :phone,
                 whatsapp_opted_in = :opted_in,
                 whatsapp_opted_in_at = :opted_in_at,
                 whatsapp_inbox_enabled = COALESCE(:inbox_enabled, whatsapp_inbox_enabled)
             WHERE id = :id'
        );
        $update->execute([
            ':phone' => $phone,
            ':opted_in' => $optedIn ? 1 : 0,
            ':opted_in_at' => $optedIn ? gmdate('Y-m-d H:i:s') : null,
            ':inbox_enabled' => $inboxEnabled === null ? null : ($inboxEnabled ? 1 : 0),
            ':id' => $id,
        ]);
        if ($inboxEnabled === false) {
            $assigned = $pdo->prepare(
                'SELECT id FROM clinic_whatsapp_conversations WHERE assigned_staff_user_id = :staff_id'
            );
            $assigned->execute([':staff_id' => $id]);
            $audit = $pdo->prepare(
                "INSERT INTO clinic_whatsapp_inbox_audit
                   (conversation_id, staff_user_id, event_type, details)
                 VALUES (:conversation_id, :staff_id, 'reassigned', 'Inbox access revoked by owner')"
            );
            foreach ($assigned->fetchAll(PDO::FETCH_COLUMN) as $conversationId) {
                $audit->execute([
                    ':conversation_id' => (int)$conversationId,
                    ':staff_id' => (int)$staff['id'],
                ]);
            }
            $pdo->prepare(
                'UPDATE clinic_whatsapp_conversations SET assigned_staff_user_id = NULL
                 WHERE assigned_staff_user_id = :staff_id'
            )->execute([':staff_id' => $id]);
        }
        $cancel = $pdo->prepare(
            "UPDATE clinic_whatsapp_messages
             SET status = 'cancelled', patient_name = ''
             WHERE recipient_staff_user_id = :staff_id
               AND audience IN ('provider', 'staff')
               AND status IN ('pending', 'retry')
               AND (:opted_in = 0 OR phone_e164 <> :phone)"
        );
        $cancel->execute([
            ':staff_id' => $id,
            ':opted_in' => $optedIn ? 1 : 0,
            ':phone' => $phone ?? '',
        ]);
        $inboxState = $pdo->prepare(
            'SELECT whatsapp_inbox_enabled, role
             FROM clinic_staff_users WHERE id = :id LIMIT 1'
        );
        $inboxState->execute([':id' => $id]);
        $savedInboxState = $inboxState->fetch();
        $pdo->commit();
        json_response(200, [
            'ok' => true,
            'staff' => [
                'id' => (int)$id,
                'whatsappPhone' => $phone ?? '',
                'whatsappOptedIn' => $optedIn,
                'whatsappConfigured' => $optedIn && $phone !== null,
                'whatsappInboxEnabled' => (bool)$savedInboxState['whatsapp_inbox_enabled']
                    || (string)$savedInboxState['role'] === 'Practice owner',
            ],
        ]);
    } catch (Throwable $error) {
        if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('MEBA staff WhatsApp contact update failed: ' . $error->getMessage());
        json_response(500, ['ok' => false, 'error' => 'The staff WhatsApp contact could not be updated.']);
    }
}

if ($method !== 'POST') {
    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
}

$body = read_json_body();
$username = strtolower(clean_line($body['username'] ?? ''));
$name = clean_line($body['name'] ?? '');
$email = strtolower(clean_line($body['email'] ?? ''));
$role = clean_line($body['role'] ?? '');
$password = (string)($body['password'] ?? '');
$whatsappPhoneInput = clean_line($body['whatsappPhone'] ?? '');
$whatsappOptedIn = filter_var($body['whatsappOptedIn'] ?? false, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
$whatsappInboxEnabled = filter_var($body['whatsappInboxEnabled'] ?? false, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
$cfg = get_app_config();
$whatsappPhone = $whatsappPhoneInput === ''
    ? null
    : whatsapp_normalize_phone($whatsappPhoneInput, $cfg['whatsapp_default_country_code']);

if (!preg_match('/^[a-z0-9._-]{3,80}$/', $username)) {
    json_response(400, ['ok' => false, 'error' => 'Use a username with 3–80 letters, numbers, dots, underscores, or hyphens.']);
}
if ($name === '' || strlen($name) > 160 || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 180) {
    json_response(400, ['ok' => false, 'error' => 'Enter a staff name and valid work email.']);
}
if (!in_array($role, ALLOWED_ROLES, true)) {
    json_response(400, ['ok' => false, 'error' => 'Select a valid staff role.']);
}
if (strlen($password) < 8 || strlen($password) > 200) {
    json_response(400, ['ok' => false, 'error' => 'Choose a password with at least 8 characters.']);
}
if ($whatsappOptedIn === null) {
    json_response(400, ['ok' => false, 'error' => 'Confirm whether this staff member has opted in to WhatsApp alerts.']);
}
if ($whatsappInboxEnabled === null) {
    json_response(400, ['ok' => false, 'error' => 'Choose whether this staff member can access the WhatsApp inbox.']);
}
if ($whatsappPhoneInput !== '' && $whatsappPhone === null) {
    json_response(400, ['ok' => false, 'error' => 'Enter a valid international WhatsApp number.']);
}
if ($whatsappOptedIn && $whatsappPhone === null) {
    json_response(400, ['ok' => false, 'error' => 'A WhatsApp number is required before recording opt-in.']);
}

try {
    $pdo = get_pdo();
    $emailCheck = $pdo->prepare('SELECT id FROM clinic_staff_users WHERE email = :email LIMIT 1');
    $emailCheck->execute([':email' => $email]);
    if ($emailCheck->fetchColumn() !== false) {
        json_response(409, ['ok' => false, 'error' => 'That email is already in use.']);
    }

    $stmt = $pdo->prepare(
        'INSERT INTO clinic_staff_users
           (username, name, email, role, password_hash, whatsapp_phone_e164, whatsapp_opted_in, whatsapp_opted_in_at, whatsapp_inbox_enabled, active)
         VALUES
           (:username, :name, :email, :role, :password_hash, :whatsapp_phone, :whatsapp_opted_in, :whatsapp_opted_in_at, :whatsapp_inbox_enabled, 1)'
    );
    $stmt->execute([
        ':username' => $username,
        ':name' => $name,
        ':email' => $email,
        ':role' => $role,
        ':password_hash' => password_hash($password, PASSWORD_DEFAULT),
        ':whatsapp_phone' => $whatsappPhone,
        ':whatsapp_opted_in' => $whatsappOptedIn ? 1 : 0,
        ':whatsapp_opted_in_at' => $whatsappOptedIn ? gmdate('Y-m-d H:i:s') : null,
        ':whatsapp_inbox_enabled' => ($whatsappInboxEnabled || $role === 'Practice owner') ? 1 : 0,
    ]);
    json_response(201, [
        'ok' => true,
        'staff' => [
            'id' => (int)$pdo->lastInsertId(),
            'username' => $username,
            'name' => $name,
            'email' => $email,
            'role' => $role,
            'active' => true,
            'whatsappPhone' => $whatsappPhone ?? '',
            'whatsappOptedIn' => $whatsappOptedIn,
            'whatsappConfigured' => $whatsappOptedIn && $whatsappPhone !== null,
            'whatsappInboxEnabled' => $whatsappInboxEnabled || $role === 'Practice owner',
        ],
    ]);
} catch (PDOException $error) {
    if ((string)$error->getCode() === '23000') {
        json_response(409, ['ok' => false, 'error' => 'That username is already in use.']);
    }
    error_log('MEBA staff account creation failed: ' . $error->getMessage());
    json_response(500, ['ok' => false, 'error' => 'The staff account could not be created.']);
} catch (Throwable $error) {
    error_log('MEBA staff account creation failed: ' . $error->getMessage());
    json_response(500, ['ok' => false, 'error' => 'The staff account could not be created.']);
}
