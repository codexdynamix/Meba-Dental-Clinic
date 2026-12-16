<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_staff_session(true);

if (strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
}

$body = read_json_body();
$appointments = $body['appointments'] ?? null;
if (!is_array($appointments) || count($appointments) > 250) {
    json_response(400, ['ok' => false, 'error' => 'Provide up to 250 appointment records.']);
}

$cfg = get_app_config();
$timezoneName = $cfg['clinic_timezone'];
try {
    $clinicTimezone = new DateTimeZone($timezoneName);
} catch (Throwable $error) {
    error_log('Invalid configured MEBA clinic timezone: ' . $error->getMessage());
    json_response(500, ['ok' => false, 'error' => 'The clinic timezone is not configured correctly.']);
}

try {
    $pdo = get_pdo();
    $pdo->beginTransaction();
    $upsertAppointment = $pdo->prepare(
        'INSERT INTO clinic_whatsapp_appointments
          (appointment_id, phone_e164, appointment_at_utc, clinic_timezone, status, consent_event_id)
         VALUES
          (:appointment_id, :phone_e164, :appointment_at_utc, :clinic_timezone, :status, :consent_event_id)
         ON DUPLICATE KEY UPDATE
          phone_e164 = VALUES(phone_e164),
          appointment_at_utc = VALUES(appointment_at_utc),
          clinic_timezone = VALUES(clinic_timezone),
          status = VALUES(status),
          consent_event_id = VALUES(consent_event_id)'
    );
    $cancelOldMessages = $pdo->prepare(
        'UPDATE clinic_whatsapp_messages
         SET status = \'cancelled\'
         WHERE appointment_id = :appointment_id
           AND status IN (\'pending\', \'retry\')
           AND (appointment_at_utc <> :appointment_at_utc OR phone_e164 <> :phone_e164 OR :active = 0)'
    );
    $consentQuery = $pdo->prepare(
        'SELECT opted_in FROM clinic_whatsapp_consents WHERE phone_e164 = :phone_e164 LIMIT 1'
    );
    $consentEventQuery = $pdo->prepare(
        'SELECT 1 FROM clinic_whatsapp_consent_events
         WHERE event_id = :event_id AND phone_e164 = :phone_e164 AND action = \'opt_in\' LIMIT 1'
    );
    $enqueue = $pdo->prepare(
        'INSERT IGNORE INTO clinic_whatsapp_messages
          (appointment_id, appointment_at_utc, reminder_offset, phone_e164, status, next_attempt_at)
         VALUES (:appointment_id, :appointment_at_utc, :reminder_offset, :phone_e164, \'pending\', :next_attempt_at)'
    );

    foreach ($appointments as $record) {
        if (!is_array($record)) {
            throw new InvalidArgumentException('Appointment data must be an object.');
        }
        $id = clean_line($record['id'] ?? '');
        $date = clean_line($record['date'] ?? '');
        $time = clean_line($record['time'] ?? '');
        $status = clean_line($record['status'] ?? '');
        if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id)
            || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)
            || !preg_match('/^\d{2}:\d{2}$/', $time)
            || !in_array($status, ['Confirmed', 'Checked in', 'Pending', 'Postponed', 'Cancelled', 'No-show', 'Completed'], true)) {
            throw new InvalidArgumentException('An appointment has invalid ID, date, time, or status.');
        }

        $dateTime = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $date . ' ' . $time, $clinicTimezone);
        $dateErrors = DateTimeImmutable::getLastErrors();
        if (!$dateTime || ($dateErrors !== false && ($dateErrors['warning_count'] || $dateErrors['error_count']))) {
            throw new InvalidArgumentException('An appointment has an invalid local date or time.');
        }

        $appointmentUtc = $dateTime->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
        $phoneInput = clean_line($record['phone'] ?? '');
        $phone = whatsapp_normalize_phone($phoneInput, $cfg['whatsapp_default_country_code']);
        if ($phoneInput !== '' && $phone === null) {
            throw new InvalidArgumentException('A patient phone number is not a valid international number.');
        }
        $consentEventId = clean_line($record['consentEventId'] ?? '');
        if ($consentEventId !== '' && !preg_match('/^[A-Za-z0-9._:-]{8,80}$/', $consentEventId)) {
            throw new InvalidArgumentException('An appointment has an invalid consent event identifier.');
        }
        if ($phone === null || $consentEventId === '') {
            $consentEventId = '';
        } else {
            $consentEventQuery->execute([':event_id' => $consentEventId, ':phone_e164' => $phone]);
            if (!$consentEventQuery->fetchColumn()) {
                $consentEventId = '';
            }
        }

        $upsertAppointment->execute([
            ':appointment_id' => $id,
            ':phone_e164' => $phone,
            ':appointment_at_utc' => $appointmentUtc,
            ':clinic_timezone' => $timezoneName,
            ':status' => $status,
            ':consent_event_id' => $consentEventId !== '' ? $consentEventId : null,
        ]);

        $active = $phone !== null && $status === 'Confirmed';
        $cancelOldMessages->execute([
            ':appointment_id' => $id,
            ':appointment_at_utc' => $appointmentUtc,
            ':phone_e164' => $phone ?? '',
            ':active' => $active ? 1 : 0,
        ]);
        if (!$active) {
            continue;
        }

        $consentQuery->execute([':phone_e164' => $phone]);
        if (!(bool)$consentQuery->fetchColumn()) {
            continue;
        }

        foreach ([24, 2] as $offset) {
            $sendAt = $dateTime->modify("-{$offset} hours")->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
            if ($sendAt <= gmdate('Y-m-d H:i:s')) {
                continue;
            }
            $enqueue->execute([
                ':appointment_id' => $id,
                ':appointment_at_utc' => $appointmentUtc,
                ':reminder_offset' => $offset,
                ':phone_e164' => $phone,
                ':next_attempt_at' => $sendAt,
            ]);
        }
    }

    $pdo->commit();
    json_response(200, ['ok' => true, 'synced' => count($appointments)]);
} catch (InvalidArgumentException $error) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    json_response(400, ['ok' => false, 'error' => $error->getMessage()]);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('MEBA WhatsApp appointment sync failed: ' . $error->getMessage());
    json_response(500, ['ok' => false, 'error' => 'Appointment reminder data could not be synchronized.']);
}
