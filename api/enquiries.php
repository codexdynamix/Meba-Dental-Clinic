<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

function resolve_enquiry_id(array $body): string
{
    if (!empty($_GET['id'])) {
        return clean_line($_GET['id']);
    }
    if (!empty($_SERVER['PATH_INFO'])) {
        return clean_line(ltrim((string)$_SERVER['PATH_INFO'], '/'));
    }
    $uriPath = parse_url((string)($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH);
    if (is_string($uriPath) && preg_match('#/api/enquiries(?:\.php)?/([^/]+)$#', $uriPath, $m)) {
        return clean_line(urldecode($m[1]));
    }
    return clean_line($body['id'] ?? '');
}

function format_enquiry_row(array $row): array
{
    return [
        'id' => (string)$row['id'],
        'name' => (string)$row['name'],
        'phone' => (string)$row['phone'],
        'email' => (string)$row['email'],
        'note' => (string)$row['note'],
        'status' => (string)$row['status'],
        'source' => (string)$row['source'],
        'appointmentId' => $row['appointment_id'] !== null ? (string)$row['appointment_id'] : null,
        'createdAt' => gmdate('c', strtotime((string)$row['created_at']) ?: time()),
        'updatedAt' => gmdate('c', strtotime((string)$row['updated_at']) ?: time()),
    ];
}

try {
    $pdo = get_pdo();

    if ($method === 'GET') {
        $stmt = $pdo->query(
            'SELECT id, name, phone, email, note, status, source, appointment_id, created_at, updated_at
             FROM clinic_enquiries
             ORDER BY created_at DESC
             LIMIT 500'
        );
        $rows = $stmt->fetchAll();
        $enquiries = array_map('format_enquiry_row', $rows);
        json_response(200, ['ok' => true, 'enquiries' => $enquiries]);
    }

    if ($method === 'PATCH') {
        $body = read_json_body();
        $id = resolve_enquiry_id($body);
        $actorRole = clean_line($body['actorRole'] ?? 'Practice owner');

        if (!in_array($actorRole, ALLOWED_ROLES, true) || !in_array($actorRole, WRITE_ROLES, true)) {
            json_response(403, [
                'ok' => false,
                'error' => "{$actorRole} access is read-only for website requests.",
            ]);
        }

        if ($id === '') {
            json_response(400, ['ok' => false, 'error' => 'Missing enquiry ID.']);
        }

        $select = $pdo->prepare(
            'SELECT id, name, phone, email, note, status, source, appointment_id, created_at, updated_at
             FROM clinic_enquiries WHERE id = :id LIMIT 1'
        );
        $select->execute([':id' => $id]);
        $existing = $select->fetch();

        if (!$existing) {
            json_response(404, ['ok' => false, 'error' => 'Enquiry not found.']);
        }

        $status = array_key_exists('status', $body) ? clean_line($body['status']) : (string)$existing['status'];
        if (!in_array($status, ALLOWED_ENQUIRY_STATUSES, true)) {
            json_response(400, ['ok' => false, 'error' => 'Invalid enquiry status.']);
        }

        $appointmentId = array_key_exists('appointmentId', $body)
            ? ($body['appointmentId'] !== null && $body['appointmentId'] !== '' ? clean_line($body['appointmentId']) : null)
            : $existing['appointment_id'];

        $update = $pdo->prepare(
            'UPDATE clinic_enquiries
             SET status = :status, appointment_id = :appointment_id, updated_at = NOW()
             WHERE id = :id'
        );
        $update->execute([
            ':status' => $status,
            ':appointment_id' => $appointmentId,
            ':id' => $id,
        ]);

        $select->execute([':id' => $id]);
        $updated = $select->fetch();

        json_response(200, [
            'ok' => true,
            'enquiry' => format_enquiry_row($updated ?: $existing),
        ]);
    }

    if ($method === 'DELETE') {
        $body = read_json_body();
        $id = resolve_enquiry_id($body);
        $actorRole = clean_line($body['actorRole'] ?? ($_SERVER['HTTP_X_ACTOR_ROLE'] ?? 'Practice owner'));

        if (!in_array($actorRole, ALLOWED_ROLES, true) || !in_array($actorRole, WRITE_ROLES, true)) {
            json_response(403, [
                'ok' => false,
                'error' => "{$actorRole} access cannot delete website requests.",
            ]);
        }

        if ($id === '') {
            json_response(400, ['ok' => false, 'error' => 'Missing enquiry ID.']);
        }

        $stmt = $pdo->prepare('DELETE FROM clinic_enquiries WHERE id = :id');
        $stmt->execute([':id' => $id]);

        if ($stmt->rowCount() === 0) {
            json_response(404, ['ok' => false, 'error' => 'Enquiry not found.']);
        }

        json_response(200, ['ok' => true]);
    }

    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
} catch (Throwable $e) {
    json_response(500, ['ok' => false, 'error' => 'Could not access website enquiries in MySQL.']);
}
