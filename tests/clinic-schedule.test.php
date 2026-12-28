<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/clinic-schedule-lib.php';

function expect_schedule(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

$backup = [
    'patients' => [[
        'id' => 'p1',
        'name' => 'Test Patient',
        'phone' => '+91 98765 43210',
        'email' => 'TEST@example.com',
        'notes' => 'must not be shared',
    ]],
    'appointments' => [[
        'id' => 'a1',
        'patientId' => 'p1',
        'date' => '2026-04-15',
        'time' => '09:30',
        'status' => 'Confirmed',
        'reminderConsentEventId' => 'consent-event-123',
        'provider' => 'Clinic Dentist',
        'duration' => 30,
        'procedure' => 'must not be shared',
        'address' => 'must not be shared',
    ]],
];

$state = clinic_schedule_normalize_state($backup);
expect_schedule(
    array_keys($state['patients'][0]) === ['id', 'name', 'phone', 'email'],
    'Patient normalization must only keep shared contact fields.'
);
expect_schedule(
    array_keys($state['appointments'][0]) === ['id', 'patientId', 'date', 'time', 'status', 'reminderConsentEventId', 'provider', 'duration'],
    'Appointment normalization must only keep shared schedule fields.'
);
expect_schedule(
    $state['appointments'][0]['reminderConsentEventId'] === 'consent-event-123',
    'Appointment normalization must preserve the consent event reference needed for server-side opt-in checks.'
);
expect_schedule($state['patients'][0]['email'] === 'test@example.com', 'Emails must be normalized.');
expect_schedule(
    clinic_schedule_merge_states($state, $state) === $state,
    'Identical backup records should merge idempotently.'
);

$conflictingState = $state;
$conflictingState['patients'][0]['phone'] = '+91 90000 00000';
$conflictRejected = false;
try {
    clinic_schedule_merge_states($state, $conflictingState);
} catch (DomainException $error) {
    $conflictRejected = true;
}
expect_schedule($conflictRejected, 'Conflicting records with the same ID must be rejected.');
$resolvedState = clinic_schedule_resolve_states($state, $conflictingState);
expect_schedule(
    $resolvedState['patients'][0]['phone'] === '+91 90000 00000',
    'An explicit resolution must use the chosen value for conflicting IDs.'
);
$serverOnlyState = clinic_schedule_normalize_state([
    'patients' => [['id' => 'p2', 'name' => 'Another Patient']],
    'appointments' => [['id' => 'a2', 'patientId' => 'p2', 'date' => '2026-04-16', 'time' => '10:00', 'status' => 'Confirmed', 'provider' => 'Clinic Dentist', 'duration' => 30]],
]);
$resolvedWithServerOnly = clinic_schedule_resolve_states(
    clinic_schedule_merge_states($state, $serverOnlyState),
    $conflictingState
);
expect_schedule(
    count($resolvedWithServerOnly['patients']) === 2 && count($resolvedWithServerOnly['appointments']) === 2,
    'Conflict resolution must keep non-conflicting server records.'
);

$duplicates = clinic_schedule_normalize_state([
    'patients' => [
        ['id' => 'p1', 'name' => 'Test Patient', 'phone' => '+91 98765 43210', 'email' => ''],
        ['id' => 'p2', 'name' => 'Test Patient', 'phone' => '9876543210', 'email' => ''],
    ],
    'appointments' => [
        ['id' => 'a1', 'patientId' => 'p1', 'date' => '2026-04-15', 'time' => '09:30', 'status' => 'Confirmed', 'provider' => 'Clinic Dentist', 'duration' => 30],
        ['id' => 'a2', 'patientId' => 'p2', 'date' => '2026-04-15', 'time' => '09:30', 'status' => 'Confirmed', 'provider' => 'Clinic Dentist', 'duration' => 30],
    ],
]);
$possibleDuplicates = clinic_schedule_possible_duplicates($duplicates);
expect_schedule(
    $possibleDuplicates === ['patients' => 1, 'appointments' => 1],
    'Possible duplicate contacts and appointments must be reported for review.'
);

$invalidTimeRejected = false;
try {
    clinic_schedule_normalize_state([
        'patients' => [['id' => 'p1', 'name' => 'Test Patient']],
        'appointments' => [[
            'id' => 'a1', 'patientId' => 'p1', 'date' => '2026-04-15',
            'time' => '9:30 AM', 'status' => 'Confirmed', 'provider' => '', 'duration' => 30,
        ]],
    ]);
} catch (InvalidArgumentException $error) {
    $invalidTimeRejected = true;
}
expect_schedule($invalidTimeRejected, 'Appointments with invalid local time values must be rejected.');

$invalidStatusRejected = false;
try {
    clinic_schedule_normalize_state([
        'patients' => [['id' => 'p1', 'name' => 'Test Patient']],
        'appointments' => [[
            'id' => 'a1', 'patientId' => 'p1', 'date' => '2026-04-15',
            'time' => '09:30', 'status' => 'Unknown', 'provider' => '', 'duration' => 30,
        ]],
    ]);
} catch (InvalidArgumentException $error) {
    $invalidStatusRejected = true;
}
expect_schedule($invalidStatusRejected, 'Unsupported appointment statuses must be rejected.');

$invalidConsentEventRejected = false;
try {
    clinic_schedule_normalize_state([
        'patients' => [['id' => 'p1', 'name' => 'Test Patient']],
        'appointments' => [[
            'id' => 'a1', 'patientId' => 'p1', 'date' => '2026-04-15',
            'time' => '09:30', 'status' => 'Confirmed', 'provider' => '', 'duration' => 30,
            'reminderConsentEventId' => 'invalid',
        ]],
    ]);
} catch (InvalidArgumentException $error) {
    $invalidConsentEventRejected = true;
}
expect_schedule($invalidConsentEventRejected, 'Malformed consent event references must be rejected.');

echo "Clinic schedule tests passed.\n";
