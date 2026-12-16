# MEBA backoffice authentication and WhatsApp reminders

## Staff access

The admin page and its JavaScript/CSS assets require a server-side staff session. Configure the existing database connection in the private `api/config.local.php` file or environment variables. Do not put credentials in this repository. The Node preview server intentionally returns `503` for staff pages and private data APIs; use the authenticated PHP routes on the Hostinger deployment for backoffice access.

Before opening `/admin` for the first time, set a unique, high-entropy `staff_setup_token` in the private config. The first owner uses that token once to create the initial Practice owner account. Remove/rotate the setup token after setup. The owner can create further staff accounts in **Team & access**; each account gets a separate username and password. Passwords must be at least 8 characters and are stored as password hashes.

Staff can sign in with their username or registered email. The **Forgot password?** flow sends a single-use, 30-minute reset link to the registered email; configure Hostinger's PHP `mail()` sender for delivery. Staff sessions use an HttpOnly, SameSite cookie, CSRF tokens for state-changing API calls, and a 30-minute idle timeout. Existing server-backed accounting, enquiry, document, and staff endpoints require a session and use the authenticated role rather than a role supplied by the browser.

## WhatsApp configuration

The integration is **off by default**. Add these values only to the private server config/environment. Never commit tokens or secrets:

- `whatsapp_enabled`: `true` only after all Meta setup below is complete.
- `whatsapp_access_token`: a production WhatsApp Cloud API access token.
- `whatsapp_phone_number_id`: the ID for the registered MEBA phone number (not the displayed phone number).
- `whatsapp_app_secret`: the Meta app secret used to validate webhook signatures.
- `whatsapp_webhook_verify_token`: a random secret chosen for webhook verification.
- `whatsapp_template_name` and `whatsapp_template_language`: must exactly match Meta's approved Utility template.
- `whatsapp_graph_api_version`: supported Graph API version, for example `v24.0`.
- `whatsapp_default_country_code`: defaults to `+91` for 10-digit Indian numbers.
- `clinic_timezone`: defaults to `Asia/Kolkata`.

Create and get approval for a WhatsApp Utility template named `meba_appointment_reminder` with this body (two text parameters):

> MEBA Dental Clinic: reminder about your appointment on {{1}} at {{2}}. Reply STOP to opt out.

The sender supplies the appointment's local date and time as those two parameters. It deliberately sends no patient name, procedure, or clinical information. Confirm the final wording and language in Meta before enabling sends.

Configure the Meta webhook callback as `https://<clinic-domain>/api/whatsapp-webhook` with the configured verification token, and subscribe the app to the `messages` field. Inbound `STOP`, `STOP ALL`, `UNSUBSCRIBE`, `CANCEL`, `END`, and `QUIT` messages record opt-out and cancel queued reminders. The POST webhook verifies `X-Hub-Signature-256` against the app secret.

The backoffice appointment form includes an unchecked consent confirmation. Only an explicit confirmation makes an authenticated server request to record an opt-in event; appointment sync cannot change consent state, so replaying an old event cannot undo a later STOP. The appointment sync sends only an ID, patient phone, local date/time, status, and consent event ID to the reminder database.

## Scheduled sender

Configure a Hostinger cron job to run `cron/send-whatsapp-reminders.php` with the site's PHP CLI once per minute. It sends due, confirmed appointments at 24 hours and 2 hours before the appointment, uses an idempotent database key per appointment/time/offset, and retries transient failures up to five times. Sends remain disabled until `whatsapp_enabled` and all required credentials/template settings are present.

## Important deployment limitation

This repository currently keeps the primary appointment and patient records in each browser's local storage. The new server sync supports the reminder queue but does **not** make the clinic schedule a shared, server-authoritative record; local clinical records also are not isolated by the new PHP sessions or server role checks. Do not use this as a secure multi-staff clinical system or treat multi-staff reminder coverage as complete until appointment/patient storage and role enforcement are migrated to the server and the live site is deployed and tested. This change does not deploy to Hostinger, create/approve the Meta template, configure the webhook/cron, or turn on sending.
