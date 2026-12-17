<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$staff = require_staff_session($method !== 'GET', WRITE_ROLES);

try {
    $pdo = get_pdo();

    if ($method === 'GET') {
        $requests = $pdo->query(
            "SELECT id, appointment_id, patient_phone_e164, patient_name,
                    original_appointment_at_utc, requested_at
             FROM clinic_whatsapp_reschedule_requests
             WHERE status = 'pending'
             ORDER BY requested_at ASC, id ASC
             LIMIT 100"
        )->fetchAll();
        $clinicTimezone = new DateTimeZone(get_app_config()['clinic_timezone']);
        $items = array_map(static function (array $request) use ($clinicTimezone): array {
            $appointmentAt = new DateTimeImmutable(
                (string)$request['original_appointment_at_utc'],
                new DateTimeZone('UTC')
            );
            return [
                'id' => (int)$request['id'],
                'appointmentId' => (string)$request['appointment_id'],
                'patientPhone' => (string)$request['patient_phone_e164'],
                'patientName' => (string)$request['patient_name'],
                'originalAppointmentAt' => $appointmentAt->setTimezone($clinicTimezone)->format('D, j M Y g:i A'),
                'requestedAt' => (string)$request['requested_at'],
            ];
        }, $requests);
        json_response(200, ['ok' => true, 'requests' => $items]);
    }

    if ($method !== 'PATCH') {
        json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }

    $body = read_json_body();
    $requestId = filter_var($body['id'] ?? null, FILTER_VALIDATE_INT);
    if ($requestId === false || $requestId < 1) {
        json_response(400, ['ok' => false, 'error' => 'Provide a valid reschedule request ID.']);
    }

    $update = $pdo->prepare(
        "UPDATE clinic_whatsapp_reschedule_requests
         SET status = 'handled', handled_at = NOW(), handled_by_staff_user_id = :staff_id
         WHERE id = :id AND status = 'pending'"
    );
    $update->execute([
        ':staff_id' => (int)$staff['id'],
        ':id' => $requestId,
    ]);
    if ($update->rowCount() !== 1) {
        json_response(409, ['ok' => false, 'error' => 'This request is no longer pending. Refresh the request list.']);
    }

    json_response(200, ['ok' => true]);
} catch (Throwable $error) {
    error_log('MEBA WhatsApp reschedule request processing failed: ' . $error->getMessage());
    json_response(500, ['ok' => false, 'error' => 'WhatsApp reschedule requests could not be processed.']);
}
