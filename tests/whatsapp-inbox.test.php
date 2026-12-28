<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/config.php';
require_once __DIR__ . '/../api/whatsapp-inbox-lib.php';
require_once __DIR__ . '/../api/whatsapp-media-lib.php';

function expect_inbox(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

expect_inbox(
    clinic_whatsapp_inbox_patient_name('Priya Sharma', 'WhatsApp profile', '+911234567890') === 'Priya Sharma',
    'A synced patient name should be preferred over the WhatsApp profile name.'
);
expect_inbox(
    clinic_whatsapp_inbox_patient_name('', 'Asha Rai', '+911234567890') === 'Asha Rai',
    'A valid WhatsApp profile name should be used when no synced patient name exists.'
);
expect_inbox(
    clinic_whatsapp_inbox_patient_name('', '+91 1234567890', '+911234567890') === '',
    'A phone number must not be treated as a patient name.'
);
expect_inbox(
    clinic_whatsapp_inbox_message_ids([7, '12']) === [7, 12],
    'Message action IDs should accept unique positive integer identifiers.'
);
expect_inbox(
    clinic_whatsapp_inbox_message_ids([7, 7]) === null
        && clinic_whatsapp_inbox_message_ids(['0']) === null
        && clinic_whatsapp_inbox_message_ids(array_fill(0, 51, 1)) === null,
    'Message action IDs should reject duplicates, non-positive values, and oversized selections.'
);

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

$bookingAppointment = [
    'appointment_at_utc' => '2026-12-29 10:30:00',
    'consent_event_id' => 'consent-event-123',
    'phone_e164' => '+911234567890',
    'status' => 'Confirmed',
];
$activeConsent = ['consent_event_id' => 'consent-event-123', 'opted_in' => 1];
$eligibilityNow = strtotime('2026-12-28 00:00:00 UTC');
expect_inbox(
    clinic_whatsapp_booking_confirmation_is_eligible($bookingAppointment, $activeConsent, true, $eligibilityNow),
    'A future confirmed appointment with its active matching opt-in event should be eligible for a booking confirmation.'
);
$staleConsent = $activeConsent;
$staleConsent['consent_event_id'] = 'consent-event-old';
expect_inbox(
    !clinic_whatsapp_booking_confirmation_is_eligible($bookingAppointment, $staleConsent, true, $eligibilityNow),
    'A booking confirmation must be blocked when the active consent reference does not match the appointment.'
);
$optedOutConsent = $activeConsent;
$optedOutConsent['opted_in'] = 0;
expect_inbox(
    !clinic_whatsapp_booking_confirmation_is_eligible($bookingAppointment, $optedOutConsent, true, $eligibilityNow),
    'A booking confirmation must be blocked after opt-out.'
);
expect_inbox(
    !clinic_whatsapp_booking_confirmation_is_eligible($bookingAppointment, $activeConsent, false, $eligibilityNow),
    'A booking confirmation must be blocked when its opt-in event cannot be verified.'
);
$pastAppointment = $bookingAppointment;
$pastAppointment['appointment_at_utc'] = '2026-12-27 10:30:00';
expect_inbox(
    !clinic_whatsapp_booking_confirmation_is_eligible($pastAppointment, $activeConsent, true, $eligibilityNow),
    'A booking confirmation must be blocked for a past appointment.'
);

$reminderPayload = clinic_whatsapp_inbox_template_payload(
    '+911234567890',
    'patient_reminder',
    'meba_patient_appointment_reminder',
    'en',
    ['Tue, 29 Dec 2026', '2:00 PM']
);
expect_inbox(
    $reminderPayload['template']['name'] === 'meba_patient_appointment_reminder'
        && count($reminderPayload['template']['components'][0]['parameters']) === 2,
    'Patient reminder templates should use the configured name and clinic-local date/time parameters.'
);
expect_inbox(
    $reminderPayload['template']['components'][1] === [
        'type' => 'button',
        'sub_type' => 'quick_reply',
        'index' => '0',
        'parameters' => [[
            'type' => 'payload',
            'payload' => 'request_reschedule',
        ]],
    ],
    'Patient reminders should retain the approved request-reschedule quick reply.'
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
    'image' => [
        'id' => 'media_123',
        'mime_type' => 'image/jpeg',
        'sha256' => str_repeat('a', 64),
        'caption' => 'Dental photo',
    ],
]);
expect_inbox($image['body'] === 'Dental photo', 'Media captions should be shown with their attachment.');
expect_inbox($image['mediaId'] === 'media_123', 'The provider media ID should be stored separately from visible message text.');
expect_inbox($image['mimeType'] === 'image/jpeg' && $image['sha256'] === str_repeat('a', 64), 'Inbound media metadata should be retained for secure retrieval.');
$imageWithoutCaption = clinic_whatsapp_inbox_parse_message([
    'type' => 'image',
    'image' => ['id' => 'https://example.test/private-media-id', 'mime_type' => 'image/jpeg'],
]);
expect_inbox($imageWithoutCaption['body'] === '[Image received]', 'Uncaptioned media should keep an accessible placeholder.');
expect_inbox($imageWithoutCaption['mediaId'] === '', 'Malformed provider media IDs must not be retained.');
expect_inbox(
    clinic_whatsapp_media_upload_rule('photo.jpg', 'image/jpeg')['type'] === 'image',
    'JPEG attachments should be accepted as image messages.'
);
expect_inbox(
    clinic_whatsapp_media_upload_rule('photo.jpg', 'text/html') === null,
    'An uploaded attachment must match its allowed extension and detected MIME type.'
);
expect_inbox(
    !clinic_whatsapp_media_supported_mime('image', 'image/svg+xml'),
    'Active SVG content must not be served inline as a WhatsApp image.'
);
expect_inbox(
    clinic_whatsapp_media_url_is_allowed('https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=123'),
    'Meta media download URLs should be accepted over HTTPS.'
);
expect_inbox(
    !clinic_whatsapp_media_url_is_allowed('https://lookaside.fbsbx.com.attacker.example/media'),
    'Lookalike media hosts must not be accepted.'
);
expect_inbox(
    clinic_whatsapp_media_safe_filename('../../image.jpg') === 'image.jpg',
    'Attachment names must not retain path components.'
);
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
