<?php
declare(strict_types=1);

error_reporting(0);
ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');

require_once __DIR__ . '/api/config.php';

const GENERIC_ERROR = 'We could not send your message just now. Please try again, or call the clinic.';

$RECIPIENTS = [
    'meba9893@gmail.com',
    'codexdynamix@gmail.com',
];

function wants_json(): bool
{
    $accept = (string)($_SERVER['HTTP_ACCEPT'] ?? '');
    $contentType = (string)($_SERVER['CONTENT_TYPE'] ?? $_SERVER['HTTP_CONTENT_TYPE'] ?? '');
    $requestedWith = (string)($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '');
    return stripos($accept, 'application/json') !== false
        || stripos($contentType, 'application/json') !== false
        || strcasecmp($requestedWith, 'XMLHttpRequest') === 0;
}

function respond(int $status, array $payload): void
{
    http_response_code($status);
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('X-Content-Type-Options: nosniff');

    if (wants_json()) {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE);
        exit;
    }

    $ok = !empty($payload['ok']);
    header('Location: ./index.html?' . ($ok ? 'sent=1' : 'error=1') . '#appointment', true, 303);
    exit;
}

function read_payload(): array
{
    $contentType = (string)($_SERVER['CONTENT_TYPE'] ?? $_SERVER['HTTP_CONTENT_TYPE'] ?? '');
    if (stripos($contentType, 'application/json') !== false) {
        return read_json_body();
    }
    return $_POST;
}

function is_delivered($payload): bool
{
    if (!is_array($payload)) {
        return false;
    }
    $success = $payload['success'] ?? false;
    if ($success === true || $success === 'true') {
        return true;
    }
    $message = (string)($payload['message'] ?? '');
    return stripos($message, 'activ') !== false;
}

function post_json(string $url, array $payload, string $origin): ?array
{
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE);
    $headers = [
        'Content-Type: application/json',
        'Accept: application/json',
        'Origin: ' . $origin,
        'Referer: ' . $origin . '/',
        'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ];

    if (function_exists('curl_init')) {
        $curl = curl_init($url);
        if ($curl === false) {
            return null;
        }
        curl_setopt_array($curl, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_TIMEOUT => 12,
            CURLOPT_FOLLOWLOCATION => true,
        ]);
        $raw = curl_exec($curl);
        curl_close($curl);
        if (!is_string($raw) || $raw === '') {
            return null;
        }
        $parsed = json_decode($raw, true);
        return is_array($parsed) ? $parsed : null;
    }

    $context = stream_context_create([
        'http' => [
            'method' => 'POST',
            'header' => implode("\r\n", $headers),
            'content' => $body,
            'timeout' => 12,
            'ignore_errors' => true,
        ],
    ]);
    $raw = @file_get_contents($url, false, $context);
    if (!is_string($raw) || $raw === '') {
        return null;
    }
    $parsed = json_decode($raw, true);
    return is_array($parsed) ? $parsed : null;
}

function deliver_to(string $inbox, array $payload, string $origin): bool
{
    $url = 'https://formsubmit.co/ajax/' . rawurlencode($inbox);
    $result = post_json($url, $payload, $origin);
    return is_delivered($result);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    respond(405, ['ok' => false, 'error' => 'Please use the appointment form.']);
}

$data = read_payload();

if (clean_line($data['company'] ?? '') !== '') {
    respond(200, ['ok' => true]);
}

$name = clean_line($data['name'] ?? '');
$phone = clean_line($data['phone'] ?? '');
$email = clean_line($data['email'] ?? '');
$note = trim((string)($data['note'] ?? ''));

if (strlen($name) < 2 || strlen($name) > 80) {
    respond(400, ['ok' => false, 'error' => 'Please enter your name.']);
}
if (!preg_match('/^[+\d][\d\s().-]{6,23}$/', $phone)) {
    respond(400, ['ok' => false, 'error' => 'Please enter a valid phone number.']);
}
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 120) {
    respond(400, ['ok' => false, 'error' => 'Please enter a valid email address.']);
}
if (strlen($note) > 1000) {
    respond(400, ['ok' => false, 'error' => 'Please keep your note a little shorter.']);
}

$savedToDb = false;
$enquiryId = sprintf('enq-%d-%s', (int)(microtime(true) * 1000), bin2hex(random_bytes(2)));

try {
    $pdo = get_pdo();
    $stmt = $pdo->prepare(
        'INSERT INTO clinic_enquiries (id, name, phone, email, note, status, source, created_at, updated_at)
         VALUES (:id, :name, :phone, :email, :note, :status, :source, NOW(), NOW())'
    );
    $stmt->execute([
        ':id' => $enquiryId,
        ':name' => $name,
        ':phone' => $phone,
        ':email' => $email,
        ':note' => $note,
        ':status' => 'New',
        ':source' => 'Website form',
    ]);
    $savedToDb = true;
} catch (Throwable $e) {
    $savedToDb = false;
}

$cfg = get_app_config();
$origin = $cfg['form_origin'];
$noteBody = $note !== '' ? $note : '(No additional note)';
$payload = [
    'name' => $name,
    'phone' => $phone,
    'email' => $email,
    'message' => $noteBody,
    '_subject' => 'MEBA Dental Clinic — appointment enquiry',
    '_template' => 'box',
    '_captcha' => 'false',
    '_replyto' => $email,
    '_url' => $origin . '/',
];

$delivered = 0;
foreach ($RECIPIENTS as $inbox) {
    if (deliver_to($inbox, $payload, $origin)) {
        $delivered++;
    }
}

if (!$savedToDb && $delivered < 1) {
    respond(500, ['ok' => false, 'error' => GENERIC_ERROR]);
}

respond(200, ['ok' => true, 'enquiryId' => $enquiryId]);
