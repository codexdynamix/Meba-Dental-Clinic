<?php
declare(strict_types=1);

function clinic_whatsapp_internal_recipient_plan(string $providerName, string $patientName, array $staff): array
{
    $providerMatches = array_values(array_filter($staff, static function (array $member) use ($providerName): bool {
        return trim($providerName) !== ''
            && in_array((string)($member['role'] ?? ''), ['Practice owner', 'Dentist', 'Dental hygienist'], true)
            && strcasecmp(trim((string)($member['name'] ?? '')), trim($providerName)) === 0
            && (bool)($member['active'] ?? false);
    }));
    $provider = count($providerMatches) === 1 ? $providerMatches[0] : null;
    $providerId = $provider ? (int)$provider['id'] : null;
    $excludedPhones = [];
    $providerMatchIds = [];
    $recipients = [];

    foreach ($providerMatches as $providerMatch) {
        $providerMatchIds[(int)$providerMatch['id']] = true;
        $providerPhone = (string)($providerMatch['whatsapp_phone_e164'] ?? '');
        if ($providerPhone !== '') {
            $excludedPhones[$providerPhone] = true;
        }
    }

    if ($provider) {
        $providerPhone = (string)($provider['whatsapp_phone_e164'] ?? '');
        if ((bool)($provider['whatsapp_opted_in'] ?? false) && $providerPhone !== '') {
            $recipients[] = [
                'audience' => 'provider',
                'staffUserId' => $providerId,
                'phone' => $providerPhone,
                'patientName' => $patientName,
            ];
        }
    }

    foreach ($staff as $member) {
        $role = (string)($member['role'] ?? '');
        $phone = (string)($member['whatsapp_phone_e164'] ?? '');
        if (!(bool)($member['active'] ?? false)
            || !(bool)($member['whatsapp_opted_in'] ?? false)
            || !in_array($role, ['Practice owner', 'Front desk'], true)
            || isset($providerMatchIds[(int)($member['id'] ?? 0)])
            || $phone === ''
            || isset($excludedPhones[$phone])) {
            continue;
        }
        $excludedPhones[$phone] = true;
        $recipients[] = [
            'audience' => 'staff',
            'staffUserId' => (int)$member['id'],
            'phone' => $phone,
            'patientName' => $patientName,
        ];
    }

    return [
        'providerStaffId' => $providerId,
        'recipients' => $recipients,
    ];
}

function clinic_whatsapp_reschedule_button_payload(array $message): string
{
    if (($message['type'] ?? '') === 'button') {
        return trim((string)($message['button']['payload'] ?? ''));
    }
    if (($message['type'] ?? '') === 'interactive'
        && ($message['interactive']['type'] ?? '') === 'button_reply') {
        return trim((string)($message['interactive']['button_reply']['id'] ?? ''));
    }
    return '';
}

function clinic_whatsapp_is_reschedule_button_reply(array $message): bool
{
    $type = (string)($message['type'] ?? '');
    if (!in_array($type, ['button', 'interactive'], true)) {
        return false;
    }

    return in_array(
        strtolower(clinic_whatsapp_reschedule_button_payload($message)),
        ['request_reschedule', 'request reschedule'],
        true
    );
}
