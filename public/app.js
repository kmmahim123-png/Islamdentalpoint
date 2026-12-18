import {
  sb,
  DOCTOR,
  DEFAULT_CHAMBER_HOURS,
  getSlotsForDate,
  getHoursForDate,
  getHourOptionsList,
  isTuesday,
  isFriday,
  TEETH_UPPER,
  TEETH_LOWER,
  TOOTH_STATES,
  DAYS_SHORT,
  MONTHS_SHORT,
  PATIENT_REVIEWS,
  formatBdt,
  formatTimeSlot,
  shortTimeSlot
} from './data.js?v=7';

const PRIMARY_CHAMBER_ID = 'islam-dental';
const SYSTEM_NOTES_PHONE = '__DOCTOR_NOTES__';
const SYSTEM_NOTES_DATE = '2099-12-31';
const SCHEDULE_PREFIX = 'SCHEDULE_JSON:';
const SMS_RATE_BDT = 0.4;

let revealObserver = null;
let activeReviewIdx = 0;
let reviewAutoTimer = null;

const todayIso = () => {
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
};

const shiftIsoDate = (iso, deltaDays) => {
  const d = new Date((iso || todayIso()) + 'T12:00:00');
  d.setDate(d.getDate() + deltaDays);
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
};

const isStandaloneApp = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

const state = {
  services: [],
  clinicState: {
    active_chamber_id: PRIMARY_CHAMBER_ID,
    current_serial: 1,
    queue_status: 'open',
    notice_en: 'Regular consultations 5:00 PM – 10:00 PM daily (15-min Express Slots on Tuesdays).'
  },
  queueSummary: { total_today: 0, confirmed_today: 0, completed_today: 0 },
  selectedServiceCat: 'all',
  selectedCase: 'crown',
  bookedSlots: new Set(),
  // Doctor Admin App state
  adminPass: localStorage.getItem('dr_rasel_admin_pass') || '',
  isAdminUnlocked: false,
  appointments: [],
  transactions: [],
  dateSummary: [],
  focusDate: todayIso(),
  apptFilter: 'focus',
  financePeriod: 'monthly',
  searchQuery: '',
  // Cloud-synced Notes & SMS Config
  notesRecordId: null,
  doctorNotes: JSON.parse(localStorage.getItem('dr_rasel_notes_cache') || '[]'),
  noteSearch: '',
  smsConfig: JSON.parse(localStorage.getItem('dr_rasel_sms_cfg') || 'null') || {
    provider: 'bulksmsbd',
    senderId: '8809617645780',
    apiKey: ''
  },
  smsLogs: JSON.parse(localStorage.getItem('dr_rasel_sms_logs') || '[]'),
  scheduleConfig: JSON.parse(localStorage.getItem('dr_rasel_schedule_cfg') || 'null') || {
    default: { ...DEFAULT_CHAMBER_HOURS },
    dates: {}
  },
  reminderTime: localStorage.getItem('dr_rasel_reminder_time') || '10:00',
  reminderEnabled: localStorage.getItem('dr_rasel_reminder_enabled') !== '0',
  autoSmsEnabled: localStorage.getItem('dr_rasel_auto_sms_enabled') === '1',
  autoSmsTime: localStorage.getItem('dr_rasel_auto_sms_time') || '10:00',
  reminderTimerId: null,
  modalBookedSlots: new Set(),
  editingOriginalSlot: '',
  activeClinicalAppt: null,
  selectedBrush: 'crown',
  workingToothChart: {},
  deferredInstallPrompt: null
};

const $ = (id) => document.getElementById(id);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
});

function formatDateDMY(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function showToast(msg) {
  const box = $('toastBox');
  if (!box) return;
  box.textContent = msg;
  box.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => box.classList.add('hidden'), 3600);
}

function escapeHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanNotice(text) {
  if (!text || /[\u0980-\u09FF]/.test(text) || text.includes('Abedin')) {
    return 'Regular consultations at Islam Dental Point, 5:00 PM – 10:00 PM daily (15-min Express Slots on Tuesdays).';
  }
  return text;
}

function unlockAdminPwa() {
  if (!document.getElementById('dynamicAdminManifest')) {
    const link = document.createElement('link');
    link.id = 'dynamicAdminManifest';
    link.rel = 'manifest';
    link.href = '/admin-manifest.json';
    document.head.appendChild(link);
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

/* ==================== SCHEDULE & MONTHLY SMS TRACKING ==================== */
function parseScheduleFromClinicState(cs) {
  const raw = cs?.ivr_script_bn || '';
  if (typeof raw === 'string' && raw.startsWith(SCHEDULE_PREFIX)) {
    try {
      const parsed = JSON.parse(raw.slice(SCHEDULE_PREFIX.length));
      if (parsed && typeof parsed === 'object') {
        state.scheduleConfig = {
          default: parsed.default || { ...DEFAULT_CHAMBER_HOURS },
          dates: parsed.dates || {}
        };
        localStorage.setItem('dr_rasel_schedule_cfg', JSON.stringify(state.scheduleConfig));
      }
    } catch (_) {}
  }
}

function formatHoursRange(start, end) {
  return `${formatTimeSlot(start)} – ${formatTimeSlot(end)}`;
}

function recordSmsSent({ to = '', type = 'booking' } = {}) {
  const iso = todayIso();
  state.smsLogs.push({
    id: 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    month: iso.slice(0, 7),
    date: iso,
    to: String(to || ''),
    type
  });
  // Keep last 1500 entries so vault stays compact
  if (state.smsLogs.length > 1500) {
    state.smsLogs = state.smsLogs.slice(-1500);
  }
  localStorage.setItem('dr_rasel_sms_logs', JSON.stringify(state.smsLogs));
  if (state.isAdminUnlocked) {
    renderMonthlySmsSummary();
    persistNotesAndSmsToCloud().catch(() => {});
  }
}

function getMonthlySmsStats() {
  const curMonth = todayIso().slice(0, 7);
  const count = state.smsLogs.filter((entry) => entry && entry.month === curMonth).length;
  const cost = Number((count * SMS_RATE_BDT).toFixed(2));
  return { curMonth, count, cost };
}

function renderMonthlySmsSummary() {
  const { curMonth, count, cost } = getMonthlySmsStats();
  const [yr, mo] = curMonth.split('-');
  const monthLabel = `${MONTHS_SHORT[Math.max(0, Number(mo) - 1)] || mo} ${yr}`;
  if ($('smsMonthLabel')) $('smsMonthLabel').textContent = `Month: ${monthLabel}`;
  if ($('smsMonthCount')) $('smsMonthCount').textContent = String(count);
  if ($('smsMonthCost')) $('smsMonthCost').textContent = `৳${cost.toFixed(2)}`;
  if ($('reminderTimeInput')) $('reminderTimeInput').value = state.reminderTime || '10:00';
}

/* ==================== BULKSMSBD DISPATCH ==================== */
async function sendBookingSms({ phone, patientName, date, time, serialNo, customMessage, smsType = 'booking', appointmentId = '' }) {
  try {
    const res = await fetch('/api/sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        patientName,
        chamberName: DOCTOR.clinicName,
        date,
        timeLabel: formatTimeSlot(time),
        serialNo,
        customMessage,
        appointmentId,
        adminPass: state.adminPass || '',
        apiKey: state.smsConfig.apiKey || '',
        senderId: state.smsConfig.senderId || '',
        provider: state.smsConfig.provider || 'bulksmsbd'
      })
    });
    const json = await res.json();
    if (json?.ok) {
      recordSmsSent({ to: phone, type: smsType });
    }
    return json;
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function sendBulkSms(items = [], smsType = 'reminder') {
  try {
    const batch = items.map((item) => ({
      phone: item.phone,
      patientName: item.patientName,
      chamberName: DOCTOR.clinicName,
      date: item.date,
      timeLabel: formatTimeSlot(item.time),
      serialNo: item.serialNo,
      customMessage: item.customMessage
    }));
    const res = await fetch('/api/sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        batch,
        adminPass: state.adminPass || '',
        apiKey: state.smsConfig.apiKey || '',
        senderId: state.smsConfig.senderId || '',
        provider: state.smsConfig.provider || 'bulksmsbd'
      })
    });
    const json = await res.json();
    if (json?.ok && Array.isArray(json.results)) {
      json.results.forEach((r) => {
        if (r?.ok) recordSmsSent({ to: r.to, type: smsType });
      });
    }
    return json;
  } catch (err) {
    return { ok: false, sent: 0, total: items.length, error: err.message };
  }
}

/* ==================== REAL CLINICAL BEFORE / AFTER SMILE PHOTOS ==================== */
function renderBeforeAfter() {
  const mode = state.selectedCase;
  const afterSrc = mode === 'crown' ? '/ba-crown-after.jpg' : '/ba-whitening-after.jpg';
  const beforeSrc = mode === 'crown' ? '/ba-crown-before.jpg' : '/ba-whitening-before.jpg';
  const altLabel = mode === 'crown' ? 'Zirconia Ceramic Crown' : 'Ultrasonic Scaling and Whitening';

  $('baAfterGraphic').innerHTML = `<img src="${afterSrc}" alt="After ${altLabel}" loading="lazy" draggable="false" />`;
  $('baBeforeGraphic').innerHTML = `<img src="${beforeSrc}" alt="Before ${altLabel}" loading="lazy" draggable="false" />`;

  const desc = $('baCaseDesc');
  if (mode === 'crown') {
    desc.innerHTML = `
      <h3>Natural Zirconia Ceramic Crowns</h3>
      <p>Precision shade-matched Zirconia crowns and prosthodontic bridges restoring natural strength and aesthetics.</p>
      <a href="#booking" class="d1-pill d1-dark"><span class="d1-pill-inner"><span>Book Consultation</span><i class="d1-arrow">→</i></span></a>`;
  } else {
    desc.innerHTML = `
      <h3>Ultrasonic Scaling &amp; Whitening</h3>
      <p>Gentle ultrasonic plaque and calculus removal with clinical polishing for healthy gums and a brighter smile.</p>
      <a href="#booking" class="d1-pill d1-dark"><span class="d1-pill-inner"><span>Book Scaling</span><i class="d1-arrow">→</i></span></a>`;
  }
}

/* ==================== PUBLIC WEBSITE RENDERING (100% ENGLISH) ==================== */
function renderHeroWordStagger() {
  const titleEl = $('heroTitleEl');
  const bioEl = $('heroBio');
  if (titleEl) {
    titleEl.classList.remove('words-ready');
    const w1 = ['Trust', 'Your', 'Smile', 'to', 'a'];
    const w2 = ['Real', 'BDS', 'Doctor'];
    let idx = 0;
    const p1 = w1.map((w) => `<span class="w-blur" style="--wd:${idx++ * 52}ms">${w}</span>`).join(' ');
    const p2 = w2.map((w) => `<span class="w-blur w-blur-accent" style="--wd:${idx++ * 52}ms">${w}</span>`).join(' ');
    titleEl.innerHTML = `${p1} ${p2}`;
  }
  if (bioEl) {
    bioEl.classList.remove('words-ready');
    const bw = DOCTOR.bio.split(/\s+/);
    bioEl.innerHTML = bw.map((w, i) => `<span class="w-blur" style="--wd:${180 + i * 24}ms">${escapeHtml(w)}</span>`).join(' ');
  }
  $('heroDegreeList').innerHTML = DOCTOR.degrees.map((d) => `<li>${escapeHtml(d)}</li>`).join('');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      titleEl?.classList.add('words-ready');
      bioEl?.classList.add('words-ready');
    });
  });
}

function renderLiveStatus() {
  const cs = state.clinicState;
  const statusMap = {
    open: { text: 'Open Now', cls: 'live-pill' },
    break: { text: 'Short Break', cls: 'z-pill' },
    closed: { text: 'Closed', cls: 'z-pill' }
  };
  const st = statusMap[cs.queue_status] || statusMap.open;

  $('liveQueueStatusBadge').className = st.cls;
  $('liveQueueStatusBadge').textContent = st.text;
  $('liveCurrentSerial').textContent = '#' + String(cs.current_serial || 1).padStart(2, '0');
  $('liveTodayTotal').textContent = String(state.queueSummary.total_today || 0).padStart(2, '0');
  $('liveTodayConfirmed').textContent = String(state.queueSummary.confirmed_today || 0).padStart(2, '0');
  $('publicDoctorNotice').textContent = cleanNotice(cs.notice_en);
  $('ribbonStatusText').textContent = `${st.text} • ${DOCTOR.clinicName} • Serial #${cs.current_serial || 1}`;
}

function renderServices() {
  const cat = state.selectedServiceCat;
  const list = state.services.filter((s) => {
    if (cat === 'all') return true;
    if (cat === 'cosmetic') return s.category === 'cosmetic' || s.category === 'surgery';
    return s.category === cat;
  });

  $('servicesGrid').innerHTML = list
    .map((s, idx) => {
      const title = s.title_en || s.title_bn;
      const desc = s.desc_en || 'Modern sterile dental treatment by specialist surgeon.';
      const priceText =
        s.price_max && s.price_max > s.price_min
          ? `${formatBdt(s.price_min)} – ${formatBdt(s.price_max)}`
          : formatBdt(s.price_min);

      return `
        <article class="service-card card-pop" style="--cd:${(idx % 3) * 85}ms">
          <div>
            <div class="sv-top">
              <span class="sv-index">${String(idx + 1).padStart(2, '0')}</span>
              <span class="sv-dur">~${s.duration_mins || 30}m</span>
            </div>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(desc)}</p>
          </div>
          <div class="sv-foot">
            <span class="sv-price">${priceText}</span>
            <button type="button" class="btn-ice-pill btn-sm book-service-trigger" data-sv-title="${escapeHtml(title)}">
              Book →
            </button>
          </div>
        </article>`;
    })
    .join('');

  if (revealObserver) {
    $('servicesGrid').querySelectorAll('.card-pop').forEach((el) => revealObserver.observe(el));
  }

  document.querySelectorAll('.book-service-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('bkService').value = btn.dataset.svTitle;
      document.getElementById('booking').scrollIntoView({ behavior: 'smooth' });
    });
  });
}

