<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$staff = require_staff_session($method !== 'GET');

if ($method === 'GET') {
    try {
        $pdo = get_pdo();
        $rows = $pdo->query(
            'SELECT id, username, name, email, role, active, created_at
             FROM clinic_staff_users ORDER BY name ASC'
        )->fetchAll();
    } catch (Throwable $error) {
        error_log('MEBA staff list could not be loaded: ' . $error->getMessage());
        json_response(500, ['ok' => false, 'error' => 'Staff accounts could not be loaded.']);
    }
    $accounts = array_map(static function (array $row): array {
        return [
            'id' => (int)$row['id'],
            'username' => (string)$row['username'],
            'name' => (string)$row['name'],
            'email' => (string)$row['email'],
            'role' => (string)$row['role'],
            'active' => (bool)$row['active'],
            'createdAt' => gmdate('c', strtotime((string)$row['created_at']) ?: time()),
        ];
    }, $rows);
    json_response(200, ['ok' => true, 'staff' => $accounts]);
}

if ($method !== 'POST') {
    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
}
if ($staff['role'] !== 'Practice owner') {
    json_response(403, ['ok' => false, 'error' => 'Only a Practice owner can add staff accounts.']);
}

$body = read_json_body();
$username = strtolower(clean_line($body['username'] ?? ''));
$name = clean_line($body['name'] ?? '');
$email = strtolower(clean_line($body['email'] ?? ''));
$role = clean_line($body['role'] ?? '');
$password = (string)($body['password'] ?? '');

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

try {
    $pdo = get_pdo();
    $emailCheck = $pdo->prepare('SELECT id FROM clinic_staff_users WHERE email = :email LIMIT 1');
    $emailCheck->execute([':email' => $email]);
    if ($emailCheck->fetchColumn() !== false) {
        json_response(409, ['ok' => false, 'error' => 'That email is already in use.']);
    }

    $stmt = $pdo->prepare(
        'INSERT INTO clinic_staff_users (username, name, email, role, password_hash, active)
         VALUES (:username, :name, :email, :role, :password_hash, 1)'
    );
    $stmt->execute([
        ':username' => $username,
        ':name' => $name,
        ':email' => $email,
        ':role' => $role,
        ':password_hash' => password_hash($password, PASSWORD_DEFAULT),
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
