import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const FORM_ORIGIN = process.env.FORM_ORIGIN || 'https://meba.dental';
const RECIPIENTS = ['meba9893@gmail.com', 'codexdynamix@gmail.com'];

const ALLOWED_ROLES = new Set([
  'Practice owner',
  'Front desk',
  'Dentist',
  'Dental hygienist',
]);
const WRITE_ROLES = new Set(['Practice owner', 'Front desk']);
const OWNER_ONLY_SCOPES = new Set(['settings', 'budgets', 'delete-goal']);
const ALLOWED_ENQUIRY_STATUSES = new Set(['New', 'Contacted', 'Scheduled', 'Archived']);

const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'backoffice-state.json');

function loadStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      return {
        accounting: parsed.accounting ?? null,
        enquiries: Array.isArray(parsed.enquiries) ? parsed.enquiries : [],
        documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      };
    }
  } catch (err) {
    console.warn('[backoffice] Could not read persisted state, starting fresh:', err?.message);
  }
  return {
    accounting: null,
    enquiries: [],
    documents: [],
  };
}

let store = loadStore();

function saveStore() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.warn('[backoffice] Could not persist state to disk:', err?.message);
  }
}

const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '256kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function wantsJson(req) {
  const accept = String(req.get('accept') ?? '');
  const contentType = String(req.get('content-type') ?? '');
  const requestedWith = String(req.get('x-requested-with') ?? '');
  return (
    accept.toLowerCase().includes('application/json') ||
    contentType.toLowerCase().includes('application/json') ||
    requestedWith.toLowerCase() === 'xmlhttprequest'
  );
}

function respondAppointment(req, res, status, payload) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (wantsJson(req)) {
    return res.status(status).json(payload);
  }

  const ok = Boolean(payload?.ok);
  return res.redirect(303, `./index.html?${ok ? 'sent=1' : 'error=1'}#appointment`);
}

function cleanLine(value) {
  return String(value ?? '')
    .replace(/[\r\n\0]/g, '')
    .trim();
}

function isValidEmail(email) {
  if (!email || email.length > 120) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isDelivered(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.success === true || payload.success === 'true') return true;
  const message = String(payload.message ?? '');
  return message.toLowerCase().includes('activ');
}

async function deliverTo(inbox, payload) {
  const url = `https://formsubmit.co/ajax/${encodeURIComponent(inbox)}`;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: FORM_ORIGIN,
        Referer: `${FORM_ORIGIN}/`,
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const parsed = await response.json().catch(() => null);
    return isDelivered(parsed);
  } catch {
    return false;
  }
}

