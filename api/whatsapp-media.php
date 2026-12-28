<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/whatsapp-inbox-lib.php';
require_once __DIR__ . '/whatsapp-media-lib.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$staff = require_staff_session($method !== 'GET');
$staffId = (int)$staff['id'];

function whatsapp_media_conversation(PDO $pdo, int $id, bool $forUpdate = false): array
{
    $query = $pdo->prepare(
        'SELECT * FROM clinic_whatsapp_conversations WHERE id = :id LIMIT 1'
        . ($forUpdate ? ' FOR UPDATE' : '')
    );
    $query->execute([':id' => $id]);
    $conversation = $query->fetch();
    if (!$conversation) {
        json_response(404, ['ok' => false, 'error' => 'That conversation could not be found.']);
    }
    return $conversation;
}

function whatsapp_media_can_access(array $conversation, int $staffId, bool $isManager): bool
{
    return $isManager || (int)($conversation['assigned_staff_user_id'] ?? 0) === $staffId;
}

function whatsapp_media_audit(PDO $pdo, int $conversationId, int $staffId, string $type): void
{
    $query = $pdo->prepare(
        'INSERT INTO clinic_whatsapp_inbox_audit
           (conversation_id, staff_user_id, event_type, details, created_at)
         VALUES (:conversation_id, :staff_id, :event_type, :details, UTC_TIMESTAMP())'
    );
    $query->execute([
        ':conversation_id' => $conversationId,
        ':staff_id' => $staffId,
        ':event_type' => 'media_replied',
        ':details' => $type . ' attachment',
    ]);
}

function whatsapp_media_authorize(PDO $pdo, int $conversationId, int $staffId, bool $isManager): array
{
    $conversation = whatsapp_media_conversation($pdo, $conversationId);
    if (!whatsapp_media_can_access($conversation, $staffId, $isManager)) {
        json_response(403, ['ok' => false, 'error' => 'This conversation is not assigned to your account.']);
    }
    return $conversation;
}

function whatsapp_media_serve(PDO $pdo, array $cfg, int $staffId, bool $isManager, int $messageId): void
{
    $query = $pdo->prepare(
        'SELECT m.id, m.conversation_id, m.message_type, m.media_id, m.media_mime_type,
                m.media_filename, c.assigned_staff_user_id
         FROM clinic_whatsapp_inbox_messages m
         JOIN clinic_whatsapp_conversations c ON c.id = m.conversation_id
         WHERE m.id = :id LIMIT 1'
    );
    $query->execute([':id' => $messageId]);
    $message = $query->fetch();
    if (!$message || !whatsapp_media_can_access($message, $staffId, $isManager)) {
        json_response(404, ['ok' => false, 'error' => 'That media attachment could not be found.']);
    }
    $mediaId = (string)($message['media_id'] ?? '');
    if ($mediaId === '') {
        json_response(410, ['ok' => false, 'error' => 'WhatsApp no longer makes this attachment available.']);
    }
    if ($cfg['whatsapp_access_token'] === '' || $cfg['whatsapp_phone_number_id'] === '' || !function_exists('curl_init')) {
        json_response(503, ['ok' => false, 'error' => 'WhatsApp media is not available because the server connection is not configured.']);
    }
    $metadataUrl = clinic_whatsapp_media_graph_url($cfg, rawurlencode($mediaId))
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
    if ($metadataStatus < 200 || $metadataStatus >= 300 || !clinic_whatsapp_media_url_is_allowed($mediaUrl)) {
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
        CURLOPT_TIMEOUT => 120,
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
        || !clinic_whatsapp_media_url_is_allowed($finalUrl) || $sizeExceeded) {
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
    if (!clinic_whatsapp_media_supported_mime($type, $mimeType)) {
        $mimeType = clean_line((string)$message['media_mime_type']);
    }
    $safeMimeType = clinic_whatsapp_media_supported_mime($type, $mimeType) ? $mimeType : 'application/octet-stream';
    $inline = in_array($type, ['image', 'sticker', 'video', 'audio'], true)
        && $safeMimeType !== 'application/octet-stream';
    $filename = clinic_whatsapp_media_safe_filename((string)$message['media_filename']);
    header('Content-Type: ' . $safeMimeType);
    header('Content-Length: ' . (string)$downloadSize);
    header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment')
        . '; filename="whatsapp-attachment"; filename*=UTF-8\'\'' . rawurlencode($filename));
    header('Cache-Control: private, max-age=300');
    header('X-Content-Type-Options: nosniff');
    $bytesRead = readfile($temporaryPath);
    if ($bytesRead !== $downloadSize) {
        error_log('MEBA WhatsApp media response was incomplete.');
    }
    if (!unlink($temporaryPath)) {
        error_log('MEBA WhatsApp temporary media file could not be removed.');
    }
    exit;
}