function renderChambers() {
  $('chamberCardsList').innerHTML = `
    <div class="chamber-card active">
      <span class="chamber-badge">Main Chamber</span>
      <h3>${DOCTOR.clinicName}</h3>
      <div class="chamber-meta">
        <div>📍 ${DOCTOR.address}</div>
        <div>🕔 ${DOCTOR.hours}</div>
        <div>📞 ${DOCTOR.phoneDisplay}</div>
      </div>
      <div class="btn-row-wrap">
        <a href="${DOCTOR.mapUrl}" target="_blank" rel="noopener" class="btn-ice-pill btn-sm">Google Maps ↗</a>
        <a href="#booking" class="btn-blue-solid btn-sm">Book Appointment →</a>
      </div>
    </div>`;
}

function renderBookingSelectors() {
  const svSelect = $('bkService');
  const prevSv = svSelect.value;
  svSelect.innerHTML = state.services
    .map((s) => {
      const title = s.title_en || s.title_bn;
      return `<option value="${escapeHtml(title)}" data-fee="${s.price_min}">${escapeHtml(title)} (${formatBdt(s.price_min)})</option>`;
    })
    .join('');
  if (prevSv) svSelect.value = prevSv;

  if (!$('bkDate').value) {
    const defDate = todayIso();
    $('bkDate').value = isFriday(defDate) ? shiftIsoDate(defDate, 1) : defDate;
  }
  const dateVal = $('bkDate').value;
  const isFri = isFriday(dateVal);

  $('publicFridayOffBanner')?.classList.toggle('hidden', !isFri);
  $('publicTuesdayBadge').classList.toggle('hidden', isFri || !isTuesday(dateVal));

  if (isFri) {
    $('bkTime').value = '';
    $('bkTimeSlots').innerHTML =
      '<div class="muted-sm" style="grid-column:1/-1;text-align:center;padding:0.65rem;color:#BE123C;font-weight:600;">Chamber closed on Friday (Weekly Off). Please pick Saturday–Thursday.</div>';
    $('allSlotsFullMsg')?.classList.add('hidden');
    if ($('bkSubmitBtn')) $('bkSubmitBtn').disabled = true;
    return;
  }

  const slots = getSlotsForDate(dateVal, state.scheduleConfig);

  let curSlot = $('bkTime').value || slots[0].value;
  if (!slots.some((s) => s.value === curSlot) || state.bookedSlots.has(curSlot)) {
    const firstFree = slots.find((s) => !state.bookedSlots.has(s.value));
    curSlot = firstFree ? firstFree.value : '';
    $('bkTime').value = curSlot;
  }

  const allFull = slots.every((s) => state.bookedSlots.has(s.value));
  const fullMsg = $('allSlotsFullMsg');
  if (fullMsg) {
    fullMsg.textContent = 'All time slots for this date are booked. Please choose another date.';
    fullMsg.classList.toggle('hidden', !allFull);
  }
  if ($('bkSubmitBtn')) $('bkSubmitBtn').disabled = allFull;

  $('bkTimeSlots').innerHTML = slots
    .map((slot) => {
      const isBooked = state.bookedSlots.has(slot.value);
      const isActive = !isBooked && slot.value === curSlot;
      return `<button type="button" class="slot-chip ${isActive ? 'active' : ''} ${isBooked ? 'slot-booked' : ''}" data-slot="${slot.value}" ${isBooked ? 'disabled' : ''}>
        <span>${slot.label}</span>
        ${isBooked ? '<small>Booked</small>' : ''}
      </button>`;
    })
    .join('');

  $('bkTimeSlots').querySelectorAll('.slot-chip:not([disabled])').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('bkTime').value = btn.dataset.slot;
      renderBookingSelectors();
    });
  });
}

async function loadBookedSlots() {
  const dateVal = $('bkDate').value || todayIso();
  const { data, error } = await sb.rpc('get_booked_slots', {
    p_date: dateVal,
    p_chamber_id: PRIMARY_CHAMBER_ID
  });
  if (!error && Array.isArray(data)) {
    state.bookedSlots = new Set(data);
    renderBookingSelectors();
  }
}

async function loadPublicData() {
  const [svRes, csRes] = await Promise.all([
    sb.from('services').select('*').order('sort_order', { ascending: true }),
    sb.from('clinic_state').select('*').eq('id', 1).single()
  ]);

  if (svRes.data) state.services = svRes.data;
  if (csRes.data) {
    state.clinicState = csRes.data;
    parseScheduleFromClinicState(csRes.data);
  }

  const qRes = await sb.rpc('get_queue_summary', {
    p_date: todayIso(),
    p_chamber_id: PRIMARY_CHAMBER_ID
  });
  if (qRes.data) state.queueSummary = qRes.data;

  renderLiveStatus();
  renderServices();
  renderChambers();
  renderBookingSelectors();
  await loadBookedSlots();
}

let realtimeDebounceTimer = null;
function setupRealtime() {
  sb.channel('clinic-live-channel')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'clinic_state' }, (payload) => {
      if (payload.new) {
        state.clinicState = payload.new;
        parseScheduleFromClinicState(payload.new);
        renderLiveStatus();
        renderBookingSelectors();
      }
      clearTimeout(realtimeDebounceTimer);
      const jitter = 600 + Math.floor(Math.random() * 1200);
      realtimeDebounceTimer = setTimeout(async () => {
        const qRes = await sb.rpc('get_queue_summary', {
          p_date: todayIso(),
          p_chamber_id: PRIMARY_CHAMBER_ID
        });
        if (qRes.data) {
          state.queueSummary = qRes.data;
          renderLiveStatus();
        }
        await loadBookedSlots();
        if (state.isAdminUnlocked) await loadAdminDashboard(true);
      }, jitter);
    })
    .subscribe();
}

async function handlePublicBooking(e) {
  e.preventDefault();
  if (isFriday($('bkDate').value)) {
    showToast("Friday is Doctor's Weekly Off. Please select another date.");
    return;
  }
  const btn = $('bkSubmitBtn');
  const lbl = $('bkSubmitLabel');
  const enteredPhone = $('bkPhone').value.trim();
  btn.disabled = true;
  if (lbl) lbl.textContent = 'Booking...';

  try {
    const svOpt = $('bkService').selectedOptions[0];
    const estFee = Number(svOpt?.dataset?.fee || 500);
    const { data, error } = await sb.rpc('book_appointment', {
      p_name: $('bkName').value,
      p_phone: enteredPhone,
      p_age: $('bkAge').value ? Number($('bkAge').value) : null,
      p_chamber_id: PRIMARY_CHAMBER_ID,
      p_service_name: $('bkService').value,
      p_date: $('bkDate').value,
      p_time: $('bkTime').value,
      p_fee: estFee,
      p_notes: $('bkNotes').value
    });

    if (error) throw error;

    const smsRes = await sendBookingSms({
      phone: enteredPhone,
      patientName: data.patient_name,
      date: data.appointment_date,
      time: data.appointment_time,
      serialNo: data.serial_no,
      appointmentId: data.id
    });

    const serialStr = String(data.serial_no).padStart(2, '0');
    const waMsg = encodeURIComponent(
      `Hello, I am ${data.patient_name}. I booked Serial #${serialStr} at ${DOCTOR.clinicName} on ${data.appointment_date} at ${formatTimeSlot(data.appointment_time)}.`
    );

    const smsLine = smsRes?.ok
      ? '📩 Confirmation SMS sent to your mobile number!'
      : '✓ Booking confirmed in clinic schedule.';

    const ticket = $('bookingSuccessTicket');
    ticket.innerHTML = `
      <h3>✓ Appointment Confirmed</h3>
      <p style="font-size:1.4rem;font-weight:800;margin:0.3rem 0;">Serial Token: #${serialStr}</p>
      <p style="margin:0.2rem 0;font-size:0.9rem;">${DOCTOR.clinicName} • ${escapeHtml(data.appointment_date)} • ${escapeHtml(formatTimeSlot(data.appointment_time))}</p>
      <p style="margin:0.35rem 0 0.85rem;font-size:0.83rem;color:#BAE6FD;">${smsLine}</p>
      <a href="https://wa.me/8801784676307?text=${waMsg}" target="_blank" rel="noopener" class="btn-ice-pill btn-sm">Send Copy on WhatsApp ↗</a>
    `;
    ticket.classList.remove('hidden');
    $('publicBookingForm').reset();
    $('bkDate').value = todayIso();
    showToast(`Serial #${serialStr} booked!`);
    await loadBookedSlots();
    await loadPublicData();
  } catch (err) {
    const rawMsg = err.message || 'Could not complete booking';
    if (rawMsg.includes('SLOT_TAKEN') || rawMsg.includes('uq_appointments_active_slot')) {
      showToast('This time slot was just taken. Please pick another open slot.');
      await loadBookedSlots();
    } else {
      showToast(rawMsg);
    }
  } finally {
    btn.disabled = false;
    if (lbl) lbl.textContent = 'Confirm Appointment';
  }
}

async function handlePatientLookup(e) {
  e.preventDefault();
  const phone = $('lookupPhoneInput').value.trim();
  const box = $('lookupResults');
  box.innerHTML = '<div class="muted-sm">Searching...</div>';
  const { data, error } = await sb.rpc('check_my_booking', { p_phone: phone });
  if (error || !data || !data.length) {
    box.innerHTML = '<div class="lookup-item">No booking found for this mobile number.</div>';
    return;
  }
  box.innerHTML = data
    .map((a) => {
      const due = Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0));
      const badge =
        a.status === 'confirmed' || a.status === 'completed'
          ? '<span class="z-pill z-pill-ok">✓ Confirmed</span>'
          : '<span class="z-pill">Scheduled</span>';
      return `
        <div class="lookup-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
            <strong>Serial #${a.serial_no} — ${escapeHtml(a.patient_name)}</strong>
            ${badge}
          </div>
          <div>📅 ${escapeHtml(a.appointment_date)} • ${escapeHtml(formatTimeSlot(a.appointment_time))}</div>
          <div>💳 Total: ${formatBdt(a.total_fee)} • Paid: ${formatBdt(a.paid_amount)} • Due: <b>${formatBdt(due)}</b></div>
          ${a.next_visit_date ? `<div style="color:#0055CC;font-weight:700;margin-top:0.2rem;">📌 Next Visit: ${escapeHtml(a.next_visit_date)} (${escapeHtml(a.next_visit_note || 'Follow-up')})</div>` : ''}
        </div>`;
    })
    .join('');
}

/* ==================== DOCTOR ADMIN APP AUTH & CLOUD SYNC ==================== */
async function attemptAdminLogin(pass, silent = false) {
  try {
    const { data: ok, error } = await sb.rpc('verify_admin', { p_pass: pass });
    if (error) {
      if (!silent) {
        $('adminLoginError').textContent = 'Unable to connect to database. Try again.';
        $('adminLoginError').classList.remove('hidden');
      }
      return false;
    }
    if (!ok) {
      if (!silent) {
        $('adminLoginError').textContent = 'Incorrect password!';
        $('adminLoginError').classList.remove('hidden');
      }
      return false;
    }
    state.adminPass = pass;
    state.isAdminUnlocked = true;
    localStorage.setItem('dr_rasel_admin_pass', pass);
    $('adminLoginError').classList.add('hidden');
    $('adminLoginModal').classList.add('hidden');

    unlockAdminPwa();
    await loadAdminDashboard();
    showAdminScreen(true);
    if (!silent) showToast('Welcome back, Dr. Rasel!');
    return true;
  } catch (_) {
    return false;
  }
}

