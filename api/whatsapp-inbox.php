<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/whatsapp-inbox-lib.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$staff = require_staff_session($method !== 'GET');
$staffId = (int)$staff['id'];
$isManager = in_array($staff['role'], WRITE_ROLES, true);

function inbox_access(PDO $pdo, array $staff): array
{
    $query = $pdo->prepare(
        'SELECT role, whatsapp_inbox_enabled
         FROM clinic_staff_users WHERE id = :id AND active = 1 LIMIT 1'
    );
    $query->execute([':id' => (int)$staff['id']]);
    $account = $query->fetch();
    if (!$account) {
        return ['allowed' => false, 'role' => ''];
    }
    return [
        'allowed' => $account['role'] === 'Practice owner' || (bool)$account['whatsapp_inbox_enabled'],
        'role' => (string)$account['role'],
    ];
}

function inbox_conversation(PDO $pdo, int $id, bool $forUpdate = false): array
{
    $sql = $forUpdate
        ? 'SELECT * FROM clinic_whatsapp_conversations WHERE id = :id LIMIT 1 FOR UPDATE'
        : 'SELECT c.*, s.name AS assigned_staff_name
           FROM clinic_whatsapp_conversations c
           LEFT JOIN clinic_staff_users s ON s.id = c.assigned_staff_user_id
           WHERE c.id = :id LIMIT 1';
    $query = $pdo->prepare($sql);
    $query->execute([':id' => $id]);
    $row = $query->fetch();
    if (!$row) {
        json_response(404, ['ok' => false, 'error' => 'That conversation could not be found.']);
    }
    if ($forUpdate && $row['assigned_staff_user_id'] !== null) {
        $assignee = $pdo->prepare('SELECT name FROM clinic_staff_users WHERE id = :id LIMIT 1');
        $assignee->execute([':id' => (int)$row['assigned_staff_user_id']]);
        $row['assigned_staff_name'] = (string)($assignee->fetchColumn() ?: '');
    }
    return $row;
}

function inbox_can_open(array $conversation, int $staffId, bool $isManager): bool
{
    return $isManager
        || (int)($conversation['assigned_staff_user_id'] ?? 0) === $staffId;
}

function inbox_audit(PDO $pdo, int $conversationId, int $staffId, string $event, string $details = ''): void
{
    $query = $pdo->prepare(
        'INSERT INTO clinic_whatsapp_inbox_audit
           (conversation_id, staff_user_id, event_type, details, created_at)
         VALUES (:conversation_id, :staff_id, :event_type, :details, UTC_TIMESTAMP())'
    );
    $query->execute([
        ':conversation_id' => $conversationId,
        ':staff_id' => $staffId,
        ':event_type' => $event,
        ':details' => clinic_whatsapp_inbox_truncate($details, 255),
    ]);
}

function inbox_graph_api_url(array $cfg, string $path): string
{
    $version = preg_match('/^v\d+\.\d+$/', $cfg['whatsapp_graph_api_version'])
        ? $cfg['whatsapp_graph_api_version']
        : 'v24.0';
    return 'https://graph.facebook.com/' . $version . '/' . $path;
}

