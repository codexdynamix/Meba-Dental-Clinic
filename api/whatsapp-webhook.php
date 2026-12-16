<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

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
                $text = strtoupper(trim((string)($message['text']['body'] ?? '')));
                if (!in_array($text, ['STOP', 'STOP ALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'], true)) {
                    continue;
                }
                $from = preg_replace('/\D+/', '', (string)($message['from'] ?? '')) ?? '';
                if (strlen($from) < 8 || strlen($from) > 15) {
                    continue;
                }
                $phone = '+' . $from;
                $eventId = clean_line($message['id'] ?? '');
                if ($eventId !== '') {
                    $event = $pdo->prepare(
                        'INSERT IGNORE INTO clinic_whatsapp_consent_events (event_id, phone_e164, action, source)
                         VALUES (:event_id, :phone_e164, \'opt_out\', \'whatsapp-inbound\')'
                    );
                    $event->execute([':event_id' => $eventId, ':phone_e164' => $phone]);
                    if ($event->rowCount() === 0) {
                        continue;
                    }
                }
                $optOut = $pdo->prepare(
                    'INSERT INTO clinic_whatsapp_consents
                      (phone_e164, opted_in, consent_source, opted_out_at)
                     VALUES (:phone_e164, 0, \'whatsapp-inbound\', NOW())
                     ON DUPLICATE KEY UPDATE
                      opted_in = 0, consent_source = \'whatsapp-inbound\', opted_out_at = NOW()'
                );
                $optOut->execute([':phone_e164' => $phone]);
                $cancel = $pdo->prepare(
                    'UPDATE clinic_whatsapp_messages SET status = \'cancelled\'
                     WHERE phone_e164 = :phone_e164 AND status IN (\'pending\', \'retry\')'
                );
                $cancel->execute([':phone_e164' => $phone]);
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