function showAdminScreen(show) {
  document.documentElement.classList.remove('boot-admin');
  $('publicView').classList.toggle('hidden', show);
  $('siteHeader').classList.toggle('hidden', show);
  $('topRibbon').classList.toggle('hidden', show);
  // Hide floating WhatsApp button inside Doctor Admin Panel!
  $('publicWhatsappFloat').classList.toggle('hidden', show);
  $('adminView').classList.toggle('hidden', !show);
  if (show) {
    startReminderWatcher();
  } else if (state.reminderTimerId) {
    clearInterval(state.reminderTimerId);
    state.reminderTimerId = null;
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadAdminDashboard(silent = false) {
  if (!state.adminPass) return;
  const { data, error } = await sb.rpc('admin_get_all', { p_pass: state.adminPass });
  if (error || !data) {
    if (!silent) showToast('Failed to load dashboard data');
    return;
  }

  const rawAppts = data.appointments || [];
  const sysRow = rawAppts.find((a) => a.patient_phone === SYSTEM_NOTES_PHONE);
  if (sysRow) {
    state.notesRecordId = sysRow.id;
    if (Array.isArray(sysRow.prescription?.notes)) {
      state.doctorNotes = sysRow.prescription.notes;
      localStorage.setItem('dr_rasel_notes_cache', JSON.stringify(state.doctorNotes));
    }
    if (sysRow.prescription?.sms_cfg) {
      state.smsConfig = { ...state.smsConfig, ...sysRow.prescription.sms_cfg };
      localStorage.setItem('dr_rasel_sms_cfg', JSON.stringify(state.smsConfig));
    }
    if (Array.isArray(sysRow.prescription?.sms_logs)) {
      // Merge cloud logs with any local-only logs (e.g. from public booking on this device)
      const byId = new Map();
      [...sysRow.prescription.sms_logs, ...state.smsLogs].forEach((entry) => {
        if (entry && entry.id) byId.set(entry.id, entry);
      });
      state.smsLogs = Array.from(byId.values()).slice(-1500);
      localStorage.setItem('dr_rasel_sms_logs', JSON.stringify(state.smsLogs));
    }
    if (sysRow.prescription?.reminder_time) {
      state.reminderTime = sysRow.prescription.reminder_time;
      localStorage.setItem('dr_rasel_reminder_time', state.reminderTime);
    }
    if (typeof sysRow.prescription?.reminder_enabled === 'boolean') {
      state.reminderEnabled = sysRow.prescription.reminder_enabled;
      localStorage.setItem('dr_rasel_reminder_enabled', state.reminderEnabled ? '1' : '0');
    }
    if (typeof sysRow.prescription?.auto_sms_enabled === 'boolean') {
      state.autoSmsEnabled = sysRow.prescription.auto_sms_enabled;
      localStorage.setItem('dr_rasel_auto_sms_enabled', state.autoSmsEnabled ? '1' : '0');
    }
    if (sysRow.prescription?.auto_sms_time) {
      state.autoSmsTime = sysRow.prescription.auto_sms_time;
      localStorage.setItem('dr_rasel_auto_sms_time', state.autoSmsTime);
    }
  }

  state.appointments = rawAppts.filter((a) => a.patient_phone !== SYSTEM_NOTES_PHONE);
  state.transactions = data.transactions || [];
  state.dateSummary = (data.date_summary || []).filter(
    (d) => d.appointment_date !== SYSTEM_NOTES_DATE && Number(d.total_count) > 0
  );
  state.services = data.services || [];
  if (data.clinic_state) {
    state.clinicState = data.clinic_state;
    parseScheduleFromClinicState(data.clinic_state);
  }

  renderZenHome();
  renderDoctorNotes();
  renderAdminFinance();
  renderAdminSettings();
  updateReminderBellAndBanner();
}

async function persistNotesAndSmsToCloud() {
  localStorage.setItem('dr_rasel_notes_cache', JSON.stringify(state.doctorNotes));
  localStorage.setItem('dr_rasel_sms_cfg', JSON.stringify(state.smsConfig));
  localStorage.setItem('dr_rasel_sms_logs', JSON.stringify(state.smsLogs));
  localStorage.setItem('dr_rasel_reminder_time', state.reminderTime);
  localStorage.setItem('dr_rasel_reminder_enabled', state.reminderEnabled ? '1' : '0');
  localStorage.setItem('dr_rasel_auto_sms_enabled', state.autoSmsEnabled ? '1' : '0');
  localStorage.setItem('dr_rasel_auto_sms_time', state.autoSmsTime);
  if (!state.adminPass) return;

  const { data } = await sb.rpc('admin_upsert_appointment', {
    p_pass: state.adminPass,
    p_data: {
      id: state.notesRecordId || null,
      patient_name: 'Doctor Notes Vault',
      patient_phone: SYSTEM_NOTES_PHONE,
      chamber_id: PRIMARY_CHAMBER_ID,
      service_name: 'system',
      appointment_date: SYSTEM_NOTES_DATE,
      appointment_time: '23:59',
      status: 'cancelled',
      total_fee: 0,
      paid_amount: 0,
      skip_auto_tx: true,
      prescription: {
        notes: state.doctorNotes,
        sms_cfg: state.smsConfig,
        sms_logs: state.smsLogs,
        reminder_time: state.reminderTime,
        reminder_enabled: state.reminderEnabled,
        auto_sms_enabled: state.autoSmsEnabled,
        auto_sms_time: state.autoSmsTime
      }
    }
  });
  if (data?.id) state.notesRecordId = data.id;
}

/* ==================== DAILY IN-APP APPOINTMENT REMINDERS ==================== */
function getTodayReminderPatients() {
  const today = todayIso();
  return state.appointments
    .filter((a) => a.appointment_date === today && a.status !== 'cancelled' && a.patient_phone)
    .sort((a, b) => Number(a.serial_no || 0) - Number(b.serial_no || 0));
}

function getCurrentHHMM() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

async function runAutoDailySmsIfDue() {
  if (!state.autoSmsEnabled || !state.isAdminUnlocked) return;
  const today = todayIso();
  const alreadySent = localStorage.getItem(`dr_rasel_reminder_sent_${today}`) === '1';
  if (alreadySent) return;
  const targetTime = state.autoSmsTime || '10:00';
  if (getCurrentHHMM() < targetTime) return;

  const patients = getTodayReminderPatients();
  if (!patients.length) return;

  localStorage.setItem(`dr_rasel_reminder_sent_${today}`, '1');
  const items = patients.map((p) => ({
    phone: p.patient_phone,
    patientName: p.patient_name,
    date: p.appointment_date,
    time: p.appointment_time,
    serialNo: p.serial_no,
    customMessage: `Dear ${p.patient_name}, reminder: you have a dental appointment at Islam Dental Point (Dr. Rasel) on ${formatDateDMY(p.appointment_date)} at ${formatTimeSlot(p.appointment_time)}, Serial #${p.serial_no}. Call: 01784676307`
  }));
  const res = await sendBulkSms(items, 'reminder');
  if (res?.sent > 0) {
    showToast(`⚡ Auto-SMS sent to ${res.sent}/${items.length} patients!`);
    renderMonthlySmsSummary();
  } else {
    localStorage.removeItem(`dr_rasel_reminder_sent_${today}`);
  }
}

function updateReminderBellAndBanner() {
  const today = todayIso();
  const patients = getTodayReminderPatients();
  const badge = $('reminderBadgeCount');
  if (badge) {
    badge.textContent = String(patients.length);
    badge.classList.toggle('hidden', patients.length === 0);
  }

  const banner = $('dailyReminderBanner');
  if (!banner) return;

  if (state.autoSmsEnabled) {
    banner.classList.add('hidden');
    runAutoDailySmsIfDue();
    return;
  }

  if (!state.reminderEnabled) {
    banner.classList.add('hidden');
    return;
  }

  const alreadySent = localStorage.getItem(`dr_rasel_reminder_sent_${today}`) === '1';
  const dismissed = localStorage.getItem(`dr_rasel_reminder_dismissed_${today}`) === '1';
  const targetTime = state.reminderTime || '10:00';
  const isTimeReached = getCurrentHHMM() >= targetTime;

  if (patients.length > 0 && isTimeReached && !alreadySent) {
    if ($('rabTitle')) {
      $('rabTitle').textContent = `Today: ${patients.length} Appointment${patients.length > 1 ? 's' : ''} Scheduled`;
    }
    if ($('rabSub')) {
      $('rabSub').textContent = `Daily reminder (${formatTimeSlot(targetTime)}) — Tap to review & send SMS`;
    }
    banner.classList.toggle('hidden', dismissed);

    const autoOpened = localStorage.getItem(`dr_rasel_reminder_auto_${today}`) === '1';
    if (!autoOpened && !dismissed && state.isAdminUnlocked) {
      localStorage.setItem(`dr_rasel_reminder_auto_${today}`, '1');
      openDailyReminderModal();
    }
  } else {
    banner.classList.add('hidden');
  }
}

function startReminderWatcher() {
  if (state.reminderTimerId) clearInterval(state.reminderTimerId);
  state.reminderTimerId = setInterval(() => {
    if (state.isAdminUnlocked) updateReminderBellAndBanner();
  }, 60000);
}

function syncReminderSelectedCount() {
  const boxes = Array.from(document.querySelectorAll('#reminderPatientList input[type="checkbox"]'));
  const checked = boxes.filter((b) => b.checked).length;
  if ($('reminderSelectAll')) {
    $('reminderSelectAll').checked = boxes.length > 0 && checked === boxes.length;
  }
  const sendBtn = $('sendDailyRemindersBtn');
  if (sendBtn) {
    sendBtn.disabled = checked === 0;
    sendBtn.textContent = `📩 Send Reminder SMS (${checked})`;
  }
}

function openDailyReminderModal() {
  const today = todayIso();
  const patients = getTodayReminderPatients();
  if ($('reminderModalTitle')) {
    $('reminderModalTitle').textContent = `🔔 Today's Reminders (${formatDateDMY(today)})`;
  }
  if ($('reminderCountSummary')) {
    $('reminderCountSummary').textContent = `${patients.length} appointment${patients.length === 1 ? '' : 's'} today`;
  }

  const listEl = $('reminderPatientList');
  if (!patients.length) {
    listEl.innerHTML = `<div class="muted-sm" style="text-align:center;padding:1rem 0;">No appointments scheduled for today (${formatDateDMY(today)}).</div>`;
  } else {
    listEl.innerHTML = patients
      .map(
        (p) => `
        <label class="reminder-item">
          <div class="reminder-item-left">
            <input type="checkbox" class="rem-patient-chk" data-rem-id="${p.id}" checked />
            <div class="reminder-item-info">
              <strong>#${p.serial_no} ${escapeHtml(p.patient_name)}</strong>
              <small>🕔 ${escapeHtml(formatTimeSlot(p.appointment_time))} • 📞 ${escapeHtml(p.patient_phone)}</small>
            </div>
          </div>
          <span class="z-pill">${escapeHtml(p.service_name || 'Visit')}</span>
        </label>`
      )
      .join('');

    listEl.querySelectorAll('.rem-patient-chk').forEach((chk) => {
      chk.addEventListener('change', syncReminderSelectedCount);
    });
  }

  syncReminderSelectedCount();
  $('dailyReminderModal').classList.remove('hidden');
}

/* ==================== ZEN HOME: WEEKLY GRAPH, TUESDAY PEAK MODE & SLOTS ==================== */
function renderWeeklyPatientGraph(focusIso) {
  const wrap = $('weeklyPatientGraph');
  if (!wrap) return;

  // Start from the selected date (default: Today) as the 1st prominent candle, followed by the next 6 days!
  const baseIso = focusIso || todayIso();
  const weekDays = [];
  for (let i = 0; i < 7; i++) {
    const iso = shiftIsoDate(baseIso, i);
    const dObj = new Date(iso + 'T12:00:00');
    const count = state.appointments.filter(
      (a) => a.appointment_date === iso && a.status !== 'cancelled'
    ).length;
    weekDays.push({
      iso,
      dayName: DAYS_SHORT[dObj.getDay()],
      dateShort: `${dObj.getDate()} ${MONTHS_SHORT[dObj.getMonth()]}`,
      isToday: iso === todayIso(),
      isTue: dObj.getDay() === 2,
      isFri: dObj.getDay() === 5,
      count
    });
  }

  const maxCount = Math.max(4, ...weekDays.map((d) => d.count));

  wrap.innerHTML = weekDays
    .map((d) => {
      const pct = d.count === 0 ? 12 : Math.max(24, Math.round((d.count / maxCount) * 100));
      const cls = [
        'wb-col',
        d.isToday ? 'is-today' : '',
        d.isTue ? 'is-tuesday' : '',
        d.isFri ? 'is-friday' : '',
        d.iso === focusIso ? 'is-selected' : ''
      ]
        .filter(Boolean)
        .join(' ');
      return `
        <button type="button" class="${cls}" data-week-iso="${d.iso}" title="${d.dayName}, ${d.dateShort}: ${d.count} patients${d.isFri ? ' (Friday Off — Admin booking only)' : ''}">
          <span class="wb-count">${d.count}</span>
          <span class="wb-track"><span class="wb-fill" style="height:${pct}%"></span></span>
          <span class="wb-day">${d.dayName}</span>
          <span class="wb-date">${d.dateShort}</span>
          ${d.isFri ? '<span class="wb-off-tag">OFF</span>' : ''}
        </button>`;
    })
    .join('');

  wrap.querySelectorAll('[data-week-iso]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.focusDate = btn.dataset.weekIso;
      state.apptFilter = 'focus';
      $('apptFilterPills').querySelectorAll('.z-chip').forEach((c) =>
        c.classList.toggle('active', c.dataset.afilter === 'focus')
      );
      renderZenHome();
    });
  });
}

