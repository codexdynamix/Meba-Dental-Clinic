<?php
declare(strict_types=1);

function clinic_schedule_text($value, int $maxLength, bool $required = false): string
{
    if (!is_string($value) && !is_numeric($value)) {
        throw new InvalidArgumentException('Invalid schedule record.');
    }

    $text = trim(str_replace(["\r", "\n", "\0"], ' ', (string)$value));
    if (($required && $text === '') || strlen($text) > $maxLength) {
        throw new InvalidArgumentException('Invalid schedule record.');
    }

    return $text;
}

function clinic_schedule_id($value): string
{
    $id = clinic_schedule_text($value, 64, true);
    if (!preg_match('/^[A-Za-z0-9_-]+$/', $id)) {
        throw new InvalidArgumentException('Invalid schedule record.');
    }
    return $id;
}

function clinic_schedule_normalize_state($state): array
{
    if (
        !is_array($state) ||
        !isset($state['patients']) || !is_array($state['patients']) ||
        !isset($state['appointments']) || !is_array($state['appointments']) ||
        count($state['patients']) > 10000 ||
        count($state['appointments']) > 20000
    ) {
        throw new InvalidArgumentException('Invalid schedule backup.');
    }

    $patients = [];
    foreach ($state['patients'] as $patient) {
        if (!is_array($patient)) {
            throw new InvalidArgumentException('Invalid schedule backup.');
        }

        $normalized = [
            'id' => clinic_schedule_id($patient['id'] ?? null),
            'name' => clinic_schedule_text($patient['name'] ?? null, 160, true),
            'phone' => clinic_schedule_text($patient['phone'] ?? '', 40),
            'email' => strtolower(clinic_schedule_text($patient['email'] ?? '', 160)),
        ];
        if ($normalized['email'] !== '' && !filter_var($normalized['email'], FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException('Invalid schedule backup.');
        }

        $id = $normalized['id'];
        if (isset($patients[$id]) && $patients[$id] !== $normalized) {
            throw new DomainException('The backup contains conflicting patient records with the same ID.');
        }
        $patients[$id] = $normalized;
    }

    $appointments = [];
    foreach ($state['appointments'] as $appointment) {
        if (!is_array($appointment)) {
            throw new InvalidArgumentException('Invalid schedule backup.');
        }

        $date = clinic_schedule_text($appointment['date'] ?? null, 10, true);
        $dateValue = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        $time = clinic_schedule_text($appointment['time'] ?? null, 5, true);
        if (
            !$dateValue || $dateValue->format('Y-m-d') !== $date ||
            !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/', $time)
        ) {
            throw new InvalidArgumentException('Invalid schedule backup.');
        }

        $duration = filter_var($appointment['duration'] ?? null, FILTER_VALIDATE_INT);
        if ($duration === false || $duration < 5 || $duration > 480) {
            throw new InvalidArgumentException('Invalid schedule backup.');
        }

        $consentEventId = clinic_schedule_text($appointment['reminderConsentEventId'] ?? '', 80);
        if ($consentEventId !== '' && !preg_match('/^[A-Za-z0-9._:-]{8,80}$/', $consentEventId)) {
            throw new InvalidArgumentException('Invalid schedule backup.');
        }

        $normalized = [
            'id' => clinic_schedule_id($appointment['id'] ?? null),
            'patientId' => clinic_schedule_id($appointment['patientId'] ?? null),
            'date' => $date,
            'time' => $time,
            'status' => clinic_schedule_text($appointment['status'] ?? null, 32, true),
            'reminderConsentEventId' => $consentEventId,
            'provider' => clinic_schedule_text($appointment['provider'] ?? '', 160),
            'duration' => $duration,
        ];
        if (!in_array($normalized['status'], ['Confirmed', 'Checked in', 'Pending', 'Postponed', 'Cancelled', 'No-show', 'Completed'], true)) {
            throw new InvalidArgumentException('Invalid schedule backup.');
        }
        $id = $normalized['id'];
        if (isset($appointments[$id]) && $appointments[$id] !== $normalized) {
            throw new DomainException('The backup contains conflicting appointments with the same ID.');
        }
        $appointments[$id] = $normalized;
    }

    foreach ($appointments as $appointment) {
        if (!isset($patients[$appointment['patientId']])) {
            throw new InvalidArgumentException('Each appointment must reference a patient in the same backup.');
        }
    }

    ksort($patients, SORT_STRING);
    ksort($appointments, SORT_STRING);
    return [
        'patients' => array_values($patients),
        'appointments' => array_values($appointments),
    ];
}

function clinic_schedule_merge_states(array $left, array $right): array
{
    $merged = ['patients' => [], 'appointments' => []];
    foreach (['patients', 'appointments'] as $collection) {
        $key = 'id';
        foreach (array_merge($left[$collection], $right[$collection]) as $record) {
            $id = $record[$key];
            if (isset($merged[$collection][$id]) && $merged[$collection][$id] !== $record) {
                $kind = $collection === 'patients' ? 'patient records' : 'appointments';
                throw new DomainException("The selected backups contain conflicting {$kind} with the same ID.");
            }
            $merged[$collection][$id] = $record;
        }
        ksort($merged[$collection], SORT_STRING);
        $merged[$collection] = array_values($merged[$collection]);
    }
    if (count($merged['patients']) > 10000 || count($merged['appointments']) > 20000) {
        throw new InvalidArgumentException('Merged schedule exceeds the record limit.');
    }

    $patientIds = [];
    foreach ($merged['patients'] as $patient) {
        $patientIds[$patient['id']] = true;
    }
    foreach ($merged['appointments'] as $appointment) {
        if (!isset($patientIds[$appointment['patientId']])) {
            throw new DomainException('An appointment references a patient missing from the merged backups.');
        }
    }

    return $merged;
}

function clinic_schedule_resolve_states(array $current, array $chosen): array
{
    $resolved = ['patients' => [], 'appointments' => []];
    foreach (['patients', 'appointments'] as $collection) {
        foreach ($current[$collection] as $record) {
            $resolved[$collection][$record['id']] = $record;
        }
        foreach ($chosen[$collection] as $record) {
            $resolved[$collection][$record['id']] = $record;
        }
        ksort($resolved[$collection], SORT_STRING);
        $resolved[$collection] = array_values($resolved[$collection]);
    }
    if (count($resolved['patients']) > 10000 || count($resolved['appointments']) > 20000) {
        throw new InvalidArgumentException('Resolved schedule exceeds the record limit.');
    }

    $patientIds = [];
    foreach ($resolved['patients'] as $patient) {
        $patientIds[$patient['id']] = true;
    }
    foreach ($resolved['appointments'] as $appointment) {
        if (!isset($patientIds[$appointment['patientId']])) {
            throw new DomainException('An appointment references a patient missing from the resolved schedule.');
        }
    }

    return $resolved;
}

function clinic_schedule_possible_duplicates(array $state): array
{
    $patientKeys = [];
    $patientPhones = [];
    $duplicatePatients = 0;
    foreach ($state['patients'] as $patient) {
        $name = strtolower(trim($patient['name']));
        $phoneDigits = preg_replace('/\D+/', '', $patient['phone']) ?? '';
        if (strlen($phoneDigits) === 10) {
            $phoneDigits = '91' . $phoneDigits;
        }
        $email = strtolower(trim($patient['email']));
        $contact = $phoneDigits !== '' ? 'phone:' . $phoneDigits : ($email !== '' ? 'email:' . $email : '');
        if ($name !== '' && $contact !== '') {
            $key = $name . '|' . $contact;
            if (isset($patientKeys[$key])) {
                $duplicatePatients++;
            } else {
                $patientKeys[$key] = true;
            }
        }
        $patientPhones[$patient['id']] = $phoneDigits;
    }

    $appointmentKeys = [];
    $duplicateAppointments = 0;
    foreach ($state['appointments'] as $appointment) {
        $patientKey = $patientPhones[$appointment['patientId']] ?? '';
        $provider = strtolower(trim($appointment['provider']));
        if ($patientKey === '') {
            $patientKey = 'id:' . $appointment['patientId'];
        }
        $key = implode('|', [
            $patientKey,
            $appointment['date'],
            $appointment['time'],
            $provider,
        ]);
        if (isset($appointmentKeys[$key])) {
            $duplicateAppointments++;
        } else {
            $appointmentKeys[$key] = true;
        }
    }

    return [
        'patients' => $duplicatePatients,
        'appointments' => $duplicateAppointments,
    ];
}