function whatsapp_media_send(PDO $pdo, array $cfg, int $staffId, bool $isManager, int $conversationId, array $body, array $file): void
{
    if (!$cfg['whatsapp_enabled'] || $cfg['whatsapp_access_token'] === '' || $cfg['whatsapp_phone_number_id'] === '') {
        json_response(503, ['ok' => false, 'error' => 'WhatsApp sending is disabled or not fully configured on the server.']);
    }
    if (!function_exists('curl_init') || !class_exists('CURLFile') || !function_exists('finfo_open')) {
        json_response(503, ['ok' => false, 'error' => 'The server cannot upload WhatsApp media safely because required extensions are unavailable.']);
    }
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK
        || !is_string($file['tmp_name'] ?? null) || !is_uploaded_file($file['tmp_name'])) {
        $uploadError = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
        $status = in_array($uploadError, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 413 : 400;
        json_response($status, ['ok' => false, 'error' => $status === 413
            ? 'The selected file exceeds the server upload limit.'
            : 'Choose a valid photo, video, audio file, or document to attach.']);
    }
    $filename = clinic_whatsapp_media_safe_filename(is_string($file['name'] ?? null) ? $file['name'] : '');
    $fileSize = (int)($file['size'] ?? 0);
    if ($fileSize < 1) {
        json_response(400, ['ok' => false, 'error' => 'The selected attachment is empty.']);
    }
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    if ($finfo === false) {
        json_response(503, ['ok' => false, 'error' => 'The server cannot inspect uploaded media safely.']);
    }
    $detectedMime = finfo_file($finfo, $file['tmp_name']);
    finfo_close($finfo);
    $rule = is_string($detectedMime)
        ? clinic_whatsapp_media_upload_rule($filename, $detectedMime)
        : null;
    if (!$rule) {
        json_response(415, ['ok' => false, 'error' => 'This file type is not supported or does not match its extension.']);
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

    $pdo->beginTransaction();
    try {
        $conversation = whatsapp_media_conversation($pdo, $conversationId, true);
        if (!whatsapp_media_can_access($conversation, $staffId, $isManager)) {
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
             VALUES (:conversation_id, 'outbound', :type, :body, :mime,
                :filename, :sha256, 'sending', :staff_id, UTC_TIMESTAMP())"
        );
        $insert->execute([
            ':conversation_id' => $conversationId,
            ':type' => $rule['type'],
            ':body' => $messageBody,
            ':mime' => $rule['mime'],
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

    $upload = curl_init(clinic_whatsapp_media_graph_url(
        $cfg,
        rawurlencode($cfg['whatsapp_phone_number_id']) . '/media'
    ));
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
    $pdo->prepare('UPDATE clinic_whatsapp_inbox_messages SET media_id = :media_id WHERE id = :id')
        ->execute([':media_id' => $providerMediaId, ':id' => $messageId]);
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
    $send = curl_init(clinic_whatsapp_media_graph_url(
        $cfg,
        rawurlencode($cfg['whatsapp_phone_number_id']) . '/messages'
    ));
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
        whatsapp_media_audit($pdo, $conversationId, $staffId, $rule['type']);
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

try {
    $pdo = get_pdo();
    clinic_whatsapp_media_ensure_schema($pdo);
    $cfg = get_app_config();
    $accountQuery = $pdo->prepare(
        'SELECT role, whatsapp_inbox_enabled FROM clinic_staff_users WHERE id = :id AND active = 1 LIMIT 1'
    );
    $accountQuery->execute([':id' => $staffId]);
    $account = $accountQuery->fetch();
    if (!$account || ($account['role'] !== 'Practice owner' && !(bool)$account['whatsapp_inbox_enabled'])) {
        json_response(403, ['ok' => false, 'error' => 'The Practice owner has not enabled your WhatsApp inbox access.']);
    }
    $isManager = in_array((string)$account['role'], WRITE_ROLES, true);

    if ($method === 'GET') {
        if (array_key_exists('mediaMessageId', $_GET)) {
            $messageId = filter_var($_GET['mediaMessageId'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($messageId === false || $messageId === null) {
                json_response(400, ['ok' => false, 'error' => 'Choose a valid media attachment.']);
            }
            whatsapp_media_serve($pdo, $cfg, $staffId, $isManager, (int)$messageId);
        }
        $conversationId = filter_var($_GET['conversationId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if ($conversationId === false || $conversationId === null) {
            json_response(400, ['ok' => false, 'error' => 'Choose a valid conversation.']);
        }
        $conversation = whatsapp_media_authorize($pdo, (int)$conversationId, $staffId, $isManager);
        $query = $pdo->prepare(
            'SELECT id, message_type, media_id, media_mime_type, media_filename
             FROM (
               SELECT id, message_type, media_id, media_mime_type, media_filename, created_at
               FROM clinic_whatsapp_inbox_messages
               WHERE conversation_id = :conversation_id
               ORDER BY created_at DESC, id DESC
               LIMIT 500
             ) AS recent_messages
             ORDER BY created_at ASC, id ASC'
        );
        $query->execute([':conversation_id' => (int)$conversationId]);
        $messages = array_map(static function (array $row): array {
            return [
                'id' => (int)$row['id'],
                'type' => (string)$row['message_type'],
                'mediaAvailable' => (string)($row['media_id'] ?? '') !== '',
                'mimeType' => (string)$row['media_mime_type'],
                'filename' => (string)$row['media_filename'],
            ];
        }, $query->fetchAll());
        json_response(200, ['ok' => true, 'messages' => $messages]);
    }

    if ($method !== 'POST') {
        json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }
    $contentType = strtolower((string)($_SERVER['CONTENT_TYPE'] ?? ''));
    $isMultipart = str_starts_with($contentType, 'multipart/form-data');
    $contentLength = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    $postLimit = clinic_whatsapp_media_post_limit_bytes();
    if ($isMultipart && $contentLength > 0 && $postLimit > 0 && $contentLength > $postLimit) {
        json_response(413, ['ok' => false, 'error' => 'The selected file exceeds the server upload limit.']);
    }
    $body = $isMultipart ? $_POST : read_json_body();
    if (($body['action'] ?? '') !== 'send_media') {
        json_response(400, ['ok' => false, 'error' => 'Choose a valid media action.']);
    }
    $conversationId = filter_var($body['conversationId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($conversationId === false || $conversationId === null) {
        json_response(400, ['ok' => false, 'error' => 'Choose a valid conversation.']);
    }
    if (!$isMultipart || !isset($_FILES['media']) || !is_array($_FILES['media'])) {
        json_response(400, ['ok' => false, 'error' => 'Choose an attachment to send.']);
    }
    whatsapp_media_send($pdo, $cfg, $staffId, $isManager, (int)$conversationId, $body, $_FILES['media']);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('MEBA WhatsApp media request failed: ' . $error->getMessage());
    json_response(500, ['ok' => false, 'error' => 'The WhatsApp media request could not be completed.']);
}