function renderZenHome() {
  const cs = state.clinicState;
  const focus = state.focusDate || todayIso();
  const isTue = isTuesday(focus);
  const isFri = isFriday(focus);
  const slots = getSlotsForDate(focus, state.scheduleConfig);
  const dayHours = getHoursForDate(focus, state.scheduleConfig);

  $('adminQueueStatus').value = cs.queue_status || 'open';
  $('adminCurrentSerialVal').textContent = '#' + String(cs.current_serial || 1).padStart(2, '0');
  $('zenFocusDate').value = focus;
  if ($('zenFocusDateDisplay')) $('zenFocusDateDisplay').textContent = formatDateDMY(focus);
  if ($('zenResetTodayBtn')) $('zenResetTodayBtn').classList.toggle('hidden', focus === todayIso());
  $('zenHeroCard').classList.toggle('is-tuesday', isTue);

  const focusAppts = state.appointments.filter(
    (a) => a.appointment_date === focus && a.status !== 'cancelled'
  );

  $('zenTodayCount').textContent = String(focusAppts.length);
  const dayName = DAYS_SHORT[new Date(focus + 'T12:00:00').getDay()];
  $('zenDayLabelPill').textContent = isTue
    ? '🔥 Tuesday Peak'
    : isFri
      ? 'Fri Off (Admin)'
      : `${dayName} Patients`;

  if ($('zenFridayAdminBadge')) {
    $('zenFridayAdminBadge').classList.toggle('hidden', !isFri);
  }
  if ($('dayHoursDisplay')) {
    $('dayHoursDisplay').textContent =
      formatHoursRange(dayHours.start, dayHours.end) + (dayHours.isCustom ? ' • Custom' : '');
  }

  renderWeeklyPatientGraph(focus);

  // Tuesday Peak Rush Management Banner
  const tueBanner = $('tuesdayRushBanner');
  if (isTue) {
    const pct = Math.min(100, Math.round((focusAppts.length / slots.length) * 100));
    $('trCapacityText').textContent = `${focusAppts.length} / ${slots.length} Express Slots (15 min) • ${pct}% full`;
    $('trProgressFill').style.width = `${pct}%`;
    tueBanner.classList.remove('hidden');
  } else {
    tueBanner.classList.add('hidden');
  }

  // Front-Screen Visual Free vs Booked Slots (including custom/split mid-slots)
  const slotMap = new Map();
  focusAppts.forEach((a) => slotMap.set(a.appointment_time, a));

  const mergedSlots = [...slots];
  const knownSlotVals = new Set(slots.map((s) => s.value));
  focusAppts.forEach((a) => {
    if (a.appointment_time && !knownSlotVals.has(a.appointment_time)) {
      knownSlotVals.add(a.appointment_time);
      mergedSlots.push({
        value: a.appointment_time,
        label: formatTimeSlot(a.appointment_time),
        short: shortTimeSlot(a.appointment_time)
      });
    }
  });
  mergedSlots.sort((a, b) => String(a.value).localeCompare(String(b.value)));

  const isToday = focus === todayIso();
  $('zenSlotsTitle').textContent = isTue
    ? `Tuesday Express Slots (${formatDateDMY(focus)})`
    : `${isToday ? `Today's Slots (${formatDateDMY(focus)})` : formatDateDMY(focus)}`;
  $('zenSlotDot').style.background = isTue ? '#EA580C' : '#0091F2';

  let freeCount = 0;
  let bookedCount = 0;

  $('homeSlotBoard').innerHTML = mergedSlots
    .map((slot, idx) => {
      const booked = slotMap.get(slot.value);
      if (booked) {
        bookedCount++;
        const firstName = booked.patient_name.split(' ')[0];
        return `
          <button type="button" class="z-slot z-slot-booked spring-pop" style="animation-delay:${Math.min(idx, 10) * 20}ms" data-open-appt="${booked.id}" title="${escapeHtml(booked.patient_name)}">
            <div class="zs-time"><span>${slot.short}</span><span>#${booked.serial_no}</span></div>
            <div class="zs-sub">✓ ${escapeHtml(firstName)}</div>
          </button>`;
      }
      freeCount++;
      return `
        <button type="button" class="z-slot z-slot-free spring-pop" style="animation-delay:${Math.min(idx, 10) * 20}ms" data-book-slot="${slot.value}" title="Add appointment at ${slot.label}">
          <div class="zs-time"><span>${slot.short}</span><span style="color:${isTue ? '#EA580C' : '#0091F2'};">+</span></div>
          <div class="zs-sub">● Open</div>
        </button>`;
    })
    .join('');

  $('zenFreeSlotsCount').textContent = `(${freeCount})`;
  $('zenBookedSlotsCount').textContent = `(${bookedCount})`;

  $('homeSlotBoard').querySelectorAll('[data-book-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openApptEditModal(null, { date: focus, time: btn.dataset.bookSlot });
    });
  });

  $('homeSlotBoard').querySelectorAll('[data-open-appt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const appt = state.appointments.find((x) => x.id === btn.dataset.openAppt);
      if (appt) openApptEditModal(appt);
    });
  });

  renderZenPatientList();
}

