<?php
declare(strict_types=1);

function clinic_whatsapp_inbox_message_ids($value): ?array
{
    if (!is_array($value) || count($value) < 1 || count($value) > 50) {
        return null;
    }
    $ids = [];
    foreach ($value as $item) {
        if (!is_int($item) && (!is_string($item) || !preg_match('/^[1-9][0-9]*$/', $item))) {
            return null;
        }
        $id = filter_var($item, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if ($id === false || in_array($id, $ids, true)) {
            return null;
        }
        $ids[] = $id;
    }
    return $ids;
}

function clinic_whatsapp_inbox_parse_message(array $message): array
{
    $rawType = $message['type'] ?? 'unknown';
    $type = strtolower(is_string($rawType) ? clean_line($rawType) : 'unknown');
    if (!preg_match('/^[a-z0-9_]{1,32}$/', $type)) {
        $type = 'unknown';
    }

    if ($type === 'text') {
        $rawBody = $message['text']['body'] ?? '';
        $body = is_string($rawBody) ? trim(str_replace("\0", '', $rawBody)) : '';
    } elseif ($type === 'button') {
        $rawBody = $message['button']['text'] ?? 'Quick reply';
        $body = is_string($rawBody) ? clean_line($rawBody) : 'Quick reply';
    } elseif ($type === 'interactive') {
        $interactive = $message['interactive'] ?? [];
        if (!is_array($interactive)) {
            $interactive = [];
        }
        $rawBody = $interactive['button_reply']['title']
            ?? $interactive['list_reply']['title']
            ?? 'Interactive reply';
        $body = is_string($rawBody) ? clean_line($rawBody) : 'Interactive reply';
    } else {
        $labels = [
            'image' => 'Image received',
            'audio' => 'Audio received',
            'video' => 'Video received',
            'document' => 'Document received',
            'sticker' => 'Sticker received',
            'location' => 'Location received',
            'contacts' => 'Contact details received',
        ];
        $media = $message[$type] ?? [];
        $caption = is_array($media) && is_string($media['caption'] ?? null)
            ? trim(str_replace("\0", '', $media['caption']))
            : '';
        $body = $caption !== '' ? $caption : '[' . ($labels[$type] ?? 'Unsupported message received') . ']';
    }

    $media = $message[$type] ?? [];
    $media = is_array($media) ? $media : [];
    $rawMediaId = $media['id'] ?? '';
    $mediaId = is_string($rawMediaId) ? clean_line($rawMediaId) : '';
    if ($mediaId !== '' && !preg_match('/^[A-Za-z0-9_-]{1,160}$/', $mediaId)) {
        $mediaId = '';
    }
    $rawMimeType = $media['mime_type'] ?? '';
    $mimeType = is_string($rawMimeType) ? strtolower(clean_line($rawMimeType)) : '';
    if (!preg_match('/^[a-z0-9.+-]{1,64}\/[a-z0-9.+-]{1,64}$/', $mimeType)) {
        $mimeType = '';
    }
    $rawFilename = $media['filename'] ?? '';
    $filename = is_string($rawFilename)
        ? clinic_whatsapp_inbox_truncate(clean_line($rawFilename), 255)
        : '';
    $rawSha256 = $media['sha256'] ?? '';
    $sha256 = is_string($rawSha256) ? strtolower(clean_line($rawSha256)) : '';
    if (!preg_match('/^[a-f0-9]{64}$/', $sha256)) {
        $sha256 = '';
    }

    return [
        'type' => $type,
        'body' => clinic_whatsapp_inbox_truncate($body, 12000),
        'mediaId' => $mediaId,
        'mimeType' => $mimeType,
        'filename' => $filename,
        'sha256' => $sha256,
    ];
}

function clinic_whatsapp_inbox_intent(array $message): string
{
    $payload = clinic_whatsapp_inbox_button_payload($message);
    $buttonIntents = [
        'request_reschedule' => 'reschedule',
        'reschedule_appointment' => 'reschedule',
        'book_appointment' => 'booking',
        'new_booking' => 'booking',
        'cancel_appointment' => 'cancellation',
        'request_cancellation' => 'cancellation',
        'talk_to_staff' => 'human_support',
        'human_support' => 'human_support',
    ];
    $normalizedPayload = strtolower(trim($payload));
    if (isset($buttonIntents[$normalizedPayload])) {
        return $buttonIntents[$normalizedPayload];
    }

    $rawBody = $message['text']['body'] ?? $message['button']['text'] ?? '';
    if (!is_string($rawBody)) {
        return 'unknown';
    }
    $text = function_exists('mb_strtolower') ? mb_strtolower(trim($rawBody), 'UTF-8') : strtolower(trim($rawBody));
    if (preg_match('/^(stop|stop all|unsubscribe|cancel|end|quit)$/i', $text) === 1) {
        return 'stop';
    }
    $words = preg_replace('/[^\p{L}\p{N}]+/u', ' ', $text) ?? $text;
    if (preg_match('/\b(reschedul|change|move)\w*\b/u', $words) === 1) {
        return 'reschedule';
    }
    if (preg_match('/\b(cancel|cancellation)\w*\b/u', $words) === 1) {
        return 'cancellation';
    }
    if (preg_match('/\b(book|booking|schedule|appointment)\w*\b/u', $words) === 1) {
        return 'booking';
    }
    if (preg_match('/\b(human|person|agent|staff|support|someone)\b/u', $words) === 1) {
        return 'human_support';
    }
    return 'unknown';
}

function clinic_whatsapp_inbox_button_payload(array $message): string
{
    $type = strtolower((string)($message['type'] ?? ''));
    if ($type === 'button') {
        return trim((string)($message['button']['payload'] ?? ''));
    }
    if ($type === 'interactive') {
        $interactive = $message['interactive'] ?? [];
        if (is_array($interactive)) {
            return trim((string)($interactive['button_reply']['id'] ?? $interactive['list_reply']['id'] ?? ''));
        }
    }
    return '';
}

function clinic_whatsapp_inbox_is_reminder_request(array $message): bool
{
    return in_array(
        strtolower(clinic_whatsapp_inbox_button_payload($message)),
        ['request_reschedule', 'request reschedule'],
        true
    );
}

function clinic_whatsapp_inbox_bot_reply(string $intent, bool $isReminderRequest = false): array
{
    if ($intent === 'unknown') {
        $body = 'Thanks for messaging MEBA Dental Clinic. Our team will help you here. Choose a topic below. Appointment times are checked by staff; nothing is booked or changed automatically.';
        return [
            'type' => 'interactive',
            'body' => $body,
            'content' => [
                'type' => 'interactive',
                'interactive' => [
                    'type' => 'list',
                    'body' => ['text' => $body],
                    'action' => [
                        'button' => 'Choose a topic',
                        'sections' => [[
                            'title' => 'How can we help?',
                            'rows' => [
                                ['id' => 'book_appointment', 'title' => 'Book appointment'],
                                ['id' => 'reschedule_appointment', 'title' => 'Reschedule'],
                                ['id' => 'cancel_appointment', 'title' => 'Cancel appointment'],
                                ['id' => 'talk_to_staff', 'title' => 'Talk to our team'],
                            ],
                        ]],
                    ],
                ],
            ],
        ];
    }

    $messages = [
        'booking' => 'Thanks — our front-desk team will review your booking request and reply here. They’ll check the doctor’s availability. Your appointment is not confirmed until staff agree a time with you.',
        'reschedule' => $isReminderRequest
            ? 'We’ve received your reschedule request. Our front-desk team will check availability and contact you. Your appointment will not change until you agree to a time and staff update it.'
            : 'Thanks — our front-desk team will check availability and contact you here. Your appointment will not change until you agree to a time and staff update it.',
        'cancellation' => 'Thanks — our team will review your cancellation request and reply here. Your appointment is not cancelled automatically.',
        'human_support' => 'A team member will review your request and reply in this chat as soon as possible.',
    ];
    $body = $messages[$intent] ?? $messages['human_support'];
    return [
        'type' => 'text',
        'body' => $body,
        'content' => ['type' => 'text', 'text' => ['preview_url' => false, 'body' => $body]],
    ];
}

function clinic_whatsapp_inbox_template_definitions(array $config): array
{
    return [
        'patient_reminder' => [
            'name' => (string)($config['whatsapp_patient_template_name'] ?? ''),
            'parameterCount' => 2,
        ],
        'time_proposal' => [
            'name' => (string)($config['whatsapp_time_proposal_template_name'] ?? ''),
            'parameterCount' => 2,
        ],
        'reschedule_confirmation' => [
            'name' => (string)($config['whatsapp_reschedule_confirmation_template_name'] ?? ''),
            'parameterCount' => 2,
        ],
        'cancellation_confirmation' => [
            'name' => (string)($config['whatsapp_cancellation_confirmation_template_name'] ?? ''),
            'parameterCount' => 2,
        ],
        'booking_confirmation' => [
            'name' => (string)($config['whatsapp_booking_confirmation_template_name'] ?? ''),
            'parameterCount' => 2,
        ],
    ];
}

function clinic_whatsapp_inbox_template_preview(string $templateKey, array $parameters): string
{
    $copies = [
        'patient_reminder' => 'MEBA Dental Clinic appointment reminder for {{1}} at {{2}}.',
        'time_proposal' => 'MEBA Dental Clinic: Our team can offer you an appointment on {{1}} at {{2}}. Please reply to let us know if this time works. We will update your appointment only after you confirm.',
        'reschedule_confirmation' => 'MEBA Dental Clinic: As agreed with our team, your appointment has been rescheduled to {{1}} at {{2}}. Please contact us if you need help.',
        'cancellation_confirmation' => 'MEBA Dental Clinic: Your appointment scheduled for {{1}} at {{2}} has been cancelled. Contact our clinic if you would like help arranging another visit.',
        'booking_confirmation' => 'MEBA Dental Clinic: Your appointment is confirmed for {{1}} at {{2}}. Please contact our clinic if you need help.',
    ];
    if (!isset($copies[$templateKey]) || count($parameters) !== 2) {
        throw new InvalidArgumentException('The appointment template preview is invalid.');
    }

    return str_replace(['{{1}}', '{{2}}'], $parameters, $copies[$templateKey]);
}

function clinic_whatsapp_booking_confirmation_is_eligible(
    array $appointment,
    array $consent,
    bool $consentEventIsValid,
    ?int $now = null
): bool {
    $appointmentAt = strtotime((string)($appointment['appointment_at_utc'] ?? '') . ' UTC');
    $appointmentConsentEventId = (string)($appointment['consent_event_id'] ?? '');
    $currentConsentEventId = (string)($consent['consent_event_id'] ?? '');
    $phone = (string)($appointment['phone_e164'] ?? '');

    return ($appointment['status'] ?? '') === 'Confirmed'
        && $appointmentAt !== false
        && $appointmentAt > ($now ?? time())
        && preg_match('/^\+[1-9]\d{7,14}$/', $phone) === 1
        && (bool)($consent['opted_in'] ?? false)
        && $consentEventIsValid
        && $appointmentConsentEventId !== ''
        && $currentConsentEventId !== ''
        && hash_equals($appointmentConsentEventId, $currentConsentEventId);
}

function clinic_whatsapp_inbox_configuration_status(array $config): array
{
    $isConfigured = static function (string $key) use ($config): bool {
        $value = $config[$key] ?? null;
        return is_string($value) && trim($value) !== '';
    };
    $allConfigured = static function (array $keys) use ($isConfigured): bool {
        foreach ($keys as $key) {
            if (!$isConfigured($key)) {
                return false;
            }
        }
        return true;
    };

    return [
        'whatsappEnabled' => (bool)($config['whatsapp_enabled'] ?? false),
        'accessTokenConfigured' => $isConfigured('whatsapp_access_token'),
        'phoneNumberIdConfigured' => $isConfigured('whatsapp_phone_number_id'),
        'appSecretConfigured' => $isConfigured('whatsapp_app_secret'),
        'webhookVerifyTokenConfigured' => $isConfigured('whatsapp_webhook_verify_token'),
        'curlAvailable' => function_exists('curl_init'),
        'reminderTemplatesConfigured' => $allConfigured([
            'whatsapp_patient_template_name',
            'whatsapp_provider_template_name',
            'whatsapp_staff_template_name',
        ]),
        'appointmentUpdateTemplatesConfigured' => $allConfigured([
            'whatsapp_time_proposal_template_name',
            'whatsapp_reschedule_confirmation_template_name',
            'whatsapp_cancellation_confirmation_template_name',
            'whatsapp_booking_confirmation_template_name',
        ]),
    ];
}

function clinic_whatsapp_inbox_retention_cutoff(
    int $retentionDays,
    ?DateTimeImmutable $now = null
): string {
    if ($retentionDays < 1 || $retentionDays > 3650) {
        throw new InvalidArgumentException('WhatsApp inbox retention must be between 1 and 3650 days.');
    }

    $utc = new DateTimeZone('UTC');
    $now = ($now ?? new DateTimeImmutable('now', $utc))->setTimezone($utc);
    return $now->modify('-' . $retentionDays . ' days')->format('Y-m-d H:i:s');
}

function clinic_whatsapp_inbox_template_payload(
    string $phone,
    string $templateKey,
    string $templateName,
    string $language,
    array $parameters
): array {
    $definitions = clinic_whatsapp_inbox_template_definitions([
        'whatsapp_patient_template_name' => $templateName,
        'whatsapp_time_proposal_template_name' => $templateName,
        'whatsapp_reschedule_confirmation_template_name' => $templateName,
        'whatsapp_cancellation_confirmation_template_name' => $templateName,
        'whatsapp_booking_confirmation_template_name' => $templateName,
    ]);
    $definition = $definitions[$templateKey] ?? null;
    if (!$definition || !preg_match('/^[a-z0-9_]{1,512}$/', $templateName)
        || !preg_match('/^[a-z]{2,3}(?:_[A-Z]{2})?$/', $language)
        || count($parameters) !== $definition['parameterCount']) {
        throw new InvalidArgumentException('The approved WhatsApp template configuration is invalid.');
    }
    foreach ($parameters as $parameter) {
        if (!is_string($parameter) || trim($parameter) === '') {
            throw new InvalidArgumentException('Every WhatsApp template parameter must contain text.');
        }
    }
    $digits = preg_replace('/\D+/', '', $phone) ?? '';
    if (strlen($digits) < 8 || strlen($digits) > 15) {
        throw new InvalidArgumentException('The patient phone number is invalid.');
    }

    $components = [[
        'type' => 'body',
        'parameters' => array_map(
            static fn(string $text): array => ['type' => 'text', 'text' => $text],
            $parameters
        ),
    ]];
    if ($templateKey === 'patient_reminder') {
        $components[] = [
            'type' => 'button',
            'sub_type' => 'quick_reply',
            'index' => '0',
            'parameters' => [[
                'type' => 'payload',
                'payload' => 'request_reschedule',
            ]],
        ];
    }

    return [
        'messaging_product' => 'whatsapp',
        'recipient_type' => 'individual',
        'to' => $digits,
        'type' => 'template',
        'template' => [
            'name' => $templateName,
            'language' => ['code' => $language],
            'components' => $components,
        ],
    ];
}

function clinic_whatsapp_inbox_local_datetime_utc(string $date, string $time, string $timezone): string
{
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || !preg_match('/^\d{2}:\d{2}$/', $time)) {
        throw new InvalidArgumentException('Enter a valid appointment date and time.');
    }
    try {
        $clinicTimezone = new DateTimeZone($timezone);
    } catch (Throwable $error) {
        throw new InvalidArgumentException('The clinic timezone is not configured correctly.', 0, $error);
    }
    $local = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $date . ' ' . $time, $clinicTimezone);
    $errors = DateTimeImmutable::getLastErrors();
    $expectedLocal = $date . ' ' . $time;
    if (!$local || ($errors !== false && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))
        || $local->format('Y-m-d H:i') !== $expectedLocal) {
        throw new InvalidArgumentException('Enter a valid appointment date and time.');
    }
    return $local->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
}

