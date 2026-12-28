# MEBA backoffice authentication and WhatsApp reminders

## Staff access

The admin page and its JavaScript/CSS assets require a server-side staff session. Configure the existing database connection in the private `api/config.local.php` file or environment variables. Do not put credentials in this repository. The Node preview server intentionally returns `503` for staff pages and private data APIs; use the authenticated PHP routes on the Hostinger deployment for backoffice access.

Before opening `/admin` for the first time, set a unique, high-entropy `staff_setup_token` in the private config. The first owner uses that token once to create the initial Practice owner account. Remove/rotate the setup token after setup. The owner can create further staff accounts in **Team & access**; each account gets a separate username and password. Passwords must be at least 8 characters and are stored as password hashes.

Staff can sign in with their username or registered email. The **Forgot password?** flow sends a single-use, 30-minute reset link to the registered email; configure Hostinger's PHP `mail()` sender for delivery. Staff sessions use an HttpOnly, SameSite cookie, CSRF tokens for state-changing API calls, and a 30-minute idle timeout. Existing server-backed accounting, enquiry, document, and staff endpoints require a session and use the authenticated role rather than a role supplied by the browser.

## WhatsApp configuration

The integration is **off by default**. Add these values only to the private server config/environment. Never commit tokens or secrets:

- `whatsapp_enabled`: `true` only after all Meta setup below is complete.
- `whatsapp_access_token`: a production WhatsApp Cloud API access token.
- `whatsapp_phone_number_id`: defaults to the phone-number ID currently registered for MEBA in Meta; private config/environment can override it if the clinic changes numbers.
- `whatsapp_app_secret`: the Meta app secret used to validate webhook signatures.
- `whatsapp_webhook_verify_token`: a random secret chosen for webhook verification.
- Approved template names default to the seven Meta-approved MEBA templates listed below. Private config/environment values can override them if Meta renames or replaces a template.
- Keep access tokens and app secrets only in the private server config; never put credentials in the repository.
- `whatsapp_template_language`: the language code used by all configured templates.
- `whatsapp_graph_api_version`: supported Graph API version, for example `v24.0`.
- `whatsapp_default_country_code`: defaults to `+91` for 10-digit Indian numbers.
- `clinic_timezone`: defaults to `Asia/Kolkata`.

All seven MEBA templates were verified in WhatsApp Manager on 2026-12-27 as **Active - Quality pending**. They are approved for use; their quality rating has not yet been assigned. Patient reminders use local date and time as two text parameters. Provider and staff alerts use patient name, local date, and local time as three parameters; they contain no procedure or clinical notes.

The patient reminder uses local date and time as `{{1}}` and `{{2}}` and includes a “Request reschedule” quick-reply button with payload `request_reschedule`. The webhook creates a pending staff request only when that reply is in context of a matching, sent reminder for a still-confirmed upcoming appointment.

### Patient appointment update templates

These patient update templates use `{{1}}` for the clinic-local appointment date and `{{2}}` for the clinic-local time; example values are `Thu, 24 Dec 2026` and `10:30 AM`. They are wired into the backoffice inbox, but can only be sent after the matching template is approved, its exact name is configured privately, WhatsApp sending is enabled, and patient opt-in is recorded:

- **Offer a staff-checked time** — “MEBA Dental Clinic: Our team can offer you an appointment on {{1}} at {{2}}. Please reply to let us know if this time works. We will update your appointment only after you confirm.”
- **Confirm an agreed reschedule** — “MEBA Dental Clinic: As agreed with our team, your appointment has been rescheduled to {{1}} at {{2}}. Please contact us if you need help.”
- **Confirm a cancellation** — “MEBA Dental Clinic: Your appointment scheduled for {{1}} at {{2}} has been cancelled. Contact our clinic if you would like help arranging another visit.”
- **Confirm a new booking** — “MEBA Dental Clinic: Your appointment is confirmed for {{1}} at {{2}}. Please contact our clinic if you need help.”