function renderZenPatientList() {
  const focus = state.focusDate || todayIso();
  const today = todayIso();
  const q = state.searchQuery.toLowerCase();

  const list = state.appointments.filter((a) => {
    if (q) {
      const hay = `${a.patient_name} ${a.patient_phone} ${a.service_name}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const due = Number(a.total_fee || 0) - Number(a.paid_amount || 0);
    if (state.apptFilter === 'focus') return a.appointment_date === focus;
    if (state.apptFilter === 'upcoming') return a.appointment_date > today && a.status !== 'cancelled';
    if (state.apptFilter === 'due') return due > 0 && a.status !== 'cancelled';
    return true;
  });

  const wrap = $('adminAppointmentsList');
  if (!list.length) {
    wrap.innerHTML = `<div class="muted-sm" style="padding:1rem 0.4rem;text-align:center;margin:0;">No appointments</div>`;
    return;
  }

  wrap.innerHTML = list
    .map((a, idx) => {
      const due = Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0));
      const isCompleted = a.status === 'completed';
      const isConfirmed = a.status === 'confirmed' || isCompleted;

      return `
        <div class="zen-p-row spring-pop ${isConfirmed ? 'is-confirmed' : ''}" style="animation-delay:${Math.min(idx, 8) * 28}ms">
          <div class="zen-p-left">
            <div class="zen-p-serial">#${a.serial_no}</div>
            <div class="zen-p-info">
              <h4>
                <span>${escapeHtml(a.patient_name)}</span>
                ${isCompleted ? '<span class="z-pill z-pill-ok">✓ Seen</span>' : isConfirmed ? '<span class="z-pill z-pill-ok">✓</span>' : ''}
              </h4>
              <div class="zen-p-meta">
                <span>🕔 ${escapeHtml(shortTimeSlot(a.appointment_time))}</span>
                ${state.apptFilter !== 'focus' ? `<span>📅 ${escapeHtml(formatDateDMY(a.appointment_date))}</span>` : ''}
                <span>🦷 ${escapeHtml(a.service_name)}</span>
                <span style="color:${due > 0 ? '#D97706' : '#059669'};font-weight:700;">
                  ${formatBdt(a.paid_amount)}/${formatBdt(a.total_fee)}
                </span>
                ${a.prescription?.alt_phone ? `<a href="tel:${escapeHtml(a.prescription.alt_phone)}" style="color:#047857;font-weight:600;text-decoration:none;">📱 Alt: ${escapeHtml(a.prescription.alt_phone)}</a>` : ''}
                ${a.next_visit_date ? `<span style="color:#0055CC;font-weight:600;">🔁 ${escapeHtml(formatDateDMY(a.next_visit_date))}</span>` : ''}
              </div>
            </div>
          </div>

          <div class="zen-p-actions">
            <button type="button" class="z-act z-act-seen ${isCompleted ? 'is-done' : ''}" data-seen-id="${a.id}" title="${isCompleted ? 'Seen (Click to undo)' : 'Mark as Seen'}">✓</button>
            <a href="tel:${escapeHtml(a.patient_phone)}" class="z-act z-act-phone" title="Call ${escapeHtml(a.patient_phone)}">📞</a>
            <button type="button" class="z-act" data-clin-id="${a.id}" title="Dental Chart & Rx">🦷</button>
            <button type="button" class="z-act" data-edit-id="${a.id}" title="Edit & Payment">✎</button>
          </div>
        </div>`;
    })
    .join('');

  wrap.querySelectorAll('[data-seen-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const appt = state.appointments.find((x) => x.id === btn.dataset.seenId);
      if (!appt) return;
      const nextStatus = appt.status === 'completed' ? 'confirmed' : 'completed';
      btn.disabled = true;
      await sb.rpc('admin_upsert_appointment', {
        p_pass: state.adminPass,
        p_data: {
          id: appt.id,
          status: nextStatus,
          paid_amount: appt.paid_amount || 0,
          skip_auto_tx: true
        }
      });
      await loadAdminDashboard(true);
      showToast(nextStatus === 'completed' ? `✓ ${appt.patient_name} marked as Seen` : `Marked as Confirmed`);
    });
  });

  wrap.querySelectorAll('[data-clin-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const appt = state.appointments.find((x) => x.id === btn.dataset.clinId);
      if (appt) openClinicalModal(appt);
    });
  });

  wrap.querySelectorAll('[data-edit-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const appt = state.appointments.find((x) => x.id === btn.dataset.editId);
      if (appt) openApptEditModal(appt);
    });
  });
}

/* ==================== SEARCHABLE QUICK NOTES ==================== */
function renderDoctorNotes() {
  const q = state.noteSearch.toLowerCase();
  const sorted = [...state.doctorNotes].sort((a, b) => {
    if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const filtered = q ? sorted.filter((n) => n.text.toLowerCase().includes(q)) : sorted;
  $('notesCountBadge').textContent = String(state.doctorNotes.length);

  const wrap = $('doctorNotesList');
  if (!filtered.length) {
    wrap.innerHTML = `<div class="muted-sm" style="margin:0;text-align:center;padding:0.8rem 0;">${q ? 'No matching notes' : 'Add a quick note'}</div>`;
    return;
  }

  wrap.innerHTML = filtered
    .map(
      (n) => `
      <div class="zen-note-item ${n.pinned ? 'pinned' : ''}">
        <div>
          <p>${escapeHtml(n.text)}</p>
          <small>${escapeHtml(n.dateLabel || '')}</small>
        </div>
        <div class="zen-note-btns">
          <button type="button" class="zn-btn" data-pin-note="${n.id}" title="Pin">${n.pinned ? '📌' : '📍'}</button>
          <button type="button" class="zn-btn" data-del-note="${n.id}" title="Delete">✕</button>
        </div>
      </div>`
    )
    .join('');

  wrap.querySelectorAll('[data-pin-note]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = state.doctorNotes.find((x) => x.id === btn.dataset.pinNote);
      if (target) {
        target.pinned = !target.pinned;
        renderDoctorNotes();
        await persistNotesAndSmsToCloud();
      }
    });
  });

  wrap.querySelectorAll('[data-del-note]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.doctorNotes = state.doctorNotes.filter((x) => x.id !== btn.dataset.delNote);
      renderDoctorNotes();
      await persistNotesAndSmsToCloud();
    });
  });
}

/* ==================== DOCTOR ADD/EDIT MODAL WITH LIVE SLOTS ==================== */
async function refreshModalBookedSlots() {
  const dt = $('edDate').value || todayIso();
  const { data } = await sb.rpc('get_booked_slots', { p_date: dt, p_chamber_id: PRIMARY_CHAMBER_ID });
  const set = new Set(Array.isArray(data) ? data : []);
  if ($('edApptId').value && state.editingOriginalSlot) {
    set.delete(state.editingOriginalSlot);
  }
  state.modalBookedSlots = set;
  renderModalSlotGrid();
}

function renderModalSlotGrid() {
  const dt = $('edDate').value || todayIso();
  const slots = getSlotsForDate(dt, state.scheduleConfig);
  let cur = $('edTime').value || slots[0].value;
  if ($('edCustomTime')) $('edCustomTime').value = cur;

  $('edTimeSlotGrid').innerHTML = slots
    .map((s) => {
      const isBooked = state.modalBookedSlots.has(s.value);
      const isActive = !isBooked && s.value === cur;
      return `<button type="button" class="slot-chip ${isActive ? 'active' : ''} ${isBooked ? 'slot-booked' : ''}" data-ed-slot="${s.value}" ${isBooked ? 'disabled' : ''}>
        <span>${s.short}</span>
        <small style="font-size:0.64rem;color:${isBooked ? '#DC2626' : isActive ? '#E0F2FE' : '#059669'};">${isBooked ? 'Booked' : 'Open'}</small>
      </button>`;
    })
    .join('');

  $('edTimeSlotGrid').querySelectorAll('[data-ed-slot]:not([disabled])').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('edTime').value = btn.dataset.edSlot;
      if ($('edCustomTime')) $('edCustomTime').value = btn.dataset.edSlot;
      renderModalSlotGrid();
    });
  });
}

function populateNextVisitTimeSlots(nextDateIso, preferredTime = '') {
  const sel = $('edNextTime');
  if (!sel) return;
  const slots = getSlotsForDate(nextDateIso || todayIso(), state.scheduleConfig);
  const bookedOnNext = new Set(
    nextDateIso
      ? state.appointments
          .filter((a) => a.appointment_date === nextDateIso && a.status !== 'cancelled')
          .map((a) => a.appointment_time)
      : []
  );

  sel.innerHTML = slots
    .map((s) => {
      const taken = bookedOnNext.has(s.value) && s.value !== preferredTime;
      return `<option value="${s.value}">${s.label}${taken ? ' (Booked)' : ''}</option>`;
    })
    .join('');

  if (preferredTime && slots.some((s) => s.value === preferredTime)) {
    sel.value = preferredTime;
  } else {
    const firstFree = slots.find((s) => !bookedOnNext.has(s.value));
    sel.value = firstFree ? firstFree.value : slots[0]?.value || '17:00';
  }
}

async function openApptEditModal(appt = null, preset = {}) {
  $('edServicesDatalist').innerHTML = state.services
    .map((s) => `<option value="${escapeHtml(s.title_en || s.title_bn)}"></option>`)
    .join('');

  let preferredNextTime = '';
  if (appt) {
    $('apptModalTitle').textContent = `${appt.patient_name} (#${appt.serial_no})`;
    $('edApptId').value = appt.id;
    $('edName').value = appt.patient_name || '';
    $('edPhone').value = appt.patient_phone || '';
    const altPhone = appt.prescription?.alt_phone || '';
    if ($('edAltPhone')) $('edAltPhone').value = altPhone;
    $('edAltPhoneWrap')?.classList.toggle('hidden', !altPhone);
    $('edAge').value = appt.patient_age || '';
    $('edDate').value = appt.appointment_date || todayIso();
    $('edTime').value = appt.appointment_time || '17:00';
    state.editingOriginalSlot = appt.appointment_time || '';
    $('edService').value = appt.service_name || '';
    $('edStatus').value = appt.status || 'confirmed';
    if ($('edSeenCheck')) $('edSeenCheck').checked = appt.status === 'completed';
    $('edTotalFee').value = Number(appt.total_fee || 0);
    $('edPaidAmount').value = Number(appt.paid_amount || 0);
    $('edNextDate').value = appt.next_visit_date || '';
    $('edNextNote').value = appt.next_visit_note || '';
    $('edNotes').value = appt.notes || '';
    $('edSendSmsCheck').checked = false;
    if ($('edSendSmsLabel')) $('edSendSmsLabel').textContent = '📩 Send SMS to Patient';
    $('edDeleteBtn').classList.remove('hidden');

    if (appt.next_visit_date) {
      const existingNext = state.appointments.find(
        (x) =>
          x.id !== appt.id &&
          x.appointment_date === appt.next_visit_date &&
          x.patient_phone === appt.patient_phone &&
          x.status !== 'cancelled'
      );
      if (existingNext) preferredNextTime = existingNext.appointment_time;
    }
  } else {
    $('apptModalTitle').textContent = preset.walkin ? '🔥 Tuesday Express Walk-in' : '+ New Appointment';
    $('adminApptForm').reset();
    $('edApptId').value = '';
    if ($('edAltPhone')) $('edAltPhone').value = '';
    $('edAltPhoneWrap')?.classList.add('hidden');
    $('edDate').value = preset.date || state.focusDate || todayIso();
    $('edTime').value = preset.time || '17:00';
    state.editingOriginalSlot = '';
    $('edService').value = state.services[0]?.title_en || 'Consultation';
    $('edStatus').value = 'confirmed';
    if ($('edSeenCheck')) $('edSeenCheck').checked = false;
    $('edTotalFee').value = 500;
    $('edPaidAmount').value = 0;
    $('edSendSmsCheck').checked = true;
    if ($('edSendSmsLabel')) $('edSendSmsLabel').textContent = '📩 Send Confirmation SMS to Patient';
    $('edDeleteBtn').classList.add('hidden');
  }

  populateNextVisitTimeSlots($('edNextDate').value, preferredNextTime);
  syncDueCalc();
  $('apptEditModal').classList.remove('hidden');
  await refreshModalBookedSlots();
}

function syncDueCalc() {
  const tot = Number($('edTotalFee').value || 0);
  const paid = Number($('edPaidAmount').value || 0);
  $('edDueDisplay').value = formatBdt(Math.max(0, tot - paid));
}

/* ==================== ANDROID DIGITAL WELLBEING FINANCE STATS ==================== */
function renderAdminFinance() {
  const today = todayIso();
  const now = new Date(today + 'T00:00:00');
  const period = state.financePeriod; // 'weekly' | 'monthly' | 'yearly'
  const curYear = today.slice(0, 4);
  const curMonth = today.slice(0, 7);

  const inRange = (dStr) => {
    if (!dStr) return false;
    if (period === 'yearly') return dStr.startsWith(curYear);
    if (period === 'monthly') return dStr.startsWith(curMonth);
    const dt = new Date(dStr + 'T00:00:00');
    const diffDays = (now - dt) / 86400000;
    return diffDays >= -1 && diffDays <= 6;
  };

  // Combine ledger transactions + fallback appointment payments if no matching income tx exists
  const txs = state.transactions.filter((t) => inRange(t.tx_date));
  let income = txs.filter((t) => t.tx_type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
  const expense = txs.filter((t) => t.tx_type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);

  // If transactions table has 0 income for the period, include paid_amount from appointments in period
  if (income === 0) {
    income = state.appointments
      .filter((a) => a.status !== 'cancelled' && inRange(a.appointment_date))
      .reduce((s, a) => s + Number(a.paid_amount || 0), 0);
  }

  const net = income - expense;
  const totalDue = state.appointments
    .filter((a) => a.status !== 'cancelled')
    .reduce((s, a) => s + Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0)), 0);

  // 1. Android Digital Wellbeing Animated Donut Ring (Income vs Due)
  const ringTotal = Math.max(1, income + totalDue);
  const R = 84;
  const C = 2 * Math.PI * R;
  const incLen = (income / ringTotal) * C;
  const dueLen = (totalDue / ringTotal) * C;

  $('dwDonutChart').innerHTML = `
    <svg viewBox="0 0 210 210">
      <circle cx="105" cy="105" r="${R}" fill="none" stroke="#EAF2FC" stroke-width="20"/>
      <circle cx="105" cy="105" r="${R}" fill="none" stroke="#0091F2" stroke-width="20" stroke-linecap="round"
        stroke-dasharray="${incLen.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="0"/>
      <circle cx="105" cy="105" r="${R}" fill="none" stroke="#F59E0B" stroke-width="20" stroke-linecap="round"
        stroke-dasharray="${dueLen.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-incLen).toFixed(1)}"/>
    </svg>
    <div class="dw-ring-center">
      <small>${period} Income</small>
      <strong>${formatBdt(income)}</strong>
      <span>${income + totalDue > 0 ? Math.round((income / (income + totalDue)) * 100) + '% collected' : 'Ready'}</span>
    </div>
  `;

  $('financeKpiGrid').innerHTML = `
    <div class="dw-stat-pill"><small><i style="background:#0091F2"></i>Income</small><strong>${formatBdt(income)}</strong></div>
    <div class="dw-stat-pill"><small><i style="background:#F59E0B"></i>Due</small><strong>${formatBdt(totalDue)}</strong></div>
  `;

  // 2. Digital Wellbeing Capsule Bar Chart (Weekly / Monthly / Yearly)
  let buckets = [];
  if (period === 'weekly') {
    $('financeChartTitle').textContent = 'Last 7 Days';
    for (let i = 6; i >= 0; i--) {
      const iso = shiftIsoDate(today, -i);
      const dayLbl = DAYS_SHORT[new Date(iso + 'T12:00:00').getDay()];
      let inc = state.transactions
        .filter((t) => t.tx_date === iso && t.tx_type === 'income')
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      if (inc === 0) {
        inc = state.appointments
          .filter((a) => a.appointment_date === iso && a.status !== 'cancelled')
          .reduce((s, a) => s + Number(a.paid_amount || 0), 0);
      }
      const exp = state.transactions
        .filter((t) => t.tx_date === iso && t.tx_type === 'expense')
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      buckets.push({ label: dayLbl, inc, exp });
    }
  } else if (period === 'monthly') {
    $('financeChartTitle').textContent = `${MONTHS_SHORT[Number(today.slice(5, 7)) - 1]} ${curYear}`;
    const ranges = [
      { label: '1–7', min: 1, max: 7 },
      { label: '8–14', min: 8, max: 14 },
      { label: '15–21', min: 15, max: 21 },
      { label: '22–28', min: 22, max: 28 },
      { label: '29–31', min: 29, max: 31 }
    ];
    buckets = ranges.map((r) => {
      const subTx = state.transactions.filter((t) => {
        if (!t.tx_date?.startsWith(curMonth)) return false;
        const d = Number(t.tx_date.slice(8, 10));
        return d >= r.min && d <= r.max;
      });
      let inc = subTx.filter((t) => t.tx_type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
      if (inc === 0) {
        inc = state.appointments
          .filter((a) => {
            if (!a.appointment_date?.startsWith(curMonth) || a.status === 'cancelled') return false;
            const d = Number(a.appointment_date.slice(8, 10));
            return d >= r.min && d <= r.max;
          })
          .reduce((s, a) => s + Number(a.paid_amount || 0), 0);
      }
      const exp = subTx.filter((t) => t.tx_type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
      return { label: r.label, inc, exp };
    });
  } else {
    $('financeChartTitle').textContent = `Year ${curYear}`;
    buckets = MONTHS_SHORT.map((mName, idx) => {
      const prefix = `${curYear}-${String(idx + 1).padStart(2, '0')}`;
      const subTx = state.transactions.filter((t) => t.tx_date?.startsWith(prefix));
      let inc = subTx.filter((t) => t.tx_type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
      if (inc === 0) {
        inc = state.appointments
          .filter((a) => a.appointment_date?.startsWith(prefix) && a.status !== 'cancelled')
          .reduce((s, a) => s + Number(a.paid_amount || 0), 0);
      }
      const exp = subTx.filter((t) => t.tx_type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
      return { label: mName, inc, exp };
    });
  }

  const maxVal = Math.max(1000, ...buckets.map((b) => b.inc));
  const W = 580;
  const H = 228;
  const baseY = 190;
  const chartH = 152;
  const stepX = (W - 44) / buckets.length;
  const barW = Math.min(24, Math.max(12, stepX * 0.34));

  $('financeChartBox').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="dwInc" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38BDF8"/>
          <stop offset="100%" stop-color="#0066DF"/>
        </linearGradient>
      </defs>
      ${[0.33, 0.66, 1]
        .map((r) => {
          const y = Math.round(baseY - chartH * r);
          return `<line x1="20" y1="${y}" x2="${W - 14}" y2="${y}" stroke="#EAF2FC" stroke-dasharray="4 4"/>`;
        })
        .join('')}
      <line x1="20" y1="${baseY}" x2="${W - 14}" y2="${baseY}" stroke="#D8E6F8" stroke-width="1.5"/>
      ${buckets
        .map((b, i) => {
          const cx = Math.round(28 + i * stepX + stepX * 0.45);
          const incH = b.inc > 0 ? Math.max(8, Math.round((b.inc / maxVal) * chartH)) : 4;
          return `
            <g>
              <title>${b.label} — Income: ${formatBdt(b.inc)}</title>
              <rect class="chart-bar-anim" style="animation-delay:${i * 30}ms" x="${Math.round(cx - barW / 2)}" y="${baseY - incH}" width="${barW}" height="${incH}" rx="${barW / 2}" fill="url(#dwInc)" opacity="${b.inc > 0 ? 1 : 0.22}"/>
              <text x="${cx}" y="${baseY + 20}" text-anchor="middle" font-size="11" font-weight="600" fill="#5C6479">${b.label}</text>
            </g>`;
        })
        .join('')}
    </svg>`;

  if (!$('txDate').value) $('txDate').value = today;

  $('transactionsTableWrap').innerHTML = txs.length
    ? `
    <table class="clean-table">
      <thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Amount</th><th></th></tr></thead>
      <tbody>
        ${txs
          .slice(0, 35)
          .map(
            (t) => `
          <tr>
            <td>${escapeHtml(t.tx_date)}</td>
            <td><span class="z-pill ${t.tx_type === 'income' ? 'z-pill-ok' : ''}" style="${t.tx_type === 'expense' ? 'background:#FEE2E2;color:#DC2626;' : ''}">${t.tx_type === 'income' ? '+' : '−'}</span></td>
            <td><b>${escapeHtml(t.category)}</b> ${t.note || t.patient_name ? `<small style="color:#5C6479;">(${escapeHtml([t.patient_name, t.note].filter(Boolean).join(' • '))})</small>` : ''}</td>
            <td style="font-weight:700;color:${t.tx_type === 'income' ? '#0055CC' : '#DC2626'};">${formatBdt(t.amount)}</td>
            <td><button type="button" class="zn-btn" data-del-tx="${t.id}">✕</button></td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>`
    : `<div class="muted-sm" style="margin:0;text-align:center;padding:0.8rem 0;">No entries in this period yet — click "+ Add Entry" above.</div>`;

  $('transactionsTableWrap').querySelectorAll('[data-del-tx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this income/expense entry?')) return;
      await sb.rpc('admin_delete_transaction', { p_pass: state.adminPass, p_id: btn.dataset.delTx });
      await loadAdminDashboard(true);
      showToast('Entry deleted');
    });
  });
}

/* ==================== SETTINGS TAB ==================== */
function renderAdminSettings() {
  renderMonthlySmsSummary();
  $('adminNoticeEn').value = cleanNotice(state.clinicState.notice_en);
  if ($('autoSmsToggle')) $('autoSmsToggle').checked = Boolean(state.autoSmsEnabled);
  if ($('autoSmsTimeInput')) $('autoSmsTimeInput').value = state.autoSmsTime || '10:00';
  if ($('reminderEnabledToggle')) $('reminderEnabledToggle').checked = Boolean(state.reminderEnabled);
  if ($('reminderTimeInput')) $('reminderTimeInput').value = state.reminderTime || '10:00';
  if ($('reportDateInput') && !$('reportDateInput').value) $('reportDateInput').value = todayIso();

  $('adminServicesList').innerHTML = state.services
    .map(
      (s) => `
      <div class="admin-sv-item">
        <div>
          <strong>${escapeHtml(s.title_en || s.title_bn)}</strong>
          <span style="color:#0055CC;font-weight:700;margin-left:0.4rem;">${formatBdt(s.price_min)}</span>
        </div>
        <div class="btn-row-wrap">
          <button type="button" class="zn-btn" data-edit-sv="${s.id}">✎</button>
          <button type="button" class="zn-btn" data-del-sv="${s.id}">✕</button>
        </div>
      </div>`
    )
    .join('');

  $('adminServicesList').querySelectorAll('[data-edit-sv]').forEach((b) => {
    b.addEventListener('click', () => {
      const sv = state.services.find((x) => x.id === b.dataset.editSv);
      if (!sv) return;
      $('svId').value = sv.id;
      $('svTitleEn').value = sv.title_en || sv.title_bn;
      $('svCategory').value = sv.category;
      $('svPriceMin').value = sv.price_min;
      $('svPriceMax').value = sv.price_max || '';
      $('svDescEn').value = sv.desc_en || '';
    });
  });

  $('adminServicesList').querySelectorAll('[data-del-sv]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Remove this treatment service?')) return;
      await sb.rpc('admin_delete_service', { p_pass: state.adminPass, p_id: b.dataset.delSv });
      await loadAdminDashboard(true);
      await loadPublicData();
      showToast('Service removed');
    });
  });

  $('adminDateSummaryChips').innerHTML = state.dateSummary
    .map(
      (ds) => `
      <button type="button" class="date-chip-btn" data-jump-date="${ds.appointment_date}">
        <strong>${escapeHtml(ds.appointment_date)}</strong>
        <span>${ds.total_count} pts</span>
      </button>`
    )
    .join('');

  $('adminDateSummaryChips').querySelectorAll('[data-jump-date]').forEach((b) => {
    b.addEventListener('click', () => {
      state.focusDate = b.dataset.jumpDate;
      state.apptFilter = 'focus';
      switchZenTab('home');
      renderZenHome();
    });
  });
}

function switchZenTab(tabKey) {
  document.querySelectorAll('.zen-tab').forEach((t) =>
    t.classList.toggle('active', t.dataset.atab === tabKey)
  );
  document.querySelectorAll('.zen-panel').forEach((p) =>
    p.classList.toggle('active', p.id === `apanel-${tabKey}`)
  );
}

