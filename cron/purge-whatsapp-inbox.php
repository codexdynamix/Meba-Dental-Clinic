<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once dirname(__DIR__) . '/api/config.php';
require_once dirname(__DIR__) . '/api/whatsapp-inbox-lib.php';

const WHATSAPP_INBOX_RETENTION_DAYS = 365;

$pdo = null;
try {
    $pdo = get_pdo();
    $cutoff = clinic_whatsapp_inbox_retention_cutoff(WHATSAPP_INBOX_RETENTION_DAYS);
    $expiredPlaceholder = '[Message content expired after 365 days]';

    $pdo->beginTransaction();

    $messages = $pdo->prepare(
        "UPDATE clinic_whatsapp_inbox_messages
         SET body = :expired_body_set, message_type = 'expired', last_error = '',
             media_id = NULL, media_mime_type = '', media_filename = '', media_sha256 = ''
         WHERE created_at < :cutoff
           AND (
               body <> :expired_body_check OR message_type <> 'expired' OR last_error <> ''
               OR media_id IS NOT NULL OR media_mime_type <> ''
               OR media_filename <> '' OR media_sha256 <> ''
           )"
    );
    $messages->execute([
        ':expired_body_set' => $expiredPlaceholder,
        ':expired_body_check' => $expiredPlaceholder,
        ':cutoff' => $cutoff,
    ]);
    $redactedMessages = $messages->rowCount();

    $replies = $pdo->prepare(
        "UPDATE clinic_whatsapp_bot_replies
         SET status = CASE
                 WHEN status IN ('pending', 'retry', 'sending') THEN 'cancelled'
                 ELSE status
             END,
             phone_e164 = '',
             body = '',
             payload_json = '{}',
             last_error = ''
         WHERE created_at < :cutoff
           AND (
               phone_e164 <> '' OR body <> '' OR payload_json <> '{}'
               OR status IN ('pending', 'retry', 'sending') OR last_error <> ''
           )"
    );
    $replies->execute([':cutoff' => $cutoff]);
    $redactedReplies = $replies->rowCount();

    $previews = $pdo->prepare(
        "UPDATE clinic_whatsapp_conversations
         SET last_message_preview = ''
         WHERE last_message_at < :cutoff AND last_message_preview <> ''"
    );
    $previews->execute([':cutoff' => $cutoff]);
    $clearedPreviews = $previews->rowCount();

    $pdo->commit();
    fwrite(
        STDOUT,
        sprintf(
            "WhatsApp inbox retention complete: messages=%d replies=%d previews=%d cutoff=%s UTC\n",
            $redactedMessages,
            $redactedReplies,
            $clearedPreviews,
            $cutoff
        )
    );
} catch (Throwable $error) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('MEBA WhatsApp inbox retention purge failed: ' . $error->getMessage());
    fwrite(STDERR, "WhatsApp inbox retention purge failed; see the PHP error log.\n");
    exit(1);
}