app.all('/send-appointment.php', async (req, res) => {
  if (req.method !== 'POST') {
    return respondAppointment(req, res, 405, {
      ok: false,
      error: 'Please use the appointment form.',
    });
  }

  const data = req.body && typeof req.body === 'object' ? req.body : {};

  if (cleanLine(data.company) !== '') {
    return respondAppointment(req, res, 200, { ok: true });
  }

  const name = cleanLine(data.name);
  const phone = cleanLine(data.phone);
  const email = cleanLine(data.email);
  const note = String(data.note ?? '').trim();

  if (name.length < 2 || name.length > 80) {
    return respondAppointment(req, res, 400, {
      ok: false,
      error: 'Please enter your name.',
    });
  }

  if (!/^[+\d][\d\s().-]{6,23}$/.test(phone)) {
    return respondAppointment(req, res, 400, {
      ok: false,
      error: 'Please enter a valid phone number.',
    });
  }

  if (!isValidEmail(email)) {
    return respondAppointment(req, res, 400, {
      ok: false,
      error: 'Please enter a valid email address.',
    });
  }

  if (note.length > 1000) {
    return respondAppointment(req, res, 400, {
      ok: false,
      error: 'Please keep your note a little shorter.',
    });
  }

  const nowIso = new Date().toISOString();
  const enquiry = {
    id: `enq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    phone,
    email,
    note,
    status: 'New',
    source: 'Website form',
    createdAt: nowIso,
    updatedAt: nowIso,
    appointmentId: null,
  };

  store.enquiries.unshift(enquiry);
  if (store.enquiries.length > 500) {
    store.enquiries = store.enquiries.slice(0, 500);
  }
  saveStore();

  const noteBody = note !== '' ? note : '(No additional note)';
  const payload = {
    name,
    phone,
    email,
    message: noteBody,
    _subject: 'MEBA Dental Clinic — appointment enquiry',
    _template: 'box',
    _captcha: 'false',
    _replyto: email,
    _url: `${FORM_ORIGIN}/`,
  };

  // Forward to FormSubmit without blocking or failing the saved enquiry
  Promise.all(RECIPIENTS.map((inbox) => deliverTo(inbox, payload))).catch(() => {});

  return respondAppointment(req, res, 200, { ok: true, enquiryId: enquiry.id });
});

app.use([
  '/api/enquiries',
  '/api/enquiries.php',
  '/api/accounting',
  '/api/accounting.php',
  '/api/documents',
  '/api/documents.php',
  '/api/send-document',
  '/api/send-document.php',
], (_req, res) => res.status(503).json({
  ok: false,
  error: 'The authenticated PHP backoffice is required for staff data APIs.',
}));

app.get(['/api/enquiries', '/api/enquiries.php'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ ok: true, enquiries: store.enquiries });
});

function handlePatchEnquiry(req, res) {
  const id = cleanLine(req.params.id || req.query.id || req.body?.id);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const actorRole = cleanLine(body.actorRole || 'Practice owner');

  if (!ALLOWED_ROLES.has(actorRole) || !WRITE_ROLES.has(actorRole)) {
    return res.status(403).json({
      ok: false,
      error: `${actorRole} access is read-only for website requests.`,
    });
  }

  const enquiry = store.enquiries.find((item) => item.id === id);
  if (!enquiry) {
    return res.status(404).json({ ok: false, error: 'Enquiry not found.' });
  }

  if (body.status !== undefined) {
    if (!ALLOWED_ENQUIRY_STATUSES.has(body.status)) {
      return res.status(400).json({ ok: false, error: 'Invalid enquiry status.' });
    }
    enquiry.status = body.status;
  }

  if (body.appointmentId !== undefined) {
    enquiry.appointmentId = body.appointmentId ? String(body.appointmentId) : null;
  }

  enquiry.updatedAt = new Date().toISOString();
  saveStore();

  return res.json({ ok: true, enquiry });
}

app.patch(['/api/enquiries/:id', '/api/enquiries.php'], handlePatchEnquiry);

function handleDeleteEnquiry(req, res) {
  const id = cleanLine(req.params.id || req.query.id || req.body?.id);
  const actorRole = cleanLine(req.body?.actorRole || req.get('x-actor-role') || 'Practice owner');

  if (!ALLOWED_ROLES.has(actorRole) || !WRITE_ROLES.has(actorRole)) {
    return res.status(403).json({
      ok: false,
      error: `${actorRole} access cannot delete website requests.`,
    });
  }

  const before = store.enquiries.length;
  store.enquiries = store.enquiries.filter((item) => item.id !== id);
  if (store.enquiries.length === before) {
    return res.status(404).json({ ok: false, error: 'Enquiry not found.' });
  }
  saveStore();
  return res.json({ ok: true });
}

app.delete(['/api/enquiries/:id', '/api/enquiries.php'], handleDeleteEnquiry);

app.get(['/api/accounting', '/api/accounting.php'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!store.accounting) {
    return res.json({ ok: true, state: null });
  }
  return res.json({
    ok: true,
    state: store.accounting.state,
    updatedBy: store.accounting.updatedBy,
    updatedByRole: store.accounting.updatedByRole,
    updatedAt: store.accounting.updatedAt,
  });
});

app.post(['/api/accounting', '/api/accounting.php'], (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const scope = cleanLine(body.scope || 'general');
  const actorName = cleanLine(body.actorName);
  const actorRole = cleanLine(body.actorRole);
  const state = body.state;

  if (
    !actorName ||
    !ALLOWED_ROLES.has(actorRole) ||
    !state ||
    typeof state !== 'object' ||
    !Array.isArray(state.accountingExpenses) ||
    !Array.isArray(state.accountingGoals) ||
    !Array.isArray(state.accountingGoalEntries) ||
    typeof state.accountingBudgets !== 'object' ||
    typeof state.accountingSettings !== 'object' ||
    !Array.isArray(state.accountingAudit)
  ) {
    return res.status(400).json({ ok: false, error: 'Invalid accounting payload.' });
  }

  if (!WRITE_ROLES.has(actorRole)) {
    return res.status(403).json({
      ok: false,
      error: `${actorRole} access is read-only for accounting changes.`,
    });
  }

  if (OWNER_ONLY_SCOPES.has(scope) && actorRole !== 'Practice owner') {
    return res.status(403).json({
      ok: false,
      error: 'Only a Practice owner can update budgets, balances, or delete goals.',
    });
  }

  const updatedAt = new Date().toISOString();
  store.accounting = {
    state,
    updatedBy: actorName,
    updatedByRole: actorRole,
    updatedAt,
  };
  saveStore();

  return res.json({
    ok: true,
    updatedBy: actorName,
    updatedByRole: actorRole,
    updatedAt,
  });
});

app.get(['/api/documents', '/api/documents.php'], (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const patientId = cleanLine(req.query.patientId || '');
  const list = Array.isArray(store.documents) ? store.documents : [];
  const documents = patientId ? list.filter((doc) => doc.patientId === patientId) : list;
  return res.json({ ok: true, documents: documents.slice(0, 500) });
});

app.post(['/api/documents', '/api/documents.php'], (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const actorName = cleanLine(body.actorName || '');
  const actorRole = cleanLine(body.actorRole || '');
  const docType = cleanLine(body.docType || '');
  const channel = cleanLine(body.channel || '');
  const status = cleanLine(body.status || '');

  if (!actorName || !ALLOWED_ROLES.has(actorRole)) {
    return res.status(403).json({ ok: false, error: 'Valid clinic operator credentials are required.' });
  }
  if (!docType || !channel || !status) {
    return res.status(400).json({ ok: false, error: 'Document log requires docType, channel, and status.' });
  }

  const nowIso = new Date().toISOString();
  const occurredOn = /^\d{4}-\d{2}-\d{2}$/.test(cleanLine(body.date || ''))
    ? cleanLine(body.date)
    : nowIso.slice(0, 10);

  const entry = {
    id: cleanLine(body.id || '') || `edoc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    patientId: cleanLine(body.patientId || '').slice(0, 80),
    patientName: cleanLine(body.patientName || '').slice(0, 160),
    docType: docType.slice(0, 40),
    recordId: cleanLine(body.recordId || '').slice(0, 80),
    docCode: cleanLine(body.docCode || '').slice(0, 80),
    title: cleanLine(body.title || '').slice(0, 220),
    channel: channel.slice(0, 40),
    recipient: cleanLine(body.recipient || '').slice(0, 180),
    status: status.slice(0, 64),
    signedBy: cleanLine(body.signedBy || '').slice(0, 160),
    stamped: Boolean(body.stamped),
    summary: String(body.summary ?? ''),
    actorName: actorName.slice(0, 160),
    actorRole: actorRole.slice(0, 64),
    date: occurredOn,
    timestamp: nowIso,
  };

  store.documents = Array.isArray(store.documents) ? store.documents : [];
  const existingIdx = store.documents.findIndex((item) => item.id === entry.id);
  if (existingIdx !== -1) {
    store.documents[existingIdx] = { ...store.documents[existingIdx], ...entry };
  } else {
    store.documents.unshift(entry);
  }
  if (store.documents.length > 1000) {
    store.documents = store.documents.slice(0, 1000);
  }
  saveStore();
  return res.json({ ok: true, document: entry });
});