/* ==================== 32-TEETH DENTAL CHART & PRESCRIPTION ==================== */
function openClinicalModal(appt) {
  state.activeClinicalAppt = appt;
  state.workingToothChart = JSON.parse(JSON.stringify(appt.tooth_chart || {}));
  const rx = appt.prescription || {};

  $('clinPatientHeader').textContent = `🦷 ${appt.patient_name}`;
  $('rxComplaints').value = rx.complaints || appt.notes || '';
  $('rxDiagnosis').value = rx.diagnosis || '';
  $('rxAdvice').value = rx.advice || '';
  $('rxMedicinesText').value = Array.isArray(rx.medicines)
    ? rx.medicines.map((m) => `${m.name || ''} | ${m.dose || ''} | ${m.duration || ''}`).join('\n')
    : '';

  renderToothBrushBar();
  renderTeethArch();
  $('clinicalModal').classList.remove('hidden');
}

function renderToothBrushBar() {
  $('toothBrushSelector').innerHTML = Object.entries(TOOTH_STATES)
    .map(
      ([key, info]) => `
      <button type="button" class="tooth-brush-btn ${state.selectedBrush === key ? 'active' : ''}" data-brush="${key}">
        <span class="swatch" style="background:${info.color};border:1.5px solid ${info.stroke};"></span>
        <span>${info.label}</span>
      </button>`
    )
    .join('');

  $('toothBrushSelector').querySelectorAll('[data-brush]').forEach((b) => {
    b.addEventListener('click', () => {
      state.selectedBrush = b.dataset.brush;
      renderToothBrushBar();
    });
  });
}

function renderTeethArch() {
  const buildRow = (nums) =>
    nums
      .map((n) => {
        const entry = state.workingToothChart[String(n)] || { status: 'healthy' };
        const st = TOOTH_STATES[entry.status] || TOOTH_STATES.healthy;
        return `
          <button type="button" class="tooth-cell" data-tooth="${n}" style="background:${st.color};border-color:${st.stroke};">
            <strong>${n}</strong>
            <small>${st.short}</small>
          </button>`;
      })
      .join('');

  $('upperTeethRow').innerHTML = buildRow(TEETH_UPPER);
  $('lowerTeethRow').innerHTML = buildRow(TEETH_LOWER);

  document.querySelectorAll('#clinicalModal .tooth-cell').forEach((cell) => {
    cell.addEventListener('click', () => {
      const t = cell.dataset.tooth;
      if (state.selectedBrush === 'healthy') delete state.workingToothChart[t];
      else state.workingToothChart[t] = { status: state.selectedBrush };
      renderTeethArch();
    });
  });
}

async function saveClinicalRecord() {
  const appt = state.activeClinicalAppt;
  if (!appt) return null;
  const medicines = $('rxMedicinesText')
    .value.split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', dose = '', duration = ''] = line.split('|').map((x) => x.trim());
      return { name, dose, duration };
    });
  const prescription = {
    complaints: $('rxComplaints').value.trim(),
    diagnosis: $('rxDiagnosis').value.trim(),
    medicines,
    advice: $('rxAdvice').value.trim()
  };

  const { data } = await sb.rpc('admin_upsert_appointment', {
    p_pass: state.adminPass,
    p_data: {
      id: appt.id,
      paid_amount: appt.paid_amount,
      skip_auto_tx: true,
      tooth_chart: state.workingToothChart,
      prescription
    }
  });
  await loadAdminDashboard(true);
  return { ...appt, ...(data || {}), tooth_chart: state.workingToothChart, prescription };
}

function buildPrintHtml(appt) {
  const rx = appt.prescription || {};
  const due = Math.max(0, Number(appt.total_fee || 0) - Number(appt.paid_amount || 0));
  const teethSummary = Object.entries(appt.tooth_chart || {})
    .map(([num, v]) => `#${num}: ${(TOOTH_STATES[v.status] || {}).label || v.status}`)
    .join(', ');

  return `
    <div class="rx-pad-head">
      <div>
        <h2 style="margin:0;color:#0055CC;">${DOCTOR.name}</h2>
        <div style="font-size:12.5px;">BDS (Dhaka Dental College) • BCS (Health), Dental Surgeon</div>
        <div style="font-size:12.5px;">MS Resident, Prosthodontics (On Course) — BSMMU, Dhaka</div>
      </div>
      <div style="text-align:right;font-size:12.5px;">
        <strong style="font-size:15px;color:#0055CC;">${DOCTOR.clinicName}</strong>
        <div>${DOCTOR.address}</div>
        <div>Phone: ${DOCTOR.phoneDisplay}</div>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;border-bottom:1px solid #ccc;padding-bottom:8px;margin-bottom:12px;font-size:13px;">
      <span><b>Patient:</b> ${escapeHtml(appt.patient_name)}</span>
      <span><b>Age:</b> ${appt.patient_age || '—'}</span>
      <span><b>Serial:</b> #${appt.serial_no}</span>
      <span><b>Date:</b> ${escapeHtml(appt.appointment_date)}</span>
    </div>
    <div class="rx-pad-body">
      <div class="rx-left">
        <p><b>C/C:</b><br/>${escapeHtml(rx.complaints || '—')}</p>
        <p><b>Diagnosis:</b><br/>${escapeHtml(rx.diagnosis || '—')}</p>
        <p><b>Dental Chart:</b><br/>${escapeHtml(teethSummary || 'Normal')}</p>
        <div style="margin-top:24px;padding:10px;border:1px solid #0055CC;border-radius:8px;">
          <b>Money Receipt</b><br/>
          Service: ${escapeHtml(appt.service_name)}<br/>
          Total: ${formatBdt(appt.total_fee)}<br/>
          Paid: ${formatBdt(appt.paid_amount)}<br/>
          <b>Due: ${formatBdt(due)}</b>
        </div>
        ${appt.next_visit_date ? `<p style="margin-top:14px;"><b>Next Visit:</b><br/>${escapeHtml(appt.next_visit_date)} (${escapeHtml(appt.next_visit_note || '')})</p>` : ''}
      </div>
      <div class="rx-right">
        <h3 style="margin:0 0 10px;font-size:22px;">Rx</h3>
        <ol style="line-height:1.9;padding-left:18px;">
          ${(rx.medicines || []).map((m) => `<li><b>${escapeHtml(m.name)}</b> — ${escapeHtml(m.dose)} ${m.duration ? `(${escapeHtml(m.duration)})` : ''}</li>`).join('')}
        </ol>
        ${rx.advice ? `<p style="margin-top:28px;"><b>Advice:</b> ${escapeHtml(rx.advice)}</p>` : ''}
      </div>
    </div>`;
}

/* ==================== ANIMATIONS, PARALLAX, CAROUSEL & EVENTS ==================== */
function animateCountUp(el) {
  if (el.dataset.counted === '1') return;
  el.dataset.counted = '1';
  const target = Number(el.dataset.countup || 0);
  const suffix = el.dataset.suffix || '';
  const start = performance.now();
  const dur = 1250;
  const tick = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const val = Math.round(target * (1 - Math.pow(1 - p, 4)));
    el.textContent = val.toLocaleString('en-IN') + suffix;
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function setupReviewCarousel() {
  const stage = $('tcStage');
  const dotsWrap = $('tcDots');
  if (!stage || !PATIENT_REVIEWS.length) return;

  stage.innerHTML = PATIENT_REVIEWS.map(
    (r, idx) => `
    <div class="tc-card" data-ridx="${idx}">
      <div class="tc-avatar" style="background:${r.color}">${escapeHtml(r.avatar)}</div>
      <strong>${escapeHtml(r.name)}</strong>
      <small>${escapeHtml(r.role)}</small>
      <span class="tc-tag">★ 5.0 • ${escapeHtml(r.tag)}</span>
    </div>`
  ).join('');

  dotsWrap.innerHTML = PATIENT_REVIEWS.map(
    (_, idx) => `<button type="button" class="tc-dot" data-rdot="${idx}" aria-label="Review ${idx + 1}"></button>`
  ).join('');

  const updatePositions = () => {
    const n = PATIENT_REVIEWS.length;
    const isMobile = window.innerWidth < 640;
    const step1 = isMobile ? 135 : 215;
    const step2 = isMobile ? 235 : 385;

    stage.querySelectorAll('.tc-card').forEach((card, i) => {
      let diff = i - activeReviewIdx;
      if (diff > n / 2) diff -= n;
      if (diff < -n / 2) diff += n;

      let tx = 0, sc = 1, op = 1, bl = 0, z = 30;
      if (Math.abs(diff) === 1) { tx = diff * step1; sc = 0.85; op = 0.56; bl = 2; z = 20; }
      else if (Math.abs(diff) >= 2) { tx = Math.sign(diff) * step2; sc = 0.72; op = 0.26; bl = 3.6; z = 10; }
      card.style.transform = `translate3d(${tx}px, 0, 0) scale(${sc})`;
      card.style.opacity = String(op);
      card.style.filter = bl ? `blur(${bl}px)` : 'none';
      card.style.zIndex = String(z);
    });

    dotsWrap.querySelectorAll('.tc-dot').forEach((d, i) => d.classList.toggle('active', i === activeReviewIdx));
    const qBox = $('tcQuoteBox');
    const cur = PATIENT_REVIEWS[activeReviewIdx];
    qBox.classList.add('switching');
    setTimeout(() => {
      qBox.innerHTML = `<p>“${escapeHtml(cur.quote)}”</p><span>— ${escapeHtml(cur.name)} (${escapeHtml(cur.role)})</span>`;
      qBox.classList.remove('switching');
    }, 150);
  };

  const go = (nextIdx) => {
    activeReviewIdx = (nextIdx + PATIENT_REVIEWS.length) % PATIENT_REVIEWS.length;
    updatePositions();
  };

  stage.querySelectorAll('.tc-card').forEach((c) => c.addEventListener('click', () => go(Number(c.dataset.ridx))));
  dotsWrap.querySelectorAll('.tc-dot').forEach((d) => d.addEventListener('click', () => go(Number(d.dataset.rdot))));
  $('tcPrevBtn')?.addEventListener('click', () => go(activeReviewIdx - 1));
  $('tcNextBtn')?.addEventListener('click', () => go(activeReviewIdx + 1));

  updatePositions();
  clearInterval(reviewAutoTimer);
  reviewAutoTimer = setInterval(() => go(activeReviewIdx + 1), 4200);
}

function setupParallaxAndTilt() {
  const sec = $('parallaxSection');
  const lLeft = $('pxLineLeft');
  const lCenter = $('pxLineCenter');
  const lRight = $('pxLineRight');

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (!sec || !lLeft) return;
      const rect = sec.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const progress = Math.max(-1, Math.min(1, (vh * 0.55 - (rect.top + rect.height * 0.5)) / (vh * 0.7)));
      const shiftX = window.innerWidth <= 640 ? 28 : 150;
      lLeft.style.transform = `translate3d(${Math.round(-progress * shiftX)}px, 0, 0)`;
      lRight.style.transform = `translate3d(${Math.round(progress * shiftX)}px, 0, 0)`;
      lCenter.style.transform = `translate3d(0, ${Math.round(progress * -16)}px, 0) scale(${(1 + Math.abs(progress) * 0.03).toFixed(3)})`;
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const stage = $('heroTiltStage');
  const frame = stage?.querySelector('.portrait-frame');
  if (stage && frame && window.matchMedia('(pointer: fine)').matches) {
    stage.addEventListener('mousemove', (e) => {
      const r = stage.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5;
      const ny = (e.clientY - r.top) / r.height - 0.5;
      frame.style.transform = `rotateY(${(nx * 9).toFixed(2)}deg) rotateX(${(-ny * 8).toFixed(2)}deg)`;
    });
    stage.addEventListener('mouseleave', () => { frame.style.transform = 'rotateY(0deg) rotateX(0deg)'; });
  }
}

function setupScrollAnimations() {
  revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('in-view');
          en.target.querySelectorAll?.('[data-countup]').forEach(animateCountUp);
          if (en.target.hasAttribute?.('data-countup')) animateCountUp(en.target);
        }
      });
    },
    { threshold: 0.08 }
  );
  document.querySelectorAll('.reveal-spring, .card-pop, .step-card, [data-countup]').forEach((el) => {
    if (el.classList.contains('step-card')) el.classList.add('card-pop');
    revealObserver.observe(el);
  });
}

