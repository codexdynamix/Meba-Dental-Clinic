<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$cfg = get_app_config();
if (!$cfg['whatsapp_enabled'] || $cfg['whatsapp_access_token'] === ''
    || $cfg['whatsapp_phone_number_id'] === '' || $cfg['whatsapp_template_name'] === '') {
    fwrite(STDERR, "WhatsApp sending is disabled or server credentials/template are missing.\n");
    exit(2);
}
if (!function_exists('curl_init')) {
    fwrite(STDERR, "PHP cURL is required to send WhatsApp messages.\n");
    exit(2);
}

try {
    $pdo = get_pdo();
    $pdo->exec(
        "UPDATE clinic_whatsapp_messages
         SET status = 'retry', next_attempt_at = NOW()
         WHERE status = 'sending' AND updated_at < DATE_SUB(NOW(), INTERVAL 10 MINUTE)"
    );
    $messages = $pdo->query(
        "SELECT m.id, m.appointment_id, m.appointment_at_utc, m.reminder_offset, m.phone_e164, m.attempts,
                a.clinic_timezone
         FROM clinic_whatsapp_messages m
         JOIN clinic_whatsapp_appointments a ON a.appointment_id = m.appointment_id
         JOIN clinic_whatsapp_consents c ON c.phone_e164 = m.phone_e164 AND c.opted_in = 1
         WHERE m.status IN ('pending', 'retry')
           AND m.next_attempt_at <= UTC_TIMESTAMP()
           AND a.status = 'Confirmed'
           AND a.phone_e164 = m.phone_e164
           AND a.appointment_at_utc = m.appointment_at_utc
           AND a.appointment_at_utc > UTC_TIMESTAMP()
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

        $consentCheck = $pdo->prepare(
            'SELECT opted_in FROM clinic_whatsapp_consents WHERE phone_e164 = :phone_e164 LIMIT 1'
        );
        $consentCheck->execute([':phone_e164' => $message['phone_e164']]);
        if (!(bool)$consentCheck->fetchColumn()) {
            $pdo->prepare("UPDATE clinic_whatsapp_messages SET status = 'cancelled' WHERE id = :id")
                ->execute([':id' => $message['id']]);
            continue;
        }

        $appointmentTime = new DateTimeImmutable((string)$message['appointment_at_utc'], new DateTimeZone('UTC'));
        $localTime = $appointmentTime->setTimezone(new DateTimeZone((string)$message['clinic_timezone']));
        $payload = [
            'messaging_product' => 'whatsapp',
            'recipient_type' => 'individual',
            'to' => ltrim((string)$message['phone_e164'], '+'),
            'type' => 'template',
            'template' => [
                'name' => $cfg['whatsapp_template_name'],
                'language' => ['code' => $cfg['whatsapp_template_language']],
                'components' => [[
                    'type' => 'body',
                    'parameters' => [
                        ['type' => 'text', 'text' => $localTime->format('D, j M Y')],
                        ['type' => 'text', 'text' => $localTime->format('g:i A')],
                    ],
                ]],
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
                 SET status = 'sent', whatsapp_message_id = :message_id, sent_at = NOW(), last_error = ''
                 WHERE id = :id AND status = 'sending'"
            );
            $sent->execute([':message_id' => $messageId, ':id' => $message['id']]);
            fwrite(STDOUT, "Sent reminder #{$message['id']}.\n");
            continue;
        }

        $attempts = (int)$message['attempts'] + 1;
        $retryable = $httpStatus === 0 || $httpStatus === 429 || $httpStatus >= 500;
        $status = $retryable && $attempts < 5 ? 'retry' : 'failed';
        $delayMinutes = min(360, 5 * (2 ** max(0, $attempts - 1)));
        $errorMessage = $curlError !== ''
            ? $curlError
            : (is_array($response) ? clean_line($response['error']['message'] ?? 'Meta API request failed.') : 'Meta API request failed.');
        $nextAttemptAt = gmdate('Y-m-d H:i:s', time() + ($delayMinutes * 60));
        $failed = $pdo->prepare(
            'UPDATE clinic_whatsapp_messages
             SET status = :status, next_attempt_at = :next_attempt_at, last_error = :error
             WHERE id = :id AND status = \'sending\''
        );
        $failed->execute([
            ':status' => $status,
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