The offer-time message must only be sent after staff personally verify availability; it asks the patient to confirm and does not hold or change a slot. The backoffice requires an explicit staff confirmation for each action. Send the reschedule confirmation only after the patient agrees and staff manually update and sync the schedule. Cancellation and new-booking confirmations likewise require a staff-confirmed, synced schedule change. The server verifies opt-in, conversation access/status, appointment-to-patient matching, appointment status, and the required staff assertions before sending. The server cannot independently check Meta approval, so do not configure an unapproved template name.

Practice owner and Front desk can also send a new-booking confirmation from the Schedule list without an existing inbox conversation. The appointment must be synced, confirmed, future-dated, and linked to the active opt-in event; staff must confirm the schedule before the send. Each appointment confirmation is recorded as a one-time attempt, including rejected or uncertain outcomes, and cannot be retried. Check the WhatsApp inbox and provider delivery status before taking any follow-up action.

Configure the Meta webhook callback as `https://<clinic-domain>/api/whatsapp-webhook` with the configured verification token, and subscribe the app to the `messages` field. Inbound `STOP`, `STOP ALL`, `UNSUBSCRIBE`, `CANCEL`, `END`, and `QUIT` messages record opt-out and cancel queued reminders. The POST webhook verifies `X-Hub-Signature-256` against the app secret.

When a patient taps “Request reschedule,” the webhook verifies that the reply came from the phone number on the sent patient reminder and that the appointment is still confirmed and upcoming. Practice owner and Front desk accounts can review pending requests on the backoffice Schedule page. Staff contact the patient, manually update the appointment if an agreed time is available, then mark the request handled; the button does not change the appointment or send an automatic reply.

## Shared WhatsApp inbox

The backoffice **WhatsApp inbox** stores inbound patient messages by phone number and deduplicates webhook retries using the WhatsApp message ID. It stores media IDs and metadata, then retrieves attachments through an authenticated endpoint that enforces the same conversation access rules as the inbox; media is not exposed as a public file. Meta media IDs for inbound attachments expire after seven days, so older media may no longer be available. Staff can send JPEG, PNG, WebP, MP4, 3GP, AAC, AMR, MP3, M4A, OGG, TXT, PDF, DOC, DOCX, XLS, XLSX, PPT, and PPTX attachments, subject to WhatsApp and server upload limits. The Practice owner grants inbox access per staff account in **Team & access**. Enabled staff can read conversations assigned to them; Practice owner and enabled Front desk accounts can view and assign conversations. Assignment changes, status changes, and staff replies are recorded in the inbox audit table. Revoking a staff member's access clears their current assignments.

Staff press **Select** in the conversation header to reveal per-message checkboxes, then can hide selected messages from the clinic inbox or prepare a text-only forward to another eligible open conversation. Forwarded text is placed in the destination composer for review and is not sent until staff presses **Send**. Hiding a message does not remove it from WhatsApp or the patient's device. The [WhatsApp Cloud API message reference](https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages) does not expose message-edit or remote-delete operations, so those actions are not offered.

Every inbound conversation is marked for human handling. The bot classifies common booking, reschedule, cancellation, and human-support intents, sends an acknowledgment, and presents an interactive topic menu for unknown messages. Those replies are queued and deduplicated with inbound message storage. Practice owner and enabled Front desk accounts can see and assign new conversations; enabled staff can read conversations assigned to them. The acknowledgments do not notify a staff member outside the shared inbox, so the owner/front desk must monitor and assign new conversations.

Staff must verify appointment availability and agree a time with the patient before manually changing the schedule; the inbox bot does not book, reschedule, or select appointment times. Staff replies are sent through the clinic's configured WhatsApp Business number, never a staff member's personal number. Free-form replies are disabled after the WhatsApp 24-hour customer-service window expires; restarting a conversation then requires an approved WhatsApp template. The inbox selector supports the patient reminder and four patient appointment updates. Manual reminders require a synced, confirmed future appointment, recorded opt-in, and no existing scheduled, sent, or unresolved reminder for that appointment; the scheduled sender remains responsible for queued reminders.