function bindEvents() {
  $('serviceFilterBar').querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedServiceCat = btn.dataset.cat;
      $('serviceFilterBar').querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      renderServices();
    });
  });

  $('baRange').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    $('baBeforeGraphic').style.clipPath = `inset(0 ${100 - val}% 0 0)`;
    $('baHandle').style.left = `${val}%`;
  });

  $('caseSwitcher').querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCase = btn.dataset.case;
      $('caseSwitcher').querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      renderBeforeAfter();
    });
  });

  $('bkDate').addEventListener('change', loadBookedSlots);
  $('publicBookingForm').addEventListener('submit', handlePublicBooking);
  $('patientLookupForm').addEventListener('submit', handlePatientLookup);

  $('viewCardModalBtn').addEventListener('click', () => $('visitingCardModal').classList.remove('hidden'));
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => $(btn.dataset.close).classList.add('hidden'));
  });

  // Mobile sticky bottom quick bar: hidden while top Hero CTA is visible, slides up when scrolled past
  const heroCta = $('mobileHeroCta');
  const quickBar = $('mobileQuickBar');
  if (heroCta && quickBar && 'IntersectionObserver' in window) {
    const qbObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        const scrolledPast = !entry.isIntersecting && entry.boundingClientRect.top < 0;
        quickBar.classList.toggle('is-visible', scrolledPast);
        document.body.classList.toggle('has-quick-bar', scrolledPast);
      },
      { threshold: 0.05 }
    );
    qbObserver.observe(heroCta);
  }

  const triggerAdmin = async () => {
    if (state.isAdminUnlocked) return showAdminScreen(true);
    if (state.adminPass) {
      const ok = await attemptAdminLogin(state.adminPass, true);
      if (ok) return;
    }
    $('adminLoginModal').classList.remove('hidden');
    $('adminPassInput').focus();
  };

  // Hidden 3-click trigger on the Tooth Icon in navbar (replaces visible "Doctor App" button!)
  const toothIcon = $('brandToothIcon');
  if (toothIcon) {
    let toothClicks = 0;
    let toothTimer = null;
    toothIcon.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toothClicks += 1;
      clearTimeout(toothTimer);
      if (toothClicks >= 3) {
        toothClicks = 0;
        triggerAdmin();
      } else {
        toothTimer = setTimeout(() => {
          toothClicks = 0;
        }, 1200);
      }
    });
  }

  $('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await attemptAdminLogin($('adminPassInput').value.trim(), false);
  });

  $('backToSiteBtn').addEventListener('click', () => showAdminScreen(false));
  $('adminRefreshBtn').addEventListener('click', () => loadAdminDashboard());
  $('adminLogoutBtn').addEventListener('click', () => {
    state.isAdminUnlocked = false;
    state.adminPass = '';
    localStorage.removeItem('dr_rasel_admin_pass');
    document.getElementById('dynamicAdminManifest')?.remove();
    showAdminScreen(false);
    showToast('Signed out');
  });

  $('adminInstallPwaBtn').addEventListener('click', async () => {
    unlockAdminPwa();
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        showToast('Installing Doctor App...');
        state.deferredInstallPrompt = null;
      }
    } else if (isStandaloneApp()) {
      showToast('Already running inside Doctor App!');
    } else {
      showToast('Tap browser menu (⋮ or Share) → "Install App / Add to Home Screen"');
    }
  });

  document.querySelectorAll('.zen-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchZenTab(tab.dataset.atab));
  });

  const pushClinicState = async (patch) => {
    await sb.rpc('admin_update_clinic_state', { p_pass: state.adminPass, p_data: patch });
    await loadAdminDashboard(true);
  };

  $('serialPrevBtn').addEventListener('click', () =>
    pushClinicState({ current_serial: Math.max(1, (state.clinicState.current_serial || 1) - 1) })
  );
  $('serialNextBtn').addEventListener('click', () =>
    pushClinicState({ current_serial: (state.clinicState.current_serial || 1) + 1 })
  );
  $('adminQueueStatus').addEventListener('change', (e) =>
    pushClinicState({ queue_status: e.target.value })
  );

  $('zenFocusDate').addEventListener('change', (e) => {
    state.focusDate = e.target.value || todayIso();
    state.apptFilter = 'focus';
    renderZenHome();
  });
  $('zenPrevDayBtn').addEventListener('click', () => {
    state.focusDate = shiftIsoDate(state.focusDate, -1);
    state.apptFilter = 'focus';
    renderZenHome();
  });
  $('zenNextDayBtn').addEventListener('click', () => {
    state.focusDate = shiftIsoDate(state.focusDate, 1);
    state.apptFilter = 'focus';
    renderZenHome();
  });
  $('zenResetTodayBtn').addEventListener('click', () => {
    state.focusDate = todayIso();
    state.apptFilter = 'focus';
    renderZenHome();
  });

  // Chamber Sitting Hours Editor (per-day & default hours)
  const hourOpts = getHourOptionsList();
  const populateHourSelects = () => {
    const html = hourOpts.map((o) => `<option value="${o.value}">${o.label}</option>`).join('');
    if ($('dayHourStart')) $('dayHourStart').innerHTML = html;
    if ($('dayHourEnd')) $('dayHourEnd').innerHTML = html;
  };
  populateHourSelects();

  const saveScheduleConfig = async (msg) => {
    localStorage.setItem('dr_rasel_schedule_cfg', JSON.stringify(state.scheduleConfig));
    await pushClinicState({ ivr_script_bn: SCHEDULE_PREFIX + JSON.stringify(state.scheduleConfig) });
    $('dayHoursEditor')?.classList.add('hidden');
    renderZenHome();
    renderBookingSelectors();
    showToast(msg);
  };

  $('toggleHoursEditorBtn')?.addEventListener('click', () => {
    const ed = $('dayHoursEditor');
    if (!ed) return;
    const isHidden = ed.classList.contains('hidden');
    if (isHidden) {
      const cur = getHoursForDate(state.focusDate, state.scheduleConfig);
      $('dayHourStart').value = cur.start;
      $('dayHourEnd').value = cur.end;
    }
    ed.classList.toggle('hidden');
  });

  $('saveDayHoursBtn')?.addEventListener('click', async () => {
    const start = $('dayHourStart').value;
    const end = $('dayHourEnd').value;
    if (start >= end) return showToast('End time must be after start time!');
    state.scheduleConfig.dates[state.focusDate] = { start, end };
    await saveScheduleConfig(`Hours saved for ${state.focusDate}: ${formatHoursRange(start, end)}`);
  });

  $('saveDefaultHoursBtn')?.addEventListener('click', async () => {
    const start = $('dayHourStart').value;
    const end = $('dayHourEnd').value;
    if (start >= end) return showToast('End time must be after start time!');
    state.scheduleConfig.default = { start, end };
    await saveScheduleConfig(`Default chamber hours set: ${formatHoursRange(start, end)}`);
  });

  $('resetDayHoursBtn')?.addEventListener('click', async () => {
    delete state.scheduleConfig.dates[state.focusDate];
    await saveScheduleConfig(`Reset ${state.focusDate} to default hours`);
  });

  // Daily In-App Reminder Notification Events
  $('openReminderBtn')?.addEventListener('click', openDailyReminderModal);
  $('rabOpenBtn')?.addEventListener('click', openDailyReminderModal);
  $('rabDismissBtn')?.addEventListener('click', () => {
    localStorage.setItem(`dr_rasel_reminder_dismissed_${todayIso()}`, '1');
    $('dailyReminderBanner')?.classList.add('hidden');
  });
  $('reminderLaterBtn')?.addEventListener('click', () => {
    $('dailyReminderModal')?.classList.add('hidden');
  });
  $('reminderSelectAll')?.addEventListener('change', (e) => {
    document.querySelectorAll('#reminderPatientList .rem-patient-chk').forEach((chk) => {
      chk.checked = e.target.checked;
    });
    syncReminderSelectedCount();
  });

  $('sendDailyRemindersBtn')?.addEventListener('click', async () => {
    const checkedIds = Array.from(document.querySelectorAll('#reminderPatientList .rem-patient-chk:checked')).map(
      (c) => String(c.dataset.remId)
    );
    if (!checkedIds.length) return showToast('Select at least one patient.');
    const template =
      $('reminderSmsTemplate')?.value.trim() ||
      'Dear {name}, reminder: you have a dental appointment at Islam Dental Point (Dr. Rasel) on {date} at {time}, Serial #{serial}. Call: 01784676307';

    const items = [];
    for (const id of checkedIds) {
      const p = state.appointments.find((a) => String(a.id) === id);
      if (!p || !p.patient_phone) continue;
      const msg = template
        .replace(/\{name\}/gi, p.patient_name || 'Patient')
        .replace(/\{date\}/gi, p.appointment_date || todayIso())
        .replace(/\{time\}/gi, formatTimeSlot(p.appointment_time))
        .replace(/\{serial\}/gi, String(p.serial_no || 1));
      items.push({
        phone: p.patient_phone,
        patientName: p.patient_name,
        date: p.appointment_date,
        time: p.appointment_time,
        serialNo: p.serial_no,
        customMessage: msg
      });
    }

    if (!items.length) return showToast('No valid mobile numbers selected.');

    const btn = $('sendDailyRemindersBtn');
    btn.disabled = true;
    btn.textContent = `Sending to ${items.length} patients...`;

    const res = await sendBulkSms(items, 'reminder');
    const sent = Number(res?.sent || 0);

    if (sent > 0) {
      localStorage.setItem(`dr_rasel_reminder_sent_${todayIso()}`, '1');
      $('dailyReminderModal')?.classList.add('hidden');
      $('dailyReminderBanner')?.classList.add('hidden');
      showToast(`📩 Reminder SMS sent to ${sent}/${items.length} patients!`);
    } else {
      showToast(`⚠️ SMS failed: ${res?.error || res?.statusText || 'Check SMS gateway / balance'}`, true);
    }

    btn.disabled = false;
    syncReminderSelectedCount();
    renderMonthlySmsSummary();
  });

  $('autoSmsToggle')?.addEventListener('change', (e) => {
    state.autoSmsEnabled = e.target.checked;
    if (state.autoSmsEnabled && $('reminderEnabledToggle')) {
      $('reminderEnabledToggle').checked = false;
      state.reminderEnabled = false;
    }
  });
  $('reminderEnabledToggle')?.addEventListener('change', (e) => {
    state.reminderEnabled = e.target.checked;
    if (state.reminderEnabled && $('autoSmsToggle')) {
      $('autoSmsToggle').checked = false;
      state.autoSmsEnabled = false;
    }
  });

  $('saveReminderTimeBtn')?.addEventListener('click', async () => {
    state.autoSmsEnabled = Boolean($('autoSmsToggle')?.checked);
    state.autoSmsTime = $('autoSmsTimeInput')?.value || '10:00';
    state.reminderEnabled = Boolean($('reminderEnabledToggle')?.checked);
    state.reminderTime = $('reminderTimeInput')?.value || '10:00';
    await persistNotesAndSmsToCloud();
    updateReminderBellAndBanner();
    showToast(
      state.autoSmsEnabled
        ? `⚡ Auto-SMS scheduled daily at ${formatTimeSlot(state.autoSmsTime)}`
        : state.reminderEnabled
          ? `🔔 Daily reminder set for ${formatTimeSlot(state.reminderTime)}`
          : 'SMS notifications paused'
    );
  });

  $('downloadPdfReportBtn')?.addEventListener('click', () => {
    const period = $('reportPeriodSelect')?.value || 'monthly';
    const refIso = $('reportDateInput')?.value || todayIso();
    const refDate = new Date(refIso + 'T12:00:00');
    const weekStartIso = shiftIsoDate(refIso, -6);
    const monthPrefix = refIso.slice(0, 7);
    const yearPrefix = refIso.slice(0, 4);

    const rows = state.appointments
      .filter((a) => {
        if (!a.appointment_date) return false;
        if (period === 'daily') return a.appointment_date === refIso;
        if (period === 'weekly') return a.appointment_date >= weekStartIso && a.appointment_date <= refIso;
        if (period === 'monthly') return a.appointment_date.startsWith(monthPrefix);
        return a.appointment_date.startsWith(yearPrefix);
      })
      .sort((a, b) => String(a.appointment_date).localeCompare(String(b.appointment_date)) || Number(a.serial_no) - Number(b.serial_no));

    const totFee = rows.reduce((s, r) => s + Number(r.total_fee || 0), 0);
    const totPaid = rows.reduce((s, r) => s + Number(r.paid_amount || 0), 0);
    const totDue = Math.max(0, totFee - totPaid);
    const periodLabel =
      period === 'daily'
        ? `Daily (${formatDateDMY(refIso)})`
        : period === 'weekly'
          ? `Weekly (${formatDateDMY(weekStartIso)} – ${formatDateDMY(refIso)})`
          : period === 'monthly'
            ? `Monthly (${MONTHS_SHORT[refDate.getMonth()]} ${yearPrefix})`
            : `Yearly (${yearPrefix})`;

    $('printPad').innerHTML = `
      <div style="font-family:Inter,sans-serif;padding:12px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #0055CC;padding-bottom:8px;margin-bottom:10px;">
          <div>
            <h2 style="margin:0;color:#0A0F32;">Islam Dental Point — Clinic Report</h2>
            <p style="margin:2px 0 0;font-size:12px;color:#475569;">Dr. Md. Mofizul Islam (Rasel) • Period: <strong>${escapeHtml(periodLabel)}</strong></p>
          </div>
          <div style="text-align:right;font-size:12px;color:#475569;">Generated: ${formatDateDMY(todayIso())}</div>
        </div>
        <div style="display:flex;gap:16px;margin-bottom:10px;font-size:13px;">
          <span><strong>Total Patients:</strong> ${rows.length}</span>
          <span><strong>Total Fee:</strong> ${formatBdt(totFee)}</span>
          <span><strong>Collected:</strong> ${formatBdt(totPaid)}</span>
          <span><strong>Total Due:</strong> ${formatBdt(totDue)}</span>
        </div>
        <table class="print-report-table">
          <thead>
            <tr>
              <th>Date</th><th>#</th><th>Patient</th><th>Mobile</th><th>Treatment</th><th>Status</th><th>Fee</th><th>Paid</th><th>Due</th><th>Notes</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map((r) => {
                      const d = Math.max(0, Number(r.total_fee || 0) - Number(r.paid_amount || 0));
                      return `<tr>
                        <td>${escapeHtml(formatDateDMY(r.appointment_date))}</td>
                        <td>#${r.serial_no}</td>
                        <td>${escapeHtml(r.patient_name)}</td>
                        <td>${escapeHtml(r.patient_phone)}</td>
                        <td>${escapeHtml(r.service_name)}</td>
                        <td>${escapeHtml(r.status)}</td>
                        <td>${formatBdt(r.total_fee)}</td>
                        <td>${formatBdt(r.paid_amount)}</td>
                        <td>${formatBdt(d)}</td>
                        <td>${escapeHtml(r.notes || '')}</td>
                      </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="10" style="text-align:center;">No appointments in this period.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    `;
    const prevTitle = document.title;
    document.title = `Islam_Dental_Point_${period}_Report_${refIso}`;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 800);
  });

  // Tuesday Peak Rush Quick Actions
  $('tueQuickWalkinBtn').addEventListener('click', () => {
    const focus = state.focusDate;
    const slots = getSlotsForDate(focus, state.scheduleConfig);
    const taken = new Set(
      state.appointments
        .filter((a) => a.appointment_date === focus && a.status !== 'cancelled')
        .map((a) => a.appointment_time)
    );
    const nextOpen = slots.find((s) => !taken.has(s.value))?.value || '17:00';
    openApptEditModal(null, { date: focus, time: nextOpen, walkin: true });
  });

  $('tueBulkSmsBtn').addEventListener('click', async () => {
    const focus = state.focusDate;
    const tuePatients = state.appointments.filter(
      (a) => a.appointment_date === focus && a.status !== 'cancelled' && a.patient_phone
    );
    if (!tuePatients.length) return showToast('No Tuesday patients to notify.');
    showToast(`Sending reminder SMS to ${tuePatients.length} Tuesday patients...`);
    const items = tuePatients.map((p) => ({
      phone: p.patient_phone,
      patientName: p.patient_name,
      date: p.appointment_date,
      time: p.appointment_time,
      serialNo: p.serial_no,
      customMessage: `Reminder: Dear ${p.patient_name}, you have a Tuesday appointment at Islam Dental Point on ${p.appointment_date} at ${formatTimeSlot(p.appointment_time)}, Serial #${p.serial_no}. Please arrive on time. Call: 01784676307`
    }));
    const res = await sendBulkSms(items, 'reminder');
    const sent = Number(res?.sent || 0);
    showToast(`📩 Reminder SMS sent to ${sent}/${tuePatients.length} Tuesday patients!`);
    renderMonthlySmsSummary();
  });

  $('apptFilterPills').querySelectorAll('.z-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.apptFilter = btn.dataset.afilter;
      $('apptFilterPills').querySelectorAll('.z-chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      renderZenPatientList();
    });
  });
  $('adminSearchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value.trim();
    renderZenPatientList();
  });

  $('noteSearchInput').addEventListener('input', (e) => {
    state.noteSearch = e.target.value.trim();
    renderDoctorNotes();
  });
  $('quickNoteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('quickNoteInput').value.trim();
    if (!text) return;
    state.doctorNotes.unshift({
      id: 'n_' + Date.now().toString(36),
      text,
      pinned: false,
      createdAt: Date.now(),
      dateLabel: todayIso()
    });
    $('quickNoteInput').value = '';
    renderDoctorNotes();
    await persistNotesAndSmsToCloud();
  });

  $('newApptModalBtn').addEventListener('click', () => openApptEditModal(null));
  $('edAddAltPhoneBtn')?.addEventListener('click', () => {
    const wrap = $('edAltPhoneWrap');
    if (!wrap) return;
    wrap.classList.toggle('hidden');
    if (!wrap.classList.contains('hidden')) $('edAltPhone')?.focus();
  });
  $('edDate').addEventListener('change', refreshModalBookedSlots);
  $('edCustomTime')?.addEventListener('change', (e) => {
    if (!e.target.value) return;
    $('edTime').value = e.target.value;
    renderModalSlotGrid();
  });
  $('edSeenCheck')?.addEventListener('change', (e) => {
    $('edStatus').value = e.target.checked ? 'completed' : 'confirmed';
  });
  $('edStatus')?.addEventListener('change', (e) => {
    if ($('edSeenCheck')) $('edSeenCheck').checked = e.target.value === 'completed';
  });
  $('edNextDate').addEventListener('change', () => {
    const hasNext = Boolean($('edNextDate').value);
    if (hasNext && $('edSendSmsCheck')) {
      $('edSendSmsCheck').checked = true;
      if ($('edSendSmsLabel')) $('edSendSmsLabel').textContent = '📩 Send Next Visit SMS (1 SMS only)';
    } else if ($('edSendSmsLabel')) {
      $('edSendSmsLabel').textContent = $('edApptId').value
        ? '📩 Send SMS to Patient'
        : '📩 Send Confirmation SMS to Patient';
    }
    populateNextVisitTimeSlots($('edNextDate').value);
  });
  $('edTotalFee').addEventListener('input', syncDueCalc);
  $('edPaidAmount').addEventListener('input', syncDueCalc);

  $('adminApptForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const shouldSms = $('edSendSmsCheck').checked;
    const nextVisitTime = $('edNextTime')?.value || '17:00';
    const existingAppt = $('edApptId').value
      ? state.appointments.find((x) => x.id === $('edApptId').value)
      : null;
    const altPhoneVal = ($('edAltPhone')?.value || '').trim();
    const mergedPrescription = { ...(existingAppt?.prescription || {}) };
    if (altPhoneVal) mergedPrescription.alt_phone = altPhoneVal;
    else delete mergedPrescription.alt_phone;

    const payload = {
      id: $('edApptId').value || null,
      patient_name: $('edName').value.trim(),
      patient_phone: $('edPhone').value.trim(),
      patient_age: $('edAge').value || null,
      chamber_id: PRIMARY_CHAMBER_ID,
      appointment_date: $('edDate').value,
      appointment_time: $('edTime').value,
      service_name: $('edService').value.trim(),
      status: $('edStatus').value,
      total_fee: $('edTotalFee').value || 0,
      paid_amount: $('edPaidAmount').value || 0,
      next_visit_date: $('edNextDate').value || null,
      next_visit_note: $('edNextNote').value.trim(),
      notes: $('edNotes').value.trim(),
      prescription: mergedPrescription
    };

    const { data, error } = await sb.rpc('admin_upsert_appointment', {
      p_pass: state.adminPass,
      p_data: payload
    });
    if (error) {
      showToast('This slot is already booked. Pick another time.');
      await refreshModalBookedSlots();
      return;
    }

    // Automatically create or update appointment on Next Visit Date + Time!
    let nextBookedMsg = '';
    if (payload.next_visit_date && payload.next_visit_date !== payload.appointment_date) {
      const existingNext = state.appointments.find(
        (x) =>
          x.id !== (data?.id || payload.id) &&
          x.appointment_date === payload.next_visit_date &&
          x.patient_phone === payload.patient_phone &&
          x.status !== 'cancelled'
      );
      const nextPayload = {
        id: existingNext ? existingNext.id : null,
        patient_name: payload.patient_name,
        patient_phone: payload.patient_phone,
        patient_age: payload.patient_age,
        chamber_id: PRIMARY_CHAMBER_ID,
        appointment_date: payload.next_visit_date,
        appointment_time: nextVisitTime,
        service_name: payload.next_visit_note || payload.service_name || 'Follow-up Visit',
        status: 'confirmed',
        total_fee: existingNext ? existingNext.total_fee : 0,
        paid_amount: existingNext ? existingNext.paid_amount : 0,
        skip_auto_tx: true,
        notes: `Follow-up from ${payload.appointment_date}${payload.next_visit_note ? ' • ' + payload.next_visit_note : ''}`
      };
      const { error: nextErr } = await sb.rpc('admin_upsert_appointment', {
        p_pass: state.adminPass,
        p_data: nextPayload
      });
      if (!nextErr) {
        nextBookedMsg = ` • Next visit booked (${payload.next_visit_date} ${formatTimeSlot(nextVisitTime)})`;
      } else {
        nextBookedMsg = ' • Next visit slot was busy (pick another time)';
      }
    }

    $('apptEditModal').classList.add('hidden');
    state.focusDate = payload.appointment_date;

    if (shouldSms && payload.patient_phone) {
      const hasNextVisit = payload.next_visit_date && payload.next_visit_date !== payload.appointment_date;
      const nextNotePart = payload.next_visit_note ? ` Note: ${payload.next_visit_note}.` : '';
      const customNextMsg = hasNextVisit
        ? `Dear ${payload.patient_name}, your next dental visit at Islam Dental Point (Dr. Rasel) is scheduled for ${formatDateDMY(payload.next_visit_date)} at ${formatTimeSlot(nextVisitTime)}.${nextNotePart} Call: 01784676307`
        : '';
      const smsRes = await sendBookingSms({
        phone: payload.patient_phone,
        patientName: payload.patient_name,
        date: payload.appointment_date,
        time: payload.appointment_time,
        serialNo: data?.serial_no || 1,
        customMessage: customNextMsg
      });
      showToast((smsRes?.ok ? (hasNextVisit ? '✓ Saved & Next Visit SMS sent!' : '✓ Saved & Confirmation SMS sent!') : '✓ Saved!') + nextBookedMsg);
    } else {
      showToast('✓ Saved!' + nextBookedMsg);
    }

    await loadAdminDashboard(true);
    await loadPublicData();
  });

  $('edDeleteBtn').addEventListener('click', async () => {
    const id = $('edApptId').value;
    if (!id) return;
    if (!confirm('Are you sure you want to delete this appointment?')) return;
    await sb.rpc('admin_delete_appointment', { p_pass: state.adminPass, p_id: id });
    $('apptEditModal').classList.add('hidden');
    await loadAdminDashboard(true);
    await loadPublicData();
    showToast('Appointment deleted');
  });

  $('financePeriodPills').querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.financePeriod = btn.dataset.period;
      $('financePeriodPills').querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderAdminFinance();
    });
  });

  $('toggleTxFormBtn').addEventListener('click', () => {
    $('addTransactionForm').classList.toggle('hidden');
  });

  $('addTransactionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await sb.rpc('admin_add_transaction', {
      p_pass: state.adminPass,
      p_data: {
        tx_type: $('txType').value,
        tx_date: $('txDate').value,
        category: $('txCategory').value.trim(),
        amount: Number($('txAmount').value || 0),
        note: $('txNote').value.trim()
      }
    });
    $('txAmount').value = '';
    $('txNote').value = '';
    $('addTransactionForm').classList.add('hidden');
    await loadAdminDashboard(true);
    showToast('Entry saved!');
  });

  $('testSmsBtn')?.addEventListener('click', async () => {
    const res = await sendBookingSms({
      phone: DOCTOR.phoneRaw,
      patientName: 'Test Patient',
      date: todayIso(),
      time: '17:30',
      serialNo: 1,
      smsType: 'test'
    });
    showToast(res?.ok ? '📩 Test SMS sent successfully!' : `SMS Status: ${res?.statusText || res?.error}`);
    renderMonthlySmsSummary();
  });

  $('prescriptionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveClinicalRecord();
    $('clinicalModal').classList.add('hidden');
    showToast('Chart & Prescription saved!');
  });

  $('printRxBtn').addEventListener('click', async () => {
    const updated = await saveClinicalRecord();
    if (!updated) return;
    $('printPad').innerHTML = buildPrintHtml(updated);
    window.print();
  });

  $('rxWhatsappShareBtn').addEventListener('click', async () => {
    const updated = await saveClinicalRecord();
    if (!updated) return;
    const rx = updated.prescription || {};
    const due = Math.max(0, Number(updated.total_fee || 0) - Number(updated.paid_amount || 0));
    const medsList = (rx.medicines || []).map((m, i) => `${i + 1}. ${m.name} (${m.dose}) - ${m.duration}`).join('\n');
    const msg = encodeURIComponent(
      `🦷 *${DOCTOR.name} — ${DOCTOR.clinicName}*\nPatient: ${updated.patient_name}\n\n*Rx:*\n${medsList || '—'}\n\nAdvice: ${rx.advice || '—'}\nTotal: ৳${updated.total_fee} | Paid: ৳${updated.paid_amount} | Due: ৳${due}`
    );
    const digits = String(updated.patient_phone || '').replace(/\D/g, '');
    window.open(`https://wa.me/${digits.startsWith('88') ? digits : '88' + digits}?text=${msg}`, '_blank');
  });

  $('adminServiceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('svTitleEn').value.trim();
    const desc = $('svDescEn').value.trim();
    await sb.rpc('admin_save_service', {
      p_pass: state.adminPass,
      p_data: {
        id: $('svId').value || null,
        title_bn: title,
        title_en: title,
        category: $('svCategory').value,
        price_min: $('svPriceMin').value,
        price_max: $('svPriceMax').value || null,
        desc_bn: desc,
        desc_en: desc
      }
    });
    $('adminServiceForm').reset();
    $('svId').value = '';
    await loadAdminDashboard(true);
    await loadPublicData();
    showToast('Pricing updated!');
  });

  $('svResetBtn').addEventListener('click', () => {
    $('adminServiceForm').reset();
    $('svId').value = '';
  });

  $('noticeUpdateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const txt = $('adminNoticeEn').value.trim();
    await pushClinicState({ notice_bn: txt, notice_en: txt });
    await loadPublicData();
    showToast('Notice updated!');
  });
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const bootAdmin = params.get('mode') === 'admin' || isStandaloneApp();

  const pre = $('d1Preloader');
  if (pre) {
    if (bootAdmin) pre.classList.add('is-done');
    else setTimeout(() => pre.classList.add('is-done'), 650);
  }

  bindEvents();

  // Installed Doctor App / ?mode=admin boots DIRECTLY into Admin Panel (never flashes public page!)
  if (bootAdmin) {
    let loggedIn = false;
    if (state.adminPass) {
      loggedIn = await attemptAdminLogin(state.adminPass, true);
    }
    if (!loggedIn) {
      $('adminLoginModal').classList.remove('hidden');
      $('adminPassInput')?.focus();
    }
    // Prepare public view & realtime in background in case doctor taps 🌐 Public Site later
    renderHeroWordStagger();
    renderBeforeAfter();
    setupReviewCarousel();
    setupParallaxAndTilt();
    setupScrollAnimations();
    loadPublicData().catch(() => {});
    setupRealtime();
    return;
  }

  renderHeroWordStagger();
  renderBeforeAfter();
  setupReviewCarousel();
  setupParallaxAndTilt();
  setupScrollAnimations();
  await loadPublicData();
  setupRealtime();
}

init();