app.post(['/api/send-document', '/api/send-document.php'], async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const actorName = cleanLine(body.actorName || '');
  const actorRole = cleanLine(body.actorRole || '');
  const toEmail = cleanLine(body.toEmail || '');
  const subject = cleanLine(body.subject || 'MEBA Dental Clinic — Electronic Document');
  const textBody = String(body.textBody ?? '').trim();
  const htmlBody = String(body.htmlBody ?? '').trim();

  if (!actorName || !ALLOWED_ROLES.has(actorRole)) {
    return res.status(403).json({ ok: false, error: 'Valid clinic operator credentials are required.' });
  }
  if (!isValidEmail(toEmail)) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid patient email address.' });
  }
  if (!textBody && !htmlBody) {
    return res.status(400).json({ ok: false, error: 'Document content is empty.' });
  }

  let emailed = false;
  const webhookUrl = process.env.MAIL_WEBHOOK_URL || '';
  if (webhookUrl) {
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: toEmail, subject, text: textBody, html: htmlBody }),
        signal: AbortSignal.timeout(10000),
      });
      emailed = resp.ok;
    } catch {
      emailed = false;
    }
  }

  const nowIso = new Date().toISOString();
  const occurredOn = /^\d{4}-\d{2}-\d{2}$/.test(cleanLine(body.date || ''))
    ? cleanLine(body.date)
    : nowIso.slice(0, 10);

  const entry = {
    id: cleanLine(body.id || '') || `edoc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    patientId: cleanLine(body.patientId || '').slice(0, 80),
    patientName: cleanLine(body.patientName || '').slice(0, 160),
    docType: cleanLine(body.docType || 'Document').slice(0, 40),
    recordId: cleanLine(body.recordId || '').slice(0, 80),
    docCode: cleanLine(body.docCode || '').slice(0, 80),
    title: cleanLine(body.title || subject).slice(0, 220),
    channel: 'Email',
    recipient: toEmail.slice(0, 180),
    status: emailed ? 'Sent via email' : 'Email transport unavailable',
    signedBy: cleanLine(body.signedBy || '').slice(0, 160),
    stamped: Boolean(body.stamped),
    summary: String(body.summary ?? ''),
    actorName: actorName.slice(0, 160),
    actorRole: actorRole.slice(0, 64),
    date: occurredOn,
    timestamp: nowIso,
  };

  store.documents = Array.isArray(store.documents) ? store.documents : [];
  store.documents.unshift(entry);
  if (store.documents.length > 1000) {
    store.documents = store.documents.slice(0, 1000);
  }
  saveStore();

  return res.json({
    ok: true,
    emailed,
    logged: true,
    document: entry,
    message: emailed
      ? `Electronic ${entry.docType} sent to ${toEmail}.`
      : 'Direct mail server is not active in this preview; logged in Electronic Docs & ready to open in your email app.',
  });
});

// Backoffice routes (/admin and /backoffice alias)
app.get('/backoffice', (_req, res) => res.redirect(302, '/admin'));
app.get('/backoffice/*', (_req, res) => res.redirect(302, '/admin'));
app.get(['/admin', '/admin/'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(503).send('The backoffice requires the authenticated PHP server.');
});
app.use('/admin', (_req, res) => res.status(503).send('The backoffice requires the authenticated PHP server.'));

// Public MEBA Dental Clinic static website
app.use('/assets', express.static(path.join(__dirname, 'assets'), { maxAge: '1h', etag: true }));
app.use('/clinic', express.static(path.join(__dirname, 'clinic'), { maxAge: '7d' }));
app.use('/__grok', express.static(path.join(__dirname, '__grok'), { maxAge: '7d' }));

for (const publicFile of ['favicon.svg', 'og.jpg', 'robots.txt']) {
  app.get(`/${publicFile}`, (_req, res) => {
    res.sendFile(path.join(__dirname, publicFile));
  });
}

app.get(['/', '/index.html'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((req, res) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.join(__dirname, 'index.html'));
  }
  return res.status(404).json({ ok: false, error: 'Not found' });
});

app.listen(PORT, HOST, () => {
  console.log(`MEBA Dental Clinic server + Admin Backoffice listening on http://${HOST}:${PORT}`);
});
