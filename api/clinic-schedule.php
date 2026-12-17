<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/clinic-schedule-lib.php';

const CLINIC_SCHEDULE_WORKSPACE_ID = 'meba-default';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$staff = require_staff_session($method !== 'GET', ALLOWED_ROLES);

try {
    $pdo = get_pdo();

    if ($method === 'GET') {
        $stmt = $pdo->prepare(
            'SELECT state_json, revision, updated_by, updated_by_role, updated_at
             FROM clinic_schedule_state
             WHERE workspace_id = :workspace_id
             LIMIT 1'
        );
        $stmt->execute([':workspace_id' => CLINIC_SCHEDULE_WORKSPACE_ID]);
        $row = $stmt->fetch();
        $revision = $row ? (int)$row['revision'] : 0;
        $state = null;
        if ($revision > 0) {
            $decoded = json_decode((string)$row['state_json'], true);
            if (!is_array($decoded)) {
                throw new RuntimeException('Stored clinic schedule is invalid.');
            }
            $state = clinic_schedule_normalize_state($decoded);
        }

        json_response(200, [
            'ok' => true,
            'state' => $state,
            'revision' => $revision,
            'updatedBy' => $row ? (string)$row['updated_by'] : '',
            'updatedByRole' => $row ? (string)$row['updated_by_role'] : '',
            'updatedAt' => $row ? gmdate('c', strtotime((string)$row['updated_at']) ?: time()) : null,
        ]);
    }

    if ($method !== 'POST') {
        json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }

    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 10 * 1024 * 1024) {
        json_response(413, ['ok' => false, 'error' => 'Schedule backup exceeds the 10 MB limit.']);
    }

    $body = read_json_body();
    $action = clean_line($body['action'] ?? '');
    $actorName = clean_line($staff['name'] ?? '');
    $actorRole = clean_line($staff['role'] ?? '');
    if ($actorName === '' || !in_array($actorRole, ALLOWED_ROLES, true)) {
        json_response(403, ['ok' => false, 'error' => 'Your staff account cannot update the shared schedule.']);
    }

    if (!in_array($action, ['import', 'sync', 'resolve'], true)) {
        json_response(400, ['ok' => false, 'error' => 'Choose a valid schedule operation.']);
    }
    if (in_array($action, ['import', 'resolve'], true) && $actorRole !== 'Practice owner') {
        json_response(403, ['ok' => false, 'error' => 'Only a Practice owner can import backups or resolve schedule conflicts.']);
    }
    if ($action === 'sync' && !in_array($actorRole, WRITE_ROLES, true)) {
        json_response(403, ['ok' => false, 'error' => 'Your staff role cannot update the shared schedule.']);
    }

    $incomingState = null;
    if (in_array($action, ['sync', 'resolve'], true)) {
        $incomingState = clinic_schedule_normalize_state($body['state'] ?? null);
        if (!isset($body['baseRevision']) || filter_var($body['baseRevision'], FILTER_VALIDATE_INT) === false) {
            json_response(400, ['ok' => false, 'error' => 'A valid shared-schedule revision is required.']);
        }
        if ($action === 'resolve' && empty($body['confirmResolution'])) {
            json_response(400, ['ok' => false, 'error' => 'Confirm the reviewed conflict resolution before saving.']);
        }
    } else {
        $backups = $body['backups'] ?? null;
        if (!is_array($backups) || count($backups) < 1 || count($backups) > 50) {
            json_response(400, ['ok' => false, 'error' => 'Select between 1 and 50 valid schedule backups.']);
        }
        $incomingState = ['patients' => [], 'appointments' => []];
        foreach ($backups as $backup) {
            if (
                !is_array($backup) ||
                (int)($backup['version'] ?? 0) !== 1 ||
                !isset($backup['state']) || !is_array($backup['state'])
            ) {
                json_response(400, ['ok' => false, 'error' => 'One or more files are not valid MEBA schedule backups.']);
            }
            $incomingState = clinic_schedule_merge_states(
                $incomingState,
                clinic_schedule_normalize_state($backup['state'])
            );
        }
    }

    $pdo->beginTransaction();
    if ($action === 'import') {
        $emptyState = '{"patients":[],"appointments":[]}';
        $insert = $pdo->prepare(
            'INSERT IGNORE INTO clinic_schedule_state
             (workspace_id, state_json, revision, updated_by, updated_by_role, updated_at)
             VALUES (:workspace_id, :state_json, 0, \'\', \'\', NOW())'
        );
        $insert->execute([
            ':workspace_id' => CLINIC_SCHEDULE_WORKSPACE_ID,
            ':state_json' => $emptyState,
        ]);
    }

    $select = $pdo->prepare(
        'SELECT state_json, revision
         FROM clinic_schedule_state
         WHERE workspace_id = :workspace_id
         FOR UPDATE'
    );
    $select->execute([':workspace_id' => CLINIC_SCHEDULE_WORKSPACE_ID]);
    $row = $select->fetch();
    $currentRevision = $row ? (int)$row['revision'] : 0;

    if (in_array($action, ['sync', 'resolve'], true)) {
        $baseRevision = (int)$body['baseRevision'];
        if ($currentRevision === 0 || $baseRevision !== $currentRevision) {
            $pdo->rollBack();
            json_response(409, [
                'ok' => false,
                'error' => $currentRevision === 0
                    ? 'Import reviewed device backups before syncing the shared schedule.'
                    : 'The shared schedule changed on another device. No records were overwritten; reload and review the latest schedule.',
                'revision' => $currentRevision,
            ]);
        }
        $currentState = clinic_schedule_normalize_state(json_decode((string)$row['state_json'], true));
        if ($action === 'sync') {
            $mergedState = clinic_schedule_merge_states($currentState, $incomingState);
            if ($mergedState !== $incomingState) {
                $pdo->rollBack();
                json_response(409, [
                    'ok' => false,
                    'error' => 'The local schedule is missing shared records. Reload the latest schedule before syncing.',
                    'revision' => $currentRevision,
                ]);
            }
            $nextState = $incomingState;
        } else {
            $nextState = clinic_schedule_resolve_states($currentState, $incomingState);
        }
    } else {
        $currentState = $currentRevision > 0
            ? clinic_schedule_normalize_state(json_decode((string)$row['state_json'], true))
            : ['patients' => [], 'appointments' => []];
        $nextState = clinic_schedule_merge_states($currentState, $incomingState);
        $duplicates = clinic_schedule_possible_duplicates($nextState);
        $existingDuplicates = clinic_schedule_possible_duplicates($currentState);
        $newDuplicates = [
            'patients' => max(0, $duplicates['patients'] - $existingDuplicates['patients']),
            'appointments' => max(0, $duplicates['appointments'] - $existingDuplicates['appointments']),
        ];
        if (
            ($newDuplicates['patients'] > 0 || $newDuplicates['appointments'] > 0) &&
            empty($body['confirmPossibleDuplicates'])
        ) {
            $pdo->rollBack();
            json_response(409, [
                'ok' => false,
                'requiresReview' => true,
                'possibleDuplicates' => $newDuplicates,
                'error' => 'Possible duplicate contacts or appointments need review. The server has not changed.',
            ]);
        }
    }

    $stateJson = json_encode($nextState, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (!is_string($stateJson)) {
        throw new RuntimeException('Could not serialize clinic schedule.');
    }
    $existingJson = $row && $currentRevision > 0 ? (string)$row['state_json'] : '';
    $changed = $currentRevision === 0 || $stateJson !== $existingJson;
    $nextRevision = $changed ? $currentRevision + 1 : $currentRevision;
    if ($changed) {
        $update = $pdo->prepare(
            'INSERT INTO clinic_schedule_state
             (workspace_id, state_json, revision, updated_by, updated_by_role, updated_at)
             VALUES (:workspace_id, :state_json, :revision, :updated_by, :updated_by_role, NOW())
             ON DUPLICATE KEY UPDATE
               state_json = VALUES(state_json),
               revision = VALUES(revision),
               updated_by = VALUES(updated_by),
               updated_by_role = VALUES(updated_by_role),
               updated_at = NOW()'
        );
        $update->execute([
            ':workspace_id' => CLINIC_SCHEDULE_WORKSPACE_ID,
            ':state_json' => $stateJson,
            ':revision' => $nextRevision,
            ':updated_by' => $actorName,
            ':updated_by_role' => $actorRole,
        ]);
    }

    $pdo->commit();
    json_response(200, [
        'ok' => true,
        'state' => $nextState,
        'revision' => $nextRevision,
        'updatedBy' => $actorName,
        'updatedByRole' => $actorRole,
        'updatedAt' => gmdate('c'),
    ]);
} catch (InvalidArgumentException $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($method === 'GET') {
        error_log('Stored clinic schedule failed validation.');
        json_response(500, ['ok' => false, 'error' => 'The shared clinic schedule could not be read.']);
    }
    json_response(400, ['ok' => false, 'error' => $e->getMessage()]);
} catch (DomainException $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    json_response(409, ['ok' => false, 'error' => $e->getMessage()]);
} catch (Throwable $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Clinic schedule endpoint failed: ' . $e->getMessage());
    json_response(500, ['ok' => false, 'error' => 'Could not access the shared clinic schedule.']);
}
