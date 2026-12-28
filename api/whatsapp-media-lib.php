<?php
declare(strict_types=1);

function clinic_whatsapp_media_ensure_schema(PDO $pdo): void
{
    $columns = [
        'media_id' => 'VARCHAR(160) NULL',
        'media_mime_type' => "VARCHAR(127) NOT NULL DEFAULT ''",
        'media_filename' => "VARCHAR(255) NOT NULL DEFAULT ''",
        'media_sha256' => "CHAR(64) NOT NULL DEFAULT ''",
    ];
    foreach ($columns as $column => $definition) {
        $exists = $pdo->query(
            'SHOW COLUMNS FROM clinic_whatsapp_inbox_messages LIKE ' . $pdo->quote($column)
        )->fetch();
        if (!$exists) {
            $pdo->exec("ALTER TABLE clinic_whatsapp_inbox_messages ADD COLUMN `{$column}` {$definition}");
        }
    }
}

function clinic_whatsapp_media_record_inbound(PDO $pdo, array $message, string $from, string $eventId): void
{
    $rawType = $message['type'] ?? '';
    $type = is_string($rawType) ? strtolower(clean_line($rawType)) : '';
    if (!in_array($type, ['image', 'video', 'audio', 'document', 'sticker'], true)) {
        return;
    }
    $media = $message[$type] ?? [];
    if (!is_array($media)) {
        return;
    }
    $rawId = $media['id'] ?? '';
    $mediaId = is_string($rawId) ? clean_line($rawId) : '';
    if (!preg_match('/^[A-Za-z0-9_-]{1,160}$/', $mediaId)) {
        return;
    }
    $rawMime = $media['mime_type'] ?? '';
    $mimeType = is_string($rawMime) ? strtolower(clean_line($rawMime)) : '';
    if (!preg_match('/^[a-z0-9.+-]{1,64}\/[a-z0-9.+-]{1,64}$/', $mimeType)) {
        $mimeType = '';
    }
    $rawFilename = $media['filename'] ?? '';
    $filename = is_string($rawFilename)
        ? clinic_whatsapp_inbox_truncate(clean_line($rawFilename), 255)
        : '';
    $rawHash = $media['sha256'] ?? '';
    $sha256 = is_string($rawHash) ? strtolower(clean_line($rawHash)) : '';
    if (!preg_match('/^[a-f0-9]{64}$/', $sha256)) {
        $sha256 = '';
    }
    $rawCaption = $media['caption'] ?? '';
    $caption = is_string($rawCaption)
        ? clinic_whatsapp_inbox_truncate(trim(str_replace("\0", '', $rawCaption)), 12000)
        : '';

    $update = $pdo->prepare(
        'UPDATE clinic_whatsapp_inbox_messages m
         JOIN clinic_whatsapp_conversations c ON c.id = m.conversation_id
         SET m.media_id = :media_id, m.media_mime_type = :mime_type,
             m.media_filename = :filename, m.media_sha256 = :sha256,
             m.body = CASE WHEN :caption <> \'\' THEN :caption_value ELSE m.body END
         WHERE m.whatsapp_message_id = :message_id AND c.phone_e164 = :phone'
    );
    $update->execute([
        ':media_id' => $mediaId,
        ':mime_type' => $mimeType,
        ':filename' => $filename,
        ':sha256' => $sha256,
        ':caption' => $caption,
        ':caption_value' => $caption,
        ':message_id' => $eventId,
        ':phone' => '+' . $from,
    ]);
}

function clinic_whatsapp_media_graph_url(array $cfg, string $path): string
{
    $version = preg_match('/^v\d+\.\d+$/', $cfg['whatsapp_graph_api_version'])
        ? $cfg['whatsapp_graph_api_version']
        : 'v24.0';
    return 'https://graph.facebook.com/' . $version . '/' . $path;
}

function clinic_whatsapp_media_upload_rule(string $filename, string $detectedMime): ?array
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

function clinic_whatsapp_media_safe_filename(string $filename): string
{
    $filename = basename(str_replace('\\', '/', clean_line($filename)));
    $filename = preg_replace('/[\x00-\x1F\x7F\/\\\\]/', '_', $filename) ?? '';
    $filename = trim($filename, " .");
    return $filename === '' ? 'whatsapp-attachment' : clinic_whatsapp_inbox_truncate($filename, 255);
}

function clinic_whatsapp_media_supported_mime(string $type, string $mimeType): bool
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

function clinic_whatsapp_media_url_is_allowed(string $url): bool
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

function clinic_whatsapp_media_post_limit_bytes(): int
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
