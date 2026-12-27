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
        $selectedId = filter_var($_GET['conversationId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        $list = $pdo->prepare(
            'SELECT c.id, c.phone_e164, c.contact_name, c.status, c.assigned_staff_user_id,
                    c.human_handling, c.intent, c.service_window_expires_at, c.last_message_at,
                    c.last_message_preview, s.name AS assigned_staff_name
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
                'contactName' => (string)$row['contact_name'],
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
                        sender_staff_user_id, created_at
                 FROM (
                   SELECT id, direction, message_type, body, status, last_error,
                          sender_staff_user_id, created_at
                   FROM clinic_whatsapp_inbox_messages
                   WHERE conversation_id = :conversation_id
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
    $body = read_json_body();
    $action = is_string($body['action'] ?? null) ? clean_line($body['action']) : '';
    $conversationId = filter_var($body['conversationId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($conversationId === false || $conversationId === null) {
        json_response(400, ['ok' => false, 'error' => 'Choose a valid conversation.']);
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
            json_response(400, ['ok' => false, 'error' => 'Choose a supported appointment update.']);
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
                'SELECT opted_in FROM clinic_whatsapp_consents WHERE phone_e164 = :phone LIMIT 1 FOR UPDATE'
            );
            $consent->execute([':phone' => $conversation['phone_e164']]);
            if (!(bool)$consent->fetchColumn()) {
                $pdo->rollBack();
                json_response(409, ['ok' => false, 'error' => 'This patient has not opted in to WhatsApp appointment messages. Do not send a template.']);
            }

            $appointmentQuery = $pdo->prepare(
                'SELECT appointment_id, appointment_at_utc, clinic_timezone, status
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
                || (in_array($templateKey, ['time_proposal', 'reschedule_confirmation', 'booking_confirmation'], true)
                    && $appointmentStatus !== 'Confirmed')) {
                $pdo->rollBack();
                json_response(409, ['ok' => false, 'error' => 'The synced appointment status does not match this update. Sync and verify the schedule first.']);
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
            $templateCopy = [
                'time_proposal' => 'MEBA Dental Clinic: Our team can offer you an appointment on {{1}} at {{2}}. Please reply to let us know if this time works. We will update your appointment only after you confirm.',
                'reschedule_confirmation' => 'MEBA Dental Clinic: As agreed with our team, your appointment has been rescheduled to {{1}} at {{2}}. Please contact us if you need help.',
                'cancellation_confirmation' => 'MEBA Dental Clinic: Your appointment scheduled for {{1}} at {{2}} has been cancelled. Contact our clinic if you would like help arranging another visit.',
                'booking_confirmation' => 'MEBA Dental Clinic: Your appointment is confirmed for {{1}} at {{2}}. Please contact our clinic if you need help.',
            ];
            $messageText = str_replace(['{{1}}', '{{2}}'], $parameters, $templateCopy[$templateKey]);
            $insert = $pdo->prepare(
                "INSERT INTO clinic_whatsapp_inbox_messages
                   (conversation_id, direction, message_type, body, status, sender_staff_user_id, created_at)
                 VALUES (:conversation_id, 'outbound', 'template', :body, 'sending', :staff_id, UTC_TIMESTAMP())"
            );
            $insert->execute([
                ':conversation_id' => (int)$conversationId,
                ':body' => $messageText,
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
                 SET whatsapp_message_id = :provider_id, status = 'sent'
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
        json_response(200, ['ok' => true]);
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
