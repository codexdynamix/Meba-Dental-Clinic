<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$cfg = get_app_config();
$templateNames = [
    'patient' => $cfg['whatsapp_patient_template_name'],
    'provider' => $cfg['whatsapp_provider_template_name'],
    'staff' => $cfg['whatsapp_staff_template_name'],
];
if (!$cfg['whatsapp_enabled'] || $cfg['whatsapp_access_token'] === '' || $cfg['whatsapp_phone_number_id'] === '') {
    fwrite(STDERR, "WhatsApp sending is disabled or server credentials are missing.\n");
    exit(2);
}
if (!function_exists('curl_init')) {
    fwrite(STDERR, "PHP cURL is required to send WhatsApp messages.\n");
    exit(2);
}

function send_whatsapp_bot_replies(PDO $pdo, array $cfg): void
{
    $pdo->exec(
        "UPDATE clinic_whatsapp_bot_replies AS reply
         INNER JOIN clinic_whatsapp_inbox_messages AS inbox_message
             ON inbox_message.id = reply.inbox_message_id
         SET reply.status = 'failed',
             reply.last_error = 'Send outcome is unknown; verify delivery before retrying.',
             inbox_message.status = 'failed',
             inbox_message.last_error = 'Send outcome is unknown; verify delivery before retrying.'
         WHERE reply.status = 'sending'
           AND reply.updated_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 MINUTE)"
    );
    $replies = $pdo->query(
        "SELECT id, conversation_id, inbox_message_id, phone_e164, body, payload_json, attempts
         FROM clinic_whatsapp_bot_replies
         WHERE status IN ('pending', 'retry') AND next_attempt_at <= UTC_TIMESTAMP()
         ORDER BY next_attempt_at, id
         LIMIT 50"
    )->fetchAll();

    foreach ($replies as $reply) {
        $claim = $pdo->prepare(
            "UPDATE clinic_whatsapp_bot_replies SET status = 'sending', attempts = attempts + 1
             WHERE id = :id AND status IN ('pending', 'retry')"
        );
        $claim->execute([':id' => $reply['id']]);
        if ($claim->rowCount() !== 1) {
            continue;
        }

        $payload = json_decode((string)$reply['payload_json'], true);
        $expectedPhone = preg_replace('/\D+/', '', (string)$reply['phone_e164']) ?? '';
        $validPayload = is_array($payload)
            && ($payload['messaging_product'] ?? '') === 'whatsapp'
            && ($payload['to'] ?? '') === $expectedPhone
            && in_array($payload['type'] ?? '', ['text', 'interactive'], true);
        if (!$validPayload) {
            $errorMessage = 'Queued reply payload is invalid.';
            $failed = $pdo->prepare(
                "UPDATE clinic_whatsapp_bot_replies SET status = 'failed', last_error = :error WHERE id = :id"
            );
            $failed->execute([':error' => $errorMessage, ':id' => $reply['id']]);
            if ($reply['inbox_message_id'] !== null) {
                $pdo->prepare(
                    "UPDATE clinic_whatsapp_inbox_messages SET status = 'failed', last_error = :error
                     WHERE id = :id"
                )->execute([':error' => $errorMessage, ':id' => $reply['inbox_message_id']]);
            }
            continue;
        }

        $version = preg_match('/^v\d+\.\d+$/', $cfg['whatsapp_graph_api_version'])
            ? $cfg['whatsapp_graph_api_version']
            : 'v24.0';
        $url = sprintf(
            'https://graph.facebook.com/%s/%s/messages',
            rawurlencode($version),
            rawurlencode($cfg['whatsapp_phone_number_id'])
        );
        $curl = curl_init($url);
        if ($curl === false) {
            throw new RuntimeException('Could not initialize the Meta Graph API request.');
        }
        curl_setopt_array($curl, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            CURLOPT_HTTPHEADER => [
                'Authorization: Bearer ' . $cfg['whatsapp_access_token'],
                'Content-Type: application/json',
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => 20,
        ]);
        $responseBody = curl_exec($curl);
        $curlError = curl_error($curl);
        $httpStatus = (int)curl_getinfo($curl, CURLINFO_HTTP_CODE);
        curl_close($curl);
        $response = is_string($responseBody) ? json_decode($responseBody, true) : null;
        $providerMessageId = clean_line($response['messages'][0]['id'] ?? '');

        if ($httpStatus >= 200 && $httpStatus < 300 && $providerMessageId !== '') {
            $pdo->beginTransaction();
            try {
                $pdo->prepare(
                    "UPDATE clinic_whatsapp_bot_replies
                     SET status = 'sent', whatsapp_message_id = :wamid, last_error = ''
                     WHERE id = :id AND status = 'sending'"
                )->execute([':wamid' => $providerMessageId, ':id' => $reply['id']]);
                if ($reply['inbox_message_id'] !== null) {
                    $pdo->prepare(
                        "UPDATE clinic_whatsapp_inbox_messages
                         SET whatsapp_message_id = :wamid, status = 'sent', last_error = ''
                         WHERE id = :id"
                    )->execute([':wamid' => $providerMessageId, ':id' => $reply['inbox_message_id']]);
                }
                $pdo->prepare(
                    'UPDATE clinic_whatsapp_conversations
                     SET last_message_at = UTC_TIMESTAMP(), last_message_preview = :preview
                     WHERE id = :id'
                )->execute([
                    ':preview' => clinic_whatsapp_inbox_truncate((string)$reply['body'], 500),
                    ':id' => $reply['conversation_id'],
                ]);
                $pdo->commit();
                fwrite(STDOUT, "Sent WhatsApp auto-reply #{$reply['id']}.\n");
            } catch (Throwable $error) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $error;
            }
            continue;
        }

        $attempts = (int)$reply['attempts'] + 1;
        $retryable = $httpStatus === 429;
        $status = $retryable && $attempts < 5 ? 'retry' : 'failed';
        $delayMinutes = min(360, 5 * (2 ** max(0, $attempts - 1)));
        $errorMessage = $curlError !== ''
            ? $curlError
            : (is_array($response) ? clean_line($response['error']['message'] ?? 'Meta API request failed.') : 'Meta API request failed.');
        if ($httpStatus === 0 || $httpStatus >= 500
            || ($httpStatus >= 200 && $httpStatus < 300 && $providerMessageId === '')) {
            $errorMessage = 'Send outcome is unknown; verify delivery before retrying. ' . $errorMessage;
        }
        $nextAttemptAt = gmdate('Y-m-d H:i:s', time() + ($delayMinutes * 60));
        $pdo->prepare(
            'UPDATE clinic_whatsapp_bot_replies
             SET status = :status, next_attempt_at = :next_attempt_at, last_error = :error
             WHERE id = :id AND status = \'sending\''
        )->execute([
            ':status' => $status,
            ':next_attempt_at' => $nextAttemptAt,
            ':error' => substr($errorMessage, 0, 255),
            ':id' => $reply['id'],
        ]);
        if ($reply['inbox_message_id'] !== null) {
            $pdo->prepare(
                'UPDATE clinic_whatsapp_inbox_messages SET status = :status, last_error = :error WHERE id = :id'
            )->execute([
                ':status' => $status,
                ':error' => substr($errorMessage, 0, 255),
                ':id' => $reply['inbox_message_id'],
            ]);
        }
        fwrite(STDERR, "WhatsApp auto-reply #{$reply['id']} failed (HTTP {$httpStatus}); state={$status}.\n");
    }
}