function clinic_whatsapp_inbox_store_inbound(
    PDO $pdo,
    array $value,
    array $message,
    string $from,
    string $phone,
    string $eventId
): void {
    if ($eventId === '' || strlen($eventId) > 160) {
        return;
    }

    $pdo->beginTransaction();
    try {
        $parsed = clinic_whatsapp_inbox_parse_message($message);
        $intent = clinic_whatsapp_inbox_intent($message);
        $contactName = '';
        foreach (($value['contacts'] ?? []) as $contact) {
            if (!is_array($contact)) {
                continue;
            }
            $contactPhone = preg_replace('/\D+/', '', (string)($contact['wa_id'] ?? '')) ?? '';
            if ($contactPhone === $from) {
                $profile = $contact['profile'] ?? [];
                $profileName = is_array($profile) ? ($profile['name'] ?? '') : '';
                $contactName = clinic_whatsapp_inbox_truncate(
                    clean_line(is_string($profileName) ? $profileName : ''),
                    160
                );
                break;
            }
        }
        $messageTimestamp = filter_var($message['timestamp'] ?? null, FILTER_VALIDATE_INT);
        $occurredAt = $messageTimestamp !== false && $messageTimestamp > 0
            ? gmdate('Y-m-d H:i:s', $messageTimestamp)
            : gmdate('Y-m-d H:i:s');
        $preview = preg_replace('/\s+/', ' ', $parsed['body']) ?? $parsed['body'];
        $windowExpiry = clinic_whatsapp_inbox_window_expiry($message['timestamp'] ?? null);
        $createConversation = $pdo->prepare(
            "INSERT INTO clinic_whatsapp_conversations
               (phone_e164, contact_name, status, human_handling, service_window_expires_at,
                last_message_at, last_message_preview)
             VALUES (:phone, :contact_name, 'open', 1, :window_expiry, :occurred_at, :preview)
             ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)"
        );
        $createConversation->execute([
            ':phone' => $phone,
            ':contact_name' => $contactName,
            ':window_expiry' => $windowExpiry,
            ':occurred_at' => $occurredAt,
            ':preview' => clinic_whatsapp_inbox_truncate($preview, 500),
        ]);
        $conversationId = (int)$pdo->lastInsertId();
        $storeMessage = $pdo->prepare(
            "INSERT IGNORE INTO clinic_whatsapp_inbox_messages
               (conversation_id, whatsapp_message_id, direction, message_type, body,
                media_id, media_mime_type, media_filename, media_sha256, status, created_at)
             VALUES (:conversation_id, :message_id, 'inbound', :message_type, :body,
                :media_id, :media_mime_type, :media_filename, :media_sha256, 'received', :occurred_at)"
        );
        $storeMessage->execute([
            ':conversation_id' => $conversationId,
            ':message_id' => $eventId,
            ':message_type' => $parsed['type'],
            ':body' => $parsed['body'],
            ':media_id' => $parsed['mediaId'] !== '' ? $parsed['mediaId'] : null,
            ':media_mime_type' => $parsed['mimeType'],
            ':media_filename' => $parsed['filename'],
            ':media_sha256' => $parsed['sha256'],
            ':occurred_at' => $occurredAt,
        ]);
        if ($storeMessage->rowCount() === 0) {
            $pdo->commit();
            return;
        }

        $updateConversation = $pdo->prepare(
            "UPDATE clinic_whatsapp_conversations
             SET contact_name = IF(:has_contact_name = 1, :contact_name_update, contact_name),
                 status = 'open', human_handling = 1, intent = :intent,
                 last_message_preview = IF(last_message_at <= :preview_time, :preview, last_message_preview),
                 service_window_expires_at = GREATEST(COALESCE(service_window_expires_at, :window_expiry_base), :window_expiry),
                 last_message_at = GREATEST(last_message_at, :occurred_at)
             WHERE id = :id"
        );
        $updateConversation->execute([
            ':has_contact_name' => $contactName !== '' ? 1 : 0,
            ':contact_name_update' => $contactName,
            ':intent' => $intent === 'unknown' ? '' : $intent,
            ':preview_time' => $occurredAt,
            ':preview' => clinic_whatsapp_inbox_truncate($preview, 500),
            ':window_expiry_base' => $windowExpiry,
            ':window_expiry' => $windowExpiry,
            ':occurred_at' => $occurredAt,
            ':id' => $conversationId,
        ]);

        if ($intent === 'stop') {
            $consentEvent = $pdo->prepare(
                "INSERT IGNORE INTO clinic_whatsapp_consent_events
                   (event_id, phone_e164, action, source)
                 VALUES (:event_id, :phone_e164, 'opt_out', 'whatsapp-inbound')"
            );
            $consentEvent->execute([':event_id' => $eventId, ':phone_e164' => $phone]);
            $optOut = $pdo->prepare(
                "INSERT INTO clinic_whatsapp_consents
                   (phone_e164, opted_in, consent_source, opted_out_at)
                 VALUES (:phone_e164, 0, 'whatsapp-inbound', UTC_TIMESTAMP())
                 ON DUPLICATE KEY UPDATE
                   opted_in = 0, consent_source = 'whatsapp-inbound', opted_out_at = UTC_TIMESTAMP()"
            );
            $optOut->execute([':phone_e164' => $phone]);
            $staffOptOut = $pdo->prepare(
                'UPDATE clinic_staff_users
                 SET whatsapp_opted_in = 0, whatsapp_opted_in_at = NULL
                 WHERE whatsapp_phone_e164 = :phone_e164'
            );
            $staffOptOut->execute([':phone_e164' => $phone]);
            $cancelReminders = $pdo->prepare(
                "UPDATE clinic_whatsapp_messages SET status = 'cancelled', patient_name = ''
                 WHERE phone_e164 = :phone_e164 AND status IN ('pending', 'retry')"
            );
            $cancelReminders->execute([':phone_e164' => $phone]);
            $cancelBotReplies = $pdo->prepare(
                "UPDATE clinic_whatsapp_bot_replies SET status = 'cancelled'
                 WHERE phone_e164 = :phone_e164 AND status IN ('pending', 'retry')"
            );
            $cancelBotReplies->execute([':phone_e164' => $phone]);
            $pdo->commit();
            return;
        }

        $isReminderRequest = clinic_whatsapp_inbox_is_reminder_request($message);
        if ($isReminderRequest) {
            $contextMessageId = clean_line($message['context']['id'] ?? '');
            if ($contextMessageId !== '') {
                $rescheduleAppointment = $pdo->prepare(
                    "SELECT a.appointment_id, a.patient_name, a.appointment_at_utc
                     FROM clinic_whatsapp_messages m
                     JOIN clinic_whatsapp_appointments a ON a.appointment_id = m.appointment_id
                     WHERE m.whatsapp_message_id = :message_id
                       AND m.audience = 'patient'
                       AND m.status = 'sent'
                       AND a.phone_e164 = :phone_e164
                       AND a.status = 'Confirmed'
                       AND a.appointment_at_utc = m.appointment_at_utc
                       AND a.appointment_at_utc > UTC_TIMESTAMP()
                     LIMIT 1
                     FOR UPDATE"
                );
                $rescheduleAppointment->execute([
                    ':message_id' => $contextMessageId,
                    ':phone_e164' => $phone,
                ]);
                $appointment = $rescheduleAppointment->fetch();
                if ($appointment) {
                    $pendingRequest = $pdo->prepare(
                        "SELECT id FROM clinic_whatsapp_reschedule_requests
                         WHERE appointment_id = :appointment_id AND status = 'pending'
                         LIMIT 1"
                    );
                    $pendingRequest->execute([':appointment_id' => $appointment['appointment_id']]);
                    $requestStatus = $pendingRequest->fetchColumn() === false ? 'pending' : 'duplicate';
                    $createRequest = $pdo->prepare(
                        'INSERT IGNORE INTO clinic_whatsapp_reschedule_requests
                           (appointment_id, patient_phone_e164, patient_name, original_appointment_at_utc, inbound_message_id, status)
                         VALUES
                           (:appointment_id, :phone_e164, :patient_name, :appointment_at_utc, :inbound_message_id, :status)'
                    );
                    $createRequest->execute([
                        ':appointment_id' => $appointment['appointment_id'],
                        ':phone_e164' => $phone,
                        ':patient_name' => (string)$appointment['patient_name'],
                        ':appointment_at_utc' => $appointment['appointment_at_utc'],
                        ':inbound_message_id' => $eventId,
                        ':status' => $requestStatus,
                    ]);
                }
            }
        }

        $state = $pdo->prepare(
            'SELECT bot_last_reply_at FROM clinic_whatsapp_conversations WHERE id = :id LIMIT 1 FOR UPDATE'
        );
        $state->execute([':id' => $conversationId]);
        $lastBotReplyAt = $state->fetchColumn();
        $replyDue = $intent !== 'unknown'
            || !$lastBotReplyAt
            || strtotime((string)$lastBotReplyAt . ' UTC') <= time() - 900;
        if ($replyDue) {
            $reply = clinic_whatsapp_inbox_bot_reply($intent, $isReminderRequest);
            $payload = [
                'messaging_product' => 'whatsapp',
                'recipient_type' => 'individual',
                'to' => $from,
            ] + $reply['content'];
            $queue = $pdo->prepare(
                "INSERT IGNORE INTO clinic_whatsapp_bot_replies
                   (conversation_id, inbound_message_id, phone_e164, message_type, body, payload_json, status)
                 VALUES (:conversation_id, :inbound_message_id, :phone_e164, :message_type, :body, :payload_json, 'pending')"
            );
            $queue->execute([
                ':conversation_id' => $conversationId,
                ':inbound_message_id' => $eventId,
                ':phone_e164' => $phone,
                ':message_type' => $reply['type'],
                ':body' => $reply['body'],
                ':payload_json' => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ]);
            if ($queue->rowCount() > 0) {
                $queueId = (int)$pdo->lastInsertId();
                $outbound = $pdo->prepare(
                    "INSERT INTO clinic_whatsapp_inbox_messages
                       (conversation_id, direction, message_type, body, status, created_at)
                     VALUES (:conversation_id, 'outbound', :message_type, :body, 'queued', UTC_TIMESTAMP())"
                );
                $outbound->execute([
                    ':conversation_id' => $conversationId,
                    ':message_type' => $reply['type'],
                    ':body' => $reply['body'],
                ]);
                $link = $pdo->prepare(
                    'UPDATE clinic_whatsapp_bot_replies SET inbox_message_id = :inbox_message_id WHERE id = :id'
                );
                $link->execute([
                    ':inbox_message_id' => (int)$pdo->lastInsertId(),
                    ':id' => $queueId,
                ]);
                $setBotState = $pdo->prepare(
                    'UPDATE clinic_whatsapp_conversations
                     SET intent = :intent, bot_last_reply_at = UTC_TIMESTAMP()
                     WHERE id = :id'
                );
                $setBotState->execute([
                    ':intent' => $intent === 'unknown' ? '' : $intent,
                    ':id' => $conversationId,
                ]);
            }
        }
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
}

