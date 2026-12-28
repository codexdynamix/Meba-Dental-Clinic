<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/whatsapp-reminders-lib.php';
require_once __DIR__ . '/whatsapp-inbox-lib.php';
require_once __DIR__ . '/whatsapp-media-lib.php';

$cfg = get_app_config();
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

if ($method === 'GET') {
    $mode = (string)($_GET['hub_mode'] ?? $_GET['hub.mode'] ?? '');
    $token = (string)($_GET['hub_verify_token'] ?? $_GET['hub.verify_token'] ?? '');
    $challenge = (string)($_GET['hub_challenge'] ?? $_GET['hub.challenge'] ?? '');
    if ($mode === 'subscribe' && $cfg['whatsapp_webhook_verify_token'] !== ''
        && hash_equals($cfg['whatsapp_webhook_verify_token'], $token)) {
        header('Content-Type: text/plain; charset=utf-8');
        echo $challenge;
        exit;
    }
    http_response_code(403);
    exit;
}

if ($method !== 'POST') {
    http_response_code(405);
    exit;
}
if ($cfg['whatsapp_app_secret'] === '') {
    http_response_code(503);
    exit;
}

$raw = file_get_contents('php://input');
$signature = (string)($_SERVER['HTTP_X_HUB_SIGNATURE_256'] ?? '');
$expected = 'sha256=' . hash_hmac('sha256', is_string($raw) ? $raw : '', $cfg['whatsapp_app_secret']);
if ($signature === '' || !hash_equals($expected, $signature)) {
    http_response_code(401);
    exit;
}

$payload = json_decode(is_string($raw) ? $raw : '', true);
if (!is_array($payload) || ($payload['object'] ?? '') !== 'whatsapp_business_account') {
    http_response_code(400);
    exit;
}

try {
    $pdo = get_pdo();
    clinic_whatsapp_media_ensure_schema($pdo);
    foreach (($payload['entry'] ?? []) as $entry) {
        foreach (($entry['changes'] ?? []) as $change) {
            if (($change['field'] ?? '') !== 'messages') {
                continue;
            }
            $value = $change['value'] ?? [];
            $metadataPhoneId = (string)($value['metadata']['phone_number_id'] ?? '');
            if ($cfg['whatsapp_phone_number_id'] !== ''
                && !hash_equals($cfg['whatsapp_phone_number_id'], $metadataPhoneId)) {
                continue;
            }

            foreach (($value['messages'] ?? []) as $message) {
                if (!is_array($message)) {
                    continue;
                }
                $fromValue = $message['from'] ?? '';
                $from = preg_replace('/\D+/', '', is_string($fromValue) ? $fromValue : '') ?? '';
                if (strlen($from) < 8 || strlen($from) > 15) {
                    continue;
                }
                $phone = '+' . $from;
                $messageIdValue = $message['id'] ?? '';
                $eventId = clean_line(is_string($messageIdValue) ? $messageIdValue : '');
                clinic_whatsapp_inbox_store_inbound($pdo, $value, $message, $from, $phone, $eventId);
                clinic_whatsapp_media_record_inbound($pdo, $message, $from, $eventId);
            }

            foreach (($value['statuses'] ?? []) as $status) {
                $messageId = clean_line($status['id'] ?? '');
                $state = clean_line($status['status'] ?? '');
                if ($messageId === '' || !in_array($state, ['sent', 'delivered', 'read', 'failed'], true)) {
                    continue;
                }
                $update = $pdo->prepare(
                    'UPDATE clinic_whatsapp_messages SET provider_status = :provider_status
                     WHERE whatsapp_message_id = :message_id'
                );
                $update->execute([':provider_status' => $state, ':message_id' => $messageId]);
                $inboxStatus = $pdo->prepare(
                    'UPDATE clinic_whatsapp_inbox_messages
                     SET status = :status,
                         last_error = CASE WHEN :failure_status = \'failed\' THEN :error ELSE last_error END
                     WHERE whatsapp_message_id = :message_id'
                );
                $statusErrors = $status['errors'] ?? [];
                $statusErrorItem = $statusErrors[0] ?? [];
                $statusErrorValue = is_array($statusErrorItem)
                    ? ($statusErrorItem['title'] ?? $statusErrorItem['message'] ?? '')
                    : '';
                $statusError = is_string($statusErrorValue) ? $statusErrorValue : '';
                $inboxStatus->execute([
                    ':status' => $state,
                    ':failure_status' => $state,
                    ':error' => clinic_whatsapp_inbox_truncate(clean_line($statusError), 255),
                    ':message_id' => $messageId,
                ]);
                $botReplyStatus = $pdo->prepare(
                    'UPDATE clinic_whatsapp_bot_replies
                     SET status = :status,
                         last_error = CASE WHEN :failure_status = \'failed\' THEN :error ELSE last_error END
                     WHERE whatsapp_message_id = :message_id'
                );
                $botReplyStatus->execute([
                    ':status' => $state,
                    ':failure_status' => $state,
                    ':error' => clinic_whatsapp_inbox_truncate(clean_line($statusError), 255),
                    ':message_id' => $messageId,
                ]);
            }
        }
    }
} catch (Throwable $error) {
    error_log('MEBA WhatsApp webhook processing failed: ' . $error->getMessage());
    http_response_code(500);
    exit;
}

http_response_code(200);
header('Content-Type: application/json; charset=utf-8');
echo '{"ok":true}';