try {
    $pdo = get_pdo();
    require_once dirname(__DIR__) . '/api/whatsapp-inbox-lib.php';
    send_whatsapp_bot_replies($pdo, $cfg);
    if (in_array('', $templateNames, true) || count(array_unique($templateNames)) !== count($templateNames)) {
        fwrite(STDERR, "Appointment reminders skipped: approved patient, provider, and staff templates are not all configured.\n");
        exit(0);
    }
    $pdo->exec(
        "UPDATE clinic_whatsapp_messages
         SET status = 'failed',
             last_error = 'Send outcome is unknown; verify delivery before retrying.',
             patient_name = ''
         WHERE status = 'sending' AND updated_at < DATE_SUB(NOW(), INTERVAL 10 MINUTE)"
    );
    $messages = $pdo->query(
        "SELECT m.id, m.appointment_id, m.appointment_at_utc, m.reminder_offset, m.phone_e164, m.attempts,
                m.audience, m.recipient_staff_user_id, m.patient_name, a.clinic_timezone
         FROM clinic_whatsapp_messages m
         JOIN clinic_whatsapp_appointments a ON a.appointment_id = m.appointment_id
         LEFT JOIN clinic_whatsapp_consents c ON c.phone_e164 = m.phone_e164
         LEFT JOIN clinic_staff_users s ON s.id = m.recipient_staff_user_id
         WHERE m.status IN ('pending', 'retry')
           AND m.next_attempt_at <= UTC_TIMESTAMP()
           AND a.status = 'Confirmed'
           AND a.appointment_at_utc = m.appointment_at_utc
           AND a.appointment_at_utc > UTC_TIMESTAMP()
           AND (
             (m.audience = 'patient' AND c.opted_in = 1 AND a.phone_e164 = m.phone_e164)
             OR (
               m.audience = 'provider' AND s.active = 1 AND s.whatsapp_opted_in = 1
               AND s.whatsapp_phone_e164 = m.phone_e164
               AND s.id = a.provider_staff_user_id
               AND s.role IN ('Practice owner', 'Dentist', 'Dental hygienist')
             )
             OR (
               m.audience = 'staff' AND s.active = 1 AND s.whatsapp_opted_in = 1
               AND s.whatsapp_phone_e164 = m.phone_e164
               AND s.role IN ('Practice owner', 'Front desk')
               AND (a.provider_staff_user_id IS NULL OR a.provider_staff_user_id <> s.id)
             )
           )
         ORDER BY m.next_attempt_at ASC
         LIMIT 50"
    )->fetchAll();

    foreach ($messages as $message) {
        $claim = $pdo->prepare(
            "UPDATE clinic_whatsapp_messages SET status = 'sending', attempts = attempts + 1
             WHERE id = :id AND status IN ('pending', 'retry')"
        );
        $claim->execute([':id' => $message['id']]);
        if ($claim->rowCount() !== 1) {
            continue;
        }

        if ($message['audience'] === 'patient') {
            $recipientCheck = $pdo->prepare(
                "SELECT 1
                 FROM clinic_whatsapp_appointments a
                 JOIN clinic_whatsapp_consents c ON c.phone_e164 = a.phone_e164 AND c.opted_in = 1
                 WHERE a.appointment_id = :appointment_id
                   AND a.status = 'Confirmed'
                   AND a.phone_e164 = :phone_e164
                   AND a.appointment_at_utc = :appointment_at_utc
                   AND a.appointment_at_utc > UTC_TIMESTAMP()
                 LIMIT 1"
            );
            $recipientCheck->execute([
                ':appointment_id' => $message['appointment_id'],
                ':phone_e164' => $message['phone_e164'],
                ':appointment_at_utc' => $message['appointment_at_utc'],
            ]);
        } elseif (in_array($message['audience'], ['provider', 'staff'], true)) {
            $roleCondition = $message['audience'] === 'provider'
                ? "s.role IN ('Practice owner', 'Dentist', 'Dental hygienist') AND s.id = a.provider_staff_user_id"
                : "s.role IN ('Practice owner', 'Front desk') AND (a.provider_staff_user_id IS NULL OR a.provider_staff_user_id <> s.id)";
            $recipientCheck = $pdo->prepare(
                "SELECT 1
                 FROM clinic_whatsapp_appointments a
                 JOIN clinic_staff_users s ON s.id = :staff_id
                 WHERE a.appointment_id = :appointment_id
                   AND a.status = 'Confirmed'
                   AND a.appointment_at_utc = :appointment_at_utc
                   AND a.appointment_at_utc > UTC_TIMESTAMP()
                   AND s.active = 1 AND s.whatsapp_opted_in = 1
                   AND s.whatsapp_phone_e164 = :phone_e164
                   AND {$roleCondition}
                 LIMIT 1"
            );
            $recipientCheck->execute([
                ':staff_id' => $message['recipient_staff_user_id'],
                ':appointment_id' => $message['appointment_id'],
                ':appointment_at_utc' => $message['appointment_at_utc'],
                ':phone_e164' => $message['phone_e164'],
            ]);
        } else {
            $recipientCheck = null;
        }
        if (!$recipientCheck || !$recipientCheck->fetchColumn()) {
            $pdo->prepare("UPDATE clinic_whatsapp_messages SET status = 'cancelled', patient_name = '' WHERE id = :id")
                ->execute([':id' => $message['id']]);
            continue;
        }

        $appointmentTime = new DateTimeImmutable((string)$message['appointment_at_utc'], new DateTimeZone('UTC'));
        $localTime = $appointmentTime->setTimezone(new DateTimeZone((string)$message['clinic_timezone']));
        $parameters = $message['audience'] === 'patient'
            ? [$localTime->format('D, j M Y'), $localTime->format('g:i A')]
            : [
                clean_line($message['patient_name']),
                $localTime->format('D, j M Y'),
                $localTime->format('g:i A'),
            ];
        if ($message['audience'] !== 'patient' && $parameters[0] === '') {
            $pdo->prepare("UPDATE clinic_whatsapp_messages SET status = 'cancelled', patient_name = '' WHERE id = :id")
                ->execute([':id' => $message['id']]);
            continue;
        }
        $templateComponents = [[
            'type' => 'body',
            'parameters' => array_map(
                static fn(string $text): array => ['type' => 'text', 'text' => $text],
                $parameters
            ),
        ]];
        if ($message['audience'] === 'patient') {
            $templateComponents[] = [
                'type' => 'button',
                'sub_type' => 'quick_reply',
                'index' => '0',
                'parameters' => [[
                    'type' => 'payload',
                    'payload' => 'request_reschedule',
                ]],
            ];
        }
        $payload = [
            'messaging_product' => 'whatsapp',
            'recipient_type' => 'individual',
            'to' => ltrim((string)$message['phone_e164'], '+'),
            'type' => 'template',
            'template' => [
                'name' => $templateNames[$message['audience']],
                'language' => ['code' => $cfg['whatsapp_template_language']],
                'components' => $templateComponents,
            ],
        ];
        $url = sprintf(
            'https://graph.facebook.com/%s/%s/messages',
            rawurlencode($cfg['whatsapp_graph_api_version']),
            rawurlencode($cfg['whatsapp_phone_number_id'])
        );
        $curl = curl_init($url);
        if ($curl === false) {
            throw new RuntimeException('Could not initialize the Meta Graph API request.');
        }
        curl_setopt_array($curl, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HTTPHEADER => [
                'Authorization: Bearer ' . $cfg['whatsapp_access_token'],
                'Content-Type: application/json',
            ],
            CURLOPT_POSTFIELDS => json_encode($payload, JSON_THROW_ON_ERROR),
        ]);
        $responseBody = curl_exec($curl);
        $curlError = curl_error($curl);
        $httpStatus = (int)curl_getinfo($curl, CURLINFO_HTTP_CODE);
        curl_close($curl);

        $response = is_string($responseBody) ? json_decode($responseBody, true) : null;
        $messageId = is_array($response) ? clean_line($response['messages'][0]['id'] ?? '') : '';
        if ($httpStatus >= 200 && $httpStatus < 300 && $messageId !== '') {
            $sent = $pdo->prepare(
                "UPDATE clinic_whatsapp_messages
                 SET status = 'sent', whatsapp_message_id = :message_id, sent_at = NOW(), last_error = '', patient_name = ''
                 WHERE id = :id AND status = 'sending'"
            );
            $sent->execute([':message_id' => $messageId, ':id' => $message['id']]);
            fwrite(STDOUT, "Sent reminder #{$message['id']}.\n");
            continue;
        }

        $attempts = (int)$message['attempts'] + 1;
        $retryable = $httpStatus === 429;
        $status = $retryable && $attempts < 5 ? 'retry' : 'failed';
        $delayMinutes = min(360, 5 * (2 ** max(0, $attempts - 1)));
        $errorMessage = $curlError !== ''
            ? $curlError
            : (is_array($response) ? clean_line($response['error']['message'] ?? 'Meta API request failed.') : 'Meta API request failed.');
        if ($httpStatus === 0 || $httpStatus >= 500
            || ($httpStatus >= 200 && $httpStatus < 300 && $messageId === '')) {
            $errorMessage = 'Send outcome is unknown; verify delivery before retrying. ' . $errorMessage;
        }
        $nextAttemptAt = gmdate('Y-m-d H:i:s', time() + ($delayMinutes * 60));
        $failed = $pdo->prepare(
            'UPDATE clinic_whatsapp_messages
             SET status = :status, next_attempt_at = :next_attempt_at, last_error = :error,
                 patient_name = IF(:terminal_status = \'failed\', \'\', patient_name)
             WHERE id = :id AND status = \'sending\''
        );
        $failed->execute([
            ':status' => $status,
            ':terminal_status' => $status,
            ':next_attempt_at' => $nextAttemptAt,
            ':error' => substr($errorMessage, 0, 255),
            ':id' => $message['id'],
        ]);
        fwrite(STDERR, "Reminder #{$message['id']} failed (HTTP {$httpStatus}); state={$status}.\n");
    }
} catch (Throwable $error) {
    error_log('MEBA WhatsApp reminder sender failed: ' . $error->getMessage());
    fwrite(STDERR, "WhatsApp reminder sender failed; check the PHP error log.\n");
    exit(1);
}