Inbound delivery and outbound replies require the live Meta webhook, a registered phone number, a valid access token, and `whatsapp_enabled=true`. Keep sending disabled until Meta registration, billing, webhook verification, and the clinic's operational checks are complete. Inbox message bodies, media identifiers/metadata, bot-reply bodies/payloads/phone numbers, and conversation previews are redacted after 365 days by `cron/purge-whatsapp-inbox.php`. The daily purge preserves WhatsApp message IDs and delivery/audit metadata for deduplication and review; it does not delete conversation contact records, consent history, or reschedule requests. WhatsApp Cloud API does not provide an endpoint to retract a sent message from a patient's chat, so the inbox does not offer “delete for everyone” or forwarding controls.

### Current production rollout status

The WhatsApp inbox is deployed to Hostinger. A read-only production check on 2026-12-27 reported `sendingEnabled=false` and all four patient-update templates unavailable; this release adds the approved template names as defaults. Verify the live template-availability flags, Meta credentials, phone-number ID, webhook, and cron before enabling sends. The owner/front desk readiness response exposes only boolean configured/not-configured flags, never credential values. No WhatsApp test message has been sent.

The backoffice appointment form includes an unchecked patient-consent confirmation. Only an explicit confirmation makes an authenticated server request to record an opt-in event; appointment sync cannot change consent state, so replaying an old event cannot undo a later STOP. Patient reminders require that patient opt-in. Provider and staff reminders require a separate owner-recorded opt-in and a WhatsApp number on the staff account. Provider matching uses the appointment's assigned provider name and an active provider account; clinic-team alerts go to opted-in Practice owner and Front desk accounts, excluding the assigned provider. All three groups use the 24-hour and 2-hour offsets.

The appointment reminder sync sends appointment ID/date/time/status, patient name and phone, patient consent event ID, and assigned provider name. Patient names are retained in internal reminder queue rows only until delivery, cancellation, or final failure. No procedure, clinical notes, or chart data are included.

## Shared schedule migration

The backoffice **Settings → Shared schedule & device backups** workflow can export a device backup containing only patient name, phone, email, and appointment date/time, status, provider, and duration. It excludes clinical notes, charts, prescriptions, imaging, procedure details, home addresses, and access notes. A Practice owner can select reviewed backups from up to 49 other devices; the current browser's schedule is included automatically. Imports add records without deleting existing server data, reject conflicting IDs, and ask for confirmation when possible duplicate contacts or appointments are detected. Possible duplicates are kept separate; the workflow does not automatically merge people or appointments.

The schedule API requires an authenticated staff session and CSRF validation for writes. Reads are available to clinic roles; schedule sync writes are limited to Practice owner and Front desk, while backup imports and conflict resolution are Practice owner-only. Revision checks reject stale writes instead of overwriting newer server state. If records conflict, export both copies and review them; an owner can then explicitly choose this browser's or the shared copy's values for conflicting records, while non-conflicting records are retained. The API creates `clinic_schedule_state` automatically; `database/schema.sql` also includes its definition.

## Scheduled sender

Configure a Hostinger cron job to run `cron/send-whatsapp-reminders.php` with the site's PHP CLI once per minute only after templates and setup are approved. It sends queued bot acknowledgments and menu replies, then due, confirmed appointments at 24 hours and 2 hours before the appointment. Reminder sends use an idempotent database key per appointment/time/offset/audience/recipient and retry explicit Meta rate-limit responses up to five times. Bot replies use the same rate-limit retry policy. Ambiguous send outcomes and stale in-progress sends are marked for staff verification rather than automatically resent, to avoid duplicate patient messages. Reminder delivery remains disabled unless `whatsapp_enabled`, credentials, and all three reminder template names are configured. Bot replies require `whatsapp_enabled` and WhatsApp credentials but do not depend on reminder template configuration.

Separately, configure `cron/purge-whatsapp-inbox.php` to run once daily. This cleanup does not send messages and runs independently of the WhatsApp sending switch.

## Important deployment limitation

Patient charts and other clinical/operational records remain in each browser's local storage and are not isolated by the PHP staff sessions or server role checks. Only the explicitly listed schedule/contact projection is shared. Do not use this as a secure multi-staff clinical system or treat multi-staff reminder coverage as complete until the full patient record and role-enforcement model is migrated and tested. Pushing to `main` deploys code through GitHub Actions, but it does not configure private server credentials, Meta webhook subscriptions, Hostinger cron jobs, or turn on sending.
