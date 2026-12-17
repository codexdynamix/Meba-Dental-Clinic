<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/whatsapp-reminders-lib.php';

function expect_whatsapp(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

$staff = [
    [
        'id' => 11,
        'name' => 'Dr. Ada Dentist',
        'role' => 'Dentist',
        'active' => 1,
        'whatsapp_phone_e164' => '+919876500001',
        'whatsapp_opted_in' => 1,
    ],
    [
        'id' => 12,
        'name' => 'Front Desk',
        'role' => 'Front desk',
        'active' => 1,
        'whatsapp_phone_e164' => '+919876500002',
        'whatsapp_opted_in' => 1,
    ],
    [
        'id' => 13,
        'name' => 'Practice Owner',
        'role' => 'Practice owner',
        'active' => 1,
        'whatsapp_phone_e164' => '+919876500001',
        'whatsapp_opted_in' => 1,
    ],
    [
        'id' => 14,
        'name' => 'Opted Out Staff',
        'role' => 'Front desk',
        'active' => 1,
        'whatsapp_phone_e164' => '+919876500004',
        'whatsapp_opted_in' => 0,
    ],
    [
        'id' => 15,
        'name' => 'Inactive Staff',
        'role' => 'Front desk',
        'active' => 0,
        'whatsapp_phone_e164' => '+919876500005',
        'whatsapp_opted_in' => 1,
    ],
];

$plan = clinic_whatsapp_internal_recipient_plan('dr. ada dentist', 'Patient Example', $staff);
expect_whatsapp($plan['providerStaffId'] === 11, 'Provider matching should ignore letter case and use the exact account name.');
expect_whatsapp(count($plan['recipients']) === 2, 'Only the assigned provider and opted-in front desk contact should receive alerts.');
expect_whatsapp($plan['recipients'][0]['audience'] === 'provider', 'The assigned provider should receive the provider audience message.');
expect_whatsapp($plan['recipients'][0]['patientName'] === 'Patient Example', 'Internal alerts should carry the patient name.');
expect_whatsapp($plan['recipients'][1]['audience'] === 'staff', 'The front desk should receive the staff audience message.');
expect_whatsapp(
    $plan['recipients'][0]['phone'] !== $plan['recipients'][1]['phone'],
    'A phone shared by the assigned provider and another account must not receive duplicate internal messages.'
);

$unmapped = clinic_whatsapp_internal_recipient_plan('Unknown Provider', 'Patient Example', $staff);
expect_whatsapp($unmapped['providerStaffId'] === null, 'Unmatched provider names must not be assigned to an arbitrary account.');
expect_whatsapp(
    !in_array('provider', array_column($unmapped['recipients'], 'audience'), true),
    'Unmatched providers must not receive a provider alert.'
);

$unoptedProvider = $staff;
$unoptedProvider[0]['whatsapp_opted_in'] = 0;
$noProviderAlert = clinic_whatsapp_internal_recipient_plan('Dr. Ada Dentist', 'Patient Example', $unoptedProvider);
expect_whatsapp($noProviderAlert['providerStaffId'] === 11, 'The assigned provider remains mapped when they have not opted in.');
expect_whatsapp(
    !in_array('provider', array_column($noProviderAlert['recipients'], 'audience'), true),
    'An assigned provider without opt-in must not receive an alert.'
);

$ambiguous = $staff;
$ambiguous[] = [
    'id' => 16,
    'name' => 'Dr. Ada Dentist',
    'role' => 'Dentist',
    'active' => 1,
    'whatsapp_phone_e164' => '+919876500006',
    'whatsapp_opted_in' => 1,
];
$ambiguousPlan = clinic_whatsapp_internal_recipient_plan('Dr. Ada Dentist', 'Patient Example', $ambiguous);
expect_whatsapp($ambiguousPlan['providerStaffId'] === null, 'Duplicate provider account names must not be mapped ambiguously.');
expect_whatsapp(
    count($ambiguousPlan['recipients']) === 1 && $ambiguousPlan['recipients'][0]['staffUserId'] === 12,
    'Ambiguous provider accounts must not be re-routed as generic staff alerts.'
);

$templateButtonReply = [
    'type' => 'button',
    'button' => ['payload' => 'request_reschedule', 'text' => 'Request reschedule'],
];
expect_whatsapp(
    clinic_whatsapp_is_reschedule_button_reply($templateButtonReply),
    'A matching patient template quick reply should be recognized.'
);
expect_whatsapp(
    clinic_whatsapp_is_reschedule_button_reply([
        'type' => 'button',
        'button' => ['payload' => 'Request reschedule', 'text' => 'Request reschedule'],
    ]),
    'The documented template button label should be accepted as the returned payload.'
);
expect_whatsapp(
    clinic_whatsapp_is_reschedule_button_reply([
        'type' => 'interactive',
        'interactive' => [
            'type' => 'button_reply',
            'button_reply' => ['id' => 'request_reschedule', 'title' => 'Request reschedule'],
        ],
    ]),
    'Interactive button replies with the reschedule ID should be recognized.'
);
expect_whatsapp(
    !clinic_whatsapp_is_reschedule_button_reply([
        'type' => 'text',
        'text' => ['body' => 'Request reschedule'],
    ]),
    'A typed text message must not be interpreted as a button tap.'
);
expect_whatsapp(
    !clinic_whatsapp_is_reschedule_button_reply([
        'type' => 'button',
        'button' => ['payload' => 'something_else', 'text' => 'Something else'],
    ]),
    'Other quick replies must not create reschedule requests.'
);

echo "WhatsApp reminder tests passed.\n";
