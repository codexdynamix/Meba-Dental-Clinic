const STORAGE_KEY = 'meba-dental-backoffice-v1';
const PROFILE_STORAGE_KEY = `${STORAGE_KEY}-profile`;
const PREFERENCES_STORAGE_KEY = `${STORAGE_KEY}-preferences`;
const IMAGING_DB_NAME = 'meba-dental-imaging-v1';
const IMAGING_STORE_NAME = 'files';
const PRIMARY_PROVIDER = 'Dr. Mebalarisha H. Paswet';
const DEFAULT_PROFILE = {
  name: PRIMARY_PROVIDER,
  email: 'meba9893@gmail.com',
  phone: '+91 60333 26378',
  photo: ''
};
const DEFAULT_PREFERENCES = {
  billingReminders: true,
  appointmentReminders: true,
  weeklySummary: false
};
const DEFAULT_STAMP_SETTINGS = {
  clinicName: 'MEBA Dental Clinic',
  clinicAddress: 'Golden Flower Building, Jowai, Meghalaya 793150',
  clinicPhone: '+91 60333 26378',
  clinicEmail: 'meba9893@gmail.com',
  clinicRegNo: 'MEBA-JOWAI-DC',
  stampTitle: 'MEBA DENTAL CLINIC',
  stampSubtitle: 'JOWAI · MEGHALAYA',
  stampColor: '#233368',
  stampImage: '',
  prescriberTitle: 'MDS · Prosthetic Dentistry',
  prescriberRegNo: '',
  signaturesByProvider: {}
};

let today = new Date();
const dateKey = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};
const addDateDays = (value, days) => {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return dateKey(date);
};
const shiftDate = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return dateKey(date);
};
const formatDate = (value, options = { weekday: 'long', month: 'long', day: 'numeric' }) =>
  new Intl.DateTimeFormat(undefined, options).format(new Date(`${value}T12:00:00`));
const initials = (name) => name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
const profileInitials = (name) => name.replace(/^(?:dr\.?|doctor)\s+/i, '').trim().split(/\s+/).filter(Boolean).slice(0, 3).map((part) => part[0]).join('').toUpperCase();
const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
const moneyPrecise = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
const layoutMode = () => {
  if (window.matchMedia('(max-width: 699px)').matches) return 'phone';
  if (window.matchMedia('(max-width: 1099px)').matches) return 'tablet';
  return 'desktop';
};
const isPhone = () => layoutMode() === 'phone';
const isDrawerNav = () => layoutMode() !== 'desktop';
const toCents = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round((amount + Number.EPSILON) * 100) : 0;
};
const fromCents = (value) => value / 100;
const sumMoney = (items, amountFor) => fromCents(items.reduce((sum, item) => sum + toCents(amountFor(item)), 0));
const invoiceBalanceCents = (invoice) => Math.max(0, toCents(invoice.total) - toCents(invoice.paidAmount || 0));
const invoiceBalance = (invoice) => fromCents(invoiceBalanceCents(invoice));
const invoiceDueDate = (invoice) => invoice.dueDate || addDateDays(invoice.date, 30);
const invoiceStatus = (invoice) => {
  if (invoiceBalanceCents(invoice) === 0) return 'Paid';
  if (invoiceDueDate(invoice) < dateKey(today)) return 'Overdue';
  return Number(invoice.paidAmount || 0) > 0 ? 'Partially paid' : 'Due';
};
const invoiceItems = (invoice = {}) => Array.isArray(invoice.lineItems) && invoice.lineItems.length
  ? invoice.lineItems
  : [{ description: invoice.service || 'Dental service', quantity: 1, unitPrice: Number(invoice.total) || 0 }];
const paymentReversalCents = (payment) => (data.paymentReversals || [])
  .filter((reversal) => reversal.paymentId === payment.id)
  .reduce((sum, reversal) => sum + toCents(reversal.amount), 0);
const paymentNet = (payment) => fromCents(Math.max(0, toCents(payment.amount) - paymentReversalCents(payment)));
const invoicePaidFromLedgerCents = (invoiceId) => data.payments
  .filter((payment) => payment.invoiceId === invoiceId)
  .reduce((sum, payment) => sum + toCents(paymentNet(payment)), 0);
const auditBilling = (action, recordType, recordId, details) => {
  data.billingAudit.unshift({
    id: `billing-audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    date: dateKey(today), action, recordType, recordId, details
  });
};

function seedData() {
  return { patients: [], appointments: [] };
}

const seedPatientCharts = {};

const seedClinicalNotes = [];

const seedImaging = [];

const seedPrescriptions = [];

const seedStaff = [
  { id: 's1', name: PRIMARY_PROVIDER, email: 'meba9893@gmail.com', role: 'Practice owner', status: 'Active' }
];

function clinicalProviders() {
  const fromStaff = (data?.staff || seedStaff)
    .filter((member) => ['Practice owner', 'Dentist', 'Dental hygienist'].includes(member.role))
    .map((member) => member.name);
  const fromAppointments = (data?.appointments || []).map((item) => item.provider).filter(Boolean);
  return [...new Set([PRIMARY_PROVIDER, ...fromStaff, ...fromAppointments].filter(Boolean))];
}

function loadData() {
  const seed = seedData();
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed.patients) && Array.isArray(parsed.appointments)) {
        delete parsed.claims;
        const patientCharts = { ...(parsed.patientCharts || {}) };
        Object.values(patientCharts).forEach((chart) => {
          if (chart && typeof chart === 'object') delete chart.coverage;
        });
        return {
          ...seed,
          ...parsed,
          appointments: parsed.appointments,
          invoices: (Array.isArray(parsed.invoices) ? parsed.invoices : []).map((invoice) => {
            const paidAmount = Number.isFinite(Number(invoice.paidAmount))
              ? Number(invoice.paidAmount)
              : invoice.status === 'Paid' ? Number(invoice.total) : 0;
            return {
              ...invoice, dueDate: invoice.dueDate || addDateDays(invoice.date, 30),
              paidAmount: Math.min(Number(invoice.total), Math.max(0, paidAmount))
            };
          }),
          inventory: normalizeInventory(Array.isArray(parsed.inventory) ? parsed.inventory : []),
          suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : [],
          purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
          inventoryHistory: Array.isArray(parsed.inventoryHistory) ? parsed.inventoryHistory : [],
          patientCharts,
          clinicalNotes: Array.isArray(parsed.clinicalNotes) ? parsed.clinicalNotes : [],
          imaging: Array.isArray(parsed.imaging) ? parsed.imaging : [],
          prescriptions: Array.isArray(parsed.prescriptions) ? parsed.prescriptions : [],
          staff: Array.isArray(parsed.staff) && parsed.staff.length ? parsed.staff : [...seedStaff],
          payments: Array.isArray(parsed.payments) ? parsed.payments : [],
          paymentReversals: Array.isArray(parsed.paymentReversals) ? parsed.paymentReversals : [],
          billingAudit: Array.isArray(parsed.billingAudit) ? parsed.billingAudit : [],
          accountingExpenses: normalizeAccountingExpenses(Array.isArray(parsed.accountingExpenses) ? parsed.accountingExpenses : []),
          accountingGoals: Array.isArray(parsed.accountingGoals) ? parsed.accountingGoals : [],
          accountingGoalEntries: normalizeAccountingGoalEntries(Array.isArray(parsed.accountingGoalEntries) ? parsed.accountingGoalEntries : []),
          accountingBudgets: { ...DEFAULT_EXPENSE_BUDGETS, ...(parsed.accountingBudgets && typeof parsed.accountingBudgets === 'object' ? parsed.accountingBudgets : {}) },
          accountingSettings: { ...DEFAULT_ACCOUNTING_SETTINGS, ...(parsed.accountingSettings && typeof parsed.accountingSettings === 'object' ? parsed.accountingSettings : {}) },
          accountingAudit: Array.isArray(parsed.accountingAudit) ? parsed.accountingAudit : [],
          accountingOperatorId: typeof parsed.accountingOperatorId === 'string' && parsed.accountingOperatorId ? parsed.accountingOperatorId : 's1',
          communications: Array.isArray(parsed.communications) ? parsed.communications : [],
          clinicStampSettings: {
            ...DEFAULT_STAMP_SETTINGS,
            ...(parsed.clinicStampSettings && typeof parsed.clinicStampSettings === 'object' ? parsed.clinicStampSettings : {}),
            signaturesByProvider: {
              ...(parsed.clinicStampSettings?.signaturesByProvider && typeof parsed.clinicStampSettings.signaturesByProvider === 'object'
                ? parsed.clinicStampSettings.signaturesByProvider
                : {})
            }
          },
          electronicDocs: Array.isArray(parsed.electronicDocs) ? parsed.electronicDocs : [],
          treatmentPlans: Array.isArray(parsed.treatmentPlans) ? parsed.treatmentPlans.map((plan) => {
            const cleanedPlan = { ...plan };
            delete cleanedPlan.progress;
            return cleanedPlan;
          }) : []
        };
      }
    }
  } catch (error) {
    console.error('Unable to load clinic data from this browser.', error);
  }
  return {
    ...seed, invoices: [],
    inventory: [], suppliers: [],
    purchases: [],
    inventoryHistory: [],
    patientCharts: {}, clinicalNotes: [],
    imaging: [], prescriptions: [], staff: [...seedStaff],
    payments: [], paymentReversals: [], billingAudit: [],
    accountingExpenses: [],
    accountingGoals: [],
    accountingGoalEntries: [],
    accountingBudgets: { ...DEFAULT_EXPENSE_BUDGETS },
    accountingSettings: { ...DEFAULT_ACCOUNTING_SETTINGS },
    accountingAudit: [],
    accountingOperatorId: 's1',
    communications: [],
    clinicStampSettings: { ...DEFAULT_STAMP_SETTINGS, signaturesByProvider: {} },
    electronicDocs: [],
    treatmentPlans: []
  };
}

function loadProfile() {
  try {
    const saved = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!saved) return { ...DEFAULT_PROFILE };
    const parsed = JSON.parse(saved);
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : DEFAULT_PROFILE.name,
      email: typeof parsed.email === 'string' ? parsed.email : DEFAULT_PROFILE.email,
      phone: typeof parsed.phone === 'string' ? parsed.phone : DEFAULT_PROFILE.phone,
      photo: typeof parsed.photo === 'string' && parsed.photo.startsWith('data:image/jpeg;base64,') ? parsed.photo : ''
    };
  } catch (error) {
    console.error('Unable to load the profile from this browser.', error);
    return { ...DEFAULT_PROFILE };
  }
}

function saveProfile(nextProfile) {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
    return true;
  } catch (error) {
    console.error('Unable to save the profile in this browser.', error);
    showToast('Profile could not be saved in this browser. Check available storage and try again.');
    return false;
  }
}

function loadPreferences() {
  try {
    const saved = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!saved) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(saved);
    return {
      billingReminders: typeof parsed.billingReminders === 'boolean' ? parsed.billingReminders : DEFAULT_PREFERENCES.billingReminders,
      appointmentReminders: typeof parsed.appointmentReminders === 'boolean' ? parsed.appointmentReminders : DEFAULT_PREFERENCES.appointmentReminders,
      weeklySummary: typeof parsed.weeklySummary === 'boolean' ? parsed.weeklySummary : DEFAULT_PREFERENCES.weeklySummary
    };
  } catch (error) {
    console.error('Unable to load settings from this browser.', error);
    return { ...DEFAULT_PREFERENCES };
  }
}

function savePreferences(nextPreferences) {
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(nextPreferences));
    return true;
  } catch (error) {
    console.error('Unable to save settings in this browser.', error);
    showToast('Settings could not be saved in this browser. Check available storage and try again.');
    return false;
  }
}

let data;
let profile = { ...DEFAULT_PROFILE };
let preferences = { ...DEFAULT_PREFERENCES };
let profilePhotoDraft = null;
let activePage = 'overview';
let profileTab = 'personal';
let appointmentDate = dateKey(today);
let searchQuery = '';
let prescriptionSearch = '';
let prescriptionView = 'all';
let appointmentStatus = 'All statuses';
let patientFilter = 'All patients';
let activePatientId = '';
let patientChartTab = 'summary';
let appointmentView = 'list';
let dayProvider = '';
let filtersOpen = false;
let renderedPage = '';
let calendarDate = dateKey(today);
let billingView = 'accounts';
let billingSearch = '';
let billingStatusFilter = 'All statuses';
let billingDateFrom = '';
let billingDateTo = '';
let billingSort = 'newest';
let reminderFilter = 'due';
let invoiceLineDraft = [];
let billingPatientTab = 'invoices';
let activeBillingPatientId = '';
let activeBillingInvoiceId = '';
let invoiceReturnPage = 'billing';
let paymentReturnPage = 'billing';
let accountingView = 'overview';
let accountingMonth = dateKey(today).slice(0, 7);
let accountingExpenseCategory = 'All categories';
let accountingExpenseStatus = 'All statuses';
let accountingSearch = '';
let accountingLedgerType = 'All activity';
let accountingGoalFilterId = '';
let accountingInspectRow = '';
let accountingCalcExtraIncome = 0;
let websiteEnquiries = [];
let enquiryStatusFilter = 'All statuses';
let pendingEnquiryBooking = null;
let docLogFilterType = 'All';
let docLogFilterChannel = 'All';
let docLogSearch = '';
let activeDocPreview = null;
let scheduleSyncRevision = 0;
let scheduleSyncReady = false;
let scheduleSyncStatus = 'checking';
let scheduleSyncMessage = 'Checking the shared schedule…';
let scheduleSyncTimer = 0;
let scheduleSyncInProgress = false;
let scheduleSyncPending = false;
let sharedClinicScheduleState = null;
let lastSharedClinicScheduleJson = '';
let staffAccountsLoaded = false;
let scheduleSyncConflictCount = 0;
let whatsappRescheduleRequests = [];
let whatsappRescheduleRequestsLoading = false;
let whatsappRescheduleRequestsLoaded = false;
let whatsappRescheduleRequestsError = '';
let whatsappInboxConversations = [];
let whatsappInboxMessages = [];
let whatsappInboxStaff = [];
let whatsappInboxAppointments = [];
let whatsappInboxTemplateAvailability = {};
let whatsappInboxPatientOptedIn = false;
let whatsappInboxSendingEnabled = false;
let whatsappInboxSelectedId = 0;
let whatsappInboxLoading = false;
let whatsappInboxQueuedSelectionId = null;
let whatsappInboxError = '';
let whatsappInboxFilter = 'open';
let whatsappInboxSearch = '';
let whatsappInboxSelectedMessageIds = [];
let whatsappInboxSelectionMode = false;
let whatsappInboxReplyDraft = '';
let whatsappInboxForwardDraft = null;
let whatsappInboxDialogRefreshPending = false;

async function apiFetch(path, options) {
  const request = { ...(options || {}) };
  const method = String(request.method || 'GET').toUpperCase();
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrf) {
    const headers = new Headers(request.headers || {});
    headers.set('X-CSRF-Token', csrf);
    request.headers = headers;
  }
  const res = await fetch(path, request);
  if (res.status !== 404) return res;
  const [pathname, query] = path.split('?');
  if (pathname === '/api/accounting') {
    return fetch('/api/accounting.php', request);
  }
  if (pathname === '/api/clinic-schedule') {
    return fetch('/api/clinic-schedule.php', request);
  }
  if (pathname === '/api/whatsapp-reschedule-requests') {
    return fetch('/api/whatsapp-reschedule-requests.php', request);
  }
  if (pathname === '/api/whatsapp-inbox') {
    return fetch('/api/whatsapp-inbox.php', request);
  }
  if (pathname === '/api/documents') {
    return fetch(`/api/documents.php${query ? `?${query}` : ''}`, request);
  }
  if (pathname === '/api/send-document') {
    return fetch('/api/send-document.php', request);
  }
  if (pathname === '/api/enquiries') {
    return fetch(`/api/enquiries.php${query ? `?${query}` : ''}`, request);
  }
  if (pathname.startsWith('/api/enquiries/')) {
    const id = pathname.slice('/api/enquiries/'.length);
    return fetch(`/api/enquiries.php?id=${encodeURIComponent(id)}`, request);
  }
  return res;
}

function clinicScheduleSnapshot() {
  const state = {
    patients: (data.patients || []).map((patient) => ({
      id: String(patient.id || ''),
      name: String(patient.name || ''),
      phone: String(patient.phone || ''),
      email: String(patient.email || '').trim().toLowerCase()
    })),
    appointments: (data.appointments || []).map((appointment) => ({
      id: String(appointment.id || ''),
      patientId: String(appointment.patientId || ''),
      date: String(appointment.date || ''),
      time: String(appointment.time || ''),
      status: String(appointment.status || ''),
      provider: String(appointment.provider || ''),
      duration: Number(appointment.duration) || 30
    }))
  };
  const byId = (left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  state.patients.sort(byId);
  state.appointments.sort(byId);
  return state;
}

function clinicSchedulePatientKey(patient) {
  return JSON.stringify([
    String(patient.name || '').trim(),
    String(patient.phone || '').trim(),
    String(patient.email || '').trim().toLowerCase()
  ]);
}

function clinicScheduleAppointmentKey(appointment) {
  return JSON.stringify([
    String(appointment.patientId || ''),
    String(appointment.date || ''),
    String(appointment.time || ''),
    String(appointment.status || ''),
    String(appointment.provider || ''),
    Number(appointment.duration) || 30
  ]);
}

function mergeClinicScheduleIntoLocal(remoteState) {
  const localSnapshot = clinicScheduleSnapshot();
  const remotePatients = new Map(remoteState.patients.map((patient) => [patient.id, patient]));
  const remoteAppointments = new Map(remoteState.appointments.map((appointment) => [appointment.id, appointment]));
  const localPatients = new Map(data.patients.map((patient) => [String(patient.id), patient]));
  const localAppointments = new Map(data.appointments.map((appointment) => [String(appointment.id), appointment]));
  const conflicts = [];

  remoteState.patients.forEach((remotePatient) => {
    const localPatient = localPatients.get(remotePatient.id);
    if (localPatient) {
      if (clinicSchedulePatientKey(localPatient) !== clinicSchedulePatientKey(remotePatient)) {
        conflicts.push({ type: 'patient', id: remotePatient.id });
      } else {
        Object.assign(localPatient, remotePatient);
      }
      return;
    }

    data.patients.push({
      ...remotePatient,
      dob: '',
      lastVisit: '',
      status: 'Active',
      notes: ''
    });
    data.patientCharts = data.patientCharts || {};
    if (!data.patientCharts[remotePatient.id]) {
      data.patientCharts[remotePatient.id] = {
        medicalHistory: '', allergies: '', medications: '', emergencyContact: '', teeth: {}
      };
    }
  });

  remoteState.appointments.forEach((remoteAppointment) => {
    const localAppointment = localAppointments.get(remoteAppointment.id);
    if (localAppointment) {
      if (clinicScheduleAppointmentKey(localAppointment) !== clinicScheduleAppointmentKey(remoteAppointment)) {
        conflicts.push({ type: 'appointment', id: remoteAppointment.id });
      } else {
        Object.assign(localAppointment, remoteAppointment);
      }
      return;
    }

    data.appointments.push({
      ...remoteAppointment,
      procedure: 'Appointment',
      visitType: 'Clinic',
      address: '',
      accessNotes: '',
      history: []
    });
  });

  const localOnlyCount =
    localSnapshot.patients.filter((patient) => !remotePatients.has(patient.id)).length +
    localSnapshot.appointments.filter((appointment) => !remoteAppointments.has(appointment.id)).length;
  return { conflicts, localOnlyCount };
}

function updateClinicScheduleStatus(status, message) {
  scheduleSyncStatus = status;
  scheduleSyncMessage = message;
  if (activePage === 'settings') {
    const statusElement = document.querySelector('[data-schedule-sync-message]');
    if (statusElement) statusElement.textContent = message;
    if (['stale', 'conflict'].includes(status)) render();
  }
}

async function syncClinicScheduleFromServer() {
  try {
    const response = await apiFetch('/api/clinic-schedule');
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload.error || 'Could not load the shared schedule.');
    }
    if (!payload.state) {
      scheduleSyncRevision = 0;
      scheduleSyncReady = false;
      sharedClinicScheduleState = null;
      lastSharedClinicScheduleJson = '';
      updateClinicScheduleStatus('import-required', 'Not initialized: export and review backups from each device, then import them here.');
      return;
    }

    sharedClinicScheduleState = payload.state;
    lastSharedClinicScheduleJson = JSON.stringify(payload.state);
    scheduleSyncRevision = Number(payload.revision) || 0;
    const merge = mergeClinicScheduleIntoLocal(payload.state);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    render();
    if (merge.conflicts.length) {
      scheduleSyncReady = false;
      scheduleSyncConflictCount = merge.conflicts.length;
      updateClinicScheduleStatus(
        'conflict',
        `${merge.conflicts.length} shared record(s) differ from this browser. Download both copies and review; no conflicting record was overwritten.`
      );
      showToast('Shared schedule conflict detected. No conflicting record was overwritten.');
      return;
    }

    scheduleSyncReady = staffAccountsLoaded && canWriteAccounting();
    scheduleSyncConflictCount = 0;
    updateClinicScheduleStatus(
      scheduleSyncReady ? 'synced' : 'read-only',
      `Shared schedule loaded · revision ${scheduleSyncRevision}${payload.updatedAt ? ` · updated ${new Date(payload.updatedAt).toLocaleString()}` : ''}.${scheduleSyncReady ? '' : ' This staff role cannot sync schedule edits.'}`
    );
    if (merge.localOnlyCount) queueClinicScheduleSync();
    queueWhatsAppAppointmentSync();
  } catch (error) {
    scheduleSyncReady = false;
    updateClinicScheduleStatus('error', error.message || 'Could not load the shared schedule.');
    console.error('Unable to load the shared clinic schedule.', error);
    showToast(error.message || 'Could not load the shared schedule.');
  }
}

function queueClinicScheduleSync() {
  if (!scheduleSyncReady || !canWriteAccounting() || scheduleSyncStatus === 'conflict') return;
  if (JSON.stringify(clinicScheduleSnapshot()) === lastSharedClinicScheduleJson) return;
  if (scheduleSyncInProgress) {
    scheduleSyncPending = true;
    return;
  }
  window.clearTimeout(scheduleSyncTimer);
  scheduleSyncTimer = window.setTimeout(() => {
    void syncClinicScheduleToServer();
  }, 1200);
}

async function syncClinicScheduleToServer() {
  if (!scheduleSyncReady || !canWriteAccounting() || scheduleSyncInProgress) return;
  scheduleSyncInProgress = true;
  updateClinicScheduleStatus('syncing', 'Syncing schedule and contact fields…');
  try {
    const response = await apiFetch('/api/clinic-schedule', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'sync',
        baseRevision: scheduleSyncRevision,
        state: clinicScheduleSnapshot()
      })
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      if (response.status === 409) {
        scheduleSyncReady = false;
        scheduleSyncConflictCount = 0;
        updateClinicScheduleStatus('stale', payload.error || 'The shared schedule changed on another device. Refresh it before syncing.');
      } else {
        updateClinicScheduleStatus('error', payload.error || 'Could not sync the shared schedule.');
      }
      throw new Error(payload.error || 'Could not sync the shared schedule.');
    }

    scheduleSyncRevision = Number(payload.revision) || scheduleSyncRevision;
    sharedClinicScheduleState = payload.state;
    lastSharedClinicScheduleJson = JSON.stringify(payload.state);
    updateClinicScheduleStatus('synced', `Shared schedule synced · revision ${scheduleSyncRevision}.`);
  } catch (error) {
    console.error('Unable to sync the shared clinic schedule.', error);
    showToast(error.message || 'Could not sync the shared schedule.');
  } finally {
    scheduleSyncInProgress = false;
    if (scheduleSyncPending) {
      scheduleSyncPending = false;
      queueClinicScheduleSync();
    }
  }
}

async function resolveClinicScheduleConflicts(choice) {
  if (!staffAccountsLoaded || !isPracticeOwner() || !sharedClinicScheduleState) {
    showToast('Only a Practice owner can resolve shared schedule conflicts.');
    return;
  }
  if (!['local', 'shared'].includes(choice) || scheduleSyncConflictCount < 1) {
    showToast('Refresh the shared schedule and review the conflicts first.');
    return;
  }

  const choiceLabel = choice === 'local' ? "this browser's values" : 'the shared schedule values';
  const confirmed = window.confirm(
    `You reviewed and downloaded both copies. Use ${choiceLabel} for ${scheduleSyncConflictCount} conflicting record(s)? Non-conflicting records from both copies will be retained.`
  );
  if (!confirmed) return;

  const state = clinicScheduleSnapshot();
  if (choice === 'shared') {
    const patients = new Map(state.patients.map((patient) => [patient.id, patient]));
    const appointments = new Map(state.appointments.map((appointment) => [appointment.id, appointment]));
    sharedClinicScheduleState.patients.forEach((patient) => {
      if (patients.has(patient.id)) patients.set(patient.id, patient);
    });
    sharedClinicScheduleState.appointments.forEach((appointment) => {
      if (appointments.has(appointment.id)) appointments.set(appointment.id, appointment);
    });
    state.patients = [...patients.values()];
    state.appointments = [...appointments.values()];
  }

  try {
    const response = await apiFetch('/api/clinic-schedule', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'resolve',
        baseRevision: scheduleSyncRevision,
        confirmResolution: true,
        state
      })
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      if (response.status === 409) {
        scheduleSyncReady = false;
        scheduleSyncConflictCount = 0;
        updateClinicScheduleStatus('stale', payload.error || 'The shared schedule changed again. Refresh and review it before resolving.');
      }
      throw new Error(payload.error || 'Could not resolve shared schedule conflicts.');
    }

    sharedClinicScheduleState = payload.state;
    lastSharedClinicScheduleJson = JSON.stringify(payload.state);
    scheduleSyncRevision = Number(payload.revision) || scheduleSyncRevision;
    payload.state.patients.forEach((patient) => {
      const local = data.patients.find((item) => String(item.id) === patient.id);
      if (local) Object.assign(local, patient);
    });
    payload.state.appointments.forEach((appointment) => {
      const local = data.appointments.find((item) => String(item.id) === appointment.id);
      if (local) Object.assign(local, appointment);
    });
    const merge = mergeClinicScheduleIntoLocal(payload.state);
    if (merge.conflicts.length) {
      scheduleSyncReady = false;
      scheduleSyncConflictCount = merge.conflicts.length;
      updateClinicScheduleStatus('conflict', 'Some records still differ. Download both copies and review them again.');
      showToast('Some conflicts remain after resolution.');
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    scheduleSyncConflictCount = 0;
    scheduleSyncReady = staffAccountsLoaded && canWriteAccounting();
    updateClinicScheduleStatus('synced', `Conflicts resolved · shared schedule revision ${scheduleSyncRevision}.`);
    queueWhatsAppAppointmentSync();
    render();
    showToast('Shared schedule conflicts resolved.');
  } catch (error) {
    console.error('Unable to resolve shared clinic schedule conflicts.', error);
    showToast(error.message || 'Could not resolve shared schedule conflicts.');
  }
}

function downloadClinicScheduleBackup(state, suffix) {
  const backup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    state
  };
  const file = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `meba-schedule-${suffix}-${dateKey(today)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importClinicScheduleBackups() {
  const input = document.getElementById('clinic-schedule-backup-files');
  const files = input ? Array.from(input.files || []) : [];
  if (!files.length) {
    showToast('Choose backup files from the other clinic devices first.');
    return;
  }

  try {
    const backups = [{ version: 1, state: clinicScheduleSnapshot() }];
    for (const file of files) {
      if (file.size > 5 * 1024 * 1024) throw new Error(`${file.name} is larger than the 5 MB per-file limit.`);
      let backup;
      try {
        backup = JSON.parse(await file.text());
      } catch {
        throw new Error(`${file.name} is not valid JSON.`);
      }
      if (!backup || backup.version !== 1 || !backup.state) {
        throw new Error(`${file.name} is not a MEBA schedule backup.`);
      }
      if (!Array.isArray(backup.state.patients) || !Array.isArray(backup.state.appointments)) {
        throw new Error(`${file.name} does not contain a valid schedule.`);
      }
      backups.push({
        version: 1,
        state: {
          patients: backup.state.patients.map((patient) => ({
            id: String(patient.id || ''),
            name: String(patient.name || ''),
            phone: String(patient.phone || ''),
            email: String(patient.email || '')
          })),
          appointments: backup.state.appointments.map((appointment) => ({
            id: String(appointment.id || ''),
            patientId: String(appointment.patientId || ''),
            date: String(appointment.date || ''),
            time: String(appointment.time || ''),
            status: String(appointment.status || ''),
            provider: String(appointment.provider || ''),
            duration: Number(appointment.duration)
          }))
        }
      });
    }
    if (backups.length > 50) throw new Error('Import at most 49 backup files at a time.');

    const sendImport = async (confirmPossibleDuplicates) => {
      const response = await apiFetch('/api/clinic-schedule', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'import',
          backups,
          confirmPossibleDuplicates
        })
      });
      const payload = await response.json();
      return { response, payload };
    };

    let result = await sendImport(false);
    if (result.response.status === 409 && result.payload.requiresReview) {
      const duplicates = result.payload.possibleDuplicates || {};
      const confirmed = window.confirm(
        `Review found possible duplicates: ${Number(duplicates.patients) || 0} patient contact match(es) and ${Number(duplicates.appointments) || 0} appointment match(es). Import keeps these separate; it does not merge them. Continue only if you reviewed the backups.`
      );
      if (!confirmed) return;
      result = await sendImport(true);
    }
    if (!result.response.ok || !result.payload.ok) {
      throw new Error(result.payload.error || 'Could not import schedule backups.');
    }

    sharedClinicScheduleState = result.payload.state;
    lastSharedClinicScheduleJson = JSON.stringify(result.payload.state);
    scheduleSyncRevision = Number(result.payload.revision) || 0;
    const merge = mergeClinicScheduleIntoLocal(result.payload.state);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    if (merge.conflicts.length) {
      scheduleSyncReady = false;
      updateClinicScheduleStatus('conflict', 'The import succeeded, but this browser has conflicting local edits. Download both copies and review them.');
      showToast('Import succeeded, but local edits need review before sync.');
      return;
    }

    scheduleSyncReady = true;
    updateClinicScheduleStatus(
      'synced',
      `Import complete · ${result.payload.state.patients.length} contacts and ${result.payload.state.appointments.length} appointments in the shared schedule.`
    );
    input.value = '';
    queueWhatsAppAppointmentSync();
    render();
    showToast('Reviewed backups imported to the shared schedule.');
  } catch (error) {
    console.error('Unable to import clinic schedule backups.', error);
    showToast(error.message || 'Could not import schedule backups.');
  }
}

async function syncEnquiriesFromServer(silent = true) {
  try {
    const res = await apiFetch('/api/enquiries');
    if (!res.ok) return;
    const payload = await res.json();
    if (!payload.ok || !Array.isArray(payload.enquiries)) return;
    websiteEnquiries = payload.enquiries;
    const badge = document.getElementById('nav-enquiry-count');
    if (badge) {
      badge.textContent = String(websiteEnquiries.filter((item) => item.status === 'New').length);
    }
    if (['overview', 'appointments', 'enquiries'].includes(activePage)) {
      render();
    }
    if (!silent) showToast('Website requests refreshed.');
  } catch {
    if (!silent) showToast('Could not refresh website requests.');
  }
}

async function updateEnquiryStatus(id, status, appointmentId) {
  const operator = activeOperator();
  try {
    const res = await apiFetch(`/api/enquiries/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        status,
        appointmentId,
        actorRole: operator.role
      })
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.ok) {
      showToast(payload?.error || 'Could not update website request.');
      return false;
    }
    const idx = websiteEnquiries.findIndex((item) => item.id === id);
    if (idx !== -1) websiteEnquiries[idx] = payload.enquiry;
    render();
    showToast(`Request marked ${status}.`);
    return true;
  } catch {
    showToast('Could not update website request.');
    return false;
  }
}

async function deleteEnquiry(id) {
  const operator = activeOperator();
  try {
    const res = await apiFetch(`/api/enquiries/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ actorRole: operator.role })
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.ok) {
      showToast(payload?.error || 'Could not delete website request.');
      return;
    }
    websiteEnquiries = websiteEnquiries.filter((item) => item.id !== id);
    render();
    showToast('Website request removed.');
  } catch {
    showToast('Could not delete website request.');
  }
}

function findOrCreatePatientForEnquiry(enquiry) {
  const cleanEmail = String(enquiry.email || '').trim().toLowerCase();
  const cleanPhone = String(enquiry.phone || '').replace(/\D+/g, '');
  const cleanName = String(enquiry.name || '').trim().toLowerCase();
  let patient = data.patients.find((p) => {
    if (cleanEmail && String(p.email || '').trim().toLowerCase() === cleanEmail) return true;
    const pPhone = String(p.phone || '').replace(/\D+/g, '');
    if (cleanPhone && pPhone && pPhone === cleanPhone) return true;
    return cleanName && String(p.name || '').trim().toLowerCase() === cleanName;
  });
  if (!patient) {
    patient = {
      id: `p${Date.now()}`,
      name: enquiry.name || 'Website Patient',
      phone: enquiry.phone || '',
      email: enquiry.email || '',
      dob: '1990-01-01',
      lastVisit: '',
      status: 'Active',
      notes: enquiry.note ? `Website enquiry: ${enquiry.note}` : 'Created from website appointment request'
    };
    data.patients.unshift(patient);
    data.patientCharts[patient.id] = {
      allergies: 'Not yet recorded',
      conditions: 'Not yet recorded',
      medications: 'Not yet recorded',
      teeth: {}
    };
    saveData();
  }
  return patient;
}

function bookEnquiryToSchedule(enquiryId) {
  if (!canWriteAccounting()) {
    showToast(`${activeOperator().role} access cannot schedule website requests.`);
    return;
  }
  const enquiry = websiteEnquiries.find((item) => item.id === enquiryId);
  if (!enquiry) {
    showToast('Website request not found.');
    return;
  }
  const patient = findOrCreatePatientForEnquiry(enquiry);
  pendingEnquiryBooking = {
    enquiryId: enquiry.id,
    patientId: patient.id,
    procedure: (enquiry.note || '').trim().slice(0, 120) || 'Consultation (website request)'
  };
  openModal('appointment');
}
let accountingCalcExtraExpense = 0;
let accountingCalcExtraGoal = 0;
let accountingSyncStatus = 'local';
let accountingSyncLabel = 'Local & database ready';
let teamView = 'directory';
let treatmentView = 'proposed';
let reportPeriod = 'month';
let reportEndDate = dateKey(today);
let reportView = 'revenue';
let activeTooth = '';
let activeInventoryIndex = -1;
let inventoryEditReturnToModal = false;
let editingPatientId = '';
let editingAppointmentId = '';
let modalRecordId = '';
let toastTimer;
let receiptPreviewUrls = [];

function clearReceiptPreviewUrls() {
  while (receiptPreviewUrls.length) {
    URL.revokeObjectURL(receiptPreviewUrls.pop());
  }
}

function saveData(syncScope = '') {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    if (syncScope) void syncAccountingToServer(syncScope);
    queueClinicScheduleSync();
    queueWhatsAppAppointmentSync();
    return true;
  } catch (error) {
    console.error('Unable to save clinic data in this browser.', error);
    showFormError('This browser could not save the record. Check browser storage and try again.');
    return false;
  }
}

function openImagingDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const request = window.indexedDB.open(IMAGING_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IMAGING_STORE_NAME)) {
        request.result.createObjectStore(IMAGING_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open imaging storage.'));
  });
}

async function storeImagingFiles(files) {
  const database = await openImagingDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(IMAGING_STORE_NAME, 'readwrite');
      const store = transaction.objectStore(IMAGING_STORE_NAME);
      files.forEach((file) => store.put(file));
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Could not save imaging files.'));
      transaction.onabort = () => reject(transaction.error || new Error('Imaging file storage was cancelled.'));
    });
  } finally {
    database.close();
  }
}

async function deleteImagingFiles(ids) {
  if (!ids.length) return;
  const database = await openImagingDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(IMAGING_STORE_NAME, 'readwrite');
      const store = transaction.objectStore(IMAGING_STORE_NAME);
      ids.forEach((id) => store.delete(id));
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Could not remove imaging files.'));
      transaction.onabort = () => reject(transaction.error || new Error('Imaging file cleanup was cancelled.'));
    });
  } finally {
    database.close();
  }
}

async function getImagingFile(id) {
  const database = await openImagingDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(IMAGING_STORE_NAME, 'readonly');
      const request = transaction.objectStore(IMAGING_STORE_NAME).get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read the imaging file.'));
    });
  } finally {
    database.close();
  }
}

function isSupportedImagingFile(file) {
  return file.type.startsWith('image/') ||
    file.type === 'application/pdf' ||
    file.type === 'application/dicom' ||
    /\.(dcm|dicom)$/i.test(file.name);
}

function formatFileSize(size) {
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

async function downloadImagingFile(id) {
  try {
    const record = await getImagingFile(id);
    if (!record) {
      showToast('This imaging file is not available in this browser.');
      return;
    }
    const url = URL.createObjectURL(record.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = record.name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    console.error('Unable to retrieve the imaging file from this browser.', error);
    showToast('The imaging file could not be retrieved. Check browser storage and try again.');
  }
}

function patientById(id) {
  return data.patients.find((patient) => patient.id === id);
}

function invoicePatientName(invoice) {
  return patientById(invoice?.patientId)?.name || invoice?.patientName || 'Unknown patient';
}

function statusClass(status) {
  return status.toLowerCase().replace(/\s+/g, '-');
}

function statusBadge(status) {
  return `<span class="status ${statusClass(status)}">${safe(status)}</span>`;
}

function appointmentTimeMinutes(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function appointmentHasConflict(candidate, ignoredId = '') {
  const start = appointmentTimeMinutes(candidate.time);
  const duration = Number(candidate.duration);
  return data.appointments.some((appointment) => {
    if (
      appointment.id === ignoredId ||
      appointment.date !== candidate.date ||
      appointment.provider !== candidate.provider ||
      ['Cancelled', 'Completed', 'No-show', 'Postponed'].includes(appointment.status)
    ) return false;
    const otherStart = appointmentTimeMinutes(appointment.time);
    const buffer = candidate.visitType === 'Home visit' || appointment.visitType === 'Home visit' ? 30 : 0;
    return start < otherStart + appointment.duration + buffer &&
      otherStart < start + duration + buffer;
  });
}

function appointmentLocation(appointment) {
  return appointment.visitType === 'Home visit'
    ? `Home visit · ${appointment.address || 'Address not recorded'}`
    : 'In clinic';
}

function pageHeading(eyebrow, title, subtitle, actions = '') {
  return `<div class="page-heading"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="heading-subtitle">${subtitle}</p></div><div class="heading-actions">${actions}</div></div>`;
}

function appointmentCalendar(appointments) {
  const allProviders = clinicalProviders();
  const phone = isPhone();
  const selected = allProviders.includes(dayProvider) ? dayProvider : allProviders[0];
  const providers = phone ? [selected] : allProviders;
  const openingMinutes = 8 * 60;
  const slotCount = 20;
  const timeSlots = Array.from({ length: slotCount }, (_, index) => {
    const minutes = openingMinutes + index * 30;
    const hour = Math.floor(minutes / 60);
    const label = `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`;
    return `<div class="calendar-time-slot" style="grid-row:${index + 1}">${index % 2 === 0 ? label : ''}</div>`;
  }).join('');
  const columns = providers.map((provider) => {
    const cards = appointments.filter((item) => item.provider === provider).map((appointment) => {
      const [hours, minutes] = appointment.time.split(':').map(Number);
      const row = Math.max(1, Math.min(slotCount, Math.floor((hours * 60 + minutes - openingMinutes) / 30) + 1));
      const span = Math.max(1, Math.min(Math.ceil(appointment.duration / 30), slotCount - row + 1));
      const patient = patientById(appointment.patientId);
      const label = `${appointment.time} ${patient?.name || 'Unknown patient'} — ${appointment.procedure}`;
      return `<article class="calendar-appointment ${statusClass(appointment.status)} ${appointment.visitType === 'Home visit' ? 'home-visit' : ''}" style="grid-row:${row} / span ${span}" title="${safe(`${label} · ${appointmentLocation(appointment)}`)}">
        <strong>${safe(appointment.time)} · ${safe(patient?.name || 'Unknown patient')}</strong>
        <span>${safe(appointment.procedure)}</span>
        <small>${appointment.duration} min · ${safe(appointment.status)} · ${appointment.visitType === 'Home visit' ? 'Home visit' : 'Clinic'}${appointment.history?.[0]?.type === 'Rescheduled' ? ' · Rescheduled' : ''}</small>
        ${appointment.visitType === 'Home visit' ? `<small class="calendar-location">${safe(appointment.address || 'Address not recorded')}</small>` : ''}
      </article>`;
    }).join('');
    return `<div class="calendar-provider-column">${cards}</div>`;
  }).join('');
  const switcher = phone ? `<div class="provider-switch" role="tablist" aria-label="Provider">${allProviders.map((provider) => `<button type="button" role="tab" class="${provider === selected ? 'active' : ''}" data-day-provider="${safe(provider)}" aria-selected="${provider === selected}">${safe(provider.split(',')[0])}</button>`).join('')}</div>${appointments.some((item) => item.provider === selected) ? '' : '<p class="provider-empty">No visits for this provider on this day.</p>'}` : '';
  return `${switcher}<div class="schedule-calendar${phone ? ' single-provider' : ''}">
    <div class="calendar-head"><div class="calendar-head-time">TIME</div>${providers.map((provider) => `<div class="calendar-provider-head">${safe(provider)}</div>`).join('')}</div>
    <div class="calendar-body"><div class="calendar-time-column">${timeSlots}</div>${columns}</div>
  </div>`;
}

function addDays(value, offset) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + offset);
  return dateKey(date);
}

function weekDates(value) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(dateKey(date), index));
}

function weekCalendar(matches) {
  const days = weekDates(calendarDate);
  return `<div class="week-calendar">${days.map((day) => {
    const items = matches.filter((appointment) => appointment.date === day).sort((a, b) => a.time.localeCompare(b.time));
    const dayLabel = formatDate(day, { weekday: 'short' });
    return `<section class="week-day"><button class="week-day-header" data-calendar-open-day="${day}"><span>${safe(dayLabel)}</span><strong>${safe(formatDate(day, { month: 'short', day: 'numeric' }))}</strong><small>${items.length} visits</small></button><div class="week-day-list">${items.map((item) => {
      const patient = patientById(item.patientId);
      return `<button class="week-appointment ${statusClass(item.status)} ${item.visitType === 'Home visit' ? 'home-visit' : ''}" data-calendar-open-day="${day}"><strong>${safe(item.time)} · ${safe(patient?.name || 'Unknown patient')}</strong><span>${safe(item.procedure)}</span><small>${safe(item.provider)} · ${item.visitType === 'Home visit' ? 'Home visit' : 'Clinic'} · ${safe(item.status)}${item.history?.[0]?.type === 'Rescheduled' ? ' · Rescheduled' : ''}</small>${item.visitType === 'Home visit' ? `<small>${safe(item.address || 'Address not recorded')}</small>` : ''}</button>`;
    }).join('') || '<p class="week-empty">No visits</p>'}</div></section>`;
  }).join('')}</div>`;
}

function monthCalendar(matches) {
  const first = new Date(`${calendarDate.slice(0, 7)}-01T12:00:00`);
  first.setDate(1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, index) => addDays(dateKey(first), index));
  const month = calendarDate.slice(0, 7);
  const phone = isPhone();
  return `<div class="month-calendar${phone ? ' agenda' : ''}">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => `<div class="month-weekday">${day}</div>`).join('')}${days.map((day) => {
    const items = matches.filter((appointment) => appointment.date === day).sort((a, b) => a.time.localeCompare(b.time));
    const visible = phone ? items.slice(0, 2) : items.slice(0, 3);
    return `<button class="month-day ${day.slice(0, 7) === month ? '' : 'outside-month'} ${day === dateKey(today) ? 'is-today' : ''}" data-calendar-open-day="${day}"><span class="month-day-number">${Number(day.slice(-2))}</span><span class="month-day-name">${safe(formatDate(day, { weekday: 'short', month: 'short', day: 'numeric' }))}</span>${visible.map((item) => {
      const person = patientById(item.patientId)?.name || '';
      const label = phone ? `${item.time.slice(0, 5)} ${person.split(' ')[0] || ''}` : `${item.time} ${item.visitType === 'Home visit' ? '⌂ ' : ''}${item.status === 'Postponed' ? 'Postponed · ' : item.history?.[0]?.type === 'Rescheduled' ? '↻ ' : ''}${person}`;
      return `<span class="month-appointment ${statusClass(item.status)} ${item.visitType === 'Home visit' ? 'home-visit' : ''}">${safe(label.trim())}</span>`;
    }).join('')}${items.length > visible.length ? `<span class="month-more">+${items.length - visible.length}</span>` : ''}</button>`;
  }).join('')}</div>`;
}

function overviewPage() {
  const todayAppointments = data.appointments.filter((item) => item.date === appointmentDate).sort((a, b) => a.time.localeCompare(b.time));
  const confirmed = todayAppointments.filter((item) => !['Cancelled', 'No-show', 'Postponed'].includes(item.status)).length;
  const checkedIn = todayAppointments.filter((item) => item.status === 'Checked in').length;
  const recallCount = data.patients.filter((patient) => patient.status === 'Recall due').length;
  const openBalance = sumMoney(data.invoices, invoiceBalance);
  const unpaidInvoices = data.invoices.filter((invoice) => invoiceBalance(invoice) > 0).length;
  const recallPatients = data.patients.filter((patient) => patient.status === 'Recall due').slice(0, 4);
  const currentMonth = dateKey(today).slice(0, 7);
  const accSummary = computeAccountingSummary(currentMonth);
  const overdueBills = getOverdueExpenses();
  return `${pageHeading('DAILY APPOINTMENT BOOK', 'Today', safe(formatDate(appointmentDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })), '<button class="button" data-action="add-patient">＋ Add patient</button><button class="button button-primary" data-action="add-appointment">＋ Book appointment</button>')}
    <div class="metrics-grid">
      <article class="metric-card"><div class="metric-top">Scheduled visits<span class="metric-icon green">▦</span></div><div class="metric-value">${confirmed}</div><div class="metric-foot">${todayAppointments.filter((item) => item.status === 'Pending').length} awaiting confirmation</div></article>
      <article class="metric-card"><div class="metric-top">Checked in<span class="metric-icon blue">♙</span></div><div class="metric-value">${checkedIn}</div><div class="metric-foot">Ready for the care team</div></article>
      <article class="metric-card"><div class="metric-top">Open patient balance<span class="metric-icon yellow">＄</span></div><div class="metric-value">${money(openBalance)}</div><div class="metric-foot">${unpaidInvoices} invoices with a balance</div></article>
      <article class="metric-card"><div class="metric-top">Net surplus (${safe(formatMonthLabel(currentMonth))})<span class="metric-icon pink">▤</span></div><div class="metric-value">${accSummary.netAfterGoals >= 0 ? '+' : '−'}${money(Math.abs(accSummary.netAfterGoals))}</div><div class="metric-foot"><button type="button" class="text-link" data-page="accounting">${overdueBills.length ? `${overdueBills.length} overdue bill${overdueBills.length === 1 ? '' : 's'} →` : `${recallCount} recalls due · Accounting →`}</button></div></article>
    </div>
    <div class="dashboard-grid calendar-dashboard">
      <section class="panel">
        <div class="panel-header"><div><h2>${appointmentDate === dateKey(today) ? "Today's appointments" : 'Appointments'}</h2><p>${confirmed} visits · ${todayAppointments.reduce((sum, item) => sum + item.duration, 0)} minutes booked</p></div><div class="date-switch"><button data-date-shift="-1" aria-label="Previous day">‹</button><span>${safe(formatDate(appointmentDate, { month: 'short', day: 'numeric', year: 'numeric' }))}</span><button data-date-shift="1" aria-label="Next day">›</button></div></div>
        <div class="calendar-legend"><span><i class="legend-dot confirmed"></i>Confirmed</span><span><i class="legend-dot checked-in"></i>Checked in</span><span><i class="legend-dot pending"></i>Pending</span></div>
        ${todayAppointments.length ? appointmentCalendar(todayAppointments) : '<div class="empty-state"><strong>No appointments scheduled</strong>Choose another day or add an appointment.</div>'}
        <div class="panel-footer"><button class="text-link" data-page="appointments">Open full schedule →</button></div>
      </section>
      <div class="right-column">
        <section class="panel"><div class="panel-header"><div><h2>Day summary</h2><p>Front desk overview</p></div></div>
          <div class="day-summary"><div><span>Appointments</span><strong>${confirmed}</strong></div><div><span>Checked in</span><strong>${checkedIn}</strong></div><div><span>Waiting confirmation</span><strong>${todayAppointments.filter((item) => item.status === 'Pending').length}</strong></div><div><span>Providers scheduled</span><strong>${new Set(todayAppointments.map((item) => item.provider)).size}</strong></div></div>
        </section>
        <section class="panel recall-panel"><div class="panel-header"><div><h2>Website enquiries</h2><p>${websiteEnquiries.filter((item) => item.status === 'New').length} new from public site</p></div><button class="text-link" data-page="enquiries">View all</button></div>
          ${websiteEnquiries.filter((item) => item.status === 'New').slice(0, 3).map((enq) => `<div class="recall-row"><span class="patient-avatar">${safe(initials(enq.name || 'WP'))}</span><div class="recall-person"><strong>${safe(enq.name)}</strong><small>${safe(enq.phone)} · ${safe(enq.email)}</small><small>${safe(enq.note || 'Appointment enquiry')}</small></div><button class="text-link recall-contact" data-enquiry-book="${safe(enq.id)}">Book visit</button></div>`).join('') || '<div class="empty-state">No pending website enquiries.</div>'}
        </section>
        <section class="panel recall-panel"><div class="panel-header"><div><h2>Recall list</h2><p>${recallCount} patients due for follow-up</p></div><button class="text-link" data-page="patients">View all</button></div>
          ${recallPatients.length ? recallPatients.map((patient) => {
            const lastContact = data.communications.find((item) => item.patientId === patient.id);
            return `<div class="recall-row"><span class="patient-avatar">${safe(initials(patient.name))}</span><div class="recall-person"><strong>${safe(patient.name)}</strong><small>${safe(patient.phone)}</small><small>${lastContact ? `${safe(lastContact.channel)} · ${safe(lastContact.outcome)} · ${safe(formatDate(lastContact.date, { month: 'short', day: 'numeric' }))}` : 'No contact logged'}</small></div><button class="text-link recall-contact" data-recall-contact="${safe(patient.id)}">Log contact</button></div>`;
          }).join('') : '<div class="empty-state">No recalls due.</div>'}
        </section>
      </div>
    </div>`;
}

function appointmentsPage() {
  const matches = data.appointments.filter((appointment) => {
    const patient = patientById(appointment.patientId);
    const text = `${patient?.name || ''} ${appointment.procedure} ${appointment.provider} ${appointment.address || ''} ${appointment.visitType || ''}`.toLowerCase();
    return (!searchQuery || text.includes(searchQuery.toLowerCase())) &&
      (appointmentStatus === 'All statuses' || appointment.status === appointmentStatus) &&
      (patientFilter === 'All patients' || appointment.patientId === patientFilter);
  }).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const rows = matches.map((appointment) => {
    const patient = patientById(appointment.patientId);
    const actionLabel = appointment.status === 'Confirmed' ? 'Check in' : appointment.status === 'Pending' ? 'Confirm' : appointment.status === 'Checked in' ? 'Complete' : appointment.status;
    const closed = ['Completed', 'Cancelled', 'No-show', 'Postponed'].includes(appointment.status);
    const appointmentTime = new Date(`${appointment.date}T${appointment.time}`);
    const canSendBookingConfirmation = canWriteAccounting()
      && scheduleSyncReady
      && appointment.status === 'Confirmed'
      && Boolean(appointment.reminderConsentEventId)
      && Boolean(patient?.phone)
      && Number.isFinite(appointmentTime.getTime())
      && appointmentTime.getTime() > Date.now();
    const final = ['Completed', 'Cancelled', 'No-show'].includes(appointment.status);
    const changeHistory = (appointment.history || []).map((change) => {
      const from = `${formatDate(change.fromDate, { month: 'short', day: 'numeric' })} ${change.fromTime}`;
      const to = change.toDate ? ` to ${formatDate(change.toDate, { month: 'short', day: 'numeric' })} ${change.toTime}` : '';
      return `${change.type} from ${from}${to}: ${change.reason}`;
    });
    const locationDetails = appointment.visitType === 'Home visit'
      ? `<div class="table-sub">Home visit · ${safe(appointment.address || 'Address not recorded')}</div>${appointment.accessNotes ? `<div class="table-sub">${safe(appointment.accessNotes)}</div>` : ''}`
      : '';
    return `<tr><td><span class="table-primary">${safe(formatDate(appointment.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</span><div class="table-sub">${safe(appointment.time)} · ${appointment.duration} min</div>${changeHistory.map((change) => `<div class="table-sub schedule-change">${safe(change)}</div>`).join('')}</td><td><button class="table-action patient-row-link" data-open-chart="${safe(appointment.patientId)}">${safe(patient?.name || 'Unknown patient')}</button><div class="table-sub">${safe(patient?.phone || '')}</div></td><td>${safe(appointment.procedure)}${locationDetails}</td><td>${safe(appointment.provider)}</td><td>${statusBadge(appointment.status)}</td><td><div class="table-actions"><button class="table-action" data-edit-appointment="${safe(appointment.id)}" ${appointment.status === 'Completed' ? 'disabled' : ''}>Edit</button>${appointment.status !== 'Completed' ? `<button class="table-action" data-reschedule-appointment="${safe(appointment.id)}">Reschedule</button>` : ''}${!closed ? `<button class="table-action" data-postpone-appointment="${safe(appointment.id)}">Postpone</button><button class="table-action" data-appointment-status="${safe(appointment.id)}">${safe(actionLabel)}</button><button class="table-action" data-appointment-outcome="No-show" data-appointment-id="${safe(appointment.id)}">No-show</button><button class="table-action destructive-link" data-appointment-outcome="Cancelled" data-appointment-id="${safe(appointment.id)}">Cancel</button>` : ''}${canSendBookingConfirmation ? `<button type="button" class="table-action" data-send-booking-confirmation="${safe(appointment.id)}">Send booking confirmation</button>` : ''}</div></td></tr>`;
  }).join('');
  let dateLabel = 'All appointments';
  let viewContent = `<div class="table-wrap"><table><thead><tr><th>DATE &amp; TIME</th><th>PATIENT</th><th>PROCEDURE</th><th>PROVIDER</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="table-empty">No appointments match your search.</td></tr>'}</tbody></table></div>`;
  if (appointmentView === 'week') {
    const days = weekDates(calendarDate);
    dateLabel = `${formatDate(days[0], { month: 'short', day: 'numeric' })} – ${formatDate(days[6], { month: 'short', day: 'numeric', year: 'numeric' })}`;
    viewContent = weekCalendar(matches);
  } else if (appointmentView === 'month') {
    dateLabel = formatDate(calendarDate, { month: 'long', year: 'numeric' });
    viewContent = monthCalendar(matches);
  }
  const dateControls = appointmentView === 'list'
    ? '<strong>All appointments</strong>'
    : `<button class="button button-small" data-calendar-today>Today</button><button class="date-arrow" data-calendar-shift="-1" aria-label="Previous ${appointmentView}">‹</button><strong>${safe(dateLabel)}</strong><button class="date-arrow" data-calendar-shift="1" aria-label="Next ${appointmentView}">›</button>`;
  const controls = `<div class="appointment-view-toolbar"><div class="view-switch" role="group" aria-label="Calendar view">${[['list', 'List'], ['week', 'Week'], ['month', 'Month']].map(([value, label]) => `<button class="${appointmentView === value ? 'active' : ''}" data-appointment-view="${value}">${label}</button>`).join('')}</div><div class="calendar-date-controls">${dateControls}</div></div>`;
  const newEnquiryCount = websiteEnquiries.filter((item) => item.status === 'New').length;
  const enquiryBanner = newEnquiryCount
    ? `<div class="enquiry-banner"><span><strong>${newEnquiryCount} new website appointment request${newEnquiryCount === 1 ? '' : 's'}</strong> received from the public clinic site.</span><button type="button" class="button button-small button-primary" data-page="enquiries">Review &amp; book →</button></div>`
    : '';
  const rescheduleRequestsPanel = canWriteAccounting()
    ? `<section class="panel whatsapp-reschedule-panel">
        <div class="panel-header"><div><h2>Patient reschedule requests</h2><p>Contact the patient, update the schedule if needed, then mark the request handled.</p></div><button type="button" class="button button-small" data-refresh-whatsapp-reschedule-requests ${whatsappRescheduleRequestsLoading ? 'disabled' : ''}>↻ Refresh</button></div>
        ${whatsappRescheduleRequestsError ? `<p class="form-error">${safe(whatsappRescheduleRequestsError)}</p>` : ''}
        ${whatsappRescheduleRequestsLoading && !whatsappRescheduleRequestsLoaded ? '<div class="empty-state">Loading reschedule requests…</div>' : ''}
        ${whatsappRescheduleRequestsLoaded && !whatsappRescheduleRequestsError && whatsappRescheduleRequests.length === 0 ? '<div class="empty-state">No pending patient reschedule requests.</div>' : ''}
        ${whatsappRescheduleRequests.map((request) => {
          const appointmentExists = data.appointments.some((appointment) => String(appointment.id) === String(request.appointmentId));
          return `<div class="recall-row"><span class="patient-avatar" aria-hidden="true">↻</span><div class="recall-person"><strong>${safe(request.patientName || 'Patient')}</strong><small>${safe(request.patientPhone)} · Received ${safe(request.requestedAt)}</small><small>Current appointment: ${safe(request.originalAppointmentAt)}</small></div><div class="table-actions"><button type="button" class="table-action" data-reschedule-appointment="${safe(request.appointmentId)}" ${appointmentExists ? '' : 'disabled'}>Open appointment</button><button type="button" class="table-action" data-complete-whatsapp-reschedule="${safe(request.id)}">Mark handled</button></div></div>`;
        }).join('')}
      </section>`
    : '';
  return `${pageHeading('SCHEDULE', 'Schedule', 'View visits by date, update statuses, or make changes.', '<button class="button button-primary" data-action="add-appointment">＋ Book appointment</button>')}
    ${enquiryBanner}
    ${rescheduleRequestsPanel}
    <div class="summary-strip"><span><strong>${matches.length}</strong> appointments shown</span><span><strong>${data.appointments.filter((a) => a.date === dateKey(today) && a.status !== 'Cancelled' && a.status !== 'Postponed').length}</strong> today</span></div>
    <div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search appointments" placeholder="Search patient, address, procedure or provider…" value="${safe(searchQuery)}"></label><select class="select-control" id="status-filter" aria-label="Filter by status"><option>All statuses</option>${['Confirmed', 'Checked in', 'Pending', 'Postponed', 'Completed', 'Cancelled', 'No-show'].map((status) => `<option ${appointmentStatus === status ? 'selected' : ''}>${status}</option>`).join('')}</select><select class="select-control" id="patient-filter" aria-label="Filter by patient"><option value="All patients">All patients</option>${data.patients.map((p) => `<option value="${safe(p.id)}" ${patientFilter === p.id ? 'selected' : ''}>${safe(p.name)}</option>`).join('')}</select></div>
    ${controls}${viewContent}`;
}

function enquiriesPage() {
  const matches = websiteEnquiries.filter((item) => {
    const q = searchQuery.toLowerCase();
    const text = `${item.name} ${item.phone} ${item.email} ${item.note || ''}`.toLowerCase();
    return (!q || text.includes(q)) &&
      (enquiryStatusFilter === 'All statuses' || item.status === enquiryStatusFilter);
  });
  const newCount = websiteEnquiries.filter((item) => item.status === 'New').length;
  const contactedCount = websiteEnquiries.filter((item) => item.status === 'Contacted').length;
  const scheduledCount = websiteEnquiries.filter((item) => item.status === 'Scheduled').length;
  const rows = matches.map((item) => {
    const submitted = item.createdAt ? new Date(item.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Just now';
    const badgeStatus = item.status === 'New' ? 'Pending' : item.status === 'Scheduled' ? 'Confirmed' : item.status === 'Contacted' ? 'In review' : 'Draft';
    return `<tr>
      <td><span class="table-primary">${safe(submitted)}</span><div class="table-sub">${safe(item.source || 'Website form')}</div></td>
      <td><span class="table-primary">${safe(item.name)}</span><div class="table-sub">${safe(item.phone)} · ${safe(item.email)}</div></td>
      <td>${safe(item.note || 'No additional note provided.')}</td>
      <td><span class="status ${statusClass(badgeStatus)}">${safe(item.status)}</span></td>
      <td><div class="table-actions">
        ${item.status !== 'Scheduled' ? `<button class="table-action" data-enquiry-book="${safe(item.id)}">Book visit</button>` : ''}
        ${item.status === 'New' ? `<button class="table-action" data-enquiry-status="Contacted" data-enquiry-id="${safe(item.id)}">Mark contacted</button>` : ''}
        ${item.status !== 'Archived' ? `<button class="table-action" data-enquiry-status="Archived" data-enquiry-id="${safe(item.id)}">Archive</button>` : ''}
        <button class="table-action destructive-link" data-enquiry-delete="${safe(item.id)}">Delete</button>
      </div></td>
    </tr>`;
  }).join('');
  return `${pageHeading('PUBLIC SITE INBOX', 'Website requests', 'Appointment enquiries submitted from the MEBA Dental Clinic public website.', '<button class="button" data-action="refresh-enquiries">↻ Refresh</button><button class="button button-primary" data-action="open-public-site">Open booking form ↗</button>')}
    <div class="summary-strip"><span><strong>${newCount}</strong> new</span><span><strong>${contactedCount}</strong> contacted</span><span><strong>${scheduledCount}</strong> scheduled</span><span><strong>${websiteEnquiries.length}</strong> total requests</span></div>
    <div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search website requests" placeholder="Search name, phone, email or note…" value="${safe(searchQuery)}"></label><select class="select-control" id="enquiry-status-filter" aria-label="Filter by request status"><option>All statuses</option>${['New', 'Contacted', 'Scheduled', 'Archived'].map((status) => `<option ${enquiryStatusFilter === status ? 'selected' : ''}>${status}</option>`).join('')}</select></div>
    <div class="table-wrap"><table><thead><tr><th>SUBMITTED</th><th>PATIENT &amp; CONTACT</th><th>REQUEST NOTE</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="table-empty">No website requests yet. Enquiries submitted on the public website appear here automatically.</td></tr>'}</tbody></table></div>`;
}

function patientsPage() {
  const matches = data.patients.filter((patient) => {
    const queryMatch = `${patient.name} ${patient.email} ${patient.phone} ${patient.id}`.toLowerCase().includes(searchQuery.toLowerCase());
    return queryMatch && (patientFilter === 'All patients' || patient.status === patientFilter);
  });
  const rows = matches.map((patient, index) => `<tr><td><div class="table-person"><span class="patient-avatar tone-${index % 4}">${safe(initials(patient.name))}</span><div><div class="table-primary">${safe(patient.name)}</div><div class="table-sub">Patient ID · ${safe(patient.id.toUpperCase())}</div></div></div></td><td>${safe(patient.phone)}<div class="table-sub">${safe(patient.email || 'No email recorded')}</div></td><td>${safe(formatDate(patient.dob, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${patient.lastVisit ? safe(formatDate(patient.lastVisit, { month: 'short', day: 'numeric', year: 'numeric' })) : 'No visit recorded'}</td><td>${statusBadge(patient.status)}</td><td><button class="table-action" data-open-chart="${safe(patient.id)}">Open chart</button></td></tr>`).join('');
  return `${pageHeading('PATIENT DIRECTORY', 'Patients', 'A thoughtful record of everyone in your care.', '<button class="button button-primary" data-action="add-patient">＋ Add patient <span>↗</span></button>')}
    <div class="summary-strip"><span><strong>${data.patients.length}</strong> total patients</span><span><strong>${data.patients.filter((p) => p.status === 'Recall due').length}</strong> recall reminders due</span></div>
    <div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search patients" placeholder="Search name, phone, email or patient ID…" value="${safe(searchQuery)}"></label><select class="select-control" id="patient-filter" aria-label="Filter patients"><option>All patients</option><option ${patientFilter === 'Active' ? 'selected' : ''}>Active</option><option ${patientFilter === 'Recall due' ? 'selected' : ''}>Recall due</option></select></div>
    <div class="table-wrap"><table><thead><tr><th>PATIENT</th><th>CONTACT</th><th>DATE OF BIRTH</th><th>LAST VISIT</th><th>RECORD STATUS</th><th>CHART</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="table-empty">No patients found. Try another search.</td></tr>'}</tbody></table></div>`;
}

function stampSettings() {
  return {
    ...DEFAULT_STAMP_SETTINGS,
    ...(data?.clinicStampSettings && typeof data.clinicStampSettings === 'object' ? data.clinicStampSettings : {}),
    signaturesByProvider: {
      ...(data?.clinicStampSettings?.signaturesByProvider && typeof data.clinicStampSettings.signaturesByProvider === 'object'
        ? data.clinicStampSettings.signaturesByProvider
        : {})
    }
  };
}

function providerSignature(name) {
  const settings = stampSettings();
  const key = String(name || PRIMARY_PROVIDER).trim();
  return settings.signaturesByProvider[key] || settings.signaturesByProvider[PRIMARY_PROVIDER] || '';
}

function clinicStampMarkup(options = {}) {
  const settings = stampSettings();
  if (settings.stampImage) {
    return `<img class="edoc-stamp-img" src="${safe(settings.stampImage)}" alt="${safe(settings.stampTitle || 'Clinic stamp')}">`;
  }
  const color = /^#[0-9a-f]{3,8}$/i.test(settings.stampColor || '') ? settings.stampColor : '#233368';
  const title = (settings.stampTitle || 'MEBA DENTAL CLINIC').slice(0, 26);
  const subtitle = (settings.stampSubtitle || 'JOWAI · MEGHALAYA').slice(0, 24);
  const centerTag = options.centerLabel || 'VERIFIED';
  const regLine = (settings.clinicRegNo || 'MEBA-JOWAI-DC').slice(0, 20);
  return `<svg class="edoc-stamp-svg" viewBox="0 0 120 120" role="img" aria-label="${safe(title)} official stamp">
    <circle cx="60" cy="60" r="55" fill="none" stroke="${safe(color)}" stroke-width="2.6"/>
    <circle cx="60" cy="60" r="49" fill="none" stroke="${safe(color)}" stroke-width="1" stroke-dasharray="2.5 2"/>
    <circle cx="60" cy="60" r="32" fill="none" stroke="${safe(color)}" stroke-width="1.2"/>
    <text x="60" y="23" text-anchor="middle" fill="${safe(color)}" font-size="7.5" font-weight="700" letter-spacing="0.9">${safe(title)}</text>
    <text x="60" y="55" text-anchor="middle" fill="${safe(color)}" font-size="9" font-weight="800" letter-spacing="1.2">${safe(centerTag)}</text>
    <text x="60" y="67" text-anchor="middle" fill="${safe(color)}" font-size="6.4" font-weight="600" letter-spacing="0.4">${safe(regLine)}</text>
    <text x="60" y="102" text-anchor="middle" fill="${safe(color)}" font-size="6.8" font-weight="700" letter-spacing="0.7">${safe(subtitle)}</text>
  </svg>`;
}

function signatureVisualMarkup(signatureUrl, signerName, signerTitle = '') {
  const displayTitle = signerTitle || stampSettings().prescriberTitle || '';
  const sigVisual = signatureUrl
    ? `<img class="edoc-signature-img" src="${safe(signatureUrl)}" alt="Signature of ${safe(signerName)}">`
    : `<div class="edoc-signature-script">${safe(signerName)}</div>`;
  return `<div class="edoc-sign-box">
    ${sigVisual}
    <div class="edoc-sign-line">
      <strong>${safe(signerName)}</strong>
      ${displayTitle ? `<span>${safe(displayTitle)}</span>` : ''}
    </div>
  </div>`;
}

function normalizeWhatsAppDigits(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

function buildWhatsAppHref(phone, text) {
  const digits = normalizeWhatsAppDigits(phone);
  const encoded = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function buildMailtoHref(toEmail, subject, text) {
  const target = String(toEmail || '').trim();
  return `mailto:${encodeURIComponent(target)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}

function mergeElectronicDocEntry(entry) {
  if (!entry || !entry.id) return;
  data.electronicDocs = Array.isArray(data.electronicDocs) ? data.electronicDocs : [];
  const existingIdx = data.electronicDocs.findIndex((item) => item.id === entry.id);
  if (existingIdx !== -1) {
    data.electronicDocs[existingIdx] = { ...data.electronicDocs[existingIdx], ...entry };
  } else {
    data.electronicDocs.unshift(entry);
  }
  if (data.electronicDocs.length > 1000) {
    data.electronicDocs = data.electronicDocs.slice(0, 1000);
  }
}

async function syncDocumentsFromServer() {
  try {
    const res = await apiFetch('/api/documents');
    if (!res.ok) return;
    const payload = await res.json();
    if (!payload.ok || !Array.isArray(payload.documents)) return;
    const byId = new Map();
    payload.documents.forEach((doc) => {
      if (doc && doc.id) byId.set(doc.id, doc);
    });
    (data.electronicDocs || []).forEach((doc) => {
      if (doc && doc.id && !byId.has(doc.id)) byId.set(doc.id, doc);
    });
    data.electronicDocs = [...byId.values()]
      .sort((a, b) => String(b.timestamp || b.date || '').localeCompare(String(a.timestamp || a.date || '')))
      .slice(0, 1000);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    if (['documents', 'chart'].includes(activePage)) render();
  } catch {
    // Keep local browser backup when server log endpoint is unreachable.
  }
}

function recordElectronicDocLog({
  patientId = '',
  patientName = '',
  docType,
  recordId = '',
  docCode = '',
  title = '',
  channel,
  recipient = '',
  status,
  signedBy = '',
  stamped = false,
  summary = ''
}) {
  const operator = activeOperator();
  const entry = {
    id: `edoc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    patientId: String(patientId || ''),
    patientName: patientName || patientById(patientId)?.name || 'Patient',
    docType,
    recordId: String(recordId || ''),
    docCode: String(docCode || recordId || ''),
    title: title || `${docType} ${docCode || recordId}`.trim(),
    channel,
    recipient: String(recipient || ''),
    status,
    signedBy: String(signedBy || ''),
    stamped: Boolean(stamped),
    summary: String(summary || ''),
    actorName: operator.name,
    actorRole: operator.role,
    date: dateKey(today),
    timestamp: new Date().toISOString()
  };
  mergeElectronicDocEntry(entry);
  saveData(canWriteAccounting() ? 'documents' : '');
  void apiFetch('/api/documents', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(entry)
  }).catch(() => {});
  return entry;
}

function buildPrescriptionDocPayload(prescription) {
  const patient = patientById(prescription.patientId);
  const settings = stampSettings();
  const rxCode = prescription.rxCode || prescription.id.toUpperCase();
  const signerName = prescription.signedBy || prescription.prescriber || PRIMARY_PROVIDER;
  const signerTitle = prescription.signedByTitle || [settings.prescriberTitle, settings.prescriberRegNo ? `Reg: ${settings.prescriberRegNo}` : ''].filter(Boolean).join(' · ');
  const isSigned = Boolean(prescription.signedBy && prescription.stamped);
  const signatureUrl = prescription.signatureSnapshot || (isSigned ? providerSignature(signerName) : '');
  const issueDate = prescription.date ? formatDate(prescription.date, { month: 'long', day: 'numeric', year: 'numeric' }) : formatDate(dateKey(today), { month: 'long', day: 'numeric', year: 'numeric' });
  const chart = data.patientCharts[prescription.patientId] || {};
  const allergy = String(chart.allergies || '').trim();
  const hasAllergy = allergy && !/^(none|no known)/i.test(allergy);
  const rxDetails = [
    ['Dose', prescription.dose],
    ['Route', prescription.route],
    ['Frequency', prescription.frequency],
    ['Duration', prescription.duration],
    ['Quantity', prescription.quantity && prescription.quantity !== '—' ? prescription.quantity : ''],
    ['Refills', prescription.refills && prescription.refills !== '—' ? prescription.refills : '']
  ].filter(([, v]) => v);

  const html = `<article class="edoc-sheet">
    <header class="edoc-letterhead">
      <div class="edoc-clinic-id">
        <strong>${safe(settings.clinicName)}</strong>
        <span>${safe(settings.clinicAddress)}</span>
        <span>Tel: ${safe(settings.clinicPhone)} · ${safe(settings.clinicEmail)}${settings.clinicRegNo ? ` · Reg: ${safe(settings.clinicRegNo)}` : ''}</span>
      </div>
      <div class="edoc-doc-meta">
        <span class="edoc-doc-badge">Electronic Prescription</span>
        <small>Rx No: <strong>${safe(rxCode)}</strong></small>
        <small>Date: ${safe(issueDate)}</small>
        <small>Status: ${safe(prescription.status || 'Draft')}</small>
      </div>
    </header>
    <section class="edoc-patient-strip">
      <div><span>Patient</span><strong>${safe(patient?.name || 'Unknown patient')}</strong></div>
      <div><span>Contact</span><strong>${safe([patient?.phone, patient?.email].filter(Boolean).join(' · ') || 'Not recorded')}</strong></div>
      ${prescription.indication ? `<div><span>Clinical indication / tooth</span><strong>${safe(prescription.indication)}</strong></div>` : ''}
      ${prescription.pharmacy ? `<div><span>Pharmacy note</span><strong>${safe(prescription.pharmacy)}</strong></div>` : ''}
    </section>
    ${hasAllergy ? `<p class="patient-alert"><strong>Allergy / sensitivity alert:</strong> ${safe(allergy)}</p>` : ''}
    <section class="edoc-rx-box">
      <div class="edoc-rx-head">
        <span class="edoc-rx-symbol" aria-hidden="true">℞</span>
        <div>
          <h3>${safe(prescription.medication || 'Medication')}${prescription.strength && prescription.strength !== 'Not specified' ? ` · ${safe(prescription.strength)}` : ''}</h3>
          <small>Prescribed by ${safe(prescription.prescriber || signerName)}${prescription.startDate ? ` · Start ${safe(formatDate(prescription.startDate, { month: 'short', day: 'numeric', year: 'numeric' }))}` : ''}${prescription.endDate ? ` · Review ${safe(formatDate(prescription.endDate, { month: 'short', day: 'numeric', year: 'numeric' }))}` : ''}</small>
        </div>
      </div>
      ${rxDetails.length ? `<dl class="edoc-rx-grid">${rxDetails.map(([k, v]) => `<div><dt>${safe(k)}</dt><dd>${safe(v)}</dd></div>`).join('')}</dl>` : ''}
      ${prescription.directions ? `<div class="edoc-directions"><strong>Patient directions</strong><p>${safe(prescription.directions)}</p></div>` : ''}
      ${prescription.notes ? `<div class="edoc-directions"><strong>Clinical notes</strong><p>${safe(prescription.notes)}</p></div>` : ''}
    </section>
    <footer class="edoc-sign-footer">
      <div class="edoc-stamp-wrap">
        ${isSigned ? clinicStampMarkup({ centerLabel: 'SIGNED Rx' }) : '<span class="edoc-unsigned-pill">Not yet signed &amp; stamped</span>'}
      </div>
      ${isSigned ? signatureVisualMarkup(signatureUrl, signerName, signerTitle) : `<div class="edoc-sign-box"><div class="edoc-sign-line"><strong>${safe(signerName)}</strong><span>Pending clinician signature</span></div></div>`}
    </footer>
    <div class="edoc-verify-foot">
      <span>${isSigned ? `Signed &amp; stamped electronically on ${safe(prescription.signedAt || issueDate)}` : 'Draft prescription — sign &amp; stamp before issuing'}</span>
      <span>Verification ID: ${safe(prescription.verificationCode || rxCode)}</span>
    </div>
  </article>`;

  const lines = [
    `*${settings.clinicName}* — Electronic Prescription (${rxCode})`,
    `${settings.clinicAddress} | ${settings.clinicPhone}`,
    `Patient: ${patient?.name || 'Patient'}`,
    `Date: ${issueDate}`,
    '',
    `℞ *${prescription.medication || 'Medication'}*${prescription.strength && prescription.strength !== 'Not specified' ? ` (${prescription.strength})` : ''}`,
    rxDetails.map(([k, v]) => `• ${k}: ${v}`).join('\n'),
    prescription.directions ? `Directions: ${prescription.directions}` : '',
    prescription.indication ? `Indication: ${prescription.indication}` : '',
    '',
    isSigned
      ? `Signed & Stamped Electronically by ${signerName}${signerTitle ? ` (${signerTitle})` : ''} on ${prescription.signedAt || issueDate}\nVerification Code: ${prescription.verificationCode || rxCode}`
      : 'Status: Draft (awaiting clinician signature & clinic stamp)'
  ].filter(Boolean).join('\n');

  const emailHtml = `<div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;padding:20px;border:1px solid #ddd;border-radius:10px;color:#172445;">
    <h2 style="margin:0 0 4px;">${safe(settings.clinicName)}</h2>
    <p style="margin:0 0 14px;color:#5c6788;font-size:13px;">${safe(settings.clinicAddress)} · ${safe(settings.clinicPhone)}</p>
    <p style="margin:0 0 12px;"><strong>Electronic Prescription · ${safe(rxCode)}</strong> (${safe(issueDate)})</p>
    <p style="margin:0 0 12px;">Patient: <strong>${safe(patient?.name || 'Patient')}</strong></p>
    <div style="padding:14px;background:#f7f6fb;border:1px solid #dfdcf2;border-radius:8px;margin-bottom:14px;">
      <p style="margin:0 0 8px;font-size:16px;"><strong>℞ ${safe(prescription.medication || 'Medication')} ${safe(prescription.strength && prescription.strength !== 'Not specified' ? prescription.strength : '')}</strong></p>
      ${rxDetails.map(([k, v]) => `<p style="margin:3px 0;font-size:13px;"><strong>${safe(k)}:</strong> ${safe(v)}</p>`).join('')}
      ${prescription.directions ? `<p style="margin:8px 0 0;font-size:13px;"><strong>Directions:</strong> ${safe(prescription.directions)}</p>` : ''}
    </div>
    <p style="font-size:12px;color:#3d4c72;">${isSigned ? `Signed &amp; stamped electronically by <strong>${safe(signerName)}</strong>${signerTitle ? ` (${safe(signerTitle)})` : ''} · Verification ID: ${safe(prescription.verificationCode || rxCode)}` : 'Prescription draft'}</p>
  </div>`;

  return {
    docType: 'Prescription',
    recordId: prescription.id,
    docCode: rxCode,
    title: `${prescription.medication || 'Prescription'}${prescription.strength && prescription.strength !== 'Not specified' ? ` ${prescription.strength}` : ''}`,
    patientId: prescription.patientId,
    patientName: patient?.name || 'Unknown patient',
    patientEmail: patient?.email || '',
    patientPhone: patient?.phone || '',
    signedBy: isSigned ? signerName : '',
    stamped: isSigned,
    subject: `${settings.clinicName} — Electronic Prescription (${rxCode}) for ${patient?.name || 'Patient'}`,
    textBody: lines,
    htmlBody: emailHtml,
    sheetHtml: html,
    summary: `${prescription.medication || 'Medication'} · ${[prescription.dose, prescription.frequency, prescription.duration].filter(Boolean).join(', ') || 'Rx'}`
  };
}

function buildBillingDocPayload(invoice, payment = null) {
  const patient = patientById(invoice.patientId);
  const settings = stampSettings();
  const isReceipt = Boolean(payment);
  const docCode = isReceipt ? `RCPT-${payment.id.toUpperCase()}` : invoice.id;
  const docType = isReceipt ? 'Receipt' : 'Invoice';
  const lines = invoiceItems(invoice);
  const subtotal = invoice.subtotal ?? sumMoney(lines, (item) => Number(item.quantity) * Number(item.unitPrice));
  const reversedAmount = isReceipt ? fromCents(paymentReversalCents(payment)) : 0;
  const balance = invoiceBalance(invoice);
  const issueDate = formatDate(isReceipt ? payment.date : invoice.date, { month: 'long', day: 'numeric', year: 'numeric' });
  const dueDate = formatDate(invoiceDueDate(invoice), { month: 'long', day: 'numeric', year: 'numeric' });
  const signerName = activeOperator().name || PRIMARY_PROVIDER;
  const signatureUrl = providerSignature(signerName) || providerSignature(PRIMARY_PROVIDER);
  const stampLabel = isReceipt ? 'PAID RECEIPT' : (balance <= 0 ? 'SETTLED' : 'OFFICIAL');

  const html = `<article class="edoc-sheet">
    <header class="edoc-letterhead">
      <div class="edoc-clinic-id">
        <strong>${safe(settings.clinicName)}</strong>
        <span>${safe(settings.clinicAddress)}</span>
        <span>Tel: ${safe(settings.clinicPhone)} · ${safe(settings.clinicEmail)}${settings.clinicRegNo ? ` · Reg: ${safe(settings.clinicRegNo)}` : ''}</span>
      </div>
      <div class="edoc-doc-meta">
        <span class="edoc-doc-badge">${isReceipt ? 'Electronic Payment Receipt' : 'Electronic Patient Invoice'}</span>
        <small>${isReceipt ? 'Receipt' : 'Invoice'}: <strong>${safe(docCode)}</strong></small>
        ${isReceipt ? `<small>Invoice Ref: ${safe(invoice.id)}</small>` : ''}
        <small>Date: ${safe(issueDate)}</small>
        ${!isReceipt ? `<small>Due: ${safe(dueDate)} · ${safe(invoiceStatus(invoice))}</small>` : `<small>Method: ${safe(payment.method)}${payment.reference ? ` · Ref: ${safe(payment.reference)}` : ''}</small>`}
      </div>
    </header>
    <section class="edoc-patient-strip">
      <div><span>Billed to</span><strong>${safe(invoicePatientName(invoice))}</strong></div>
      <div><span>Contact</span><strong>${safe([patient?.phone, patient?.email].filter(Boolean).join(' · ') || 'Not recorded')}</strong></div>
    </section>
    <table class="edoc-table">
      <thead><tr><th>Description</th><th>Qty</th><th>Unit fee</th><th>Amount</th></tr></thead>
      <tbody>${lines.map((item) => `<tr><td>${safe(item.description)}</td><td>${safe(item.quantity)}</td><td>${moneyPrecise(item.unitPrice)}</td><td>${moneyPrecise(fromCents(Number(item.quantity) * toCents(item.unitPrice)))}</td></tr>`).join('')}</tbody>
    </table>
    <div class="edoc-totals">
      <div><span>Items subtotal</span><strong>${moneyPrecise(subtotal)}</strong></div>
      ${invoice.tax ? `<div><span>Tax / fees</span><strong>${moneyPrecise(invoice.tax)}</strong></div>` : ''}
      ${invoice.discount ? `<div><span>Discount</span><strong>−${moneyPrecise(invoice.discount)}</strong></div>` : ''}
      ${invoice.insuranceEstimate ? `<div><span>Coverage estimate</span><strong>−${moneyPrecise(invoice.insuranceEstimate)}</strong></div>` : ''}
      <div class="edoc-total-strong"><span>Patient responsibility</span><strong>${moneyPrecise(invoice.total)}</strong></div>
      ${isReceipt ? `<div><span>Payment received</span><strong>${moneyPrecise(payment.amount)}</strong></div>${reversedAmount ? `<div><span>Amount reversed</span><strong>−${moneyPrecise(reversedAmount)}</strong></div>` : ''}<div><span>Net payment applied</span><strong>${moneyPrecise(paymentNet(payment))}</strong></div>` : `<div><span>Paid to date</span><strong>${moneyPrecise(invoice.paidAmount || 0)}</strong></div>`}
      <div class="edoc-total-strong"><span>Remaining balance</span><strong>${moneyPrecise(balance)}</strong></div>
    </div>
    <footer class="edoc-sign-footer">
      <div class="edoc-stamp-wrap">
        ${clinicStampMarkup({ centerLabel: stampLabel })}
      </div>
      ${signatureVisualMarkup(signatureUrl, PRIMARY_PROVIDER, 'Authorized Signatory · MEBA Dental Clinic')}
    </footer>
    <div class="edoc-verify-foot">
      <span>Electronic ${isReceipt ? 'receipt' : 'invoice'} issued by ${safe(settings.clinicName)}</span>
      <span>Document Ref: ${safe(docCode)}</span>
    </div>
  </article>`;

  const textBody = [
    `*${settings.clinicName}* — ${isReceipt ? 'Electronic Payment Receipt' : 'Electronic Invoice'} (${docCode})`,
    `${settings.clinicAddress} | ${settings.clinicPhone}`,
    `Patient: ${invoicePatientName(invoice)}`,
    `Date: ${issueDate}`,
    isReceipt ? `Invoice Ref: ${invoice.id} | Method: ${payment.method}${payment.reference ? ` (${payment.reference})` : ''}` : `Due Date: ${dueDate} | Status: ${invoiceStatus(invoice)}`,
    '',
    lines.map((item) => `• ${item.description} (${item.quantity} × ${moneyPrecise(item.unitPrice)}) = ${moneyPrecise(fromCents(Number(item.quantity) * toCents(item.unitPrice)))}`).join('\n'),
    '',
    `Total Responsibility: ${moneyPrecise(invoice.total)}`,
    isReceipt ? `Net Payment Received: ${moneyPrecise(paymentNet(payment))}` : `Paid to Date: ${moneyPrecise(invoice.paidAmount || 0)}`,
    `Remaining Balance: ${moneyPrecise(balance)}`,
    '',
    `Issued by ${settings.clinicName}`
  ].join('\n');

  const emailHtml = `<div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;padding:20px;border:1px solid #ddd;border-radius:10px;color:#172445;">
    <h2 style="margin:0 0 4px;">${safe(settings.clinicName)}</h2>
    <p style="margin:0 0 14px;color:#5c6788;font-size:13px;">${safe(settings.clinicAddress)} · ${safe(settings.clinicPhone)}</p>
    <p style="margin:0 0 12px;"><strong>${isReceipt ? 'Electronic Payment Receipt' : 'Electronic Patient Invoice'} · ${safe(docCode)}</strong> (${safe(issueDate)})</p>
    <p style="margin:0 0 12px;">Patient: <strong>${safe(invoicePatientName(invoice))}</strong></p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:14px;font-size:13px;">
      <thead><tr style="background:#f7f6fb;"><th style="padding:8px;text-align:left;">Description</th><th style="padding:8px;text-align:left;">Qty</th><th style="padding:8px;text-align:right;">Amount</th></tr></thead>
      <tbody>${lines.map((item) => `<tr><td style="padding:8px;border-bottom:1px solid #eee;">${safe(item.description)}</td><td style="padding:8px;border-bottom:1px solid #eee;">${safe(item.quantity)}</td><td style="padding:8px;border-bottom:1px solid #eee;text-align:right;">${moneyPrecise(fromCents(Number(item.quantity) * toCents(item.unitPrice)))}</td></tr>`).join('')}</tbody>
    </table>
    <p style="margin:4px 0;font-size:13px;"><strong>Patient responsibility:</strong> ${moneyPrecise(invoice.total)}</p>
    <p style="margin:4px 0;font-size:13px;"><strong>${isReceipt ? 'Net payment received' : 'Paid to date'}:</strong> ${moneyPrecise(isReceipt ? paymentNet(payment) : (invoice.paidAmount || 0))}</p>
    <p style="margin:4px 0;font-size:14px;"><strong>Remaining balance:</strong> ${moneyPrecise(balance)}</p>
    <p style="margin-top:14px;font-size:12px;color:#5c6788;">Thank you for choosing ${safe(settings.clinicName)}.</p>
  </div>`;

  return {
    docType,
    recordId: isReceipt ? payment.id : invoice.id,
    docCode,
    title: isReceipt ? `Payment Receipt · ${invoice.id} (${moneyPrecise(paymentNet(payment))})` : `Invoice ${invoice.id} · ${invoice.service}`,
    patientId: invoice.patientId,
    patientName: invoicePatientName(invoice),
    patientEmail: patient?.email || '',
    patientPhone: patient?.phone || '',
    signedBy: PRIMARY_PROVIDER,
    stamped: true,
    subject: `${settings.clinicName} — ${isReceipt ? 'Payment Receipt' : 'Invoice'} ${docCode} for ${invoicePatientName(invoice)}`,
    textBody,
    htmlBody: emailHtml,
    sheetHtml: html,
    summary: isReceipt ? `Paid ${moneyPrecise(paymentNet(payment))} (${payment.method}) · Balance ${moneyPrecise(balance)}` : `${invoice.service} · Total ${moneyPrecise(invoice.total)} · Balance ${moneyPrecise(balance)}`
  };
}

function chartTabs() {
  const docCount = activePatientId
    ? data.prescriptions.filter((p) => p.patientId === activePatientId).length +
      data.invoices.filter((inv) => inv.patientId === activePatientId).length +
      (data.electronicDocs || []).filter((d) => d.patientId === activePatientId).length
    : 0;
  const tabs = [
    ['summary', 'Summary'], ['teeth', 'Dental chart'], ['notes', 'Clinical notes'],
    ['imaging', 'Imaging'], ['prescriptions', 'Prescriptions'],
    ['documents', `Documents & logs (${docCount})`]
  ];
  return `<div class="chart-tabs" role="tablist">${tabs.map(([id, label]) => `<button role="tab" class="chart-tab ${patientChartTab === id ? 'active' : ''}" aria-selected="${patientChartTab === id}" data-chart-tab="${id}">${label}</button>`).join('')}</div>`;
}

function dentalChartContent(chart) {
  const upper = Array.from({ length: 16 }, (_, index) => index + 1);
  const lower = Array.from({ length: 16 }, (_, index) => 32 - index);
  const tooth = (number) => {
    const state = chart.teeth?.[number] || 'healthy';
    return `<button type="button" class="tooth ${safe(state)} ${activeTooth === String(number) ? 'selected' : ''}" data-tooth="${number}" aria-label="Tooth ${number}: ${safe(state)}"><span>${number}</span></button>`;
  };
  const selectedStatus = activeTooth ? chart.teeth?.[activeTooth] || 'healthy' : 'healthy';
  return `<section class="panel chart-panel"><div class="panel-header"><div><h2>Adult dentition · Universal numbering</h2><p>Select a tooth, set its clinical status, then save.</p></div></div>
    <div class="tooth-chart">
      <div class="tooth-row">${upper.map(tooth).join('')}</div><div class="tooth-midline"></div><div class="tooth-row">${lower.map(tooth).join('')}</div>
      <div class="tooth-legend"><span><i class="tooth healthy"></i>Healthy / unrecorded</span><span><i class="tooth watch"></i>Watch</span><span><i class="tooth planned"></i>Planned</span><span><i class="tooth treated"></i>Treated</span><span><i class="tooth missing"></i>Missing</span></div>
      <div class="tooth-editor"><span>${activeTooth ? `Tooth ${safe(activeTooth)}` : 'Select a tooth'}</span><select id="tooth-status" aria-label="Tooth status"><option value="healthy" ${selectedStatus === 'healthy' ? 'selected' : ''}>Healthy / unrecorded</option><option value="watch" ${selectedStatus === 'watch' ? 'selected' : ''}>Watch</option><option value="planned" ${selectedStatus === 'planned' ? 'selected' : ''}>Planned</option><option value="treated" ${selectedStatus === 'treated' ? 'selected' : ''}>Treated</option><option value="missing" ${selectedStatus === 'missing' ? 'selected' : ''}>Missing</option></select><button class="button button-primary button-small" data-action="save-tooth-status" ${activeTooth ? '' : 'disabled'}>Save status</button></div>
    </div><p class="demo-warning">MEBA Dental Clinic clinical reference chart.</p></section>`;
}

function patientChartPage() {
  const patient = patientById(activePatientId);
  if (!patient) return `${pageHeading('PATIENT RECORD', 'Patient not found', 'Choose a patient from the directory.', '<button class="button" data-page="patients">Back to patients</button>')}`;
  const chart = data.patientCharts[patient.id] || { medicalHistory: '', allergies: '', medications: '', emergencyContact: '', teeth: {} };
  const notes = data.clinicalNotes.filter((note) => note.patientId === patient.id).sort((a, b) => b.date.localeCompare(a.date));
  const images = data.imaging.filter((image) => image.patientId === patient.id).sort((a, b) => b.date.localeCompare(a.date));
  const prescriptions = data.prescriptions.filter((prescription) => prescription.patientId === patient.id).sort((a, b) => b.date.localeCompare(a.date));
  const invoices = data.invoices.filter((inv) => inv.patientId === patient.id).sort((a, b) => b.date.localeCompare(a.date));
  const invoiceIdSet = new Set(invoices.map((inv) => inv.id));
  const payments = data.payments.filter((pay) => invoiceIdSet.has(pay.invoiceId)).sort((a, b) => b.date.localeCompare(a.date));
  const docLogs = (data.electronicDocs || []).filter((doc) => doc.patientId === patient.id)
    .sort((a, b) => String(b.timestamp || b.date || '').localeCompare(String(a.timestamp || a.date || '')));
  let content = '';
  if (patientChartTab === 'summary') {
    content = `<div class="chart-summary-grid">
      <section class="panel"><div class="panel-header"><div><h2>Medical history</h2><p>Patient-reported information</p></div><button class="text-link" data-action="edit-history">Edit</button></div><div class="chart-info-list"><div><span>Medical conditions</span><strong>${safe(chart.medicalHistory || 'Not recorded')}</strong></div><div><span>Allergies / sensitivities</span><strong>${safe(chart.allergies || 'Not recorded')}</strong></div><div><span>Medications</span><strong>${safe(chart.medications || 'Not recorded')}</strong></div><div><span>Emergency contact</span><strong>${safe(chart.emergencyContact || 'Not recorded')}</strong></div></div></section>
      <section class="panel chart-recent"><div class="panel-header"><div><h2>Recent clinical notes</h2><p>${notes.length} entries</p></div><button class="text-link" data-chart-tab="notes">View all</button></div>${notes.slice(0, 2).map((note) => `<article class="chart-note"><div><strong>${safe(note.type)}</strong><span>${safe(formatDate(note.date, { month: 'short', day: 'numeric', year: 'numeric' }))} · ${safe(note.author)}</span></div><p>${safe(note.text)}</p></article>`).join('') || '<div class="empty-state">No notes recorded.</div>'}</section>
      <section class="panel chart-quick-actions"><div class="panel-header"><div><h2>Quick actions</h2><p>Actions for this patient</p></div></div><div class="quick-actions-list"><button class="button" data-action="add-note">＋ Add clinical note</button><button class="button" data-action="record-imaging">＋ Record imaging details</button><button class="button" data-action="add-prescription">＋ Add electronic prescription</button><button class="button" data-action="add-treatment-plan">＋ New treatment plan</button><button class="button" data-action="add-invoice">＋ Create invoice</button><button class="button" data-chart-tab="documents">Electronic docs &amp; logs (${docLogs.length}) →</button></div></section>
    </div>`;
  } else if (patientChartTab === 'teeth') {
    content = dentalChartContent(chart);
  } else if (patientChartTab === 'notes') {
    content = `<section class="panel"><div class="panel-header"><div><h2>Clinical notes</h2><p>Progress notes and visit documentation · ${notes.length} entries</p></div><button class="button button-primary button-small" data-action="add-note">＋ Add note</button></div>${notes.map((note) => `<article class="chart-note"><div><strong>${safe(note.type)}</strong><span>${safe(formatDate(note.date, { month: 'short', day: 'numeric', year: 'numeric' }))} · ${safe(note.author)}</span></div><p>${safe(note.text)}</p></article>`).join('') || '<div class="empty-state">No clinical notes recorded.</div>'}</section>`;
  } else if (patientChartTab === 'imaging') {
    content = `<section class="panel"><div class="panel-header"><div><h2>Imaging records</h2><p>Attach X-rays, intraoral images, PDFs, or DICOM scans. Files are saved locally in browser storage.</p></div><button class="button button-primary button-small" data-action="record-imaging">＋ Add imaging</button></div>${images.map((image) => {
      const files = Array.isArray(image.files) ? image.files : [];
      const fileList = files.map((file) => `<button class="imaging-file" type="button" data-imaging-file="${safe(file.id)}" title="Download ${safe(file.name)}">↓ ${safe(file.name)} <span>${formatFileSize(Number(file.size) || 0)}</span></button>`).join('');
      return `<article class="imaging-record"><span class="imaging-placeholder">▧</span><div><strong>${safe(image.modality)}</strong><p>${safe(image.teeth || 'Tooth not specified')} · ${safe(formatDate(image.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</p><small>${safe(image.note)}</small>${fileList ? `<div class="imaging-files">${fileList}</div>` : ''}</div><span class="status ${files.length ? 'files-attached' : 'draft'}">${files.length ? `${files.length} file${files.length === 1 ? '' : 's'}` : 'Metadata only'}</span></article>`;
    }).join('') || '<div class="empty-state">No imaging records.</div>'}<p class="demo-warning">Uploaded imaging files are stored in this browser’s IndexedDB; maintain clinic archive backups separately.</p></section>`;
  } else if (patientChartTab === 'prescriptions') {
    content = `<section class="panel"><div class="panel-header"><div><h2>Electronic prescriptions</h2><p>Patient-specific medication documentation, signature &amp; stamp · ${prescriptions.length} record${prescriptions.length === 1 ? '' : 's'}</p></div><button class="button button-primary button-small" data-action="add-prescription">＋ Add prescription</button></div><div class="prescription-record-list">${prescriptions.map((item) => prescriptionCardMarkup(item, false)).join('') || '<div class="empty-state"><strong>No prescription records</strong>Add a prescription to sign, stamp, and share with the patient.</div>'}</div><p class="prescription-demo-note">Signed and stamped electronic prescriptions can be forwarded to patient email or shared via WhatsApp and are logged in this patient’s file.</p></section>`;
  } else if (patientChartTab === 'documents') {
    const rxRows = prescriptions.map((rx) => {
      const signed = Boolean(rx.signedBy && rx.stamped);
      return `<tr>
        <td><span class="table-primary">${safe(rx.rxCode || rx.id.toUpperCase())}</span><div class="table-sub">Prescription</div></td>
        <td>${safe(rx.medication || 'Medication')}${rx.strength && rx.strength !== 'Not specified' ? ` · ${safe(rx.strength)}` : ''}<div class="table-sub">${safe(rx.date || '')}</div></td>
        <td>${signed ? `<span class="status signed">Signed &amp; stamped</span><div class="table-sub">${safe(rx.signedBy)}</div>` : '<span class="status draft">Unsigned</span>'}</td>
        <td><div class="table-actions"><button class="table-action" type="button" data-prescription-sign="${safe(rx.id)}">${signed ? 'Re-sign' : 'Sign &amp; stamp'}</button><button class="table-action" type="button" data-doc-prescription="${safe(rx.id)}">Preview / Share</button></div></td>
      </tr>`;
    }).join('');
    const invRows = invoices.map((inv) => `<tr>
      <td><span class="table-primary">${safe(inv.id)}</span><div class="table-sub">Invoice</div></td>
      <td>${safe(inv.service)}<div class="table-sub">${moneyPrecise(inv.total)} · Balance ${moneyPrecise(invoiceBalance(inv))}</div></td>
      <td>${statusBadge(invoiceStatus(inv))}</td>
      <td><div class="table-actions"><button class="table-action" type="button" data-doc-invoice="${safe(inv.id)}">Preview / Share</button><button class="table-action" type="button" data-print-invoice="${safe(inv.id)}">Print PDF</button></div></td>
    </tr>`).join('');
    const payRows = payments.map((pay) => {
      const inv = invoices.find((item) => item.id === pay.invoiceId);
      return `<tr>
        <td><span class="table-primary">RCPT-${safe(pay.id.toUpperCase())}</span><div class="table-sub">Receipt</div></td>
        <td>Payment for ${safe(inv?.id || pay.invoiceId)} · ${moneyPrecise(paymentNet(pay))}<div class="table-sub">${safe(pay.date)} · ${safe(pay.method)}</div></td>
        <td><span class="status paid">Paid receipt</span></td>
        <td><div class="table-actions"><button class="table-action" type="button" data-doc-receipt="${safe(pay.id)}">Preview / Share</button><button class="table-action" type="button" data-print-receipt="${safe(pay.id)}">Print PDF</button></div></td>
      </tr>`;
    }).join('');
    const logRows = docLogs.map((entry) => `<tr>
      <td><span class="table-primary">${safe(entry.date || '')}</span><div class="table-sub">${safe(entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')}</div></td>
      <td><span class="table-primary">${safe(entry.docType)} · ${safe(entry.docCode || entry.recordId)}</span><div class="table-sub">${safe(entry.title)}</div></td>
      <td>${safe(entry.channel)}<div class="table-sub">${safe(entry.recipient || '—')}</div></td>
      <td>${statusBadge(entry.status)}</td>
      <td>${safe(entry.actorName || 'Clinic')}${entry.signedBy ? `<div class="table-sub">Signed: ${safe(entry.signedBy)}</div>` : ''}</td>
      <td><div class="table-actions"><button class="table-action" type="button" data-open-edoc-record="${safe(entry.recordId)}" data-doc-type="${safe(entry.docType)}">Open doc</button></div></td>
    </tr>`).join('');
    content = `<section class="panel" style="margin-bottom:15px;">
        <div class="panel-header"><div><h2>Patient electronic documents</h2><p>Signed prescriptions, stamped invoices, and payment receipts ready to email or share via WhatsApp</p></div><div class="heading-actions"><button class="button button-small" data-action="add-prescription">＋ New Rx</button><button class="button button-small" data-action="add-invoice">＋ New invoice</button></div></div>
        <div class="table-wrap"><table><thead><tr><th>DOC CODE</th><th>DETAILS</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${rxRows + invRows + payRows || '<tr><td colspan="4" class="table-empty">No prescriptions, invoices, or receipts created for this patient yet.</td></tr>'}</tbody></table></div>
      </section>
      <section class="panel">
        <div class="panel-header"><div><h2>Electronic document sharing &amp; signature log</h2><p>Complete audit trail of signed, emailed, WhatsApp-shared, and printed documents for ${safe(patient.name)}</p></div><span class="text-link">${docLogs.length} events</span></div>
        <div class="table-wrap"><table><thead><tr><th>DATE &amp; TIME</th><th>DOCUMENT</th><th>CHANNEL &amp; RECIPIENT</th><th>STATUS</th><th>OPERATOR</th><th>VIEW</th></tr></thead><tbody>${logRows || '<tr><td colspan="6" class="table-empty">No electronic document events logged for this patient yet. Preview, sign, email, or share a document above to log it here.</td></tr>'}</tbody></table></div>
      </section>`;
  }
  const age = Math.max(0, Math.floor((Date.now() - new Date(`${patient.dob}T12:00:00`).getTime()) / 31557600000));
  return `${pageHeading('PATIENT CHART', safe(patient.name), `${age} years · ${safe(patient.phone)} · ${safe(patient.email)}`, '<button class="button" data-page="patients">← Patient directory</button><button class="button" data-action="edit-patient">Edit details</button><button class="button button-primary" data-action="add-appointment">＋ Book visit</button>')}
    <p class="demo-warning chart-warning">Clinical charts are saved locally; electronic document delivery logs and billing sync with the practice database.</p>
    ${chart.allergies && !/^(none|no known)/i.test(chart.allergies.trim()) ? `<p class="patient-alert"><strong>Reported allergy / sensitivity:</strong> ${safe(chart.allergies)} <span>Confirm before treatment.</span></p>` : ''}
    ${chartTabs()}${content}`;
}

function prescriptionCardMarkup(item, showPatient = true) {
  const patient = patientById(item.patientId);
  const chart = data.patientCharts[item.patientId] || {};
  const recordStatus = ['Draft', 'Active', 'Completed', 'Discontinued'].includes(item.status) ? item.status : 'Draft';
  const isSigned = Boolean(item.signedBy && item.stamped);
  const allergy = String(chart.allergies || '').trim();
  const hasReportedAllergy = allergy && !/^(none|no known)/i.test(allergy);
  const details = [
    ['Rx code', item.rxCode || item.id.toUpperCase()],
    ['Record date', item.date && formatDate(item.date, { month: 'short', day: 'numeric', year: 'numeric' })],
    ['Start date', item.startDate && formatDate(item.startDate, { month: 'short', day: 'numeric', year: 'numeric' })],
    ['Review / stop date', item.endDate && formatDate(item.endDate, { month: 'short', day: 'numeric', year: 'numeric' })],
    ['Dose', item.dose],
    ['Route', item.route],
    ['Frequency', item.frequency],
    ['Duration', item.duration],
    ['Quantity', item.quantity && item.quantity !== '—' ? item.quantity : ''],
    ['Refills', item.refills && item.refills !== '—' ? item.refills : ''],
    ['Prescriber', item.prescriber],
    ['Pharmacy', item.pharmacy],
    ['Indication / tooth', item.indication]
  ].filter(([, value]) => value);
  const summaryDetails = [item.dose, item.route, item.frequency].filter(Boolean).map(safe).join(' · ');
  return `<details class="prescription-card">
    <summary class="prescription-card-summary">
      <div class="prescription-card-header"><div class="prescription-medication"><span class="prescription-icon" aria-hidden="true">℞</span><div><h3>${safe(item.medication || 'Medication not named')}${item.strength && item.strength !== 'Not specified' ? ` <span>${safe(item.strength)}</span>` : ''}</h3><small>${safe(patient?.name || 'Unknown patient')} · ${safe(item.date ? formatDate(item.date, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Date not recorded')}</small></div></div><div class="prescription-summary-status">${isSigned ? '<span class="status signed">Signed &amp; stamped</span>' : ''}${statusBadge(recordStatus)}<span class="prescription-expand-label">Details</span></div></div>
      ${summaryDetails ? `<span class="prescription-summary-details">${summaryDetails}</span>` : ''}
      ${hasReportedAllergy ? `<span class="prescription-allergy-flag">Reported sensitivity · ${safe(allergy)}</span>` : ''}
    </summary>
    <div class="prescription-card-expanded">
      ${showPatient ? `<div class="prescription-patient"><span class="person-avatar">${safe(initials(patient?.name || '?'))}</span><div><strong>${safe(patient?.name || 'Unknown patient')}</strong><small>${safe(patient?.phone || 'No phone recorded')}${patient?.email ? ` · ${safe(patient.email)}` : ''}</small></div></div>` : ''}
      ${details.length ? `<dl class="prescription-detail-grid">${details.map(([label, value]) => `<div><dt>${safe(label)}</dt><dd>${safe(value)}</dd></div>`).join('')}</dl>` : '<p class="prescription-detail-empty">Dose, route, timing, quantity, and pharmacy details have not been entered.</p>'}
      ${item.directions ? `<div class="prescription-instructions"><strong>Patient directions</strong><p>${safe(item.directions)}</p></div>` : ''}
      ${item.notes ? `<div class="prescription-instructions"><strong>Record notes</strong><p>${safe(item.notes)}</p></div>` : ''}
      ${isSigned ? `<div class="prescription-instructions"><strong>Electronic signature &amp; clinic stamp</strong><p>Signed &amp; stamped by ${safe(item.signedBy)} (${safe(item.signedAt || item.date)}) · Verification ID: ${safe(item.verificationCode || item.rxCode || item.id)}</p></div>` : ''}
      ${hasReportedAllergy ? `<p class="prescription-allergy"><strong>Reported allergy / sensitivity:</strong> ${safe(allergy)} <span>Verify medication suitability prior to issuing.</span></p>` : ''}
      <div class="prescription-card-actions">
        <button class="table-action" type="button" data-prescription-sign="${safe(item.id)}">${isSigned ? 'Re-sign &amp; stamp' : 'Sign &amp; stamp'}</button>
        <button class="table-action" type="button" data-doc-prescription="${safe(item.id)}">Preview / Email / WhatsApp</button>
        <button class="table-action" type="button" data-prescription-edit="${safe(item.id)}">Edit record</button>
      </div>
    </div>
  </details>`;
}

function prescriptionsPage() {
  const statusCounts = {
    all: data.prescriptions.length,
    Draft: data.prescriptions.filter((item) => (item.status || 'Draft') === 'Draft').length,
    Active: data.prescriptions.filter((item) => item.status === 'Active').length,
    Completed: data.prescriptions.filter((item) => item.status === 'Completed').length,
    Discontinued: data.prescriptions.filter((item) => item.status === 'Discontinued').length
  };
  const signedCount = data.prescriptions.filter((item) => item.signedBy && item.stamped).length;
  const records = data.prescriptions.filter((item) => {
    const patient = patientById(item.patientId);
    const status = item.status || 'Draft';
    const matchesSearch = `${item.id} ${item.rxCode || ''} ${patient?.name || ''} ${item.medication || ''} ${item.strength || ''} ${item.dose || ''} ${item.route || ''} ${item.frequency || ''} ${item.duration || ''} ${item.quantity || ''} ${item.refills || ''} ${item.prescriber || ''} ${item.pharmacy || ''} ${item.indication || ''} ${item.directions || ''} ${item.notes || ''}`.toLowerCase().includes(prescriptionSearch.toLowerCase());
    return matchesSearch && (prescriptionView === 'all' || status === prescriptionView);
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const tabs = [
    ['all', 'All records'], ['Draft', 'Draft'], ['Active', 'Active'],
    ['Completed', 'Completed'], ['Discontinued', 'Discontinued']
  ];
  return `${pageHeading('CLINICAL WORKSPACE', 'Prescriptions', 'Create, electronically sign & stamp prescriptions, and forward to patient email or WhatsApp.', '<button class="button" data-page="documents">Electronic doc logs</button><button class="button button-primary" data-action="add-prescription">＋ New prescription</button>')}
    <aside class="prescription-safety-notice" role="note"><strong>Signed &amp; stamped electronic prescriptions</strong><span>Verify allergies and dosage before signing. Configure your clinician signature and official clinic stamp in Profile &amp; Settings.</span></aside>
    <div class="metrics-grid prescription-metrics">
      <article class="metric-card"><div class="metric-top">All records</div><div class="metric-value">${statusCounts.all}</div><div class="metric-foot">Total prescriptions</div></article>
      <article class="metric-card"><div class="metric-top">Signed &amp; stamped</div><div class="metric-value">${signedCount}</div><div class="metric-foot">Ready for email or WhatsApp</div></article>
      <article class="metric-card"><div class="metric-top">Draft</div><div class="metric-value">${statusCounts.Draft}</div><div class="metric-foot">Awaiting signature</div></article>
      <article class="metric-card"><div class="metric-top">Active regimens</div><div class="metric-value">${statusCounts.Active}</div><div class="metric-foot">Currently active</div></article>
    </div>
    <section class="panel prescription-workspace">
      <div class="chart-tabs prescription-tabs" role="tablist" aria-label="Filter prescription records">${tabs.map(([value, label]) => `<button role="tab" class="chart-tab ${prescriptionView === value ? 'active' : ''}" aria-label="${label} ${statusCounts[value]}" aria-selected="${prescriptionView === value}" data-prescription-view="${value}">${label} <span>${statusCounts[value]}</span></button>`).join('')}</div>
      <div class="toolbar prescription-toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="prescription-search" type="search" aria-label="Search prescriptions" placeholder="Search patient, Rx code, medication, pharmacy…" value="${safe(prescriptionSearch)}"></label><span class="prescription-result-count">${records.length} record${records.length === 1 ? '' : 's'}</span></div>
      <div class="prescription-record-list">${records.map((item) => prescriptionCardMarkup(item)).join('') || `<div class="empty-state"><strong>${prescriptionSearch ? 'No matching records' : 'No prescriptions in this view'}</strong>${prescriptionSearch ? 'Try another patient, medication, or pharmacy search.' : 'Create a prescription to sign, stamp, and share with a patient.'}</div>`}</div>
    </section>
    <p class="demo-warning">Signed prescriptions and patient sharing actions are logged automatically inside each patient’s file and Electronic docs.</p>`;
}

const seedTreatmentPlans = [];

function treatmentsPage() {
  const query = searchQuery.toLowerCase();
  const stagesByView = {
    proposed: ['Proposed'],
    active: ['Accepted', 'In progress'],
    completed: ['Completed']
  };
  const plans = data.treatmentPlans.filter((item) => stagesByView[treatmentView].includes(item.stage));
  const matches = plans.filter((item) =>
    `${patientById(item.patientId)?.name || ''} ${item.procedure} ${item.stage} ${item.notes || ''}`.toLowerCase().includes(query)
  );
  const rows = matches.map((item) => {
    const patient = patientById(item.patientId);
    const finished = item.stage === 'Completed';
    const nextStage = { Proposed: 'Accept plan', Accepted: 'Start care', 'In progress': 'Complete' }[item.stage] || '';
    const planDetailsAction = item.stage === 'Proposed'
      ? `<button class="table-action" data-edit-treatment-plan="${safe(item.id)}">Edit plan</button>`
      : `<button class="table-action" data-edit-treatment-notes="${safe(item.id)}">Edit notes</button>`;
    const stageAction = finished ? '' : `<button class="table-action plan-action" data-plan-status="${safe(item.id)}">${nextStage}</button>`;
    return `<tr><td><span class="table-primary">${safe(patient?.name || 'Unknown patient')}</span></td><td>${safe(item.procedure)}${item.notes ? `<div class="table-sub plan-note-preview" title="${safe(item.notes)}">Note: ${safe(item.notes)}</div>` : ''}</td><td>${statusBadge(item.stage)}</td><td>${safe(formatDate(item.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${money(item.price)}</td><td><div class="table-actions">${planDetailsAction}${stageAction}</div></td></tr>`;
  }).join('');
  return `${pageHeading('CLINICAL', 'Treatment plans', 'Proposed plans are editable. Accepted details lock; completing a plan requires a note, which remains editable.', '<button class="button" data-action="add-appointment">＋ Schedule visit</button><button class="button button-primary" data-action="add-treatment-plan">＋ New treatment plan</button>')}
    <div class="summary-strip"><span><strong>${data.treatmentPlans.filter((t) => t.stage !== 'Completed').length}</strong> active plans</span><span><strong>${data.treatmentPlans.filter((t) => t.stage === 'Proposed').length}</strong> awaiting patient decision</span></div>
    <div class="chart-tabs treatment-tabs" role="tablist" aria-label="Treatment plan status"><button role="tab" class="chart-tab ${treatmentView === 'proposed' ? 'active' : ''}" aria-selected="${treatmentView === 'proposed'}" data-treatment-view="proposed">Proposed · ${data.treatmentPlans.filter((item) => item.stage === 'Proposed').length}</button><button role="tab" class="chart-tab ${treatmentView === 'active' ? 'active' : ''}" aria-selected="${treatmentView === 'active'}" data-treatment-view="active">Active care · ${data.treatmentPlans.filter((item) => ['Accepted', 'In progress'].includes(item.stage)).length}</button><button role="tab" class="chart-tab ${treatmentView === 'completed' ? 'active' : ''}" aria-selected="${treatmentView === 'completed'}" data-treatment-view="completed">Completed · ${data.treatmentPlans.filter((item) => item.stage === 'Completed').length}</button></div>
    <div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search treatment plans" placeholder="Search patient, procedure or stage…" value="${safe(searchQuery)}"></label><span class="text-link">${matches.length} plans</span></div>
    <div class="table-wrap"><table class="treatment-table"><thead><tr><th>PATIENT</th><th>PROCEDURE</th><th>STAGE</th><th>NEXT VISIT</th><th>ESTIMATE</th><th>ACTION</th></tr></thead><tbody>${rows || `<tr><td colspan="6" class="table-empty">${query ? 'No plans match your search in this tab.' : `No ${treatmentView} plans yet.`}</td></tr>`}</tbody></table></div>`;
}

const seedInvoices = [];

const seedPayments = [];

function billingPage() {
  const visibleInvoices = data.invoices.filter((invoice) => {
    const patientName = invoicePatientName(invoice);
    const queryMatch = `${invoice.id} ${invoice.service} ${patientName}`.toLowerCase().includes(billingSearch.toLowerCase());
    const statusMatch = billingStatusFilter === 'All statuses' || invoiceStatus(invoice) === billingStatusFilter;
    return queryMatch && statusMatch &&
      (!billingDateFrom || invoice.date >= billingDateFrom) &&
      (!billingDateTo || invoice.date <= billingDateTo);
  }).sort((a, b) => {
    if (billingSort === 'oldest') return a.date.localeCompare(b.date);
    if (billingSort === 'due-soon') return invoiceDueDate(a).localeCompare(invoiceDueDate(b));
    if (billingSort === 'balance-high') return invoiceBalanceCents(b) - invoiceBalanceCents(a);
    return b.date.localeCompare(a.date);
  });
  const rows = visibleInvoices.map((invoice) => {
    const patientName = invoicePatientName(invoice);
    const balance = invoiceBalance(invoice);
    const paid = Number(invoice.paidAmount || 0);
    const status = invoiceStatus(invoice);
    return `<tr class="invoice-row" data-invoice-row="${safe(invoice.id)}" tabindex="0" aria-label="View billing summary for invoice ${safe(invoice.id)}"><td><span class="table-primary">${safe(invoice.id)}</span></td><td><span class="table-primary">${safe(patientName)}</span><div class="table-sub">${safe(invoice.service)}</div></td><td>${safe(formatDate(invoice.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${safe(formatDate(invoiceDueDate(invoice), { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${moneyPrecise(invoice.total)}</td><td>${moneyPrecise(paid)}</td><td><strong>${moneyPrecise(balance)}</strong></td><td>${statusBadge(status)}${balance > 0 && paid > 0 ? '<div class="table-sub">Partial payment</div>' : ''}</td><td><div class="table-actions"><button class="table-action" type="button" data-invoice-edit="${safe(invoice.id)}">Edit invoice</button>${balance > 0 ? `<button class="table-action" type="button" data-invoice="${safe(invoice.id)}">Record payment</button>` : '<span class="table-sub">Settled</span>'}<button class="table-action" type="button" data-doc-invoice="${safe(invoice.id)}">Share / PDF</button><button class="table-action" type="button" data-print-invoice="${safe(invoice.id)}">Print</button></div></td><td><button class="button button-small invoice-row-open" type="button" data-invoice-open-page="${safe(invoice.id)}" aria-label="Open billing page for ${safe(patientName || 'client')}">Open page ↗</button></td></tr>`;
  }).join('');
  const dueTotal = sumMoney(data.invoices, invoiceBalance);
  const chargedTotal = sumMoney(data.invoices, (invoice) => invoice.total);
  const paidTotal = sumMoney(data.invoices, (invoice) => invoice.paidAmount || 0);
  const overdueInvoices = data.invoices.filter((invoice) => invoiceBalance(invoice) > 0 && invoiceDueDate(invoice) < dateKey(today));
  const overdueTotal = sumMoney(overdueInvoices, invoiceBalance);
  const knownPatientIds = new Set(data.patients.map((p) => p.id));
  const accountPatients = [...data.patients];
  data.invoices.forEach((inv) => {
    if (inv.patientId && !knownPatientIds.has(inv.patientId)) {
      knownPatientIds.add(inv.patientId);
      accountPatients.push({ id: inv.patientId, name: inv.patientName || 'Synced patient', phone: '', email: '' });
    }
  });
  const patientAccounts = accountPatients.map((patient) => {
    const invoices = data.invoices.filter((invoice) =>
      invoice.patientId === patient.id &&
      (!billingDateFrom || invoice.date >= billingDateFrom) &&
      (!billingDateTo || invoice.date <= billingDateTo)
    );
    const openInvoices = invoices.filter((invoice) => invoiceBalance(invoice) > 0)
      .sort((a, b) => invoiceDueDate(a).localeCompare(invoiceDueDate(b)));
    const charged = sumMoney(invoices, (invoice) => invoice.total);
    const paid = sumMoney(invoices, (invoice) => invoice.paidAmount || 0);
    const balance = sumMoney(invoices, invoiceBalance);
    const nextDue = openInvoices[0];
    const status = !balance ? 'Paid' : openInvoices.some((invoice) => invoiceStatus(invoice) === 'Overdue') ? 'Overdue' : paid ? 'Partially paid' : 'Due';
    return { patient, invoices, charged, paid, balance, nextDue, status };
  }).filter((account) => account.invoices.length > 0 &&
      `${account.patient.name} ${account.patient.phone || ''} ${account.patient.email || ''}`.toLowerCase().includes(billingSearch.toLowerCase()) &&
      (billingStatusFilter === 'All statuses' || account.status === billingStatusFilter))
    .sort((a, b) => billingSort === 'due-soon'
      ? (a.nextDue ? invoiceDueDate(a.nextDue) : '9999').localeCompare(b.nextDue ? invoiceDueDate(b.nextDue) : '9999')
      : billingSort === 'oldest' ? a.invoices.map((invoice) => invoice.date).sort()[0].localeCompare(b.invoices.map((invoice) => invoice.date).sort()[0])
        : billingSort === 'newest' ? b.invoices.map((invoice) => invoice.date).sort().slice(-1)[0].localeCompare(a.invoices.map((invoice) => invoice.date).sort().slice(-1)[0])
          : b.balance - a.balance || a.patient.name.localeCompare(b.patient.name));
  const accountRows = patientAccounts.map((account) =>
    `<tr><td><span class="table-primary">${safe(account.patient.name)}</span><div class="table-sub">${account.invoices.length} invoice${account.invoices.length === 1 ? '' : 's'}</div></td><td>${moneyPrecise(account.charged)}</td><td>${moneyPrecise(account.paid)}</td><td><strong>${moneyPrecise(account.balance)}</strong></td><td>${account.nextDue ? safe(formatDate(invoiceDueDate(account.nextDue), { month: 'short', day: 'numeric', year: 'numeric' })) : '—'}</td><td>${statusBadge(account.status)}</td><td><div class="table-actions"><button class="table-action" data-account-open="${safe(account.patient.id)}">Open account</button>${account.nextDue ? `<button class="table-action" data-account-pay="${safe(account.nextDue.id)}">Record payment</button>` : ''}</div></td></tr>`
  ).join('');
  const visiblePayments = data.payments.filter((payment) => {
    const invoice = data.invoices.find((item) => item.id === payment.invoiceId);
    return `${payment.invoiceId} ${payment.method || ''} ${payment.reference || ''} ${invoicePatientName(invoice)}`.toLowerCase().includes(billingSearch.toLowerCase()) &&
      (!billingDateFrom || payment.date >= billingDateFrom) && (!billingDateTo || payment.date <= billingDateTo);
  }).sort((a, b) => billingSort === 'oldest' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
  const paymentRows = visiblePayments.map((payment) => {
    const invoice = data.invoices.find((item) => item.id === payment.invoiceId);
    const reversed = paymentNet(payment) === 0;
    return `<tr><td>${safe(formatDate(payment.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td><button class="table-action" data-open-invoice="${safe(payment.invoiceId)}">${safe(payment.invoiceId)}</button></td><td>${safe(invoicePatientName(invoice))}</td><td>${safe(payment.method)}</td><td>${moneyPrecise(payment.amount)}${reversed ? '<div class="table-sub">Reversed</div>' : ''}</td><td><div class="table-actions"><button class="table-action" type="button" data-doc-receipt="${safe(payment.id)}">Share / Receipt</button><button class="table-action" type="button" data-print-receipt="${safe(payment.id)}">Print</button>${!reversed ? `<button class="table-action destructive-link" data-reverse-payment="${safe(payment.id)}">Reverse</button>` : ''}</div></td></tr>`;
  }).join('');
  const reversalRows = (data.paymentReversals || []).filter((reversal) => {
    const payment = data.payments.find((item) => item.id === reversal.paymentId);
    const invoice = data.invoices.find((item) => item.id === payment?.invoiceId);
    return payment && `${payment.invoiceId} ${invoicePatientName(invoice)} ${reversal.reason}`.toLowerCase().includes(billingSearch.toLowerCase()) &&
      (!billingDateFrom || reversal.date >= billingDateFrom) && (!billingDateTo || reversal.date <= billingDateTo);
  }).map((reversal) => {
    const payment = data.payments.find((item) => item.id === reversal.paymentId);
    const invoice = data.invoices.find((item) => item.id === payment.invoiceId);
    return `<tr><td>${safe(formatDate(reversal.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td><button class="table-action" data-open-invoice="${safe(payment.invoiceId)}">${safe(payment.invoiceId)}</button></td><td>${safe(invoicePatientName(invoice))}</td><td>Reversal · ${safe(reversal.reason)}</td><td>-${moneyPrecise(reversal.amount)}</td><td>Audit entry</td></tr>`;
  }).join('');
  const invoiceFilters = `<div class="toolbar billing-filters">
    <label class="search-box"><span aria-hidden="true">⌕</span><input id="billing-search" type="search" aria-label="Search billing records" placeholder="Search patient, invoice or service…" value="${safe(billingSearch)}"></label>
    <select class="select-control" id="billing-status-filter" aria-label="Filter billing status"><option>All statuses</option>${['Due', 'Partially paid', 'Overdue', 'Paid'].map((status) => `<option ${billingStatusFilter === status ? 'selected' : ''}>${status}</option>`).join('')}</select>
    <label class="billing-date-filter">From<input class="select-control" id="billing-date-from" type="date" value="${safe(billingDateFrom)}"></label>
    <label class="billing-date-filter">To<input class="select-control" id="billing-date-to" type="date" value="${safe(billingDateTo)}"></label>
    <select class="select-control" id="billing-sort" aria-label="Sort billing records"><option value="newest" ${billingSort === 'newest' ? 'selected' : ''}>Newest first</option><option value="oldest" ${billingSort === 'oldest' ? 'selected' : ''}>Oldest first</option><option value="due-soon" ${billingSort === 'due-soon' ? 'selected' : ''}>Due date</option><option value="balance-high" ${billingSort === 'balance-high' ? 'selected' : ''}>Largest balance</option></select>
  </div>`;
  const auditRows = (data.billingAudit || []).filter((entry) =>
    `${entry.action} ${entry.recordType} ${entry.recordId} ${entry.details}`.toLowerCase().includes(billingSearch.toLowerCase()) &&
    (!billingDateFrom || entry.date >= billingDateFrom) && (!billingDateTo || entry.date <= billingDateTo)
  ).map((entry) => `<tr><td>${safe(formatDate(entry.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${safe(entry.action)}</td><td>${safe(entry.recordType)} · ${safe(entry.recordId)}</td><td>${safe(entry.details)}</td></tr>`).join('');
  const billingContent = billingView === 'accounts'
    ? `${invoiceFilters}<div class="panel-header"><div><h2>Patient account balances</h2><p>Open an account or record a payment against its next due invoice</p></div><span class="text-link">${patientAccounts.length} records</span></div><div class="table-wrap"><table><thead><tr><th>PATIENT</th><th>TOTAL CHARGED</th><th>TOTAL PAID</th><th>OWED</th><th>NEXT DUE</th><th>ACCOUNT STATUS</th><th>ACTIONS</th></tr></thead><tbody>${accountRows || '<tr><td colspan="7" class="table-empty">No patient accounts match these filters.</td></tr>'}</tbody></table></div>`
    : billingView === 'invoices'
      ? `${invoiceFilters}<div class="panel-header"><div><h2>Invoice details</h2><p>Click a row for its summary, or use the actions to edit, pay, print, or open the client account</p></div><span class="text-link">${visibleInvoices.length} of ${data.invoices.length} records</span></div><div class="table-wrap"><table class="billing-invoice-table"><thead><tr><th>INVOICE</th><th>PATIENT &amp; SERVICE</th><th>ISSUED</th><th>DUE DATE</th><th>CHARGED</th><th>PAID</th><th>OWED</th><th>STATUS</th><th>ACTIONS</th><th>OPEN</th></tr></thead><tbody>${rows || '<tr><td colspan="10" class="table-empty">No invoices match these filters.</td></tr>'}</tbody></table></div>`
      : billingView === 'payments'
        ? `${invoiceFilters}<div class="panel-header"><div><h2>Payment activity</h2><p>Recorded collections and reversal entries</p></div><span class="text-link">${visiblePayments.length} payments</span></div><div class="table-wrap"><table><thead><tr><th>DATE</th><th>INVOICE</th><th>PATIENT</th><th>METHOD / NOTE</th><th>AMOUNT</th><th>ACTIONS</th></tr></thead><tbody>${paymentRows}${reversalRows || ''}${!paymentRows && !reversalRows ? '<tr><td colspan="6" class="table-empty">No payments match these filters.</td></tr>' : ''}</tbody></table></div>`
        : `${invoiceFilters}<div class="panel-header"><div><h2>Billing audit history</h2><p>Invoice, payment, completion, and follow-up changes</p></div><span class="text-link">${data.billingAudit.length} events</span></div><div class="table-wrap"><table><thead><tr><th>DATE</th><th>ACTION</th><th>RECORD</th><th>DETAILS</th></tr></thead><tbody>${auditRows || '<tr><td colspan="4" class="table-empty">No billing events match these filters.</td></tr>'}</tbody></table></div>`;
  return `${pageHeading('PRACTICE FINANCES', 'Billing', 'Track charges, collections, patient balances, and due dates.', '<button class="button" data-action="export-billing">↓ Export invoices</button><button class="button" data-action="export-payments">↓ Export payments</button><button class="button button-primary" data-action="add-invoice">＋ Create invoice</button>')}
    <div class="billing-highlight"><div class="billing-box"><span>Total charged</span><strong>${moneyPrecise(chargedTotal)}</strong><small>Across ${data.invoices.length} invoices</small></div><div class="billing-box"><span>Paid so far</span><strong>${moneyPrecise(paidTotal)}</strong><small>Payments applied to invoices</small></div><div class="billing-box"><span>Still owed</span><strong>${moneyPrecise(dueTotal)}</strong><small>${data.invoices.filter((invoice) => invoiceBalance(invoice) > 0).length} open invoices</small></div><div class="billing-box overdue-box"><span>Past due</span><strong>${moneyPrecise(overdueTotal)}</strong><small>${overdueInvoices.length} overdue invoices</small></div></div>
    <div class="chart-tabs billing-tabs" role="tablist" aria-label="Billing records"><button role="tab" class="chart-tab ${billingView === 'accounts' ? 'active' : ''}" aria-selected="${billingView === 'accounts'}" data-billing-view="accounts">Patient accounts</button><button role="tab" class="chart-tab ${billingView === 'invoices' ? 'active' : ''}" aria-selected="${billingView === 'invoices'}" data-billing-view="invoices">Invoices</button><button role="tab" class="chart-tab ${billingView === 'payments' ? 'active' : ''}" aria-selected="${billingView === 'payments'}" data-billing-view="payments">Payments</button><button role="tab" class="chart-tab ${billingView === 'history' ? 'active' : ''}" aria-selected="${billingView === 'history'}" data-billing-view="history">History</button></div>
    <div class="billing-content">${billingContent}</div><p class="demo-warning">MEBA Dental Clinic billing ledger. New invoices default to a due date 30 days after issue.</p>`;
}

function billingPatientPage() {
  const syncedInvoice = data.invoices.find((inv) => inv.patientId === activeBillingPatientId);
  const patient = patientById(activeBillingPatientId) || (syncedInvoice
    ? { id: activeBillingPatientId, name: syncedInvoice.patientName || 'Synced patient', phone: '', email: '' }
    : null);
  if (!patient) {
    return `${pageHeading('PATIENT BILLING', 'Billing record unavailable', 'This patient could not be found.', '<button class="button" data-page="billing">← Back to billing</button>')}`;
  }
  const invoices = data.invoices.filter((invoice) => invoice.patientId === patient.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
  const payments = data.payments.filter((payment) => invoiceIds.has(payment.invoiceId))
    .sort((a, b) => b.date.localeCompare(a.date));
  const charged = sumMoney(invoices, (invoice) => invoice.total);
  const paid = sumMoney(invoices, (invoice) => invoice.paidAmount || 0);
  const balance = sumMoney(invoices, invoiceBalance);
  const overdueInvoices = invoices.filter((invoice) => invoiceBalanceCents(invoice) > 0 && invoiceDueDate(invoice) < dateKey(today));
  const overdue = sumMoney(overdueInvoices, invoiceBalance);
  const invoiceRows = invoices.map((invoice) => {
    const invoiceBalanceDue = invoiceBalance(invoice);
    const invoicePaid = Number(invoice.paidAmount || 0);
    return `<tr class="invoice-row ${invoice.id === activeBillingInvoiceId ? 'selected' : ''}" data-invoice-row="${safe(invoice.id)}" tabindex="0" aria-label="View billing summary for invoice ${safe(invoice.id)}"><td><span class="table-primary">${safe(invoice.id)}</span></td><td>${safe(invoice.service)}</td><td>${safe(formatDate(invoice.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${safe(formatDate(invoiceDueDate(invoice), { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${moneyPrecise(invoice.total)}</td><td>${moneyPrecise(invoicePaid)}</td><td><strong>${moneyPrecise(invoiceBalanceDue)}</strong></td><td>${statusBadge(invoiceStatus(invoice))}</td><td><div class="table-actions"><button class="table-action" type="button" data-invoice-edit="${safe(invoice.id)}">Edit invoice</button>${invoiceBalanceDue > 0 ? `<button class="table-action" type="button" data-invoice="${safe(invoice.id)}">Record payment</button>` : '<span class="table-sub">Settled</span>'}<button class="table-action" type="button" data-doc-invoice="${safe(invoice.id)}">Share / PDF</button><button class="table-action" type="button" data-print-invoice="${safe(invoice.id)}">Print</button></div></td></tr>`;
  }).join('');
  const paymentRows = payments.map((payment) => `<tr><td>${safe(formatDate(payment.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td><button class="table-action" data-open-invoice="${safe(payment.invoiceId)}">${safe(payment.invoiceId)}</button></td><td>${safe(payment.method)}</td><td>${moneyPrecise(paymentNet(payment))}${paymentNet(payment) === 0 ? '<div class="table-sub">Reversed</div>' : ''}</td><td><div class="table-actions"><button class="table-action" type="button" data-doc-receipt="${safe(payment.id)}">Share / Receipt</button><button class="table-action" type="button" data-print-receipt="${safe(payment.id)}">Print</button>${paymentNet(payment) > 0 ? `<button class="table-action destructive-link" data-reverse-payment="${safe(payment.id)}">Reverse</button>` : ''}</div></td></tr>`).join('');
  const tabs = `<div class="chart-tabs billing-detail-tabs" role="tablist" aria-label="Client billing records">
    <button role="tab" class="chart-tab ${billingPatientTab === 'invoices' ? 'active' : ''}" aria-selected="${billingPatientTab === 'invoices'}" data-billing-patient-view="invoices">Invoices <span class="tab-count">${invoices.length}</span></button>
    <button role="tab" class="chart-tab ${billingPatientTab === 'payments' ? 'active' : ''}" aria-selected="${billingPatientTab === 'payments'}" data-billing-patient-view="payments">Payments <span class="tab-count">${payments.length}</span></button>
  </div>`;
  const content = billingPatientTab === 'invoices'
    ? `<div class="panel-header"><div><h2>Invoices</h2><p>Click an invoice row for its summary and editing actions</p></div><button class="button button-small" data-print-patient-statement="${safe(patient.id)}">Print statement</button></div><div class="table-wrap"><table><thead><tr><th>INVOICE</th><th>SERVICE</th><th>ISSUED</th><th>DUE DATE</th><th>CHARGED</th><th>PAID</th><th>OWED</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${invoiceRows || '<tr><td colspan="9" class="table-empty">No invoices for this client.</td></tr>'}</tbody></table></div>`
    : `<div class="panel-header"><div><h2>Payment history</h2><p>Payments recorded against this client's invoices</p></div></div><div class="table-wrap"><table><thead><tr><th>DATE</th><th>INVOICE</th><th>METHOD</th><th>NET AMOUNT</th><th>ACTIONS</th></tr></thead><tbody>${paymentRows || '<tr><td colspan="5" class="table-empty">No payments recorded for this client.</td></tr>'}</tbody></table></div>`;
  const contact = [patient.phone, patient.email].filter(Boolean).map(safe).join(' · ') || 'No contact details recorded';
  return `${pageHeading('PATIENT BILLING', safe(patient.name), contact, '<button class="button" data-page="billing">← Back to billing</button>')}
    <div class="billing-highlight"><div class="billing-box"><span>Total charged</span><strong>${moneyPrecise(charged)}</strong><small>Across ${invoices.length} invoices</small></div><div class="billing-box"><span>Paid so far</span><strong>${moneyPrecise(paid)}</strong><small>Payments applied to invoices</small></div><div class="billing-box"><span>Balance owed</span><strong>${moneyPrecise(balance)}</strong><small>${invoices.filter((invoice) => invoiceBalance(invoice) > 0).length} open invoices</small></div><div class="billing-box overdue-box"><span>Overdue balance</span><strong>${moneyPrecise(overdue)}</strong><small>Past-due invoices</small></div></div>
    ${tabs}<div class="billing-content">${content}</div>`;
}

const seedInventory = [];

const seedSuppliers = [];

const seedPurchases = [];

function normalizeInventory(items) {
  return items.map((item, index) => {
    const quantity = Math.max(0, Number(item.quantity) || 0);
    const targetStock = Math.max(1, Number(item.targetStock) || (item.level > 0
      ? Math.round(quantity * 100 / Number(item.level))
      : Math.max(1, quantity)));
    return {
      ...item,
      id: item.id || `product-${index + 1}`,
      sku: item.sku || `SUP-${String(index + 1).padStart(4, '0')}`,
      quantity,
      targetStock,
      reorderPoint: Math.max(0, Number.isFinite(Number(item.reorderPoint))
        ? Number(item.reorderPoint)
        : Math.round(targetStock * 0.25)),
      unitCost: item.unitCost === undefined || item.unitCost === null || !Number.isFinite(Number(item.unitCost))
        ? null
        : Math.max(0, Number(item.unitCost)),
      supplierId: item.supplierId || '',
      location: item.location || '',
      notes: item.notes || '',
      level: Math.min(100, Math.round(quantity / targetStock * 100))
    };
  });
}

function createOpeningInventoryHistory(items) {
  return items.map((item) => ({
    id: `opening-${item.id}`, productId: item.id, date: dateKey(today),
    type: 'Opening balance', quantityDelta: item.quantity, balanceAfter: item.quantity,
    reference: '', lotNumber: '', expiryDate: '', note: 'Starting quantity when inventory tracking was set up.'
  }));
}

function supplierById(id) {
  return data.suppliers.find((supplier) => supplier.id === id);
}

function purchaseBalance(purchase) {
  return Math.max(0, purchaseTotal(purchase) - Number(purchase.paidAmount || 0));
}

function purchaseTotal(purchase) {
  const subtotal = Number(purchase.quantity) * Number(purchase.unitCost);
  return Math.max(0, subtotal + Number(purchase.tax || 0) + Number(purchase.shipping || 0) - Number(purchase.discount || 0));
}

function supplierBalance(supplierId) {
  return data.purchases.reduce((total, purchase) =>
    total + (purchase.supplierId === supplierId ? purchaseBalance(purchase) : 0), 0);
}

function purchaseStatus(purchase) {
  const balance = purchaseBalance(purchase);
  if (balance <= 0.005) return 'Paid';
  if (purchase.dueDate && purchase.dueDate < dateKey(today)) return 'Overdue';
  return Number(purchase.paidAmount || 0) > 0 ? 'Partially paid' : 'Due';
}

function inventoryMovement(item, type, quantityDelta, note, purchase = null) {
  item.quantity = Math.max(0, Number(item.quantity) + quantityDelta);
  item.level = Math.min(100, Math.round(item.quantity / item.targetStock * 100));
  data.inventoryHistory.unshift({
    id: `stock-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: item.id, date: dateKey(today), type, quantityDelta,
    balanceAfter: item.quantity, reference: purchase?.reference || '',
    lotNumber: purchase?.lotNumber || '', expiryDate: purchase?.expiryDate || '', note
  });
}

let inventoryView = 'products';
let inventoryPurchaseTab = 'bills';
let inventoryItemTab = 'overview';

function inventoryPage() {
  const query = searchQuery.toLowerCase();
  const actions = {
    products: '<button class="button" data-action="export-inventory">↓ Export products</button><button class="button button-primary" data-action="add-supply">＋ Add product</button>',
    suppliers: '<button class="button button-primary" data-action="add-supplier">＋ Add supplier</button>',
    purchases: `${inventoryPurchaseTab === 'payments'
      ? '<button class="button" data-action="export-supplier-payments">↓ Export payments</button>'
      : '<button class="button" data-action="export-purchases">↓ Export purchases</button>'}<button class="button button-primary" data-action="purchase-stock">＋ Record purchase</button>`,
    history: '<button class="button" data-action="export-stock-history">↓ Export history</button>'
  };
  const tabs = `<div class="chart-tabs inventory-tabs" role="tablist" aria-label="Inventory sections">
    <button role="tab" class="chart-tab ${inventoryView === 'products' ? 'active' : ''}" aria-selected="${inventoryView === 'products'}" data-inventory-view="products">Products</button>
    <button role="tab" class="chart-tab ${inventoryView === 'suppliers' ? 'active' : ''}" aria-selected="${inventoryView === 'suppliers'}" data-inventory-view="suppliers">Suppliers</button>
    <button role="tab" class="chart-tab ${inventoryView === 'purchases' ? 'active' : ''}" aria-selected="${inventoryView === 'purchases'}" data-inventory-view="purchases">Purchases &amp; payables</button>
    <button role="tab" class="chart-tab ${inventoryView === 'history' ? 'active' : ''}" aria-selected="${inventoryView === 'history'}" data-inventory-view="history">Stock history</button>
  </div>`;
  let content = '';
  if (inventoryView === 'products') content = inventoryProductsView(query);
  if (inventoryView === 'suppliers') content = inventorySuppliersView(query);
  if (inventoryView === 'purchases') content = inventoryPurchasesView(query);
  if (inventoryView === 'history') content = inventoryHistoryView(query);
  return `${pageHeading('PRACTICE OPERATIONS', 'Inventory & purchasing', 'Manage products, suppliers, incoming stock, vendor bills, and stock history.', actions[inventoryView])}
    ${tabs}${content}<p class="demo-warning">Supplier balances are calculated from purchase bills and payments entered above.</p>`;
}

function inventoryProductsView(query) {
  const matches = data.inventory.map((item, index) => ({ item, index })).filter(({ item }) =>
    `${item.name} ${item.sku} ${item.category} ${item.quantity} ${item.unit} ${supplierById(item.supplierId)?.name || ''}`.toLowerCase().includes(query)
  );
  const rows = matches.map(({ item, index }) => `<tr class="inventory-row" data-inventory-index="${index}">
    <td><button class="inventory-item-link" type="button" data-inventory-index="${index}" aria-label="View details for ${safe(item.name)}">${safe(item.name)}</button><div class="table-sub">${safe(item.sku)}</div></td>
    <td>${safe(item.category || '—')}</td><td>${item.quantity} ${safe(item.unit)}</td>
    <td>${item.quantity <= item.reorderPoint ? statusBadge('Low stock') : statusBadge('In stock')}</td>
    <td>${safe(supplierById(item.supplierId)?.name || 'Not assigned')}</td><td>${item.unitCost === null ? 'Not recorded' : moneyPrecise(item.unitCost)}</td>
    <td><button class="button button-small inventory-row-open" type="button" data-inventory-open-page="${index}" aria-label="Open product page for ${safe(item.name)}">Open page ↗</button></td></tr>`).join('');
  const knownStockValue = data.inventory.reduce((sum, item) => sum + (item.unitCost === null ? 0 : item.quantity * item.unitCost), 0);
  const knownStockLabel = data.inventory.some((item) => item.unitCost !== null) ? moneyPrecise(knownStockValue) : 'Not available';
  return `<div class="summary-strip"><span><strong>${data.inventory.length}</strong> products</span><span><strong>${data.inventory.filter((item) => item.quantity <= item.reorderPoint).length}</strong> at or below reorder point</span><span><strong>${knownStockLabel}</strong> estimated stock value from recorded unit costs</span></div>
    <div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search products" placeholder="Search name, SKU, category or supplier…" value="${safe(searchQuery)}"></label><span class="text-link">${matches.length} products</span></div>
    <div class="table-wrap"><table class="inventory-table inventory-product-table"><thead><tr><th>PRODUCT / SKU</th><th>CATEGORY</th><th>ON HAND</th><th>STATUS</th><th>PREFERRED SUPPLIER</th><th>LAST UNIT COST</th><th>ACTION</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="table-empty">No products match your search.</td></tr>'}</tbody></table></div>`;
}

function inventorySuppliersView(query) {
  const suppliers = data.suppliers.filter((supplier) =>
    `${supplier.name} ${supplier.contact} ${supplier.email} ${supplier.phone} ${supplier.accountNumber}`.toLowerCase().includes(query)
  );
  const rows = suppliers.map((supplier) => `<tr><td><button class="inventory-item-link" type="button" data-action="edit-supplier" data-supplier-id="${safe(supplier.id)}">${safe(supplier.name)}</button><div class="table-sub">${safe(supplier.accountNumber || 'No account number')}</div></td>
    <td>${safe(supplier.contact || '—')}<div class="table-sub">${safe(supplier.email || '—')}</div></td><td>${safe(supplier.phone || '—')}</td>
    <td>${safe(supplier.terms || '—')}</td><td>${data.inventory.filter((item) => item.supplierId === supplier.id).length}</td>
    <td>${moneyPrecise(supplierBalance(supplier.id))}</td><td><button class="button button-small" type="button" data-action="purchase-stock" data-supplier-id="${safe(supplier.id)}">Record purchase</button></td></tr>`).join('');
  return `<div class="summary-strip"><span><strong>${data.suppliers.length}</strong> suppliers</span><span><strong>${moneyPrecise(data.purchases.reduce((sum, purchase) => sum + purchaseBalance(purchase), 0))}</strong> total outstanding</span></div>
    <div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search suppliers" placeholder="Search supplier, contact, email or account…" value="${safe(searchQuery)}"></label><span class="text-link">${suppliers.length} suppliers</span></div>
    <div class="table-wrap"><table class="inventory-table inventory-supplier-table"><thead><tr><th>SUPPLIER</th><th>CONTACT</th><th>PHONE</th><th>TERMS</th><th>PRODUCTS</th><th>OWED</th><th>ACTION</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="table-empty">No suppliers match your search.</td></tr>'}</tbody></table></div>`;
}

function inventoryPurchasesView(query) {
  const purchases = [...data.purchases].sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  const matches = purchases.filter((purchase) => {
    const supplier = supplierById(purchase.supplierId);
    const product = data.inventory.find((item) => item.id === purchase.productId);
    return `${purchase.id} ${purchase.reference} ${supplier?.name || ''} ${product?.name || ''} ${product?.sku || ''}`.toLowerCase().includes(query);
  });
  const owed = data.purchases.reduce((sum, purchase) => sum + purchaseBalance(purchase), 0);
  const overdue = data.purchases.filter((purchase) => purchaseStatus(purchase) === 'Overdue').reduce((sum, purchase) => sum + purchaseBalance(purchase), 0);
  const rows = matches.map((purchase) => {
    const product = data.inventory.find((item) => item.id === purchase.productId);
    const balance = purchaseBalance(purchase);
    const received = purchase.receivedQuantity >= purchase.quantity;
    return `<tr><td>${safe(purchase.reference || purchase.id)}<div class="table-sub">${safe(purchase.id)}</div></td>
      <td>${safe(supplierById(purchase.supplierId)?.name || 'Unknown supplier')}</td><td>${safe(product?.name || 'Product removed')}</td>
      <td>${safe(formatDate(purchase.purchaseDate, { month: 'short', day: 'numeric', year: 'numeric' }))}</td>
      <td>${safe(purchase.receivedQuantity)} / ${safe(purchase.quantity)} ${safe(product?.unit || '')}</td>
      <td>${moneyPrecise(purchaseTotal(purchase))}</td><td>${moneyPrecise(purchase.paidAmount || 0)}</td>
      <td>${moneyPrecise(balance)}</td><td>${safe(purchase.dueDate ? formatDate(purchase.dueDate, { month: 'short', day: 'numeric', year: 'numeric' }) : '—')}</td>
      <td>${statusBadge(purchaseStatus(purchase))}</td><td>${received ? '<span class="table-sub">Received</span>' : `<button class="button button-small" type="button" data-action="receive-purchase" data-purchase-id="${safe(purchase.id)}">Receive</button>`}
      ${balance > 0 ? `<button class="button button-small" type="button" data-action="pay-purchase" data-purchase-id="${safe(purchase.id)}">Pay</button>` : ''}</td></tr>`;
  }).join('');
  const paymentEntries = data.purchases.flatMap((purchase) =>
    (purchase.payments || []).map((payment) => ({ purchase, payment }))
  ).sort((a, b) => b.payment.date.localeCompare(a.payment.date));
  const matchingPayments = paymentEntries.filter(({ purchase, payment }) => {
    const supplier = supplierById(purchase.supplierId);
    const product = data.inventory.find((item) => item.id === purchase.productId);
    return `${supplier?.name || ''} ${purchase.reference || ''} ${purchase.id} ${product?.name || ''} ${payment.method || ''} ${payment.reference || ''} ${payment.notes || ''}`.toLowerCase().includes(query);
  });
  const paymentRows = matchingPayments.map(({ purchase, payment }) => `<tr><td>${safe(formatDate(payment.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${safe(supplierById(purchase.supplierId)?.name || 'Unknown supplier')}</td><td>${safe(purchase.reference || purchase.id)}</td><td>${safe(data.inventory.find((item) => item.id === purchase.productId)?.name || 'Product removed')}</td><td>${safe(payment.method)}</td><td>${safe(payment.reference || '—')}</td><td>${moneyPrecise(payment.amount)}</td></tr>`).join('');
  const purchaseTabs = `<div class="chart-tabs inventory-detail-tabs" role="tablist" aria-label="Supplier purchase records">
    <button role="tab" class="chart-tab ${inventoryPurchaseTab === 'bills' ? 'active' : ''}" aria-selected="${inventoryPurchaseTab === 'bills'}" data-purchase-view="bills">Bills &amp; payables <span class="tab-count">${data.purchases.length}</span></button>
    <button role="tab" class="chart-tab ${inventoryPurchaseTab === 'payments' ? 'active' : ''}" aria-selected="${inventoryPurchaseTab === 'payments'}" data-purchase-view="payments">Payment history <span class="tab-count">${paymentEntries.length}</span></button>
  </div>`;
  const purchaseContent = inventoryPurchaseTab === 'bills'
    ? `<div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search purchases" placeholder="Search invoice, supplier or product…" value="${safe(searchQuery)}"></label><span class="text-link">${matches.length} purchases</span></div>
      <div class="table-wrap"><table class="inventory-table inventory-purchase-table"><thead><tr><th>SUPPLIER INVOICE</th><th>SUPPLIER</th><th>PRODUCT</th><th>BILL DATE</th><th>RECEIVED</th><th>BILL TOTAL</th><th>PAID</th><th>OWED</th><th>DUE DATE</th><th>PAYMENT STATUS</th><th>ACTIONS</th></tr></thead><tbody>${rows || '<tr><td colspan="11" class="table-empty">No purchase records yet. Record a supplier bill to track costs and amounts owed.</td></tr>'}</tbody></table></div>`
    : `<div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search supplier payments" placeholder="Search supplier, invoice, product or payment reference…" value="${safe(searchQuery)}"></label><span class="text-link">${matchingPayments.length} payments</span></div>
      <div class="table-wrap"><table class="inventory-table inventory-payment-table"><thead><tr><th>DATE</th><th>SUPPLIER</th><th>INVOICE</th><th>PRODUCT</th><th>METHOD</th><th>REFERENCE</th><th>AMOUNT</th></tr></thead><tbody>${paymentRows || '<tr><td colspan="7" class="table-empty">Supplier payments will appear here.</td></tr>'}</tbody></table></div>`;
  return `<div class="billing-highlight inventory-finance-highlight"><div class="billing-box"><span>Vendor bills</span><strong>${moneyPrecise(data.purchases.reduce((sum, purchase) => sum + purchaseTotal(purchase), 0))}</strong><small>${data.purchases.length} purchase records</small></div><div class="billing-box"><span>Paid to suppliers</span><strong>${moneyPrecise(data.purchases.reduce((sum, purchase) => sum + Number(purchase.paidAmount || 0), 0))}</strong><small>Recorded supplier payments</small></div><div class="billing-box"><span>Outstanding</span><strong>${moneyPrecise(owed)}</strong><small>Across all suppliers</small></div><div class="billing-box overdue-box"><span>Overdue</span><strong>${moneyPrecise(overdue)}</strong><small>Unpaid past-due bills</small></div></div>
    ${purchaseTabs}${purchaseContent}`;
}

function inventoryHistoryView(query) {
  const history = [...data.inventoryHistory].sort((a, b) => b.date.localeCompare(a.date));
  const matches = history.filter((entry) => {
    const product = data.inventory.find((item) => item.id === entry.productId);
    return `${product?.name || ''} ${product?.sku || ''} ${entry.type} ${entry.reference} ${entry.lotNumber} ${entry.note}`.toLowerCase().includes(query);
  });
  const rows = matches.map((entry) => {
    const product = data.inventory.find((item) => item.id === entry.productId);
    const delta = Number(entry.quantityDelta) > 0 ? `+${entry.quantityDelta}` : String(entry.quantityDelta);
    return `<tr><td>${safe(formatDate(entry.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${safe(product?.name || 'Product removed')}<div class="table-sub">${safe(product?.sku || '')}</div></td><td>${safe(entry.type)}</td><td>${safe(delta)} ${safe(product?.unit || '')}</td><td>${safe(entry.balanceAfter)} ${safe(product?.unit || '')}</td><td>${safe(entry.reference || '—')}</td><td>${safe(entry.lotNumber || '—')}${entry.expiryDate ? `<div class="table-sub">Exp. ${safe(formatDate(entry.expiryDate, { month: 'short', year: 'numeric' }))}</div>` : ''}</td><td>${safe(entry.note || '—')}</td></tr>`;
  }).join('');
  return `<div class="summary-strip"><span><strong>${data.inventoryHistory.length}</strong> stock events</span><span>Opening balances, receipts, and manual adjustments</span></div>
    <div class="toolbar"><label class="search-box"><span aria-hidden="true">⌕</span><input id="page-search" type="search" aria-label="Search stock history" placeholder="Search product, event, invoice, lot or note…" value="${safe(searchQuery)}"></label><span class="text-link">${matches.length} events</span></div>
    <div class="table-wrap"><table class="inventory-table inventory-history-table"><thead><tr><th>DATE</th><th>PRODUCT</th><th>EVENT</th><th>CHANGE</th><th>BALANCE AFTER</th><th>REFERENCE</th><th>LOT / EXPIRY</th><th>NOTES</th></tr></thead><tbody>${rows || '<tr><td colspan="8" class="table-empty">No stock events match your search.</td></tr>'}</tbody></table></div>`;
}

function inventoryItemPage() {
  const item = data.inventory[activeInventoryIndex];
  if (!item) {
    return `${pageHeading('PRACTICE OPERATIONS', 'Stock item not found', 'This item may have been removed from the inventory list.', '<button class="button" data-action="inventory-list">← Back to inventory</button>')}
      <div class="empty-state">Choose an item from the inventory list to view its details.</div>`;
  }
  const level = Math.max(0, Math.min(100, Number(item.level) || 0));
  const status = item.quantity <= item.reorderPoint ? 'Low stock' : 'In stock';
  const supplier = supplierById(item.supplierId);
  const purchases = data.purchases.filter((purchase) => purchase.productId === item.id).sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  const movements = data.inventoryHistory.filter((entry) => entry.productId === item.id).sort((a, b) => b.date.localeCompare(a.date));
  const purchaseRows = purchases.map((purchase) => `<tr><td>${safe(purchase.reference || purchase.id)}</td><td>${safe(formatDate(purchase.purchaseDate, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${safe(supplierById(purchase.supplierId)?.name || 'Unknown supplier')}</td><td>${safe(purchase.receivedQuantity)} / ${safe(purchase.quantity)} ${safe(item.unit)}</td><td>${moneyPrecise(purchaseTotal(purchase))}</td><td>${moneyPrecise(purchaseBalance(purchase))}</td><td>${statusBadge(purchaseStatus(purchase))}</td></tr>`).join('');
  const movementRows = movements.map((entry) => `<tr><td>${safe(formatDate(entry.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</td><td>${safe(entry.type)}</td><td>${entry.quantityDelta > 0 ? '+' : ''}${safe(entry.quantityDelta)} ${safe(item.unit)}</td><td>${safe(entry.balanceAfter)} ${safe(item.unit)}</td><td>${safe(entry.reference || '—')}</td><td>${safe(entry.lotNumber || '—')}</td><td>${safe(entry.note || '—')}</td></tr>`).join('');
  const itemTabs = `<div class="chart-tabs inventory-detail-tabs" role="tablist" aria-label="Product details">
    <button role="tab" class="chart-tab ${inventoryItemTab === 'overview' ? 'active' : ''}" aria-selected="${inventoryItemTab === 'overview'}" data-inventory-item-view="overview">Stock overview</button>
    <button role="tab" class="chart-tab ${inventoryItemTab === 'details' ? 'active' : ''}" aria-selected="${inventoryItemTab === 'details'}" data-inventory-item-view="details">Product &amp; supplier details</button>
    <button role="tab" class="chart-tab ${inventoryItemTab === 'purchases' ? 'active' : ''}" aria-selected="${inventoryItemTab === 'purchases'}" data-inventory-item-view="purchases">Purchase history <span class="tab-count">${purchases.length}</span></button>
    <button role="tab" class="chart-tab ${inventoryItemTab === 'movements' ? 'active' : ''}" aria-selected="${inventoryItemTab === 'movements'}" data-inventory-item-view="movements">Stock movements <span class="tab-count">${movements.length}</span></button>
  </div>`;
  const itemTabContent = {
    overview: `<section class="panel"><div class="panel-header"><div><h2>Stock overview</h2><p>Current quantity and reorder status</p></div>${statusBadge(status)}</div><div class="inventory-stock-content"><div class="inventory-detail-grid"><div><span>Quantity on hand</span><strong>${safe(item.quantity)} ${safe(item.unit)}</strong></div><div><span>Stock status</span><strong>${status}</strong></div></div><div class="inventory-detail-level"><div><span>Stock level</span><strong>${level}% of target (${safe(item.quantity)} / ${safe(item.targetStock)})</strong></div><div class="table-progress" aria-label="${level}% of target"><span class="${status === 'Low stock' ? 'low' : ''}" style="width:${level}%"></span></div><small>Reorder point: ${safe(item.reorderPoint)} ${safe(item.unit)}. Reorder when on-hand stock reaches this quantity.</small></div></div></section>`,
    details: `<section class="panel"><div class="panel-header"><div><h2>Product &amp; supplier details</h2><p>Costing, storage, and preferred vendor</p></div></div><dl class="inventory-item-info"><div><dt>SKU / product code</dt><dd>${safe(item.sku || 'Not recorded')}</dd></div><div><dt>Category / description</dt><dd>${safe(item.category || 'Not recorded')}</dd></div><div><dt>Unit of measure</dt><dd>${safe(item.unit || 'Not recorded')}</dd></div><div><dt>Preferred supplier</dt><dd>${safe(supplier?.name || 'Not assigned')}</dd></div><div><dt>Last unit cost</dt><dd>${item.unitCost === null ? 'Not recorded' : moneyPrecise(item.unitCost)}</dd></div><div><dt>Estimated stock value</dt><dd>${item.unitCost === null ? 'Not available' : moneyPrecise(item.quantity * item.unitCost)}</dd></div><div><dt>Storage location</dt><dd>${safe(item.location || 'Not recorded')}</dd></div><div><dt>Supplier account</dt><dd>${safe(supplier?.accountNumber || 'Not recorded')}</dd></div>${item.notes ? `<div><dt>Product notes</dt><dd>${safe(item.notes)}</dd></div>` : ''}</dl></section>`,
    purchases: `<section class="panel inventory-history-panel"><div class="panel-header"><div><h2>Purchase history</h2><p>Supplier invoices, costs, and outstanding balances for this product</p></div><span class="text-link">${purchases.length} records</span></div><div class="table-wrap"><table><thead><tr><th>INVOICE</th><th>DATE</th><th>SUPPLIER</th><th>RECEIVED</th><th>TOTAL</th><th>OWED</th><th>STATUS</th></tr></thead><tbody>${purchaseRows || '<tr><td colspan="7" class="table-empty">No purchase records for this product yet.</td></tr>'}</tbody></table></div></section>`,
    movements: `<section class="panel inventory-history-panel"><div class="panel-header"><div><h2>Stock movement history</h2><p>Opening balances, received quantities, and adjustments</p></div><span class="text-link">${movements.length} events</span></div><div class="table-wrap"><table><thead><tr><th>DATE</th><th>EVENT</th><th>CHANGE</th><th>BALANCE AFTER</th><th>REFERENCE</th><th>LOT</th><th>NOTES</th></tr></thead><tbody>${movementRows || '<tr><td colspan="7" class="table-empty">No stock events recorded.</td></tr>'}</tbody></table></div></section>`
  }[inventoryItemTab] || '';
  return `${pageHeading('PRACTICE OPERATIONS', safe(item.name), 'Product, supplier, cost, and stock movement record.', `<button class="button" data-action="inventory-list">← Back to inventory</button><button class="button" data-action="purchase-stock" data-product-id="${safe(item.id)}">＋ Record purchase</button><button class="button button-primary" data-action="edit-supply" data-inventory-edit="${activeInventoryIndex}">Edit product</button>`)}
    ${itemTabs}${itemTabContent}`;
}

function teamPage() {
  const permissions = {
    'Practice owner': 'Full access: clinic, billing, budgets, balances & approvals',
    Dentist: 'Schedule, charts, clinical notes · Accounting read-only',
    'Dental hygienist': 'Schedule, assigned charts · Accounting read-only',
    'Front desk': 'Appointments, billing, operational expenses & goal payments'
  };
  const currentOp = activeOperator();
  const canManageWhatsApp = staffAccountsLoaded && currentOp.role === 'Practice owner';
  const rows = data.staff.map((member) => {
    const whatsappStatus = member.whatsappConfigured ? 'Ready' : member.whatsappOptedIn ? 'Number missing' : 'Opt-in needed';
    const inboxAction = canManageWhatsApp
      ? `<button class="button button-small" type="button" data-action="edit-staff-whatsapp" data-staff-id="${safe(member.id)}">Configure access</button>`
      : '';
    return `<tr><td><span class="table-primary">${safe(member.name)}</span><div class="table-sub">${safe(member.username)} · ${safe(member.email)}</div></td><td>${safe(member.role)}</td><td>${safe(permissions[member.role] || 'Custom role')}</td><td>${member.active ? statusBadge(member.id === currentOp.id ? 'Signed in' : 'Active') : statusBadge('Disabled')}</td><td>${safe(whatsappStatus)}</td><td>${member.whatsappInboxEnabled ? statusBadge('Enabled') : statusBadge('Not enabled')} ${inboxAction}</td></tr>`;
  }).join('');
  const teamTabs = `<div class="chart-tabs team-tabs" role="tablist" aria-label="Team and access views">
    <button role="tab" class="chart-tab ${teamView === 'directory' ? 'active' : ''}" aria-selected="${teamView === 'directory'}" data-team-view="directory">Team directory</button>
    <button role="tab" class="chart-tab ${teamView === 'roles' ? 'active' : ''}" aria-selected="${teamView === 'roles'}" data-team-view="roles">Role overview</button>
  </div>`;
  const teamContent = teamView === 'directory'
    ? `<div class="table-wrap"><table><thead><tr><th>TEAM MEMBER</th><th>ROLE</th><th>ACCESS BOUNDARIES</th><th>ACTIVE OPERATOR</th><th>WHATSAPP ALERTS</th><th>SHARED INBOX</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : `<section class="panel access-panel"><div class="panel-header"><div><h2>Role overview</h2><p>Enforced access levels for Accounting &amp; clinic workflows</p></div></div><div class="role-grid"><article><strong>Practice owner</strong><span>Full financial controls: expenses, category budgets, starting balances, tax/commission rates, and goal deletions.</span></article><article><strong>Front desk</strong><span>Scheduling, patient billing, operational expenses, recurring bills, and goal contributions.</span></article><article><strong>Clinical providers</strong><span>Appointments and assigned patient chart documentation (read-only view of Accounting).</span></article></div></section>`;
  const addButton = currentOp.role === 'Practice owner' ? '<button class="button button-primary" data-action="invite-staff">＋ Add staff account</button>' : '';
  return `${pageHeading('PRACTICE ADMINISTRATION', 'Team & access', 'Staff accounts and server-enforced role permissions.', addButton)}
    ${teamTabs}${teamContent}
    <p class="demo-warning">Staff sign in with individual accounts. WhatsApp alerts require each recipient’s explicit opt-in. The owner separately grants shared-inbox access; patient replies are sent from the clinic number.</p>`;
}

function canAccessWhatsAppInbox() {
  const operator = activeOperator();
  return operator.role === 'Practice owner' || (
    staffAccountsLoaded && data.staff.some((member) =>
      String(member.id) === String(operator.id) && member.active && member.whatsappInboxEnabled
    )
  );
}

function canManageWhatsAppInbox() {
  return ['Practice owner', 'Front desk'].includes(activeOperator().role);
}

async function loadWhatsAppInbox(selectedId = whatsappInboxSelectedId, silent = false) {
  if (!canAccessWhatsAppInbox()) return;
  if (whatsappInboxLoading) {
    whatsappInboxQueuedSelectionId = selectedId;
    return;
  }
  whatsappInboxLoading = true;
  try {
    const query = selectedId ? `?conversationId=${encodeURIComponent(selectedId)}` : '';
    const response = await apiFetch(`/api/whatsapp-inbox${query}`);
    const payload = await response.json();
    if (!response.ok || !payload.ok || !Array.isArray(payload.conversations)) {
      if (response.status === 401 || response.status === 403) {
        whatsappInboxConversations = [];
        whatsappInboxMessages = [];
        whatsappInboxStaff = [];
        whatsappInboxSendingEnabled = false;
        whatsappInboxSelectedId = 0;
      }
      throw new Error(payload.error || 'The WhatsApp inbox could not be loaded.');
    }
    whatsappInboxConversations = payload.conversations;
    whatsappInboxMessages = Array.isArray(payload.messages) ? payload.messages : [];
    whatsappInboxStaff = Array.isArray(payload.staff) ? payload.staff : [];
    whatsappInboxAppointments = Array.isArray(payload.appointments) ? payload.appointments : [];
    whatsappInboxTemplateAvailability = payload.templateAvailability && typeof payload.templateAvailability === 'object'
      ? payload.templateAvailability
      : {};
    whatsappInboxPatientOptedIn = payload.patientOptedIn === true;
    whatsappInboxSendingEnabled = payload.sendingEnabled === true;
    whatsappInboxSelectedId = selectedId && payload.conversations.some((item) => Number(item.id) === Number(selectedId))
      ? Number(selectedId)
      : 0;
    whatsappInboxError = '';
  } catch (error) {
    whatsappInboxError = error.message || 'The WhatsApp inbox could not be loaded.';
    if (!silent) showToast(whatsappInboxError);
  } finally {
    whatsappInboxLoading = false;
    if (activePage === 'whatsapp-inbox') {
      const openDialog = document.querySelector('.inbox-template-dialog[open], .inbox-forward-dialog[open]');
      if (openDialog) {
        if (!whatsappInboxDialogRefreshPending) {
          whatsappInboxDialogRefreshPending = true;
          openDialog.addEventListener('close', () => {
            whatsappInboxDialogRefreshPending = false;
            if (activePage === 'whatsapp-inbox') render();
          }, { once: true });
        }
      } else {
        render();
      }
      if (whatsappInboxForwardDraft
        && Number(whatsappInboxSelectedId) === whatsappInboxForwardDraft.conversationId) {
        const textarea = document.getElementById('whatsapp-inbox-text');
        if (textarea) {
          textarea.value = whatsappInboxForwardDraft.text;
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
          textarea.focus();
        }
        whatsappInboxForwardDraft = null;
      }
    }
    if (whatsappInboxQueuedSelectionId !== null) {
      const queuedId = whatsappInboxQueuedSelectionId;
      whatsappInboxQueuedSelectionId = null;
      void loadWhatsAppInbox(queuedId, true);
    }
  }
}

function syncWhatsAppTemplateFields() {
  const form = document.getElementById('whatsapp-inbox-template-form');
  if (!form) return;
  const templateKey = String(new FormData(form).get('template') || '');
  form.querySelectorAll('[data-template-fields]').forEach((section) => {
    section.hidden = section.dataset.templateFields !== templateKey;
  });
  ['proposedDate', 'proposedTime'].forEach((name) => {
    const field = form.elements.namedItem(name);
    if (field) field.required = templateKey === 'time_proposal';
  });
  [
    ['availabilityVerified', 'time_proposal'],
    ['patientAgreed', 'reschedule_confirmation'],
    ['scheduleUpdated', 'reschedule_confirmation'],
    ['cancellationConfirmed', 'cancellation_confirmation'],
    ['scheduleConfirmed', 'booking_confirmation']
  ].forEach(([name, requiredFor]) => {
    const field = form.elements.namedItem(name);
    if (field) field.required = templateKey === requiredFor;
  });
  const appointmentSelect = form.elements.namedItem('appointmentId');
  if (appointmentSelect) {
    const expectedStatus = templateKey === 'cancellation_confirmation' ? 'Cancelled' : 'Confirmed';
    [...appointmentSelect.options].forEach((option) => {
      option.hidden = option.value !== '' && option.dataset.status !== expectedStatus;
    });
    if (appointmentSelect.selectedOptions[0]?.dataset.status
      && appointmentSelect.selectedOptions[0].dataset.status !== expectedStatus) {
      appointmentSelect.value = '';
    }
  }
}

function whatsappInboxPage() {
  if (!canAccessWhatsAppInbox()) {
    return `${pageHeading('MESSAGES', 'Shared WhatsApp inbox', 'The Practice owner controls which staff accounts can respond.')}
      <section class="panel"><p>Your account has not been enabled for the shared WhatsApp inbox.</p></section>`;
  }
  const current = whatsappInboxConversations.find((item) => Number(item.id) === Number(whatsappInboxSelectedId));
  const patientName = (conversation) => {
    const name = String(conversation.contactName || '').trim();
    const phoneDigits = String(conversation.phone || '').replace(/\D+/g, '');
    const nameDigits = name.replace(/\D+/g, '');
    return name && /\p{L}/u.test(name) && nameDigits !== phoneDigits ? name : '';
  };
  const displayContactName = (conversation) => patientName(conversation) || 'WhatsApp contact';
  const visible = whatsappInboxConversations.filter((item) =>
    whatsappInboxFilter === 'all' ||
    (whatsappInboxFilter === 'open' && item.status === 'open') ||
    (whatsappInboxFilter === 'closed' && item.status === 'closed') ||
    (whatsappInboxFilter === 'mine' && Number(item.assignedStaffId) === Number(activeOperator().id))
  );
  const searchTerm = whatsappInboxSearch.trim().toLocaleLowerCase();
  const searchText = (item) => [
    displayContactName(item),
    item.phone,
    item.lastMessagePreview,
    item.assignedStaffName
  ].join(' ').toLocaleLowerCase();
  const matchingCount = visible.filter((item) => !searchTerm || searchText(item).includes(searchTerm)).length;
  const conversations = visible.length
    ? `${visible.map((item) => `<button type="button" class="inbox-conversation ${Number(item.id) === Number(whatsappInboxSelectedId) ? 'active' : ''}" data-inbox-conversation="${safe(item.id)}" data-search="${safe(searchText(item))}" ${!searchTerm || searchText(item).includes(searchTerm) ? '' : 'hidden'}>
        <span class="inbox-conversation-head"><strong>${safe(displayContactName(item))}</strong><time>${safe(new Date(item.lastMessageAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</time></span>
        <span class="inbox-conversation-preview">${safe(item.lastMessagePreview || 'No message preview')}</span>
        <span class="inbox-conversation-meta">${item.status === 'closed' ? 'Closed' : 'Open'} · ${safe(item.assignedStaffName || 'Unassigned')}</span>
      </button>`).join('')}
      <p class="inbox-empty" data-inbox-empty ${matchingCount ? 'hidden' : ''}>No matching conversations.</p>`
    : '<p class="inbox-empty">No conversations in this view.</p>';
  const windowOpen = current && Date.parse(current.serviceWindowExpiresAt || '') > Date.now();
  const assignedToOther = current && current.assignedStaffId && Number(current.assignedStaffId) !== Number(activeOperator().id);
  const canReply = current && current.status === 'open' && windowOpen && !assignedToOther && whatsappInboxSendingEnabled;
  const selectedMessages = whatsappInboxMessages.filter((message) =>
    whatsappInboxSelectedMessageIds.includes(Number(message.id))
  );
  const forwardBody = selectedMessages.map((message) => message.body.trim()).filter(Boolean).join('\n\n');
  const forwardPreview = forwardBody
    ? `Forwarded message from ${displayContactName(current)}:\n${forwardBody}`
    : '';
  const forwardTargets = whatsappInboxConversations.filter((conversation) =>
    Number(conversation.id) !== Number(current?.id)
    && conversation.status === 'open'
    && Date.parse(conversation.serviceWindowExpiresAt || '') > Date.now()
    && (!conversation.assignedStaffId || Number(conversation.assignedStaffId) === Number(activeOperator().id))
  );
  const messages = whatsappInboxMessages.map((message) => {
    const status = String(message.status || '').toLowerCase();
    const receipt = status === 'sent'
      ? '<span class="inbox-message-receipt is-sent" role="img" aria-label="Sent" title="Sent"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg></span>'
      : status === 'delivered'
        ? '<span class="inbox-message-receipt is-delivered" role="img" aria-label="Delivered" title="Delivered"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 12 4 4L17 6"/><path d="m10 12 4 4 7-7"/></svg></span>'
        : status === 'read'
          ? '<span class="inbox-message-receipt is-read" role="img" aria-label="Read" title="Read"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 12 4 4L17 6"/><path d="m10 12 4 4 7-7"/></svg></span>'
          : '';
    const statusFallback = status && !['sent', 'delivered', 'read'].includes(status)
      ? ` · ${safe(message.status)}`
      : '';
    return `<article class="inbox-message ${message.direction === 'outbound' ? 'outbound' : 'inbound'}">
      ${whatsappInboxSelectionMode ? `<label class="inbox-message-select" title="Select message">
        <input type="checkbox" data-inbox-message-select="${safe(message.id)}" aria-label="Select message from ${safe(new Date(message.createdAt).toLocaleString())}" ${whatsappInboxSelectedMessageIds.includes(Number(message.id)) ? 'checked' : ''}>
      </label>` : ''}
      <div class="inbox-message-body">${safe(message.body)}</div>
      <div class="inbox-message-meta">${safe(new Date(message.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}${message.direction === 'outbound' ? ` · ${receipt || statusFallback}${message.error ? ` · ${safe(message.error)}` : ''}` : ''}</div>
    </article>`;
  }).join('');
  const templateLabels = {
    patient_reminder: 'Send patient appointment reminder',
    time_proposal: 'Offer a staff-checked time',
    reschedule_confirmation: 'Confirm an agreed reschedule',
    cancellation_confirmation: 'Confirm a cancellation',
    booking_confirmation: 'Confirm a new booking'
  };
  const availableTemplates = Object.entries(templateLabels).filter(([key]) => whatsappInboxTemplateAvailability[key] === true);
  const templateOptions = availableTemplates.map(([key, label]) => `<option value="${safe(key)}">${safe(label)}</option>`).join('');
  const appointmentOptions = whatsappInboxAppointments.map((appointment) =>
    `<option value="${safe(appointment.id)}" data-status="${safe(appointment.status)}">${safe(appointment.label)}</option>`
  ).join('');
  const canSendTemplate = current && current.status === 'open' && !assignedToOther
    && whatsappInboxSendingEnabled && whatsappInboxPatientOptedIn;
  const currentPatientName = current ? patientName(current) : '';
  const avatarMarkup = currentPatientName
    ? safe(currentPatientName.charAt(0).toLocaleUpperCase())
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4.1 0-7 2-7 4.5V21h14v-2.5c0-2.5-2.9-4.5-7-4.5Z"/></svg>';
  const templatePanel = current
    ? `<dialog class="inbox-template-dialog" id="inbox-template-dialog" aria-labelledby="inbox-template-heading">
      <div class="inbox-template-panel">
        <div class="inbox-template-panel-heading">
          <h3 id="inbox-template-heading">Appointment templates</h3>
          <button class="button button-small inbox-tools-close" type="button" data-inbox-tools-close>Done</button>
        </div>
        <p>Templates require recorded patient opt-in and a synced appointment. Check each template’s requirements before sending.</p>
        ${!whatsappInboxPatientOptedIn ? '<p class="inbox-template-warning" role="status">No recorded WhatsApp opt-in for this patient. Template sends are blocked.</p>' : ''}
        ${whatsappInboxPatientOptedIn && !whatsappInboxSendingEnabled ? '<p class="inbox-template-warning" role="status">WhatsApp sending is disabled or not fully configured on the server.</p>' : ''}
        ${!availableTemplates.length ? '<p class="inbox-template-warning" role="status">No supported appointment template is configured. Add its exact name to the private server config only after Meta approves it.</p>' : ''}
        ${availableTemplates.length && !whatsappInboxAppointments.length ? '<p class="inbox-template-warning" role="status">No synced appointment is available for this patient. Sync and verify the schedule first.</p>' : ''}
        ${availableTemplates.length && whatsappInboxAppointments.length ? `<form id="whatsapp-inbox-template-form" class="inbox-template-form">
          <label for="whatsapp-inbox-template">Template</label>
          <select id="whatsapp-inbox-template" name="template" required ${canSendTemplate ? '' : 'disabled'}><option value="" selected disabled>Choose a template</option>${templateOptions}</select>
          <label for="whatsapp-inbox-appointment">Patient appointment</label>
          <select id="whatsapp-inbox-appointment" name="appointmentId" required ${canSendTemplate ? '' : 'disabled'}><option value="" selected disabled>Choose an appointment</option>${appointmentOptions}</select>
          <div data-template-fields="time_proposal" hidden>
            <label for="whatsapp-proposed-date">Proposed date (clinic local time)</label>
            <input id="whatsapp-proposed-date" name="proposedDate" type="date">
            <label for="whatsapp-proposed-time">Proposed time</label>
            <input id="whatsapp-proposed-time" name="proposedTime" type="time">
            <label class="inbox-template-check"><input name="availabilityVerified" type="checkbox"> I personally checked the doctor’s availability. This proposal does not reserve or change the current appointment.</label>
          </div>
          <div data-template-fields="reschedule_confirmation" hidden>
            <label class="inbox-template-check"><input name="patientAgreed" type="checkbox"> The patient agreed to this new time.</label>
            <label class="inbox-template-check"><input name="scheduleUpdated" type="checkbox"> Staff have already updated and synced the schedule.</label>
          </div>
          <div data-template-fields="cancellation_confirmation" hidden>
            <label class="inbox-template-check"><input name="cancellationConfirmed" type="checkbox"> Staff have confirmed the cancellation and synced the schedule.</label>
          </div>
          <div data-template-fields="booking_confirmation" hidden>
            <label class="inbox-template-check"><input name="scheduleConfirmed" type="checkbox"> Staff have confirmed and synced this booking.</label>
          </div>
          <button class="button button-primary" type="submit" ${canSendTemplate ? '' : 'disabled'}>Send selected template</button>
        </form>` : ''}
      </div>
    </dialog>`
    : '';
  const thread = current
    ? `<header class="inbox-thread-heading">
        <div class="inbox-thread-contact">
          <button class="inbox-back-button" type="button" data-inbox-back aria-label="Back to conversations">‹</button>
          <span class="inbox-contact-avatar" aria-hidden="true">${avatarMarkup}</span>
          <div class="inbox-thread-contact-copy"><h2>${safe(displayContactName(current))}</h2><p>${safe(current.phone)} · ${current.humanHandling ? `Agent: ${safe(current.assignedStaffName || 'Unassigned')}` : 'Automated'}${current.intent ? ` · Request: ${safe(current.intent.replace(/_/g, ' '))}` : ''}</p></div>
        </div>
        <div class="inbox-thread-actions">
          <button class="button button-small" type="button" data-inbox-selection-toggle aria-pressed="${whatsappInboxSelectionMode}" aria-label="${whatsappInboxSelectionMode ? 'Finish selecting messages' : 'Select messages'}">${whatsappInboxSelectionMode ? 'Done' : 'Select'}</button>
          <button class="button button-small inbox-tools-toggle" type="button" data-inbox-tools-toggle aria-haspopup="dialog" aria-controls="inbox-template-dialog">Templates</button>
          <button class="button button-small inbox-thread-refresh" type="button" data-inbox-refresh aria-label="Refresh inbox" title="Refresh inbox">↻</button>
          ${current.status === 'open'
            ? '<button class="button button-small inbox-thread-close" type="button" data-inbox-status="close" aria-label="Close conversation" title="Close conversation">×</button>'
            : '<button class="button button-small" type="button" data-inbox-status="reopen">Reopen</button>'}
        </div>
      </header>
      <div class="inbox-message-list" aria-label="Conversation messages">
        ${whatsappInboxSelectedMessageIds.length ? `<div class="inbox-message-selection-tools" role="group" aria-label="Selected message actions">
          <span role="status">${whatsappInboxSelectedMessageIds.length} selected</span>
          <button class="button button-small" type="button" data-inbox-forward-selected ${selectedMessages.some((message) => !['text', 'button', 'interactive'].includes(message.type)) ? 'disabled title="Only text messages can be forwarded currently."' : ''}>Forward</button>
          <button class="button button-small destructive-link" type="button" data-inbox-delete-selected>Delete for me</button>
          <span class="inbox-message-action-note">Editing and deleting for everyone are not available through the WhatsApp Cloud API.</span>
        </div>` : ''}
        ${messages || '<p class="inbox-empty">No messages yet.</p>'}
      </div>
      <form class="inbox-reply-form" id="whatsapp-inbox-reply" aria-label="Message composer">
        <div class="inbox-compose-row">
          <button class="inbox-emoji-toggle" type="button" data-inbox-emoji-toggle aria-label="Insert emoji" aria-expanded="false" aria-controls="inbox-emoji-picker" ${canReply ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg>
          </button>
          <textarea id="whatsapp-inbox-text" name="text" aria-label="Message" rows="1" maxlength="4000" placeholder="Type a message…" ${canReply ? '' : 'disabled'}>${safe(whatsappInboxReplyDraft)}</textarea>
          <button class="button button-primary inbox-send-button" type="submit" aria-label="Send message" title="Send message" ${canReply ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4Z"/></svg>
          </button>
        </div>
        <div class="inbox-emoji-picker" id="inbox-emoji-picker" data-inbox-emoji-picker role="dialog" aria-label="Emoji picker" hidden>
          <div class="inbox-emoji-picker-toolbar">
            <label class="inbox-emoji-search"><span class="sr-only">Search emojis</span><input type="search" data-inbox-emoji-search aria-label="Search emojis" placeholder="Search emojis" autocomplete="off"></label>
            <button type="button" class="inbox-emoji-close" data-inbox-emoji-close aria-label="Close emoji picker">×</button>
          </div>
          <div class="inbox-emoji-categories" data-inbox-emoji-categories role="tablist" aria-label="Emoji categories"></div>
          <h3 class="inbox-emoji-heading" data-inbox-emoji-heading></h3>
          <div class="inbox-emoji-grid" data-inbox-emoji-grid role="group" aria-label="Emoji"></div>
          <p class="inbox-emoji-status" data-inbox-emoji-status role="status" aria-live="polite">Emoji picker ready.</p>
        </div>
      </form>
      <dialog class="inbox-forward-dialog" id="inbox-forward-dialog" aria-labelledby="inbox-forward-heading">
        <form id="inbox-forward-form" class="inbox-forward-form">
          <h3 id="inbox-forward-heading">Forward selected messages</h3>
          <p>Choose an open conversation. The message will be added to its composer for review; it will not be sent until you press Send.</p>
          ${forwardTargets.length
            ? `<label for="inbox-forward-destination">Forward to</label><select id="inbox-forward-destination" name="destinationId" required><option value="" selected disabled>Choose a conversation</option>${forwardTargets.map((conversation) => `<option value="${safe(conversation.id)}">${safe(displayContactName(conversation))}</option>`).join('')}</select>`
            : '<p class="inbox-template-warning" role="status">No other open conversation is eligible for a reply right now.</p>'}
          <label for="inbox-forward-preview">Message preview</label>
          <textarea id="inbox-forward-preview" name="forwardText" rows="6" readonly>${safe(forwardPreview)}</textarea>
          <div class="inbox-forward-actions">
            <button class="button button-small" type="button" data-inbox-forward-close>Cancel</button>
            <button class="button button-primary" type="submit" ${!forwardTargets.length || !forwardPreview || forwardPreview.length > 4000 ? 'disabled' : ''}>Use in composer</button>
          </div>
          <p class="inbox-forward-note">Forwarding currently supports text messages. Cloud API does not provide edit or remote-delete actions for messages.</p>
        </form>
      </dialog>`
    : `<div class="inbox-thread-empty">${whatsappInboxError ? safe(whatsappInboxError) : 'Choose a conversation to view messages.'}</div>`;
  return `${pageHeading('MESSAGES', 'Shared WhatsApp inbox', 'Reply to patient conversations through the clinic’s WhatsApp account.')}
    <div class="inbox-filters" role="group" aria-label="Conversation filters">
      ${[['open', 'Open'], ['mine', 'Assigned to me'], ['all', 'All'], ['closed', 'Closed']].map(([value, label]) =>
        `<button type="button" class="inbox-filter ${whatsappInboxFilter === value ? 'active' : ''}" data-inbox-filter="${value}">${label}</button>`
      ).join('')}
    </div>
    ${whatsappInboxError ? `<p class="inbox-error" role="alert">${safe(whatsappInboxError)}</p>` : ''}
    <div class="whatsapp-inbox-layout ${current ? 'has-selection' : ''}">
      <aside class="inbox-conversation-list" aria-label="Conversations">
        <header class="inbox-list-header">
          <div class="inbox-list-title"><h2>Chats</h2><span data-inbox-count>${matchingCount} ${matchingCount === 1 ? 'conversation' : 'conversations'}</span></div>
          <label class="inbox-search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
            <input type="search" data-inbox-search aria-label="Search conversations" placeholder="Search chats" value="${safe(whatsappInboxSearch)}">
          </label>
        </header>
        <div class="inbox-conversation-items">${conversations}</div>
      </aside>
      <section class="inbox-thread" aria-label="Selected conversation">${thread}</section>
    </div>
    ${templatePanel}
    `;
}

function buildReportBuckets(period, endDate) {
  const counts = { day: 14, week: 12, month: 12, quarter: 8, year: 5 };
  const count = counts[period] || counts.month;
  const anchor = new Date(`${endDate}T12:00:00`);
  const starts = [];
  if (period === 'day') {
    for (let index = count - 1; index >= 0; index -= 1) starts.push(addDateDays(endDate, -index));
  } else if (period === 'week') {
    const currentWeek = weekDates(endDate)[0];
    for (let index = count - 1; index >= 0; index -= 1) starts.push(addDateDays(currentWeek, -7 * index));
  } else if (period === 'month') {
    for (let index = count - 1; index >= 0; index -= 1) {
      starts.push(dateKey(new Date(anchor.getFullYear(), anchor.getMonth() - index, 1, 12)));
    }
  } else if (period === 'quarter') {
    const currentQuarterMonth = Math.floor(anchor.getMonth() / 3) * 3;
    for (let index = count - 1; index >= 0; index -= 1) {
      starts.push(dateKey(new Date(anchor.getFullYear(), currentQuarterMonth - index * 3, 1, 12)));
    }
  } else {
    for (let index = count - 1; index >= 0; index -= 1) {
      starts.push(dateKey(new Date(anchor.getFullYear() - index, 0, 1, 12)));
    }
  }
  return starts.map((start, index) => {
    const date = new Date(`${start}T12:00:00`);
    let end;
    let label;
    if (period === 'day') {
      end = start;
      label = formatDate(start, { month: 'short', day: 'numeric' });
    } else if (period === 'week') {
      end = addDateDays(start, 6);
      label = `${formatDate(start, { month: 'short', day: 'numeric' })}–${formatDate(end, { month: 'short', day: 'numeric' })}`;
    } else if (period === 'month') {
      end = dateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0, 12));
      label = formatDate(start, { month: 'short', year: '2-digit' });
    } else if (period === 'quarter') {
      end = dateKey(new Date(date.getFullYear(), date.getMonth() + 3, 0, 12));
      label = `Q${Math.floor(date.getMonth() / 3) + 1} ${date.getFullYear()}`;
    } else {
      end = dateKey(new Date(date.getFullYear(), 11, 31, 12));
      label = String(date.getFullYear());
    }
    if (index === starts.length - 1 && end > endDate) end = endDate;
    return {
      start, end, label, billed: 0, collected: 0, completedVisits: 0, uniquePatients: 0
    };
  });
}

function buildPeriodReport(period, endDate) {
  const buckets = buildReportBuckets(period, endDate);
  buckets.forEach((bucket) => {
    const invoices = data.invoices.filter((invoice) => invoice.date >= bucket.start && invoice.date <= bucket.end);
    const payments = data.payments.filter((payment) => payment.date >= bucket.start && payment.date <= bucket.end);
    const visits = data.appointments.filter((appointment) =>
      appointment.date >= bucket.start && appointment.date <= bucket.end && appointment.status === 'Completed'
    );
    bucket.billed = sumMoney(invoices, (invoice) => invoice.total || 0);
    const reversals = (data.paymentReversals || []).filter((reversal) =>
      reversal.date >= bucket.start && reversal.date <= bucket.end
    );
    bucket.collected = sumMoney(payments, (payment) => payment.amount || 0) -
      sumMoney(reversals, (reversal) => reversal.amount || 0);
    bucket.completedVisits = visits.length;
    bucket.uniquePatients = new Set(visits.map((visit) => visit.patientId)).size;
  });
  const start = buckets[0].start;
  const end = buckets[buckets.length - 1].end;
  const completed = data.appointments.filter((appointment) =>
    appointment.date >= start && appointment.date <= end && appointment.status === 'Completed'
  );
  return {
    buckets, start, end,
    billed: buckets.reduce((sum, bucket) => sum + bucket.billed, 0),
    collected: buckets.reduce((sum, bucket) => sum + bucket.collected, 0),
    completedVisits: completed.length,
    uniquePatients: new Set(completed.map((visit) => visit.patientId)).size
  };
}

function reportComparisonRows(buckets, firstKey, firstLabel, firstClass, secondKey, secondLabel, secondClass, maximum, formatter) {
  return buckets.map((bucket) => {
    const firstValue = bucket[firstKey];
    const secondValue = bucket[secondKey];
    const firstWidth = maximum ? Math.round(firstValue / maximum * 100) : 0;
    const secondWidth = maximum ? Math.round(secondValue / maximum * 100) : 0;
    const series = (label, className, value, width) =>
      `<div class="period-series"><span>${label}</span><div class="period-track"><i class="${className}" style="width:${width}%"></i></div><strong>${formatter(value)}</strong></div>`;
    return `<div class="period-chart-item" data-report-bucket="${safe(bucket.start)}"><span class="period-chart-label">${safe(bucket.label)}</span>${series(firstLabel, firstClass, firstValue, firstWidth)}${series(secondLabel, secondClass, secondValue, secondWidth)}</div>`;
  }).join('');
}

function patientVolumeChartSvg(buckets, period) {
  const width = 720;
  const height = 270;
  const left = 44;
  const right = 18;
  const top = 18;
  const bottom = 48;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const largest = Math.max(0, ...buckets.map((bucket) => Math.max(bucket.uniquePatients, bucket.completedVisits)));
  const axisMaximum = Math.max(1, Math.ceil(largest / 4)) * 4;
  const x = (index) => buckets.length === 1 ? left + plotWidth / 2 : left + index * plotWidth / (buckets.length - 1);
  const y = (value) => top + plotHeight - value / axisMaximum * plotHeight;
  const grid = Array.from({ length: 5 }, (_, index) => {
    const value = axisMaximum * index / 4;
    const position = y(value);
    return `<g><line x1="${left}" y1="${position}" x2="${width - right}" y2="${position}" class="volume-gridline"></line><text x="${left - 10}" y="${position + 4}" text-anchor="end" class="volume-axis-label">${Math.round(value)}</text></g>`;
  }).join('');
  const labelStep = Math.max(1, Math.ceil(buckets.length / 7));
  const labels = buckets.map((bucket, index) =>
    index % labelStep === 0 || index === buckets.length - 1
      ? `<text x="${x(index)}" y="${height - 20}" text-anchor="middle" class="volume-axis-label">${safe(bucket.label)}</text>`
      : ''
  ).join('');
  const series = (key, label, color) => {
    const points = buckets.map((bucket, index) => `${x(index)},${y(bucket[key])}`).join(' ');
    const dots = buckets.map((bucket, index) =>
      `<circle cx="${x(index)}" cy="${y(bucket[key])}" r="3.5" fill="${color}"><title>${safe(bucket.label)}: ${bucket[key]} ${label.toLowerCase()}</title></circle>`
    ).join('');
    return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></polyline>${dots}`;
  };
  return `<svg class="patient-volume-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Unique patients and completed visits by ${safe(period)} period">
    <title>Patient volume by ${safe(period)} period</title>
    ${grid}${labels}
    ${series('uniquePatients', 'Unique patients', '#9a8acb')}
    ${series('completedVisits', 'Completed visits', '#34446f')}
    <text x="14" y="${top + plotHeight / 2}" text-anchor="middle" transform="rotate(-90 14 ${top + plotHeight / 2})" class="volume-axis-title">Patients / visits</text>
  </svg>`;
}

function reportsPage() {
  const report = buildPeriodReport(reportPeriod, reportEndDate);
  const rangeLabel = `${formatDate(report.start, { month: 'short', day: 'numeric', year: 'numeric' })} – ${formatDate(report.end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const completedAppointments = data.appointments.filter((appointment) =>
    appointment.date >= report.start && appointment.date <= report.end && appointment.status === 'Completed'
  );
  const groupCounts = (key) => {
    const groups = new Map();
    completedAppointments.forEach((item) => groups.set(item[key], (groups.get(item[key]) || 0) + 1));
    const maximum = Math.max(1, ...groups.values());
    return [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([label, count]) =>
      `<div class="report-bar-row"><span>${safe(label)}</span><div class="report-track"><i style="width:${Math.round(count / maximum * 100)}%"></i></div><strong>${count}</strong></div>`
    ).join('') || '<div class="empty-state">No completed visits in this period.</div>';
  };
  const revenueMaximum = Math.max(0, ...report.buckets.map((bucket) => Math.max(bucket.billed, bucket.collected)));
  const metrics = [
    ['Charges billed', moneyPrecise(report.billed), 'Invoices issued in this period'],
    ['Payments collected', moneyPrecise(report.collected), 'Payments recorded in this period'],
    ['Completed visits', report.completedVisits, 'Visits marked completed'],
    ['Unique patients seen', report.uniquePatients, 'Distinct patients with completed visits']
  ];
  const periods = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly'], ['quarter', 'Quarterly'], ['year', 'Yearly']];
  const reportTabs = `<div class="chart-tabs report-tabs" role="tablist" aria-label="Report views">
    <button role="tab" class="chart-tab ${reportView === 'revenue' ? 'active' : ''}" aria-selected="${reportView === 'revenue'}" data-report-view="revenue">Billed vs. collected</button>
    <button role="tab" class="chart-tab ${reportView === 'volume' ? 'active' : ''}" aria-selected="${reportView === 'volume'}" data-report-view="volume">Patient volume</button>
    <button role="tab" class="chart-tab ${reportView === 'procedure' ? 'active' : ''}" aria-selected="${reportView === 'procedure'}" data-report-view="procedure">By procedure</button>
    <button role="tab" class="chart-tab ${reportView === 'provider' ? 'active' : ''}" aria-selected="${reportView === 'provider'}" data-report-view="provider">By provider</button>
  </div>`;
  const reportContent = {
    revenue: `<section class="panel"><div class="panel-header"><div><h2>Billed vs. collected</h2><p>Charges follow invoice dates; collections follow payment dates.</p></div></div><div class="period-chart-legend"><span><i class="legend-billed"></i>Billed</span><span><i class="legend-collected"></i>Collected</span></div><div class="period-chart-list">${reportComparisonRows(report.buckets, 'billed', 'Billed', 'billed-bar', 'collected', 'Collected', 'collected-bar', revenueMaximum, moneyPrecise)}</div></section>`,
    volume: `<section class="panel"><div class="panel-header"><div><h2>Patient volume trend</h2><p>Distinct patients and completed visits across ${safe(reportPeriod)} buckets.</p></div></div><div class="period-chart-legend"><span><i class="legend-patients"></i>Unique patients</span><span><i class="legend-visits"></i>Completed visits</span></div><div class="patient-volume-chart">${patientVolumeChartSvg(report.buckets, reportPeriod)}</div></section>`,
    procedure: `<section class="panel"><div class="panel-header"><div><h2>Completed visits by procedure</h2><p>${safe(rangeLabel)}</p></div></div><div class="report-bars">${groupCounts('procedure')}</div></section>`,
    provider: `<section class="panel"><div class="panel-header"><div><h2>Completed visits by provider</h2><p>${safe(rangeLabel)}</p></div></div><div class="report-bars">${groupCounts('provider')}</div></section>`
  }[reportView] || '';
  return `${pageHeading('PRACTICE PERFORMANCE', 'Reports', 'Compare charges, collected payments, completed visits, and patient volume.', '<button class="button button-primary" data-action="export-report">↓ Export selected report</button>')}
    <div class="report-controls">
      <label>View trend by<select id="report-period" class="select-control" aria-label="Report time period">${periods.map(([value, label]) => `<option value="${value}" ${reportPeriod === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label>Through date<input id="report-end-date" class="select-control" type="date" value="${safe(reportEndDate)}" aria-label="Report end date" required></label>
      <span>Showing ${periods.find(([value]) => value === reportPeriod)?.[1].toLowerCase()} buckets · ${safe(rangeLabel)}</span>
    </div>
    <div class="metrics-grid">${metrics.map(([label, value, detail]) => `<article class="metric-card"><div class="metric-top">${label}</div><div class="metric-value">${value}</div><div class="metric-foot">${detail}</div></article>`).join('')}</div>
    ${reportTabs}${reportContent}
    <p class="demo-warning">Reports summarize invoices, recorded collections, and completed visits from MEBA Dental Clinic records.</p>`;
}

const EXPENSE_CATEGORIES = [
  'Rent',
  'Bills & utilities',
  'Transport',
  'Food & cleaning',
  'Renovations',
  'Employee salaries',
  'Supplies & lab',
  'Other operational'
];

const GOAL_TYPES = [
  'Savings',
  'Loan payment',
  'Insurance',
  'Tax reserve',
  'Renovation fund',
  'Other goal'
];

const DEFAULT_EXPENSE_BUDGETS = {
  Rent: 0,
  'Bills & utilities': 0,
  Transport: 0,
  'Food & cleaning': 0,
  Renovations: 0,
  'Employee salaries': 0,
  'Supplies & lab': 0,
  'Other operational': 0
};

const DEFAULT_ACCOUNTING_SETTINGS = {
  openingCash: 0,
  openingBank: 0,
  taxReserveRate: 0,
  commissionRate: 0
};

function normalizeAccountingExpenses(list) {
  return (list || []).map((item) => ({
    ...item,
    dueDate: item.dueDate || item.date || dateKey(today),
    receipts: Array.isArray(item.receipts) ? item.receipts : []
  }));
}

function normalizeAccountingGoalEntries(list) {
  return (list || []).map((entry) => ({
    ...entry,
    entryType: entry.entryType === 'withdrawal' ? 'withdrawal' : 'contribution'
  }));
}

function activeOperator() {
  if (window.MEBA_STAFF_USER) return window.MEBA_STAFF_USER;
  const staffList = Array.isArray(data?.staff) && data.staff.length ? data.staff : seedStaff;
  return staffList.find((member) => member.id === data?.accountingOperatorId) || staffList[0];
}

function canWriteAccounting() {
  return ['Practice owner', 'Front desk'].includes(activeOperator().role);
}

function isPracticeOwner() {
  return activeOperator().role === 'Practice owner';
}

function isCashMethod(method) {
  return String(method || '').trim().toLowerCase() === 'cash';
}

async function syncStaffFromServer() {
  try {
    const res = await apiFetch('/api/staff');
    const payload = await res.json();
    if (!res.ok || !payload.ok || !Array.isArray(payload.staff)) {
      throw new Error(payload.error || 'Could not load staff accounts.');
    }
    data.staff = payload.staff;
    staffAccountsLoaded = true;
    render();
  } catch (error) {
    console.error('Unable to load staff accounts.', error);
    showToast(error.message || 'Could not load staff accounts.');
  }
}

let whatsappAppointmentSyncTimer = 0;
function queueWhatsAppAppointmentSync() {
  if (!Array.isArray(data?.appointments)) return;
  window.clearTimeout(whatsappAppointmentSyncTimer);
  whatsappAppointmentSyncTimer = window.setTimeout(() => {
    void syncWhatsAppAppointments();
  }, 1000);
}

async function syncWhatsAppAppointments() {
  const appointments = (data.appointments || []).map((appointment) => {
    const patient = patientById(appointment.patientId);
    return {
      id: appointment.id,
      date: appointment.date,
      time: appointment.time,
      patientName: patient?.name || '',
      phone: patient?.phone || '',
      provider: appointment.provider || '',
      status: appointment.status,
      consentEventId: appointment.reminderConsentEventId || ''
    };
  });
  try {
    for (let start = 0; start < appointments.length; start += 200) {
      const res = await apiFetch('/api/whatsapp-appointments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ appointments: appointments.slice(start, start + 200) })
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || 'Could not sync appointment reminders.');
      }
    }
  } catch (error) {
    console.error('Unable to sync WhatsApp reminder appointments.', error);
    showToast(error.message || 'Appointment reminders could not be synchronized.');
  }
}

async function loadWhatsAppRescheduleRequests(silent) {
  if (!canWriteAccounting() || whatsappRescheduleRequestsLoading) return;
  whatsappRescheduleRequestsLoading = true;
  whatsappRescheduleRequestsError = '';
  try {
    const response = await apiFetch('/api/whatsapp-reschedule-requests');
    const payload = await response.json();
    if (!response.ok || !payload.ok || !Array.isArray(payload.requests)) {
      throw new Error(payload.error || 'Could not load patient reschedule requests.');
    }
    whatsappRescheduleRequests = payload.requests;
    whatsappRescheduleRequestsLoaded = true;
  } catch (error) {
    whatsappRescheduleRequestsError = error.message || 'Could not load patient reschedule requests.';
    console.error('Unable to load WhatsApp reschedule requests.', error);
    if (!silent) showToast(whatsappRescheduleRequestsError);
  } finally {
    whatsappRescheduleRequestsLoading = false;
    if (activePage === 'appointments') render();
  }
}

async function markWhatsAppRescheduleRequestHandled(id) {
  if (!window.confirm('Mark this request handled only after the front desk has contacted the patient and updated the schedule if needed?')) {
    return;
  }
  try {
    const response = await apiFetch('/api/whatsapp-reschedule-requests', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload.error || 'Could not update the reschedule request.');
    }
    showToast('Reschedule request marked handled.');
    await loadWhatsAppRescheduleRequests(true);
  } catch (error) {
    console.error('Unable to update WhatsApp reschedule request.', error);
    showToast(error.message || 'Could not update the reschedule request.');
  }
}

async function syncAccountingFromServer() {
  try {
    const res = await apiFetch('/api/accounting');
    if (!res.ok) return;
    const payload = await res.json();
    if (!payload.ok) return;
    if (payload.state) {
      data.accountingExpenses = normalizeAccountingExpenses(payload.state.accountingExpenses || data.accountingExpenses);
      data.accountingGoals = Array.isArray(payload.state.accountingGoals) ? payload.state.accountingGoals : data.accountingGoals;
      data.accountingGoalEntries = normalizeAccountingGoalEntries(payload.state.accountingGoalEntries || data.accountingGoalEntries);
      data.accountingBudgets = { ...DEFAULT_EXPENSE_BUDGETS, ...(payload.state.accountingBudgets || {}) };
      data.accountingSettings = { ...DEFAULT_ACCOUNTING_SETTINGS, ...(payload.state.accountingSettings || {}) };
      data.accountingAudit = Array.isArray(payload.state.accountingAudit) ? payload.state.accountingAudit : data.accountingAudit;
      if (Array.isArray(payload.state.invoices)) {
        data.invoices = payload.state.invoices.map((invoice) => {
          const paidAmount = Number.isFinite(Number(invoice.paidAmount))
            ? Number(invoice.paidAmount)
            : invoice.status === 'Paid' ? Number(invoice.total) : 0;
          return {
            ...invoice,
            dueDate: invoice.dueDate || addDateDays(invoice.date, 30),
            paidAmount: Math.min(Number(invoice.total), Math.max(0, paidAmount))
          };
        });
      }
      if (Array.isArray(payload.state.payments)) data.payments = payload.state.payments;
      if (Array.isArray(payload.state.paymentReversals)) data.paymentReversals = payload.state.paymentReversals;
      if (Array.isArray(payload.state.billingAudit)) data.billingAudit = payload.state.billingAudit;
      if (Array.isArray(payload.state.inventory)) data.inventory = normalizeInventory(payload.state.inventory);
      if (Array.isArray(payload.state.suppliers)) data.suppliers = payload.state.suppliers;
      if (Array.isArray(payload.state.purchases)) data.purchases = payload.state.purchases;
      if (Array.isArray(payload.state.inventoryHistory)) data.inventoryHistory = payload.state.inventoryHistory;
      if (payload.state.clinicStampSettings && typeof payload.state.clinicStampSettings === 'object') {
        data.clinicStampSettings = {
          ...DEFAULT_STAMP_SETTINGS,
          ...payload.state.clinicStampSettings,
          signaturesByProvider: {
            ...(payload.state.clinicStampSettings.signaturesByProvider && typeof payload.state.clinicStampSettings.signaturesByProvider === 'object'
              ? payload.state.clinicStampSettings.signaturesByProvider
              : {})
          }
        };
      }
      if (Array.isArray(payload.state.electronicDocs)) {
        const byId = new Map();
        payload.state.electronicDocs.forEach((doc) => { if (doc && doc.id) byId.set(doc.id, doc); });
        (data.electronicDocs || []).forEach((doc) => { if (doc && doc.id && !byId.has(doc.id)) byId.set(doc.id, doc); });
        data.electronicDocs = [...byId.values()]
          .sort((a, b) => String(b.timestamp || b.date || '').localeCompare(String(a.timestamp || a.date || '')))
          .slice(0, 1000);
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      accountingSyncStatus = 'synced';
      accountingSyncLabel = `Synced · ${payload.updatedBy || 'Practice DB'}`;
      if (['overview', 'accounting', 'billing', 'billing-patient', 'inventory', 'inventory-item', 'reports', 'documents', 'profile'].includes(activePage)) render();
    } else if (canWriteAccounting()) {
      await syncAccountingToServer('bootstrap');
    }
  } catch {
    accountingSyncStatus = 'local';
    accountingSyncLabel = 'Local storage mode';
  }
}

async function syncAccountingToServer(scope = 'general') {
  const operator = activeOperator();
  if (!canWriteAccounting()) {
    accountingSyncStatus = 'local';
    accountingSyncLabel = 'Local only (read-only role)';
    return;
  }
  accountingSyncStatus = 'syncing';
  accountingSyncLabel = 'Syncing to DB…';
  const syncedInvoices = (data.invoices || []).map((inv) => ({
    ...inv,
    patientName: patientById(inv.patientId)?.name || inv.patientName || ''
  }));
  try {
    const res = await apiFetch('/api/accounting', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope,
        actorName: operator.name,
        actorRole: operator.role,
        state: {
          accountingExpenses: data.accountingExpenses || [],
          accountingGoals: data.accountingGoals || [],
          accountingGoalEntries: data.accountingGoalEntries || [],
          accountingBudgets: data.accountingBudgets || { ...DEFAULT_EXPENSE_BUDGETS },
          accountingSettings: data.accountingSettings || { ...DEFAULT_ACCOUNTING_SETTINGS },
          accountingAudit: data.accountingAudit || [],
          invoices: syncedInvoices,
          payments: data.payments || [],
          paymentReversals: data.paymentReversals || [],
          billingAudit: data.billingAudit || [],
          inventory: data.inventory || [],
          suppliers: data.suppliers || [],
          purchases: data.purchases || [],
          inventoryHistory: data.inventoryHistory || [],
          clinicStampSettings: data.clinicStampSettings || { ...DEFAULT_STAMP_SETTINGS, signaturesByProvider: {} },
          electronicDocs: data.electronicDocs || []
        }
      })
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      accountingSyncStatus = 'error';
      accountingSyncLabel = payload.error || 'DB sync error';
      showToast(payload.error || 'Could not sync accounting change to the database.');
    } else {
      accountingSyncStatus = 'synced';
      accountingSyncLabel = `Synced · ${operator.name}`;
    }
  } catch {
    accountingSyncStatus = 'local';
    accountingSyncLabel = 'Saved locally (offline)';
  }
  if (activePage === 'accounting') {
    const badge = document.getElementById('accounting-sync-pill');
    if (badge) {
      badge.className = `accounting-sync-pill ${accountingSyncStatus}`;
      badge.textContent = accountingSyncLabel;
    }
  }
}

function monthKeyOf(dateStr) {
  return typeof dateStr === 'string' && dateStr.length >= 7 ? dateStr.slice(0, 7) : dateKey(today).slice(0, 7);
}

function formatMonthLabel(monthKey, style = 'short') {
  if (!monthKey || monthKey === 'all') return 'All months';
  const [year, month] = monthKey.split('-').map(Number);
  if (!year || !month) return monthKey;
  return new Intl.DateTimeFormat(undefined, { month: style, year: 'numeric' }).format(new Date(year, month - 1, 15, 12));
}

function shiftMonthKey(monthKey, delta) {
  const [year, month] = monthKey.split('-').map(Number);
  const d = new Date(year, month - 1 + delta, 15, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthDate(monthsAgo, preferredDay = 1) {
  const base = new Date(today.getFullYear(), today.getMonth() - monthsAgo, 1, 12);
  const maxDay = new Date(base.getFullYear(), base.getMonth() + 1, 0, 12).getDate();
  const cappedDay = monthsAgo === 0 ? Math.min(preferredDay, today.getDate()) : Math.min(preferredDay, maxDay);
  return dateKey(new Date(base.getFullYear(), base.getMonth(), Math.max(1, cappedDay), 12));
}

function createSeedAccountingExpenses() {
  return [];
}

function createSeedAccountingGoals() {
  return [];
}

function createSeedAccountingGoalEntries() {
  return [];
}

function createSeedAccountingAudit() {
  return [];
}

function auditAccounting(action, recordType, recordId, details, dateStr = dateKey(today)) {
  const operator = activeOperator();
  data.accountingAudit = Array.isArray(data.accountingAudit) ? data.accountingAudit : [];
  data.accountingAudit.unshift({
    id: `acc-audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: dateStr,
    action,
    recordType,
    recordId,
    details,
    actorName: operator.name,
    actorRole: operator.role
  });
}

function goalEntryProgressCents(goal, entry) {
  const sign = entry.entryType === 'withdrawal' ? -1 : 1;
  if (sign > 0 && goal.type === 'Loan payment' && entry.principalAmount !== undefined) {
    return toCents(entry.principalAmount);
  }
  return sign * toCents(entry.amount);
}

function goalContributedCents(goal) {
  const entries = (data.accountingGoalEntries || []).filter((entry) => entry.goalId === goal.id);
  const entrySum = entries.reduce((sum, entry) => sum + goalEntryProgressCents(goal, entry), 0);
  return Math.max(0, toCents(goal.openingAmount || 0) + entrySum);
}

function goalContributed(goal) {
  return fromCents(goalContributedCents(goal));
}

function goalRemaining(goal) {
  return fromCents(Math.max(0, toCents(goal.targetAmount) - goalContributedCents(goal)));
}

function goalInterestPaid(goal) {
  const entries = (data.accountingGoalEntries || []).filter((entry) => entry.goalId === goal.id && entry.entryType !== 'withdrawal');
  return fromCents(entries.reduce((sum, entry) => sum + toCents(entry.interestAmount || 0), 0));
}

function goalPercent(goal) {
  const target = toCents(goal.targetAmount);
  if (target <= 0) return 0;
  return Math.min(100, Math.round(goalContributedCents(goal) / target * 100));
}

function goalStatusLabel(goal) {
  if (goalContributedCents(goal) >= toCents(goal.targetAmount)) return 'Target reached';
  return goal.status || 'Active';
}

function getOverdueExpenses() {
  const todayStr = dateKey(today);
  return (data.accountingExpenses || []).filter((exp) => exp.status !== 'Paid' && exp.dueDate && exp.dueDate < todayStr);
}

function getUpcomingExpenses() {
  const todayStr = dateKey(today);
  const weekAhead = addDateDays(todayStr, 7);
  return (data.accountingExpenses || []).filter((exp) => exp.status !== 'Paid' && exp.dueDate && exp.dueDate >= todayStr && exp.dueDate <= weekAhead);
}

function availableAccountingMonths() {
  const months = new Set([dateKey(today).slice(0, 7)]);
  (data.invoices || []).forEach((item) => months.add(monthKeyOf(item.date)));
  (data.payments || []).forEach((item) => months.add(monthKeyOf(item.date)));
  (data.paymentReversals || []).forEach((item) => months.add(monthKeyOf(item.date)));
  (data.accountingExpenses || []).forEach((item) => months.add(monthKeyOf(item.date)));
  (data.accountingGoalEntries || []).forEach((item) => months.add(monthKeyOf(item.date)));
  (data.purchases || []).forEach((purchase) => {
    (purchase.payments || []).forEach((payment) => months.add(monthKeyOf(payment.date)));
  });
  return [...months].filter(Boolean).sort((a, b) => b.localeCompare(a));
}

function matchesAccountingMonth(dateStr, monthFilter) {
  if (!monthFilter || monthFilter === 'all') return true;
  return monthKeyOf(dateStr) === monthFilter;
}

function upToAccountingMonth(dateStr, monthFilter) {
  if (!monthFilter || monthFilter === 'all') return true;
  return monthKeyOf(dateStr) <= monthFilter;
}

function computeChannelCashFlow(filterFn) {
  const payments = (data.payments || []).filter((p) => filterFn(p.date));
  const reversals = (data.paymentReversals || []).filter((r) => filterFn(r.date));
  const expenses = (data.accountingExpenses || []).filter((e) => e.status === 'Paid' && filterFn(e.date));
  const goalEntries = (data.accountingGoalEntries || []).filter((g) => filterFn(g.date));
  const supplierPayments = (data.purchases || []).flatMap((purchase) =>
    (purchase.payments || []).filter((p) => filterFn(p.date))
  );

  let cashInCents = 0;
  let bankInCents = 0;
  payments.forEach((pay) => {
    if (isCashMethod(pay.method)) cashInCents += toCents(pay.amount);
    else bankInCents += toCents(pay.amount);
  });
  reversals.forEach((rev) => {
    const parent = (data.payments || []).find((p) => p.id === rev.paymentId);
    if (isCashMethod(parent?.method)) cashInCents -= toCents(rev.amount);
    else bankInCents -= toCents(rev.amount);
  });

  let cashOutCents = 0;
  let bankOutCents = 0;
  expenses.forEach((exp) => {
    if (isCashMethod(exp.method)) cashOutCents += toCents(exp.amount);
    else bankOutCents += toCents(exp.amount);
  });
  supplierPayments.forEach((pay) => {
    if (isCashMethod(pay.method)) cashOutCents += toCents(pay.amount);
    else bankOutCents += toCents(pay.amount);
  });
  goalEntries.forEach((entry) => {
    const delta = entry.entryType === 'withdrawal' ? -toCents(entry.amount) : toCents(entry.amount);
    if (isCashMethod(entry.method)) cashOutCents += delta;
    else bankOutCents += delta;
  });

  return {
    cashIn: fromCents(cashInCents),
    bankIn: fromCents(bankInCents),
    cashOut: fromCents(cashOutCents),
    bankOut: fromCents(bankOutCents),
    cashNetCents: cashInCents - cashOutCents,
    bankNetCents: bankInCents - bankOutCents
  };
}

function computeAccountingSummary(monthFilter = accountingMonth) {
  const invoices = (data.invoices || []).filter((inv) => matchesAccountingMonth(inv.date, monthFilter));
  const payments = (data.payments || []).filter((pay) => matchesAccountingMonth(pay.date, monthFilter));
  const reversals = (data.paymentReversals || []).filter((rev) => matchesAccountingMonth(rev.date, monthFilter));
  const expenses = (data.accountingExpenses || []).filter((exp) => matchesAccountingMonth(exp.date, monthFilter));
  const goalEntries = (data.accountingGoalEntries || []).filter((entry) => matchesAccountingMonth(entry.date, monthFilter));
  const supplierPayments = (data.purchases || []).flatMap((purchase) =>
    (purchase.payments || []).filter((pay) => matchesAccountingMonth(pay.date, monthFilter)).map((pay) => ({
      ...pay,
      purchaseId: purchase.id,
      supplierId: purchase.supplierId,
      referenceNumber: purchase.reference || purchase.id
    }))
  );

  const billedCents = invoices.reduce((sum, inv) => sum + toCents(inv.total), 0);
  const grossPaymentsCents = payments.reduce((sum, pay) => sum + toCents(pay.amount), 0);
  const reversalCents = reversals.reduce((sum, rev) => sum + toCents(rev.amount), 0);
  const collectedCents = grossPaymentsCents - reversalCents;
  const openReceivablesCents = (data.invoices || []).reduce((sum, inv) => sum + invoiceBalanceCents(inv), 0);

  const totalExpensesCents = expenses.reduce((sum, exp) => sum + toCents(exp.amount), 0);
  const paidExpensesCents = expenses.filter((exp) => exp.status === 'Paid').reduce((sum, exp) => sum + toCents(exp.amount), 0);
  const pendingExpensesCents = expenses.filter((exp) => exp.status !== 'Paid').reduce((sum, exp) => sum + toCents(exp.amount), 0);

  const goalAddedCents = goalEntries.filter((e) => e.entryType !== 'withdrawal').reduce((sum, e) => sum + toCents(e.amount), 0);
  const goalWithdrawnCents = goalEntries.filter((e) => e.entryType === 'withdrawal').reduce((sum, e) => sum + toCents(e.amount), 0);
  const goalContribCents = goalAddedCents - goalWithdrawnCents;

  const supplierPaidCents = supplierPayments.reduce((sum, pay) => sum + toCents(pay.amount), 0);
  const supplierPayablesCents = (data.purchases || []).reduce((sum, purchase) => sum + toCents(purchaseBalance(purchase)), 0);
  const overdueSupplierPayablesCents = (data.purchases || [])
    .filter((purchase) => purchaseStatus(purchase) === 'Overdue')
    .reduce((sum, purchase) => sum + toCents(purchaseBalance(purchase)), 0);

  const operatingNetCents = collectedCents - paidExpensesCents - supplierPaidCents;
  const netAfterGoalsCents = operatingNetCents - goalContribCents;
  const committedNetCents = collectedCents - totalExpensesCents - supplierPaidCents - goalContribCents;

  const settings = { ...DEFAULT_ACCOUNTING_SETTINGS, ...(data.accountingSettings || {}) };
  const taxReserveRate = Number(settings.taxReserveRate || 0);
  const commissionRate = Number(settings.commissionRate || 0);
  const estimatedTaxReserveCents = operatingNetCents > 0 ? Math.round(operatingNetCents * taxReserveRate / 100) : 0;
  const estimatedCommissionCents = collectedCents > 0 ? Math.round(collectedCents * commissionRate / 100) : 0;
  const retainedAfterTaxAndCommissionsCents = netAfterGoalsCents - estimatedTaxReserveCents - estimatedCommissionCents;

  const periodChannels = computeChannelCashFlow((d) => matchesAccountingMonth(d, monthFilter));
  const cumulativeChannels = computeChannelCashFlow((d) => upToAccountingMonth(d, monthFilter));
  const closingCashCents = toCents(settings.openingCash) + cumulativeChannels.cashNetCents;
  const closingBankCents = toCents(settings.openingBank) + cumulativeChannels.bankNetCents;

  const collectionRate = billedCents > 0 ? Math.round(collectedCents / billedCents * 100) : 0;
  const expenseRatio = collectedCents > 0 ? Math.round((paidExpensesCents + supplierPaidCents) / collectedCents * 100) : 0;

  return {
    invoices,
    payments,
    reversals,
    expenses,
    goalEntries,
    supplierPayments,
    billed: fromCents(billedCents),
    grossPayments: fromCents(grossPaymentsCents),
    reversalsTotal: fromCents(reversalCents),
    collected: fromCents(collectedCents),
    openReceivables: fromCents(openReceivablesCents),
    totalExpenses: fromCents(totalExpensesCents),
    paidExpenses: fromCents(paidExpensesCents),
    pendingExpenses: fromCents(pendingExpensesCents),
    goalAdded: fromCents(goalAddedCents),
    goalWithdrawn: fromCents(goalWithdrawnCents),
    goalContrib: fromCents(goalContribCents),
    supplierPaid: fromCents(supplierPaidCents),
    supplierPayables: fromCents(supplierPayablesCents),
    overdueSupplierPayables: fromCents(overdueSupplierPayablesCents),
    operatingNet: fromCents(operatingNetCents),
    netAfterGoals: fromCents(netAfterGoalsCents),
    committedNet: fromCents(committedNetCents),
    taxReserveRate,
    commissionRate,
    estimatedTaxReserve: fromCents(estimatedTaxReserveCents),
    estimatedCommission: fromCents(estimatedCommissionCents),
    retainedAfterTaxAndCommissions: fromCents(retainedAfterTaxAndCommissionsCents),
    openingCash: settings.openingCash,
    openingBank: settings.openingBank,
    periodCashNet: fromCents(periodChannels.cashNetCents),
    periodBankNet: fromCents(periodChannels.bankNetCents),
    periodCashIn: periodChannels.cashIn,
    periodCashOut: periodChannels.cashOut,
    periodBankIn: periodChannels.bankIn,
    periodBankOut: periodChannels.bankOut,
    closingCash: fromCents(closingCashCents),
    closingBank: fromCents(closingBankCents),
    combinedClosingCash: fromCents(closingCashCents + closingBankCents),
    collectionRate,
    expenseRatio
  };
}

function generateRecurringExpensesForMonth(targetMonthKey) {
  if (!canWriteAccounting()) {
    showToast(`${activeOperator().role} access cannot create expenses.`);
    return;
  }
  const monthKey = targetMonthKey === 'all' ? dateKey(today).slice(0, 7) : targetMonthKey;
  const [targetYear, targetMonth] = monthKey.split('-').map(Number);
  const maxDay = new Date(targetYear, targetMonth, 0, 12).getDate();
  const existing = data.accountingExpenses || [];
  const templates = new Map();
  existing.forEach((exp) => {
    if (!exp.recurring || exp.recurring === 'One-time') return;
    const key = `${exp.title.trim().toLowerCase()}||${exp.category}`;
    const prev = templates.get(key);
    if (!prev || exp.date > prev.date) templates.set(key, exp);
  });

  const created = [];
  templates.forEach((tpl) => {
    const [srcYear, srcMonth, srcDay] = tpl.date.split('-').map(Number);
    const monthsDiff = (targetYear - srcYear) * 12 + (targetMonth - srcMonth);
    if (tpl.recurring === 'Quarterly' && Math.abs(monthsDiff) % 3 !== 0) return;
    if (tpl.recurring === 'Yearly' && Math.abs(monthsDiff) % 12 !== 0) return;

    if (tpl.recurring === 'Weekly') {
      const startDay = ((srcDay - 1) % 7) + 1;
      for (let d = startDay; d <= maxDay; d += 7) {
        const occDate = `${monthKey}-${String(d).padStart(2, '0')}`;
        const already = existing.some((e) => e.title.trim().toLowerCase() === tpl.title.trim().toLowerCase() && e.category === tpl.category && e.date === occDate);
        if (!already && !created.some((e) => e.title === tpl.title && e.date === occDate)) {
          created.push({
            ...tpl,
            id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: occDate,
            dueDate: occDate,
            status: 'Pending',
            receipts: []
          });
        }
      }
      return;
    }

    const alreadyInMonth = existing.some((e) =>
      e.title.trim().toLowerCase() === tpl.title.trim().toLowerCase() &&
      e.category === tpl.category &&
      monthKeyOf(e.date) === monthKey
    );
    if (alreadyInMonth) return;
    const clampedDay = Math.min(Math.max(1, srcDay || 1), maxDay);
    const occDate = `${monthKey}-${String(clampedDay).padStart(2, '0')}`;
    created.push({
      ...tpl,
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: occDate,
      dueDate: occDate,
      status: 'Pending',
      receipts: []
    });
  });

  if (!created.length) {
    showToast(`All recurring expenses are already scheduled for ${formatMonthLabel(monthKey)}.`);
    return;
  }
  data.accountingExpenses = [...created, ...existing];
  auditAccounting(
    'Recurring bills generated',
    'Expense',
    monthKey,
    `Generated ${created.length} recurring bill${created.length === 1 ? '' : 's'} for ${formatMonthLabel(monthKey)}`,
    `${monthKey}-01`
  );
  if (saveData('expense')) {
    accountingMonth = monthKey;
    accountingView = 'expenses';
    render();
    showToast(`Generated ${created.length} recurring expense${created.length === 1 ? '' : 's'} for ${formatMonthLabel(monthKey)}.`);
  }
}

function buildMonthlyAccountingHistory() {
  return availableAccountingMonths().map((monthKey) => {
    const s = computeAccountingSummary(monthKey);
    return { monthKey, label: formatMonthLabel(monthKey, 'long'), ...s };
  });
}

function buildAccountingLedger(monthFilter, typeFilter, query) {
  const entries = [];
  (data.payments || []).forEach((payment) => {
    if (!matchesAccountingMonth(payment.date, monthFilter)) return;
    const invoice = data.invoices.find((inv) => inv.id === payment.invoiceId);
    entries.push({
      id: payment.id,
      date: payment.date,
      month: formatMonthLabel(monthKeyOf(payment.date)),
      type: 'Patient collection',
      category: payment.method || 'Payment',
      description: `${invoicePatientName(invoice)} · ${payment.invoiceId}${invoice?.service ? ` (${invoice.service})` : ''}`,
      actor: 'Billing desk',
      impactCents: toCents(payment.amount),
      status: 'Collected'
    });
  });
  (data.paymentReversals || []).forEach((reversal) => {
    if (!matchesAccountingMonth(reversal.date, monthFilter)) return;
    const payment = data.payments.find((p) => p.id === reversal.paymentId);
    const invoice = data.invoices.find((inv) => inv.id === payment?.invoiceId);
    entries.push({
      id: reversal.id,
      date: reversal.date,
      month: formatMonthLabel(monthKeyOf(reversal.date)),
      type: 'Payment reversal',
      category: payment?.invoiceId || 'Billing',
      description: `${invoicePatientName(invoice)} · ${reversal.reason || 'Payment reversed'}`,
      actor: 'Billing desk',
      impactCents: -toCents(reversal.amount),
      status: 'Reversed'
    });
  });
  (data.accountingExpenses || []).forEach((expense) => {
    if (!matchesAccountingMonth(expense.date, monthFilter)) return;
    entries.push({
      id: expense.id,
      date: expense.date,
      month: formatMonthLabel(monthKeyOf(expense.date)),
      type: 'Operational expense',
      category: expense.category,
      description: `${expense.title}${expense.vendor ? ` · ${expense.vendor}` : ''}${expense.recurring && expense.recurring !== 'One-time' ? ` (${expense.recurring})` : ''}`,
      actor: expense.createdBy ? `${expense.createdBy}` : 'Practice admin',
      impactCents: -toCents(expense.amount),
      status: expense.status || 'Paid'
    });
  });
  (data.accountingGoalEntries || []).forEach((entry) => {
    if (!matchesAccountingMonth(entry.date, monthFilter)) return;
    const goal = (data.accountingGoals || []).find((g) => g.id === entry.goalId);
    const isWithdrawal = entry.entryType === 'withdrawal';
    entries.push({
      id: entry.id,
      date: entry.date,
      month: formatMonthLabel(monthKeyOf(entry.date)),
      type: isWithdrawal ? 'Goal withdrawal' : 'Goal contribution',
      category: goal?.type || 'Goal',
      description: `${goal?.name || 'Financial goal'}${entry.note ? ` · ${entry.note}` : ''}`,
      actor: entry.actorName ? `${entry.actorName} (${entry.actorRole || ''})` : 'Practice admin',
      impactCents: isWithdrawal ? toCents(entry.amount) : -toCents(entry.amount),
      status: isWithdrawal ? 'Withdrawal' : 'Allocated'
    });
  });
  (data.purchases || []).forEach((purchase) => {
    const supplier = supplierById(purchase.supplierId);
    (purchase.payments || []).forEach((payment) => {
      if (!matchesAccountingMonth(payment.date, monthFilter)) return;
      entries.push({
        id: payment.id,
        date: payment.date,
        month: formatMonthLabel(monthKeyOf(payment.date)),
        type: 'Supplier payment',
        category: 'Inventory & stock',
        description: `${supplier?.name || 'Supplier'} · ${purchase.reference || purchase.id}`,
        actor: 'Inventory purchasing',
        impactCents: -toCents(payment.amount),
        status: 'Paid'
      });
    });
  });
  (data.accountingAudit || []).forEach((audit) => {
    if (!matchesAccountingMonth(audit.date, monthFilter)) return;
    entries.push({
      id: audit.id,
      date: audit.date,
      month: formatMonthLabel(monthKeyOf(audit.date)),
      type: 'Audit log',
      category: audit.recordType,
      description: `${audit.action}: ${audit.details}`,
      actor: audit.actorName ? `${audit.actorName} (${audit.actorRole || ''})` : 'System',
      impactCents: 0,
      status: 'Logged'
    });
  });

  const q = query.trim().toLowerCase();
  return entries
    .filter((entry) => {
      if (typeFilter !== 'All activity' && entry.type !== typeFilter) return false;
      if (!q) return true;
      return `${entry.date} ${entry.month} ${entry.type} ${entry.category} ${entry.description} ${entry.actor} ${entry.status}`.toLowerCase().includes(q);
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

function accountingCalculatorSummaryHtml(summary) {
  const projectedIn = fromCents(toCents(summary.collected) + toCents(accountingCalcExtraIncome));
  const projectedOut = fromCents(toCents(summary.paidExpenses) + toCents(summary.supplierPaid) + toCents(accountingCalcExtraExpense));
  const projectedGoals = fromCents(toCents(summary.goalContrib) + toCents(accountingCalcExtraGoal));
  const projectedNet = fromCents(toCents(projectedIn) - toCents(projectedOut) - toCents(projectedGoals));
  return `<span>Projected collections: <strong>${moneyPrecise(projectedIn)}</strong> − Outflows: <strong>${moneyPrecise(projectedOut)}</strong> − Goals: <strong>${moneyPrecise(projectedGoals)}</strong></span>
    <strong class="${projectedNet >= 0 ? 'amount-inflow' : 'amount-outflow'}">Projected Net: ${projectedNet >= 0 ? '+' : '−'}${moneyPrecise(Math.abs(projectedNet))}</strong>`;
}

function accountingDrillHtml(rowKey, summary) {
  if (accountingInspectRow !== rowKey) return '';
  let items = [];
  if (rowKey === 'billed') {
    items = summary.invoices.map((inv) => {
      return `<div class="accounting-drill-item"><span><strong>${safe(inv.id)} · ${safe(invoicePatientName(inv))}</strong><small>${safe(inv.date)} · ${safe(inv.service || 'Dental care')} · ${safe(invoiceStatus(inv))}</small></span><strong>${moneyPrecise(inv.total)}</strong></div>`;
    });
  } else if (rowKey === 'collected') {
    items = summary.payments.map((pay) => {
      const inv = data.invoices.find((i) => i.id === pay.invoiceId);
      return `<div class="accounting-drill-item"><span><strong>${safe(invoicePatientName(inv))} · ${safe(pay.invoiceId)}</strong><small>${safe(pay.date)} · ${safe(pay.method || 'Payment')}</small></span><strong class="amount-inflow">+${moneyPrecise(pay.amount)}</strong></div>`;
    });
  } else if (rowKey === 'reversals') {
    items = summary.reversals.map((rev) => `<div class="accounting-drill-item"><span><strong>${safe(rev.reason || 'Payment reversal')}</strong><small>${safe(rev.date)}</small></span><strong class="amount-outflow">−${moneyPrecise(rev.amount)}</strong></div>`);
  } else if (rowKey === 'expenses') {
    items = summary.expenses.map((exp) => `<div class="accounting-drill-item"><span><strong>${safe(exp.title)}</strong><small>${safe(exp.date)} · ${safe(exp.category)} · ${safe(exp.status)} (${safe(exp.method || '—')})</small></span><strong class="amount-outflow">−${moneyPrecise(exp.amount)}</strong></div>`);
  } else if (rowKey === 'suppliers') {
    items = summary.supplierPayments.map((pay) => {
      const sup = supplierById(pay.supplierId);
      return `<div class="accounting-drill-item"><span><strong>${safe(sup?.name || 'Supplier')} · ${safe(pay.referenceNumber)}</strong><small>${safe(pay.date)} · ${safe(pay.method || '—')}</small></span><strong class="amount-outflow">−${moneyPrecise(pay.amount)}</strong></div>`;
    });
  } else if (rowKey === 'goals') {
    items = summary.goalEntries.map((entry) => {
      const goal = (data.accountingGoals || []).find((g) => g.id === entry.goalId);
      const isW = entry.entryType === 'withdrawal';
      return `<div class="accounting-drill-item"><span><strong>${safe(goal?.name || 'Goal')} (${isW ? 'Withdrawal' : 'Contribution'})</strong><small>${safe(entry.date)} · ${safe(entry.method || '—')}</small></span><strong class="${isW ? 'amount-inflow' : 'amount-outflow'}">${isW ? '+' : '−'}${moneyPrecise(entry.amount)}</strong></div>`;
    });
  }
  return `<div class="accounting-drill-drawer">${items.length ? items.join('') : '<span>No records in this period.</span>'}</div>`;
}

function printAccountingStatement(monthFilter = accountingMonth) {
  const summary = computeAccountingSummary(monthFilter);
  const periodLabel = monthFilter === 'all' ? 'All recorded months' : formatMonthLabel(monthFilter, 'long');
  const budgets = { ...DEFAULT_EXPENSE_BUDGETS, ...(data.accountingBudgets || {}) };
  const monthCount = monthFilter === 'all' ? Math.max(1, availableAccountingMonths().length) : 1;
  const categoryRows = EXPENSE_CATEGORIES.map((cat) => {
    const spent = fromCents(summary.expenses.filter((e) => e.category === cat).reduce((s, e) => s + toCents(e.amount), 0));
    const budget = fromCents(toCents(budgets[cat] || 0) * monthCount);
    const variance = fromCents(toCents(budget) - toCents(spent));
    return `<tr><td>${safe(cat)}</td><td>${moneyPrecise(spent)}</td><td>${moneyPrecise(budget)}</td><td>${variance >= 0 ? `+${moneyPrecise(variance)} under` : `−${moneyPrecise(Math.abs(variance))} over`}</td></tr>`;
  }).join('');

  const printSheet = document.getElementById('billing-print-document') || document.createElement('article');
  printSheet.id = 'billing-print-document';
  printSheet.className = 'billing-print-document';
  printSheet.innerHTML = `<header><h1>Meba Dental Clinic</h1><p>Practice Financial Statement &amp; P&amp;L · ${safe(periodLabel)}</p><p>Prepared by: ${safe(activeOperator().name)} (${safe(activeOperator().role)}) · ${safe(formatDate(dateKey(today), { month: 'long', day: 'numeric', year: 'numeric' }))}</p></header>
    <dl>
      <div><dt>Patient charges billed</dt><dd>${moneyPrecise(summary.billed)}</dd></div>
      <div><dt>Net patient cash collected</dt><dd>${moneyPrecise(summary.collected)}</dd></div>
      <div><dt>Paid operational expenses</dt><dd>−${moneyPrecise(summary.paidExpenses)}</dd></div>
      <div><dt>Pending unpaid expenses</dt><dd>${moneyPrecise(summary.pendingExpenses)}</dd></div>
      <div><dt>Inventory supplier payments</dt><dd>−${moneyPrecise(summary.supplierPaid)}</dd></div>
      <div><dt>Operating net cash flow</dt><dd>${moneyPrecise(summary.operatingNet)}</dd></div>
      <div><dt>Net goal &amp; reserve allocations</dt><dd>−${moneyPrecise(summary.goalContrib)}</dd></div>
      <div><dt>Net retained surplus</dt><dd><strong>${moneyPrecise(summary.netAfterGoals)}</strong></dd></div>
      <div><dt>Est. tax reserve (${summary.taxReserveRate}%)</dt><dd>${moneyPrecise(summary.estimatedTaxReserve)}</dd></div>
      <div><dt>Provider commission pool (${summary.commissionRate}%)</dt><dd>${moneyPrecise(summary.estimatedCommission)}</dd></div>
      <div><dt>Closing Cash / Bank combined</dt><dd><strong>${moneyPrecise(summary.combinedClosingCash)}</strong></dd></div>
    </dl>
    <table><thead><tr><th>Expense category</th><th>Actual spend</th><th>Budget (${monthCount} mo)</th><th>Variance</th></tr></thead><tbody>${categoryRows}</tbody></table>
    <p class="print-disclaimer">Internal practice management statement generated from Meba Dental records.</p>`;
  if (!printSheet.isConnected) document.body.append(printSheet);
  window.print();
}

function accountingPage() {
  const months = availableAccountingMonths();
  if (accountingMonth !== 'all' && !months.includes(accountingMonth)) months.unshift(accountingMonth);
  const summary = computeAccountingSummary(accountingMonth);
  const periodLabel = accountingMonth === 'all' ? 'All recorded months' : formatMonthLabel(accountingMonth, 'long');
  const currentMonthKey = dateKey(today).slice(0, 7);
  const budgets = { ...DEFAULT_EXPENSE_BUDGETS, ...(data.accountingBudgets || {}) };
  const budgetScale = accountingMonth === 'all' ? Math.max(1, months.length) : 1;
  const overdueBills = getOverdueExpenses();
  const upcomingBills = getUpcomingExpenses();
  const operator = activeOperator();
  const writable = canWriteAccounting();
  const owner = isPracticeOwner();

  const roleBanner = !writable
    ? `<div class="accounting-role-banner"><span>Viewing as <strong>${safe(operator.name)}</strong> (${safe(operator.role)}) — accounting records are read-only for clinical providers.</span><span class="status read-only">Read-only</span></div>`
    : '';

  const dueAlertStrip = overdueBills.length
    ? `<div class="accounting-alert-strip"><span><strong>${overdueBills.length} overdue operational bill${overdueBills.length === 1 ? '' : 's'}</strong> totaling <strong>${moneyPrecise(fromCents(overdueBills.reduce((s, e) => s + toCents(e.amount), 0)))}</strong> (${safe(overdueBills.map((e) => e.title).slice(0, 2).join(', '))}${overdueBills.length > 2 ? '…' : ''})</span><div class="accounting-alert-actions">${writable && overdueBills.length === 1 ? `<button type="button" class="button button-small" data-accounting-expense-pay="${safe(overdueBills[0].id)}">Mark paid</button>` : ''}<button type="button" class="button button-small" data-accounting-filter-pending>Review pending bills</button></div></div>`
    : upcomingBills.length
      ? `<div class="accounting-alert-strip upcoming"><span><strong>${upcomingBills.length} bill${upcomingBills.length === 1 ? '' : 's'} due within 7 days</strong> totaling <strong>${moneyPrecise(fromCents(upcomingBills.reduce((s, e) => s + toCents(e.amount), 0)))}</strong></span><button type="button" class="button button-small" data-accounting-filter-pending>View upcoming</button></div>`
      : '';

  const monthControls = `<div class="accounting-controls">
    <div class="accounting-month-picker">
      <label>Period / month
        <div class="accounting-month-nav">
          <button type="button" class="date-arrow" data-accounting-month-shift="-1" aria-label="Previous month" ${accountingMonth === 'all' ? 'disabled' : ''}>‹</button>
          <select id="accounting-month-filter" class="select-control" aria-label="Select accounting month">
            <option value="all" ${accountingMonth === 'all' ? 'selected' : ''}>All months (cumulative)</option>
            ${months.map((m) => `<option value="${safe(m)}" ${accountingMonth === m ? 'selected' : ''}>${safe(formatMonthLabel(m, 'long'))}</option>`).join('')}
          </select>
          <button type="button" class="date-arrow" data-accounting-month-shift="1" aria-label="Next month" ${accountingMonth === 'all' ? 'disabled' : ''}>›</button>
          ${accountingMonth !== currentMonthKey ? `<button type="button" class="button button-small" data-accounting-month-reset>This month</button>` : ''}
        </div>
      </label>
    </div>
    <div class="accounting-period-summary">
      <span>Showing: <strong>${safe(periodLabel)}</strong></span>
      <span>Open patient AR: <strong>${moneyPrecise(summary.openReceivables)}</strong></span>
      <span>Supplier payables: <strong>${moneyPrecise(summary.supplierPayables)}</strong></span>
      <span id="accounting-sync-pill" class="accounting-sync-pill ${safe(accountingSyncStatus)}">${safe(accountingSyncLabel)}</span>
    </div>
  </div>`;

  const kpiCards = `<div class="billing-highlight">
    <div class="billing-box">
      <span>Patient collections (${safe(accountingMonth === 'all' ? 'all' : formatMonthLabel(accountingMonth))})</span>
      <strong class="amount-inflow">${moneyPrecise(summary.collected)}</strong>
      <small>${summary.payments.length} payment${summary.payments.length === 1 ? '' : 's'} · ${summary.collectionRate}% of ${moneyPrecise(summary.billed)} billed</small>
    </div>
    <div class="billing-box">
      <span>Operational expenses</span>
      <strong class="amount-outflow">${moneyPrecise(summary.totalExpenses)}</strong>
      <small>${moneyPrecise(summary.paidExpenses)} paid · ${moneyPrecise(summary.pendingExpenses)} pending</small>
    </div>
    <div class="billing-box">
      <span>Goals, loans &amp; reserves</span>
      <strong>${moneyPrecise(summary.goalContrib)}</strong>
      <small>${moneyPrecise(summary.goalAdded)} added${summary.goalWithdrawn > 0 ? ` · ${moneyPrecise(summary.goalWithdrawn)} withdrawn` : ''}</small>
    </div>
    <div class="billing-box ${summary.netAfterGoals < 0 ? 'overdue-box' : ''}">
      <span>Net practice surplus</span>
      <strong class="${summary.netAfterGoals >= 0 ? 'amount-inflow' : 'amount-outflow'}">${summary.netAfterGoals >= 0 ? '+' : '−'}${moneyPrecise(Math.abs(summary.netAfterGoals))}</strong>
      <small>Closing Cash + Bank: ${moneyPrecise(summary.combinedClosingCash)}</small>
    </div>
  </div>`;

  const tabs = `<div class="chart-tabs accounting-tabs" role="tablist" aria-label="Accounting sections">
    <button role="tab" class="chart-tab ${accountingView === 'overview' ? 'active' : ''}" aria-selected="${accountingView === 'overview'}" data-accounting-view="overview">Calculations &amp; P&amp;L</button>
    <button role="tab" class="chart-tab ${accountingView === 'expenses' ? 'active' : ''}" aria-selected="${accountingView === 'expenses'}" data-accounting-view="expenses">Expenses <span class="tab-count">${summary.expenses.length}</span></button>
    <button role="tab" class="chart-tab ${accountingView === 'goals' ? 'active' : ''}" aria-selected="${accountingView === 'goals'}" data-accounting-view="goals">Goals, loans &amp; insurance <span class="tab-count">${(data.accountingGoals || []).length}</span></button>
    <button role="tab" class="chart-tab ${accountingView === 'monthly' ? 'active' : ''}" aria-selected="${accountingView === 'monthly'}" data-accounting-view="monthly">Monthly history</button>
    <button role="tab" class="chart-tab ${accountingView === 'ledger' ? 'active' : ''}" aria-selected="${accountingView === 'ledger'}" data-accounting-view="ledger">Activity log</button>
  </div>`;

  let content = '';
  if (accountingView === 'overview') {
    const categoryTotals = new Map(EXPENSE_CATEGORIES.map((cat) => [cat, 0]));
    summary.expenses.forEach((exp) => {
      categoryTotals.set(exp.category, fromCents(toCents(categoryTotals.get(exp.category) || 0) + toCents(exp.amount)));
    });
    const totalBudgetCents = EXPENSE_CATEGORIES.reduce((s, cat) => s + toCents(budgets[cat] || 0) * budgetScale, 0);
    const totalBudget = fromCents(totalBudgetCents);
    const sortedCategories = EXPENSE_CATEGORIES.map((cat) => [cat, categoryTotals.get(cat) || 0])
      .filter(([cat, amt]) => amt > 0 || Number(budgets[cat] || 0) > 0)
      .sort((a, b) => b[1] - a[1]);

    const categoryRows = sortedCategories.map(([cat, amt]) => {
      const catBudget = fromCents(toCents(budgets[cat] || 0) * budgetScale);
      const pctOfBudget = catBudget > 0 ? Math.round(amt / catBudget * 100) : 0;
      const barWidth = Math.min(100, catBudget > 0 ? pctOfBudget : (summary.totalExpenses > 0 ? Math.round(amt / summary.totalExpenses * 100) : 0));
      const barState = catBudget > 0 && amt > catBudget ? 'over-budget' : pctOfBudget >= 85 ? 'near-limit' : 'on-track';
      const variance = fromCents(toCents(catBudget) - toCents(amt));
      return `<div class="accounting-category-row">
        <div class="accounting-category-top">
          <strong>${safe(cat)}${catBudget > 0 ? `<span>${pctOfBudget}% of budget</span>` : ''}</strong>
          <strong>${moneyPrecise(amt)}</strong>
        </div>
        <div class="accounting-category-track"><i class="${barState}" style="width:${barWidth}%"></i></div>
        ${catBudget > 0 ? `<div class="accounting-category-budget"><span>Budget: ${moneyPrecise(catBudget)}</span>${variance < 0 ? `<span class="status over-budget">Over by ${moneyPrecise(Math.abs(variance))}</span>` : `<span class="amount-inflow">${moneyPrecise(variance)} left</span>`}</div>` : ''}
      </div>`;
    }).join('');

    const goalCards = (data.accountingGoals || []).map((goal) => {
      const contributed = goalContributed(goal);
      const remaining = goalRemaining(goal);
      const pct = goalPercent(goal);
      const interestTotal = goal.type === 'Loan payment' ? goalInterestPaid(goal) : 0;
      return `<div class="goal-card">
        <div class="goal-card-head">
          <div><span class="goal-type-tag">${safe(goal.type)}</span><h3>${safe(goal.name)}</h3></div>
          ${statusBadge(goalStatusLabel(goal))}
        </div>
        <div class="goal-progress-wrap">
          <div class="goal-progress-meta"><span>${moneyPrecise(contributed)} of ${moneyPrecise(goal.targetAmount)}</span><strong>${pct}%</strong></div>
          <div class="goal-progress-track"><span class="${pct >= 100 ? 'complete' : ''}" style="width:${pct}%"></span></div>
        </div>
        <div class="goal-card-meta">Remaining to target: <strong>${moneyPrecise(remaining)}</strong>${interestTotal > 0 ? ` · Interest paid: ${moneyPrecise(interestTotal)}` : ''}</div>
        <div class="goal-card-actions">
          ${writable ? `<button type="button" class="button button-small button-primary" data-accounting-goal-contribute="${safe(goal.id)}">＋ Payment</button>` : ''}
          ${writable ? `<button type="button" class="button button-small" data-accounting-goal-withdraw="${safe(goal.id)}">− Withdraw</button>` : ''}
          ${owner ? `<button type="button" class="button button-small" data-accounting-goal-edit="${safe(goal.id)}">Set target</button>` : ''}
        </div>
      </div>`;
    }).join('');

    const drillToggle = (key) => `<button type="button" class="accounting-drill-btn" data-accounting-drill="${key}">${accountingInspectRow === key ? 'Hide ▴' : 'Inspect ▾'}</button>`;

    content = `<div class="accounting-split-grid">
      <section class="panel">
        <div class="panel-header">
          <div><h2>Live financial calculations (${safe(periodLabel)})</h2><p>Linked to patient billing, reversals, expenses, suppliers &amp; goals</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="button button-small" data-action="print-accounting">⎙ Print P&amp;L</button>
            <button type="button" class="text-link" data-page="billing">Patient billing →</button>
          </div>
        </div>
        <div class="accounting-calc-list">
          <div class="accounting-calc-row expandable"><div class="accounting-calc-row-main"><span><strong>1. Patient charges billed ${drillToggle('billed')}</strong><small>${summary.invoices.length} invoice${summary.invoices.length === 1 ? '' : 's'} in period · ${moneyPrecise(summary.openReceivables)} open AR</small></span><strong>${moneyPrecise(summary.billed)}</strong></div>${accountingDrillHtml('billed', summary)}</div>
          <div class="accounting-calc-row expandable"><div class="accounting-calc-row-main"><span><strong>2. Gross patient payments ${drillToggle('collected')}</strong><small>From ${summary.payments.length} patient payment${summary.payments.length === 1 ? '' : 's'}</small></span><strong class="amount-inflow">+${moneyPrecise(summary.grossPayments)}</strong></div>${accountingDrillHtml('collected', summary)}</div>
          <div class="accounting-calc-row expandable"><div class="accounting-calc-row-main"><span><strong>3. Less payment reversals ${drillToggle('reversals')}</strong><small>${summary.reversals.length} reversed payment${summary.reversals.length === 1 ? '' : 's'}</small></span><strong class="amount-outflow">−${moneyPrecise(summary.reversalsTotal)}</strong></div>${accountingDrillHtml('reversals', summary)}</div>
          <div class="accounting-calc-row"><div class="accounting-calc-row-main"><span><strong>4. Net patient cash collected</strong><small>Actual cash received from patient billing</small></span><strong class="amount-inflow">${moneyPrecise(summary.collected)}</strong></div></div>
          <div class="accounting-calc-row expandable"><div class="accounting-calc-row-main"><span><strong>5. Less paid operational expenses ${drillToggle('expenses')}</strong><small>${moneyPrecise(summary.pendingExpenses)} pending unpaid in period</small></span><strong class="amount-outflow">−${moneyPrecise(summary.paidExpenses)}</strong></div>${accountingDrillHtml('expenses', summary)}</div>
          <div class="accounting-calc-row expandable"><div class="accounting-calc-row-main"><span><strong>6. Less inventory supplier payments ${drillToggle('suppliers')}</strong><small>${summary.supplierPayments.length} vendor payment${summary.supplierPayments.length === 1 ? '' : 's'} · ${moneyPrecise(summary.supplierPayables)} unpaid bills</small></span><strong class="amount-outflow">−${moneyPrecise(summary.supplierPaid)}</strong></div>${accountingDrillHtml('suppliers', summary)}</div>
          <div class="accounting-calc-row"><div class="accounting-calc-row-main"><span><strong>7. Operating net cash flow</strong><small>Collections minus paid operational &amp; supplier outflows</small></span><strong class="${summary.operatingNet >= 0 ? 'amount-inflow' : 'amount-outflow'}">${summary.operatingNet >= 0 ? '+' : '−'}${moneyPrecise(Math.abs(summary.operatingNet))}</strong></div></div>
          <div class="accounting-calc-row expandable"><div class="accounting-calc-row-main"><span><strong>8. Net goal &amp; reserve transfers ${drillToggle('goals')}</strong><small>${moneyPrecise(summary.goalAdded)} allocated − ${moneyPrecise(summary.goalWithdrawn)} withdrawn</small></span><strong class="amount-outflow">−${moneyPrecise(summary.goalContrib)}</strong></div>${accountingDrillHtml('goals', summary)}</div>
          <div class="accounting-calc-row total-row"><div class="accounting-calc-row-main"><span><strong>Net retained surplus / (deficit)</strong><small>If pending expenses (${moneyPrecise(summary.pendingExpenses)}) are also paid: ${moneyPrecise(summary.committedNet)}</small></span><strong class="${summary.netAfterGoals >= 0 ? 'amount-inflow' : 'amount-outflow'}">${summary.netAfterGoals >= 0 ? '+' : '−'}${moneyPrecise(Math.abs(summary.netAfterGoals))}</strong></div></div>
        </div>
        <div class="accounting-ratios">
          <div><span>Collection rate</span><strong>${summary.collectionRate}%</strong></div>
          <div><span>Expense-to-collection</span><strong>${summary.expenseRatio}%</strong></div>
          <div><span>Unpaid expenses</span><strong>${moneyPrecise(summary.pendingExpenses)}</strong></div>
        </div>
        <div class="accounting-tax-grid">
          <div class="accounting-tax-box"><span>Est. tax reserve (${summary.taxReserveRate}%)</span><strong>${moneyPrecise(summary.estimatedTaxReserve)}</strong><small>Of positive operating net</small></div>
          <div class="accounting-tax-box"><span>Provider commission pool (${summary.commissionRate}%)</span><strong>${moneyPrecise(summary.estimatedCommission)}</strong><small>Of net patient collections</small></div>
          <div class="accounting-tax-box"><span>Owner retained after est.</span><strong class="${summary.retainedAfterTaxAndCommissions >= 0 ? 'amount-inflow' : 'amount-outflow'}">${summary.retainedAfterTaxAndCommissions >= 0 ? '+' : '−'}${moneyPrecise(Math.abs(summary.retainedAfterTaxAndCommissions))}</strong><small>After goals, taxes &amp; splits</small></div>
        </div>
        <div class="accounting-reconcile-grid">
          <div class="reconcile-card">
            <h3>Cash drawer reconciliation</h3>
            <strong>${moneyPrecise(summary.closingCash)}</strong>
            <div class="reconcile-meta">
              <div><span>Opening cash</span><strong>${moneyPrecise(summary.openingCash)}</strong></div>
              <div><span>Period net cash</span><strong class="${summary.periodCashNet >= 0 ? 'amount-inflow' : 'amount-outflow'}">${summary.periodCashNet >= 0 ? '+' : '−'}${moneyPrecise(Math.abs(summary.periodCashNet))}</strong></div>
            </div>
          </div>
          <div class="reconcile-card">
            <h3>Bank &amp; card account</h3>
            <strong>${moneyPrecise(summary.closingBank)}</strong>
            <div class="reconcile-meta">
              <div><span>Opening bank</span><strong>${moneyPrecise(summary.openingBank)}</strong></div>
              <div><span>Period net bank</span><strong class="${summary.periodBankNet >= 0 ? 'amount-inflow' : 'amount-outflow'}">${summary.periodBankNet >= 0 ? '+' : '−'}${moneyPrecise(Math.abs(summary.periodBankNet))}</strong></div>
            </div>
          </div>
          <div class="reconcile-card">
            <h3>Combined closing balance</h3>
            <strong>${moneyPrecise(summary.combinedClosingCash)}</strong>
            <div class="reconcile-meta">
              <div><span>Cash + Bank</span><strong>Reconciled</strong></div>
              <div>${owner ? `<button type="button" class="text-link" data-action="edit-accounting-settings">Edit balances &amp; rates</button>` : '<span>Owner editable</span>'}</div>
            </div>
          </div>
        </div>
        <div class="accounting-calculator">
          <div class="accounting-calculator-head"><h3>What-if surplus calculator</h3><span>Test additional collections, expenses, or goal allocations</span></div>
          <div class="accounting-calculator-inputs">
            <label class="field"><span>Extra patient collections (₹)</span><input type="number" step="100" min="0" class="accounting-calc-input" data-calc-field="income" value="${safe(accountingCalcExtraIncome)}"></label>
            <label class="field"><span>Planned extra expense (₹)</span><input type="number" step="100" min="0" class="accounting-calc-input" data-calc-field="expense" value="${safe(accountingCalcExtraExpense)}"></label>
            <label class="field"><span>Extra goal allocation (₹)</span><input type="number" step="100" min="0" class="accounting-calc-input" data-calc-field="goal" value="${safe(accountingCalcExtraGoal)}"></label>
          </div>
          <div class="accounting-calculator-result" id="accounting-calc-output">${accountingCalculatorSummaryHtml(summary)}</div>
        </div>
      </section>
      <section class="panel">
        <div class="panel-header">
          <div><h2>Expenses vs. category budget</h2><p>${moneyPrecise(summary.totalExpenses)} spent of ${moneyPrecise(totalBudget)} planned (${budgetScale} mo)</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${owner ? '<button type="button" class="button button-small" data-action="edit-budgets">Set budgets</button>' : ''}
            <button type="button" class="text-link" data-accounting-view="expenses">Manage →</button>
          </div>
        </div>
        <div class="accounting-category-list">${categoryRows}</div>
      </section>
    </div>
    <div class="panel-header" style="background:#fff;border:1px solid var(--line);border-radius:10px 10px 0 0;"><div><h2>Goals, loan payoffs &amp; insurance targets</h2><p>Track cumulative progress, loan principal vs. interest, and reserve withdrawals</p></div>${owner ? '<button type="button" class="button button-small" data-action="add-goal">＋ New goal / target</button>' : ''}</div>
    <div class="accounting-goals-grid" style="margin-top:12px;">${goalCards || '<div class="empty-state">No financial goals added yet.</div>'}</div>`;
  } else if (accountingView === 'expenses') {
    const q = accountingSearch.trim().toLowerCase();
    const visibleExpenses = summary.expenses.filter((exp) => {
      if (accountingExpenseCategory !== 'All categories' && exp.category !== accountingExpenseCategory) return false;
      if (accountingExpenseStatus !== 'All statuses' && exp.status !== accountingExpenseStatus) return false;
      if (!q) return true;
      return `${exp.title} ${exp.category} ${exp.vendor || ''} ${exp.notes || ''} ${exp.method || ''}`.toLowerCase().includes(q);
    }).sort((a, b) => b.date.localeCompare(a.date));
    const recurringTotal = fromCents(visibleExpenses.filter((exp) => exp.recurring && exp.recurring !== 'One-time').reduce((s, e) => s + toCents(e.amount), 0));
    const totalBudget = fromCents(EXPENSE_CATEGORIES.reduce((s, cat) => s + toCents(budgets[cat] || 0) * budgetScale, 0));
    const todayStr = dateKey(today);
    const rows = visibleExpenses.map((exp) => {
      const isOverdue = exp.status !== 'Paid' && exp.dueDate && exp.dueDate < todayStr;
      const receiptsCount = Array.isArray(exp.receipts) ? exp.receipts.length : 0;
      return `<tr>
        <td>${safe(formatDate(exp.date, { month: 'short', day: 'numeric', year: 'numeric' }))}<div class="table-sub">${exp.dueDate ? `Due ${safe(formatDate(exp.dueDate, { month: 'short', day: 'numeric' }))}` : safe(formatMonthLabel(monthKeyOf(exp.date)))}${isOverdue ? ' · <strong class="amount-outflow">Overdue</strong>' : ''}</div></td>
        <td><span class="table-primary">${safe(exp.title)}</span><div class="table-sub">${safe(exp.vendor || 'No vendor specified')}${exp.notes ? ` · ${safe(exp.notes)}` : ''}</div></td>
        <td>${safe(exp.category)}</td>
        <td>${safe(exp.recurring || 'One-time')}</td>
        <td>${safe(exp.method || '—')}${receiptsCount ? `<div class="table-sub"><button type="button" class="table-action" data-accounting-expense-receipts="${safe(exp.id)}">📎 ${receiptsCount} receipt${receiptsCount === 1 ? '' : 's'}</button></div>` : ''}</td>
        <td class="amount-outflow">−${moneyPrecise(exp.amount)}</td>
        <td>${statusBadge(exp.status || 'Paid')}</td>
        <td><div class="table-actions">
          ${writable && exp.status !== 'Paid' ? `<button type="button" class="table-action" data-accounting-expense-pay="${safe(exp.id)}">Mark paid</button>` : ''}
          ${writable ? `<button type="button" class="table-action" data-accounting-expense-edit="${safe(exp.id)}">Edit</button>` : ''}
          ${writable ? `<button type="button" class="table-action" data-accounting-expense-duplicate="${safe(exp.id)}">Copy to this month</button>` : ''}
          ${owner ? `<button type="button" class="table-action destructive-link" data-accounting-expense-delete="${safe(exp.id)}">Delete</button>` : ''}
        </div></td>
      </tr>`;
    }).join('');
    content = `<div class="summary-strip">
        <span><strong>${visibleExpenses.length}</strong> expense records</span>
        <span><strong>${moneyPrecise(fromCents(visibleExpenses.reduce((s, e) => s + toCents(e.amount), 0)))}</strong> filtered spend</span>
        <span><strong>${moneyPrecise(totalBudget)}</strong> period budget</span>
        <span><strong>${moneyPrecise(recurringTotal)}</strong> recurring</span>
      </div>
      <div class="toolbar">
        <label class="search-box"><span aria-hidden="true">⌕</span><input id="accounting-search" type="search" aria-label="Search expenses" placeholder="Search expense, vendor, category or note…" value="${safe(accountingSearch)}"></label>
        <select class="select-control" id="accounting-category-filter" aria-label="Filter expense category">
          <option>All categories</option>
          ${EXPENSE_CATEGORIES.map((cat) => `<option ${accountingExpenseCategory === cat ? 'selected' : ''}>${safe(cat)}</option>`).join('')}
        </select>
        <select class="select-control" id="accounting-status-filter" aria-label="Filter expense status">
          <option>All statuses</option>
          ${['Paid', 'Pending', 'Scheduled'].map((st) => `<option ${accountingExpenseStatus === st ? 'selected' : ''}>${st}</option>`).join('')}
        </select>
        ${writable ? `<button type="button" class="button button-small" data-action="generate-recurring">↻ Generate recurring bills</button>` : ''}
        ${owner ? `<button type="button" class="button button-small" data-action="edit-budgets">Set budgets</button>` : ''}
        <button type="button" class="button button-small" data-action="export-expenses">↓ Export CSV</button>
      </div>
      <div class="table-wrap"><table class="accounting-table"><thead><tr><th>DATE &amp; DUE</th><th>EXPENSE &amp; PAYEE</th><th>CATEGORY</th><th>FREQUENCY</th><th>METHOD &amp; RECEIPT</th><th>AMOUNT</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${rows || '<tr><td colspan="8" class="table-empty">No operational expenses match these filters.</td></tr>'}</tbody></table></div>`;
  } else if (accountingView === 'goals') {
    const goals = data.accountingGoals || [];
    const totalTarget = fromCents(goals.reduce((s, g) => s + toCents(g.targetAmount), 0));
    const totalSaved = fromCents(goals.reduce((s, g) => s + goalContributedCents(g), 0));
    const totalRemaining = fromCents(goals.reduce((s, g) => s + toCents(goalRemaining(g)), 0));
    const cards = goals.map((goal) => {
      const contributed = goalContributed(goal);
      const remaining = goalRemaining(goal);
      const pct = goalPercent(goal);
      const monthsEst = goal.monthlyTarget > 0 && remaining > 0 ? Math.ceil(remaining / Number(goal.monthlyTarget)) : 0;
      const monthEntries = (data.accountingGoalEntries || []).filter((e) => e.goalId === goal.id && matchesAccountingMonth(e.date, accountingMonth));
      const periodTotal = fromCents(monthEntries.reduce((s, e) => s + (e.entryType === 'withdrawal' ? -toCents(e.amount) : toCents(e.amount)), 0));
      const interestTotal = goal.type === 'Loan payment' ? goalInterestPaid(goal) : 0;
      return `<article class="goal-card">
        <div class="goal-card-head">
          <div><span class="goal-type-tag">${safe(goal.type)}</span><h3>${safe(goal.name)}</h3></div>
          ${statusBadge(goalStatusLabel(goal))}
        </div>
        <div class="goal-amounts">
          <div><span>Target amount</span><strong>${moneyPrecise(goal.targetAmount)}</strong></div>
          <div><span>${goal.type === 'Loan payment' ? 'Principal paid' : 'Saved / funded'}</span><strong>${moneyPrecise(contributed)}</strong></div>
          <div><span>Remaining</span><strong>${moneyPrecise(remaining)}</strong></div>
        </div>
        <div class="goal-progress-wrap">
          <div class="goal-progress-meta"><span>Progress toward target</span><strong>${pct}%</strong></div>
          <div class="goal-progress-track"><span class="${pct >= 100 ? 'complete' : ''}" style="width:${pct}%"></span></div>
        </div>
        <div class="goal-card-meta">
          <div>In ${safe(periodLabel)}: <strong>${moneyPrecise(periodTotal)}</strong>${goal.monthlyTarget ? ` · Plan: ${moneyPrecise(goal.monthlyTarget)}/mo` : ''}</div>
          ${goal.type === 'Loan payment' ? `<div>APR: ${Number(goal.interestRate || 0)}% · Total interest paid: <strong>${moneyPrecise(interestTotal)}</strong></div>` : ''}
          ${monthsEst > 0 ? `<div>Est. ${monthsEst} month${monthsEst === 1 ? '' : 's'} remaining at current monthly plan</div>` : ''}
          ${goal.dueDate ? `<div>Target date: ${safe(formatDate(goal.dueDate, { month: 'short', day: 'numeric', year: 'numeric' }))}</div>` : ''}
          ${goal.notes ? `<div>${safe(goal.notes)}</div>` : ''}
        </div>
        <div class="goal-card-actions">
          ${writable ? `<button type="button" class="button button-small button-primary" data-accounting-goal-contribute="${safe(goal.id)}">＋ Payment</button>` : ''}
          ${writable ? `<button type="button" class="button button-small" data-accounting-goal-withdraw="${safe(goal.id)}">− Withdraw</button>` : ''}
          ${owner ? `<button type="button" class="button button-small" data-accounting-goal-edit="${safe(goal.id)}">Set target</button>` : ''}
          <button type="button" class="button button-small" data-accounting-goal-history="${safe(goal.id)}">History</button>
          ${owner ? `<button type="button" class="table-action destructive-link" data-accounting-goal-delete="${safe(goal.id)}">Delete</button>` : ''}
        </div>
      </article>`;
    }).join('');
    const goalEntries = (data.accountingGoalEntries || [])
      .filter((entry) => matchesAccountingMonth(entry.date, accountingMonth) && (!accountingGoalFilterId || entry.goalId === accountingGoalFilterId))
      .sort((a, b) => b.date.localeCompare(a.date));
    const entryRows = goalEntries.map((entry) => {
      const goal = goals.find((g) => g.id === entry.goalId);
      const isWithdrawal = entry.entryType === 'withdrawal';
      const splitNote = !isWithdrawal && goal?.type === 'Loan payment' && entry.principalAmount !== undefined
        ? `<div class="table-sub">Principal ${moneyPrecise(entry.principalAmount)} · Interest ${moneyPrecise(entry.interestAmount || 0)}</div>`
        : '';
      return `<tr>
        <td>${safe(formatDate(entry.date, { month: 'short', day: 'numeric', year: 'numeric' }))}<div class="table-sub">${safe(formatMonthLabel(monthKeyOf(entry.date)))}</div></td>
        <td><span class="table-primary">${safe(goal?.name || 'Goal removed')}</span><div class="table-sub">${safe(goal?.type || 'Goal')}</div></td>
        <td>${statusBadge(isWithdrawal ? 'Withdrawal' : 'Contribution')}</td>
        <td>${safe(entry.method || '—')}</td>
        <td>${safe(entry.note || '—')}${splitNote}</td>
        <td class="${isWithdrawal ? 'amount-outflow' : 'amount-inflow'}">${isWithdrawal ? '−' : '+'}${moneyPrecise(entry.amount)}</td>
        <td><div class="table-actions">
          ${writable ? `<button type="button" class="table-action" data-accounting-goal-entry-edit="${safe(entry.id)}">Edit</button>` : ''}
          ${owner ? `<button type="button" class="table-action destructive-link" data-accounting-goal-entry-delete="${safe(entry.id)}">Delete</button>` : ''}
        </div></td>
      </tr>`;
    }).join('');
    content = `<div class="summary-strip">
        <span><strong>${moneyPrecise(totalTarget)}</strong> combined target</span>
        <span><strong>${moneyPrecise(totalSaved)}</strong> funded / principal paid</span>
        <span><strong>${moneyPrecise(totalRemaining)}</strong> remaining to reach all targets</span>
      </div>
      <div class="accounting-goals-grid">${cards || '<div class="empty-state"><strong>No goals configured</strong>Add a savings goal, loan payoff target, or insurance reserve to track progress.</div>'}</div>
      <section class="panel">
        <div class="panel-header">
          <div><h2>Goal payments, withdrawals &amp; history (${safe(periodLabel)})</h2><p>Edit, delete, or audit every contribution and reserve payout</p></div>
          ${accountingGoalFilterId ? '<button type="button" class="text-link" data-accounting-goal-history="">Show all goals</button>' : `<span class="text-link">${goalEntries.length} entries</span>`}
        </div>
        <div class="table-wrap"><table class="accounting-table"><thead><tr><th>DATE</th><th>GOAL</th><th>ENTRY TYPE</th><th>METHOD</th><th>NOTES &amp; BREAKDOWN</th><th>AMOUNT</th><th>ACTIONS</th></tr></thead><tbody>${entryRows || '<tr><td colspan="7" class="table-empty">No goal entries recorded in this period.</td></tr>'}</tbody></table></div>
      </section>`;
  } else if (accountingView === 'monthly') {
    const monthlyRows = buildMonthlyAccountingHistory();
    const maxVolume = Math.max(1, ...monthlyRows.map((m) => Math.max(m.collected, m.totalExpenses + Math.max(0, m.goalContrib) + m.supplierPaid)));
    const comparisonHtml = monthlyRows.map((m) => {
      const outflow = fromCents(toCents(m.paidExpenses) + toCents(m.supplierPaid) + Math.max(0, toCents(m.goalContrib)));
      const inWidth = Math.round(m.collected / maxVolume * 100);
      const outWidth = Math.round(outflow / maxVolume * 100);
      return `<div class="period-chart-item">
        <span class="period-chart-label">${safe(formatMonthLabel(m.monthKey))}</span>
        <div class="period-series"><span>Collected</span><div class="period-track"><i class="collected-bar" style="width:${inWidth}%"></i></div><strong>${moneyPrecise(m.collected)}</strong></div>
        <div class="period-series"><span>Outflows</span><div class="period-track"><i class="billed-bar" style="width:${outWidth}%"></i></div><strong>${moneyPrecise(outflow)}</strong></div>
      </div>`;
    }).join('');
    const tableRows = monthlyRows.map((m) => `<tr>
      <td><span class="table-primary">${safe(m.label)}</span></td>
      <td>${moneyPrecise(m.billed)}</td>
      <td class="amount-inflow">${moneyPrecise(m.collected)}<div class="table-sub">${m.collectionRate}% collected</div></td>
      <td class="amount-outflow">${moneyPrecise(m.totalExpenses)}<div class="table-sub">${moneyPrecise(m.pendingExpenses)} pending</div></td>
      <td>${moneyPrecise(m.goalContrib)}</td>
      <td>${moneyPrecise(m.supplierPaid)}</td>
      <td class="${m.netAfterGoals >= 0 ? 'amount-inflow' : 'amount-outflow'}">${m.netAfterGoals >= 0 ? '+' : '−'}${moneyPrecise(Math.abs(m.netAfterGoals))}</td>
      <td><button type="button" class="button button-small" data-accounting-inspect-month="${safe(m.monthKey)}">Inspect month →</button></td>
    </tr>`).join('');
    content = `<section class="panel" style="margin-bottom:15px;">
        <div class="panel-header"><div><h2>Monthly collections vs. outflows</h2><p>Compare patient cash received against operational expenses, supplier bills, and goal transfers</p></div><button type="button" class="button button-small" data-action="export-monthly-accounting">↓ Export monthly CSV</button></div>
        <div class="period-chart-legend"><span><i class="legend-collected"></i>Patient collections</span><span><i class="legend-billed"></i>Paid expenses, suppliers &amp; goals</span></div>
        <div class="period-chart-list">${comparisonHtml}</div>
      </section>
      <section class="panel">
        <div class="panel-header"><div><h2>Month-by-month accounting history</h2><p>Click any month to inspect its detailed P&amp;L, expenses, and activity log</p></div><span class="text-link">${monthlyRows.length} months</span></div>
        <div class="table-wrap"><table class="accounting-table"><thead><tr><th>MONTH</th><th>BILLED</th><th>COLLECTED</th><th>EXPENSES</th><th>GOALS</th><th>SUPPLIERS</th><th>NET SURPLUS</th><th>ACTION</th></tr></thead><tbody>${tableRows}</tbody></table></div>
      </section>`;
  } else {
    const ledger = buildAccountingLedger(accountingMonth, accountingLedgerType, accountingSearch);
    const ledgerTypes = ['All activity', 'Patient collection', 'Payment reversal', 'Operational expense', 'Goal contribution', 'Goal withdrawal', 'Supplier payment', 'Audit log'];
    const rows = ledger.map((entry) => {
      const impactText = entry.impactCents === 0
        ? '—'
        : `${entry.impactCents > 0 ? '+' : '−'}${moneyPrecise(Math.abs(fromCents(entry.impactCents)))}`;
      const impactClass = entry.impactCents > 0 ? 'amount-inflow' : entry.impactCents < 0 ? 'amount-outflow' : '';
      return `<tr>
        <td>${safe(formatDate(entry.date, { month: 'short', day: 'numeric', year: 'numeric' }))}<div class="table-sub">${safe(entry.month)}</div></td>
        <td><span class="table-primary">${safe(entry.type)}</span></td>
        <td>${safe(entry.category)}</td>
        <td>${safe(entry.description)}<div class="table-sub">Recorded by ${safe(entry.actor)}</div></td>
        <td class="${impactClass}">${impactText}</td>
        <td>${statusBadge(entry.status)}</td>
      </tr>`;
    }).join('');
    content = `<div class="toolbar">
        <label class="search-box"><span aria-hidden="true">⌕</span><input id="accounting-search" type="search" aria-label="Search accounting history" placeholder="Search month, patient, operator, expense or audit note…" value="${safe(accountingSearch)}"></label>
        <select class="select-control" id="accounting-ledger-type" aria-label="Filter activity type">
          ${ledgerTypes.map((t) => `<option ${accountingLedgerType === t ? 'selected' : ''}>${safe(t)}</option>`).join('')}
        </select>
        <button type="button" class="button button-small" data-action="export-accounting-ledger">↓ Export ledger</button>
      </div>
      <div class="table-wrap"><table class="accounting-table"><thead><tr><th>DATE &amp; MONTH</th><th>TYPE</th><th>CATEGORY / SOURCE</th><th>DETAILS &amp; OPERATOR</th><th>IMPACT</th><th>STATUS</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="table-empty">No accounting events match these filters.</td></tr>'}</tbody></table></div>`;
  }

  const headerButtons = [
    `<button class="button" data-action="print-accounting">⎙ Print P&amp;L</button>`,
    owner ? `<button class="button" data-action="edit-accounting-settings">Balances &amp; rates</button>` : '',
    owner ? `<button class="button" data-action="add-goal">＋ Set goal / target</button>` : '',
    writable ? `<button class="button button-primary" data-action="add-expense">＋ Add expense</button>` : ''
  ].filter(Boolean).join('');

  return `${pageHeading('PRACTICE FINANCES', 'Accounting & expenses', 'Track patient billing collections, category budgets, recurring expenses, cash vs. bank reconciliation, and financial goals.', headerButtons)}
    ${roleBanner}
    ${dueAlertStrip}
    ${monthControls}
    ${kpiCards}
    ${tabs}
    ${content}
    <p class="demo-warning">Synced with practice database and local browser backup. Every change is attributed to the active operator (${safe(operator.name)} · ${safe(operator.role)}).</p>`;
}

function documentsPage() {
  const logs = [...(data.electronicDocs || [])]
    .sort((a, b) => String(b.timestamp || b.date || '').localeCompare(String(a.timestamp || a.date || '')));
  const q = docLogSearch.trim().toLowerCase();
  const filtered = logs.filter((entry) => {
    if (docLogFilterType !== 'All' && entry.docType !== docLogFilterType) return false;
    if (docLogFilterChannel !== 'All' && entry.channel !== docLogFilterChannel) return false;
    if (!q) return true;
    return [entry.patientName, entry.docCode, entry.title, entry.recipient, entry.signedBy, entry.actorName, entry.summary]
      .some((val) => String(val || '').toLowerCase().includes(q));
  });
  const signedRxCount = data.prescriptions.filter((p) => p.signedBy && p.stamped).length;
  const emailShares = logs.filter((d) => d.channel === 'Email').length;
  const whatsappShares = logs.filter((d) => d.channel === 'WhatsApp').length;
  const rows = filtered.map((entry) => {
    const canOpenRecord = (entry.docType === 'Prescription' && data.prescriptions.some((p) => p.id === entry.recordId)) ||
      (entry.docType === 'Invoice' && data.invoices.some((i) => i.id === entry.recordId)) ||
      (entry.docType === 'Receipt' && data.payments.some((p) => p.id === entry.recordId));
    return `<tr>
      <td><span class="table-primary">${safe(formatDate(entry.date || dateKey(today), { month: 'short', day: 'numeric', year: 'numeric' }))}</span><div class="table-sub">${safe(entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')}</div></td>
      <td>${entry.patientId && patientById(entry.patientId) ? `<button type="button" class="table-action patient-row-link" data-open-chart="${safe(entry.patientId)}" data-open-chart-tab="documents">${safe(entry.patientName || patientById(entry.patientId)?.name || 'Patient')}</button>` : `<span class="table-primary">${safe(entry.patientName || 'Patient')}</span>`}</td>
      <td><span class="table-primary">${safe(entry.docType)} · ${safe(entry.docCode || entry.recordId)}</span><div class="table-sub">${safe(entry.title || entry.summary || '')}</div></td>
      <td><span class="table-primary">${safe(entry.channel)}</span><div class="table-sub">${safe(entry.recipient || entry.actorName || '')}</div></td>
      <td>${entry.signedBy ? `<span class="table-primary">${safe(entry.signedBy)}</span>` : '<span class="table-sub">Unsigned</span>'}<div class="table-sub">${entry.stamped ? 'Clinic stamp applied' : 'No stamp'}</div></td>
      <td>${statusBadge(entry.status || 'Logged')}</td>
      <td><div class="table-actions">
        ${canOpenRecord ? `<button type="button" class="table-action" data-open-edoc-record="${safe(entry.recordId)}" data-doc-type="${safe(entry.docType)}">Preview / Share</button>` : ''}
        ${entry.patientId && patientById(entry.patientId) ? `<button type="button" class="table-action" data-open-chart="${safe(entry.patientId)}" data-open-chart-tab="documents">Patient file</button>` : ''}
      </div></td>
    </tr>`;
  }).join('');
  return `${pageHeading('ELECTRONIC DOCUMENTS & AUDIT', 'Electronic docs', 'Track signed & stamped prescriptions, electronic patient invoices, payment receipts, and Email/WhatsApp deliveries.', '<button class="button" data-page="prescriptions">Prescriptions →</button><button class="button button-primary" data-page="billing">Billing &amp; receipts →</button>')}
    <div class="metrics-grid">
      <article class="metric-card"><div class="metric-top">Signed prescriptions<span class="metric-icon green">℞</span></div><div class="metric-value">${signedRxCount}</div><div class="metric-foot">of ${data.prescriptions.length} medication records</div></article>
      <article class="metric-card"><div class="metric-top">Email shares<span class="metric-icon blue">✉</span></div><div class="metric-value">${emailShares}</div><div class="metric-foot">Prescriptions, invoices &amp; receipts emailed</div></article>
      <article class="metric-card"><div class="metric-top">WhatsApp shares<span class="metric-icon green">↗</span></div><div class="metric-value">${whatsappShares}</div><div class="metric-foot">Shared via patient WhatsApp</div></article>
      <article class="metric-card"><div class="metric-top">Total log events<span class="metric-icon yellow">▤</span></div><div class="metric-value">${logs.length}</div><div class="metric-foot">Signed, printed &amp; forwarded docs</div></article>
    </div>
    <div class="toolbar">
      <label class="search-box"><span aria-hidden="true">⌕</span><input id="doc-log-search" type="search" aria-label="Search electronic documents" placeholder="Search patient, Rx/invoice ID, recipient or medication…" value="${safe(docLogSearch)}"></label>
      <select class="select-control" id="doc-log-type-filter" aria-label="Filter by document type">
        ${['All', 'Prescription', 'Invoice', 'Receipt'].map((val) => `<option value="${val}" ${docLogFilterType === val ? 'selected' : ''}>${val === 'All' ? 'All document types' : val}</option>`).join('')}
      </select>
      <select class="select-control" id="doc-log-channel-filter" aria-label="Filter by delivery channel">
        ${['All', 'Signed & stamped', 'Email', 'WhatsApp', 'Print / PDF'].map((val) => `<option value="${val}" ${docLogFilterChannel === val ? 'selected' : ''}>${val === 'All' ? 'All channels' : val}</option>`).join('')}
      </select>
    </div>
    <div class="table-wrap"><table><thead><tr><th>DATE &amp; TIME</th><th>PATIENT</th><th>DOCUMENT</th><th>CHANNEL &amp; RECIPIENT</th><th>SIGNATURE &amp; STAMP</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="table-empty">No electronic document activity recorded yet. Sign a prescription or share an invoice/receipt via Email or WhatsApp to start logging.</td></tr>'}</tbody></table></div>`;
}

function initSignaturePadCanvas(canvasId = 'profile-signature-pad') {
  const canvas = document.getElementById(canvasId);
  if (!canvas || canvas.dataset.padBound === '1') return;
  canvas.dataset.padBound = '1';
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(280, Math.round(rect.width || 460));
  const height = Math.max(120, Math.round(rect.height || 130));
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.scale(dpr, dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#1d2d63';
  ctx.lineWidth = 2.4;

  let drawing = false;
  let lastPoint = null;
  const pointFromEvent = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (width / Math.max(1, r.width)),
      y: (e.clientY - r.top) * (height / Math.max(1, r.height))
    };
  };
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    drawing = true;
    canvas.setPointerCapture?.(e.pointerId);
    lastPoint = pointFromEvent(e);
    ctx.beginPath();
    ctx.moveTo(lastPoint.x, lastPoint.y);
    ctx.lineTo(lastPoint.x + 0.01, lastPoint.y + 0.01);
    ctx.stroke();
    canvas.dataset.dirty = '1';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const nextPoint = pointFromEvent(e);
    ctx.beginPath();
    ctx.moveTo(lastPoint.x, lastPoint.y);
    ctx.lineTo(nextPoint.x, nextPoint.y);
    ctx.stroke();
    lastPoint = nextPoint;
    canvas.dataset.dirty = '1';
  });
  const stop = () => {
    drawing = false;
    lastPoint = null;
  };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
}

function profilePage() {
  const photo = profilePhotoDraft === null ? profile.photo : profilePhotoDraft;
  const photoPreview = photo
    ? `<img src="${safe(photo)}" alt="">`
    : safe(profileInitials(profile.name));
  const settings = stampSettings();
  const savedSig = providerSignature(PRIMARY_PROVIDER);
  return `${pageHeading('ACCOUNT', 'Profile', 'Update the practice owner’s contact details, digital signature, and clinic stamp.', '<button class="button button-primary" type="submit" form="profile-form" data-profile-save>Save changes</button>')}
    <div class="chart-tabs profile-tabs" role="tablist" aria-label="Profile sections">
      <button type="button" role="tab" id="profile-tab-personal" class="chart-tab ${profileTab === 'personal' ? 'active' : ''}" data-profile-tab="personal" aria-controls="profile-panel-personal" aria-selected="${profileTab === 'personal'}" tabindex="${profileTab === 'personal' ? '0' : '-1'}">Personal details</button>
      <button type="button" role="tab" id="profile-tab-stamp" class="chart-tab ${profileTab === 'stamp' ? 'active' : ''}" data-profile-tab="stamp" aria-controls="profile-panel-stamp" aria-selected="${profileTab === 'stamp'}" tabindex="${profileTab === 'stamp' ? '0' : '-1'}">Electronic signature &amp; official clinic stamp</button>
    </div>
    <section class="profile-tab-panel" id="profile-panel-personal" role="tabpanel" aria-labelledby="profile-tab-personal" data-profile-tab-panel="personal" tabindex="0" ${profileTab === 'personal' ? '' : 'hidden'}>
      <div class="account-page-grid">
      <form class="panel profile-editor-panel" id="profile-form">
        <div class="panel-header"><div><h2>Personal details</h2><p>Shown in your account menu and profile.</p></div></div>
        <div class="profile-editor">
          <div class="profile-photo-column">
            <div class="profile-photo-avatar" id="profile-image-preview" aria-label="Profile picture preview">${photoPreview}</div>
            <label class="button button-quiet profile-photo-upload" for="profile-image-input">Choose photo</label>
            <input id="profile-image-input" type="file" accept="image/jpeg,image/png,image/webp" hidden>
            <button class="text-link profile-photo-remove" type="button" data-action="remove-profile-photo" ${photo ? '' : 'hidden'}>Remove photo</button>
            <p class="field-help">JPG, PNG, or WebP. Images are resized before saving.</p>
          </div>
          <div class="profile-fields">
            <label class="field"><span>Full name</span><input name="name" type="text" value="${safe(profile.name)}" maxlength="100" autocomplete="name" required></label>
            <label class="field"><span>Email address</span><input name="email" type="email" value="${safe(profile.email)}" maxlength="254" autocomplete="email" required></label>
            <label class="field"><span>Phone number</span><input name="phone" type="tel" value="${safe(profile.phone)}" maxlength="30" autocomplete="tel"></label>
          </div>
        </div>
        <p class="profile-storage-note">Profile changes are saved in this browser.</p>
      </form>
      <aside class="panel account-info-panel">
        <div class="panel-header"><div><h2>Clinic details</h2><p>MEBA Dental Clinic practice workspace.</p></div></div>
        <div class="account-info-row"><span>Role</span><strong>Practice owner</strong></div>
        <div class="account-info-row"><span>Practice</span><strong>${safe(settings.clinicName)}</strong></div>
        <div class="account-info-row"><span>Location</span><strong>${safe(settings.clinicAddress)}</strong></div>
        <div class="account-info-row"><span>Phone</span><strong>${safe(settings.clinicPhone)}</strong></div>
        <p class="profile-storage-note">Signature &amp; official clinic stamp below sync with prescriptions, invoices, and receipts.</p>
      </aside>
    </div>
    </section>
    <section class="profile-tab-panel" id="profile-panel-stamp" role="tabpanel" aria-labelledby="profile-tab-stamp" data-profile-tab-panel="stamp" tabindex="0" ${profileTab === 'stamp' ? '' : 'hidden'}>
      <form class="panel" id="stamp-settings-form">
      <div class="panel-header">
        <div><h2>Electronic signature &amp; official clinic stamp</h2><p>Used automatically when signing prescriptions and issuing stamped patient invoices &amp; receipts.</p></div>
        <button class="button button-primary button-small" type="submit">Save stamp &amp; signature settings</button>
      </div>
      <div class="stamp-settings-grid">
        <div class="form-grid">
          <div class="field"><label for="stamp-clinicName">Clinic letterhead name</label><input id="stamp-clinicName" name="clinicName" type="text" value="${safe(settings.clinicName)}" required></div>
          <div class="field"><label for="stamp-clinicRegNo">Clinic registration / code</label><input id="stamp-clinicRegNo" name="clinicRegNo" type="text" value="${safe(settings.clinicRegNo)}" placeholder="e.g. MEBA-JOWAI-DC"></div>
          <div class="field full"><label for="stamp-clinicAddress">Clinic address</label><input id="stamp-clinicAddress" name="clinicAddress" type="text" value="${safe(settings.clinicAddress)}" required></div>
          <div class="field"><label for="stamp-clinicPhone">Clinic phone</label><input id="stamp-clinicPhone" name="clinicPhone" type="tel" value="${safe(settings.clinicPhone)}"></div>
          <div class="field"><label for="stamp-clinicEmail">Reply-to email</label><input id="stamp-clinicEmail" name="clinicEmail" type="email" value="${safe(settings.clinicEmail)}"></div>
          <div class="field"><label for="stamp-prescriberTitle">Doctor qualification / title</label><input id="stamp-prescriberTitle" name="prescriberTitle" type="text" value="${safe(settings.prescriberTitle)}" placeholder="e.g. MDS · Prosthetic Dentistry"></div>
          <div class="field"><label for="stamp-prescriberRegNo">Dental council reg. no.</label><input id="stamp-prescriberRegNo" name="prescriberRegNo" type="text" value="${safe(settings.prescriberRegNo)}" placeholder="Optional state council reg no."></div>
          <div class="field"><label for="stamp-title">Stamp top label</label><input id="stamp-title" name="stampTitle" type="text" value="${safe(settings.stampTitle)}"></div>
          <div class="field"><label for="stamp-subtitle">Stamp bottom label</label><input id="stamp-subtitle" name="stampSubtitle" type="text" value="${safe(settings.stampSubtitle)}"></div>
          <div class="field"><label for="stamp-color">Stamp ink color</label><input id="stamp-color" name="stampColor" type="color" value="${safe(settings.stampColor || '#233368')}"></div>
          <div class="field">
            <label for="clinic-stamp-image-input">Custom stamp image (optional PNG)</label>
            <input id="clinic-stamp-image-input" type="file" accept="image/png,image/jpeg,image/webp">
          </div>
          <div class="field full signature-pad-wrap">
            <label>Draw clinician signature (${safe(PRIMARY_PROVIDER)})</label>
            <canvas id="profile-signature-pad" class="signature-pad-canvas" aria-label="Draw clinician signature"></canvas>
            <div class="signature-pad-controls">
              <button type="button" class="button button-small button-primary" data-action="save-signature-pad">Save drawn signature</button>
              <button type="button" class="button button-small" data-action="clear-signature-pad">Clear pad</button>
              <label class="button button-small button-quiet" for="signature-upload-input">Upload signature image</label>
              <input id="signature-upload-input" type="file" accept="image/png,image/jpeg,image/webp" hidden>
              ${savedSig ? '<button type="button" class="table-action destructive-link" data-action="clear-saved-signature">Remove saved signature</button>' : ''}
              ${settings.stampImage ? '<button type="button" class="table-action" data-action="reset-stamp-image">Use vector clinic seal</button>' : ''}
            </div>
          </div>
        </div>
        <aside class="stamp-preview-card">
          <strong>Live stamp &amp; signature preview</strong>
          ${clinicStampMarkup({ centerLabel: 'SIGNED Rx' })}
          <div class="signature-preview-frame">
            ${savedSig ? `<img class="edoc-signature-img" src="${safe(savedSig)}" alt="Saved signature">` : `<span class="edoc-signature-script">${safe(PRIMARY_PROVIDER)}</span>`}
          </div>
          <small class="table-sub">${savedSig ? 'Saved drawn/uploaded signature active' : 'Using clinician script signature until you draw or upload one'}</small>
        </aside>
      </div>
    </form>
    </section>`;
}

function settingsPage() {
  return `${pageHeading('PREFERENCES', 'Settings', 'Manage your local notifications and practice account preferences.', '<button class="button button-primary" type="submit" form="settings-form">Save preferences</button>')}
    <div class="settings-page-grid">
      <form class="panel settings-panel" id="settings-form">
        <div class="panel-header"><div><h2>Notifications</h2><p>Preferences are saved in this browser.</p></div></div>
        <label class="settings-row">
          <span><strong>Billing reminders</strong><small>Show the payment reminder bell in the app header.</small></span>
          <input type="checkbox" name="billingReminders" ${preferences.billingReminders ? 'checked' : ''}>
        </label>
        <label class="settings-row">
          <span><strong>Appointment reminders</strong><small>Track appointment reminder preferences for front-desk follow-ups.</small></span>
          <input type="checkbox" name="appointmentReminders" ${preferences.appointmentReminders ? 'checked' : ''}>
        </label>
        <label class="settings-row">
          <span><strong>Weekly practice summary</strong><small>Show weekly clinic performance summaries in the dashboard.</small></span>
          <input type="checkbox" name="weeklySummary" ${preferences.weeklySummary ? 'checked' : ''}>
        </label>
      </form>
      <section class="panel settings-panel security-panel">
        <div class="panel-header"><div><h2>Clinic account</h2><p>Primary practice contact and access controls.</p></div></div>
        <div class="settings-row security-email-row">
          <span><strong>Contact email</strong><small>${safe(profile.email || 'meba9893@gmail.com')}</small></span>
          <button class="button button-quiet" type="button" data-page="profile">Edit profile</button>
        </div>
        <div class="settings-row">
          <span><strong>Signature &amp; clinic stamp</strong><small>Configure doctor signature and stamp seal for prescriptions &amp; receipts.</small></span>
          <button class="button button-quiet" type="button" data-page="profile">Configure stamp</button>
        </div>
        <div class="settings-row">
          <span><strong>Team access</strong><small>Manage staff operators and role permissions.</small></span>
          <button class="button button-quiet" type="button" data-page="team">Manage team</button>
        </div>
        <p class="profile-storage-note">MEBA Dental Clinic · Golden Flower Building, Jowai, Meghalaya 793150.</p>
      </section>
    </div>
    <section class="panel settings-panel schedule-migration-panel">
      <div class="panel-header"><div><h2>Shared schedule &amp; device backups</h2><p data-schedule-sync-message>${safe(scheduleSyncMessage)}</p></div></div>
      <p class="table-sub">Shared fields: patient name, phone, email, appointment date/time, status, provider, and duration. Clinical notes, charts, prescriptions, imaging, procedure details, home addresses, and access notes are not included.</p>
      <div class="table-actions">
        <button class="button" type="button" data-action="export-local-schedule">Download this browser's backup</button>
        <button class="button" type="button" data-action="export-shared-schedule" ${sharedClinicScheduleState ? '' : 'disabled'}>Download shared schedule</button>
        ${scheduleSyncStatus === 'stale' ? '<button class="button" type="button" data-action="refresh-shared-schedule">Refresh shared schedule</button>' : ''}
      </div>
      ${scheduleSyncConflictCount > 0 && staffAccountsLoaded && isPracticeOwner() ? `<div class="table-actions">
        <button class="button" type="button" data-action="resolve-schedule-conflicts" data-choice="local">Use this browser's values</button>
        <button class="button" type="button" data-action="resolve-schedule-conflicts" data-choice="shared">Keep shared values</button>
      </div>` : ''}
      <label class="settings-row" for="clinic-schedule-backup-files">
        <span><strong>Backups from other devices</strong><small>Select reviewed MEBA schedule JSON backups. This browser's current schedule is included automatically.</small></span>
        <input id="clinic-schedule-backup-files" type="file" accept=".json,application/json" multiple>
      </label>
      <div class="table-actions">
        <button class="button button-primary" type="button" data-action="import-schedule-backups" ${staffAccountsLoaded && isPracticeOwner() ? '' : 'disabled'}>Review &amp; import backups</button>
      </div>
      <small class="table-sub">Only a Practice owner can import. Import adds records and never deletes existing server records. Possible duplicate contacts or appointments require explicit review before import.</small>
    </section>`;
}

const pages = { overview: overviewPage, appointments: appointmentsPage, enquiries: enquiriesPage, patients: patientsPage, chart: patientChartPage, treatments: treatmentsPage, prescriptions: prescriptionsPage, billing: billingPage, 'billing-patient': billingPatientPage, accounting: accountingPage, inventory: inventoryPage, 'inventory-item': inventoryItemPage, documents: documentsPage, reports: reportsPage, 'whatsapp-inbox': whatsappInboxPage, team: teamPage, profile: profilePage, settings: settingsPage };
function updateAccountSummary() {
  const operator = activeOperator();
  const name = document.querySelector('[data-account-name]');
  const email = document.querySelector('[data-account-email]');
  const roleEl = document.querySelector('[data-account-role]');
  if (name) name.textContent = operator.name;
  if (email) email.textContent = operator.email;
  if (roleEl) roleEl.textContent = operator.role;
  document.querySelectorAll('[data-account-avatar]').forEach((avatar) => {
    avatar.replaceChildren();
    avatar.textContent = profileInitials(operator.name);
  });
}

function renderProfileImagePreview() {
  const preview = document.getElementById('profile-image-preview');
  if (!preview) return;
  const photo = profilePhotoDraft === null ? profile.photo : profilePhotoDraft;
  preview.replaceChildren();
  if (photo) {
    const image = new Image();
    image.alt = '';
    image.src = photo;
    preview.append(image);
  } else {
    preview.textContent = profileInitials(document.querySelector('#profile-form [name="name"]')?.value || profile.name);
  }
  const removeButton = document.querySelector('[data-action="remove-profile-photo"]');
  if (removeButton) removeButton.hidden = !photo;
}

function render() {
  const inboxAllowed = canAccessWhatsAppInbox();
  document.querySelectorAll('[data-page="whatsapp-inbox"]').forEach((item) => { item.hidden = !inboxAllowed; });
  if (!inboxAllowed && activePage === 'whatsapp-inbox') activePage = 'overview';
  document.getElementById('page-content').innerHTML = pages[activePage]();
  if (activePage === 'whatsapp-inbox') syncWhatsAppTemplateFields();
  updateAccountSummary();
  const billingReminder = document.querySelector('.billing-notification');
  if (billingReminder) billingReminder.hidden = !preferences.billingReminders;
  document.getElementById('nav-appointment-count').textContent = data.appointments.filter((item) => item.date === dateKey(today) && item.status !== 'Cancelled' && item.status !== 'Postponed').length;
  const enquiryBadge = document.getElementById('nav-enquiry-count');
  if (enquiryBadge) {
    enquiryBadge.textContent = String(websiteEnquiries.filter((item) => item.status === 'New').length);
  }
  document.getElementById('nav-prescription-count').textContent = data.prescriptions.filter((item) => (item.status || 'Draft') === 'Draft').length;
  const docsBadge = document.getElementById('nav-docs-count');
  if (docsBadge) docsBadge.textContent = String((data.electronicDocs || []).length);
  document.getElementById('topbar-date').textContent = formatDate(dateKey(today), { weekday: 'short', month: 'short', day: 'numeric' });
  renderBillingNotifications();
  document.querySelectorAll('.nav-item').forEach((item) => {
    const active = item.dataset.page === activePage ||
      (activePage === 'inventory-item' && item.dataset.page === 'inventory') ||
      (activePage === 'billing-patient' && item.dataset.page === 'billing');
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  const tabMore = document.getElementById('tab-more');
  if (tabMore) {
    const primary = new Set(['overview', 'appointments', 'enquiries', 'patients', 'billing', 'billing-patient']);
    const secondary = !primary.has(activePage);
    tabMore.classList.toggle('active', secondary);
  }
  if (renderedPage !== activePage) {
    filtersOpen = false;
    renderedPage = activePage;
  }
  polishResponsive();
  if (activePage === 'profile') {
    const personalSaveButton = document.querySelector('[data-profile-save]');
    if (personalSaveButton) personalSaveButton.hidden = profileTab !== 'personal';
    if (profileTab === 'stamp') initSignaturePadCanvas('profile-signature-pad');
  }
}

function dueInvoices() {
  const currentDate = dateKey(today);
  return data.invoices
    .filter((invoice) => invoiceBalanceCents(invoice) > 0 &&
      (reminderFilter === 'overdue' ? invoiceDueDate(invoice) < currentDate
        : reminderFilter === 'today' ? invoiceDueDate(invoice) === currentDate
          : reminderFilter === 'upcoming' ? invoiceDueDate(invoice) > currentDate && invoiceDueDate(invoice) <= addDateDays(currentDate, 7)
            : invoiceDueDate(invoice) <= currentDate))
    .sort((a, b) => invoiceDueDate(a).localeCompare(invoiceDueDate(b)) || a.id.localeCompare(b.id));
}

function renderBillingNotifications() {
  const toggle = document.querySelector('[data-billing-notifications]');
  const count = document.getElementById('billing-notification-count');
  const panel = document.getElementById('billing-notification-panel');
  const invoices = dueInvoices();
  const urgentCount = data.invoices.filter((invoice) => invoiceBalanceCents(invoice) > 0 && invoiceDueDate(invoice) <= dateKey(today)).length;
  toggle.setAttribute('aria-label', `${urgentCount} patient payment reminder${urgentCount === 1 ? '' : 's'}`);
  count.textContent = String(urgentCount);
  count.hidden = urgentCount === 0;
  panel.innerHTML = `<div class="billing-notification-heading"><strong>Payment reminders</strong><span>${urgentCount} due now</span></div>
    <div class="billing-reminder-filters" role="tablist" aria-label="Filter payment reminders">
      ${[['due', 'Due / overdue'], ['today', 'Due today'], ['overdue', 'Overdue'], ['upcoming', 'Next 7 days']].map(([value, label]) => `<button type="button" class="billing-reminder-filter ${reminderFilter === value ? 'active' : ''}" data-reminder-filter="${value}">${label}</button>`).join('')}
    </div>
    ${!invoices.length ? `<p class="billing-notification-empty">${reminderFilter === 'upcoming' ? 'No balances are due in the next 7 days.' : 'No unpaid balances in this reminder list.'}</p>` : `<div class="billing-notification-list">${invoices.map((invoice) => {
      const dueDate = invoiceDueDate(invoice);
      const label = dueDate === dateKey(today) ? 'Due today'
        : dueDate < dateKey(today) ? `Overdue · due ${formatDate(dueDate, { month: 'short', day: 'numeric', year: 'numeric' })}`
          : `Due ${formatDate(dueDate, { month: 'short', day: 'numeric', year: 'numeric' })}`;
      const latestFollowup = (data.communications || []).find((item) => item.invoiceId === invoice.id);
      return `<div class="billing-notification-item">
        <button type="button" class="billing-notification-open" data-billing-notification-invoice="${safe(invoice.id)}">
          <span class="billing-notification-copy"><strong>${safe(invoicePatientName(invoice))}</strong><small>${safe(invoice.service)}</small><small>${safe(label)}${latestFollowup ? ` · Contacted ${safe(formatDate(latestFollowup.date, { month: 'short', day: 'numeric' }))}` : ''}</small></span>
          <strong class="billing-notification-balance">${moneyPrecise(invoiceBalance(invoice))}</strong>
        </button>
        <button type="button" class="billing-notification-followup" data-billing-followup="${safe(invoice.id)}">Log follow-up</button>
      </div>`;
    }).join('')}</div>`}`;
}

function nextInvoiceId() {
  const base = `INV-${Date.now().toString().slice(-6)}`;
  let candidate = base;
  let suffix = 2;
  while (data.invoices.some((invoice) => invoice.id === candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function invoiceLineMarkup(item, index) {
  return `<div class="invoice-line-row" data-invoice-line-index="${index}">
    ${field(`lineDescription-${index}`, 'Procedure / item', 'text', { full: true, value: item.description, placeholder: 'e.g. Dental implant, root canal, scaling' })}
    ${field(`lineQuantity-${index}`, 'Qty', 'number', { min: '1', step: '1', value: item.quantity || 1 })}
    ${field(`lineUnitPrice-${index}`, 'Unit fee (₹)', 'number', { min: '0', step: '0.01', value: item.unitPrice ?? 0 })}
    <button class="table-action destructive-link invoice-line-remove" type="button" data-remove-invoice-line="${index}" ${index === 0 ? 'disabled' : ''}>Remove item</button>
  </div>`;
}

function invoiceLineEditorMarkup(items, totals = {}) {
  return `<section class="invoice-line-editor full">
    <div class="invoice-line-editor-heading"><strong>Invoice items</strong><button class="table-action" type="button" data-add-invoice-line>Add item</button></div>
    <div id="invoice-line-list">${items.map((item, index) => invoiceLineMarkup(item, index)).join('')}</div>
    <input type="hidden" name="lineCount" value="${items.length}">
    ${field('tax', 'Tax / fees (₹)', 'number', { min: '0', step: '0.01', value: totals.tax || 0 })}
    ${field('discount', 'Discount (₹)', 'number', { min: '0', step: '0.01', value: totals.discount || 0 })}
    ${field('insuranceEstimate', 'Insurance / third-party coverage (₹)', 'number', { min: '0', step: '0.01', value: totals.insuranceEstimate || 0 })}
    <p class="field-help full">Patient responsibility equals item subtotal + tax − discount − coverage estimate.</p>
    <div class="invoice-total-preview full" aria-live="polite"></div>
  </section>`;
}

function collectInvoiceLines() {
  return Array.from(formFields.querySelectorAll('.invoice-line-row')).map((row, index) => ({
    description: row.querySelector(`[name="lineDescription-${index}"]`)?.value.trim() || '',
    quantity: Number(row.querySelector(`[name="lineQuantity-${index}"]`)?.value),
    unitPrice: Number(row.querySelector(`[name="lineUnitPrice-${index}"]`)?.value)
  }));
}

function calculateInvoiceTotals(lines, taxValue, discountValue, insuranceValue) {
  const subtotalCents = lines.reduce((sum, item) => {
    const quantity = Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 0;
    return sum + quantity * toCents(item.unitPrice);
  }, 0);
  const taxCents = toCents(taxValue || 0);
  const discountCents = toCents(discountValue || 0);
  const insuranceCents = toCents(insuranceValue || 0);
  return { lines, subtotalCents, taxCents, discountCents, insuranceCents, totalCents: subtotalCents + taxCents - discountCents - insuranceCents };
}

function invoiceDraftTotals() {
  return calculateInvoiceTotals(
    collectInvoiceLines(),
    formFields.querySelector('[name="tax"]')?.value || 0,
    formFields.querySelector('[name="discount"]')?.value || 0,
    formFields.querySelector('[name="insuranceEstimate"]')?.value || 0
  );
}

function updateInvoiceDraftPreview() {
  const preview = formFields.querySelector('.invoice-total-preview');
  if (!preview) return;
  const totals = invoiceDraftTotals();
  preview.innerHTML = `<span>Subtotal <strong>${moneyPrecise(fromCents(totals.subtotalCents))}</strong></span>
    <span>Tax / fees <strong>${moneyPrecise(fromCents(totals.taxCents))}</strong></span>
    <span>Discount <strong>−${moneyPrecise(fromCents(totals.discountCents))}</strong></span>
    <span>Insurance estimate <strong>−${moneyPrecise(fromCents(totals.insuranceCents))}</strong></span>
    <span class="invoice-patient-total">Patient responsibility <strong>${moneyPrecise(fromCents(Math.max(0, totals.totalCents)))}</strong></span>`;
}

function resetInvoiceLineEditor(items) {
  document.getElementById('invoice-line-list').innerHTML = items.map((item, index) => invoiceLineMarkup(item, index)).join('');
  formFields.querySelector('[name="lineCount"]').value = String(items.length);
  formFields.querySelectorAll('[data-remove-invoice-line]').forEach((button, index) => {
    button.disabled = items.length <= 1;
    button.dataset.removeInvoiceLine = String(index);
  });
  updateInvoiceDraftPreview();
}

function printBillingDocument(invoice, payment = null) {
  const payload = buildBillingDocPayload(invoice, payment);
  const printSheet = document.getElementById('billing-print-document') || document.createElement('article');
  printSheet.id = 'billing-print-document';
  printSheet.className = 'billing-print-document';
  printSheet.innerHTML = payload.sheetHtml;
  if (!printSheet.isConnected) document.body.append(printSheet);
  recordElectronicDocLog({
    patientId: payload.patientId,
    patientName: payload.patientName,
    docType: payload.docType,
    recordId: payload.recordId,
    docCode: payload.docCode,
    title: payload.title,
    channel: 'Print / PDF',
    recipient: payload.patientName,
    status: 'Printed / PDF',
    signedBy: payload.signedBy,
    stamped: true,
    summary: payload.summary
  });
  window.print();
}

function printPatientStatement(patientId) {
  const patient = patientById(patientId);
  if (!patient) return showToast('This patient could not be found.');
  const invoices = data.invoices.filter((invoice) => invoice.patientId === patient.id);
  const printSheet = document.getElementById('billing-print-document') || document.createElement('article');
  printSheet.id = 'billing-print-document';
  printSheet.className = 'billing-print-document';
  printSheet.innerHTML = `<header><h1>MEBA Dental Clinic</h1><p>Patient account statement</p></header>
    <section class="print-patient"><strong>${safe(patient.name)}</strong><span>${safe(patient.phone || '')}</span><span>${safe(patient.email || '')}</span></section>
    <table><thead><tr><th>Invoice</th><th>Service</th><th>Issued</th><th>Due</th><th>Charged</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>${invoices.map((invoice) => `<tr><td>${safe(invoice.id)}</td><td>${safe(invoice.service)}</td><td>${safe(invoice.date)}</td><td>${safe(invoiceDueDate(invoice))}</td><td>${moneyPrecise(invoice.total)}</td><td>${moneyPrecise(invoice.paidAmount || 0)}</td><td>${moneyPrecise(invoiceBalance(invoice))}</td><td>${safe(invoiceStatus(invoice))}</td></tr>`).join('')}</tbody></table>
    <dl><div><dt>Total charged</dt><dd>${moneyPrecise(sumMoney(invoices, (invoice) => invoice.total))}</dd></div><div><dt>Total paid</dt><dd>${moneyPrecise(sumMoney(invoices, (invoice) => invoice.paidAmount || 0))}</dd></div><div><dt>Balance owed</dt><dd>${moneyPrecise(sumMoney(invoices, invoiceBalance))}</dd></div></dl>
    <p class="print-disclaimer">MEBA Dental Clinic · Golden Flower Building, Jowai, Meghalaya 793150 · +91 60333 26378</p>`;
  if (!printSheet.isConnected) document.body.append(printSheet);
  window.print();
}

const modal = document.getElementById('entry-modal');
const formFields = document.getElementById('form-fields');
let modalMode = '';

function field(name, label, type, options = {}) {
  const full = options.full ? ' full' : '';
  const required = options.required === false ? '' : ' required';
  let input;
  if (type === 'select') {
    input = `<select id="field-${name}" name="${name}"${required}>${options.options.map((option) => `<option value="${safe(option.value)}" ${option.selected ? 'selected' : ''}>${safe(option.label)}</option>`).join('')}</select>`;
  } else if (type === 'textarea') {
    input = `<textarea id="field-${name}" name="${name}" rows="${options.rows || 3}"${required} ${options.placeholder ? `placeholder="${safe(options.placeholder)}"` : ''}>${safe(options.value || '')}</textarea>`;
  } else {
    input = `<input id="field-${name}" name="${name}" type="${type}"${required}${options.min ? ` min="${options.min}"` : ''}${options.max ? ` max="${options.max}"` : ''}${options.minlength ? ` minlength="${options.minlength}"` : ''}${options.maxlength ? ` maxlength="${options.maxlength}"` : ''}${options.autocomplete ? ` autocomplete="${safe(options.autocomplete)}"` : ''}${options.step ? ` step="${options.step}"` : ''}${options.multiple ? ' multiple' : ''}${options.accept ? ` accept="${safe(options.accept)}"` : ''}${options.value !== undefined ? ` value="${safe(options.value)}"` : ''} ${options.placeholder ? `placeholder="${safe(options.placeholder)}"` : ''}>`;
  }
  return `<div class="field${full}"${options.hidden ? ' hidden' : ''}><label for="field-${name}">${label}</label>${input}</div>`;
}

function scheduleReasonOptions() {
  return [
    { value: '', label: 'Choose a reason' },
    ...['Patient requested', 'Provider unavailable', 'Home visit logistics', 'Other'].map((value) => ({ value, label: value }))
  ];
}

function appointmentFields(appointment = {}, options = {}) {
  const patientId = appointment.patientId || activePatientId;
  const visitType = appointment.visitType || 'Clinic';
  return field('patientId', 'Patient', 'select', {
    options: [{ value: '', label: 'Choose a patient', selected: !patientId }, ...data.patients.map((patient) => ({ value: patient.id, label: patient.name, selected: patient.id === patientId }))]
  }) +
    field('date', 'Date', 'date', {
      value: appointment.date || dateKey(today),
      min: options.minimumDate ? dateKey(today) : undefined
    }) +
    field('time', 'Start time', 'time', { value: appointment.time || '09:00', min: '08:00', max: '17:30' }) +
    field('duration', 'Duration', 'select', { options: [{ value: '30', label: '30 minutes' }, { value: '45', label: '45 minutes' }, { value: '60', label: '60 minutes' }, { value: '90', label: '90 minutes' }].map((option) => ({ ...option, selected: Number(option.value) === Number(appointment.duration || 30) })) }) +
    field('procedure', 'Procedure', 'text', { full: true, value: appointment.procedure || '', placeholder: 'e.g. Dental implant consultation, root canal, scaling' }) +
    field('provider', 'Provider', 'select', { full: true, options: clinicalProviders().map((value) => ({ value, label: value, selected: value === appointment.provider || (!appointment.provider && value === PRIMARY_PROVIDER) })) }) +
    field('visitType', 'Visit location', 'select', { full: true, options: ['Clinic', 'Home visit'].map((value) => ({ value, label: value, selected: value === visitType })) }) +
    field('address', 'Home visit address', 'text', { full: true, value: appointment.address || '', placeholder: 'Enter the visit address', hidden: visitType !== 'Home visit', required: visitType === 'Home visit' }) +
    field('accessNotes', 'Entry / parking instructions', 'textarea', { full: true, value: appointment.accessNotes || '', placeholder: 'Optional access or parking details', hidden: visitType !== 'Home visit', required: false }) +
    (options.editing ? field('scheduleReason', 'Reason for date/time change', 'select', { full: true, hidden: true, required: false, options: scheduleReasonOptions() }) : '') +
    '<div class="field full"><label class="field-checkbox-label" for="field-whatsappConsent"><input id="field-whatsappConsent" name="whatsappConsent" type="checkbox" value="1"><span>I confirm the patient agreed to receive WhatsApp appointment reminders. They can reply STOP at any time.</span></label><p class="field-help">Only appointment date and time are sent; no procedure or clinical details are included.</p></div>' +
    '<p class="field-help full">Home visits reserve a fixed 30-minute travel buffer before and after the appointment for the same provider. No map or route calculation is used.</p>';
}

function syncHomeVisitFields() {
  const isHomeVisit = document.getElementById('field-visitType')?.value === 'Home visit';
  ['address', 'accessNotes'].forEach((name) => {
    const input = document.getElementById(`field-${name}`);
    if (!input) return;
    input.closest('.field').hidden = !isHomeVisit;
    input.required = name === 'address' && isHomeVisit;
  });
  const reason = document.getElementById('field-scheduleReason');
  if (reason) {
    const appointment = data.appointments.find((item) => item.id === editingAppointmentId);
    const scheduleChanged = appointment && (
      document.getElementById('field-date')?.value !== appointment.date ||
      document.getElementById('field-time')?.value !== appointment.time
    );
    reason.closest('.field').hidden = !scheduleChanged;
    reason.required = Boolean(scheduleChanged);
  }
}

function syncLoanSplitFields() {
  const entryType = document.getElementById('field-entryType')?.value;
  if (!entryType) return;
  const hideSplit = entryType === 'withdrawal';
  ['principalAmount', 'interestAmount'].forEach((name) => {
    const input = document.getElementById(`field-${name}`);
    if (!input) return;
    input.closest('.field').hidden = hideSplit;
  });
  const help = document.getElementById('loan-split-help');
  if (help) help.hidden = hideSplit;
}

function openModal(mode, recordId = '') {
  clearReceiptPreviewUrls();
  modalMode = mode;
  modalRecordId = recordId;
  if (mode !== 'edit-supply') inventoryEditReturnToModal = false;
  editingPatientId = mode === 'edit-patient' ? recordId : '';
  editingAppointmentId = mode === 'edit-appointment' ? recordId : '';
  const submitButton = document.getElementById('form-submit');
  submitButton.hidden = false;
  submitButton.type = 'submit';
  submitButton.removeAttribute('data-action');
  submitButton.removeAttribute('data-inventory-edit');
  submitButton.removeAttribute('data-invoice-id');
  const openInventoryPageButton = document.getElementById('inventory-open-page');
  openInventoryPageButton.hidden = true;
  openInventoryPageButton.removeAttribute('data-inventory-open-page');
  document.getElementById('form-error').textContent = '';
  const todayValue = dateKey(today);
  if (mode === 'patient' || mode === 'edit-patient') {
    const patient = editingPatientId ? patientById(editingPatientId) : null;
    document.getElementById('modal-eyebrow').textContent = 'PATIENT DIRECTORY';
    document.getElementById('modal-title').textContent = patient ? 'Edit patient details' : 'Add a patient';
    document.getElementById('form-submit').innerHTML = patient ? 'Save changes' : 'Save patient';
    formFields.innerHTML = field('name', 'Full name', 'text', { full: true, value: patient?.name, placeholder: 'Patient full name' }) +
      field('phone', 'Phone number', 'tel', { value: patient?.phone, placeholder: '+91 98765 43210' }) +
      field('email', 'Email address (optional)', 'email', { value: patient?.email, required: false, placeholder: 'Optional email address' }) +
      field('dob', 'Date of birth', 'date', { value: patient?.dob }) +
      field('status', 'Record status', 'select', { options: ['Active', 'Recall due'].map((value) => ({ value, label: value, selected: patient?.status === value })) }) +
      field('notes', 'Patient notes / preferences', 'textarea', { full: true, required: false, value: patient?.notes, placeholder: 'Preferences or follow-up notes' });
  } else if (mode === 'inventory-item') {
    const inventoryItem = data.inventory[Number(recordId)];
    if (!inventoryItem) {
      showFormError('This inventory item could not be found.');
      return;
    }
    const level = Math.max(0, Math.min(100, Number(inventoryItem.level) || 0));
    document.getElementById('modal-eyebrow').textContent = 'PRACTICE OPERATIONS';
    document.getElementById('modal-title').textContent = 'Stock item details';
    submitButton.type = 'button';
    submitButton.dataset.action = 'edit-supply';
    submitButton.dataset.inventoryEdit = String(recordId);
    submitButton.textContent = 'Edit item';
    openInventoryPageButton.hidden = false;
    openInventoryPageButton.dataset.inventoryOpenPage = String(recordId);
    formFields.innerHTML = `<div class="inventory-modal-details">
      <div class="inventory-detail-heading"><span class="inventory-detail-icon" aria-hidden="true">▤</span><div><h3>${safe(inventoryItem.name)}</h3><p>${safe(inventoryItem.category || 'No category or description')}</p></div></div>
      <div class="inventory-detail-grid"><div><span>Quantity on hand</span><strong>${safe(inventoryItem.quantity)} ${safe(inventoryItem.unit)}</strong></div><div><span>Stock status</span><strong>${inventoryItem.quantity <= inventoryItem.reorderPoint ? 'Low stock' : 'In stock'}</strong></div></div>
      <div class="inventory-detail-level"><div><span>Stock level</span><strong>${level}% of target</strong></div><div class="table-progress" aria-label="${level}% of target"><span class="${inventoryItem.quantity <= inventoryItem.reorderPoint ? 'low' : ''}" style="width:${level}%"></span></div><small>Reorder point: ${safe(inventoryItem.reorderPoint)} ${safe(inventoryItem.unit)}.</small></div>
    </div>`;
  } else if (mode === 'supply' || mode === 'edit-supply') {
    const inventoryItem = mode === 'edit-supply' ? data.inventory[Number(recordId)] : null;
    if (mode === 'edit-supply' && !inventoryItem) {
      showToast('This inventory item could not be found.');
      return;
    }
    document.getElementById('modal-eyebrow').textContent = 'PRACTICE OPERATIONS';
    document.getElementById('modal-title').textContent = inventoryItem ? 'Edit product' : 'Add a product';
    submitButton.innerHTML = inventoryItem ? 'Save changes' : 'Save product <span>↗</span>';
    formFields.innerHTML = field('name', 'Product name', 'text', { full: true, value: inventoryItem?.name, placeholder: 'e.g. Dental floss' }) +
      field('sku', 'SKU / product code', 'text', { full: true, required: false, value: inventoryItem?.sku, placeholder: 'e.g. PPE-1001' }) +
      field('category', 'Category / description', 'text', { full: true, required: false, value: inventoryItem?.category, placeholder: 'e.g. Hygiene · Pack of 50' }) +
      field('quantity', 'Quantity on hand', 'number', { min: '0', step: '1', value: inventoryItem?.quantity }) +
      field('unit', 'Unit', 'text', { value: inventoryItem?.unit, placeholder: 'boxes' }) +
      field('unitCost', 'Last unit cost (₹)', 'number', { required: false, min: '0', step: '0.01', value: inventoryItem?.unitCost ?? '' }) +
      field('supplierId', 'Preferred supplier', 'select', { required: false, options: [{ value: '', label: 'No preferred supplier', selected: !inventoryItem?.supplierId }, ...data.suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name, selected: supplier.id === inventoryItem?.supplierId }))] }) +
      field('reorderPoint', 'Reorder when quantity reaches', 'number', { min: '0', step: '1', value: inventoryItem?.reorderPoint ?? 1 }) +
      field('targetStock', 'Target stock quantity', 'number', { min: '1', step: '1', value: inventoryItem?.targetStock ?? 10 }) +
      field('location', 'Storage location', 'text', { full: true, required: false, value: inventoryItem?.location, placeholder: 'e.g. Sterile storage · Shelf A' }) +
      field('notes', 'Product notes', 'textarea', { full: true, required: false, value: inventoryItem?.notes, placeholder: 'Storage guidance, preferred brand, or other product notes' }) +
      (inventoryItem ? field('adjustmentNote', 'Reason for quantity change (if changing stock)', 'text', { full: true, required: false, placeholder: 'Required only when quantity changes' }) : '');
  } else if (mode === 'supplier' || mode === 'edit-supplier') {
    const supplier = mode === 'edit-supplier' ? supplierById(recordId) : null;
    if (mode === 'edit-supplier' && !supplier) return showToast('This supplier could not be found.');
    document.getElementById('modal-eyebrow').textContent = 'SUPPLIER DIRECTORY';
    document.getElementById('modal-title').textContent = supplier ? 'Edit supplier' : 'Add a supplier';
    submitButton.textContent = supplier ? 'Save supplier' : 'Save supplier';
    formFields.innerHTML = field('name', 'Supplier / company name', 'text', { full: true, value: supplier?.name, placeholder: 'e.g. Dental supply company' }) +
      field('contact', 'Account representative', 'text', { required: false, value: supplier?.contact, placeholder: 'Contact name' }) +
      field('phone', 'Phone number', 'tel', { required: false, value: supplier?.phone, placeholder: '+91 98765 43210' }) +
      field('email', 'Orders / accounts email', 'email', { required: false, value: supplier?.email, placeholder: 'Supplier orders email' }) +
      field('accountNumber', 'Clinic account number', 'text', { full: true, required: false, value: supplier?.accountNumber, placeholder: 'Supplier account reference' }) +
      field('terms', 'Payment terms', 'select', { options: ['Due on receipt', 'Net 7', 'Net 15', 'Net 30', 'Net 45', 'Net 60', 'Other'].map((value) => ({ value, label: value, selected: (supplier?.terms || 'Net 30') === value })) }) +
      field('address', 'Billing / shipping address', 'text', { full: true, required: false, value: supplier?.address, placeholder: 'Supplier address' }) +
      field('notes', 'Supplier notes', 'textarea', { full: true, required: false, value: supplier?.notes, placeholder: 'Ordering preferences or account notes' });
  } else if (mode === 'purchase') {
    const selectedProduct = data.inventory.find((item) => item.id === recordId);
    const selectedSupplierId = selectedProduct?.supplierId || (data.suppliers.some((supplier) => supplier.id === recordId) ? recordId : '');
    document.getElementById('modal-eyebrow').textContent = 'PURCHASES & PAYABLES';
    document.getElementById('modal-title').textContent = 'Record supplier purchase';
    submitButton.textContent = 'Save purchase';
    formFields.innerHTML = field('supplierId', 'Supplier', 'select', {
      options: [{ value: '', label: 'Choose a supplier', selected: !selectedSupplierId }, ...data.suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name, selected: supplier.id === selectedSupplierId }))]
    }) +
      field('productId', 'Product', 'select', {
        options: [{ value: '', label: 'Choose a product' }, ...data.inventory.map((item) => ({ value: item.id, label: `${item.name} (${item.sku})`, selected: item.id === recordId }))]
      }) +
      field('reference', 'Supplier invoice / order number', 'text', { required: false, value: `INV-${Date.now().toString().slice(-6)}`, placeholder: 'Invoice or PO reference' }) +
      field('purchaseDate', 'Bill / purchase date', 'date', { value: dateKey(today) }) +
      field('dueDate', 'Payment due date', 'date', { value: addDateDays(dateKey(today), 30) }) +
      field('quantity', 'Quantity ordered', 'number', { min: '1', step: '1', value: '1' }) +
      field('receivedQuantity', 'Quantity received now', 'number', { min: '0', step: '1', value: '1' }) +
      field('unitCost', 'Unit cost (₹)', 'number', { min: '0', step: '0.01', value: selectedProduct?.unitCost ?? '' }) +
      field('tax', 'Tax (₹)', 'number', { required: false, min: '0', step: '0.01', value: '0' }) +
      field('shipping', 'Shipping / other charges (₹)', 'number', { required: false, min: '0', step: '0.01', value: '0' }) +
      field('discount', 'Discount (₹)', 'number', { required: false, min: '0', step: '0.01', value: '0' }) +
      field('lotNumber', 'Lot / batch number', 'text', { required: false, value: '', placeholder: 'Record the supplier lot if available' }) +
      field('expiryDate', 'Expiry date (if applicable)', 'date', { required: false }) +
      field('notes', 'Purchase notes', 'textarea', { full: true, required: false, placeholder: 'Delivery details, invoice notes, or discrepancies' }) +
      '<p class="field-help full">Each entry records one product line; use the same supplier invoice number for other lines on that bill. The line total includes quantity, unit cost, tax, shipping, and discount. Received quantities update stock and its movement history.</p>';
  } else if (mode === 'supplier-payment') {
    const purchase = data.purchases.find((item) => item.id === recordId);
    if (!purchase) return showFormError('This supplier bill could not be found.');
    document.getElementById('modal-eyebrow').textContent = 'SUPPLIER PAYMENT';
    document.getElementById('modal-title').textContent = 'Record payment to supplier';
    submitButton.textContent = 'Save payment';
    formFields.innerHTML = `<p class="payment-context full">${safe(supplierById(purchase.supplierId)?.name || 'Supplier')} · ${safe(purchase.reference || purchase.id)}<br>Bill total: <strong>${moneyPrecise(purchaseTotal(purchase))}</strong><br>Balance remaining: <strong>${moneyPrecise(purchaseBalance(purchase))}</strong></p>` +
      field('amount', 'Payment amount (₹)', 'number', { min: '0.01', max: purchaseBalance(purchase), step: '0.01', value: purchaseBalance(purchase) }) +
      field('date', 'Payment date', 'date', { value: dateKey(today) }) +
      field('method', 'Payment method', 'select', { options: ['UPI', 'Bank transfer', 'Card', 'Cash', 'Cheque', 'Other'].map((value) => ({ value, label: value })) }) +
      field('reference', 'Payment reference', 'text', { required: false, placeholder: 'Transaction / check number' }) +
      field('notes', 'Payment notes', 'textarea', { full: true, required: false, placeholder: 'Optional remittance details' });
  } else if (mode === 'receive-purchase') {
    const purchase = data.purchases.find((item) => item.id === recordId);
    if (!purchase) return showFormError('This purchase record could not be found.');
    const product = data.inventory.find((item) => item.id === purchase.productId);
    const remaining = purchase.quantity - purchase.receivedQuantity;
    document.getElementById('modal-eyebrow').textContent = 'STOCK RECEIPT';
    document.getElementById('modal-title').textContent = 'Receive supplier delivery';
    submitButton.textContent = 'Record receipt';
    formFields.innerHTML = `<p class="payment-context full">${safe(supplierById(purchase.supplierId)?.name || 'Supplier')} · ${safe(purchase.reference || purchase.id)}<br>${safe(product?.name || 'Product')} · ${remaining} ${safe(product?.unit || 'units')} still expected</p>` +
      field('receivedQuantity', 'Quantity received now', 'number', { min: '1', max: remaining, step: '1', value: remaining }) +
      field('lotNumber', 'Lot / batch number', 'text', { required: false, value: purchase.lotNumber, placeholder: 'Optional batch reference' }) +
      field('expiryDate', 'Expiry date (if applicable)', 'date', { required: false, value: purchase.expiryDate }) +
      field('notes', 'Receipt notes', 'textarea', { full: true, required: false, placeholder: 'Damaged / missing items or delivery notes' });
  } else if (mode === 'invoice-summary') {
    const invoice = data.invoices.find((item) => item.id === recordId);
    if (!invoice) {
      showToast('This invoice could not be found.');
      return;
    }
    const payments = data.payments.filter((payment) => payment.invoiceId === invoice.id)
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
    const paymentRows = payments.map((payment) =>
      `<div><span>${safe(formatDate(payment.date, { month: 'short', day: 'numeric', year: 'numeric' }))} · ${safe(payment.method)}</span><strong>${moneyPrecise(paymentNet(payment))}${paymentNet(payment) === 0 ? ' · reversed' : ''}</strong></div>`
    ).join('');
    const balance = invoiceBalance(invoice);
    document.getElementById('modal-eyebrow').textContent = 'INVOICE SUMMARY';
    document.getElementById('modal-title').textContent = `Invoice ${invoice.id}`;
    submitButton.type = 'button';
    submitButton.dataset.action = 'edit-invoice';
    submitButton.dataset.invoiceId = invoice.id;
    submitButton.textContent = 'Edit invoice';
    formFields.innerHTML = `<section class="billing-invoice-summary">
      <dl class="billing-summary-grid">
        <div><dt>Client</dt><dd>${safe(invoicePatientName(invoice))}</dd></div>
        <div><dt>Service</dt><dd>${safe(invoice.service)}</dd></div>
        <div><dt>Invoice date</dt><dd>${safe(formatDate(invoice.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</dd></div>
        <div><dt>Due date</dt><dd>${safe(formatDate(invoiceDueDate(invoice), { month: 'short', day: 'numeric', year: 'numeric' }))}</dd></div>
        <div><dt>Charged</dt><dd>${moneyPrecise(invoice.total)}</dd></div>
        <div><dt>Paid</dt><dd>${moneyPrecise(invoice.paidAmount || 0)}</dd></div>
        <div><dt>Balance</dt><dd>${moneyPrecise(balance)}</dd></div>
        <div><dt>Status</dt><dd>${statusBadge(invoiceStatus(invoice))}</dd></div>
      </dl>
        <div class="billing-summary-activity"><h3>Invoice items</h3>${invoiceItems(invoice).map((item) => `<div><span>${safe(item.description)} · ${safe(item.quantity)} × ${moneyPrecise(item.unitPrice)}</span><strong>${moneyPrecise(fromCents(Number(item.quantity) * toCents(item.unitPrice)))}</strong></div>`).join('')}</div>
        <div class="billing-summary-totals"><span>Subtotal <strong>${moneyPrecise(invoice.subtotal ?? sumMoney(invoiceItems(invoice), (item) => Number(item.quantity) * Number(item.unitPrice)))}</strong></span><span>Tax / fees <strong>${moneyPrecise(invoice.tax || 0)}</strong></span><span>Discount <strong>−${moneyPrecise(invoice.discount || 0)}</strong></span><span>Insurance estimate <strong>−${moneyPrecise(invoice.insuranceEstimate || 0)}</strong></span><span>Patient responsibility <strong>${moneyPrecise(invoice.total)}</strong></span></div>
        <div class="billing-summary-activity"><h3>Recent payments</h3>${paymentRows || '<p class="table-sub">No payments recorded.</p>'}</div>
        ${invoicePaidFromLedgerCents(invoice.id) !== toCents(invoice.paidAmount || 0) ? '<p class="form-error">Payment ledger and invoice paid total do not match. Reconcile this record before making corrections.</p>' : ''}
        <div class="modal-inline-actions"><button class="button button-small button-primary" type="button" data-doc-invoice="${safe(invoice.id)}">Share / Email / WhatsApp</button><button class="button button-small" type="button" data-print-invoice="${safe(invoice.id)}">Print / save PDF</button><button class="button button-small" type="button" data-open-invoice="${safe(invoice.id)}">Open invoice account</button></div>
      ${balance > 0 ? `<button class="button button-small" type="button" data-invoice="${safe(invoice.id)}">Record payment</button>` : '<span class="table-sub">Settled in full</span>'}
    </section>`;
  } else if (mode === 'invoice' || mode === 'edit-invoice') {
    const invoice = mode === 'edit-invoice' ? data.invoices.find((item) => item.id === recordId) : null;
    if (mode === 'edit-invoice' && !invoice) {
      showToast('This invoice could not be found.');
      return;
    }
    const hasPaymentHistory = invoice && (
      Number(invoice.paidAmount || 0) > 0 ||
      data.payments.some((payment) => payment.invoiceId === invoice.id)
    );
    const patientId = invoice?.patientId || activePatientId;
    const patientField = hasPaymentHistory
      ? `<div class="field full"><label for="field-patientId">Patient</label><input id="field-patientId" type="text" value="${safe(patientById(invoice.patientId)?.name || 'Unknown patient')}" disabled><input type="hidden" name="patientId" value="${safe(invoice.patientId)}"></div><p class="field-help full">The patient cannot be changed after a payment is recorded.</p>`
      : field('patientId', 'Patient', 'select', {
        options: [{ value: '', label: 'Choose a patient', selected: !patientId }, ...data.patients.map((patient) => ({ value: patient.id, label: patient.name, selected: patient.id === patientId }))]
      });
    document.getElementById('modal-eyebrow').textContent = 'PRACTICE FINANCES';
    document.getElementById('modal-title').textContent = invoice ? 'Edit invoice' : 'Create an invoice';
    document.getElementById('form-submit').innerHTML = invoice ? 'Save changes' : 'Save invoice <span>↗</span>';
    const lineItems = invoiceItems(invoice || { service: '', total: 0 });
    formFields.innerHTML = patientField +
      (invoice ? field('date', 'Invoice date', 'date', { value: invoice.date }) : '') +
      invoiceLineEditorMarkup(lineItems, invoice || {}) +
      field('dueDate', 'Payment due date', 'date', {
        value: invoice ? invoiceDueDate(invoice) : addDateDays(dateKey(today), 30),
        min: invoice ? undefined : dateKey(today)
      }) +
      (!invoice ? '<p class="field-help full">Defaults to 30 days after the invoice date. Choose another due date if needed.</p>' : '');
    updateInvoiceDraftPreview();
  } else if (mode === 'payment') {
    const invoice = data.invoices.find((item) => item.id === recordId);
    if (!invoice) return showFormError('This invoice could not be found.');
    document.getElementById('modal-eyebrow').textContent = 'RECORD PAYMENT';
    document.getElementById('modal-title').textContent = 'Record patient payment';
    document.getElementById('form-submit').innerHTML = 'Record payment';
    formFields.innerHTML = `<p class="payment-context full">${safe(invoicePatientName(invoice))} · ${safe(invoice.service)}<br>Due ${safe(formatDate(invoiceDueDate(invoice), { month: 'short', day: 'numeric', year: 'numeric' }))}<br>Balance remaining: <strong>${moneyPrecise(invoiceBalance(invoice))}</strong></p>` +
      field('amount', 'Payment amount (₹)', 'number', { min: '0.01', max: invoiceBalance(invoice), step: '0.01', value: invoiceBalance(invoice) }) +
      field('date', 'Payment date', 'date', { value: dateKey(today) }) +
      field('method', 'Payment method', 'select', { options: ['UPI', 'Cash', 'Card', 'Bank transfer', 'Cheque', 'Other'].map((value) => ({ value, label: value })) }) +
      field('reference', 'Payment reference (optional)', 'text', { required: false, placeholder: 'UPI ref, receipt, or transaction ID' });
  } else if (mode === 'reverse-payment') {
    const payment = data.payments.find((item) => item.id === recordId);
    if (!payment || paymentNet(payment) <= 0) return showFormError('This payment is unavailable or has already been reversed.');
    document.getElementById('modal-eyebrow').textContent = 'PAYMENT CORRECTION';
    document.getElementById('modal-title').textContent = 'Reverse recorded payment';
    submitButton.textContent = 'Record reversal';
    formFields.innerHTML = `<p class="payment-context full">This adds an audit entry and does not delete the original payment.<br>Payment: <strong>${moneyPrecise(paymentNet(payment))}</strong> · ${safe(payment.method)} · ${safe(payment.invoiceId)}</p>` +
      field('reason', 'Reason for reversal (required)', 'textarea', { full: true, rows: 3, placeholder: 'Explain why this payment is being reversed' });
  } else if (mode === 'billing-followup') {
    const invoice = data.invoices.find((item) => item.id === recordId);
    if (!invoice) return showFormError('This invoice could not be found.');
    document.getElementById('modal-eyebrow').textContent = 'PAYMENT FOLLOW-UP';
    document.getElementById('modal-title').textContent = `Log follow-up · ${invoicePatientName(invoice)}`;
    submitButton.textContent = 'Save follow-up log';
    formFields.innerHTML = `<p class="payment-context full">${safe(invoice.id)} · ${safe(invoice.service)}<br>Balance: <strong>${moneyPrecise(invoiceBalance(invoice))}</strong> · Due ${safe(formatDate(invoiceDueDate(invoice), { month: 'short', day: 'numeric', year: 'numeric' }))}</p>` +
      field('channel', 'Contact method', 'select', { options: ['Phone', 'WhatsApp', 'Email', 'In person', 'Other'].map((value) => ({ value, label: value })) }) +
      field('outcome', 'Outcome', 'select', { options: ['Reached patient', 'Left a message', 'Needs another follow-up', 'Payment promised', 'Payment arranged', 'Unable to reach'].map((value) => ({ value, label: value })) }) +
      field('note', 'Follow-up notes', 'textarea', { full: true, required: false, placeholder: 'Record next action or a promised payment date' });
  } else if (mode === 'recall') {
    const patient = patientById(recordId);
    if (!patient) return showFormError('This patient could not be found.');
    document.getElementById('modal-eyebrow').textContent = 'RECALL FOLLOW-UP';
    document.getElementById('modal-title').textContent = `Log contact · ${patient.name}`;
    document.getElementById('form-submit').innerHTML = 'Save contact log';
    formFields.innerHTML = field('channel', 'Contact method', 'select', { options: ['Phone', 'WhatsApp', 'Email', 'In person', 'Other'].map((value) => ({ value, label: value })) }) +
      field('outcome', 'Outcome', 'select', { options: ['Reached patient', 'Left a message', 'Needs another follow-up', 'Appointment booked'].map((value) => ({ value, label: value })) }) +
      field('note', 'Short note', 'textarea', { full: true, required: false, placeholder: 'Record recall follow-up summary' });
  } else if (mode === 'history') {
    const chart = data.patientCharts[activePatientId];
    document.getElementById('modal-eyebrow').textContent = 'PATIENT CHART';
    document.getElementById('modal-title').textContent = 'Update patient history';
    document.getElementById('form-submit').innerHTML = 'Save chart details';
    formFields.innerHTML = field('medicalHistory', 'Medical conditions / history', 'textarea', { full: true, required: false, value: chart.medicalHistory, placeholder: 'Patient-reported history' }) +
      field('allergies', 'Allergies / sensitivities', 'textarea', { full: true, required: false, value: chart.allergies, rows: 2 }) +
      field('medications', 'Current medications (patient-reported)', 'textarea', { full: true, required: false, value: chart.medications, rows: 2 }) +
      field('emergencyContact', 'Emergency contact', 'text', { full: true, required: false, value: chart.emergencyContact, placeholder: 'Name · phone' });
  } else if (mode === 'note') {
    document.getElementById('modal-eyebrow').textContent = 'PATIENT CHART';
    document.getElementById('modal-title').textContent = 'Add a clinical note';
    document.getElementById('form-submit').innerHTML = 'Save note';
    formFields.innerHTML = field('type', 'Note type', 'select', { options: ['Progress note', 'Exam note', 'Consultation', 'Administrative'].map((value) => ({ value, label: value })) }) +
      field('date', 'Visit date', 'date', { value: dateKey(today) }) +
      field('author', 'Author', 'select', { options: clinicalProviders().map((value) => ({ value, label: value })) }) +
      field('text', 'Note', 'textarea', { full: true, rows: 5, placeholder: 'Enter clinical note details' });
  } else if (mode === 'imaging') {
    document.getElementById('modal-eyebrow').textContent = 'PATIENT CHART';
    document.getElementById('modal-title').textContent = 'Add imaging record';
    document.getElementById('form-submit').innerHTML = 'Save imaging record';
    formFields.innerHTML = field('modality', 'Imaging type', 'select', { options: ['Bitewing series', 'Periapical', 'Panoramic', 'CBCT', 'Intraoral photo', 'Other'].map((value) => ({ value, label: value })) }) +
      field('date', 'Capture date', 'date', { value: dateKey(today) }) +
      field('teeth', 'Tooth / region', 'text', { placeholder: 'e.g. 3–5 or full mouth', required: false }) +
      field('note', 'Record note', 'textarea', { full: true, rows: 3, required: false, placeholder: 'Optional description' }) +
      field('files', 'X-rays or scans', 'file', { full: true, required: false, multiple: true, accept: 'image/*,application/pdf,.dcm,.dicom,application/dicom' }) +
      '<p class="field-help full">Supported: images, PDFs, and DICOM files. Multiple files can be selected.</p>';
  } else if (mode === 'prescription' || mode === 'edit-prescription') {
    const prescription = mode === 'edit-prescription'
      ? data.prescriptions.find((item) => item.id === recordId)
      : null;
    if (mode === 'edit-prescription' && !prescription) return showToast('This prescription record could not be found.');
    const chartPatient = activePage === 'chart'
      ? patientById(prescription?.patientId || activePatientId)
      : null;
    const patientId = prescription?.patientId || chartPatient?.id || '';
    const patientField = chartPatient
      ? `<div class="field full"><label for="prescription-patient-display">Patient</label><input id="prescription-patient-display" type="text" value="${safe(chartPatient.name)}" disabled><input type="hidden" id="field-patientId" name="patientId" value="${safe(chartPatient.id)}"></div>`
      : field('patientId', 'Patient', 'select', {
        options: [{ value: '', label: 'Choose a patient', selected: !patientId }, ...data.patients.map((patient) => ({ value: patient.id, label: patient.name, selected: patient.id === patientId }))]
      });
    const prescribers = [...new Set([
      ...(data.staff || []).filter((member) => ['Dentist', 'Practice owner'].includes(member.role)).map((member) => member.name),
      prescription?.prescriber,
      PRIMARY_PROVIDER
    ].filter(Boolean))];
    document.getElementById('modal-eyebrow').textContent = 'MEDICATION RECORD';
    document.getElementById('modal-title').textContent = prescription ? 'Edit medication record' : 'New prescription draft';
    document.getElementById('form-submit').textContent = prescription ? 'Save changes' : 'Save draft';
    formFields.innerHTML = patientField +
      '<div class="form-section-title full">Medication details</div>' +
      field('medication', 'Medication name', 'text', { full: true, value: prescription?.medication, placeholder: 'Enter the clinician-selected medication' }) +
      field('strength', 'Strength', 'text', { required: false, value: prescription?.strength === 'Not specified' ? '' : prescription?.strength, placeholder: 'Enter as documented by the prescriber' }) +
      field('dose', 'Dose / amount', 'text', { required: false, value: prescription?.dose, placeholder: 'Clinician-entered details' }) +
      field('route', 'Route', 'text', { required: false, value: prescription?.route, placeholder: 'As prescribed' }) +
      field('frequency', 'Frequency / timing', 'text', { required: false, value: prescription?.frequency, placeholder: 'As prescribed' }) +
      field('duration', 'Duration', 'text', { required: false, value: prescription?.duration, placeholder: 'As prescribed' }) +
      field('quantity', 'Quantity', 'text', { required: false, value: prescription?.quantity === '—' ? '' : prescription?.quantity, placeholder: 'As prescribed' }) +
      field('refills', 'Refills', 'text', { required: false, value: prescription?.refills === '—' ? '' : prescription?.refills, placeholder: 'As prescribed' }) +
      '<div class="form-section-title full">Schedule and destination</div>' +
      field('date', 'Record date', 'date', { value: prescription?.date || todayValue }) +
      field('startDate', 'Start date', 'date', { required: false, value: prescription?.startDate || prescription?.date || todayValue }) +
      field('endDate', 'Review / stop date', 'date', { required: false, value: prescription?.endDate }) +
      field('prescriber', 'Prescriber', 'select', { options: prescribers.map((value) => ({ value, label: value, selected: value === (prescription?.prescriber || PRIMARY_PROVIDER) })) }) +
      field('pharmacy', 'Pharmacy (optional)', 'text', { required: false, value: prescription?.pharmacy, placeholder: 'Name only · no transmission' }) +
      field('indication', 'Reason / procedure / tooth', 'text', { full: true, required: false, value: prescription?.indication, placeholder: 'Optional clinical context entered by the clinician' }) +
      field('directions', 'Patient directions', 'textarea', { full: true, rows: 3, required: false, value: prescription?.directions, placeholder: 'Enter only clinician-approved instructions' }) +
      field('notes', 'Record notes', 'textarea', { full: true, rows: 2, required: false, value: prescription?.notes, placeholder: 'Optional documentation note' }) +
      (prescription ? field('status', 'Record status', 'select', { full: true, options: ['Draft', 'Active', 'Completed', 'Discontinued'].map((value) => ({ value, label: value, selected: (prescription.status || 'Draft') === value })) }) : '') +
      '<p class="field-help full">Record clinician-entered prescription instructions for the patient chart.</p>';
  } else if (mode === 'staff') {
    document.getElementById('modal-eyebrow').textContent = 'TEAM & ACCESS';
    document.getElementById('modal-title').textContent = 'Create a staff account';
    document.getElementById('form-submit').innerHTML = 'Create account';
    formFields.innerHTML = field('name', 'Full name', 'text', { full: true }) +
      field('email', 'Work email', 'email') +
      field('username', 'Username', 'text', { autocomplete: 'username', minlength: 3, maxlength: 80 }) +
      field('password', 'Temporary password (8+ characters)', 'password', { autocomplete: 'new-password', minlength: 8, maxlength: 200 }) +
      field('role', 'Role', 'select', { options: ['Dentist', 'Dental hygienist', 'Front desk', 'Practice owner'].map((value) => ({ value, label: value })) }) +
      field('whatsappPhone', 'WhatsApp number (optional)', 'tel', { full: true, required: false, placeholder: '+91 98765 43210' }) +
      '<div class="field full"><label class="field-checkbox-label" for="field-whatsappOptedIn"><input id="field-whatsappOptedIn" name="whatsappOptedIn" type="checkbox" value="1"><span>I confirm this staff member explicitly agreed to receive appointment alerts on this number.</span></label><p class="field-help">Leave unchecked until they opt in. They can opt out at any time.</p></div>' +
      '<div class="field full"><label class="field-checkbox-label" for="field-whatsappInboxEnabled"><input id="field-whatsappInboxEnabled" name="whatsappInboxEnabled" type="checkbox" value="1"><span>Allow this staff member to access and respond in the shared WhatsApp inbox.</span></label><p class="field-help">They will only see conversations assigned to their account. The clinic number is used for all replies.</p></div>';
  } else if (mode === 'staff-whatsapp') {
    const member = data.staff.find((item) => String(item.id) === String(recordId));
    if (!isPracticeOwner() || !member) return showFormError('Only a Practice owner can configure an existing staff contact.');
    document.getElementById('modal-eyebrow').textContent = 'TEAM & ACCESS';
    document.getElementById('modal-title').textContent = `WhatsApp access · ${member.name}`;
    document.getElementById('form-submit').innerHTML = 'Save access';
    formFields.innerHTML = field('whatsappPhone', 'WhatsApp number', 'tel', { full: true, required: false, value: member.whatsappPhone || '', placeholder: '+91 98765 43210' }) +
      `<div class="field full"><label class="field-checkbox-label" for="field-whatsappOptedIn"><input id="field-whatsappOptedIn" name="whatsappOptedIn" type="checkbox" value="1" ${member.whatsappOptedIn ? 'checked' : ''}><span>I confirm this staff member explicitly agreed to receive alerts on this number.</span></label><p class="field-help">Changing the number clears this confirmation; re-check only after confirming opt-in for the new number.</p></div>` +
      `<div class="field full"><label class="field-checkbox-label" for="field-whatsappInboxEnabled"><input id="field-whatsappInboxEnabled" name="whatsappInboxEnabled" type="checkbox" value="1" ${member.whatsappInboxEnabled ? 'checked' : ''} ${member.role === 'Practice owner' ? 'disabled' : ''}><span>Allow this staff member to access and respond in the shared WhatsApp inbox.</span></label><p class="field-help">${member.role === 'Practice owner' ? 'Practice owners always retain inbox access.' : 'Revoking access removes this person from assigned conversations. Patients still see replies from the clinic number.'}</p></div>`;
    const phoneInput = document.getElementById('field-whatsappPhone');
    const optInInput = document.getElementById('field-whatsappOptedIn');
    phoneInput.addEventListener('input', () => {
      if (phoneInput.value.trim() !== String(member.whatsappPhone || '').trim()) optInInput.checked = false;
    });
  } else if (mode === 'treatment-plan' || mode === 'edit-treatment-plan') {
    const plan = mode === 'edit-treatment-plan'
      ? data.treatmentPlans.find((item) => item.id === recordId)
      : null;
    if (mode === 'edit-treatment-plan' && !plan) return showFormError('This treatment plan could not be found.');
    if (plan && plan.stage !== 'Proposed') return showFormError('Only proposed plans can be edited. Add a note to an active or completed plan instead.');
    document.getElementById('modal-eyebrow').textContent = 'CLINICAL PLANNING';
    document.getElementById('modal-title').textContent = plan ? 'Edit treatment plan' : 'Create treatment plan';
    document.getElementById('form-submit').innerHTML = plan ? 'Save plan changes' : 'Save proposed plan';
    formFields.innerHTML = field('patientId', 'Patient', 'select', {
      options: [{ value: '', label: 'Choose a patient', selected: !plan && !activePatientId }, ...data.patients.map((patient) => ({ value: patient.id, label: patient.name, selected: patient.id === (plan?.patientId || activePatientId) }))]
    }) +
      field('date', 'Proposed visit date', 'date', { value: plan?.date || dateKey(today) }) +
      field('procedure', 'Proposed care', 'text', { full: true, value: plan?.procedure, placeholder: 'Describe the planned procedure' }) +
      field('price', 'Estimated fee (₹)', 'number', { min: '0', step: '0.01', value: plan?.price }) +
      field('notes', 'Plan notes (optional)', 'textarea', { full: true, required: false, value: plan?.notes, rows: 3, placeholder: 'Add relevant treatment details' });
  } else if (mode === 'edit-treatment-notes') {
    const plan = data.treatmentPlans.find((item) => item.id === recordId);
    if (!plan) return showFormError('This treatment plan could not be found.');
    document.getElementById('modal-eyebrow').textContent = 'CLINICAL PLANNING';
    document.getElementById('modal-title').textContent = 'Edit treatment notes';
    document.getElementById('form-submit').textContent = 'Save notes';
    formFields.innerHTML = field('notes', 'Additional notes', 'textarea', { full: true, required: false, value: plan.notes, rows: 5, placeholder: 'Record follow-up details or anything notable from treatment' });
  } else if (mode === 'complete-treatment-plan') {
    const plan = data.treatmentPlans.find((item) => item.id === recordId);
    if (!plan || plan.stage !== 'In progress') return showFormError('Only an in-progress plan can be completed.');
    document.getElementById('modal-eyebrow').textContent = 'COMPLETE TREATMENT';
    document.getElementById('modal-title').textContent = 'Complete care and bill patient';
    document.getElementById('form-submit').textContent = 'Save, invoice and complete';
    formFields.innerHTML = `<p class="payment-context full">${safe(patientById(plan.patientId)?.name || 'Patient')} · ${safe(plan.procedure)}<br>Procedure charge: <strong>${moneyPrecise(fromCents(toCents(plan.price)))}</strong></p>` +
      field('paymentAmount', 'Amount paid now (₹)', 'number', { min: '0', max: fromCents(toCents(plan.price)), step: '0.01', value: '0' }) +
      field('dueDate', 'Balance due date', 'date', { value: addDateDays(dateKey(today), 30), min: dateKey(today) }) +
      field('paymentMethod', 'Payment method', 'select', { options: ['UPI', 'Cash', 'Card', 'Bank transfer', 'Cheque'].map((value) => ({ value, label: value })) }) +
      '<p class="field-help full">The invoice will use the treatment plan fee. Any amount not paid now will remain owed until paid; the balance is due on the date above. A payment reminder appears in the app on the due date and while overdue.</p>' +
      field('completionNote', 'Completion note (required)', 'textarea', { full: true, rows: 4, placeholder: 'Summarize care completed and any issues or follow-up' });
  } else if (mode === 'complete-appointment') {
    const appointment = data.appointments.find((item) => item.id === recordId);
    if (!appointment || appointment.status !== 'Checked in') return showFormError('Only a checked-in appointment can be completed and billed.');
    document.getElementById('modal-eyebrow').textContent = 'COMPLETE VISIT & BILLING';
    document.getElementById('modal-title').textContent = 'Complete visit and record charge';
    submitButton.textContent = 'Complete visit and save invoice';
    formFields.innerHTML = `<p class="payment-context full">${safe(patientById(appointment.patientId)?.name || 'Patient')} · ${safe(appointment.procedure)}</p>` +
      field('charge', 'Final patient charge (₹)', 'number', { min: '0', step: '0.01', value: appointment.fee ?? '' }) +
      field('paymentAmount', 'Amount paid now (₹)', 'number', { min: '0', step: '0.01', value: '0' }) +
      field('dueDate', 'Balance due date', 'date', { value: addDateDays(dateKey(today), 30), min: dateKey(today) }) +
      field('paymentMethod', 'Payment method', 'select', { options: ['UPI', 'Cash', 'Card', 'Bank transfer', 'Cheque', 'Other'].map((value) => ({ value, label: value })) }) +
      '<p class="field-help full">Enter the agreed patient charge. Any payment is recorded now and the remaining balance is invoiced.</p>';
  } else if (mode === 'postpone-appointment' || mode === 'reschedule-appointment') {
    const appointment = data.appointments.find((item) => item.id === recordId);
    if (!appointment) return showFormError('This appointment could not be found.');
    const rescheduling = mode === 'reschedule-appointment';
    document.getElementById('modal-eyebrow').textContent = 'SCHEDULE CHANGE';
    document.getElementById('modal-title').textContent = rescheduling ? 'Reschedule appointment' : 'Postpone appointment';
    document.getElementById('form-submit').textContent = rescheduling ? 'Save new date' : 'Postpone appointment';
    formFields.innerHTML = rescheduling
      ? field('date', 'New date', 'date', { value: appointment.date, min: todayValue }) +
        field('time', 'New start time', 'time', { value: appointment.time, min: '08:00', max: '17:30' }) +
        field('reason', 'Reason', 'select', { full: true, options: scheduleReasonOptions() }) +
        '<p class="field-help full">The previous date and time will be kept in the appointment history.</p>'
      : field('reason', 'Reason for postponing', 'select', { full: true, options: scheduleReasonOptions() }) +
        field('note', 'Optional details', 'textarea', { full: true, required: false, placeholder: 'Add a short note' }) +
        '<p class="field-help full">The appointment stays on the schedule as postponed until a new date is set.</p>';
  } else if (mode === 'edit-appointment') {
    const appointment = data.appointments.find((item) => item.id === editingAppointmentId);
    if (!appointment) return showFormError('This appointment could not be found.');
    document.getElementById('modal-eyebrow').textContent = 'SCHEDULE';
    document.getElementById('modal-title').textContent = 'Edit appointment';
    document.getElementById('form-submit').innerHTML = 'Save appointment changes';
    formFields.innerHTML = appointmentFields(appointment, { editing: true });
  } else if (mode === 'expense' || mode === 'edit-expense') {
    if (!canWriteAccounting()) {
      showToast(`${activeOperator().role} access is read-only for operational expenses.`);
      return;
    }
    const expense = mode === 'edit-expense'
      ? (data.accountingExpenses || []).find((item) => item.id === recordId)
      : null;
    if (mode === 'edit-expense' && !expense) {
      showToast('This expense record could not be found.');
      return;
    }
    const defaultDate = accountingMonth !== 'all'
      ? (accountingMonth === dateKey(today).slice(0, 7) ? dateKey(today) : `${accountingMonth}-01`)
      : dateKey(today);
    const existingReceipts = Array.isArray(expense?.receipts) ? expense.receipts : [];
    const existingReceiptsMarkup = existingReceipts.length
      ? `<div class="field full"><label>Attached receipts (check to remove)</label><div class="receipt-chip-list">${existingReceipts.map((rec) => `<label class="receipt-chip"><input type="checkbox" name="removeReceipt-${safe(rec.id)}" value="1"> Remove ${safe(rec.name)}</label>`).join('')}</div></div>`
      : '';
    document.getElementById('modal-eyebrow').textContent = 'OPERATIONAL EXPENSES';
    document.getElementById('modal-title').textContent = expense ? 'Edit expense' : 'Add operational expense';
    submitButton.textContent = expense ? 'Save changes' : 'Save expense';
    formFields.innerHTML = field('title', 'Expense description', 'text', { full: true, value: expense?.title, placeholder: 'e.g. Clinic rent, staff salary, electricity bill' }) +
      field('category', 'Category', 'select', { options: EXPENSE_CATEGORIES.map((value) => ({ value, label: value, selected: (expense?.category || 'Rent') === value })) }) +
      field('amount', 'Amount (₹)', 'number', { min: '0.01', step: '0.01', value: expense?.amount ?? '' }) +
      field('date', 'Expense date', 'date', { value: expense?.date || defaultDate }) +
      field('dueDate', 'Due date', 'date', { required: false, value: expense?.dueDate || expense?.date || defaultDate }) +
      field('status', 'Payment status', 'select', { options: ['Paid', 'Pending', 'Scheduled'].map((value) => ({ value, label: value, selected: (expense?.status || 'Paid') === value })) }) +
      field('vendor', 'Vendor / payee', 'text', { required: false, value: expense?.vendor, placeholder: 'Landlord, utility company, staff member' }) +
      field('method', 'Payment method', 'select', { options: ['Bank transfer', 'UPI', 'Card', 'Auto-debit', 'Cash', 'Cheque', 'Other'].map((value) => ({ value, label: value, selected: (expense?.method || 'Bank transfer') === value })) }) +
      field('recurring', 'Frequency', 'select', { required: false, options: ['One-time', 'Monthly', 'Weekly', 'Quarterly', 'Yearly'].map((value) => ({ value, label: value, selected: (expense?.recurring || 'One-time') === value })) }) +
      field('notes', 'Notes (optional)', 'textarea', { full: true, required: false, rows: 2, value: expense?.notes, placeholder: 'Receipt reference, month covered, or breakdown' }) +
      existingReceiptsMarkup +
      field('receiptFiles', 'Attach receipt photos or PDFs (optional)', 'file', { full: true, required: false, multiple: true, accept: 'image/*,application/pdf' }) +
      '<p class="field-help full">Receipts are stored locally in browser IndexedDB for instant preview and P&amp;L audits (images &amp; PDFs up to 15 MB each).</p>';
  } else if (mode === 'view-receipts') {
    const expense = (data.accountingExpenses || []).find((item) => item.id === recordId);
    if (!expense) {
      showToast('This expense record could not be found.');
      return;
    }
    const receipts = Array.isArray(expense.receipts) ? expense.receipts : [];
    document.getElementById('modal-eyebrow').textContent = 'EXPENSE RECEIPTS';
    document.getElementById('modal-title').textContent = expense.title;
    submitButton.hidden = true;
    formFields.innerHTML = `<p class="payment-context full">${safe(expense.category)} · ${moneyPrecise(expense.amount)} · ${safe(formatDate(expense.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</p>
      <div id="receipt-preview-container" class="receipt-preview-list full">${receipts.length ? '<p class="table-sub">Loading attached receipts…</p>' : '<p class="table-sub">No receipt files attached to this expense.</p>'}</div>`;
    if (receipts.length) {
      Promise.all(receipts.map(async (rec) => {
        const stored = await getImagingFile(rec.id).catch(() => null);
        return { rec, stored };
      })).then((loaded) => {
        const container = document.getElementById('receipt-preview-container');
        if (!container || modalMode !== 'view-receipts' || modalRecordId !== recordId) return;
        container.innerHTML = loaded.map(({ rec, stored }) => {
          if (!stored?.blob) {
            return `<div class="receipt-preview-card"><div><strong>${safe(rec.name)}</strong><div class="table-sub">File is stored on the original browser where it was uploaded.</div></div></div>`;
          }
          const url = URL.createObjectURL(stored.blob);
          receiptPreviewUrls.push(url);
          const mime = stored.type || rec.mime || '';
          const preview = mime.startsWith('image/')
            ? `<img src="${url}" alt="${safe(rec.name)}">`
            : mime === 'application/pdf'
              ? `<iframe src="${url}" title="${safe(rec.name)}"></iframe>`
              : `<div class="table-sub">${safe(mime || 'Document')} · ${safe(formatFileSize(rec.size || stored.size || 0))}</div>`;
          return `<div class="receipt-preview-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${safe(rec.name)} (${safe(formatFileSize(rec.size || stored.size || 0))})</strong>
              <button type="button" class="button button-small" data-imaging-file="${safe(rec.id)}">↓ Download</button>
            </div>
            ${preview}
          </div>`;
        }).join('');
      });
    }
  } else if (mode === 'delete-expense') {
    if (!isPracticeOwner()) {
      showToast('Only a Practice owner can delete expense records.');
      return;
    }
    const expense = (data.accountingExpenses || []).find((item) => item.id === recordId);
    if (!expense) {
      showToast('This expense record could not be found.');
      return;
    }
    document.getElementById('modal-eyebrow').textContent = 'REMOVE EXPENSE';
    document.getElementById('modal-title').textContent = 'Delete expense record';
    submitButton.textContent = 'Delete expense';
    formFields.innerHTML = `<p class="payment-context full">Remove <strong>${safe(expense.title)}</strong> (${safe(expense.category)} · ${moneyPrecise(expense.amount)} on ${safe(formatDate(expense.date, { month: 'short', day: 'numeric', year: 'numeric' }))})? An audit entry will be added to the accounting log.</p>`;
  } else if (mode === 'accounting-budgets') {
    if (!isPracticeOwner()) {
      showToast('Only a Practice owner can edit monthly category budgets.');
      return;
    }
    const budgets = { ...DEFAULT_EXPENSE_BUDGETS, ...(data.accountingBudgets || {}) };
    document.getElementById('modal-eyebrow').textContent = 'BUDGET PLANNING';
    document.getElementById('modal-title').textContent = 'Monthly category budgets';
    submitButton.textContent = 'Save budgets';
    formFields.innerHTML = `<div class="budget-modal-grid full">${EXPENSE_CATEGORIES.map((cat, idx) =>
      field(`budget_${idx}`, `${cat} (₹ / mo)`, 'number', { min: '0', step: '100', value: budgets[cat] ?? 0 })
    ).join('')}</div><p class="field-help full">Used to track monthly variance and over-budget alerts across operational expense categories.</p>`;
  } else if (mode === 'accounting-settings') {
    if (!isPracticeOwner()) {
      showToast('Only a Practice owner can edit cash balances and tax/commission rates.');
      return;
    }
    const settings = { ...DEFAULT_ACCOUNTING_SETTINGS, ...(data.accountingSettings || {}) };
    document.getElementById('modal-eyebrow').textContent = 'RECONCILIATION & RATES';
    document.getElementById('modal-title').textContent = 'Opening balances & reserve rates';
    submitButton.textContent = 'Save settings';
    formFields.innerHTML = field('openingCash', 'Opening cash drawer balance (₹)', 'number', { step: '0.01', value: settings.openingCash ?? 0 }) +
      field('openingBank', 'Opening bank / UPI balance (₹)', 'number', { step: '0.01', value: settings.openingBank ?? 0 }) +
      field('taxReserveRate', 'Estimated tax reserve (%)', 'number', { min: '0', max: '100', step: '0.5', value: settings.taxReserveRate ?? 0 }) +
      field('commissionRate', 'Provider commission pool (%)', 'number', { min: '0', max: '100', step: '0.5', value: settings.commissionRate ?? 0 }) +
      '<p class="field-help full">Opening balances anchor Cash Drawer &amp; Bank Account closing reconciliation. Tax reserve applies to positive operating net; provider commission applies to net patient collections.</p>';
  } else if (mode === 'goal' || mode === 'edit-goal') {
    if (!isPracticeOwner()) {
      showToast('Only a Practice owner can create or edit financial goal targets.');
      return;
    }
    const goal = mode === 'edit-goal'
      ? (data.accountingGoals || []).find((item) => item.id === recordId)
      : null;
    if (mode === 'edit-goal' && !goal) {
      showToast('This goal could not be found.');
      return;
    }
    document.getElementById('modal-eyebrow').textContent = 'FINANCIAL GOALS & TARGETS';
    document.getElementById('modal-title').textContent = goal ? 'Set target & edit goal' : 'Create financial goal';
    submitButton.textContent = goal ? 'Save target' : 'Save goal';
    formFields.innerHTML = field('name', 'Goal name', 'text', { full: true, value: goal?.name, placeholder: 'e.g. Clinic savings, equipment loan, insurance reserve' }) +
      field('type', 'Goal type', 'select', { options: GOAL_TYPES.map((value) => ({ value, label: value, selected: (goal?.type || 'Savings') === value })) }) +
      field('targetAmount', 'Target amount to reach (₹)', 'number', { min: '1', step: '0.01', value: goal?.targetAmount ?? '' }) +
      field('openingAmount', 'Starting / prior balance (₹)', 'number', { required: false, min: '0', step: '0.01', value: goal?.openingAmount ?? 0 }) +
      field('monthlyTarget', 'Monthly planned allocation (₹)', 'number', { required: false, min: '0', step: '0.01', value: goal?.monthlyTarget ?? '' }) +
      field('interestRate', 'Loan interest rate (% APR)', 'number', { required: false, min: '0', max: '100', step: '0.1', value: goal?.interestRate ?? 0 }) +
      field('dueDate', 'Target date (optional)', 'date', { required: false, value: goal?.dueDate || '' }) +
      field('status', 'Goal status', 'select', { options: ['Active', 'Paused'].map((value) => ({ value, label: value, selected: (goal?.status || 'Active') === value })) }) +
      field('notes', 'Notes (optional)', 'textarea', { full: true, required: false, rows: 2, value: goal?.notes, placeholder: 'Lender details, policy number, or savings objective' });
  } else if (mode === 'goal-contribution' || mode === 'goal-withdrawal') {
    if (!canWriteAccounting()) {
      showToast(`${activeOperator().role} access is read-only for goal transfers.`);
      return;
    }
    const goal = (data.accountingGoals || []).find((item) => item.id === recordId);
    if (!goal) {
      showToast('This goal could not be found.');
      return;
    }
    const remaining = goalRemaining(goal);
    const contributed = goalContributed(goal);
    const isWithdraw = mode === 'goal-withdrawal';
    const defaultDate = accountingMonth !== 'all'
      ? (accountingMonth === dateKey(today).slice(0, 7) ? dateKey(today) : `${accountingMonth}-01`)
      : dateKey(today);
    document.getElementById('modal-eyebrow').textContent = isWithdraw ? 'RESERVE WITHDRAWAL' : 'GOAL ALLOCATION';
    document.getElementById('modal-title').textContent = `${isWithdraw ? 'Withdraw / payout' : 'Record payment'} · ${goal.name}`;
    submitButton.textContent = isWithdraw ? 'Save withdrawal' : 'Save contribution';
    const loanFields = goal.type === 'Loan payment'
      ? field('principalAmount', 'Principal portion (₹)', 'number', { required: false, min: '0', step: '0.01', placeholder: 'Auto-calculated if blank' }) +
        field('interestAmount', 'Interest portion (₹)', 'number', { required: false, min: '0', step: '0.01', placeholder: 'Auto-calculated if blank' }) +
        `<p id="loan-split-help" class="field-help full">Optional principal vs. interest split (${Number(goal.interestRate || 0)}% APR). If left blank, interest is estimated from remaining balance or counted as principal.</p>`
      : '';
    formFields.innerHTML = `<p class="payment-context full">${safe(goal.type)} · Target: <strong>${moneyPrecise(goal.targetAmount)}</strong><br>Funded / principal paid: <strong>${moneyPrecise(contributed)}</strong> · Remaining: <strong>${moneyPrecise(remaining)}</strong></p>` +
      field('entryType', 'Transaction type', 'select', { options: [{ value: 'contribution', label: 'Contribution / payment', selected: !isWithdraw }, { value: 'withdrawal', label: 'Withdrawal / payout', selected: isWithdraw }] }) +
      field('amount', 'Amount (₹)', 'number', { min: '0.01', step: '0.01', value: isWithdraw ? '' : (goal.monthlyTarget || (remaining > 0 ? remaining : '')) }) +
      field('date', 'Date', 'date', { value: defaultDate }) +
      field('method', 'Payment / transfer method', 'select', { options: ['Bank transfer', 'UPI', 'Auto-debit', 'Card', 'Cheque', 'Cash', 'Other'].map((value) => ({ value, label: value })) }) +
      loanFields +
      field('note', 'Note (optional)', 'textarea', { full: true, required: false, rows: 2, placeholder: isWithdraw ? 'e.g. Insurance renewal payout or emergency repair draw' : 'e.g. Monthly loan installment or reserve transfer' });
  } else if (mode === 'edit-goal-entry') {
    if (!canWriteAccounting()) {
      showToast(`${activeOperator().role} access cannot edit goal entries.`);
      return;
    }
    const entry = (data.accountingGoalEntries || []).find((item) => item.id === recordId);
    const goal = entry ? (data.accountingGoals || []).find((g) => g.id === entry.goalId) : null;
    if (!entry) {
      showToast('This goal history entry could not be found.');
      return;
    }
    document.getElementById('modal-eyebrow').textContent = 'EDIT GOAL ENTRY';
    document.getElementById('modal-title').textContent = `Edit entry · ${goal?.name || 'Financial goal'}`;
    submitButton.textContent = 'Save changes';
    const loanFields = goal?.type === 'Loan payment'
      ? field('principalAmount', 'Principal portion (₹)', 'number', { required: false, min: '0', step: '0.01', value: entry.principalAmount ?? '' }) +
        field('interestAmount', 'Interest portion (₹)', 'number', { required: false, min: '0', step: '0.01', value: entry.interestAmount ?? '' }) +
        '<p id="loan-split-help" class="field-help full">Principal + interest must equal the payment amount when both are specified.</p>'
      : '';
    formFields.innerHTML = field('entryType', 'Transaction type', 'select', { options: [{ value: 'contribution', label: 'Contribution / payment', selected: entry.entryType !== 'withdrawal' }, { value: 'withdrawal', label: 'Withdrawal / payout', selected: entry.entryType === 'withdrawal' }] }) +
      field('amount', 'Amount (₹)', 'number', { min: '0.01', step: '0.01', value: entry.amount }) +
      field('date', 'Date', 'date', { value: entry.date }) +
      field('method', 'Payment / transfer method', 'select', { options: ['Bank transfer', 'UPI', 'Auto-debit', 'Card', 'Cheque', 'Cash', 'Other'].map((value) => ({ value, label: value, selected: (entry.method || 'Bank transfer') === value })) }) +
      loanFields +
      field('note', 'Note (optional)', 'textarea', { full: true, required: false, rows: 2, value: entry.note });
  } else if (mode === 'delete-goal-entry') {
    if (!isPracticeOwner()) {
      showToast('Only a Practice owner can delete goal history entries.');
      return;
    }
    const entry = (data.accountingGoalEntries || []).find((item) => item.id === recordId);
    const goal = entry ? (data.accountingGoals || []).find((g) => g.id === entry.goalId) : null;
    if (!entry) {
      showToast('This goal history entry could not be found.');
      return;
    }
    document.getElementById('modal-eyebrow').textContent = 'REMOVE GOAL ENTRY';
    document.getElementById('modal-title').textContent = 'Delete goal history entry';
    submitButton.textContent = 'Delete entry';
    formFields.innerHTML = `<p class="payment-context full">Delete ${entry.entryType === 'withdrawal' ? 'withdrawal' : 'contribution'} of <strong>${moneyPrecise(entry.amount)}</strong> on ${safe(formatDate(entry.date, { month: 'short', day: 'numeric', year: 'numeric' }))} from <strong>${safe(goal?.name || 'Goal')}</strong>? Goal progress will recalculate immediately.</p>`;
  } else if (mode === 'delete-goal') {
    if (!isPracticeOwner()) {
      showToast('Only a Practice owner can delete financial goals.');
      return;
    }
    const goal = (data.accountingGoals || []).find((item) => item.id === recordId);
    if (!goal) {
      showToast('This goal could not be found.');
      return;
    }
    document.getElementById('modal-eyebrow').textContent = 'REMOVE GOAL';
    document.getElementById('modal-title').textContent = 'Delete financial goal';
    submitButton.textContent = 'Delete goal';
    formFields.innerHTML = `<p class="payment-context full">Remove <strong>${safe(goal.name)}</strong> (${moneyPrecise(goal.targetAmount)} target)? Existing contribution history rows will be removed and logged in the accounting audit.</p>`;
  } else if (mode === 'sign-prescription') {
    const prescription = data.prescriptions.find((item) => item.id === recordId);
    if (!prescription) {
      showToast('This prescription record could not be found.');
      return;
    }
    const patient = patientById(prescription.patientId);
    const settings = stampSettings();
    const signer = prescription.signedBy || prescription.prescriber || PRIMARY_PROVIDER;
    const savedSig = prescription.signatureSnapshot || providerSignature(signer);
    const signerTitleDefault = prescription.signedByTitle || [settings.prescriberTitle, settings.prescriberRegNo ? `Reg: ${settings.prescriberRegNo}` : ''].filter(Boolean).join(' · ');
    document.getElementById('modal-eyebrow').textContent = 'CLINICIAN VERIFICATION';
    document.getElementById('modal-title').textContent = `Sign & stamp prescription · ${prescription.rxCode || prescription.id.toUpperCase()}`;
    submitButton.textContent = 'Sign & stamp Rx';
    formFields.innerHTML = `<p class="payment-context full"><strong>${safe(patient?.name || 'Patient')}</strong> · ${safe(prescription.medication || 'Medication')}${prescription.strength && prescription.strength !== 'Not specified' ? ` (${safe(prescription.strength)})` : ''}</p>` +
      field('signerName', 'Signing clinician', 'select', {
        options: clinicalProviders().map((value) => ({ value, label: value, selected: value === signer }))
      }) +
      field('signerTitle', 'Qualification / Reg. no.', 'text', { required: false, value: signerTitleDefault, placeholder: 'MDS · Prosthetic Dentistry' }) +
      `<div class="field full signature-pad-wrap">
        <label>Draw clinician signature ${savedSig ? '(or leave blank to apply saved signature)' : '(optional — defaults to clinician script signature)'}</label>
        <canvas id="modal-signature-pad" class="signature-pad-canvas" aria-label="Draw prescription signature"></canvas>
        <div class="signature-pad-controls">
          <button type="button" class="button button-small" data-action="clear-modal-signature-pad">Clear pad</button>
          ${savedSig ? '<span class="table-sub">Saved signature will be applied unless you draw a new one above.</span>' : ''}
        </div>
      </div>` +
      `<div class="field full stamp-preview-card">
        <small class="table-sub">Official stamp to be affixed:</small>
        ${clinicStampMarkup({ centerLabel: 'SIGNED Rx' })}
        ${savedSig ? `<div class="signature-preview-frame"><img class="edoc-signature-img" src="${safe(savedSig)}" alt="Saved clinician signature"></div>` : ''}
      </div>` +
      `<label class="receipt-chip full"><input type="checkbox" name="activateRx" value="1" ${(prescription.status || 'Draft') === 'Draft' ? 'checked' : ''}> Mark prescription status as Active after signing &amp; stamping</label>`;
  } else if (mode === 'preview-document') {
    const payload = activeDocPreview;
    if (!payload) {
      showToast('This electronic document could not be loaded.');
      return;
    }
    document.getElementById('modal-eyebrow').textContent = `ELECTRONIC ${String(payload.docType || 'DOCUMENT').toUpperCase()}`;
    document.getElementById('modal-title').textContent = `${payload.docCode} · ${payload.patientName}`;
    submitButton.hidden = true;
    const isUnsignedRx = payload.docType === 'Prescription' && !payload.stamped;
    formFields.innerHTML = `<div class="edoc-preview-stage full">${payload.sheetHtml}</div>
      <section class="edoc-share-panel full">
        <h4>Forward or share this electronic ${safe(String(payload.docType || 'document').toLowerCase())}</h4>
        <div class="edoc-share-row">
          <div class="field"><label for="edoc-recipient-email">Patient email address</label><input id="edoc-recipient-email" type="email" value="${safe(payload.patientEmail)}" placeholder="patient@example.com"></div>
          <div class="edoc-share-actions">
            <button type="button" class="button button-small button-primary" data-edoc-email-send>✉ Send email</button>
            <a id="edoc-mailto-link" class="button button-small button-mailto" href="${safe(buildMailtoHref(payload.patientEmail, payload.subject, payload.textBody))}" data-edoc-mailto>Open email app</a>
          </div>
        </div>
        <div class="edoc-share-row">
          <div class="field"><label for="edoc-recipient-phone">WhatsApp phone number</label><input id="edoc-recipient-phone" type="tel" value="${safe(payload.patientPhone)}" placeholder="+91 98765 43210"></div>
          <div class="edoc-share-actions">
            <a id="edoc-whatsapp-link" class="button button-small button-whatsapp" href="${safe(buildWhatsAppHref(payload.patientPhone, payload.textBody))}" target="_blank" rel="noopener noreferrer" data-edoc-whatsapp>Share on WhatsApp ↗</a>
          </div>
        </div>
        <div id="edoc-email-status" class="edoc-delivery-status" aria-live="polite"></div>
        <div class="edoc-share-actions">
          ${isUnsignedRx ? `<button type="button" class="button button-small button-primary" data-prescription-sign="${safe(payload.recordId)}">✒ Sign &amp; stamp Rx</button>` : ''}
          <button type="button" class="button button-small" data-edoc-print>⎙ Print / Save PDF</button>
          <button type="button" class="button button-small" data-edoc-copy>⎘ Copy text summary</button>
          ${payload.patientId && patientById(payload.patientId) ? `<button type="button" class="button button-small" data-open-edoc-chart="${safe(payload.patientId)}">Open patient file</button>` : ''}
        </div>
      </section>`;
  } else {
    const prefill = mode === 'appointment' ? pendingEnquiryBooking : null;
    if (mode !== 'appointment') pendingEnquiryBooking = null;
    document.getElementById('modal-eyebrow').textContent = prefill ? 'WEBSITE REQUEST → SCHEDULE' : 'SCHEDULE';
    document.getElementById('modal-title').textContent = 'Book an appointment';
    document.getElementById('form-submit').innerHTML = 'Save appointment <span>↗</span>';
    formFields.innerHTML = appointmentFields({
      patientId: prefill?.patientId || activePatientId,
      procedure: prefill?.procedure || '',
      date: appointmentDate >= todayValue ? appointmentDate : todayValue,
      time: '09:00',
      duration: 30
    }, { minimumDate: true });
  }
  modal.showModal();
  syncHomeVisitFields();
  syncLoanSplitFields();
  if (mode === 'sign-prescription') {
    initSignaturePadCanvas('modal-signature-pad');
  }
  const first = formFields.querySelector('input, select, textarea');
  if (first) first.focus();
}

function showFormError(message) {
  document.getElementById('form-error').textContent = message;
}

function showToast(message) {
  const toast = document.getElementById('app-toast');
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3500);
}

document.addEventListener('input', (event) => {
  if (event.target.matches('[data-inbox-search]')) {
    whatsappInboxSearch = event.target.value;
    const term = whatsappInboxSearch.trim().toLocaleLowerCase();
    const list = document.querySelector('.inbox-conversation-items');
    if (!list) return;
    const rows = [...list.querySelectorAll('[data-inbox-conversation]')];
    let matching = 0;
    rows.forEach((row) => {
      const matches = String(row.dataset.search || '').includes(term);
      row.hidden = !matches;
      if (matches) matching += 1;
    });
    const empty = list.querySelector('[data-inbox-empty]');
    if (empty) {
      empty.hidden = matching > 0;
      empty.textContent = rows.length ? 'No matching conversations.' : 'No conversations in this view.';
    }
    const count = document.querySelector('[data-inbox-count]');
    if (count) count.textContent = `${matching} ${matching === 1 ? 'conversation' : 'conversations'}`;
    return;
  }
  if (event.target.id !== 'whatsapp-inbox-text') return;
  whatsappInboxReplyDraft = event.target.value;
  event.target.style.height = 'auto';
  event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    const emojiPicker = document.querySelector('[data-inbox-emoji-picker]');
    if (emojiPicker && !emojiPicker.hidden) {
      emojiPicker.hidden = true;
      const emojiToggle = document.querySelector('[data-inbox-emoji-toggle]');
      emojiToggle?.setAttribute('aria-expanded', 'false');
      emojiToggle?.focus();
    }
  }
  if (event.target.id !== 'whatsapp-inbox-text' || event.key !== 'Enter'
    || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (event.target.value.trim()) event.target.form.requestSubmit();
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (form.id === 'profile-form') {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    const nextProfile = {
      name: String(values.name || '').trim(),
      email: String(values.email || '').trim(),
      phone: String(values.phone || '').trim(),
      photo: profilePhotoDraft === null ? profile.photo : profilePhotoDraft
    };
    if (!nextProfile.name) {
      showToast('Enter your name before saving.');
      form.elements.name.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextProfile.email)) {
      showToast('Enter a valid email address before saving.');
      form.elements.email.focus();
      return;
    }
    if (!saveProfile(nextProfile)) return;
    profile = nextProfile;
    profilePhotoDraft = null;
    render();
    showToast('Profile saved in this browser.');
    return;
  }
  if (form.id === 'settings-form') {
    event.preventDefault();
    const nextPreferences = {
      billingReminders: form.elements.billingReminders.checked,
      appointmentReminders: form.elements.appointmentReminders.checked,
      weeklySummary: form.elements.weeklySummary.checked
    };
    if (!savePreferences(nextPreferences)) return;
    preferences = nextPreferences;
    render();
    showToast('Preferences saved in this browser.');
    return;
  }
  if (form.id === 'stamp-settings-form') {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    const current = stampSettings();
    const padCanvas = document.getElementById('profile-signature-pad');
    const nextSignatures = { ...current.signaturesByProvider };
    if (padCanvas && padCanvas.dataset.dirty === '1') {
      nextSignatures[PRIMARY_PROVIDER] = padCanvas.toDataURL('image/png');
    }
    data.clinicStampSettings = {
      ...current,
      clinicName: String(values.clinicName || current.clinicName).trim() || DEFAULT_STAMP_SETTINGS.clinicName,
      clinicAddress: String(values.clinicAddress || current.clinicAddress).trim() || DEFAULT_STAMP_SETTINGS.clinicAddress,
      clinicPhone: String(values.clinicPhone || '').trim(),
      clinicEmail: String(values.clinicEmail || '').trim(),
      clinicRegNo: String(values.clinicRegNo || '').trim(),
      stampTitle: String(values.stampTitle || current.stampTitle).trim() || DEFAULT_STAMP_SETTINGS.stampTitle,
      stampSubtitle: String(values.stampSubtitle || current.stampSubtitle).trim() || DEFAULT_STAMP_SETTINGS.stampSubtitle,
      stampColor: /^#[0-9a-f]{3,8}$/i.test(String(values.stampColor || '')) ? values.stampColor : DEFAULT_STAMP_SETTINGS.stampColor,
      prescriberTitle: String(values.prescriberTitle || '').trim(),
      prescriberRegNo: String(values.prescriberRegNo || '').trim(),
      signaturesByProvider: nextSignatures
    };
    if (saveData(canWriteAccounting() ? 'documents' : '')) {
      render();
      showToast('Electronic signature & clinic stamp settings saved.');
    }
  }
});

function resizeUploadToDataUrl(file, maxWidth, maxHeight, mimeType = 'image/png', callback) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    showToast('Choose a JPG, PNG, or WebP image.');
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    showToast('Choose an image smaller than 5 MB.');
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => showToast('The selected image could not be read.');
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => showToast('The selected image could not be opened.');
    img.onload = () => {
      const scale = Math.min(maxWidth / Math.max(1, img.naturalWidth), maxHeight / Math.max(1, img.naturalHeight), 1);
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      callback(canvas.toDataURL(mimeType));
    };
    img.src = typeof reader.result === 'string' ? reader.result : '';
  };
  reader.readAsDataURL(file);
}

document.addEventListener('change', (event) => {
  const input = event.target;
  if (input.id === 'clinic-stamp-image-input') {
    const file = input.files && input.files[0];
    if (!file) return;
    resizeUploadToDataUrl(file, 260, 260, 'image/png', (dataUrl) => {
      const current = stampSettings();
      data.clinicStampSettings = { ...current, stampImage: dataUrl };
      if (saveData(canWriteAccounting() ? 'documents' : '')) {
        render();
        showToast('Custom clinic stamp image uploaded.');
      }
      input.value = '';
    });
    return;
  }
  if (input.id === 'signature-upload-input') {
    const file = input.files && input.files[0];
    if (!file) return;
    resizeUploadToDataUrl(file, 420, 140, 'image/png', (dataUrl) => {
      const current = stampSettings();
      data.clinicStampSettings = {
        ...current,
        signaturesByProvider: { ...current.signaturesByProvider, [PRIMARY_PROVIDER]: dataUrl }
      };
      if (saveData(canWriteAccounting() ? 'documents' : '')) {
        render();
        showToast('Clinician signature image saved.');
      }
      input.value = '';
    });
    return;
  }
  if (input.id !== 'profile-image-input') return;
  const file = input.files && input.files[0];
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    input.value = '';
    showToast('Choose a JPG, PNG, or WebP image.');
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    input.value = '';
    showToast('Choose an image smaller than 5 MB.');
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => {
    console.error('Unable to read the selected profile picture.', reader.error);
    input.value = '';
    showToast('The selected picture could not be read.');
  };
  reader.onload = () => {
    const image = new Image();
    image.onerror = () => {
      input.value = '';
      showToast('The selected picture could not be opened.');
    };
    image.onload = () => {
      const canvas = document.createElement('canvas');
      const size = 320;
      const crop = Math.min(image.naturalWidth, image.naturalHeight);
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context || !crop) {
        input.value = '';
        showToast('The selected picture could not be processed.');
        return;
      }
      context.drawImage(
        image,
        (image.naturalWidth - crop) / 2,
        (image.naturalHeight - crop) / 2,
        crop,
        crop,
        0,
        0,
        size,
        size
      );
      try {
        profilePhotoDraft = canvas.toDataURL('image/jpeg', 0.82);
        renderProfileImagePreview();
        showToast('Picture preview updated. Save your profile to keep it.');
      } catch (error) {
        console.error('Unable to prepare the selected profile picture.', error);
        showToast('The selected picture could not be saved.');
      }
      input.value = '';
    };
    image.src = typeof reader.result === 'string' ? reader.result : '';
  };
  reader.readAsDataURL(file);
});

document.addEventListener('keydown', (event) => {
  const activeTab = event.target instanceof Element ? event.target.closest('[data-profile-tab]') : null;
  if (!activeTab) return;
  const tabs = Array.from(document.querySelectorAll('[data-profile-tab]'));
  const currentIndex = tabs.indexOf(activeTab);
  let nextIndex = -1;
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
  if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
  if (event.key === 'Home') nextIndex = 0;
  if (event.key === 'End') nextIndex = tabs.length - 1;
  if (nextIndex < 0) return;
  event.preventDefault();
  tabs[nextIndex].focus();
  tabs[nextIndex].click();
});
document.addEventListener('click', (event) => {
  const accountToggle = event.target.closest('[data-account-menu-toggle]');
  if (accountToggle) {
    const dropdown = document.getElementById('account-dropdown');
    setAccountDropdownOpen(dropdown.hidden);
    return;
  }
  if (!event.target.closest('.account-menu')) setAccountDropdownOpen(false);
  if (event.target.closest('#tab-more')) {
    setSidebarOpen(!document.getElementById('sidebar').classList.contains('open'));
    return;
  }
  const moreToggle = event.target.closest('.more-toggle');
  if (moreToggle) {
    event.preventDefault();
    const menu = moreToggle.parentElement.querySelector('.more-menu');
    const willOpen = !menu.classList.contains('open');
    document.querySelectorAll('.more-menu.open').forEach((item) => item.classList.remove('open'));
    document.querySelectorAll('.more-toggle[aria-expanded="true"]').forEach((item) => item.setAttribute('aria-expanded', 'false'));
    menu.classList.toggle('open', willOpen);
    moreToggle.setAttribute('aria-expanded', String(willOpen));
    return;
  }
  if (!event.target.closest('.more-menu')) {
    document.querySelectorAll('.more-menu.open').forEach((item) => item.classList.remove('open'));
    document.querySelectorAll('.more-toggle[aria-expanded="true"]').forEach((item) => item.setAttribute('aria-expanded', 'false'));
  }
  if (isPhone()) {
    const row = event.target.closest('.table-wrap tbody tr');
    if (row && !event.target.closest('button, a, input, select, textarea')) {
      const alreadyHandled = row.hasAttribute('data-invoice-row') || row.hasAttribute('data-inventory-index');
      const opener = row.querySelector('[data-open-chart], [data-account-open], [data-open-invoice], .inventory-item-link');
      if (!alreadyHandled && opener) {
        opener.click();
        return;
      }
    }
  }
  const dayProviderButton = event.target.closest('[data-day-provider]');
  if (dayProviderButton) {
    dayProvider = dayProviderButton.dataset.dayProvider;
    render();
    return;
  }
  const addInvoiceLine = event.target.closest('[data-add-invoice-line]');
  if (addInvoiceLine && (modalMode === 'invoice' || modalMode === 'edit-invoice')) {
    const items = collectInvoiceLines();
    items.push({ description: '', quantity: 1, unitPrice: 0 });
    resetInvoiceLineEditor(items);
    return;
  }
  const removeInvoiceLine = event.target.closest('[data-remove-invoice-line]');
  if (removeInvoiceLine && (modalMode === 'invoice' || modalMode === 'edit-invoice')) {
    const items = collectInvoiceLines();
    if (items.length > 1) items.splice(Number(removeInvoiceLine.dataset.removeInvoiceLine), 1);
    resetInvoiceLineEditor(items);
    return;
  }
  const notificationPanel = document.getElementById('billing-notification-panel');
  const notificationToggle = event.target.closest('[data-billing-notifications]');
  if (notificationToggle) {
    notificationPanel.hidden = !notificationPanel.hidden;
    notificationToggle.setAttribute('aria-expanded', String(!notificationPanel.hidden));
    return;
  }
  const reminderFilterButton = event.target.closest('[data-reminder-filter]');
  if (reminderFilterButton) {
    reminderFilter = reminderFilterButton.dataset.reminderFilter;
    renderBillingNotifications();
    return;
  }
  const billingFollowup = event.target.closest('[data-billing-followup]');
  if (billingFollowup) {
    openModal('billing-followup', billingFollowup.dataset.billingFollowup);
    return;
  }
  const notificationInvoice = event.target.closest('[data-billing-notification-invoice]');
  if (notificationInvoice) {
    const invoice = data.invoices.find((item) => item.id === notificationInvoice.dataset.billingNotificationInvoice);
    if (!invoice) {
      showToast('This invoice could not be found.');
      return;
    }
    activeBillingPatientId = invoice.patientId;
    activeBillingInvoiceId = invoice.id;
    billingPatientTab = 'invoices';
    activePage = 'billing-patient';
    notificationPanel.hidden = true;
    document.querySelector('[data-billing-notifications]').setAttribute('aria-expanded', 'false');
    render();
    openModal('invoice-summary', invoice.id);
    return;
  }
  if (!event.target.closest('.billing-notification') && !notificationPanel.hidden) {
    notificationPanel.hidden = true;
    document.querySelector('[data-billing-notifications]').setAttribute('aria-expanded', 'false');
  }
  const imagingFile = event.target.closest('[data-imaging-file]');
  if (imagingFile) {
    downloadImagingFile(imagingFile.dataset.imagingFile);
    return;
  }
  const inventoryPageLink = event.target.closest('[data-inventory-open-page]');
  if (inventoryPageLink) {
    event.preventDefault();
    const inventoryIndex = Number(inventoryPageLink.dataset.inventoryOpenPage);
    if (!Number.isInteger(inventoryIndex) || !data.inventory[inventoryIndex]) {
      showToast('This inventory item could not be found.');
      return;
    }
    if (modal.open) modal.close();
    activeInventoryIndex = inventoryIndex;
    inventoryItemTab = 'overview';
    activePage = 'inventory-item';
    render();
    return;
  }
  const invoicePageLink = event.target.closest('[data-invoice-open-page]');
  if (invoicePageLink) {
    const invoice = data.invoices.find((item) => item.id === invoicePageLink.dataset.invoiceOpenPage);
    if (!invoice) {
      showToast('This invoice could not be found.');
      return;
    }
    if (modal.open) modal.close();
    activeBillingPatientId = invoice.patientId;
    activeBillingInvoiceId = invoice.id;
    billingPatientTab = 'invoices';
    activePage = 'billing-patient';
    render();
    return;
  }
  const accountOpen = event.target.closest('[data-account-open]');
  if (accountOpen) {
    activeBillingPatientId = accountOpen.dataset.accountOpen;
    activeBillingInvoiceId = '';
    billingPatientTab = 'invoices';
    activePage = 'billing-patient';
    render();
    return;
  }
  const accountPay = event.target.closest('[data-account-pay]');
  if (accountPay) {
    const invoice = data.invoices.find((item) => item.id === accountPay.dataset.accountPay);
    if (!invoice) return showToast('This invoice could not be found.');
    paymentReturnPage = 'billing';
    openModal('payment', invoice.id);
    return;
  }
  const invoiceLink = event.target.closest('[data-open-invoice]');
  if (invoiceLink) {
    openModal('invoice-summary', invoiceLink.dataset.openInvoice);
    return;
  }
  const printInvoiceButton = event.target.closest('[data-print-invoice]');
  if (printInvoiceButton) {
    const invoice = data.invoices.find((item) => item.id === printInvoiceButton.dataset.printInvoice);
    if (!invoice) return showToast('This invoice could not be found.');
    printBillingDocument(invoice);
    return;
  }
  const printReceiptButton = event.target.closest('[data-print-receipt]');
  if (printReceiptButton) {
    const payment = data.payments.find((item) => item.id === printReceiptButton.dataset.printReceipt);
    const invoice = data.invoices.find((item) => item.id === payment?.invoiceId);
    if (!payment || !invoice) return showToast('This payment receipt could not be found.');
    printBillingDocument(invoice, payment);
    return;
  }
  const docInvoiceButton = event.target.closest('[data-doc-invoice]');
  if (docInvoiceButton) {
    const invoice = data.invoices.find((item) => item.id === docInvoiceButton.dataset.docInvoice);
    if (!invoice) return showToast('This invoice could not be found.');
    activeDocPreview = buildBillingDocPayload(invoice);
    if (modal.open) modal.close();
    openModal('preview-document', invoice.id);
    return;
  }
  const docReceiptButton = event.target.closest('[data-doc-receipt]');
  if (docReceiptButton) {
    const payment = data.payments.find((item) => item.id === docReceiptButton.dataset.docReceipt);
    const invoice = data.invoices.find((item) => item.id === payment?.invoiceId);
    if (!payment || !invoice) return showToast('This payment receipt could not be found.');
    activeDocPreview = buildBillingDocPayload(invoice, payment);
    if (modal.open) modal.close();
    openModal('preview-document', payment.id);
    return;
  }
  const docRxButton = event.target.closest('[data-doc-prescription]');
  if (docRxButton) {
    const rx = data.prescriptions.find((item) => item.id === docRxButton.dataset.docPrescription);
    if (!rx) return showToast('This prescription could not be found.');
    activeDocPreview = buildPrescriptionDocPayload(rx);
    if (modal.open) modal.close();
    openModal('preview-document', rx.id);
    return;
  }
  const signRxButton = event.target.closest('[data-prescription-sign]');
  if (signRxButton) {
    if (modal.open) modal.close();
    openModal('sign-prescription', signRxButton.dataset.prescriptionSign);
    return;
  }
  const openEdocRecordButton = event.target.closest('[data-open-edoc-record]');
  if (openEdocRecordButton) {
    let docType = openEdocRecordButton.dataset.docType || '';
    let recordId = openEdocRecordButton.dataset.openEdocRecord || '';
    if (!docType && recordId.includes(':')) {
      const idx = recordId.indexOf(':');
      docType = recordId.slice(0, idx);
      recordId = recordId.slice(idx + 1);
    }
    if (docType === 'Prescription') {
      const rx = data.prescriptions.find((item) => item.id === recordId);
      if (!rx) return showToast('This prescription could not be found.');
      activeDocPreview = buildPrescriptionDocPayload(rx);
      openModal('preview-document', rx.id);
    } else if (docType === 'Invoice') {
      const invoice = data.invoices.find((item) => item.id === recordId);
      if (!invoice) return showToast('This invoice could not be found.');
      activeDocPreview = buildBillingDocPayload(invoice);
      openModal('preview-document', invoice.id);
    } else if (docType === 'Receipt') {
      const payment = data.payments.find((item) => item.id === recordId);
      const invoice = data.invoices.find((item) => item.id === payment?.invoiceId);
      if (!payment || !invoice) return showToast('This receipt could not be found.');
      activeDocPreview = buildBillingDocPayload(invoice, payment);
      openModal('preview-document', payment.id);
    }
    return;
  }
  const openEdocChartButton = event.target.closest('[data-open-edoc-chart]');
  if (openEdocChartButton) {
    const pid = openEdocChartButton.dataset.openEdocChart;
    if (patientById(pid)) {
      if (modal.open) modal.close();
      activePatientId = pid;
      patientChartTab = 'documents';
      activeTooth = '';
      activePage = 'chart';
      render();
    }
    return;
  }
  const emailSendButton = event.target.closest('[data-edoc-email-send]');
  if (emailSendButton && activeDocPreview) {
    const emailInput = document.getElementById('edoc-recipient-email');
    const statusEl = document.getElementById('edoc-email-status');
    const toEmail = String(emailInput?.value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      if (statusEl) statusEl.textContent = 'Enter a valid patient email address first.';
      emailInput?.focus();
      return;
    }
    emailSendButton.disabled = true;
    emailSendButton.textContent = 'Sending…';
    if (statusEl) statusEl.textContent = 'Sending electronic document email…';
    const operator = activeOperator();
    void apiFetch('/api/send-document', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toEmail,
        subject: activeDocPreview.subject,
        textBody: activeDocPreview.textBody,
        htmlBody: activeDocPreview.htmlBody,
        docType: activeDocPreview.docType,
        recordId: activeDocPreview.recordId,
        docCode: activeDocPreview.docCode,
        title: activeDocPreview.title,
        patientId: activeDocPreview.patientId,
        patientName: activeDocPreview.patientName,
        signedBy: activeDocPreview.signedBy,
        stamped: activeDocPreview.stamped,
        summary: activeDocPreview.summary,
        actorName: operator.name,
        actorRole: operator.role
      })
    }).then(async (res) => {
      const payload = await res.json().catch(() => null);
      if (payload?.logEntry) {
        mergeElectronicDocEntry(payload.logEntry);
        saveData(canWriteAccounting() ? 'documents' : '');
      }
      if (res.ok && payload?.ok && payload.emailed) {
        if (statusEl) statusEl.textContent = `✓ Sent to ${toEmail} and recorded in Electronic docs & Patient file.`;
        showToast(`Email sent to ${toEmail}.`);
      } else if (res.ok && payload?.logged) {
        if (statusEl) statusEl.textContent = `Server mail transport is not configured here, so this send attempt was logged. Click "Open email app" next to this button to send from ${toEmail ? 'your mail client' : 'email app'}.`;
        showToast('Logged send attempt — click "Open email app" to send via your mail app.');
      } else {
        const msg = payload?.error || 'Could not deliver email from the server.';
        if (statusEl) statusEl.textContent = `${msg} You can still use "Open email app" next to this button.`;
        showToast(msg);
      }
    }).catch(() => {
      recordElectronicDocLog({
        patientId: activeDocPreview.patientId,
        patientName: activeDocPreview.patientName,
        docType: activeDocPreview.docType,
        recordId: activeDocPreview.recordId,
        docCode: activeDocPreview.docCode,
        title: activeDocPreview.title,
        channel: 'Email',
        recipient: toEmail,
        status: 'Email transport unavailable',
        signedBy: activeDocPreview.signedBy,
        stamped: activeDocPreview.stamped,
        summary: activeDocPreview.summary
      });
      if (statusEl) statusEl.textContent = 'Server email endpoint unavailable — logged locally. Use "Open email app" next to this button.';
      showToast('Use "Open email app" to send directly.');
    }).finally(() => {
      emailSendButton.disabled = false;
      emailSendButton.textContent = '✉ Send email';
      if (activePage === 'documents' || activePage === 'chart') render();
    });
    return;
  }
  const whatsappLink = event.target.closest('[data-edoc-whatsapp]');
  if (whatsappLink && activeDocPreview) {
    const phoneInput = document.getElementById('edoc-recipient-phone');
    const phone = String(phoneInput?.value || activeDocPreview.patientPhone || '').trim();
    whatsappLink.href = buildWhatsAppHref(phone, activeDocPreview.textBody);
    recordElectronicDocLog({
      patientId: activeDocPreview.patientId,
      patientName: activeDocPreview.patientName,
      docType: activeDocPreview.docType,
      recordId: activeDocPreview.recordId,
      docCode: activeDocPreview.docCode,
      title: activeDocPreview.title,
      channel: 'WhatsApp',
      recipient: phone || 'WhatsApp contact picker',
      status: 'Shared via WhatsApp',
      signedBy: activeDocPreview.signedBy,
      stamped: activeDocPreview.stamped,
      summary: activeDocPreview.summary
    });
    const statusEl = document.getElementById('edoc-email-status');
    if (statusEl) statusEl.textContent = `✓ WhatsApp share opened & logged for ${activeDocPreview.patientName}.`;
    return;
  }
  const mailtoLink = event.target.closest('[data-edoc-mailto]');
  if (mailtoLink && activeDocPreview) {
    const emailInput = document.getElementById('edoc-recipient-email');
    const toEmail = String(emailInput?.value || activeDocPreview.patientEmail || '').trim();
    mailtoLink.href = buildMailtoHref(toEmail, activeDocPreview.subject, activeDocPreview.textBody);
    recordElectronicDocLog({
      patientId: activeDocPreview.patientId,
      patientName: activeDocPreview.patientName,
      docType: activeDocPreview.docType,
      recordId: activeDocPreview.recordId,
      docCode: activeDocPreview.docCode,
      title: activeDocPreview.title,
      channel: 'Email',
      recipient: toEmail || 'Mail app draft',
      status: 'Opened email app',
      signedBy: activeDocPreview.signedBy,
      stamped: activeDocPreview.stamped,
      summary: activeDocPreview.summary
    });
    const statusEl = document.getElementById('edoc-email-status');
    if (statusEl) statusEl.textContent = '✓ Opened in email app & logged to patient file.';
    return;
  }
  const copyEdocBtn = event.target.closest('[data-edoc-copy]');
  if (copyEdocBtn && activeDocPreview) {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(activeDocPreview.textBody).then(() => showToast('Document summary copied to clipboard.'));
    } else {
      showToast('Clipboard copy unavailable in this browser.');
    }
    return;
  }
  const printEdocBtn = event.target.closest('[data-edoc-print]');
  if (printEdocBtn && activeDocPreview) {
    const printSheet = document.getElementById('billing-print-document') || document.createElement('article');
    printSheet.id = 'billing-print-document';
    printSheet.className = 'billing-print-document';
    printSheet.innerHTML = activeDocPreview.sheetHtml;
    if (!printSheet.isConnected) document.body.append(printSheet);
    recordElectronicDocLog({
      patientId: activeDocPreview.patientId,
      patientName: activeDocPreview.patientName,
      docType: activeDocPreview.docType,
      recordId: activeDocPreview.recordId,
      docCode: activeDocPreview.docCode,
      title: activeDocPreview.title,
      channel: 'Print / PDF',
      recipient: activeDocPreview.patientName,
      status: 'Printed / PDF',
      signedBy: activeDocPreview.signedBy,
      stamped: activeDocPreview.stamped,
      summary: activeDocPreview.summary
    });
    window.print();
    return;
  }
  const printStatementButton = event.target.closest('[data-print-patient-statement]');
  if (printStatementButton) {
    printPatientStatement(printStatementButton.dataset.printPatientStatement);
    return;
  }
  const reversePaymentButton = event.target.closest('[data-reverse-payment]');
  if (reversePaymentButton) {
    openModal('reverse-payment', reversePaymentButton.dataset.reversePayment);
    return;
  }
  const invoiceRow = event.target.closest('[data-invoice-row]');
  if (invoiceRow && !event.target.closest('button, a, input, select, textarea')) {
    openModal('invoice-summary', invoiceRow.dataset.invoiceRow);
    return;
  }
  const inventoryItem = event.target.closest('[data-inventory-index]');
  if (inventoryItem) {
    const inventoryIndex = Number(inventoryItem.dataset.inventoryIndex);
    if (!Number.isInteger(inventoryIndex) || !data.inventory[inventoryIndex]) {
      showToast('This inventory item could not be found.');
      return;
    }
    activeInventoryIndex = inventoryIndex;
    openModal('inventory-item', String(inventoryIndex));
    return;
  }
  const chartLink = event.target.closest('[data-open-chart]');
  if (chartLink) {
    activePatientId = chartLink.dataset.openChart;
    patientChartTab = chartLink.dataset.openChartTab || 'summary';
    activeTooth = '';
    activePage = 'chart';
    render();
    return;
  }
  const profileTabButton = event.target.closest('[data-profile-tab]');
  if (profileTabButton) {
    profileTab = profileTabButton.dataset.profileTab;
    document.querySelectorAll('[data-profile-tab]').forEach((tab) => {
      const selected = tab.dataset.profileTab === profileTab;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    document.querySelectorAll('[data-profile-tab-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.profileTabPanel !== profileTab;
    });
    const personalSaveButton = document.querySelector('[data-profile-save]');
    if (personalSaveButton) personalSaveButton.hidden = profileTab !== 'personal';
    if (profileTab === 'stamp') initSignaturePadCanvas('profile-signature-pad');
    return;
  }
  const chartTab = event.target.closest('[data-chart-tab]');
  if (chartTab) {
    patientChartTab = chartTab.dataset.chartTab;
    activeTooth = '';
    render();
    return;
  }
  const billingTab = event.target.closest('[data-billing-view]');
  if (billingTab) {
    billingView = billingTab.dataset.billingView;
    render();
    return;
  }
  const billingPatientTabButton = event.target.closest('[data-billing-patient-view]');
  if (billingPatientTabButton) {
    billingPatientTab = billingPatientTabButton.dataset.billingPatientView;
    render();
    return;
  }
  const reportTab = event.target.closest('[data-report-view]');
  if (reportTab) {
    reportView = reportTab.dataset.reportView;
    render();
    return;
  }
  const teamTab = event.target.closest('[data-team-view]');
  if (teamTab) {
    teamView = teamTab.dataset.teamView;
    render();
    return;
  }
  const accountingTab = event.target.closest('[data-accounting-view]');
  if (accountingTab) {
    accountingView = accountingTab.dataset.accountingView;
    accountingGoalFilterId = '';
    render();
    return;
  }
  const accountingMonthShift = event.target.closest('[data-accounting-month-shift]');
  if (accountingMonthShift && accountingMonth !== 'all') {
    accountingMonth = shiftMonthKey(accountingMonth, Number(accountingMonthShift.dataset.accountingMonthShift));
    render();
    return;
  }
  if (event.target.closest('[data-accounting-month-reset]')) {
    accountingMonth = dateKey(today).slice(0, 7);
    render();
    return;
  }
  const drillButton = event.target.closest('[data-accounting-drill]');
  if (drillButton) {
    const key = drillButton.dataset.accountingDrill;
    accountingInspectRow = accountingInspectRow === key ? '' : key;
    render();
    return;
  }
  if (event.target.closest('[data-accounting-filter-pending]')) {
    accountingView = 'expenses';
    accountingExpenseStatus = 'Pending';
    render();
    return;
  }
  const inspectMonth = event.target.closest('[data-accounting-inspect-month]');
  if (inspectMonth) {
    accountingMonth = inspectMonth.dataset.accountingInspectMonth;
    accountingView = 'overview';
    render();
    return;
  }
  const expenseReceipts = event.target.closest('[data-accounting-expense-receipts]');
  if (expenseReceipts) {
    openModal('view-receipts', expenseReceipts.dataset.accountingExpenseReceipts);
    return;
  }
  const expenseEdit = event.target.closest('[data-accounting-expense-edit]');
  if (expenseEdit) {
    openModal('edit-expense', expenseEdit.dataset.accountingExpenseEdit);
    return;
  }
  const expensePay = event.target.closest('[data-accounting-expense-pay]');
  if (expensePay) {
    if (!canWriteAccounting()) {
      showToast(`${activeOperator().role} access is read-only for expense payments.`);
      return;
    }
    const expense = (data.accountingExpenses || []).find((item) => item.id === expensePay.dataset.accountingExpensePay);
    if (expense) {
      expense.status = 'Paid';
      auditAccounting('Expense marked paid', 'Expense', expense.id, `${expense.title} · ${moneyPrecise(expense.amount)}`);
      if (saveData('expense')) {
        render();
        showToast(`${expense.title} marked paid.`);
      }
    }
    return;
  }
  const expenseDuplicate = event.target.closest('[data-accounting-expense-duplicate]');
  if (expenseDuplicate) {
    if (!canWriteAccounting()) {
      showToast(`${activeOperator().role} access cannot copy expenses.`);
      return;
    }
    const source = (data.accountingExpenses || []).find((item) => item.id === expenseDuplicate.dataset.accountingExpenseDuplicate);
    if (source) {
      const targetDate = dateKey(today);
      const operator = activeOperator();
      const copy = {
        ...source,
        id: `exp-${Date.now()}`,
        date: targetDate,
        dueDate: targetDate,
        status: 'Paid',
        receipts: [],
        createdBy: operator.name,
        createdByRole: operator.role
      };
      data.accountingExpenses.unshift(copy);
      auditAccounting('Expense copied to current month', 'Expense', copy.id, `${copy.title} · ${copy.category} · ${moneyPrecise(copy.amount)}`, targetDate);
      if (saveData('expense')) {
        accountingMonth = monthKeyOf(targetDate);
        render();
        showToast(`Copied "${copy.title}" to ${formatMonthLabel(accountingMonth)}.`);
      }
    }
    return;
  }
  const expenseDelete = event.target.closest('[data-accounting-expense-delete]');
  if (expenseDelete) {
    openModal('delete-expense', expenseDelete.dataset.accountingExpenseDelete);
    return;
  }
  const goalContribute = event.target.closest('[data-accounting-goal-contribute]');
  if (goalContribute) {
    openModal('goal-contribution', goalContribute.dataset.accountingGoalContribute);
    return;
  }
  const goalWithdraw = event.target.closest('[data-accounting-goal-withdraw]');
  if (goalWithdraw) {
    openModal('goal-withdrawal', goalWithdraw.dataset.accountingGoalWithdraw);
    return;
  }
  const goalEdit = event.target.closest('[data-accounting-goal-edit]');
  if (goalEdit) {
    openModal('edit-goal', goalEdit.dataset.accountingGoalEdit);
    return;
  }
  const goalHistory = event.target.closest('[data-accounting-goal-history]');
  if (goalHistory) {
    accountingGoalFilterId = goalHistory.dataset.accountingGoalHistory;
    accountingView = 'goals';
    render();
    return;
  }
  const goalEntryEdit = event.target.closest('[data-accounting-goal-entry-edit]');
  if (goalEntryEdit) {
    openModal('edit-goal-entry', goalEntryEdit.dataset.accountingGoalEntryEdit);
    return;
  }
  const goalEntryDelete = event.target.closest('[data-accounting-goal-entry-delete]');
  if (goalEntryDelete) {
    openModal('delete-goal-entry', goalEntryDelete.dataset.accountingGoalEntryDelete);
    return;
  }
  const goalDelete = event.target.closest('[data-accounting-goal-delete]');
  if (goalDelete) {
    openModal('delete-goal', goalDelete.dataset.accountingGoalDelete);
    return;
  }
  const refreshRescheduleRequests = event.target.closest('[data-refresh-whatsapp-reschedule-requests]');
  if (refreshRescheduleRequests) {
    void loadWhatsAppRescheduleRequests();
    return;
  }
  const handledRescheduleRequest = event.target.closest('[data-complete-whatsapp-reschedule]');
  if (handledRescheduleRequest) {
    void markWhatsAppRescheduleRequestHandled(handledRescheduleRequest.dataset.completeWhatsappReschedule);
    return;
  }
  const bookingConfirmationButton = event.target.closest('[data-send-booking-confirmation]');
  if (bookingConfirmationButton) {
    void sendAppointmentBookingConfirmation(bookingConfirmationButton);
    return;
  }
  const inventoryTab = event.target.closest('[data-inventory-view]');
  if (inventoryTab) {
    inventoryView = inventoryTab.dataset.inventoryView;
    searchQuery = '';
    render();
    return;
  }
  const purchaseTab = event.target.closest('[data-purchase-view]');
  if (purchaseTab) {
    inventoryPurchaseTab = purchaseTab.dataset.purchaseView;
    searchQuery = '';
    render();
    return;
  }
  const itemHistoryTab = event.target.closest('[data-inventory-item-view]');
  if (itemHistoryTab) {
    inventoryItemTab = itemHistoryTab.dataset.inventoryItemView;
    render();
    return;
  }
  const tooth = event.target.closest('[data-tooth]');
  if (tooth) {
    activeTooth = tooth.dataset.tooth;
    render();
    return;
  }
  const appointmentViewButton = event.target.closest('[data-appointment-view]');
  if (appointmentViewButton) {
    appointmentView = appointmentViewButton.dataset.appointmentView;
    render();
    return;
  }
  const calendarDay = event.target.closest('[data-calendar-open-day]');
  if (calendarDay) {
    appointmentDate = calendarDay.dataset.calendarOpenDay;
    activePage = 'overview';
    render();
    return;
  }
  const calendarToday = event.target.closest('[data-calendar-today]');
  if (calendarToday) {
    calendarDate = dateKey(today);
    render();
    return;
  }
  const calendarShift = event.target.closest('[data-calendar-shift]');
  if (calendarShift) {
    const step = Number(calendarShift.dataset.calendarShift);
    if (appointmentView === 'month') {
      const date = new Date(`${calendarDate}T12:00:00`);
      date.setMonth(date.getMonth() + step);
      calendarDate = dateKey(date);
    } else {
      calendarDate = addDays(calendarDate, step * (appointmentView === 'week' ? 7 : 1));
    }
    render();
    return;
  }
  const recallContact = event.target.closest('[data-recall-contact]');
  if (recallContact) {
    openModal('recall', recallContact.dataset.recallContact);
    return;
  }
  const treatmentTab = event.target.closest('[data-treatment-view]');
  if (treatmentTab) {
    treatmentView = treatmentTab.dataset.treatmentView;
    render();
    return;
  }
  const planStatusButton = event.target.closest('[data-plan-status]');
  if (planStatusButton) {
    const plan = data.treatmentPlans.find((item) => item.id === planStatusButton.dataset.planStatus);
    if (plan?.stage === 'In progress') {
      openModal('complete-treatment-plan', plan.id);
      return;
    }
    const transitions = { Proposed: 'Accepted', Accepted: 'In progress' };
    const nextStage = plan && transitions[plan.stage];
    if (plan && nextStage) {
      plan.stage = nextStage;
      treatmentView = 'active';
      saveData();
      render();
    }
    return;
  }
  const editTreatmentPlan = event.target.closest('[data-edit-treatment-plan]');
  if (editTreatmentPlan) {
    openModal('edit-treatment-plan', editTreatmentPlan.dataset.editTreatmentPlan);
    return;
  }
  const editTreatmentNotes = event.target.closest('[data-edit-treatment-notes]');
  if (editTreatmentNotes) {
    openModal('edit-treatment-notes', editTreatmentNotes.dataset.editTreatmentNotes);
    return;
  }
  const prescriptionViewButton = event.target.closest('[data-prescription-view]');
  if (prescriptionViewButton) {
    prescriptionView = prescriptionViewButton.dataset.prescriptionView;
    render();
    return;
  }
  const editPrescription = event.target.closest('[data-prescription-edit]');
  if (editPrescription) {
    openModal('edit-prescription', editPrescription.dataset.prescriptionEdit);
    return;
  }
  const pageButton = event.target.closest('[data-page]');
  if (pageButton) {
    event.preventDefault();
    setAccountDropdownOpen(false);
    if (pageButton.dataset.page === 'whatsapp-inbox' && !canAccessWhatsAppInbox()) {
      showToast('Ask the Practice owner to enable your WhatsApp inbox access.');
      return;
    }
    if (pageButton.dataset.page !== 'profile') profilePhotoDraft = null;
    activePage = pageButton.dataset.page;
    searchQuery = '';
    patientFilter = 'All patients';
    appointmentStatus = 'All statuses';
    setSidebarOpen(false);
    render();
    if (activePage === 'whatsapp-inbox') void loadWhatsAppInbox();
    return;
  }
  const editAppointment = event.target.closest('[data-edit-appointment]');
  if (editAppointment) {
    openModal('edit-appointment', editAppointment.dataset.editAppointment);
    return;
  }
  const rescheduleAppointment = event.target.closest('[data-reschedule-appointment]');
  if (rescheduleAppointment) {
    openModal('reschedule-appointment', rescheduleAppointment.dataset.rescheduleAppointment);
    return;
  }
  const postponeAppointment = event.target.closest('[data-postpone-appointment]');
  if (postponeAppointment) {
    openModal('postpone-appointment', postponeAppointment.dataset.postponeAppointment);
    return;
  }
  const appointmentOutcome = event.target.closest('[data-appointment-outcome]');
  if (appointmentOutcome) {
    const appointment = data.appointments.find((item) => item.id === appointmentOutcome.dataset.appointmentId);
    const outcome = appointmentOutcome.dataset.appointmentOutcome;
    if (appointment && ['Cancelled', 'No-show'].includes(outcome) &&
      window.confirm(`Mark this appointment as ${outcome.toLowerCase()}?`)) {
      appointment.status = outcome;
      saveData();
      render();
      showToast(`Appointment marked ${outcome.toLowerCase()}.`);
    }
    return;
  }
  const action = event.target.closest('[data-action]');
  if (action) {
    if (action.dataset.action === 'add-patient') openModal('patient');
    if (action.dataset.action === 'add-appointment') openModal('appointment');
    if (action.dataset.action === 'edit-patient') openModal('edit-patient', activePatientId);
    if (action.dataset.action === 'remove-profile-photo') {
      profilePhotoDraft = '';
      renderProfileImagePreview();
      return;
    }
    if (action.dataset.action === 'clear-signature-pad' || action.dataset.action === 'clear-modal-signature-pad') {
      const canvas = document.getElementById(action.dataset.action === 'clear-modal-signature-pad' ? 'modal-signature-pad' : 'profile-signature-pad');
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
        canvas.dataset.dirty = '0';
      }
      return;
    }
    if (action.dataset.action === 'save-signature-pad') {
      const canvas = document.getElementById('profile-signature-pad');
      if (!canvas || canvas.dataset.dirty !== '1') {
        showToast('Draw your signature inside the pad first.');
        return;
      }
      const current = stampSettings();
      data.clinicStampSettings = {
        ...current,
        signaturesByProvider: { ...current.signaturesByProvider, [PRIMARY_PROVIDER]: canvas.toDataURL('image/png') }
      };
      if (saveData(canWriteAccounting() ? 'documents' : '')) {
        render();
        showToast('Clinician signature saved.');
      }
      return;
    }
    if (action.dataset.action === 'clear-saved-signature') {
      const current = stampSettings();
      const nextSigs = { ...current.signaturesByProvider };
      delete nextSigs[PRIMARY_PROVIDER];
      data.clinicStampSettings = { ...current, signaturesByProvider: nextSigs };
      if (saveData(canWriteAccounting() ? 'documents' : '')) {
        render();
        showToast('Saved signature removed.');
      }
      return;
    }
    if (action.dataset.action === 'reset-stamp-image') {
      const current = stampSettings();
      data.clinicStampSettings = { ...current, stampImage: '' };
      if (saveData(canWriteAccounting() ? 'documents' : '')) {
        render();
        showToast('Switched back to the official MEBA vector clinic seal.');
      }
      return;
    }
    if (action.dataset.action === 'change-login-email') {
      showToast('Login email changes need a connected sign-in provider and verification. Nothing was changed.');
      return;
    }
    if (action.dataset.action === 'change-password') {
      showToast('Password changes need a connected sign-in provider. No password was requested or stored.');
      return;
    }
    if (action.dataset.action === 'edit-invoice') {
      event.preventDefault();
      invoiceReturnPage = activePage === 'billing-patient' ? 'billing-patient' : 'billing';
      if (modal.open) modal.close();
      openModal('edit-invoice', action.dataset.invoiceId);
      return;
    }
    if (action.dataset.action === 'open-public-site') {
      setAccountDropdownOpen(false);
      window.location.href = '/';
      return;
    }
    if (action.dataset.action === 'refresh-enquiries') {
      void syncEnquiriesFromServer(false);
      return;
    }
    if (action.dataset.action === 'sign-out') {
      setAccountDropdownOpen(false);
      setSidebarOpen(false);
      void signOutStaff();
      return;
    }
    if (action.dataset.action === 'add-supply') openModal('supply');
    if (action.dataset.action === 'add-supplier') openModal('supplier');
    if (action.dataset.action === 'edit-supplier') openModal('edit-supplier', action.dataset.supplierId);
    if (action.dataset.action === 'purchase-stock') openModal('purchase', action.dataset.productId || action.dataset.supplierId || '');
    if (action.dataset.action === 'pay-purchase') openModal('supplier-payment', action.dataset.purchaseId);
    if (action.dataset.action === 'receive-purchase') openModal('receive-purchase', action.dataset.purchaseId);
    if (action.dataset.action === 'edit-supply') {
      event.preventDefault();
      const inventoryIndex = action.dataset.inventoryEdit || String(activeInventoryIndex);
      inventoryEditReturnToModal = modal.open && modalMode === 'inventory-item';
      if (modal.open) modal.close();
      openModal('edit-supply', inventoryIndex);
    }
    if (action.dataset.action === 'inventory-list') {
      activePage = 'inventory';
      inventoryView = 'products';
      render();
    }
    if (action.dataset.action === 'add-invoice') openModal('invoice');
    if (action.dataset.action === 'edit-history') openModal('history');
    if (action.dataset.action === 'add-note') openModal('note');
    if (action.dataset.action === 'record-imaging') openModal('imaging');
    if (action.dataset.action === 'add-prescription') openModal('prescription');
    if (action.dataset.action === 'invite-staff') openModal('staff');
    if (action.dataset.action === 'edit-staff-whatsapp') openModal('staff-whatsapp', action.dataset.staffId);
    if (action.dataset.action === 'add-treatment-plan') openModal('treatment-plan');
    if (action.dataset.action === 'save-tooth-status' && activeTooth && patientById(activePatientId)) {
      const chart = data.patientCharts[activePatientId];
      chart.teeth[activeTooth] = document.getElementById('tooth-status').value;
      saveData();
      render();
    }
    if (action.dataset.action === 'export-local-schedule') {
      downloadClinicScheduleBackup(clinicScheduleSnapshot(), 'device-backup');
    }
    if (action.dataset.action === 'refresh-shared-schedule') {
      void syncClinicScheduleFromServer();
      return;
    }
    if (action.dataset.action === 'resolve-schedule-conflicts') {
      void resolveClinicScheduleConflicts(action.dataset.choice);
      return;
    }
    if (action.dataset.action === 'export-shared-schedule') {
      if (!sharedClinicScheduleState) {
        showToast('The shared schedule has not been loaded yet.');
        return;
      }
      downloadClinicScheduleBackup(sharedClinicScheduleState, 'shared');
    }
    if (action.dataset.action === 'import-schedule-backups') {
      if (!staffAccountsLoaded || !isPracticeOwner()) {
        showToast('Only a Practice owner can import schedule backups.');
        return;
      }
      void importClinicScheduleBackups();
    }
    if (action.dataset.action === 'export-billing') downloadCsv('meba-invoices.csv',
      ['Invoice', 'Patient', 'Date', 'Due date', 'Item', 'Quantity', 'Unit fee', 'Subtotal', 'Tax', 'Discount', 'Insurance estimate', 'Patient responsibility', 'Paid', 'Owed', 'Status'],
      data.invoices.flatMap((invoice) => invoiceItems(invoice).map((item) => [
        invoice.id, patientById(invoice.patientId)?.name, invoice.date, invoiceDueDate(invoice),
        item.description, item.quantity, item.unitPrice, invoice.subtotal || invoice.total,
        invoice.tax || 0, invoice.discount || 0, invoice.insuranceEstimate || 0,
        invoice.total, invoice.paidAmount || 0, invoiceBalance(invoice), invoiceStatus(invoice)
      ])));
    if (action.dataset.action === 'export-payments') downloadCsv('meba-payments.csv',
      ['Payment ID', 'Date', 'Invoice', 'Patient', 'Method', 'Reference', 'Amount received', 'Amount reversed', 'Net collected', 'Reversal reason'],
      data.payments.map((payment) => {
        const reversals = (data.paymentReversals || []).filter((item) => item.paymentId === payment.id);
        const invoice = data.invoices.find((item) => item.id === payment.invoiceId);
        return [
          payment.id, payment.date, payment.invoiceId, patientById(invoice?.patientId)?.name,
          payment.method, payment.reference || '', payment.amount,
          sumMoney(reversals, (item) => item.amount), paymentNet(payment),
          reversals.map((item) => item.reason).join('; ')
        ];
      }));
    if (action.dataset.action === 'export-inventory') downloadCsv('meba-inventory.csv', ['Item', 'Category', 'Quantity', 'Unit'], data.inventory.map((item) => [item.name, item.category, item.quantity, item.unit]));
    if (action.dataset.action === 'export-purchases') downloadCsv('meba-supplier-purchases.csv',
      ['Purchase ID', 'Supplier invoice', 'Supplier', 'Product', 'Bill date', 'Due date', 'Quantity', 'Received', 'Unit cost', 'Total', 'Tax', 'Shipping', 'Discount', 'Paid', 'Owed', 'Status', 'Lot', 'Expiry'],
      data.purchases.map((purchase) => [
        purchase.id, purchase.reference, supplierById(purchase.supplierId)?.name,
        data.inventory.find((item) => item.id === purchase.productId)?.name,
        purchase.purchaseDate, purchase.dueDate, purchase.quantity, purchase.receivedQuantity,
        purchase.unitCost, purchaseTotal(purchase), purchase.tax || 0, purchase.shipping || 0,
        purchase.discount || 0, purchase.paidAmount || 0,
        purchaseBalance(purchase), purchaseStatus(purchase), purchase.lotNumber, purchase.expiryDate
      ]));
    if (action.dataset.action === 'export-supplier-payments') downloadCsv('meba-supplier-payments.csv',
      ['Date', 'Supplier', 'Supplier invoice', 'Product', 'Method', 'Reference', 'Amount', 'Notes'],
      data.purchases.flatMap((purchase) => (purchase.payments || []).map((payment) => [
       payment.date, supplierById(purchase.supplierId)?.name,
       purchase.reference || purchase.id,
       data.inventory.find((item) => item.id === purchase.productId)?.name,
       payment.method, payment.reference, payment.amount, payment.notes
      ])));
    if (action.dataset.action === 'export-stock-history') downloadCsv('meba-stock-history.csv',
      ['Date', 'Product', 'SKU', 'Event', 'Quantity change', 'Balance after', 'Reference', 'Lot', 'Expiry', 'Note'],
      data.inventoryHistory.map((entry) => {
        const item = data.inventory.find((product) => product.id === entry.productId);
        return [entry.date, item?.name, item?.sku, entry.type, entry.quantityDelta, entry.balanceAfter, entry.reference, entry.lotNumber, entry.expiryDate, entry.note];
      }));
    if (action.dataset.action === 'add-expense') openModal('expense');
    if (action.dataset.action === 'add-goal') openModal('goal');
    if (action.dataset.action === 'generate-recurring') {
      generateRecurringExpensesForMonth(accountingMonth);
      return;
    }
    if (action.dataset.action === 'edit-budgets') openModal('accounting-budgets');
    if (action.dataset.action === 'edit-accounting-settings') openModal('accounting-settings');
    if (action.dataset.action === 'print-accounting') {
      printAccountingStatement(accountingMonth);
      return;
    }
    if (action.dataset.action === 'export-expenses') downloadCsv(`meba-expenses-${accountingMonth}.csv`,
      ['Date', 'Due date', 'Month', 'Title', 'Category', 'Vendor', 'Frequency', 'Method', 'Status', 'Receipts', 'Amount', 'Notes'],
      computeAccountingSummary(accountingMonth).expenses.map((exp) => [
        exp.date, exp.dueDate || exp.date, formatMonthLabel(monthKeyOf(exp.date)), exp.title, exp.category,
        exp.vendor || '', exp.recurring || 'One-time', exp.method || '', exp.status || 'Paid',
        Array.isArray(exp.receipts) ? exp.receipts.length : 0, exp.amount, exp.notes || ''
      ]));
    if (action.dataset.action === 'export-monthly-accounting') downloadCsv('meba-monthly-accounting.csv',
      ['Month', 'Billed', 'Patient collections', 'Collection %', 'Operational expenses', 'Paid expenses', 'Pending expenses', 'Goal transfers', 'Supplier payments', 'Operating net', 'Net surplus'],
      buildMonthlyAccountingHistory().map((m) => [
        m.label, m.billed, m.collected, `${m.collectionRate}%`, m.totalExpenses,
        m.paidExpenses, m.pendingExpenses, m.goalContrib, m.supplierPaid, m.operatingNet, m.netAfterGoals
      ]));
    if (action.dataset.action === 'export-accounting-ledger') downloadCsv(`meba-accounting-ledger-${accountingMonth}.csv`,
      ['Date', 'Month', 'Type', 'Category', 'Description', 'Operator', 'Amount impact', 'Status'],
      buildAccountingLedger(accountingMonth, accountingLedgerType, accountingSearch).map((entry) => [
        entry.date, entry.month, entry.type, entry.category, entry.description,
        entry.actor || '', fromCents(entry.impactCents), entry.status
      ]));
    if (action.dataset.action === 'export-report') {
      const report = buildPeriodReport(reportPeriod, reportEndDate);
      const outstanding = data.invoices.reduce((sum, item) => sum + invoiceBalance(item), 0);
      const reportRows = [
        ['Selected period', reportPeriod], ['From', report.start], ['Through', report.end],
        ['Charges billed', report.billed], ['Payments collected', report.collected],
        ['Completed visits', report.completedVisits], ['Unique patients seen', report.uniquePatients],
        ['Current outstanding balance', outstanding],
        ...report.buckets.flatMap((bucket) => [
          [`${bucket.label} billed`, bucket.billed], [`${bucket.label} collected`, bucket.collected],
          [`${bucket.label} completed visits`, bucket.completedVisits], [`${bucket.label} unique patients`, bucket.uniquePatients]
        ])
      ];
      downloadCsv(`meba-${reportPeriod}-report-${reportEndDate}.csv`, ['Metric', 'Value'], reportRows);
    }
    return;
  }
  const shift = event.target.closest('[data-date-shift]');
  if (shift) {
    const date = new Date(`${appointmentDate}T12:00:00`);
    date.setDate(date.getDate() + Number(shift.dataset.dateShift));
    appointmentDate = dateKey(date);
    render();
    return;
  }
  const statusButton = event.target.closest('[data-appointment-status]');
  if (statusButton) {
    const appointment = data.appointments.find((item) => item.id === statusButton.dataset.appointmentStatus);
    if (appointment && !['Completed', 'Cancelled', 'No-show'].includes(appointment.status)) {
      if (appointment.status === 'Checked in') {
        if (data.invoices.some((invoice) => invoice.sourceAppointmentId === appointment.id)) {
          showToast('An invoice already exists for this completed visit.');
          return;
        }
        openModal('complete-appointment', appointment.id);
        return;
      }
      appointment.status = appointment.status === 'Pending' ? 'Confirmed' : appointment.status === 'Confirmed' ? 'Checked in' : appointment.status === 'Checked in' ? 'Completed' : 'Confirmed';
      if (!saveData()) return;
      render();
      showToast(`Appointment marked ${appointment.status.toLowerCase()}.`);
    }
    return;
  }
  const invoiceButton = event.target.closest('[data-invoice]');
  if (invoiceButton) {
    const invoice = data.invoices.find((item) => item.id === invoiceButton.dataset.invoice);
    if (invoice && invoiceBalance(invoice) > 0) {
      paymentReturnPage = activePage === 'billing-patient' ? 'billing-patient' : 'billing';
      if (modal.open) modal.close();
      openModal('payment', invoice.id);
    }
  }
  const invoiceEditButton = event.target.closest('[data-invoice-edit]');
  if (invoiceEditButton) {
    invoiceReturnPage = activePage === 'billing-patient' ? 'billing-patient' : 'billing';
    if (modal.open) modal.close();
    openModal('edit-invoice', invoiceEditButton.dataset.invoiceEdit);
    return;
  }
  if (event.target.closest('[data-close-modal]')) modal.close();
});

document.addEventListener('keydown', (event) => {
  const invoiceRow = event.target.closest('[data-invoice-row]');
  if (!invoiceRow || event.target.closest('button, a, input, select, textarea')) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  openModal('invoice-summary', invoiceRow.dataset.invoiceRow);
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'page-search') {
    const cursor = event.target.selectionStart;
    searchQuery = event.target.value;
    render();
    const search = document.getElementById('page-search');
    search.focus();
    search.setSelectionRange(cursor, cursor);
  }
  if (event.target.id === 'billing-search') {
    const cursor = event.target.selectionStart;
    billingSearch = event.target.value;
    render();
    const search = document.getElementById('billing-search');
    search.focus();
    search.setSelectionRange(cursor, cursor);
  }
  if (event.target.id === 'prescription-search') {
    const cursor = event.target.selectionStart;
    prescriptionSearch = event.target.value;
    render();
    const search = document.getElementById('prescription-search');
    search.focus();
    search.setSelectionRange(cursor, cursor);
  }
  if (event.target.id === 'doc-log-search') {
    const cursor = event.target.selectionStart;
    docLogSearch = event.target.value;
    render();
    const search = document.getElementById('doc-log-search');
    search?.focus();
    search?.setSelectionRange(cursor, cursor);
  }
  if (event.target.id === 'edoc-recipient-email' && activeDocPreview) {
    const mailto = document.getElementById('edoc-mailto-link');
    if (mailto) mailto.href = buildMailtoHref(event.target.value, activeDocPreview.subject, activeDocPreview.textBody);
  }
  if (event.target.id === 'edoc-recipient-phone' && activeDocPreview) {
    const wa = document.getElementById('edoc-whatsapp-link');
    if (wa) wa.href = buildWhatsAppHref(event.target.value, activeDocPreview.textBody);
  }
  if (event.target.id === 'accounting-search') {
    const cursor = event.target.selectionStart;
    accountingSearch = event.target.value;
    render();
    const search = document.getElementById('accounting-search');
    search.focus();
    search.setSelectionRange(cursor, cursor);
  }
  if (event.target.classList.contains('accounting-calc-input')) {
    const val = Math.max(0, Number(event.target.value) || 0);
    if (event.target.dataset.calcField === 'income') accountingCalcExtraIncome = val;
    if (event.target.dataset.calcField === 'expense') accountingCalcExtraExpense = val;
    if (event.target.dataset.calcField === 'goal') accountingCalcExtraGoal = val;
    const output = document.getElementById('accounting-calc-output');
    if (output) output.innerHTML = accountingCalculatorSummaryHtml(computeAccountingSummary(accountingMonth));
  }
  if (modalMode === 'invoice' || modalMode === 'edit-invoice') {
    if (event.target.closest('.invoice-line-editor')) updateInvoiceDraftPreview();
  }
});

document.addEventListener('change', (event) => {
  if (event.target.id === 'status-filter') appointmentStatus = event.target.value;
  if (event.target.id === 'enquiry-status-filter') enquiryStatusFilter = event.target.value;
  if (event.target.id === 'patient-filter') patientFilter = event.target.value;
  if (event.target.id === 'report-period') reportPeriod = event.target.value;
  if (event.target.id === 'report-end-date' && event.target.value) reportEndDate = event.target.value;
  if (event.target.id === 'billing-status-filter') billingStatusFilter = event.target.value;
  if (event.target.id === 'billing-date-from') billingDateFrom = event.target.value;
  if (event.target.id === 'billing-date-to') billingDateTo = event.target.value;
  if (event.target.id === 'billing-sort') billingSort = event.target.value;
  if (event.target.id === 'accounting-month-filter') accountingMonth = event.target.value;
  if (event.target.id === 'accounting-category-filter') accountingExpenseCategory = event.target.value;
  if (event.target.id === 'accounting-status-filter') accountingExpenseStatus = event.target.value;
  if (event.target.id === 'accounting-ledger-type') accountingLedgerType = event.target.value;
  if (event.target.id === 'doc-log-type-filter') docLogFilterType = event.target.value;
  if (event.target.id === 'doc-log-channel-filter') docLogFilterChannel = event.target.value;
  if (event.target.id === 'status-filter' || event.target.id === 'patient-filter' || event.target.id === 'enquiry-status-filter') render();
  if (['doc-log-type-filter', 'doc-log-channel-filter'].includes(event.target.id)) render();
  if (event.target.id === 'report-period' || event.target.id === 'report-end-date') render();
  if (['billing-status-filter', 'billing-date-from', 'billing-date-to', 'billing-sort'].includes(event.target.id)) render();
  if (['accounting-month-filter', 'accounting-category-filter', 'accounting-status-filter', 'accounting-ledger-type'].includes(event.target.id)) render();
  if (event.target.id === 'tooth-status') {
    const saveButton = document.querySelector('[data-action="save-tooth-status"]');
    if (saveButton) saveButton.disabled = !activeTooth;
  }
});

formFields.addEventListener('change', (event) => {
  if (['field-visitType', 'field-date', 'field-time'].includes(event.target.id)) syncHomeVisitFields();
  if (event.target.id === 'field-entryType') syncLoanSplitFields();
  if (event.target.id === 'field-productId' && modalMode === 'purchase') {
    const product = data.inventory.find((item) => item.id === event.target.value);
    if (product) {
      document.getElementById('field-supplierId').value = product.supplierId || '';
      document.getElementById('field-unitCost').value = product.unitCost ?? '';
    }
  }
  if (event.target.id === 'field-quantity' && modalMode === 'purchase') {
    const received = document.getElementById('field-receivedQuantity');
    const ordered = Number(event.target.value);
    if (received && Number.isInteger(ordered) && ordered > 0) {
      received.max = String(ordered);
      if (received.dataset.userEdited !== 'true' || Number(received.value) > ordered) received.value = String(ordered);
    }
  }
});
formFields.addEventListener('input', (event) => {
  if (event.target.id === 'field-receivedQuantity' && modalMode === 'purchase') {
    event.target.dataset.userEdited = 'true';
  }
  if ((modalMode === 'invoice' || modalMode === 'edit-invoice') && event.target.closest('.invoice-line-editor')) {
    updateInvoiceDraftPreview();
  }
});

document.getElementById('entry-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget).entries());
  let storedImagingFileIds = [];
  const selectedFiles = modalMode === 'imaging'
    ? Array.from(document.getElementById('field-files').files)
    : [];
  let previewSignedRxAfterSave = null;
  if (modalMode === 'patient' || modalMode === 'edit-patient') {
    const email = values.email.trim().toLowerCase();
    const exists = email && data.patients.some((patient) =>
      patient.id !== editingPatientId && patient.email.toLowerCase() === email
    );
    if (exists) return showFormError('A patient with this email is already in the directory.');
    if (editingPatientId) {
      const patient = patientById(editingPatientId);
      if (!patient) return showFormError('This patient could not be found.');
      Object.assign(patient, {
        name: values.name.trim(), email: values.email.trim(), phone: values.phone.trim(),
        dob: values.dob, status: values.status, notes: values.notes.trim()
      });
    } else {
      const patientId = `p${Date.now()}`;
      data.patients.unshift({
        id: patientId, name: values.name.trim(), email: values.email.trim(),
        phone: values.phone.trim(), dob: values.dob, lastVisit: '',
        status: values.status, notes: values.notes.trim()
      });
      data.patientCharts[patientId] = {
        medicalHistory: '', allergies: '', medications: '', emergencyContact: '', teeth: {}
      };
    }
    activePage = editingPatientId ? 'chart' : 'patients';
  } else if (modalMode === 'history') {
    const chart = data.patientCharts[activePatientId];
    chart.medicalHistory = values.medicalHistory.trim();
    chart.allergies = values.allergies.trim();
    chart.medications = values.medications.trim();
    chart.emergencyContact = values.emergencyContact.trim();
    activePage = 'chart';
  } else if (modalMode === 'note') {
    data.clinicalNotes.unshift({
      id: `n${Date.now()}`, patientId: activePatientId, date: values.date,
      author: values.author, type: values.type, text: values.text.trim()
    });
    activePage = 'chart';
    patientChartTab = 'notes';
  } else if (modalMode === 'imaging') {
    if (selectedFiles.some((file) => !isSupportedImagingFile(file))) {
      return showFormError('Choose image files, PDFs, or DICOM files only.');
    }
    const fileAttachments = selectedFiles.map((file, index) => ({
      id: `imf-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name, size: file.size, type: file.type || 'application/octet-stream',
      lastModified: file.lastModified
    }));
    if (selectedFiles.length) {
      const submitButton = document.getElementById('form-submit');
      submitButton.disabled = true;
      try {
        await storeImagingFiles(selectedFiles.map((file, index) => ({ ...fileAttachments[index], blob: file })));
        storedImagingFileIds = fileAttachments.map((file) => file.id);
      } catch (error) {
        console.error('Unable to store uploaded imaging files in this browser.', error);
        showFormError('The files could not be stored in this browser. Check available storage and try again.');
        return;
      } finally {
        submitButton.disabled = false;
      }
    }
    data.imaging.unshift({
      id: `im${Date.now()}`, patientId: activePatientId, date: values.date,
      modality: values.modality, teeth: values.teeth.trim(),
      note: values.note.trim() || (fileAttachments.length ? 'Imaging files attached.' : 'Metadata only; no image file attached.'),
      files: fileAttachments
    });
    activePage = 'chart';
    patientChartTab = 'imaging';
  } else if (modalMode === 'prescription' || modalMode === 'edit-prescription') {
    const patientId = String(values.patientId || '');
    if (!patientById(patientId)) return showFormError('Choose a patient for this medication record.');
    if (values.endDate && values.startDate && values.endDate < values.startDate) {
      return showFormError('The review / stop date cannot be before the start date.');
    }
    const record = {
      patientId, date: values.date, medication: values.medication.trim(),
      strength: values.strength.trim(), dose: values.dose.trim(), route: values.route.trim(),
      frequency: values.frequency.trim(), duration: values.duration.trim(),
      quantity: values.quantity.trim(), refills: values.refills.trim(),
      startDate: values.startDate, endDate: values.endDate, prescriber: values.prescriber,
      pharmacy: values.pharmacy.trim(), indication: values.indication.trim(),
      directions: values.directions.trim(), notes: values.notes.trim()
    };
    if (modalMode === 'edit-prescription') {
      const prescription = data.prescriptions.find((item) => item.id === modalRecordId);
      if (!prescription) return showFormError('This prescription record could not be found.');
      if (!['Draft', 'Active', 'Completed', 'Discontinued'].includes(values.status)) {
        return showFormError('Choose a valid record status.');
      }
      Object.assign(prescription, record, {
        status: values.status,
        rxCode: prescription.rxCode || `RX-${prescription.id.replace(/\D+/g, '').slice(-6) || Date.now().toString().slice(-6)}`
      });
    } else {
      const rxId = `rx${Date.now()}`;
      data.prescriptions.unshift({
        id: rxId,
        rxCode: `RX-${rxId.replace(/\D+/g, '').slice(-6)}`,
        ...record,
        status: 'Draft',
        stamped: false
      });
    }
    if (activePage === 'chart') patientChartTab = 'prescriptions';
    else {
      activePage = 'prescriptions';
      prescriptionView = 'all';
      prescriptionSearch = '';
    }
  } else if (modalMode === 'sign-prescription') {
    const prescription = data.prescriptions.find((item) => item.id === modalRecordId);
    if (!prescription) return showFormError('This prescription record could not be found.');
    const signerName = String(values.signerName || prescription.prescriber || PRIMARY_PROVIDER).trim() || PRIMARY_PROVIDER;
    const signerTitle = String(values.signerTitle || '').trim();
    const padCanvas = document.getElementById('modal-signature-pad');
    let signatureSnapshot = prescription.signatureSnapshot || providerSignature(signerName);
    if (padCanvas && padCanvas.dataset.dirty === '1') {
      signatureSnapshot = padCanvas.toDataURL('image/png');
      const currentStamp = stampSettings();
      if (!currentStamp.signaturesByProvider[signerName]) {
        data.clinicStampSettings = {
          ...currentStamp,
          signaturesByProvider: { ...currentStamp.signaturesByProvider, [signerName]: signatureSnapshot }
        };
      }
    }
    const rxCode = prescription.rxCode || `RX-${prescription.id.replace(/\D+/g, '').slice(-6) || Date.now().toString().slice(-6)}`;
    const verificationCode = prescription.verificationCode || `MEBA-${rxCode}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    Object.assign(prescription, {
      rxCode,
      signedBy: signerName,
      signedByTitle: signerTitle,
      signedAt: new Date().toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
      signatureSnapshot: signatureSnapshot || '',
      stamped: true,
      verificationCode,
      status: values.activateRx === '1' && (prescription.status || 'Draft') === 'Draft' ? 'Active' : (prescription.status || 'Active')
    });
    const signedPayload = buildPrescriptionDocPayload(prescription);
    recordElectronicDocLog({
      patientId: signedPayload.patientId,
      patientName: signedPayload.patientName,
      docType: 'Prescription',
      recordId: prescription.id,
      docCode: rxCode,
      title: signedPayload.title,
      channel: 'Signed & stamped',
      recipient: signedPayload.patientName,
      status: 'Signed',
      signedBy: signerName,
      stamped: true,
      summary: signedPayload.summary
    });
    previewSignedRxAfterSave = signedPayload;
  } else if (modalMode === 'staff') {
    try {
      const res = await apiFetch('/api/staff', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: values.name.trim(),
          email: values.email.trim(),
          username: values.username.trim(),
          password: values.password,
          role: values.role,
          whatsappPhone: values.whatsappPhone.trim(),
          whatsappOptedIn: values.whatsappOptedIn === '1',
          whatsappInboxEnabled: member.role === 'Practice owner' || values.whatsappInboxEnabled === '1'
        })
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok || !payload.staff) {
        return showFormError(payload?.error || 'The staff account could not be created.');
      }
      data.staff.push(payload.staff);
      queueWhatsAppAppointmentSync();
      activePage = 'team';
    } catch {
      return showFormError('The staff account could not be created. Check your connection and try again.');
    }
  } else if (modalMode === 'staff-whatsapp') {
    const member = data.staff.find((item) => String(item.id) === String(modalRecordId));
    if (!member || !isPracticeOwner()) return showFormError('Only a Practice owner can update this staff contact.');
    try {
      const res = await apiFetch('/api/staff', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: member.id,
          whatsappPhone: values.whatsappPhone.trim(),
          whatsappOptedIn: values.whatsappOptedIn === '1',
          whatsappInboxEnabled: values.whatsappInboxEnabled === '1'
        })
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok || !payload.staff) {
        return showFormError(payload?.error || 'The staff WhatsApp contact could not be updated.');
      }
      Object.assign(member, payload.staff);
      queueWhatsAppAppointmentSync();
      activePage = 'team';
    } catch {
      return showFormError('The staff WhatsApp contact could not be updated. Check your connection and try again.');
    }
  } else if (modalMode === 'treatment-plan' || modalMode === 'edit-treatment-plan') {
    if (!patientById(values.patientId)) return showFormError('Choose a patient for this proposed treatment plan.');
    const priceValue = Number(values.price);
    if (!Number.isFinite(priceValue) || priceValue < 0) return showFormError('Enter an estimated fee of ₹0 or more.');
    const price = fromCents(toCents(priceValue));
    if (modalMode === 'edit-treatment-plan') {
      const plan = data.treatmentPlans.find((item) => item.id === modalRecordId);
      if (!plan) return showFormError('This treatment plan could not be found.');
      if (plan.stage !== 'Proposed') return showFormError('Only proposed plans can be edited. Add a note to an active or completed plan instead.');
      Object.assign(plan, {
        patientId: values.patientId, procedure: values.procedure.trim(),
        date: values.date, price, notes: values.notes.trim()
      });
    } else {
      data.treatmentPlans.unshift({
        id: `tp${Date.now()}`, patientId: values.patientId,
        procedure: values.procedure.trim(), stage: 'Proposed', notes: values.notes.trim(),
        date: values.date, price
      });
      treatmentView = 'proposed';
    }
    activePage = 'treatments';
  } else if (modalMode === 'edit-treatment-notes') {
    const plan = data.treatmentPlans.find((item) => item.id === modalRecordId);
    if (!plan) return showFormError('This treatment plan could not be found.');
    plan.notes = values.notes.trim();
    activePage = 'treatments';
  } else if (modalMode === 'complete-treatment-plan') {
    const plan = data.treatmentPlans.find((item) => item.id === modalRecordId);
    if (!plan || plan.stage !== 'In progress') return showFormError('Only an in-progress plan can be completed.');
    const completionNote = values.completionNote.trim();
    if (!completionNote) return showFormError('Enter a completion note before completing this plan.');
    const chargeCents = toCents(plan.price);
    const paymentValue = Number(values.paymentAmount);
    if (!Number.isFinite(paymentValue) || paymentValue < 0) return showFormError('Enter an amount paid of ₹0 or more.');
    const paymentCents = toCents(paymentValue);
    if (paymentCents > chargeCents) return showFormError(`The payment cannot exceed the procedure charge of ${moneyPrecise(fromCents(chargeCents))}.`);
    if (!values.dueDate || values.dueDate < dateKey(today)) return showFormError('Choose a due date that is today or later.');
    if (chargeCents > 0 && data.invoices.some((invoice) => invoice.sourceTreatmentPlanId === plan.id)) {
      return showFormError('An invoice has already been created for this treatment plan.');
    }
    if (chargeCents > 0) {
      const invoiceId = nextInvoiceId();
      data.invoices.unshift({
        id: invoiceId, patientId: plan.patientId, date: dateKey(today), dueDate: values.dueDate,
        service: plan.procedure, total: fromCents(chargeCents),
        paidAmount: fromCents(paymentCents), status: paymentCents === chargeCents ? 'Paid' : paymentCents > 0 ? 'Partially paid' : 'Due',
        lineItems: [{ description: plan.procedure, quantity: 1, unitPrice: fromCents(chargeCents) }],
        tax: 0, discount: 0, insuranceEstimate: 0, sourceTreatmentPlanId: plan.id
      });
      if (paymentCents > 0) {
        data.payments.unshift({
          id: `pay${Date.now()}`, invoiceId, date: dateKey(today),
          amount: fromCents(paymentCents), method: values.paymentMethod
        });
      }
      auditBilling('Treatment completed and invoice created', 'Treatment plan', plan.id,
        `${plan.procedure}; charged ${moneyPrecise(fromCents(chargeCents))}; paid ${moneyPrecise(fromCents(paymentCents))}; balance ${moneyPrecise(fromCents(chargeCents - paymentCents))}.`);
    } else auditBilling('Treatment completed without charge', 'Treatment plan', plan.id, plan.procedure);
    const dateLabel = formatDate(dateKey(today), { month: 'short', day: 'numeric', year: 'numeric' });
    plan.notes = [plan.notes?.trim(), `Completed ${dateLabel}: ${completionNote}`].filter(Boolean).join('\n');
    plan.stage = 'Completed';
    treatmentView = 'completed';
    activePage = chargeCents > 0 ? 'billing' : 'treatments';
    if (chargeCents > 0) billingView = 'invoices';
  } else if (modalMode === 'complete-appointment') {
    const appointment = data.appointments.find((item) => item.id === modalRecordId);
    if (!appointment || appointment.status !== 'Checked in') return showFormError('Only a checked-in appointment can be completed and billed.');
    if (data.invoices.some((invoice) => invoice.sourceAppointmentId === appointment.id)) {
      return showFormError('An invoice already exists for this appointment.');
    }
    const chargeValue = Number(values.charge);
    const paymentValue = Number(values.paymentAmount);
    if (!Number.isFinite(chargeValue) || chargeValue < 0) return showFormError('Enter the final patient charge of ₹0 or more.');
    if (!Number.isFinite(paymentValue) || paymentValue < 0) return showFormError('Enter the amount paid now of ₹0 or more.');
    const chargeCents = toCents(chargeValue);
    const paymentCents = toCents(paymentValue);
    if (paymentCents > chargeCents) return showFormError(`Payment cannot exceed the final charge of ${moneyPrecise(fromCents(chargeCents))}.`);
    if (!values.dueDate || values.dueDate < dateKey(today)) return showFormError('Choose a due date that is today or later.');
    if (chargeCents > 0) {
      const invoiceId = nextInvoiceId();
      const charge = fromCents(chargeCents);
      data.invoices.unshift({
        id: invoiceId, patientId: appointment.patientId, patientName: patientById(appointment.patientId)?.name || '', date: dateKey(today), dueDate: values.dueDate,
        service: appointment.procedure, total: charge, paidAmount: fromCents(paymentCents),
        status: paymentCents === chargeCents ? 'Paid' : paymentCents > 0 ? 'Partially paid' : 'Due',
        lineItems: [{ description: appointment.procedure, quantity: 1, unitPrice: charge }],
        tax: 0, discount: 0, insuranceEstimate: 0, sourceAppointmentId: appointment.id
      });
      if (paymentCents > 0) {
        data.payments.unshift({
          id: `pay${Date.now()}`, invoiceId, date: dateKey(today),
          amount: fromCents(paymentCents), method: values.paymentMethod
        });
      }
      auditBilling('Appointment completed and invoice created', 'Appointment', appointment.id,
        `${appointment.procedure}; charged ${moneyPrecise(charge)}; paid ${moneyPrecise(fromCents(paymentCents))}; balance ${moneyPrecise(fromCents(chargeCents - paymentCents))}.`);
    } else {
      auditBilling('Appointment completed without charge', 'Appointment', appointment.id, appointment.procedure);
    }
    appointment.status = 'Completed';
    appointment.fee = fromCents(chargeCents);
    activePage = chargeCents > 0 ? 'billing' : 'appointments';
    if (chargeCents > 0) billingView = 'invoices';
  } else if (modalMode === 'billing-followup') {
    const invoice = data.invoices.find((item) => item.id === modalRecordId);
    if (!invoice) return showFormError('This invoice could not be found.');
    const note = values.note.trim();
    data.communications.unshift({
      id: `billing-contact-${Date.now()}`, invoiceId: invoice.id, patientId: invoice.patientId,
      date: dateKey(today), channel: values.channel, outcome: values.outcome, note
    });
    auditBilling('Patient payment follow-up logged', 'Invoice', invoice.id,
      `${values.channel}; ${values.outcome}${note ? `; ${note}` : ''}.`);
    activePage = activePage === 'billing-patient' ? 'billing-patient' : 'billing';
  } else if (modalMode === 'reverse-payment') {
    const payment = data.payments.find((item) => item.id === modalRecordId);
    if (!payment || paymentNet(payment) <= 0) return showFormError('This payment is unavailable or has already been reversed.');
    const reason = values.reason.trim();
    if (!reason) return showFormError('Enter a reason for reversing this payment.');
    const invoice = data.invoices.find((item) => item.id === payment.invoiceId);
    if (!invoice) return showFormError('The invoice for this payment could not be found.');
    const amount = paymentNet(payment);
    if (toCents(invoice.paidAmount || 0) < toCents(amount)) return showFormError('The invoice paid total is inconsistent with this payment. Reconcile the account before reversing it.');
    data.paymentReversals.unshift({
      id: `payment-reversal-${Date.now()}`, paymentId: payment.id, date: dateKey(today), amount, reason
    });
    invoice.paidAmount = fromCents(toCents(invoice.paidAmount || 0) - toCents(amount));
    invoice.status = invoiceBalanceCents(invoice) === 0 ? 'Paid' : invoiceStatus(invoice);
    auditBilling('Payment reversed', 'Payment', payment.id,
      `${moneyPrecise(amount)} on ${invoice.id}; reason: ${reason}. Original entry retained.`);
    activePage = 'billing';
    billingView = 'payments';
  } else if (modalMode === 'supply' || modalMode === 'edit-supply') {
    const quantity = Number(values.quantity);
    const targetStock = Number(values.targetStock);
    const reorderPoint = Number(values.reorderPoint);
    const unitCost = values.unitCost === '' ? null : Math.round(Number(values.unitCost) * 100) / 100;
    if (!values.name.trim()) return showFormError('Enter a product name.');
    if (!values.unit.trim()) return showFormError('Enter a unit of measure.');
    if (values.quantity === '' || !Number.isInteger(quantity) || quantity < 0) return showFormError('Enter a whole-number quantity of zero or more.');
    if (values.targetStock === '' || !Number.isInteger(targetStock) || targetStock < 1) return showFormError('Enter a target stock quantity of at least one.');
    if (values.reorderPoint === '' || !Number.isInteger(reorderPoint) || reorderPoint < 0 || reorderPoint > targetStock) {
      return showFormError('The reorder point must be a whole number between zero and the target stock quantity.');
    }
    if (unitCost !== null && (!Number.isFinite(unitCost) || unitCost < 0)) return showFormError('Enter a valid unit cost of zero or more.');
    if (values.supplierId && !supplierById(values.supplierId)) return showFormError('Choose a supplier from the supplier list.');
    const editingProductId = modalMode === 'edit-supply' ? data.inventory[Number(modalRecordId)]?.id : '';
    const duplicateSku = values.sku.trim() && data.inventory.some((item) =>
      item.id !== editingProductId && item.sku?.toLowerCase() === values.sku.trim().toLowerCase()
    );
    if (duplicateSku) return showFormError('That SKU is already assigned to another product.');
    if (modalMode === 'edit-supply') {
      const inventoryItem = data.inventory[Number(modalRecordId)];
      if (!inventoryItem) return showFormError('This inventory item could not be found.');
      const quantityDifference = quantity - inventoryItem.quantity;
      if (quantityDifference && !values.adjustmentNote.trim()) {
        return showFormError('Enter a reason for changing the on-hand quantity so the adjustment is recorded in history.');
      }
      Object.assign(inventoryItem, {
        name: values.name.trim(), sku: values.sku.trim(), category: values.category.trim(),
        unit: values.unit.trim(), targetStock, reorderPoint, unitCost,
        supplierId: values.supplierId, location: values.location.trim(), notes: values.notes.trim()
      });
      if (quantityDifference) inventoryMovement(inventoryItem, 'Manual adjustment', quantityDifference, values.adjustmentNote.trim());
      else inventoryItem.level = Math.min(100, Math.round(quantity / targetStock * 100));
    } else {
      const inventoryItem = {
        id: `product-${Date.now()}`, name: values.name.trim(), sku: values.sku.trim(),
        category: values.category.trim(), quantity: 0, unit: values.unit.trim(),
        targetStock, reorderPoint, unitCost, supplierId: values.supplierId,
        location: values.location.trim(), notes: values.notes.trim(), level: 0
      };
      data.inventory.unshift(inventoryItem);
      inventoryMovement(inventoryItem, 'Opening balance', quantity, 'Opening quantity entered when product was created.');
      activeInventoryIndex = 0;
    }
    activePage = modalMode === 'edit-supply'
      ? inventoryEditReturnToModal ? 'inventory' : 'inventory-item'
      : 'inventory';
    inventoryView = 'products';
  } else if (modalMode === 'supplier' || modalMode === 'edit-supplier') {
    if (!values.name.trim()) return showFormError('Enter the supplier or company name.');
    let supplier;
    if (modalMode === 'edit-supplier') {
      supplier = supplierById(modalRecordId);
      if (!supplier) return showFormError('This supplier could not be found.');
      Object.assign(supplier, {
        name: values.name.trim(), contact: values.contact.trim(), phone: values.phone.trim(),
        email: values.email.trim(), accountNumber: values.accountNumber.trim(),
        terms: values.terms, address: values.address.trim(), notes: values.notes.trim()
      });
    } else {
      supplier = {
        id: `supplier-${Date.now()}`, name: values.name.trim(), contact: values.contact.trim(),
        phone: values.phone.trim(), email: values.email.trim(), accountNumber: values.accountNumber.trim(),
        terms: values.terms, address: values.address.trim(), notes: values.notes.trim()
      };
      data.suppliers.unshift(supplier);
    }
    activePage = 'inventory';
    inventoryView = 'suppliers';
  } else if (modalMode === 'purchase') {
    const product = data.inventory.find((item) => item.id === values.productId);
    if (!supplierById(values.supplierId)) return showFormError('Choose a supplier for this purchase.');
    if (!product) return showFormError('Choose a product for this purchase.');
    const quantity = Number(values.quantity);
    const receivedQuantity = Number(values.receivedQuantity);
    const unitCost = Math.round(Number(values.unitCost) * 100) / 100;
    if (!values.purchaseDate || !values.dueDate) return showFormError('Enter both the bill date and payment due date.');
    if (!Number.isInteger(quantity) || quantity < 1) return showFormError('Enter a whole-number quantity ordered, greater than zero.');
    if (!Number.isInteger(receivedQuantity) || receivedQuantity < 0 || receivedQuantity > quantity) {
      return showFormError('Quantity received must be a whole number between zero and the quantity ordered.');
    }
    if (!Number.isFinite(unitCost) || unitCost < 0) return showFormError('Enter a valid unit cost of zero or more.');
    const tax = Math.round(Number(values.tax || 0) * 100) / 100;
    const shipping = Math.round(Number(values.shipping || 0) * 100) / 100;
    const discount = Math.round(Number(values.discount || 0) * 100) / 100;
    if (![tax, shipping, discount].every((amount) => Number.isFinite(amount) && amount >= 0)) {
      return showFormError('Tax, shipping, and discount must be valid amounts of zero or more.');
    }
    if (discount > quantity * unitCost + tax + shipping) {
      return showFormError('The discount cannot exceed the purchase subtotal plus tax and shipping.');
    }
    const purchase = {
      id: `PUR-${Date.now()}`, supplierId: values.supplierId, productId: product.id,
      reference: values.reference.trim(), purchaseDate: values.purchaseDate, dueDate: values.dueDate,
      quantity, receivedQuantity, unitCost, tax, shipping, discount, paidAmount: 0, payments: [],
      lotNumber: values.lotNumber.trim(), expiryDate: values.expiryDate, notes: values.notes.trim()
    };
    data.purchases.unshift(purchase);
    if (receivedQuantity > 0) {
      inventoryMovement(product, 'Purchase receipt', receivedQuantity,
        values.notes.trim() || `Received against ${purchase.reference || purchase.id}.`, purchase);
      product.unitCost = unitCost;
      if (!product.supplierId) product.supplierId = purchase.supplierId;
    }
    activePage = 'inventory';
    inventoryView = 'purchases';
    inventoryPurchaseTab = 'bills';
  } else if (modalMode === 'supplier-payment') {
    if (!canWriteAccounting()) return showFormError(`${activeOperator().role} access cannot record supplier payments.`);
    const purchase = data.purchases.find((item) => item.id === modalRecordId);
    const amount = Math.round(Number(values.amount) * 100) / 100;
    if (!purchase) return showFormError('This supplier bill could not be found.');
    if (!Number.isFinite(amount) || amount <= 0 || amount > purchaseBalance(purchase)) {
      return showFormError(`Enter a payment greater than ₹0 and no more than ${moneyPrecise(purchaseBalance(purchase))}.`);
    }
    if (!values.date) return showFormError('Enter the date of the supplier payment.');
    purchase.paidAmount = Math.round((Number(purchase.paidAmount || 0) + amount) * 100) / 100;
    purchase.payments = Array.isArray(purchase.payments) ? purchase.payments : [];
    purchase.payments.unshift({
      id: `supplier-payment-${Date.now()}`, date: values.date, amount,
      method: values.method, reference: values.reference.trim(), notes: values.notes.trim()
    });
    auditAccounting(
      'Supplier payment recorded',
      'Supplier',
      purchase.id,
      `${supplierById(purchase.supplierId)?.name || 'Supplier'} · ${purchase.reference || purchase.id} · ${moneyPrecise(amount)} (${values.method})`,
      values.date
    );
    activePage = 'inventory';
    inventoryView = 'purchases';
    inventoryPurchaseTab = 'payments';
  } else if (modalMode === 'receive-purchase') {
    const purchase = data.purchases.find((item) => item.id === modalRecordId);
    if (!purchase) return showFormError('This purchase record could not be found.');
    const product = data.inventory.find((item) => item.id === purchase.productId);
    const receivedQuantity = Number(values.receivedQuantity);
    const remaining = purchase.quantity - purchase.receivedQuantity;
    if (!product) return showFormError('The product on this purchase could not be found.');
    if (!Number.isInteger(receivedQuantity) || receivedQuantity < 1 || receivedQuantity > remaining) {
      return showFormError(`Enter a whole-number receipt between one and ${remaining}.`);
    }
    purchase.receivedQuantity += receivedQuantity;
    if (values.lotNumber.trim()) purchase.lotNumber = values.lotNumber.trim();
    if (values.expiryDate) purchase.expiryDate = values.expiryDate;
    inventoryMovement(product, 'Purchase receipt', receivedQuantity,
      values.notes.trim() || `Received against ${purchase.reference || purchase.id}.`, purchase);
    product.unitCost = purchase.unitCost;
    if (!product.supplierId) product.supplierId = purchase.supplierId;
    activePage = 'inventory';
    inventoryView = 'purchases';
    inventoryPurchaseTab = 'bills';
  } else if (modalMode === 'invoice' || modalMode === 'edit-invoice') {
    const invoiceToEdit = modalMode === 'edit-invoice'
      ? data.invoices.find((invoice) => invoice.id === modalRecordId)
      : null;
    if (modalMode === 'edit-invoice' && !invoiceToEdit) return showFormError('This invoice could not be found.');
    if (!patientById(values.patientId)) return showFormError('Choose a patient before saving this invoice.');
    const lines = Array.from({ length: Number(values.lineCount) }, (_, index) => ({
      description: values[`lineDescription-${index}`]?.trim() || '',
      quantity: Number(values[`lineQuantity-${index}`]),
      unitPrice: Number(values[`lineUnitPrice-${index}`])
    }));
    if (!lines.length || lines.some((item) => !item.description || !Number.isInteger(item.quantity) || item.quantity < 1 ||
      !Number.isFinite(item.unitPrice) || item.unitPrice < 0)) {
      return showFormError('Each invoice item needs a description, whole-number quantity of at least one, and non-negative unit fee.');
    }
    const taxValue = Number(values.tax);
    const discountValue = Number(values.discount);
    const insuranceValue = Number(values.insuranceEstimate);
    if (![taxValue, discountValue, insuranceValue].every((amount) => Number.isFinite(amount) && amount >= 0)) {
      return showFormError('Tax, discount, and insurance estimate must be valid amounts of ₹0 or more.');
    }
    const totals = calculateInvoiceTotals(lines, taxValue, discountValue, insuranceValue);
    const total = fromCents(totals.totalCents);
    if (totals.totalCents <= 0) return showFormError('The patient responsibility must be greater than ₹0.');
    const issueDate = invoiceToEdit ? values.date : dateKey(today);
    if (!issueDate || issueDate > dateKey(today)) return showFormError('Choose an invoice date that is today or earlier.');
    if (!values.dueDate || values.dueDate < issueDate) {
      return showFormError('The due date must be on or after the invoice date.');
    }
    if (!invoiceToEdit && values.dueDate < dateKey(today)) {
      return showFormError('Choose a due date that is today or later.');
    }
    const service = lines.map((item) => item.description).join(', ');
    if (invoiceToEdit) {
      const paidAmount = Number(invoiceToEdit.paidAmount || 0);
      const hasPaymentHistory = paidAmount > 0 ||
        data.payments.some((payment) => payment.invoiceId === invoiceToEdit.id);
      if (toCents(total) < toCents(paidAmount)) {
        return showFormError(`The invoice total cannot be less than the ${moneyPrecise(paidAmount)} already paid.`);
      }
      if (hasPaymentHistory && values.patientId !== invoiceToEdit.patientId) {
        return showFormError('The patient cannot be changed after a payment is recorded.');
      }
      const previousTotal = invoiceToEdit.total;
      Object.assign(invoiceToEdit, {
        patientId: values.patientId, patientName: patientById(values.patientId)?.name || invoiceToEdit.patientName || '',
        date: issueDate, dueDate: values.dueDate,
        service: lines.map((item) => item.description).join(', '), lineItems: lines,
        subtotal: fromCents(totals.subtotalCents), tax: fromCents(totals.taxCents),
        discount: fromCents(totals.discountCents), insuranceEstimate: fromCents(totals.insuranceCents),
        total
      });
      invoiceToEdit.status = invoiceStatus(invoiceToEdit);
      auditBilling('Invoice updated', 'Invoice', invoiceToEdit.id,
        `Patient responsibility changed from ${moneyPrecise(previousTotal)} to ${moneyPrecise(total)}; due ${values.dueDate}.`);
      if (invoiceReturnPage === 'billing-patient') {
        activeBillingPatientId = invoiceToEdit.patientId;
        activeBillingInvoiceId = invoiceToEdit.id;
      }
    } else {
      data.invoices.unshift({
        id: nextInvoiceId(), patientId: values.patientId, patientName: patientById(values.patientId)?.name || '',
        date: issueDate, dueDate: values.dueDate, service: lines.map((item) => item.description).join(', '),
        lineItems: lines, subtotal: fromCents(totals.subtotalCents), tax: fromCents(totals.taxCents),
        discount: fromCents(totals.discountCents), insuranceEstimate: fromCents(totals.insuranceCents),
        total, paidAmount: 0, status: 'Due'
      });
      auditBilling('Invoice created', 'Invoice', data.invoices[0].id,
        `${data.invoices[0].service}; patient responsibility ${moneyPrecise(total)}; due ${values.dueDate}.`);
    }
    activePage = invoiceToEdit ? invoiceReturnPage : 'billing';
    billingView = 'invoices';
  } else if (modalMode === 'payment') {
    const invoice = data.invoices.find((item) => item.id === modalRecordId);
    const amountValue = Number(values.amount);
    const amountCents = toCents(amountValue);
    if (!invoice) return showFormError('This invoice could not be found.');
    if (!Number.isFinite(amountValue) || amountCents <= 0 || amountCents > invoiceBalanceCents(invoice)) {
      return showFormError(`Enter an amount greater than ₹0 and no more than ${moneyPrecise(invoiceBalance(invoice))}.`);
    }
    if (!values.date || values.date > dateKey(today)) return showFormError('Choose a payment date that is today or earlier.');
    const amount = fromCents(amountCents);
    invoice.paidAmount = fromCents(toCents(invoice.paidAmount || 0) + amountCents);
    invoice.status = invoiceBalanceCents(invoice) === 0 ? 'Paid' : 'Partially paid';
    data.payments.unshift({
      id: `pay${Date.now()}`, invoiceId: invoice.id, date: values.date || dateKey(today),
      amount, method: values.method, reference: values.reference.trim()
    });
    auditBilling('Payment recorded', 'Invoice', invoice.id,
      `${moneyPrecise(amount)} received by ${values.method}${values.reference.trim() ? `; ref ${values.reference.trim()}` : ''}. Balance ${moneyPrecise(invoiceBalance(invoice))}.`);
    activePage = paymentReturnPage;
  } else if (modalMode === 'recall') {
    const patient = patientById(modalRecordId);
    if (!patient) return showFormError('This patient could not be found.');
    patient.lastRecallContacted = dateKey(today);
    data.communications.unshift({
      id: `contact${Date.now()}`, patientId: patient.id, date: dateKey(today),
      channel: values.channel, outcome: values.outcome, note: values.note.trim()
    });
  } else if (modalMode === 'postpone-appointment') {
    const appointment = data.appointments.find((item) => item.id === modalRecordId);
    if (!appointment) return showFormError('This appointment could not be found.');
    if (['Completed', 'Cancelled', 'No-show', 'Postponed'].includes(appointment.status)) {
      return showFormError('Only an active appointment can be postponed.');
    }
    appointment.history = Array.isArray(appointment.history) ? appointment.history : [];
    appointment.history.unshift({
      type: 'Postponed', date: dateKey(today), fromDate: appointment.date, fromTime: appointment.time,
      reason: values.note.trim() ? `${values.reason} — ${values.note.trim()}` : values.reason
    });
    appointment.status = 'Postponed';
    activePage = 'appointments';
  } else if (modalMode === 'reschedule-appointment') {
    const appointment = data.appointments.find((item) => item.id === modalRecordId);
    if (!appointment) return showFormError('This appointment could not be found.');
    const startTime = appointmentTimeMinutes(values.time);
    if (startTime < 8 * 60 || startTime + Number(appointment.duration) > 18 * 60) {
      return showFormError('Choose a time between 8:00 AM and 6:00 PM that fits the full appointment.');
    }
    const candidate = { ...appointment, date: values.date, time: values.time };
    if (appointmentHasConflict(candidate, appointment.id)) {
      return showFormError('This provider has another appointment too close to that time. Home visits need a 30-minute travel buffer.');
    }
    appointment.history = Array.isArray(appointment.history) ? appointment.history : [];
    appointment.history.unshift({
      type: 'Rescheduled', date: dateKey(today), fromDate: appointment.date, fromTime: appointment.time,
      toDate: values.date, toTime: values.time, reason: values.reason
    });
    appointment.date = values.date;
    appointment.time = values.time;
    if (['Postponed', 'Cancelled', 'No-show'].includes(appointment.status)) appointment.status = 'Confirmed';
    activePage = 'appointments';
  } else if (modalMode === 'appointment' || modalMode === 'edit-appointment') {
    if (!patientById(values.patientId)) return showFormError('Choose a patient before booking this appointment.');
    if (values.visitType === 'Home visit' && !values.address.trim()) {
      return showFormError('Enter an address for the home visit.');
    }
    const startTime = appointmentTimeMinutes(values.time);
    const duration = Number(values.duration);
    if (startTime < 8 * 60 || startTime + duration > 18 * 60) {
      return showFormError('Choose a time between 8:00 AM and 6:00 PM that fits the full appointment.');
    }
    const candidate = {
      date: values.date, time: values.time, duration, provider: values.provider,
      visitType: values.visitType
    };
    if (appointmentHasConflict(candidate, editingAppointmentId)) {
      return showFormError('This provider has another appointment too close to that time. Home visits need a 30-minute travel buffer.');
    }
    let reminderConsentEventId = '';
    if (values.whatsappConsent === '1') {
      const patient = patientById(values.patientId);
      try {
        const consentResponse = await apiFetch('/api/whatsapp-consent', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ phone: patient?.phone || '' })
        });
        const consentPayload = await consentResponse.json().catch(() => null);
        if (!consentResponse.ok || !consentPayload?.ok || !consentPayload.consentEventId) {
          return showFormError(consentPayload?.error || 'Consent could not be recorded. Uncheck the consent option to save without reminders.');
        }
        reminderConsentEventId = consentPayload.consentEventId;
      } catch {
        return showFormError('Consent could not be recorded. Check your connection, or uncheck the consent option to save without reminders.');
      }
    }
    if (editingAppointmentId) {
      const appointment = data.appointments.find((item) => item.id === editingAppointmentId);
      if (!appointment) return showFormError('This appointment could not be found.');
      const scheduleChanged = appointment.date !== values.date || appointment.time !== values.time;
      if (scheduleChanged && !values.scheduleReason) {
        return showFormError('Choose a reason for changing the appointment date or time.');
      }
      if (scheduleChanged) {
        appointment.history = Array.isArray(appointment.history) ? appointment.history : [];
        appointment.history.unshift({
          type: 'Rescheduled', date: dateKey(today), fromDate: appointment.date, fromTime: appointment.time,
          toDate: values.date, toTime: values.time, reason: values.scheduleReason
        });
      }
      Object.assign(appointment, {
        patientId: values.patientId, date: values.date, time: values.time,
        procedure: values.procedure.trim(), provider: values.provider, duration,
        visitType: values.visitType, address: values.visitType === 'Home visit' ? values.address.trim() : '',
        accessNotes: values.visitType === 'Home visit' ? values.accessNotes.trim() : ''
      });
      if (reminderConsentEventId) appointment.reminderConsentEventId = reminderConsentEventId;
      if (['Cancelled', 'No-show'].includes(appointment.status) || (appointment.status === 'Postponed' && scheduleChanged)) {
        appointment.status = 'Confirmed';
      }
    } else {
      const createdAppointment = {
        id: `a${Date.now()}`, patientId: values.patientId, date: values.date, time: values.time,
        procedure: values.procedure.trim(), provider: values.provider, status: 'Confirmed', duration,
        visitType: values.visitType, address: values.visitType === 'Home visit' ? values.address.trim() : '',
        accessNotes: values.visitType === 'Home visit' ? values.accessNotes.trim() : '', history: [],
        reminderConsentEventId
      };
      data.appointments.push(createdAppointment);
      if (pendingEnquiryBooking) {
        const linkedEnquiryId = pendingEnquiryBooking.enquiryId;
        pendingEnquiryBooking = null;
        void updateEnquiryStatus(linkedEnquiryId, 'Scheduled', createdAppointment.id);
      }
    }
    activePage = 'appointments';
  } else if (modalMode === 'expense' || modalMode === 'edit-expense') {
    if (!canWriteAccounting()) return showFormError(`${activeOperator().role} access is read-only for operational expenses.`);
    const title = values.title.trim();
    const amountValue = Number(values.amount);
    const amountCents = toCents(amountValue);
    if (!title) return showFormError('Enter a description for this expense.');
    if (!Number.isFinite(amountValue) || amountCents <= 0) return showFormError('Enter an expense amount greater than ₹0.');
    if (!values.date) return showFormError('Choose an expense date.');
    const dueDate = values.dueDate || values.date;
    const receiptInput = document.getElementById('field-receiptFiles');
    const receiptFiles = receiptInput ? Array.from(receiptInput.files) : [];
    const maxBytes = 15 * 1024 * 1024;
    if (receiptFiles.some((file) => (!file.type.startsWith('image/') && file.type !== 'application/pdf') || file.size > maxBytes)) {
      return showFormError('Receipts must be images or PDFs under 15 MB each.');
    }
    const uploadedReceipts = receiptFiles.map((file, index) => ({
      id: `rec-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mime: file.type || 'application/octet-stream',
      size: file.size,
      uploadedAt: dateKey(today)
    }));
    if (receiptFiles.length) {
      const submitBtn = document.getElementById('form-submit');
      submitBtn.disabled = true;
      try {
        await storeImagingFiles(receiptFiles.map((file, index) => ({
          id: uploadedReceipts[index].id,
          name: file.name,
          size: file.size,
          type: uploadedReceipts[index].mime,
          lastModified: file.lastModified,
          blob: file
        })));
        storedImagingFileIds = uploadedReceipts.map((r) => r.id);
      } catch (error) {
        console.error('Unable to store receipt files in this browser.', error);
        return showFormError('Could not save receipt attachments in browser storage.');
      } finally {
        submitBtn.disabled = false;
      }
    }
    const amount = fromCents(amountCents);
    const operator = activeOperator();
    data.accountingExpenses = Array.isArray(data.accountingExpenses) ? data.accountingExpenses : [];
    if (modalMode === 'edit-expense') {
      const expense = data.accountingExpenses.find((item) => item.id === modalRecordId);
      if (!expense) return showFormError('This expense record could not be found.');
      const existingReceipts = Array.isArray(expense.receipts) ? expense.receipts : [];
      const removedIds = existingReceipts.filter((rec) => values[`removeReceipt-${rec.id}`]).map((rec) => rec.id);
      const keptReceipts = existingReceipts.filter((rec) => !removedIds.includes(rec.id));
      Object.assign(expense, {
        title, category: values.category, amount, date: values.date, dueDate,
        status: values.status, vendor: values.vendor.trim(),
        method: values.method, recurring: values.recurring || 'One-time', notes: values.notes.trim(),
        receipts: [...keptReceipts, ...uploadedReceipts]
      });
      if (removedIds.length) void deleteImagingFiles(removedIds).catch(() => {});
      auditAccounting('Expense updated', 'Expense', expense.id, `${title} · ${values.category} · ${moneyPrecise(amount)} (${values.status})`, values.date);
    } else {
      const newExpense = {
        id: `exp-${Date.now()}`, title, category: values.category, amount, date: values.date, dueDate,
        status: values.status, vendor: values.vendor.trim(),
        method: values.method, recurring: values.recurring || 'One-time', notes: values.notes.trim(),
        receipts: uploadedReceipts,
        createdBy: operator.name,
        createdByRole: operator.role
      };
      data.accountingExpenses.unshift(newExpense);
      auditAccounting('Expense recorded', 'Expense', newExpense.id, `${title} · ${values.category} · ${moneyPrecise(amount)} (${values.status})`, values.date);
    }
    accountingMonth = monthKeyOf(values.date);
    activePage = 'accounting';
    accountingView = 'expenses';
  } else if (modalMode === 'delete-expense') {
    if (!isPracticeOwner()) return showFormError('Only a Practice owner can delete expense records.');
    data.accountingExpenses = data.accountingExpenses || [];
    const index = data.accountingExpenses.findIndex((item) => item.id === modalRecordId);
    if (index === -1) return showFormError('This expense record could not be found.');
    const [removed] = data.accountingExpenses.splice(index, 1);
    const removedReceipts = Array.isArray(removed.receipts) ? removed.receipts.map((r) => r.id) : [];
    if (removedReceipts.length) void deleteImagingFiles(removedReceipts).catch(() => {});
    auditAccounting('Expense removed', 'Expense', removed.id, `${removed.title} · ${removed.category} · ${moneyPrecise(removed.amount)}`, removed.date);
    activePage = 'accounting';
    accountingView = 'expenses';
  } else if (modalMode === 'accounting-budgets') {
    if (!isPracticeOwner()) return showFormError('Only a Practice owner can update category budgets.');
    const nextBudgets = { ...DEFAULT_EXPENSE_BUDGETS };
    for (let idx = 0; idx < EXPENSE_CATEGORIES.length; idx += 1) {
      const cat = EXPENSE_CATEGORIES[idx];
      const val = Number(values[`budget_${idx}`]);
      if (!Number.isFinite(val) || val < 0) return showFormError(`Enter a valid non-negative budget for ${cat}.`);
      nextBudgets[cat] = fromCents(toCents(val));
    }
    data.accountingBudgets = nextBudgets;
    auditAccounting('Category budgets updated', 'Budget', 'all', 'Updated monthly operational expense budgets across all categories');
    activePage = 'accounting';
    accountingView = 'overview';
  } else if (modalMode === 'accounting-settings') {
    if (!isPracticeOwner()) return showFormError('Only a Practice owner can update opening balances and rates.');
    const openingCash = Number(values.openingCash);
    const openingBank = Number(values.openingBank);
    const taxReserveRate = Number(values.taxReserveRate);
    const commissionRate = Number(values.commissionRate);
    if (!Number.isFinite(openingCash) || !Number.isFinite(openingBank)) return showFormError('Enter valid numeric opening balances.');
    if (!Number.isFinite(taxReserveRate) || taxReserveRate < 0 || taxReserveRate > 100) return showFormError('Tax reserve rate must be between 0% and 100%.');
    if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 100) return showFormError('Commission rate must be between 0% and 100%.');
    data.accountingSettings = {
      openingCash: fromCents(toCents(openingCash)),
      openingBank: fromCents(toCents(openingBank)),
      taxReserveRate,
      commissionRate
    };
    auditAccounting('Balances & reserve rates updated', 'Settings', 'accounting', `Cash ${moneyPrecise(data.accountingSettings.openingCash)} · Bank ${moneyPrecise(data.accountingSettings.openingBank)} · Tax ${taxReserveRate}% · Commission ${commissionRate}%`);
    activePage = 'accounting';
    accountingView = 'overview';
  } else if (modalMode === 'goal' || modalMode === 'edit-goal') {
    if (!isPracticeOwner()) return showFormError('Only a Practice owner can create or edit financial goal targets.');
    const name = values.name.trim();
    const targetValue = Number(values.targetAmount);
    const targetCents = toCents(targetValue);
    const openingValue = Number(values.openingAmount || 0);
    const monthlyValue = values.monthlyTarget === '' ? 0 : Number(values.monthlyTarget);
    const interestRate = values.interestRate === '' ? 0 : Number(values.interestRate);
    if (!name) return showFormError('Enter a name for this goal or reserve.');
    if (!Number.isFinite(targetValue) || targetCents <= 0) return showFormError('Set a target amount greater than ₹0.');
    if (!Number.isFinite(openingValue) || openingValue < 0) return showFormError('Starting balance must be ₹0 or more.');
    if (!Number.isFinite(monthlyValue) || monthlyValue < 0) return showFormError('Monthly plan must be ₹0 or more.');
    if (!Number.isFinite(interestRate) || interestRate < 0 || interestRate > 100) return showFormError('Loan interest APR must be between 0% and 100%.');
    const targetAmount = fromCents(targetCents);
    const openingAmount = fromCents(toCents(openingValue));
    const monthlyTarget = fromCents(toCents(monthlyValue));
    data.accountingGoals = Array.isArray(data.accountingGoals) ? data.accountingGoals : [];
    if (modalMode === 'edit-goal') {
      const goal = data.accountingGoals.find((item) => item.id === modalRecordId);
      if (!goal) return showFormError('This goal could not be found.');
      const previousTarget = goal.targetAmount;
      Object.assign(goal, {
        name, type: values.type, targetAmount, openingAmount, monthlyTarget, interestRate,
        dueDate: values.dueDate || '', status: values.status, notes: values.notes.trim()
      });
      auditAccounting('Goal target updated', 'Goal', goal.id, `${name} (${values.type}) · target ${moneyPrecise(previousTarget)} → ${moneyPrecise(targetAmount)}`);
    } else {
      const newGoal = {
        id: `goal-${Date.now()}`, name, type: values.type, targetAmount, openingAmount,
        monthlyTarget, interestRate, dueDate: values.dueDate || '', status: values.status, notes: values.notes.trim()
      };
      data.accountingGoals.unshift(newGoal);
      auditAccounting('Goal created', 'Goal', newGoal.id, `${name} (${values.type}) · target ${moneyPrecise(targetAmount)}`);
    }
    activePage = 'accounting';
    accountingView = 'goals';
  } else if (modalMode === 'goal-contribution' || modalMode === 'goal-withdrawal' || modalMode === 'edit-goal-entry') {
    if (!canWriteAccounting()) return showFormError(`${activeOperator().role} access is read-only for goal entries.`);
    const isEditingEntry = modalMode === 'edit-goal-entry';
    const existingEntry = isEditingEntry ? (data.accountingGoalEntries || []).find((e) => e.id === modalRecordId) : null;
    if (isEditingEntry && !existingEntry) return showFormError('This goal history entry could not be found.');
    const goal = (data.accountingGoals || []).find((item) => item.id === (existingEntry ? existingEntry.goalId : modalRecordId));
    if (!goal) return showFormError('This goal could not be found.');
    const entryType = values.entryType === 'withdrawal' ? 'withdrawal' : 'contribution';
    const amountValue = Number(values.amount);
    const amountCents = toCents(amountValue);
    if (!Number.isFinite(amountValue) || amountCents <= 0) return showFormError('Enter an amount greater than ₹0.');
    if (!values.date) return showFormError('Choose a transaction date.');
    const amount = fromCents(amountCents);
    let principalAmount;
    let interestAmount;
    if (entryType === 'contribution' && goal.type === 'Loan payment') {
      const pBlank = values.principalAmount === undefined || values.principalAmount === '';
      const iBlank = values.interestAmount === undefined || values.interestAmount === '';
      if (pBlank && iBlank) {
        const remainingPrincipal = goalRemaining(goal);
        const monthlyRate = Number(goal.interestRate || 0) / 100 / 12;
        const estInterestCents = monthlyRate > 0 ? Math.min(amountCents, Math.round(toCents(remainingPrincipal) * monthlyRate)) : 0;
        interestAmount = fromCents(estInterestCents);
        principalAmount = fromCents(amountCents - estInterestCents);
      } else {
        const pVal = pBlank ? 0 : Number(values.principalAmount);
        const iVal = iBlank ? 0 : Number(values.interestAmount);
        if (!Number.isFinite(pVal) || pVal < 0 || !Number.isFinite(iVal) || iVal < 0) {
          return showFormError('Principal and interest portions must be ₹0 or more.');
        }
        if (!pBlank && iBlank) {
          if (toCents(pVal) > amountCents) return showFormError('Principal portion cannot exceed total payment amount.');
          principalAmount = fromCents(toCents(pVal));
          interestAmount = fromCents(amountCents - toCents(pVal));
        } else if (pBlank && !iBlank) {
          if (toCents(iVal) > amountCents) return showFormError('Interest portion cannot exceed total payment amount.');
          interestAmount = fromCents(toCents(iVal));
          principalAmount = fromCents(amountCents - toCents(iVal));
        } else {
          if (toCents(pVal) + toCents(iVal) !== amountCents) {
            return showFormError('Principal + interest must equal the total payment amount.');
          }
          principalAmount = fromCents(toCents(pVal));
          interestAmount = fromCents(toCents(iVal));
        }
      }
    }
    const operator = activeOperator();
    data.accountingGoalEntries = Array.isArray(data.accountingGoalEntries) ? data.accountingGoalEntries : [];
    const splitDetails = entryType === 'contribution' && goal.type === 'Loan payment' && principalAmount !== undefined
      ? ` (${moneyPrecise(principalAmount)} principal + ${moneyPrecise(interestAmount || 0)} interest)`
      : '';
    if (isEditingEntry) {
      Object.assign(existingEntry, {
        entryType, date: values.date, amount,
        principalAmount, interestAmount,
        method: values.method, note: values.note.trim(),
        actorName: operator.name, actorRole: operator.role
      });
      auditAccounting('Goal entry updated', 'Goal', goal.id, `${goal.name} · ${entryType} ${moneyPrecise(amount)}${splitDetails}`, values.date);
    } else {
      data.accountingGoalEntries.unshift({
        id: `ge-${Date.now()}`, goalId: goal.id, entryType, date: values.date,
        amount, principalAmount, interestAmount, method: values.method, note: values.note.trim(),
        actorName: operator.name, actorRole: operator.role
      });
      auditAccounting(
        entryType === 'withdrawal' ? 'Goal withdrawal recorded' : 'Goal contribution recorded',
        'Goal',
        goal.id,
        `${goal.name} · ${moneyPrecise(amount)}${splitDetails} (${moneyPrecise(goalContributed(goal))} / ${moneyPrecise(goal.targetAmount)})`,
        values.date
      );
    }
    accountingMonth = monthKeyOf(values.date);
    activePage = 'accounting';
    accountingView = 'goals';
  } else if (modalMode === 'delete-goal-entry') {
    if (!isPracticeOwner()) return showFormError('Only a Practice owner can delete goal history entries.');
    data.accountingGoalEntries = data.accountingGoalEntries || [];
    const index = data.accountingGoalEntries.findIndex((item) => item.id === modalRecordId);
    if (index === -1) return showFormError('This goal history entry could not be found.');
    const [removed] = data.accountingGoalEntries.splice(index, 1);
    const goal = (data.accountingGoals || []).find((g) => g.id === removed.goalId);
    auditAccounting('Goal entry deleted', 'Goal', removed.goalId, `${goal?.name || 'Goal'} · removed ${removed.entryType || 'contribution'} of ${moneyPrecise(removed.amount)}`, removed.date);
    activePage = 'accounting';
    accountingView = 'goals';
  } else if (modalMode === 'delete-goal') {
    if (!isPracticeOwner()) return showFormError('Only a Practice owner can delete financial goals.');
    data.accountingGoals = data.accountingGoals || [];
    const index = data.accountingGoals.findIndex((item) => item.id === modalRecordId);
    if (index === -1) return showFormError('This goal could not be found.');
    const [removed] = data.accountingGoals.splice(index, 1);
    data.accountingGoalEntries = (data.accountingGoalEntries || []).filter((entry) => entry.goalId !== removed.id);
    auditAccounting('Goal removed', 'Goal', removed.id, `${removed.name} (${moneyPrecise(removed.targetAmount)} target)`);
    if (accountingGoalFilterId === removed.id) accountingGoalFilterId = '';
    activePage = 'accounting';
    accountingView = 'goals';
  } else {
    return showFormError('This form action is not available.');
  }
  const returnToInventoryModal = modalMode === 'edit-supply' && inventoryEditReturnToModal;
  const syncScope = (modalMode === 'expense' || modalMode === 'edit-expense' || modalMode === 'delete-expense')
    ? 'expense'
    : modalMode === 'accounting-budgets'
      ? 'budgets'
      : modalMode === 'accounting-settings'
        ? 'settings'
        : modalMode === 'delete-goal'
          ? 'delete-goal'
          : (modalMode === 'goal' || modalMode === 'edit-goal' || modalMode === 'goal-contribution' || modalMode === 'goal-withdrawal' || modalMode === 'edit-goal-entry' || modalMode === 'delete-goal-entry')
            ? 'goal'
            : ['invoice', 'edit-invoice', 'payment', 'reverse-payment', 'billing-followup', 'complete-appointment'].includes(modalMode)
              ? 'billing'
              : ['supply', 'edit-supply', 'supplier', 'edit-supplier', 'purchase', 'supplier-payment', 'receive-purchase'].includes(modalMode)
                ? 'inventory'
                : modalMode === 'sign-prescription'
                  ? 'documents'
                  : '';
  const shouldSyncAppointmentReminders = [
    'appointment', 'edit-appointment', 'reschedule-appointment', 'postpone-appointment'
  ].includes(modalMode);
  if (!saveData(syncScope)) {
    if (storedImagingFileIds.length) {
      const fileIds = new Set(storedImagingFileIds);
      const failedRecordIndex = data.imaging.findIndex((image) =>
        image.files?.some((file) => fileIds.has(file.id))
      );
      if (failedRecordIndex !== -1) data.imaging.splice(failedRecordIndex, 1);
      try {
        await deleteImagingFiles(storedImagingFileIds);
      } catch (error) {
        console.error('Unable to clean up uploaded files after the record failed to save.', error);
        showFormError('The record could not be saved, and some uploaded files may remain in browser storage.');
      }
    }
    return;
  }
  if (shouldSyncAppointmentReminders) {
    window.clearTimeout(whatsappAppointmentSyncTimer);
    await syncWhatsAppAppointments();
  }
  const wasSignRx = modalMode === 'sign-prescription';
  modal.close();
  if (modalMode !== 'edit-supply') searchQuery = '';
  render();
  if (returnToInventoryModal) openModal('inventory-item', String(activeInventoryIndex));
  if (wasSignRx && previewSignedRxAfterSave) {
    activeDocPreview = previewSignedRxAfterSave;
    openModal('preview-document', previewSignedRxAfterSave.recordId);
  }
  showToast(modalMode === 'reschedule-appointment' || modalMode === 'postpone-appointment'
    ? 'Schedule updated.'
    : wasSignRx
      ? 'Prescription signed & stamped.'
      : syncScope
        ? 'Saved and synced with practice database.'
        : 'Saved in this browser.');
});

function setSidebarOpen(open) {
  const sidebar = document.getElementById('sidebar');
  const drawer = isDrawerNav();
  const next = Boolean(open && drawer);
  sidebar.classList.toggle('open', next);
  const backdrop = document.getElementById('sidebar-backdrop');
  if (backdrop) backdrop.hidden = !next;
  document.body.classList.toggle('nav-open', next);
  if (drawer) sidebar.toggleAttribute('inert', !next);
  else sidebar.removeAttribute('inert');
  document.getElementById('mobile-menu')?.setAttribute('aria-expanded', String(next));
  document.getElementById('tab-more')?.setAttribute('aria-expanded', String(next && isPhone()));
}

function setAccountDropdownOpen(open) {
  const toggle = document.querySelector('[data-account-menu-toggle]');
  const dropdown = document.getElementById('account-dropdown');
  if (!toggle || !dropdown) return;
  const next = Boolean(open);
  dropdown.hidden = !next;
  toggle.setAttribute('aria-expanded', String(next));
  toggle.setAttribute('aria-label', next ? 'Close account menu' : 'Open account menu');
}

document.getElementById('mobile-menu').addEventListener('click', () => {
  setSidebarOpen(!document.getElementById('sidebar').classList.contains('open'));
});
document.getElementById('sidebar-backdrop').addEventListener('click', () => setSidebarOpen(false));
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const dropdown = document.getElementById('account-dropdown');
  if (dropdown && !dropdown.hidden) {
    setAccountDropdownOpen(false);
    document.querySelector('[data-account-menu-toggle]')?.focus();
  }
  if (document.body.classList.contains('nav-open')) setSidebarOpen(false);
});

const OPTIONAL_HEADERS = new Set([
  'CONTACT', 'PHONE', 'DATE OF BIRTH', 'LAST VISIT', 'PROVIDER', 'CATEGORY', 'PREFERRED SUPPLIER',
  'LAST UNIT COST', 'TERMS', 'PRODUCTS', 'ISSUED', 'DUE DATE', 'CHARGED', 'PAID', 'TOTAL CHARGED',
  'TOTAL PAID', 'NEXT DUE', 'BILL DATE', 'RECEIVED', 'BILL TOTAL', 'METHOD', 'METHOD / NOTE',
  'REFERENCE', 'LOT / EXPIRY', 'NOTES', 'LOT', 'EXAMPLE ACCESS', 'SERVICE', 'NEXT VISIT',
  'ESTIMATE', 'SUPPLIER', 'EVENT', 'RECORD', 'FREQUENCY', 'BILLED', 'SUPPLIERS', 'GOALS',
  'CATEGORY / SOURCE', 'METHOD & RECEIPT', 'ENTRY TYPE'
]);
const KEEP_HEADER = /STATUS|STAGE|OWED|ON HAND|AMOUNT|ACTION|CHART|BALANCE|COLLECTED|EXPENSES|NET SURPLUS|IMPACT/;
const WRAP_HEADER = new Set(['NOTES', 'DETAILS', 'PROCEDURE', 'PATIENT & SERVICE', 'EXAMPLE ACCESS', 'METHOD / NOTE', 'RECORD', 'SERVICE', 'EXPENSE & PAYEE', 'NOTES & BREAKDOWN', 'DETAILS & OPERATOR']);

function primaryAction(buttons) {
  return buttons.find((button) => button.hasAttribute('data-appointment-status') || button.hasAttribute('data-plan-status') || button.hasAttribute('data-invoice') || button.hasAttribute('data-account-pay') || button.dataset.action === 'pay-purchase' || button.hasAttribute('data-accounting-expense-pay'))
    || buttons.find((button) => button.dataset.action === 'receive-purchase' || button.hasAttribute('data-open-chart') || button.hasAttribute('data-account-open') || button.hasAttribute('data-inventory-open-page') || button.hasAttribute('data-invoice-open-page') || button.hasAttribute('data-accounting-inspect-month'))
    || buttons[0];
}

function compactActions(group, phone) {
  const buttons = [...group.querySelectorAll(':scope > button')];
  if (!buttons.length) return;
  const primary = primaryAction(buttons);
  primary.classList.add('action-primary');
  if (!phone || buttons.length <= 2) return;
  const menu = document.createElement('div');
  menu.className = 'more-menu';
  buttons.filter((button) => button !== primary).forEach((button) => menu.appendChild(button));
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'table-action more-toggle';
  toggle.textContent = 'More';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-haspopup', 'true');
  group.append(toggle, menu);
}

function enhanceTable(table, phone) {
  const heads = [...table.querySelectorAll('thead th')];
  const labels = heads.map((th) => th.textContent.replace(/\s+/g, ' ').trim().toUpperCase());
  const rows = [...table.querySelectorAll('tbody tr')];
  labels.forEach((label, index) => {
    const optional = label === 'OPEN' || (index > 0 && index < labels.length - 1 && !KEEP_HEADER.test(label) && OPTIONAL_HEADERS.has(label));
    if (optional) heads[index].classList.add('col-optional');
    if (WRAP_HEADER.has(label)) heads[index].classList.add('col-wrap');
    rows.forEach((row) => {
      const cell = row.children[index];
      if (!cell || cell.tagName !== 'TD') return;
      if (cell.hasAttribute('colspan') || cell.classList.contains('table-empty')) {
        cell.classList.add('card-empty');
        return;
      }
      cell.dataset.label = label.charAt(0) + label.slice(1).toLowerCase();
      if (optional) cell.classList.add('col-optional');
      if (WRAP_HEADER.has(label)) cell.classList.add('col-wrap');
      if (index === 0) cell.classList.add('card-identity');
      if (/STATUS|STAGE/.test(label)) cell.classList.add('card-status');
      if (/ACTION|CHART|OPEN/.test(label)) cell.classList.add('card-actions');
    });
  });
  rows.forEach((row) => {
    row.querySelectorAll('td.card-actions').forEach((cell) => {
      let group = cell.querySelector('.table-actions');
      const loose = [...cell.children].filter((node) => node.tagName === 'BUTTON');
      if (!group && loose.length) {
        group = document.createElement('div');
        group.className = 'table-actions';
        loose.forEach((button) => group.appendChild(button));
        cell.appendChild(group);
      }
      if (group) compactActions(group, phone);
      else {
        const button = cell.querySelector('button');
        if (button) button.classList.add('action-primary');
      }
    });
  });
}

function enhanceFilters(bar) {
  if (bar.dataset.filtersReady === '1') return;
  const search = bar.querySelector('.search-box');
  const controls = [...bar.children].filter((el) => el !== search);
  const hasField = controls.some((el) => el.matches('select, label, input') || el.querySelector('select, input'));
  if (!hasField) return;
  bar.dataset.filtersReady = '1';
  const wrap = document.createElement('div');
  wrap.className = `toolbar-filters${filtersOpen ? ' open' : ''}`;
  controls.forEach((el) => wrap.appendChild(el));
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'button button-small filter-toggle';
  toggle.setAttribute('aria-expanded', String(filtersOpen));
  toggle.textContent = filtersOpen ? 'Hide filters' : 'Filters';
  toggle.addEventListener('click', () => {
    filtersOpen = wrap.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(filtersOpen));
    toggle.textContent = filtersOpen ? 'Hide filters' : 'Filters';
  });
  bar.append(toggle, wrap);
}

function polishResponsive() {
  const phone = isPhone();
  document.querySelectorAll('.table-wrap table').forEach((table) => enhanceTable(table, phone));
  document.querySelectorAll('.toolbar').forEach(enhanceFilters);
  document.querySelectorAll('.table-wrap').forEach((wrap) => {
    wrap.classList.toggle('can-scroll', wrap.scrollWidth > wrap.clientWidth + 12);
  });
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    const mode = layoutMode();
    const prev = document.body.dataset.layout;
    document.body.dataset.layout = mode;
    if (mode === 'desktop' || !document.getElementById('sidebar')?.classList.contains('open')) setSidebarOpen(false);
    if (prev !== mode && (prev === 'phone' || mode === 'phone')) render();
    else polishResponsive();
  }, 150);
});
document.body.dataset.layout = layoutMode();
if (isDrawerNav()) document.getElementById('sidebar')?.setAttribute('inert', '');

modal.addEventListener('click', (event) => {
  if (event.target === modal) modal.close();
});
modal.addEventListener('close', () => {
  clearReceiptPreviewUrls();
  pendingEnquiryBooking = null;
});

document.addEventListener('click', (event) => {
  const bookEnq = event.target.closest('[data-enquiry-book]');
  if (bookEnq) {
    bookEnquiryToSchedule(bookEnq.dataset.enquiryBook);
    return;
  }
  const statusEnq = event.target.closest('[data-enquiry-status]');
  if (statusEnq) {
    void updateEnquiryStatus(statusEnq.dataset.enquiryId, statusEnq.dataset.enquiryStatus);
    return;
  }
  const delEnq = event.target.closest('[data-enquiry-delete]');
  if (delEnq) {
    void deleteEnquiry(delEnq.dataset.enquiryDelete);
  }
});

document.addEventListener('click', (event) => {
  const emojiToggle = event.target.closest('[data-inbox-emoji-toggle]');
  const emojiPicker = document.querySelector('[data-inbox-emoji-picker]');
  if (emojiPicker && !event.target.closest('.inbox-emoji-picker') && !emojiToggle && !emojiPicker.hidden) {
    emojiPicker.hidden = true;
    document.querySelector('[data-inbox-emoji-toggle]')?.setAttribute('aria-expanded', 'false');
  }
  if (emojiToggle) {
    const expanded = emojiToggle.getAttribute('aria-expanded') !== 'true';
    if (emojiPicker) emojiPicker.hidden = !expanded;
    emojiToggle.setAttribute('aria-expanded', String(expanded));
    return;
  }
  const emojiButton = event.target.closest('[data-inbox-emoji]');
  if (emojiButton) {
    const emoji = emojiButton.dataset.inboxEmoji;
    const textarea = document.getElementById('whatsapp-inbox-text');
    if (textarea && emoji) {
      textarea.setRangeText(emoji, textarea.selectionStart, textarea.selectionEnd, 'end');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.focus();
    }
    if (emojiPicker) emojiPicker.hidden = true;
    document.querySelector('[data-inbox-emoji-toggle]')?.setAttribute('aria-expanded', 'false');
    return;
  }
  const backToConversations = event.target.closest('[data-inbox-back]');
  if (backToConversations) {
    whatsappInboxSelectedId = 0;
    whatsappInboxSelectedMessageIds = [];
    whatsappInboxSelectionMode = false;
    whatsappInboxReplyDraft = '';
    render();
    return;
  }
  const selectionToggle = event.target.closest('[data-inbox-selection-toggle]');
  if (selectionToggle) {
    whatsappInboxSelectionMode = !whatsappInboxSelectionMode;
    if (!whatsappInboxSelectionMode) whatsappInboxSelectedMessageIds = [];
    render();
    return;
  }
  const forwardSelected = event.target.closest('[data-inbox-forward-selected]');
  if (forwardSelected) {
    if (forwardSelected.disabled) return;
    document.getElementById('inbox-forward-dialog')?.showModal();
    return;
  }
  const closeForward = event.target.closest('[data-inbox-forward-close]');
  if (closeForward) {
    closeForward.closest('dialog')?.close();
    return;
  }
  const deleteSelected = event.target.closest('[data-inbox-delete-selected]');
  if (deleteSelected) {
    const messageIds = [...whatsappInboxSelectedMessageIds];
    if (!messageIds.length || !window.confirm(`Hide ${messageIds.length} selected message(s) from this clinic inbox? This will not delete them from WhatsApp.`)) return;
    void updateWhatsAppInbox({
      action: 'delete_for_me',
      conversationId: whatsappInboxSelectedId,
      messageIds
    });
    return;
  }
  const toolsToggle = event.target.closest('[data-inbox-tools-toggle]');
  if (toolsToggle) {
    document.getElementById('inbox-template-dialog')?.showModal();
    return;
  }
  const toolsClose = event.target.closest('[data-inbox-tools-close]');
  if (toolsClose) {
    toolsClose.closest('dialog')?.close();
    return;
  }
  if (event.target instanceof HTMLDialogElement
    && ['inbox-template-dialog', 'inbox-forward-dialog'].includes(event.target.id)) {
    event.target.close();
    return;
  }
  const selectedConversation = event.target.closest('[data-inbox-conversation]');
  if (selectedConversation) {
    whatsappInboxSelectedId = Number(selectedConversation.dataset.inboxConversation);
    whatsappInboxSelectedMessageIds = [];
    whatsappInboxSelectionMode = false;
    whatsappInboxReplyDraft = '';
    void loadWhatsAppInbox(whatsappInboxSelectedId);
    return;
  }
  const filter = event.target.closest('[data-inbox-filter]');
  if (filter) {
    whatsappInboxFilter = filter.dataset.inboxFilter;
    render();
    return;
  }
  if (event.target.closest('[data-inbox-refresh]')) {
    void loadWhatsAppInbox(whatsappInboxSelectedId);
    return;
  }
  const statusButton = event.target.closest('[data-inbox-status]');
  if (statusButton) {
    void updateWhatsAppInbox({ action: statusButton.dataset.inboxStatus, conversationId: whatsappInboxSelectedId });
  }
});

document.addEventListener('change', (event) => {
  if (event.target.matches('[data-inbox-message-select]')) {
    const messageId = Number(event.target.dataset.inboxMessageSelect);
    if (event.target.checked && !whatsappInboxSelectedMessageIds.includes(messageId)
      && whatsappInboxSelectedMessageIds.length >= 50) {
      event.target.checked = false;
      showToast('Select no more than 50 messages at a time.');
      return;
    }
    whatsappInboxSelectedMessageIds = event.target.checked
      ? [...new Set([...whatsappInboxSelectedMessageIds, messageId])]
      : whatsappInboxSelectedMessageIds.filter((id) => id !== messageId);
    render();
    return;
  }
  if (event.target.id === 'whatsapp-inbox-template') {
    const form = event.target.form;
    form.querySelectorAll('.inbox-template-check input[type="checkbox"]').forEach((checkbox) => {
      checkbox.checked = false;
    });
    form.elements.namedItem('proposedDate').value = '';
    form.elements.namedItem('proposedTime').value = '';
    syncWhatsAppTemplateFields();
    return;
  }
  if (event.target.id === 'whatsapp-inbox-appointment') {
    const form = event.target.form;
    form.querySelectorAll('.inbox-template-check input[type="checkbox"]').forEach((checkbox) => {
      checkbox.checked = false;
    });
    form.elements.namedItem('proposedDate').value = '';
    form.elements.namedItem('proposedTime').value = '';
    return;
  }
  if (event.target.name === 'proposedDate' || event.target.name === 'proposedTime') {
    const verified = event.target.form.elements.namedItem('availabilityVerified');
    if (verified) verified.checked = false;
    return;
  }
});

document.addEventListener('submit', (event) => {
  if (event.target.id === 'inbox-forward-form') {
    event.preventDefault();
    const form = event.target;
    const destinationId = Number(new FormData(form).get('destinationId'));
    const destination = whatsappInboxConversations.find((conversation) =>
      Number(conversation.id) === destinationId
    );
    if (!destination || destination.status !== 'open'
      || Date.parse(destination.serviceWindowExpiresAt || '') <= Date.now()
      || (destination.assignedStaffId && Number(destination.assignedStaffId) !== Number(activeOperator().id))) {
      showToast('That conversation is no longer available for forwarding.');
      return;
    }
    const text = String(new FormData(form).get('forwardText') || '').trim();
    if (!text || text.length > 4000) {
      showToast('The forwarded text must be between 1 and 4,000 characters.');
      return;
    }
    whatsappInboxForwardDraft = { conversationId: destinationId, text };
    whatsappInboxSelectedMessageIds = [];
    whatsappInboxSelectionMode = false;
    form.closest('dialog')?.close();
    void loadWhatsAppInbox(destinationId);
    return;
  }
  if (event.target.id === 'whatsapp-inbox-template-form') {
    event.preventDefault();
    const form = event.target;
    const values = new FormData(form);
    const checked = (name) => Boolean(form.elements.namedItem(name)?.checked);
    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    void updateWhatsAppInbox({
      action: 'send_template',
      conversationId: whatsappInboxSelectedId,
      template: String(values.get('template') || ''),
      appointmentId: String(values.get('appointmentId') || ''),
      proposedDate: String(values.get('proposedDate') || ''),
      proposedTime: String(values.get('proposedTime') || ''),
      availabilityVerified: checked('availabilityVerified'),
      patientAgreed: checked('patientAgreed'),
      scheduleUpdated: checked('scheduleUpdated'),
      scheduleConfirmed: checked('scheduleConfirmed'),
      cancellationConfirmed: checked('cancellationConfirmed')
    }, false, String(values.get('template') || '') === 'patient_reminder'
      ? 'Appointment reminder sent.'
      : 'Appointment update sent.');
    return;
  }
  if (event.target.id === 'whatsapp-inbox-reply') {
    event.preventDefault();
    const text = String(new FormData(event.target).get('text') || '').trim();
    if (!text) {
      showToast('Write a reply before sending.');
      return;
    }
    const submitButton = event.target.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    void updateWhatsAppInbox({ action: 'send', conversationId: whatsappInboxSelectedId, text }, true);
  }
});

async function updateWhatsAppInbox(body, clearReply = false, successMessage = 'Inbox updated.') {
  try {
    const response = await apiFetch('/api/whatsapp-inbox', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error(payload.error || 'The inbox action could not be completed.');
    if (body.action === 'send_template') document.getElementById('inbox-template-dialog')?.close();
    if (clearReply) {
      const textarea = document.getElementById('whatsapp-inbox-text');
      if (textarea) textarea.value = '';
      whatsappInboxReplyDraft = '';
    }
    if (body.action === 'delete_for_me') {
      whatsappInboxSelectedMessageIds = [];
      whatsappInboxSelectionMode = false;
    }
    await loadWhatsAppInbox(whatsappInboxSelectedId, true);
    if (!clearReply) showToast(successMessage);
  } catch (error) {
    showToast(error.message || 'The inbox action could not be completed.');
    if (body.action === 'send_template') {
      const submitButton = document.querySelector('#whatsapp-inbox-template-form button[type="submit"]');
      if (submitButton) submitButton.disabled = false;
    }
    if (activePage === 'whatsapp-inbox') await loadWhatsAppInbox(whatsappInboxSelectedId, true);
  }
}

async function sendAppointmentBookingConfirmation(button) {
  const appointment = data.appointments.find((item) => String(item.id) === button.dataset.sendBookingConfirmation);
  const patient = appointment ? patientById(appointment.patientId) : null;
  if (!appointment || !patient || !canWriteAccounting() || !scheduleSyncReady
    || appointment.status !== 'Confirmed' || !appointment.reminderConsentEventId || !patient.phone) {
    showToast('This appointment is not ready for a booking confirmation. Refresh and verify the shared schedule and consent.');
    return;
  }
  const scheduledAt = new Date(`${appointment.date}T${appointment.time}`);
  if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
    showToast('Booking confirmations are only available for future appointments.');
    return;
  }
  const appointmentLabel = `${formatDate(appointment.date, { month: 'short', day: 'numeric', year: 'numeric' })} at ${appointment.time}`;
  if (!window.confirm(`Send the approved WhatsApp booking confirmation to ${patient.name || 'this patient'} (${patient.phone}) for ${appointmentLabel}? This is a one-time attempt and cannot be retried.`)) {
    return;
  }

  button.disabled = true;
  try {
    const response = await apiFetch('/api/whatsapp-inbox', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'send_booking_confirmation',
        appointmentId: String(appointment.id),
        scheduleConfirmed: true
      })
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) {
      throw new Error(payload.error || 'The booking confirmation could not be sent.');
    }
    showToast('WhatsApp accepted the booking confirmation. Check the inbox for delivery status.');
  } catch (error) {
    showToast(`${error.message || 'The request result is uncertain.'} Check the inbox before trying again.`);
  } finally {
    button.disabled = false;
  }
}

function downloadCsv(filename, headers, rows) {
  const csv = [headers, ...rows].map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function signOutStaff() {
  try {
    const res = await apiFetch('/api/auth', {
      method: 'POST',
      body: new URLSearchParams({ action: 'logout' })
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || 'Could not sign out.');
    }
    window.location.assign('/admin');
  } catch (error) {
    console.error('Unable to close the staff session.', error);
    showToast(error.message || 'Could not sign out. Please try again.');
  }
}

data = loadData();
profile = loadProfile();
preferences = loadPreferences();
render();
void syncStaffFromServer().then(() => {
  void syncClinicScheduleFromServer();
  void loadWhatsAppRescheduleRequests();
});
void syncAccountingFromServer();
void syncDocumentsFromServer();
void syncEnquiriesFromServer();
void syncWhatsAppAppointments();
window.setInterval(() => {
  if (activePage === 'whatsapp-inbox') void loadWhatsAppInbox(whatsappInboxSelectedId, true);
}, 15000);
window.setInterval(() => {
  void syncEnquiriesFromServer(true);
  if (canWriteAccounting()) void loadWhatsAppRescheduleRequests(true);
  const currentDate = dateKey(new Date());
  if (currentDate !== dateKey(today)) {
    today = new Date();
    render();
  }
}, 30000);
