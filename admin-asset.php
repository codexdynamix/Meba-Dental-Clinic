<?php
declare(strict_types=1);

require_once __DIR__ . '/api/config.php';
if (!current_staff_user()) {
    http_response_code(401);
    exit;
}

$asset = clean_line($_GET['asset'] ?? '');
$allowed = ['app.js', 'clinic.css', 'ios.css', 'responsive.css', 'emoji-picker.js', 'emoji-picker.css', 'emoji-data.json', 'whatsapp-media.js', 'whatsapp-media.css'];
if (!in_array($asset, $allowed, true)) {
    http_response_code(404);
    exit;
}

$path = __DIR__ . '/backoffice/' . $asset;
if (!is_file($path)) {
    http_response_code(404);
    exit;
}

$types = ['js' => 'text/javascript; charset=utf-8', 'css' => 'text/css; charset=utf-8', 'json' => 'application/json; charset=utf-8'];
$extension = strtolower(pathinfo($asset, PATHINFO_EXTENSION));
header('Content-Type: ' . ($types[$extension] ?? 'application/octet-stream'));
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
readfile($path);