function inbox_media_upload_rule(string $filename, string $detectedMime): ?array
{
    $extension = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    $rules = [
        'jpg' => ['type' => 'image', 'mime' => 'image/jpeg', 'detected' => ['image/jpeg'], 'max' => 5 * 1024 * 1024],
        'jpeg' => ['type' => 'image', 'mime' => 'image/jpeg', 'detected' => ['image/jpeg'], 'max' => 5 * 1024 * 1024],
        'png' => ['type' => 'image', 'mime' => 'image/png', 'detected' => ['image/png'], 'max' => 5 * 1024 * 1024],
        'webp' => ['type' => 'image', 'mime' => 'image/webp', 'detected' => ['image/webp'], 'max' => 5 * 1024 * 1024],
        'mp4' => ['type' => 'video', 'mime' => 'video/mp4', 'detected' => ['video/mp4'], 'max' => 16 * 1024 * 1024],
        '3gp' => ['type' => 'video', 'mime' => 'video/3gpp', 'detected' => ['video/3gpp'], 'max' => 16 * 1024 * 1024],
        'aac' => ['type' => 'audio', 'mime' => 'audio/aac', 'detected' => ['audio/aac', 'audio/x-aac'], 'max' => 16 * 1024 * 1024],
        'amr' => ['type' => 'audio', 'mime' => 'audio/amr', 'detected' => ['audio/amr', 'audio/x-amr'], 'max' => 16 * 1024 * 1024],
        'mp3' => ['type' => 'audio', 'mime' => 'audio/mpeg', 'detected' => ['audio/mpeg', 'audio/mp3'], 'max' => 16 * 1024 * 1024],
        'm4a' => ['type' => 'audio', 'mime' => 'audio/mp4', 'detected' => ['audio/mp4', 'video/mp4'], 'max' => 16 * 1024 * 1024],
        'ogg' => ['type' => 'audio', 'mime' => 'audio/ogg', 'detected' => ['audio/ogg', 'application/ogg'], 'max' => 16 * 1024 * 1024],
        'txt' => ['type' => 'document', 'mime' => 'text/plain', 'detected' => ['text/plain'], 'max' => 100 * 1024 * 1024],
        'pdf' => ['type' => 'document', 'mime' => 'application/pdf', 'detected' => ['application/pdf'], 'max' => 100 * 1024 * 1024],
        'doc' => ['type' => 'document', 'mime' => 'application/msword', 'detected' => ['application/msword', 'application/x-ole-storage'], 'max' => 100 * 1024 * 1024],
        'docx' => ['type' => 'document', 'mime' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'detected' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'], 'max' => 100 * 1024 * 1024],
        'xls' => ['type' => 'document', 'mime' => 'application/vnd.ms-excel', 'detected' => ['application/vnd.ms-excel', 'application/x-ole-storage'], 'max' => 100 * 1024 * 1024],
        'xlsx' => ['type' => 'document', 'mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'detected' => ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip'], 'max' => 100 * 1024 * 1024],
        'ppt' => ['type' => 'document', 'mime' => 'application/vnd.ms-powerpoint', 'detected' => ['application/vnd.ms-powerpoint', 'application/x-ole-storage'], 'max' => 100 * 1024 * 1024],
        'pptx' => ['type' => 'document', 'mime' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'detected' => ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/zip'], 'max' => 100 * 1024 * 1024],
    ];
    $rule = $rules[$extension] ?? null;
    if (!$rule || !in_array(strtolower($detectedMime), $rule['detected'], true)) {
        return null;
    }
    return $rule + ['extension' => $extension];
}

function inbox_safe_media_name(string $filename): string
{
    $filename = basename(str_replace('\\', '/', clean_line($filename)));
    $filename = preg_replace('/[\x00-\x1F\x7F\/\\\\]/', '_', $filename) ?? '';
    $filename = trim($filename, " .");
    if ($filename === '') {
        return 'whatsapp-attachment';
    }
    return clinic_whatsapp_inbox_truncate($filename, 255);
}

function inbox_media_supported_mime(string $type, string $mimeType): bool
{
    $allowed = [
        'image' => ['image/jpeg', 'image/png', 'image/webp'],
        'sticker' => ['image/webp'],
        'video' => ['video/mp4', 'video/3gpp'],
        'audio' => ['audio/aac', 'audio/amr', 'audio/mpeg', 'audio/mp4', 'audio/ogg'],
        'document' => [
            'text/plain', 'application/pdf', 'application/msword', 'application/vnd.ms-excel',
            'application/vnd.ms-powerpoint',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        ],
    ];
    return in_array(strtolower(trim(explode(';', $mimeType)[0])), $allowed[$type] ?? [], true);
}

function inbox_is_meta_media_url(string $url): bool
{
    $parts = parse_url($url);
    if (!is_array($parts) || strtolower((string)($parts['scheme'] ?? '')) !== 'https'
        || isset($parts['user']) || isset($parts['pass'])
        || (isset($parts['port']) && (int)$parts['port'] !== 443)) {
        return false;
    }
    $host = strtolower((string)($parts['host'] ?? ''));
    foreach (['fbsbx.com', 'fbcdn.net'] as $domain) {
        if ($host === $domain || str_ends_with($host, '.' . $domain)) {
            return true;
        }
    }
    return false;
}

function inbox_post_limit_bytes(): int
{
    $limit = trim((string)ini_get('post_max_size'));
    if ($limit === '' || $limit === '0') {
        return 0;
    }
    $unit = strtolower(substr($limit, -1));
    $value = (float)$limit;
    if ($unit === 'g') {
        $value *= 1024;
    }
    if ($unit === 'g' || $unit === 'm') {
        $value *= 1024;
    }
    if (in_array($unit, ['g', 'm', 'k'], true)) {
        $value *= 1024;
    }
    return (int)$value;
}

function inbox_send_media(PDO $pdo, array $cfg, int $staffId, bool $isManager, int $conversationId, array $body, array $file): void
{
    if (!$cfg['whatsapp_enabled'] || $cfg['whatsapp_access_token'] === '' || $cfg['whatsapp_phone_number_id'] === '') {
        json_response(503, ['ok' => false, 'error' => 'WhatsApp sending is disabled or not fully configured on the server.']);
    }
    if (!function_exists('curl_init') || !class_exists('CURLFile')) {
        json_response(503, ['ok' => false, 'error' => 'The server cannot upload WhatsApp media because cURL file uploads are unavailable.']);
    }
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK
        || !is_string($file['tmp_name'] ?? null) || !is_uploaded_file($file['tmp_name'])) {
        $uploadError = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
        $status = in_array($uploadError, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 413 : 400;
        json_response($status, ['ok' => false, 'error' => $status === 413
            ? 'The selected file exceeds the server upload limit.'
            : 'Choose a valid photo, video, audio file, or document to attach.']);
    }
    $filename = inbox_safe_media_name(is_string($file['name'] ?? null) ? $file['name'] : '');
    $fileSize = (int)($file['size'] ?? 0);
    if ($fileSize < 1) {
        json_response(400, ['ok' => false, 'error' => 'The selected attachment is empty.']);
    }
    if (!function_exists('finfo_open')) {
        json_response(503, ['ok' => false, 'error' => 'The server cannot inspect uploaded media safely.']);
    }
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    if ($finfo === false) {
        json_response(503, ['ok' => false, 'error' => 'The server cannot inspect uploaded media safely.']);
    }
    $detectedMime = finfo_file($finfo, $file['tmp_name']);
    finfo_close($finfo);
    $rule = is_string($detectedMime) ? inbox_media_upload_rule($filename, $detectedMime) : null;
    if (!$rule) {
        json_response(415, ['ok' => false, 'error' => 'This file type is not supported or does not match its extension. Use JPEG, PNG, WebP, MP4, 3GP, AAC, AMR, MP3, M4A, OGG, TXT, PDF, DOC, DOCX, XLS, XLSX, PPT, or PPTX.']);
    }
    if ($fileSize > $rule['max']) {
        json_response(413, ['ok' => false, 'error' => 'This file is larger than WhatsApp allows for its media type.']);
    }
    $caption = $body['caption'] ?? '';
    $captionLength = is_string($caption)
        ? (function_exists('mb_strlen') ? mb_strlen($caption, 'UTF-8') : preg_match_all('/./us', $caption, $unusedMatches))
        : false;
    if (!is_string($caption) || $captionLength === false || $captionLength > 1024
        || preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', $caption)) {
        json_response(400, ['ok' => false, 'error' => 'Attachment captions must be 1,024 characters or fewer.']);
    }
    $caption = trim($caption);
    if ($rule['type'] === 'audio' && $caption !== '') {
        json_response(400, ['ok' => false, 'error' => 'WhatsApp audio attachments cannot include a caption. Clear the message text before sending.']);
    }
    $messageBody = $caption !== '' ? $caption : '[' . ucfirst($rule['type']) . ' attachment]';
    $sha256 = hash_file('sha256', $file['tmp_name']);
    if (!is_string($sha256)) {
        json_response(500, ['ok' => false, 'error' => 'The server could not verify the selected attachment.']);
    }
    if (!$cfg['whatsapp_enabled'] || !$cfg['whatsapp_access_token'] || !$cfg['whatsapp_phone_number_id']) {
        json_response(503, ['ok' => false, 'error' => 'WhatsApp sending is disabled or not fully configured on the server.']);
    }

    $pdo->beginTransaction();
    try {
        $conversation = inbox_conversation($pdo, $conversationId, true);
        if (!inbox_can_open($conversation, $staffId, $isManager)) {
            $pdo->rollBack();
            json_response(403, ['ok' => false, 'error' => 'This conversation is not assigned to your account.']);
        }
        if ($conversation['status'] !== 'open') {
            $pdo->rollBack();
            json_response(409, ['ok' => false, 'error' => 'Reopen this conversation before sending a reply.']);
        }
        $assignedStaffId = (int)($conversation['assigned_staff_user_id'] ?? 0);
        if ($assignedStaffId !== 0 && $assignedStaffId !== $staffId) {
            $pdo->rollBack();
            json_response(403, ['ok' => false, 'error' => 'This conversation is assigned to another staff member. Reassign it before replying.']);
        }
        if (!clinic_whatsapp_inbox_window_is_open((string)($conversation['service_window_expires_at'] ?? ''))) {
            $pdo->rollBack();
            json_response(409, ['ok' => false, 'error' => 'The 24-hour WhatsApp customer-service window has expired. Use an approved template to restart the conversation.']);
        }
        $insert = $pdo->prepare(
            "INSERT INTO clinic_whatsapp_inbox_messages
               (conversation_id, direction, message_type, body, media_mime_type,
                media_filename, media_sha256, status, sender_staff_user_id, created_at)
             VALUES (:conversation_id, 'outbound', :message_type, :body, :mime_type,
                :filename, :sha256, 'sending', :staff_id, UTC_TIMESTAMP())"
        );
        $insert->execute([
            ':conversation_id' => $conversationId,
            ':message_type' => $rule['type'],
            ':body' => $messageBody,
            ':mime_type' => $rule['mime'],
            ':filename' => $filename,
            ':sha256' => $sha256,
            ':staff_id' => $staffId,
        ]);
        $messageId = (int)$pdo->lastInsertId();
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    $upload = curl_init(inbox_graph_api_url($cfg, rawurlencode($cfg['whatsapp_phone_number_id']) . '/media'));
    if ($upload === false) {
        $pdo->prepare("UPDATE clinic_whatsapp_inbox_messages SET status = 'failed', last_error = 'Could not initialize Meta media upload.' WHERE id = :id")
            ->execute([':id' => $messageId]);
        json_response(503, ['ok' => false, 'error' => 'The server could not initialize the WhatsApp media upload.']);
    }
    curl_setopt_array($upload, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => [
            'messaging_product' => 'whatsapp',
            'file' => new CURLFile($file['tmp_name'], $rule['mime'], $filename),
        ],
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $cfg['whatsapp_access_token']],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 120,
    ]);
    $uploadResponse = curl_exec($upload);
    $uploadError = curl_error($upload);
    $uploadStatus = (int)curl_getinfo($upload, CURLINFO_HTTP_CODE);
    curl_close($upload);
    $uploadDecoded = is_string($uploadResponse) ? json_decode($uploadResponse, true) : null;
    $providerMediaId = clean_line($uploadDecoded['id'] ?? '');
    if ($uploadStatus < 200 || $uploadStatus >= 300
        || !preg_match('/^[A-Za-z0-9_-]{1,160}$/', $providerMediaId)) {
        $providerError = clean_line($uploadDecoded['error']['message'] ?? $uploadError);
        error_log('MEBA WhatsApp media upload failed: ' . clinic_whatsapp_inbox_truncate($providerError, 200));
        $pdo->prepare("UPDATE clinic_whatsapp_inbox_messages SET status = 'failed', last_error = 'WhatsApp media upload failed.' WHERE id = :id")
            ->execute([':id' => $messageId]);
        json_response(502, ['ok' => false, 'error' => 'WhatsApp could not upload this attachment. Check its type and size, then try again.']);
    }

    $pdo->prepare(
        'UPDATE clinic_whatsapp_inbox_messages SET media_id = :media_id WHERE id = :id'
    )->execute([':media_id' => $providerMediaId, ':id' => $messageId]);
    $media = ['id' => $providerMediaId];
    if ($caption !== '' && in_array($rule['type'], ['image', 'video', 'document'], true)) {
        $media['caption'] = $caption;
    }
    if ($rule['type'] === 'document') {
        $media['filename'] = $filename;
    }
    $payload = [
        'messaging_product' => 'whatsapp',
        'recipient_type' => 'individual',
        'to' => ltrim((string)$conversation['phone_e164'], '+'),
        'type' => $rule['type'],
        $rule['type'] => $media,
    ];
    $send = curl_init(inbox_graph_api_url($cfg, rawurlencode($cfg['whatsapp_phone_number_id']) . '/messages'));
    if ($send === false) {
        $pdo->prepare("UPDATE clinic_whatsapp_inbox_messages SET status = 'failed', last_error = 'Could not initialize Meta message request.' WHERE id = :id")
            ->execute([':id' => $messageId]);
        json_response(503, ['ok' => false, 'error' => 'The server could not initialize the WhatsApp message request.']);
    }
    curl_setopt_array($send, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        CURLOPT_HTTPHEADER => [
            'Authorization: Bearer ' . $cfg['whatsapp_access_token'],
            'Content-Type: application/json',
        ],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 30,
    ]);
    $sendResponse = curl_exec($send);
    $sendError = curl_error($send);
    $sendStatus = (int)curl_getinfo($send, CURLINFO_HTTP_CODE);
    curl_close($send);
    $sendDecoded = is_string($sendResponse) ? json_decode($sendResponse, true) : null;
    $providerMessageId = clean_line($sendDecoded['messages'][0]['id'] ?? '');
    if ($sendStatus < 200 || $sendStatus >= 300
        || !preg_match('/^[A-Za-z0-9_-]{1,160}$/', $providerMessageId)) {
        $uncertain = $sendResponse === false || $sendError !== '' || $sendStatus >= 500
            || ($sendStatus >= 200 && $sendStatus < 300);
        $state = $uncertain ? 'unknown' : 'failed';
        $providerError = clean_line($sendDecoded['error']['message'] ?? $sendError);
        error_log('MEBA WhatsApp media message was not confirmed: ' . clinic_whatsapp_inbox_truncate($providerError, 200));
        $pdo->prepare('UPDATE clinic_whatsapp_inbox_messages SET status = :status, last_error = :error WHERE id = :id')
            ->execute([
                ':status' => $state,
                ':error' => $uncertain ? 'Delivery status could not be confirmed.' : 'WhatsApp rejected the media message.',
                ':id' => $messageId,
            ]);
        json_response(502, ['ok' => false, 'error' => $uncertain
            ? 'Media delivery status is uncertain. Refresh the conversation before trying again.'
            : 'WhatsApp rejected this media message. Check the file and conversation before trying again.']);
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare(
            "UPDATE clinic_whatsapp_inbox_messages
             SET whatsapp_message_id = :provider_id,
                 status = CASE WHEN status IN ('delivered', 'read', 'failed') THEN status ELSE 'sent' END
             WHERE id = :id"
        )->execute([':provider_id' => $providerMessageId, ':id' => $messageId]);
        $pdo->prepare(
            'UPDATE clinic_whatsapp_conversations
             SET last_message_at = UTC_TIMESTAMP(), last_message_preview = :preview
             WHERE id = :id'
        )->execute([
            ':preview' => clinic_whatsapp_inbox_truncate($messageBody, 500),
            ':id' => $conversationId,
        ]);
        inbox_audit($pdo, $conversationId, $staffId, 'media_replied', $rule['type'] . ' attachment');
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('MEBA WhatsApp media was accepted but could not be recorded: ' . $error->getMessage());
        json_response(500, ['ok' => false, 'error' => 'WhatsApp accepted the attachment, but the inbox could not record it. Refresh before sending again.']);
    }
    json_response(200, ['ok' => true]);
}