function clinic_whatsapp_inbox_window_expiry($timestamp): string
{
    $value = filter_var($timestamp, FILTER_VALIDATE_INT);
    $occurredAt = $value !== false && $value > 0 ? $value : time();
    return gmdate('Y-m-d H:i:s', $occurredAt + 86400);
}

function clinic_whatsapp_inbox_patient_name(string $appointmentName, string $contactName, string $phone): string
{
    $phoneDigits = preg_replace('/\D+/', '', $phone) ?? '';
    foreach ([$appointmentName, $contactName] as $candidate) {
        $name = trim(clean_line($candidate));
        if ($name === '' || preg_match('/\p{L}/u', $name) !== 1) {
            continue;
        }
        $nameDigits = preg_replace('/\D+/', '', $name) ?? '';
        if ($phoneDigits !== '' && $nameDigits === $phoneDigits) {
            continue;
        }
        return clinic_whatsapp_inbox_truncate($name, 160);
    }

    return '';
}

function clinic_whatsapp_inbox_truncate(string $value, int $maxCharacters): string
{
    if ($maxCharacters <= 0) {
        return '';
    }
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $maxCharacters, 'UTF-8');
    }
    if (preg_match('/^.{0,' . $maxCharacters . '}/us', $value, $matches) === 1) {
        return $matches[0];
    }
    return '';
}

function clinic_whatsapp_inbox_window_is_open(string $expiresAt, ?int $now = null): bool
{
    $expiry = strtotime($expiresAt . ' UTC');
    return $expiry !== false && $expiry > ($now ?? time());
}
