<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

const SEND_WORKSPACE_ID = 'meba-default';

if (strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
}

$staff = require_staff_session(true);
$body = read_json_body();
$actorName = (string)$staff['name'];
$actorRole = (string)$staff['role'];
$toEmail = clean_line($body['toEmail'] ?? '');
$subject = clean_line($body['subject'] ?? 'MEBA Dental Clinic — Electronic Document');
$textBody = trim((string)($body['textBody'] ?? ''));
$htmlBody = trim((string)($body['htmlBody'] ?? ''));

if ($actorName === '' || !in_array($actorRole, ALLOWED_ROLES, true)) {
    json_response(403, ['ok' => false, 'error' => 'Valid clinic operator credentials are required.']);
}

if (!filter_var($toEmail, FILTER_VALIDATE_EMAIL) || strlen($toEmail) > 180) {
    json_response(400, ['ok' => false, 'error' => 'Please enter a valid patient email address.']);
}

if ($textBody === '' && $htmlBody === '') {
    json_response(400, ['ok' => false, 'error' => 'Document content is empty.']);
}

$cfg = get_app_config();
$fromEmail = filter_var($cfg['mail_from'], FILTER_VALIDATE_EMAIL) ? $cfg['mail_from'] : 'noreply@meba.dental';
$fromName = clean_line($cfg['mail_from_name'] ?: 'MEBA Dental Clinic');
$replyTo = filter_var($cfg['mail_reply_to'], FILTER_VALIDATE_EMAIL) ? $cfg['mail_reply_to'] : $fromEmail;

$boundary = 'meba_' . bin2hex(random_bytes(12));
$encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
$safeFromName = str_replace(['"', '<', '>'], '', $fromName);

$headers = [
    'MIME-Version: 1.0',
    sprintf('From: "%s" <%s>', $safeFromName, $fromEmail),
    sprintf('Reply-To: %s', $replyTo),
    sprintf('Content-Type: multipart/alternative; boundary="%s"', $boundary),
    'X-Mailer: MEBA-Dental-Backoffice',
];

$plainPart = $textBody !== '' ? $textBody : strip_tags($htmlBody);
$htmlPart = $htmlBody !== '' ? $htmlBody : ('<pre style="font-family:sans-serif;white-space:pre-wrap;">' . htmlspecialchars($textBody, ENT_QUOTES, 'UTF-8') . '</pre>');

$mimeBody = "--{$boundary}\r\n"
    . "Content-Type: text/plain; charset=UTF-8\r\n"
    . "Content-Transfer-Encoding: base64\r\n\r\n"
    . chunk_split(base64_encode($plainPart)) . "\r\n"
    . "--{$boundary}\r\n"
    . "Content-Type: text/html; charset=UTF-8\r\n"
    . "Content-Transfer-Encoding: base64\r\n\r\n"
    . chunk_split(base64_encode($htmlPart)) . "\r\n"
    . "--{$boundary}--\r\n";

$emailed = false;
if (function_exists('mail')) {
    $emailed = @mail($toEmail, $encodedSubject, $mimeBody, implode("\r\n", $headers), '-f' . $fromEmail);
    if (!$emailed) {
        $emailed = @mail($toEmail, $encodedSubject, $mimeBody, implode("\r\n", $headers));
    }
}

$logId = clean_line($body['id'] ?? '');
if ($logId === '') {
    $logId = sprintf('edoc-%d-%s', (int)(microtime(true) * 1000), bin2hex(random_bytes(3)));
}

$occurredOn = clean_line($body['date'] ?? date('Y-m-d'));
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $occurredOn)) {
    $occurredOn = date('Y-m-d');
}

$status = $emailed ? 'Sent via email' : 'Email transport unavailable';
$logEntry = [
    'id' => substr($logId, 0, 80),
    'patientId' => substr(clean_line($body['patientId'] ?? ''), 0, 80),
    'patientName' => substr(clean_line($body['patientName'] ?? ''), 0, 160),
    'docType' => substr(clean_line($body['docType'] ?? 'Document'), 0, 40),
    'recordId' => substr(clean_line($body['recordId'] ?? ''), 0, 80),
    'docCode' => substr(clean_line($body['docCode'] ?? ''), 0, 80),
    'title' => substr(clean_line($body['title'] ?? $subject), 0, 220),
    'channel' => 'Email',
    'recipient' => substr($toEmail, 0, 180),
    'status' => $status,
    'signedBy' => substr(clean_line($body['signedBy'] ?? ''), 0, 160),
    'stamped' => !empty($body['stamped']),
    'summary' => (string)($body['summary'] ?? ''),
    'actorName' => substr($actorName, 0, 160),
    'actorRole' => substr($actorRole, 0, 64),
    'date' => $occurredOn,
    'timestamp' => gmdate('c'),
];

$logged = false;
try {
    $pdo = get_pdo();
    $stmt = $pdo->prepare(
        'INSERT INTO clinic_electronic_docs
          (id, workspace_id, patient_id, patient_name, doc_type, record_id, doc_code, title, channel, recipient, status, signed_by, stamped, summary, actor_name, actor_role, occurred_on, created_at)
         VALUES
          (:id, :ws, :pid, :pname, :dtype, :rid, :dcode, :title, :channel, :recipient, :status, :signed_by, :stamped, :summary, :actor_name, :actor_role, :occurred_on, NOW())'
    );
    $stmt->execute([
        ':id' => $logEntry['id'],
        ':ws' => SEND_WORKSPACE_ID,
        ':pid' => $logEntry['patientId'],
        ':pname' => $logEntry['patientName'],
        ':dtype' => $logEntry['docType'],
        ':rid' => $logEntry['recordId'],
        ':dcode' => $logEntry['docCode'],
        ':title' => $logEntry['title'],
        ':channel' => $logEntry['channel'],
        ':recipient' => $logEntry['recipient'],
        ':status' => $logEntry['status'],
        ':signed_by' => $logEntry['signedBy'],
        ':stamped' => $logEntry['stamped'] ? 1 : 0,
        ':summary' => $logEntry['summary'],
        ':actor_name' => $logEntry['actorName'],
        ':actor_role' => $logEntry['actorRole'],
        ':occurred_on' => $logEntry['date'],
    ]);
    $logged = true;
} catch (Throwable $e) {
    $logged = false;
}

json_response(200, [
    'ok' => true,
    'emailed' => $emailed,
    'logged' => $logged,
    'document' => $logEntry,
    'message' => $emailed
        ? "Electronic {$logEntry['docType']} sent to {$toEmail}."
        : 'Server mail() could not deliver directly here; use the email app link or check Hostinger mail_from settings.',
]);