function inbox_serve_media(PDO $pdo, array $cfg, array $staff, bool $isManager, int $messageId): void
{
    if ($messageId < 1) {
        json_response(400, ['ok' => false, 'error' => 'Choose a valid media attachment.']);
    }
    $query = $pdo->prepare(
        'SELECT m.id, m.conversation_id, m.message_type, m.media_id, m.media_mime_type,
                m.media_filename, c.assigned_staff_user_id
         FROM clinic_whatsapp_inbox_messages m
         JOIN clinic_whatsapp_conversations c ON c.id = m.conversation_id
         WHERE m.id = :id
         LIMIT 1'
    );
    $query->execute([':id' => $messageId]);
    $message = $query->fetch();
    if (!$message || !inbox_can_open($message, (int)$staff['id'], $isManager)) {
        json_response(404, ['ok' => false, 'error' => 'That media attachment could not be found.']);
    }
    $mediaId = (string)($message['media_id'] ?? '');
    if ($mediaId === '') {
        json_response(410, ['ok' => false, 'error' => 'WhatsApp no longer makes this attachment available.']);
    }
    if ($cfg['whatsapp_access_token'] === '' || $cfg['whatsapp_phone_number_id'] === '' || !function_exists('curl_init')) {
        json_response(503, ['ok' => false, 'error' => 'WhatsApp media is not available because the server connection is not configured.']);
    }
    $metadataUrl = inbox_graph_api_url($cfg, rawurlencode($mediaId))
        . '?phone_number_id=' . rawurlencode($cfg['whatsapp_phone_number_id']);
    $metadataRequest = curl_init($metadataUrl);
    if ($metadataRequest === false) {
        json_response(503, ['ok' => false, 'error' => 'The server could not initialize the media request.']);
    }
    curl_setopt_array($metadataRequest, [
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $cfg['whatsapp_access_token']],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 20,
    ]);
    $metadataResponse = curl_exec($metadataRequest);
    $metadataStatus = (int)curl_getinfo($metadataRequest, CURLINFO_HTTP_CODE);
    curl_close($metadataRequest);
    $metadata = is_string($metadataResponse) ? json_decode($metadataResponse, true) : null;
    $mediaUrl = is_array($metadata) && is_string($metadata['url'] ?? null) ? $metadata['url'] : '';
    if ($metadataStatus < 200 || $metadataStatus >= 300 || !inbox_is_meta_media_url($mediaUrl)) {
        json_response($metadataStatus === 404 ? 410 : 502, ['ok' => false, 'error' => $metadataStatus === 404
            ? 'WhatsApp no longer makes this attachment available.'
            : 'The attachment could not be retrieved from WhatsApp.']);
    }

    $temporaryPath = tempnam(sys_get_temp_dir(), 'meba-wa-');
    if ($temporaryPath === false) {
        json_response(503, ['ok' => false, 'error' => 'The server could not prepare the media download.']);
    }
    $output = fopen($temporaryPath, 'wb');
    if ($output === false) {
        unlink($temporaryPath);
        json_response(503, ['ok' => false, 'error' => 'The server could not prepare the media download.']);
    }
    $download = curl_init($mediaUrl);
    if ($download === false) {
        fclose($output);
        unlink($temporaryPath);
        json_response(503, ['ok' => false, 'error' => 'The server could not initialize the media download.']);
    }
    $downloadSize = 0;
    $sizeExceeded = false;
    curl_setopt_array($download, [
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $cfg['whatsapp_access_token']],
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 3,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 60,
        CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use ($output, &$downloadSize, &$sizeExceeded): int {
            $length = strlen($chunk);
            if ($downloadSize + $length > 100 * 1024 * 1024) {
                $sizeExceeded = true;
                return 0;
            }
            $written = fwrite($output, $chunk);
            if ($written !== $length) {
                return 0;
            }
            $downloadSize += $written;
            return $written;
        },
    ]);
    $downloadResult = curl_exec($download);
    $downloadError = curl_error($download);
    $downloadStatus = (int)curl_getinfo($download, CURLINFO_HTTP_CODE);
    $finalUrl = (string)curl_getinfo($download, CURLINFO_EFFECTIVE_URL);
    curl_close($download);
    fclose($output);
    if ($downloadResult === false || $downloadStatus < 200 || $downloadStatus >= 300
        || !inbox_is_meta_media_url($finalUrl) || $sizeExceeded) {
        if (!unlink($temporaryPath)) {
            error_log('MEBA WhatsApp temporary media file could not be removed.');
        }
        if ($sizeExceeded) {
            json_response(413, ['ok' => false, 'error' => 'This attachment is larger than the supported download limit.']);
        }
        if ($downloadStatus === 404) {
            json_response(410, ['ok' => false, 'error' => 'WhatsApp no longer makes this attachment available.']);
        }
        error_log('MEBA WhatsApp media download failed: ' . clinic_whatsapp_inbox_truncate($downloadError, 200));
        json_response(502, ['ok' => false, 'error' => 'The attachment could not be downloaded from WhatsApp.']);
    }

    $type = (string)$message['message_type'];
    $mimeType = clean_line((string)($metadata['mime_type'] ?? ''));
    if (!inbox_media_supported_mime($type, $mimeType)) {
        $mimeType = clean_line((string)$message['media_mime_type']);
    }
    $safeMimeType = inbox_media_supported_mime($type, $mimeType) ? $mimeType : 'application/octet-stream';
    $inline = in_array($type, ['image', 'sticker', 'video', 'audio'], true)
        && $safeMimeType !== 'application/octet-stream';
    $filename = inbox_safe_media_name((string)$message['media_filename']);
    $disposition = $inline ? 'inline' : 'attachment';
    header('Content-Type: ' . $safeMimeType);
    header('Content-Length: ' . (string)$downloadSize);
    header('Content-Disposition: ' . $disposition . '; filename="whatsapp-attachment"; filename*=UTF-8\'\'' . rawurlencode($filename));
    header('Cache-Control: private, max-age=300');
    header('X-Content-Type-Options: nosniff');
    readfile($temporaryPath);
    if (!unlink($temporaryPath)) {
        error_log('MEBA WhatsApp temporary media file could not be removed.');
    }
    exit;
}

