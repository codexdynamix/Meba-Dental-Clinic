<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_staff_session(true);

if (strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
}

$body = read_json_body();
$cfg = get_app_config();
$phone = whatsapp_normalize_phone(
    clean_line($body['phone'] ?? ''),
    $cfg['whatsapp_default_country_code']
);
if ($phone === null) {
    json_response(400, ['ok' => false, 'error' => 'Enter a valid patient phone number before recording WhatsApp consent.']);
}

$eventId = 'consent-' . bin2hex(random_bytes(20));
try {
    $pdo = get_pdo();
    $pdo->beginTransaction();
    $event = $pdo->prepare(
        'INSERT INTO clinic_whatsapp_consent_events (event_id, phone_e164, action, source)
         VALUES (:event_id, :phone_e164, \'opt_in\', \'appointment-booking\')'
    );
    $event->execute([':event_id' => $eventId, ':phone_e164' => $phone]);
    $consent = $pdo->prepare(
        'INSERT INTO clinic_whatsapp_consents
          (phone_e164, opted_in, consent_event_id, consent_source, consent_at, opted_out_at)
         VALUES (:phone_e164, 1, :event_id, \'appointment-booking\', NOW(), NULL)
         ON DUPLICATE KEY UPDATE
          opted_in = 1,
          consent_event_id = VALUES(consent_event_id),
          consent_source = VALUES(consent_source),
          consent_at = NOW(),
          opted_out_at = NULL'
    );
    $consent->execute([':phone_e164' => $phone, ':event_id' => $eventId]);
    $pdo->commit();
    json_response(201, ['ok' => true, 'consentEventId' => $eventId]);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('MEBA WhatsApp consent recording failed: ' . $error->getMessage());
    json_response(500, ['ok' => false, 'error' => 'WhatsApp consent could not be recorded.']);
}
