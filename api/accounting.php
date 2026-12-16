<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

const WORKSPACE_ID = 'meba-default';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$staff = require_staff_session($method !== 'GET');

try {
    $pdo = get_pdo();

    if ($method === 'GET') {
        $stmt = $pdo->prepare(
            'SELECT state_json, updated_by, updated_by_role, updated_at
             FROM clinic_accounting_state
             WHERE workspace_id = :ws
             LIMIT 1'
        );
        $stmt->execute([':ws' => WORKSPACE_ID]);
        $row = $stmt->fetch();

        if (!$row) {
            json_response(200, ['ok' => true, 'state' => null]);
        }

        $decodedState = json_decode((string)$row['state_json'], true);
        if (!is_array($decodedState)) {
            $decodedState = null;
        }

        json_response(200, [
            'ok' => true,
            'state' => $decodedState,
            'updatedBy' => (string)$row['updated_by'],
            'updatedByRole' => (string)$row['updated_by_role'],
            'updatedAt' => gmdate('c', strtotime((string)$row['updated_at']) ?: time()),
        ]);
    }

    if ($method === 'POST') {
        $body = read_json_body();
        $scope = clean_line($body['scope'] ?? 'general');
        $actorName = (string)$staff['name'];
        $actorRole = (string)$staff['role'];
        $state = $body['state'] ?? null;

        if (
            $actorName === '' ||
            !in_array($actorRole, ALLOWED_ROLES, true) ||
            !is_array($state) ||
            !isset($state['accountingExpenses']) || !is_array($state['accountingExpenses']) ||
            !isset($state['accountingGoals']) || !is_array($state['accountingGoals']) ||
            !isset($state['accountingGoalEntries']) || !is_array($state['accountingGoalEntries']) ||
            !isset($state['accountingBudgets']) || !is_array($state['accountingBudgets']) ||
            !isset($state['accountingSettings']) || !is_array($state['accountingSettings']) ||
            !isset($state['accountingAudit']) || !is_array($state['accountingAudit'])
        ) {
            json_response(400, ['ok' => false, 'error' => 'Invalid accounting payload.']);
        }

        if (!in_array($actorRole, WRITE_ROLES, true)) {
            json_response(403, [
                'ok' => false,
                'error' => "{$actorRole} access is read-only for accounting changes.",
            ]);
        }

        if (in_array($scope, OWNER_ONLY_SCOPES, true) && $actorRole !== 'Practice owner') {
            json_response(403, [
                'ok' => false,
                'error' => 'Only a Practice owner can update budgets, balances, or delete goals.',
            ]);
        }

        $stateJson = json_encode($state, JSON_UNESCAPED_UNICODE);
        if (!is_string($stateJson)) {
            json_response(400, ['ok' => false, 'error' => 'Could not serialize accounting state.']);
        }

        $stmt = $pdo->prepare(
            'INSERT INTO clinic_accounting_state (workspace_id, state_json, updated_by, updated_by_role, updated_at)
             VALUES (:ws, :state_json, :updated_by, :updated_by_role, NOW())
             ON DUPLICATE KEY UPDATE
               state_json = VALUES(state_json),
               updated_by = VALUES(updated_by),
               updated_by_role = VALUES(updated_by_role),
               updated_at = NOW()'
        );
        $stmt->execute([
            ':ws' => WORKSPACE_ID,
            ':state_json' => $stateJson,
            ':updated_by' => $actorName,
            ':updated_by_role' => $actorRole,
        ]);

        $latestAudits = array_slice($state['accountingAudit'], 0, 15);
        $auditStmt = $pdo->prepare(
            'INSERT IGNORE INTO clinic_accounting_audit
              (id, workspace_id, occurred_on, action, record_type, record_id, details, actor_name, actor_role)
             VALUES
              (:id, :ws, :occurred_on, :action, :record_type, :record_id, :details, :actor_name, :actor_role)'
        );

        foreach ($latestAudits as $entry) {
            if (!is_array($entry) || empty($entry['id']) || empty($entry['action'])) {
                continue;
            }
            $auditStmt->execute([
                ':id' => clean_line($entry['id']),
                ':ws' => WORKSPACE_ID,
                ':occurred_on' => clean_line($entry['date'] ?? date('Y-m-d')),
                ':action' => clean_line($entry['action']),
                ':record_type' => clean_line($entry['recordType'] ?? 'Record'),
                ':record_id' => clean_line($entry['recordId'] ?? ''),
                ':details' => (string)($entry['details'] ?? ''),
                ':actor_name' => clean_line($entry['actorName'] ?? $actorName),
                ':actor_role' => clean_line($entry['actorRole'] ?? $actorRole),
            ]);
        }

        json_response(200, [
            'ok' => true,
            'updatedBy' => $actorName,
            'updatedByRole' => $actorRole,
            'updatedAt' => gmdate('c'),
        ]);
    }

    json_response(405, ['ok' => false, 'error' => 'Method not allowed.']);
} catch (Throwable $e) {
    json_response(500, ['ok' => false, 'error' => 'Could not access accounting data in MySQL.']);
}
