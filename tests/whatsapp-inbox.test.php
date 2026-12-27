<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/config.php';
require_once __DIR__ . '/../api/whatsapp-inbox-lib.php';

function expect_inbox(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

$text = clinic_whatsapp_inbox_parse_message([
    'type' => 'text',
    'text' => ['body' => "Hello MEBA,\nI need to discuss my appointment."],
]);
expect_inbox($text['type'] === 'text', 'Text messages should retain their WhatsApp type.');
expect_inbox(
    $text['body'] === "Hello MEBA,\nI need to discuss my appointment.",
    'Text message formatting should be preserved.'
);

$button = clinic_whatsapp_inbox_parse_message([
    'type' => 'button',
    'button' => ['text' => 'Request reschedule'],
]);
expect_inbox($button['body'] === 'Request reschedule', 'Quick reply text should appear in the inbox.');

$interactive = clinic_whatsapp_inbox_parse_message([
    'type' => 'interactive',
    'interactive' => [
        'type' => 'list_reply',
        'list_reply' => ['title' => 'Tuesday morning'],
    ],
]);
expect_inbox($interactive['body'] === 'Tuesday morning', 'Interactive list replies should be readable.');

$intent = clinic_whatsapp_inbox_intent([
    'type' => 'interactive',
    'interactive' => ['type' => 'list_reply', 'list_reply' => ['id' => 'reschedule_appointment', 'title' => 'Reschedule']],
]);
expect_inbox($intent === 'reschedule', 'Menu reply IDs should route to the matching staff workflow.');
expect_inbox(
    clinic_whatsapp_inbox_intent(['type' => 'text', 'text' => ['body' => 'Please cancel my appointment']]) === 'cancellation',
    'Plain-language cancellation requests should route to cancellation review.'
);
expect_inbox(
    clinic_whatsapp_inbox_intent(['type' => 'text', 'text' => ['body' => 'STOP']]) === 'stop',
    'Opt-out keywords should be recognized before appointment intents.'
);

$menu = clinic_whatsapp_inbox_bot_reply('unknown');
expect_inbox($menu['type'] === 'interactive', 'Unknown messages should receive the supported interactive topic menu.');
expect_inbox(
    array_column($menu['content']['interactive']['action']['sections'][0]['rows'], 'id')
        === ['book_appointment', 'reschedule_appointment', 'cancel_appointment', 'talk_to_staff'],
    'The menu should expose the four supported patient intents.'
);
$handoff = clinic_whatsapp_inbox_bot_reply('human_support');
expect_inbox(
    str_contains($handoff['body'], 'reply in this chat') && !str_contains($handoff['body'], 'notified'),
    'The handoff acknowledgment must not claim staff were notified.'
);

$configurationStatus = clinic_whatsapp_inbox_configuration_status([
    'whatsapp_enabled' => false,
    'whatsapp_access_token' => 'private-access-token',
    'whatsapp_phone_number_id' => 'private-phone-number-id',
    'whatsapp_app_secret' => 'private-app-secret',
    'whatsapp_webhook_verify_token' => 'private-verify-token',
    'whatsapp_patient_template_name' => 'meba_patient_appointment_reminder',
    'whatsapp_provider_template_name' => 'meba_provider_appointment_alert',
    'whatsapp_staff_template_name' => 'meba_staff_appointment_alert',
    'whatsapp_time_proposal_template_name' => 'meba_patient_time_proposal',
    'whatsapp_reschedule_confirmation_template_name' => 'meba_patient_reschedule_confirmation',
    'whatsapp_cancellation_confirmation_template_name' => 'meba_patient_cancellation_confirmation',
    'whatsapp_booking_confirmation_template_name' => 'meba_patient_booking_confirmation',
]);
expect_inbox(
    !$configurationStatus['whatsappEnabled']
        && $configurationStatus['accessTokenConfigured']
        && $configurationStatus['phoneNumberIdConfigured']
        && $configurationStatus['appSecretConfigured']
        && $configurationStatus['webhookVerifyTokenConfigured']
        && $configurationStatus['reminderTemplatesConfigured']
        && $configurationStatus['appointmentUpdateTemplatesConfigured'],
    'Configuration readiness should report only boolean presence and preserve the disabled send gate.'
);
expect_inbox(
    !in_array('private-access-token', $configurationStatus, true)
        && !in_array('private-app-secret', $configurationStatus, true),
    'Configuration readiness must never return credential values.'
);

$retentionCutoff = clinic_whatsapp_inbox_retention_cutoff(
    365,
    new DateTimeImmutable('2026-12-27 18:00:00+02:00')
);
expect_inbox(
    $retentionCutoff === '2025-12-27 16:00:00',
    'Inbox retention cutoffs should use UTC and the selected 365-day period.'
);
$invalidRetentionRejected = false;
try {
    clinic_whatsapp_inbox_retention_cutoff(0);
} catch (InvalidArgumentException $error) {
    $invalidRetentionRejected = true;
}
expect_inbox($invalidRetentionRejected, 'Invalid inbox retention periods should be rejected.');

$templatePayload = clinic_whatsapp_inbox_template_payload(
    '+911234567890',
    'time_proposal',
    'meba_patient_time_proposal',
    'en',
    ['Thu, 24 Dec 2026', '10:30 AM']
);
expect_inbox($templatePayload['to'] === '911234567890', 'Template sends should use a normalized individual recipient number.');
expect_inbox(
    $templatePayload['template']['name'] === 'meba_patient_time_proposal'
        && count($templatePayload['template']['components'][0]['parameters']) === 2,
    'Appointment update templates should carry their configured name and two date/time parameters.'
);

$validUtc = clinic_whatsapp_inbox_local_datetime_utc('2026-12-24', '10:30', 'Asia/Kolkata');
expect_inbox($validUtc === '2026-12-24 05:00:00', 'Clinic-local proposal times should convert to UTC.');
$invalidDateRejected = false;
try {
    clinic_whatsapp_inbox_local_datetime_utc('2026-02-30', '10:30', 'Asia/Kolkata');
} catch (InvalidArgumentException $error) {
    $invalidDateRejected = true;
}
expect_inbox($invalidDateRejected, 'Impossible calendar dates should be rejected.');
$nonexistentLocalTimeRejected = false;
try {
    clinic_whatsapp_inbox_local_datetime_utc('2025-03-09', '02:30', 'America/New_York');
} catch (InvalidArgumentException $error) {
    $nonexistentLocalTimeRejected = true;
}
expect_inbox($nonexistentLocalTimeRejected, 'Nonexistent daylight-saving local times should be rejected, not silently shifted.');

$image = clinic_whatsapp_inbox_parse_message([
    'type' => 'image',
    'image' => ['id' => 'private-media-id', 'mime_type' => 'image/jpeg'],
]);
expect_inbox($image['body'] === '[Image received]', 'Media messages should be represented without downloading content.');
expect_inbox(!str_contains($image['body'], 'private-media-id'), 'Private media identifiers must not be stored in the visible message body.');
expect_inbox(
    clinic_whatsapp_inbox_truncate('🙂🙂🙂🙂', 3) === '🙂🙂🙂',
    'Unicode content should be truncated by characters without splitting a UTF-8 symbol.'
);

$expectedExpiry = gmdate('Y-m-d H:i:s', strtotime('2025-01-01 00:00:00 UTC') + 86400);
expect_inbox(
    clinic_whatsapp_inbox_window_expiry(strtotime('2025-01-01 00:00:00 UTC')) === $expectedExpiry,
    'The service-window expiry should be exactly 24 hours after the inbound message.'
);
expect_inbox(
    clinic_whatsapp_inbox_window_is_open($expectedExpiry, strtotime('2025-01-01 23:59:59 UTC')),
    'Free-form replies should remain allowed immediately before the service-window deadline.'
);
expect_inbox(
    !clinic_whatsapp_inbox_window_is_open($expectedExpiry, strtotime('2025-01-02 00:00:00 UTC')),
    'Free-form replies must be blocked at the service-window deadline.'
);

echo "WhatsApp inbox tests passed.\n";