function inbox_send_booking_confirmation(PDO $pdo, array $cfg, int $staffId, string $appointmentId): void
{
    $definition = clinic_whatsapp_inbox_template_definitions($cfg)['booking_confirmation'];
    if ($definition['name'] === '') {
        json_response(503, ['ok' => false, 'error' => 'The booking-confirmation template is not configured.']);
    }
    if (!$cfg['whatsapp_enabled'] || $cfg['whatsapp_access_token'] === '' || $cfg['whatsapp_phone_number_id'] === '') {
        json_response(503, ['ok' => false, 'error' => 'WhatsApp sending is disabled or not fully configured on the server.']);
    }
    if (!function_exists('curl_init')) {
        json_response(503, ['ok' => false, 'error' => 'The server cannot send WhatsApp messages because cURL is unavailable.']);
    }

    $idempotencyKey = 'booking_confirmation:' . $appointmentId;
    $pdo->beginTransaction();
    try {
        $appointmentQuery = $pdo->prepare(
            'SELECT appointment_id, phone_e164, patient_name, appointment_at_utc,
                    clinic_timezone, status, consent_event_id
             FROM clinic_whatsapp_appointments
             WHERE appointment_id = :appointment_id
             LIMIT 1 FOR UPDATE'
        );
        $appointmentQuery->execute([':appointment_id' => $appointmentId]);
        $appointment = $appointmentQuery->fetch();
        if (!$appointment) {
            $pdo->rollBack();
            json_response(404, ['ok' => false, 'error' => 'That appointment is not synced to the server. Sync and verify the schedule first.']);
        }

        $consentQuery = $pdo->prepare(
            'SELECT opted_in, consent_event_id
             FROM clinic_whatsapp_consents
             WHERE phone_e164 = :phone
             LIMIT 1 FOR UPDATE'
        );
        $consentQuery->execute([':phone' => (string)$appointment['phone_e164']]);
        $consent = $consentQuery->fetch();
        $consentEventIsValid = false;
        if ($consent && (string)$appointment['consent_event_id'] !== '') {
            $eventQuery = $pdo->prepare(
                'SELECT 1 FROM clinic_whatsapp_consent_events
                 WHERE event_id = :event_id AND phone_e164 = :phone AND action = :action
                 LIMIT 1'
            );
            $eventQuery->execute([
                ':event_id' => (string)$appointment['consent_event_id'],
                ':phone' => (string)$appointment['phone_e164'],
                ':action' => 'opt_in',
            ]);
            $consentEventIsValid = (bool)$eventQuery->fetchColumn();
        }
        if (!$consent || !clinic_whatsapp_booking_confirmation_is_eligible(
            $appointment,
            $consent,
            $consentEventIsValid
        )) {
            $pdo->rollBack();
            json_response(409, ['ok' => false, 'error' => 'This appointment does not have a confirmed future booking and matching active WhatsApp opt-in. No message was sent.']);
        }

        $alreadyAttempted = $pdo->prepare(
            'SELECT id FROM clinic_whatsapp_inbox_messages
             WHERE idempotency_key = :idempotency_key
             LIMIT 1 FOR UPDATE'
        );
        $alreadyAttempted->execute([':idempotency_key' => $idempotencyKey]);
        if ($alreadyAttempted->fetchColumn()) {
            $pdo->rollBack();
            json_response(409, ['ok' => false, 'error' => 'A booking-confirmation attempt is already recorded for this appointment. Check its inbox and delivery status; it cannot be retried.']);
        }

        $timezone = new DateTimeZone((string)$appointment['clinic_timezone']);
        $localTime = (new DateTimeImmutable((string)$appointment['appointment_at_utc'], new DateTimeZone('UTC')))
            ->setTimezone($timezone);
        $parameters = [$localTime->format('D, j M Y'), $localTime->format('g:i A')];
        $templatePayload = clinic_whatsapp_inbox_template_payload(
            (string)$appointment['phone_e164'],
            'booking_confirmation',
            (string)$definition['name'],
            (string)$cfg['whatsapp_template_language'],
            $parameters
        );
        $encodedPayload = json_encode($templatePayload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $messageText = clinic_whatsapp_inbox_template_preview('booking_confirmation', $parameters);

        $conversationInsert = $pdo->prepare(
            "INSERT INTO clinic_whatsapp_conversations
               (phone_e164, contact_name, status, assigned_staff_user_id, human_handling,
                intent, last_message_at, last_message_preview)
             VALUES (:phone, :contact_name, 'open', NULL, 1, '', UTC_TIMESTAMP(), :preview)
             ON DUPLICATE KEY UPDATE
               contact_name = IF(contact_name = '', VALUES(contact_name), contact_name)"
        );
        $conversationInsert->execute([
            ':phone' => (string)$appointment['phone_e164'],
            ':contact_name' => (string)$appointment['patient_name'],
            ':preview' => clinic_whatsapp_inbox_truncate($messageText, 500),
        ]);
        $conversationQuery = $pdo->prepare(
            'SELECT id FROM clinic_whatsapp_conversations
             WHERE phone_e164 = :phone
             LIMIT 1 FOR UPDATE'
        );
        $conversationQuery->execute([':phone' => (string)$appointment['phone_e164']]);
        $conversationId = (int)$conversationQuery->fetchColumn();
        if ($conversationId < 1) {
            throw new RuntimeException('Could not create an outbound WhatsApp conversation.');
        }

        $insertMessage = $pdo->prepare(
            "INSERT INTO clinic_whatsapp_inbox_messages
               (conversation_id, appointment_id, template_key, idempotency_key,
                direction, message_type, body, status, sender_staff_user_id, created_at)
             VALUES
               (:conversation_id, :appointment_id, 'booking_confirmation', :idempotency_key,
                'outbound', 'template', :body, 'sending', :staff_id, UTC_TIMESTAMP())"
        );
        $insertMessage->execute([
            ':conversation_id' => $conversationId,
            ':appointment_id' => $appointmentId,
            ':idempotency_key' => $idempotencyKey,
            ':body' => $messageText,
            ':staff_id' => $staffId,
        ]);
        $messageId = (int)$pdo->lastInsertId();
        $pdo->prepare(
            'UPDATE clinic_whatsapp_conversations
             SET last_message_at = UTC_TIMESTAMP(), last_message_preview = :preview
             WHERE id = :id'
        )->execute([
            ':preview' => clinic_whatsapp_inbox_truncate($messageText, 500),
            ':id' => $conversationId,
        ]);
        inbox_audit($pdo, $conversationId, $staffId, 'template_attempted', 'booking_confirmation for ' . $appointmentId);
        $pdo->commit();
    } catch (PDOException $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if (($error->errorInfo[1] ?? null) === 1062) {
            json_response(409, ['ok' => false, 'error' => 'A booking-confirmation attempt is already recorded for this appointment. Check its inbox and delivery status; it cannot be retried.']);
        }
        throw $error;
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    $version = preg_match('/^v\d+\.\d+$/', $cfg['whatsapp_graph_api_version'])
        ? $cfg['whatsapp_graph_api_version']
        : 'v24.0';
    $url = 'https://graph.facebook.com/' . $version . '/' . rawurlencode($cfg['whatsapp_phone_number_id']) . '/messages';
    $curl = curl_init($url);
    if ($curl === false) {
        $pdo->prepare(
            "UPDATE clinic_whatsapp_inbox_messages
             SET status = 'failed', last_error = 'Could not initialize Meta API request.'
             WHERE id = :id"
        )->execute([':id' => $messageId]);
        json_response(503, ['ok' => false, 'error' => 'The server could not initialize the Meta API request. This one-time attempt is recorded.']);
    }
    curl_setopt_array($curl, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $encodedPayload,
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
    $decoded = is_string($responseBody) ? json_decode($responseBody, true) : null;
    $providerMessageId = clean_line($decoded['messages'][0]['id'] ?? '');
    if ($httpStatus < 200 || $httpStatus >= 300 || $providerMessageId === '') {
        $deliveryUncertain = $responseBody === false
            || $curlError !== ''
            || ($httpStatus >= 200 && $httpStatus < 300);
        $status = $deliveryUncertain ? 'unknown' : 'failed';
        $lastError = $deliveryUncertain
            ? 'Delivery status could not be confirmed.'
            : 'Meta rejected the template (HTTP ' . $httpStatus . ').';
        error_log('MEBA WhatsApp booking confirmation was not confirmed; HTTP status ' . $httpStatus . '.');
        $pdo->prepare(
            'UPDATE clinic_whatsapp_inbox_messages
             SET status = :status, last_error = :error
             WHERE id = :id'
        )->execute([
            ':status' => $status,
            ':error' => $lastError,
            ':id' => $messageId,
        ]);
        json_response(502, [
            'ok' => false,
            'error' => $deliveryUncertain
                ? 'Meta delivery status is uncertain. Check the inbox and provider status; this appointment cannot be retried.'
                : 'Meta rejected the template. This one-time attempt is recorded and cannot be retried.',
        ]);
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare(
            "UPDATE clinic_whatsapp_inbox_messages
             SET whatsapp_message_id = :provider_id,
                 status = CASE WHEN status IN ('delivered', 'read', 'failed') THEN status ELSE 'sent' END
             WHERE id = :id"
        )->execute([':provider_id' => $providerMessageId, ':id' => $messageId]);
        inbox_audit($pdo, $conversationId, $staffId, 'template_replied', 'booking_confirmation for ' . $appointmentId);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('MEBA WhatsApp booking confirmation was accepted but could not be recorded: ' . $error->getMessage());
        json_response(500, [
            'ok' => false,
            'accepted' => true,
            'messageId' => $providerMessageId,
            'error' => 'Meta accepted the template, but the inbox could not record its status. Refresh before sending again.',
        ]);
    }
    json_response(200, ['ok' => true, 'messageId' => $providerMessageId]);
}

try {
    $pdo = get_pdo();
    $cfg = get_app_config();
    $access = inbox_access($pdo, $staff);
    if (!$access['allowed']) {
        json_response(403, ['ok' => false, 'error' => 'The Practice owner has not enabled your WhatsApp inbox access.']);
    }
    $staff['role'] = $access['role'];
    $isManager = in_array($staff['role'], WRITE_ROLES, true);

    if ($method === 'GET') {
        if (array_key_exists('mediaMessageId', $_GET)) {
            $mediaMessageId = filter_var($_GET['mediaMessageId'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($mediaMessageId === false || $mediaMessageId === null) {
                json_response(400, ['ok' => false, 'error' => 'Choose a valid media attachment.']);
            }
            inbox_serve_media($pdo, $cfg, $staff, $isManager, (int)$mediaMessageId);
        }
        $selectedId = filter_var($_GET['conversationId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        $list = $pdo->prepare(
            'SELECT c.id, c.phone_e164, c.contact_name, c.status, c.assigned_staff_user_id,
                    c.human_handling, c.intent, c.service_window_expires_at, c.last_message_at,
                    c.last_message_preview, s.name AS assigned_staff_name,
                    (SELECT CASE WHEN COUNT(DISTINCT TRIM(a.patient_name)) = 1
                                 THEN MAX(TRIM(a.patient_name))
                                 ELSE \'\'
                            END
                     FROM clinic_whatsapp_appointments a
                     WHERE a.phone_e164 = c.phone_e164 AND TRIM(a.patient_name) <> \'\'
                    ) AS appointment_patient_name
             FROM clinic_whatsapp_conversations c
             LEFT JOIN clinic_staff_users s ON s.id = c.assigned_staff_user_id
             WHERE (:is_manager = 1 OR c.assigned_staff_user_id = :staff_id)
             ORDER BY c.last_message_at DESC, c.id DESC
             LIMIT 200'
        );
        $list->execute([
            ':is_manager' => $isManager ? 1 : 0,
            ':staff_id' => $staffId,
        ]);
        $conversations = array_map(static function (array $row): array {
            return [
                'id' => (int)$row['id'],
                'phone' => (string)$row['phone_e164'],
                'contactName' => clinic_whatsapp_inbox_patient_name(
                    (string)($row['appointment_patient_name'] ?? ''),
                    (string)$row['contact_name'],
                    (string)$row['phone_e164']
                ),
                'status' => (string)$row['status'],
                'assignedStaffId' => $row['assigned_staff_user_id'] === null ? null : (int)$row['assigned_staff_user_id'],
                'assignedStaffName' => (string)($row['assigned_staff_name'] ?? ''),
                'humanHandling' => (bool)$row['human_handling'],
                'intent' => (string)$row['intent'],
                'serviceWindowExpiresAt' => $row['service_window_expires_at']
                    ? gmdate('c', strtotime((string)$row['service_window_expires_at'] . ' UTC') ?: time())
                    : null,
                'lastMessageAt' => gmdate('c', strtotime((string)$row['last_message_at'] . ' UTC') ?: time()),
                'lastMessagePreview' => (string)$row['last_message_preview'],
            ];
        }, $list->fetchAll());

        $messages = [];
        $selectedConversation = null;
        if ($selectedId !== false && $selectedId !== null) {
            $conversation = inbox_conversation($pdo, (int)$selectedId);
            if (!inbox_can_open($conversation, $staffId, $isManager)) {
                json_response(403, ['ok' => false, 'error' => 'This conversation is not assigned to your account.']);
            }
            $selectedConversation = $conversation;
            $query = $pdo->prepare(
                'SELECT id, direction, message_type, body, status, last_error,
                        media_id, media_mime_type, media_filename,
                        sender_staff_user_id, created_at
                 FROM (
                   SELECT id, direction, message_type, body, status, last_error,
                          media_id, media_mime_type, media_filename,
                          sender_staff_user_id, created_at
                   FROM clinic_whatsapp_inbox_messages
                   WHERE conversation_id = :conversation_id AND hidden_in_inbox = 0
                   ORDER BY created_at DESC, id DESC
                   LIMIT 500
                 ) AS recent_messages
                 ORDER BY created_at ASC, id ASC'
            );
            $query->execute([':conversation_id' => (int)$selectedId]);
            $messages = array_map(static function (array $row): array {
                return [
                    'id' => (int)$row['id'],
                    'direction' => (string)$row['direction'],
                    'type' => (string)$row['message_type'],
                    'body' => (string)$row['body'],
                    'status' => (string)$row['status'],
                    'error' => (string)$row['last_error'],
                    'mediaAvailable' => (string)($row['media_id'] ?? '') !== '',
                    'mimeType' => (string)$row['media_mime_type'],
                    'filename' => (string)$row['media_filename'],
                    'senderStaffId' => $row['sender_staff_user_id'] === null ? null : (int)$row['sender_staff_user_id'],
                    'createdAt' => gmdate('c', strtotime((string)$row['created_at'] . ' UTC') ?: time()),
                ];
            }, $query->fetchAll());
        }

        $eligibleStaff = [];
        if ($isManager) {
            $query = $pdo->query(
                "SELECT id, name, role FROM clinic_staff_users
                 WHERE active = 1 AND (whatsapp_inbox_enabled = 1 OR role = 'Practice owner')
                 ORDER BY name"
            );
            $eligibleStaff = array_map(static function (array $row): array {
                return ['id' => (int)$row['id'], 'name' => (string)$row['name'], 'role' => (string)$row['role']];
            }, $query->fetchAll());
        }
        $templateDefinitions = clinic_whatsapp_inbox_template_definitions($cfg);
        $templateAvailability = [];
        foreach ($templateDefinitions as $key => $definition) {
            $templateAvailability[$key] = $definition['name'] !== '';
        }
        $configurationStatus = clinic_whatsapp_inbox_configuration_status($cfg);
        $patientOptedIn = false;
        $appointments = [];
        if ($selectedConversation) {
            $consent = $pdo->prepare(
                'SELECT opted_in FROM clinic_whatsapp_consents WHERE phone_e164 = :phone LIMIT 1'
            );
            $consent->execute([':phone' => $selectedConversation['phone_e164']]);
            $patientOptedIn = (bool)$consent->fetchColumn();
            $query = $pdo->prepare(
                'SELECT appointment_id, appointment_at_utc, clinic_timezone, status
                 FROM clinic_whatsapp_appointments
                 WHERE phone_e164 = :phone
                 ORDER BY appointment_at_utc DESC
                 LIMIT 50'
            );
            $query->execute([':phone' => $selectedConversation['phone_e164']]);
            foreach ($query->fetchAll() as $appointment) {
                $utcTime = new DateTimeImmutable((string)$appointment['appointment_at_utc'], new DateTimeZone('UTC'));
                $localTime = $utcTime->setTimezone(new DateTimeZone((string)$appointment['clinic_timezone']));
                $appointments[] = [
                    'id' => (string)$appointment['appointment_id'],
                    'status' => (string)$appointment['status'],
                    'date' => $localTime->format('Y-m-d'),
                    'time' => $localTime->format('H:i'),
                    'label' => $localTime->format('D, j M Y g:i A') . ' · ' . (string)$appointment['status'],
                ];
            }
        }
        json_response(200, [
            'ok' => true,
            'conversations' => $conversations,
            'messages' => $messages,
            'staff' => $eligibleStaff,
            'canManageAssignments' => $isManager,
            'templateAvailability' => $templateAvailability,
            'patientOptedIn' => $patientOptedIn,
            'appointments' => $appointments,
            'sendingEnabled' => $configurationStatus['whatsappEnabled']
                && $configurationStatus['accessTokenConfigured']
                && $configurationStatus['phoneNumberIdConfigured']
                && $configurationStatus['curlAvailable'],
            'configurationStatus' => $isManager ? $configurationStatus : null,
        ]);
    }

    if ($method !== 'POST') {
        json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }
    $contentType = strtolower((string)($_SERVER['CONTENT_TYPE'] ?? ''));
    $isMultipart = str_starts_with($contentType, 'multipart/form-data');
    $contentLength = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    $postLimit = inbox_post_limit_bytes();
    if ($isMultipart && $contentLength > 0 && $postLimit > 0 && $contentLength > $postLimit) {
        json_response(413, ['ok' => false, 'error' => 'The selected file exceeds the server upload limit.']);
    }
    $body = $isMultipart ? $_POST : read_json_body();
    $action = is_string($body['action'] ?? null) ? clean_line($body['action']) : '';
    if ($action === 'send_booking_confirmation') {
        if (!$isManager) {
            json_response(403, ['ok' => false, 'error' => 'Only the owner or front desk can send a booking confirmation.']);
        }
        if (($body['scheduleConfirmed'] ?? false) !== true) {
            json_response(400, ['ok' => false, 'error' => 'Confirm that staff verified this booking before sending.']);
        }
        $appointmentId = is_string($body['appointmentId'] ?? null) ? clean_line($body['appointmentId']) : '';
        if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $appointmentId)) {
            json_response(400, ['ok' => false, 'error' => 'Choose a valid synced appointment.']);
        }
        inbox_send_booking_confirmation($pdo, $cfg, $staffId, $appointmentId);
    }

    $conversationId = filter_var($body['conversationId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($conversationId === false || $conversationId === null) {
        json_response(400, ['ok' => false, 'error' => 'Choose a valid conversation.']);
    }

    if ($action === 'send_media') {
        if (!$isMultipart || !isset($_FILES['media']) || !is_array($_FILES['media'])) {
            json_response(400, ['ok' => false, 'error' => 'Choose an attachment to send.']);
        }
        inbox_send_media($pdo, $cfg, $staffId, $isManager, (int)$conversationId, $body, $_FILES['media']);
    }

    if ($action === 'delete_for_me') {
        $messageIds = clinic_whatsapp_inbox_message_ids($body['messageIds'] ?? null);
        if ($messageIds === null) {
            json_response(400, ['ok' => false, 'error' => 'Select between 1 and 50 valid messages.']);
        }
        $pdo->beginTransaction();
        try {
            $conversation = inbox_conversation($pdo, (int)$conversationId, true);
            if (!inbox_can_open($conversation, $staffId, $isManager)) {
                $pdo->rollBack();
                json_response(403, ['ok' => false, 'error' => 'This conversation is not assigned to your account.']);
            }
            $placeholders = implode(',', array_fill(0, count($messageIds), '?'));
            $query = $pdo->prepare(
                "SELECT id FROM clinic_whatsapp_inbox_messages
                 WHERE conversation_id = ? AND hidden_in_inbox = 0 AND id IN ({$placeholders})
                 FOR UPDATE"
            );
            $query->execute(array_merge([(int)$conversationId], $messageIds));
            $foundIds = array_map('intval', $query->fetchAll(PDO::FETCH_COLUMN));
            sort($foundIds);
            $expectedIds = $messageIds;
            sort($expectedIds);
            if ($foundIds !== $expectedIds) {
                $pdo->rollBack();
                json_response(404, ['ok' => false, 'error' => 'One or more selected messages are unavailable in this conversation.']);
            }
            $update = $pdo->prepare(
                "UPDATE clinic_whatsapp_inbox_messages
                 SET hidden_in_inbox = 1
                 WHERE conversation_id = ? AND id IN ({$placeholders})"
            );
            $update->execute(array_merge([(int)$conversationId], $messageIds));
            $latestVisible = $pdo->prepare(
                'SELECT body FROM clinic_whatsapp_inbox_messages
                 WHERE conversation_id = :conversation_id AND hidden_in_inbox = 0
                 ORDER BY created_at DESC, id DESC LIMIT 1'
            );
            $latestVisible->execute([':conversation_id' => (int)$conversationId]);
            $preview = $latestVisible->fetchColumn();
            $pdo->prepare(
                'UPDATE clinic_whatsapp_conversations SET last_message_preview = :preview WHERE id = :id'
            )->execute([
                ':preview' => $preview === false ? 'No visible messages' : clinic_whatsapp_inbox_truncate((string)$preview, 500),
                ':id' => (int)$conversationId,
            ]);
            inbox_audit($pdo, (int)$conversationId, $staffId, 'messages_hidden', count($messageIds) . ' message(s) hidden from the clinic inbox.');
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $error;
        }
        json_response(200, ['ok' => true]);
    }

    if ($action === 'assign') {
        if (!$isManager) {
            json_response(403, ['ok' => false, 'error' => 'Only the owner or front desk can assign conversations.']);
        }
        $assignedValue = $body['assignedStaffId'] ?? null;
        $assignedStaffId = $assignedValue === null || $assignedValue === ''
            ? null
            : filter_var($assignedValue, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if ($assignedStaffId === false) {
            json_response(400, ['ok' => false, 'error' => 'Choose an inbox-enabled staff member.']);
        }
        $assignee = null;
        if ($assignedStaffId !== null) {
            $eligible = $pdo->prepare(
                "SELECT id, name FROM clinic_staff_users
                 WHERE id = :id AND active = 1 AND (whatsapp_inbox_enabled = 1 OR role = 'Practice owner')
                 LIMIT 1"
            );
            $eligible->execute([':id' => $assignedStaffId]);
            $assignee = $eligible->fetch();
            if (!$assignee) {
                json_response(400, ['ok' => false, 'error' => 'That staff account is inactive or is not enabled for the inbox.']);
            }
        }
        $pdo->beginTransaction();
        try {
            $conversation = inbox_conversation($pdo, (int)$conversationId, true);
            $update = $pdo->prepare(
                "UPDATE clinic_whatsapp_conversations
                 SET assigned_staff_user_id = :staff_id, status = 'open', human_handling = 1
                 WHERE id = :id"
            );
            $update->execute([
                ':staff_id' => $assignedStaffId === null ? null : (int)$assignedStaffId,
                ':id' => (int)$conversationId,
            ]);
            inbox_audit($pdo, (int)$conversationId, $staffId, 'assigned', $assignee
                ? 'Assigned to ' . (string)$assignee['name']
                : 'Unassigned by manager');
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $error;
        }
        json_response(200, ['ok' => true]);
    }

    if ($action === 'close' || $action === 'reopen') {
        $conversation = inbox_conversation($pdo, (int)$conversationId);
        if (!inbox_can_open($conversation, $staffId, $isManager)) {
            json_response(403, ['ok' => false, 'error' => 'This conversation is not assigned to your account.']);
        }
        $status = $action === 'close' ? 'closed' : 'open';
        $update = $pdo->prepare('UPDATE clinic_whatsapp_conversations SET status = :status WHERE id = :id');
        $update->execute([':status' => $status, ':id' => (int)$conversationId]);
        inbox_audit($pdo, (int)$conversationId, $staffId, $action, '');
        json_response(200, ['ok' => true]);
    }

    if ($action === 'send_template') {
        $templateKey = is_string($body['template'] ?? null) ? clean_line($body['template']) : '';
        $appointmentId = is_string($body['appointmentId'] ?? null) ? clean_line($body['appointmentId']) : '';
        if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $appointmentId)) {
            json_response(400, ['ok' => false, 'error' => 'Choose a valid synced appointment.']);
        }
        $definitions = clinic_whatsapp_inbox_template_definitions($cfg);
        if (!isset($definitions[$templateKey])) {
            json_response(400, ['ok' => false, 'error' => 'Choose a supported appointment template.']);
        }
        if ($templateKey === 'booking_confirmation' && !$isManager) {
            json_response(403, ['ok' => false, 'error' => 'Only the owner or front desk can send a booking confirmation.']);
        }
        if ($definitions[$templateKey]['name'] === '') {
            json_response(503, ['ok' => false, 'error' => 'This template is not configured. Configure its exact Meta-approved name after approval.']);
        }
        if (!$cfg['whatsapp_enabled'] || $cfg['whatsapp_access_token'] === '' || $cfg['whatsapp_phone_number_id'] === '') {
            json_response(503, ['ok' => false, 'error' => 'WhatsApp sending is disabled or not fully configured on the server.']);
        }
        if (!function_exists('curl_init')) {
            json_response(503, ['ok' => false, 'error' => 'The server cannot send WhatsApp messages because cURL is unavailable.']);
        }

        $proposalVerified = ($body['availabilityVerified'] ?? false) === true;
        $patientAgreed = ($body['patientAgreed'] ?? false) === true;
        $scheduleUpdated = ($body['scheduleUpdated'] ?? false) === true;
        $scheduleConfirmed = ($body['scheduleConfirmed'] ?? false) === true;
        $cancellationConfirmed = ($body['cancellationConfirmed'] ?? false) === true;
        if (($templateKey === 'time_proposal' && !$proposalVerified)
            || ($templateKey === 'reschedule_confirmation' && (!$patientAgreed || !$scheduleUpdated))
            || ($templateKey === 'booking_confirmation' && !$scheduleConfirmed)
            || ($templateKey === 'cancellation_confirmation' && !$cancellationConfirmed)) {
            json_response(400, ['ok' => false, 'error' => 'Confirm the required staff checks before sending this appointment update.']);
        }

        $pdo->beginTransaction();
        try {
            $conversation = inbox_conversation($pdo, (int)$conversationId, true);
            if (!inbox_can_open($conversation, $staffId, $isManager)) {
                $pdo->rollBack();
                json_response(403, ['ok' => false, 'error' => 'This conversation is not assigned to your account.']);
            }
            if ($conversation['status'] !== 'open') {
                $pdo->rollBack();
                json_response(409, ['ok' => false, 'error' => 'Reopen this conversation before sending an update.']);
            }
            $assignedStaffId = (int)($conversation['assigned_staff_user_id'] ?? 0);
            if ($assignedStaffId !== 0 && $assignedStaffId !== $staffId) {
                $pdo->rollBack();
                json_response(403, ['ok' => false, 'error' => 'This conversation is assigned to another staff member. Reassign it before replying.']);
            }

            $consent = $pdo->prepare(
                'SELECT opted_in, consent_event_id
                 FROM clinic_whatsapp_consents WHERE phone_e164 = :phone LIMIT 1 FOR UPDATE'
            );
            $consent->execute([':phone' => $conversation['phone_e164']]);
            $consentRecord = $consent->fetch();
            if (!$consentRecord || !(bool)$consentRecord['opted_in']) {
                $pdo->rollBack();
                json_response(409, ['ok' => false, 'error' => 'This patient has not opted in to WhatsApp appointment messages. Do not send a template.']);
            }

            $appointmentQuery = $pdo->prepare(
                'SELECT appointment_id, appointment_at_utc, clinic_timezone, status, consent_event_id
                 FROM clinic_whatsapp_appointments
                 WHERE appointment_id = :appointment_id AND phone_e164 = :phone
                 LIMIT 1 FOR UPDATE'
            );
            $appointmentQuery->execute([
                ':appointment_id' => $appointmentId,
                ':phone' => $conversation['phone_e164'],
            ]);
            $appointment = $appointmentQuery->fetch();
            if (!$appointment) {
                $pdo->rollBack();
                json_response(404, ['ok' => false, 'error' => 'That appointment is not synced to this patient conversation. Refresh the schedule and try again.']);
            }

            $appointmentStatus = (string)$appointment['status'];
            if (($templateKey === 'cancellation_confirmation' && $appointmentStatus !== 'Cancelled')
                || (in_array($templateKey, ['patient_reminder', 'time_proposal', 'reschedule_confirmation', 'booking_confirmation'], true)
                    && $appointmentStatus !== 'Confirmed')) {
                $pdo->rollBack();
                json_response(409, ['ok' => false, 'error' => 'The synced appointment status does not match this update. Sync and verify the schedule first.']);
            }

            if ($templateKey === 'booking_confirmation') {
                $consentEventQuery = $pdo->prepare(
                    'SELECT 1 FROM clinic_whatsapp_consent_events
                     WHERE event_id = :event_id AND phone_e164 = :phone AND action = :action
                     LIMIT 1'
                );
                $consentEventQuery->execute([
                    ':event_id' => (string)$appointment['consent_event_id'],
                    ':phone' => (string)$conversation['phone_e164'],
                    ':action' => 'opt_in',
                ]);
                $appointment['phone_e164'] = (string)$conversation['phone_e164'];
                if (!clinic_whatsapp_booking_confirmation_is_eligible(
                    $appointment,
                    $consentRecord,
                    (bool)$consentEventQuery->fetchColumn()
                )) {
                    $pdo->rollBack();
                    json_response(409, ['ok' => false, 'error' => 'This appointment does not have a confirmed future booking and matching active WhatsApp opt-in. No message was sent.']);
                }
            }

            $timezone = (string)$appointment['clinic_timezone'];
            $appointmentUtc = (string)$appointment['appointment_at_utc'];
            if ($templateKey === 'time_proposal') {
                if (strtotime($appointmentUtc . ' UTC') <= time()) {
                    $pdo->rollBack();
                    json_response(409, ['ok' => false, 'error' => 'This appointment is not in the future. Refresh and verify the schedule first.']);
                }
                $proposedDate = is_string($body['proposedDate'] ?? null) ? clean_line($body['proposedDate']) : '';
                $proposedTime = is_string($body['proposedTime'] ?? null) ? clean_line($body['proposedTime']) : '';
                $proposedUtc = clinic_whatsapp_inbox_local_datetime_utc($proposedDate, $proposedTime, $timezone);
                if (strtotime($proposedUtc . ' UTC') <= time()) {
                    $pdo->rollBack();
                    json_response(400, ['ok' => false, 'error' => 'The proposed appointment time must be in the future.']);
                }
                $appointmentUtc = $proposedUtc;
            } elseif ($templateKey !== 'cancellation_confirmation'
                && strtotime($appointmentUtc . ' UTC') <= time()) {
                $pdo->rollBack();
                json_response(409, ['ok' => false, 'error' => 'This appointment is not in the future. Refresh and verify the schedule.']);
            }

            if ($templateKey === 'patient_reminder') {
                $existingReminder = $pdo->prepare(
                    "SELECT id
                     FROM clinic_whatsapp_messages
                     WHERE appointment_id = :appointment_id
                       AND appointment_at_utc = :appointment_at_utc
                       AND audience = 'patient'
                       AND phone_e164 = :phone
                       AND status <> 'cancelled'
                     LIMIT 1 FOR UPDATE"
                );
                $existingReminder->execute([
                    ':appointment_id' => $appointmentId,
                    ':appointment_at_utc' => $appointmentUtc,
                    ':phone' => $conversation['phone_e164'],
                ]);
                if ($existingReminder->fetchColumn()) {
                    $pdo->rollBack();
                    json_response(409, [
                        'ok' => false,
                        'error' => 'A scheduled, sent, or unresolved reminder already exists for this appointment. Check its delivery status before sending manually.',
                    ]);
                }
            }

            $localTime = (new DateTimeImmutable($appointmentUtc, new DateTimeZone('UTC')))
                ->setTimezone(new DateTimeZone($timezone));
            $parameters = [$localTime->format('D, j M Y'), $localTime->format('g:i A')];
            $templatePayload = clinic_whatsapp_inbox_template_payload(
                (string)$conversation['phone_e164'],
                $templateKey,
                $definitions[$templateKey]['name'],
                (string)$cfg['whatsapp_template_language'],
                $parameters
            );
            $idempotencyKey = $templateKey === 'booking_confirmation'
                ? 'booking_confirmation:' . $appointmentId
                : null;
            if ($idempotencyKey !== null) {
                $alreadyAttempted = $pdo->prepare(
                    'SELECT id FROM clinic_whatsapp_inbox_messages
                     WHERE idempotency_key = :idempotency_key
                     LIMIT 1 FOR UPDATE'
                );
                $alreadyAttempted->execute([':idempotency_key' => $idempotencyKey]);
                if ($alreadyAttempted->fetchColumn()) {
                    $pdo->rollBack();
                    json_response(409, ['ok' => false, 'error' => 'A booking-confirmation attempt is already recorded for this appointment. Check its inbox and delivery status; it cannot be retried.']);
                }
            }
            $messageText = clinic_whatsapp_inbox_template_preview($templateKey, $parameters);
            $insert = $pdo->prepare(
                "INSERT INTO clinic_whatsapp_inbox_messages
                   (conversation_id, appointment_id, template_key, idempotency_key,
                    direction, message_type, body, status, sender_staff_user_id, created_at)
                 VALUES (:conversation_id, :appointment_id, :template_key, :idempotency_key,
                    'outbound', 'template', :body, 'sending', :staff_id, UTC_TIMESTAMP())"
            );
            $insert->execute([
                ':conversation_id' => (int)$conversationId,
                ':appointment_id' => $appointmentId,
                ':template_key' => $templateKey,
                ':idempotency_key' => $idempotencyKey,
                ':body' => $messageText,
                ':staff_id' => $staffId,
            ]);
            $messageId = (int)$pdo->lastInsertId();
            $pdo->commit();
        } catch (PDOException $error) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            if (($error->errorInfo[1] ?? null) === 1062 && $templateKey === 'booking_confirmation') {
                json_response(409, ['ok' => false, 'error' => 'A booking-confirmation attempt is already recorded for this appointment. Check its inbox and delivery status; it cannot be retried.']);
            }
            throw $error;
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $error;
        }

        $version = preg_match('/^v\d+\.\d+$/', $cfg['whatsapp_graph_api_version'])
            ? $cfg['whatsapp_graph_api_version']
            : 'v24.0';
        $url = 'https://graph.facebook.com/' . $version . '/' . rawurlencode($cfg['whatsapp_phone_number_id']) . '/messages';
        $curl = curl_init($url);
        if ($curl === false) {
            $pdo->prepare(
                "UPDATE clinic_whatsapp_inbox_messages SET status = 'failed', last_error = 'Could not initialize Meta API request.'
                 WHERE id = :id"
            )->execute([':id' => $messageId]);
            json_response(503, ['ok' => false, 'error' => 'The server could not initialize the Meta API request.']);
        }
        curl_setopt_array($curl, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($templatePayload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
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
        $decoded = is_string($responseBody) ? json_decode($responseBody, true) : null;
        $providerMessageId = clean_line($decoded['messages'][0]['id'] ?? '');
        if ($httpStatus < 200 || $httpStatus >= 300 || $providerMessageId === '') {
            $errorMessage = $curlError !== ''
                ? $curlError
                : clean_line($decoded['error']['message'] ?? 'WhatsApp Cloud API rejected the template.');
            error_log('MEBA WhatsApp inbox template send failed: ' . $errorMessage);
            $pdo->prepare(
                "UPDATE clinic_whatsapp_inbox_messages SET status = 'failed', last_error = :error
                 WHERE id = :id"
            )->execute([':error' => clinic_whatsapp_inbox_truncate($errorMessage, 255), ':id' => $messageId]);
            json_response(502, ['ok' => false, 'error' => 'WhatsApp did not confirm the template. Check the conversation before trying again.']);
        }

        $pdo->beginTransaction();
        try {
            $pdo->prepare(
                "UPDATE clinic_whatsapp_inbox_messages
                 SET whatsapp_message_id = :provider_id,
                     status = CASE WHEN status IN ('delivered', 'read', 'failed') THEN status ELSE 'sent' END
                 WHERE id = :id"
            )->execute([':provider_id' => $providerMessageId, ':id' => $messageId]);
            $pdo->prepare(
                'UPDATE clinic_whatsapp_conversations
                 SET last_message_at = UTC_TIMESTAMP(), last_message_preview = :preview
                 WHERE id = :id'
            )->execute([
                ':preview' => clinic_whatsapp_inbox_truncate($messageText, 500),
                ':id' => (int)$conversationId,
            ]);
            inbox_audit($pdo, (int)$conversationId, $staffId, 'template_replied', $templateKey . ' for ' . $appointmentId);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            error_log('MEBA WhatsApp template was accepted but could not be recorded: ' . $error->getMessage());
            json_response(500, ['ok' => false, 'error' => 'WhatsApp accepted the template, but the inbox could not record its status. Refresh before sending again.']);
        }
        json_response(200, ['ok' => true, 'messageId' => $providerMessageId]);
    }

    if ($action !== 'send') {
        json_response(400, ['ok' => false, 'error' => 'Choose a valid inbox action.']);
    }

    $text = $body['text'] ?? '';
    $textLength = is_string($text)
        ? (function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : preg_match_all('/./us', $text, $unusedMatches))
        : false;
    if (!is_string($text) || $textLength === false || $textLength > 4000
        || trim($text) === '' || preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', $text)) {
        json_response(400, ['ok' => false, 'error' => 'Enter a message of up to 4,000 characters.']);
    }
    $text = trim($text);
    if (!$cfg['whatsapp_enabled'] || $cfg['whatsapp_access_token'] === '' || $cfg['whatsapp_phone_number_id'] === '') {
        json_response(503, ['ok' => false, 'error' => 'WhatsApp sending is disabled or not fully configured on the server.']);
    }

    $pdo->beginTransaction();
    try {
        $conversation = inbox_conversation($pdo, (int)$conversationId, true);
        if (!inbox_can_open($conversation, $staffId, $isManager)) {
            $pdo->rollBack();
            json_response(403, ['ok' => false, 'error' => 'This conversation is not assigned to your account.']);
        }
        if ($conversation['status'] !== 'open') {
            $pdo->rollBack();
            json_response(409, ['ok' => false, 'error' => 'Reopen this conversation before sending a reply.']);
        }
        $assignedStaffId = (int)($conversation['assigned_staff_user_id'] ?? 0);
        if ($assignedStaffId !== 0 && $assignedStaffId !== $staffId) {
            $pdo->rollBack();
            json_response(403, ['ok' => false, 'error' => 'This conversation is assigned to another staff member. Reassign it before replying.']);
        }
        if (!clinic_whatsapp_inbox_window_is_open((string)($conversation['service_window_expires_at'] ?? ''))) {
            $pdo->rollBack();
            json_response(409, ['ok' => false, 'error' => 'The 24-hour WhatsApp customer-service window has expired. Use an approved template to restart the conversation.']);
        }
        $insert = $pdo->prepare(
            "INSERT INTO clinic_whatsapp_inbox_messages
               (conversation_id, direction, message_type, body, status, sender_staff_user_id, created_at)
             VALUES (:conversation_id, 'outbound', 'text', :body, 'sending', :staff_id, UTC_TIMESTAMP())"
        );
        $insert->execute([
            ':conversation_id' => (int)$conversationId,
            ':body' => $text,
            ':staff_id' => $staffId,
        ]);
        $messageId = (int)$pdo->lastInsertId();
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    if (!function_exists('curl_init')) {
        $pdo->prepare(
            "UPDATE clinic_whatsapp_inbox_messages SET status = 'failed', last_error = 'cURL is unavailable'
             WHERE id = :id"
        )->execute([':id' => $messageId]);
        json_response(503, ['ok' => false, 'error' => 'The server cannot send WhatsApp messages because cURL is unavailable.']);
    }
    $version = preg_match('/^v\d+\.\d+$/', $cfg['whatsapp_graph_api_version'])
        ? $cfg['whatsapp_graph_api_version']
        : 'v24.0';
    $url = 'https://graph.facebook.com/' . $version . '/' . rawurlencode($cfg['whatsapp_phone_number_id']) . '/messages';
    $payload = json_encode([
        'messaging_product' => 'whatsapp',
        'recipient_type' => 'individual',
        'to' => ltrim((string)$conversation['phone_e164'], '+'),
        'type' => 'text',
        'text' => ['preview_url' => false, 'body' => $text],
    ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $payload,
        CURLOPT_HTTPHEADER => [
            'Authorization: Bearer ' . $cfg['whatsapp_access_token'],
            'Content-Type: application/json',
        ],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 20,
    ]);
    $response = curl_exec($curl);
    $curlError = curl_error($curl);
    $httpStatus = (int)curl_getinfo($curl, CURLINFO_HTTP_CODE);
    curl_close($curl);
    $decoded = is_string($response) ? json_decode($response, true) : null;
    $providerMessageId = clean_line($decoded['messages'][0]['id'] ?? '');
    if ($httpStatus < 200 || $httpStatus >= 300 || $providerMessageId === '') {
        $errorMessage = $curlError !== ''
            ? $curlError
            : clean_line($decoded['error']['message'] ?? 'WhatsApp Cloud API rejected the message.');
        error_log('MEBA WhatsApp inbox send failed: ' . $errorMessage);
        $pdo->prepare(
            "UPDATE clinic_whatsapp_inbox_messages SET status = 'failed', last_error = :error
             WHERE id = :id"
        )->execute([':error' => clinic_whatsapp_inbox_truncate($errorMessage, 255), ':id' => $messageId]);
        json_response(502, ['ok' => false, 'error' => 'WhatsApp did not confirm the message. Check the conversation before trying again.']);
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare(
            "UPDATE clinic_whatsapp_inbox_messages
             SET whatsapp_message_id = :provider_id, status = 'sent'
             WHERE id = :id"
        )->execute([':provider_id' => $providerMessageId, ':id' => $messageId]);
        $pdo->prepare(
            "UPDATE clinic_whatsapp_conversations
             SET last_message_at = UTC_TIMESTAMP(), last_message_preview = :preview
             WHERE id = :id"
        )->execute([':preview' => clinic_whatsapp_inbox_truncate($text, 500), ':id' => (int)$conversationId]);
        inbox_audit($pdo, (int)$conversationId, $staffId, 'replied', '');
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('MEBA WhatsApp inbox send was accepted but could not be recorded: ' . $error->getMessage());
        json_response(500, ['ok' => false, 'error' => 'WhatsApp accepted the reply, but the inbox could not record its status. Refresh before sending again.']);
    }
    json_response(200, ['ok' => true]);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('MEBA WhatsApp inbox request failed: ' . $error->getMessage());
    json_response(500, ['ok' => false, 'error' => 'The WhatsApp inbox request could not be completed.']);
}
