<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

const DOCS_WORKSPACE_ID = 'meba-default';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$staff = require_staff_session($method !== 'GET');

try {
    $pdo = get_pdo();

    if ($method === 'GET') {
        $patientId = clean_line($_GET['patientId'] ?? '');
        if ($patientId !== '') {
            $stmt = $pdo->prepare(
                'SELECT id, patient_id, patient_name, doc_type, record_id, doc_code, title, channel, recipient, status, signed_by, stamped, summary, actor_name, actor_role, occurred_on, created_at
                 FROM clinic_electronic_docs
                 WHERE workspace_id = :ws AND patient_id = :pid
                 ORDER BY created_at DESC
                 LIMIT 250'
            );
            $stmt->execute([':ws' => DOCS_WORKSPACE_ID, ':pid' => $patientId]);
        } else {
            $stmt = $pdo->prepare(
                'SELECT id, patient_id, patient_name, doc_type, record_id, doc_code, title, channel, recipient, status, signed_by, stamped, summary, actor_name, actor_role, occurred_on, created_at
                 FROM clinic_electronic_docs
                 WHERE workspace_id = :ws
                 ORDER BY created_at DESC
                 LIMIT 500'
            );
            $stmt->execute([':ws' => DOCS_WORKSPACE_ID]);
        }

        $rows = $stmt->fetchAll();
        $docs = array_map(static function (array $row): array {
            return [
                'id' => (string)$row['id'],
                'patientId' => (string)$row['patient_id'],
                'patientName' => (string)$row['patient_name'],
                'docType' => (string)$row['doc_type'],
                'recordId' => (string)$row['record_id'],
                'docCode' => (string)$row['doc_code'],
                'title' => (string)$row['title'],
                'channel' => (string)$row['channel'],
                'recipient' => (string)$row['recipient'],
                'status' => (string)$row['status'],
                'signedBy' => (string)$row['signed_by'],
                'stamped' => ((int)$row['stamped']) === 1,
                'summary' => (string)$row['summary'],
                'actorName' => (string)$row['actor_name'],
                'actorRole' => (string)$row['actor_role'],
                'date' => (string)$row['occurred_on'],
                'timestamp' => gmdate('c', strtotime((string)$row['created_at']) ?: time()),
            ];
        }, $rows);

        json_response(200, ['ok' => true, 'documents' => $docs]);
    }

    if ($method === 'POST') {
        $body = read_json_body();
        $actorRole = (string)$staff['role'];
        $actorName = (string)$staff['name'];
        $docType = clean_line($body['docType'] ?? '');
        $channel = clean_line($body['channel'] ?? '');
        $status = clean_line($body['status'] ?? '');

        if ($actorName === '' || !in_array($actorRole, ALLOWED_ROLES, true)) {
            json_response(403, ['ok' => false, 'error' => 'Valid clinic operator credentials are required.']);
        }

        if ($docType === '' || $channel === '' || $status === '') {
            json_response(400, ['ok' => false, 'error' => 'Document log requires docType, channel, and status.']);
        }

        $id = clean_line($body['id'] ?? '');
        if ($id === '') {
            $id = sprintf('edoc-%d-%s', (int)(microtime(true) * 1000), bin2hex(random_bytes(3)));
        }

        $occurredOn = clean_line($body['date'] ?? date('Y-m-d'));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $occurredOn)) {
            $occurredOn = date('Y-m-d');
        }

        $entry = [
            'id' => substr($id, 0, 80),
            'patientId' => substr(clean_line($body['patientId'] ?? ''), 0, 80),
            'patientName' => substr(clean_line($body['patientName'] ?? ''), 0, 160),
            'docType' => substr($docType, 0, 40),
            'recordId' => substr(clean_line($body['recordId'] ?? ''), 0, 80),
            'docCode' => substr(clean_line($body['docCode'] ?? ''), 0, 80),
            'title' => substr(clean_line($body['title'] ?? ''), 0, 220),
            'channel' => substr($channel, 0, 40),
            'recipient' => substr(clean_line($body['recipient'] ?? ''), 0, 180),
            'status' => substr($status, 0, 64),
            'signedBy' => substr(clean_line($body['signedBy'] ?? ''), 0, 160),
            'stamped' => !empty($body['stamped']),
            'summary' => (string)($body['summary'] ?? ''),
            'actorName' => substr($actorName, 0, 160),
            'actorRole' => substr($actorRole, 0, 64),
            'date' => $occurredOn,
            'timestamp' => gmdate('c'),
        ];

        $stmt = $pdo->prepare(
            'INSERT INTO clinic_electronic_docs
              (id, workspace_id, patient_id, patient_name, doc_type, record_id, doc_code, title, channel, recipient, status, signed_by, stamped, summary, actor_name, actor_role, occurred_on, created_at)
             VALUES
              (:id, :ws, :pid, :pname, :dtype, :rid, :dcode, :title, :channel, :recipient, :status, :signed_by, :stamped, :summary, :actor_name, :actor_role, :occurred_on, NOW())
             ON DUPLICATE KEY UPDATE
              status = VALUES(status),
              recipient = VALUES(recipient),
              summary = VALUES(summary)'
        );
        $stmt->execute([
            ':id' => $entry['id'],
            ':ws' => DOCS_WORKSPACE_ID,
            ':pid' => $entry['patientId'],
            ':pname' => $entry['patientName'],
            ':dtype' => $entry['docType'],
            ':rid' => $entry['recordId'],
            ':dcode' => $entry['docCode'],
            ':title' => $entry['title'],
            ':channel' => $entry['channel'],
            ':recipient' => $entry['recipient'],
            ':status' => $entry['status'],
            ':signed_by' => $entry['signedBy'],
            ':stamped' => $entry['stamped'] ? 1 : 0,
            ':summary' => $entry['summary'],
            ':actor_name' => $entry['actorName'],
            ':actor_role' => $entry['actorRole'],
            ':occurred_on' => $entry['date'],
        ]);

        json_response(200, ['ok' => true, 'document' => $entry]);
    }

    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
} catch (Throwable $e) {
    json_response(500, ['ok' => false, 'error' => 'Could not access electronic document logs in MySQL.']);
}
