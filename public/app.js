import {
  sb,
  SMS_PRESET,
  DOCTOR,
  TIME_SLOTS,
  TEETH_UPPER,
  TEETH_LOWER,
  TOOTH_STATES,
  PATIENT_REVIEWS,
  MONTHS_BN,
  I18N,
  toBnDigits,
  formatBdt,
  formatTimeSlot,
  shortTimeSlot
} from './data.js?v=5';
import {
  playDtmf,
  startRingtone,
  stopRingtone,
  speakBangla,
  stopSpeech,
  triggerPatientCall
} from './ivr.js?v=5';

let revealObserver = null;
let activeReviewIdx = 0;
let reviewAutoTimer = null;

const PRIMARY_CHAMBER_ID = 'islam-dental';
const SINGLE_CHAMBER_FALLBACK = {
  id: 'islam-dental',
  name_bn: 'ইসলাম ডেন্টাল পয়েন্ট',
  name_en: 'Islam Dental Point',
  address_bn: '৭৬৮ দনিয়া - ধোলাইপাড় রোড, দনিয়া, ঢাকা',
  address_en: '768 Dhonia - Dholaipar Rd, Dania, Dhaka',
  schedule_bn: 'প্রতিদিন বিকাল ৫:০০টা – রাত ১০:০০টা',
  schedule_en: 'Daily • 5:00 PM – 10:00 PM',
  phone: '+8801784676307',
  map_link: 'https://maps.app.goo.gl/cHWpYoLixBeQ1SYP9',
  map_query: 'Islam+Dental+Point,768+Dhonia+-+Dholaipar+Rd,Dhaka',
  is_primary: true
};

function sanitizeSingleChamber(rows) {
  const found = (rows || []).find((c) => c.id === PRIMARY_CHAMBER_ID);
  if (!found) return [SINGLE_CHAMBER_FALLBACK];
  return [
    {
      ...found,
      schedule_bn: 'প্রতিদিন বিকাল ৫:০০টা – রাত ১০:০০টা',
      schedule_en: 'Daily • 5:00 PM – 10:00 PM'
    }
  ];
}

function cleanSingleChamberNotice(text, lang = 'bn') {
  if (!text || text.includes('আবেদীন') || text.includes('Abedin')) {
    return lang === 'bn'
      ? 'ইসলাম ডেন্টাল পয়েন্টে বিকাল ৫:০০টা থেকে রাত ১০:০০টা পর্যন্ত নিয়মিত রোগী দেখা হয়।'
      : 'Regular consultations at Islam Dental Point (768 Dhonia - Dholaipar Rd, Dhaka), 5:00 PM – 10:00 PM.';
  }
  return text;
}

const SYSTEM_NOTES_PHONE = '__DOCTOR_NOTES__';
const SYSTEM_NOTES_DATE = '2099-12-31';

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

const state = {
  lang: 'bn',
  chambers: [],
  services: [],
  clinicState: {
    active_chamber_id: 'islam-dental',
    current_serial: 1,
    queue_status: 'open',
    notice_bn: '',
    notice_en: '',
    auto_call_enabled: true,
    call_lead_minutes: 120,
    ivr_script_bn: ''
  },
  queueSummary: { total_today: 0, confirmed_today: 0, completed_today: 0 },
  selectedServiceCat: 'all',
  selectedCase: 'crown',
  selectedMapChamber: 'islam-dental',
  bookedSlots: new Set(),
  // Doctor App (Admin) state
  adminPass: localStorage.getItem('dr_rasel_admin_pass') || '',
  isAdminUnlocked: false,
  appointments: [],
  transactions: [],
  dateSummary: [],
  focusDate: todayIso(),
  apptFilter: 'focus',
  financePeriod: 'monthly',
  searchQuery: '',
  // Cloud-synced Quick Notes & SMS Config
  notesRecordId: null,
  doctorNotes: JSON.parse(localStorage.getItem('dr_rasel_notes_cache') || '[]'),
  noteSearch: '',
  smsConfig: JSON.parse(localStorage.getItem('dr_rasel_sms_cfg') || 'null') || {
    provider: SMS_PRESET.provider || 'bulksmsbd',
    senderId: SMS_PRESET.senderId || '',
    apiKey: SMS_PRESET.apiKey || ''
  },
  twilio: { sid: '', from: '', webhook_base: '', configured: false },
  // Modal working state
  modalBookedSlots: new Set(),
  editingOriginalSlot: '',
  activeClinicalAppt: null,
  selectedBrush: 'crown',
  workingToothChart: {},
  activeSimAppt: null,
  batchCallQueue: [],
  autoCalledIds: new Set(),
  deferredInstallPrompt: null
};

const $ = (id) => document.getElementById(id);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
});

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

/* ==================== AUTOMATIC BOOKING SMS DISPATCH ==================== */
async function sendBookingSms({ phone, patientName, chamberId, date, time, serialNo }) {
  const chObj = state.chambers.find((c) => c.id === chamberId);
  const chamberName = chObj ? chObj.name_bn : 'ইসলাম ডেন্টাল পয়েন্ট';
  const timeLabel = formatTimeSlot(time, 'bn');

  try {
    const res = await fetch('/api/sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        patientName,
        chamberName,
        date,
        timeLabel,
        serialNo: toBnDigits(serialNo, 'bn'),
        apiKey: state.smsConfig.apiKey || SMS_PRESET.apiKey || '',
        senderId: state.smsConfig.senderId || SMS_PRESET.senderId || '',
        provider: state.smsConfig.provider || SMS_PRESET.provider || 'bulksmsbd'
      })
    });
    return await res.json();
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/* ==================== BEFORE / AFTER DENTAL SVG (DENTALONE PALETTE) ==================== */
function buildSmileSvg(mode, isAfter) {
  const bg = isAfter ? '#004B99' : '#1E2433';
  const lipOuter = '#C46872';
  const gum = isAfter ? '#E98F96' : '#C96D70';
  const toothFill = isAfter ? '#FFFFFF' : mode === 'whitening' ? '#E4CE9B' : '#EFE7D2';
  const calculus = !isAfter && mode === 'whitening';
  const brokenCrown = !isAfter && mode === 'crown';

  return `<svg viewBox="0 0 640 360" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
    <defs>
      <radialGradient id="glow_${mode}_${isAfter}" cx="50%" cy="50%" r="60%">
        <stop offset="0%" stop-color="${isAfter ? '#0077E6' : '#31384A'}"/>
        <stop offset="100%" stop-color="${bg}"/>
      </radialGradient>
      <linearGradient id="enamel_${isAfter}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${toothFill}"/>
        <stop offset="100%" stop-color="${isAfter ? '#E6F2FF' : '#D2BE8E'}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#glow_${mode}_${isAfter})"/>
    <path d="M90 178 Q320 68 550 178 Q320 305 90 178 Z" fill="#361319" stroke="${lipOuter}" stroke-width="16" stroke-linejoin="round"/>
    <path d="M118 172 Q320 96 522 172 Q320 155 118 172 Z" fill="${gum}"/>
    <g stroke="${isAfter ? '#CFE2F5' : '#A99260'}" stroke-width="1.6">
      <rect x="148" y="148" width="36" height="52" rx="12" fill="url(#enamel_${isAfter})"/>
      <rect x="186" y="140" width="40" height="62" rx="13" fill="url(#enamel_${isAfter})"/>
      <rect x="228" y="134" width="44" height="72" rx="14" fill="url(#enamel_${isAfter})"/>
      ${
        brokenCrown
          ? `<path d="M275 132 L318 132 L318 192 L296 180 L275 202 Z" fill="#C9B382" stroke="#7C6538" stroke-width="2"/>`
          : `<rect x="274" y="130" width="45" height="80" rx="14" fill="url(#enamel_${isAfter})"/>`
      }
      ${
        brokenCrown
          ? `<rect x="325" y="132" width="42" height="74" rx="13" fill="#DFCFA6"/>`
          : `<rect x="321" y="130" width="45" height="80" rx="14" fill="url(#enamel_${isAfter})"/>`
      }
      <rect x="368" y="134" width="44" height="72" rx="14" fill="url(#enamel_${isAfter})"/>
      <rect x="414" y="140" width="40" height="62" rx="13" fill="url(#enamel_${isAfter})"/>
      <rect x="456" y="148" width="36" height="52" rx="12" fill="url(#enamel_${isAfter})"/>
    </g>
    ${
      calculus
        ? `<path d="M185 143 Q206 152 227 142 M229 138 Q250 148 271 136 M275 135 Q296 146 318 135 M322 135 Q344 146 365 135 M369 138 Q390 148 411 138" stroke="#9C7A3C" stroke-width="5" fill="none" stroke-linecap="round"/>`
        : ''
    }
    ${
      isAfter
        ? `<circle cx="305" cy="154" r="3.5" fill="#fff" opacity="0.95"/><path d="M297 145 L313 145 M305 137 L305 153" stroke="#fff" stroke-width="2" opacity="0.9"/>`
        : ''
    }
    <g opacity="0.9" fill="${isAfter ? '#F5FAFF' : '#D9C799'}">
      <rect x="206" y="212" width="34" height="34" rx="9"/>
      <rect x="242" y="215" width="36" height="36" rx="9"/>
      <rect x="280" y="216" width="38" height="36" rx="9"/>
      <rect x="320" y="216" width="38" height="36" rx="9"/>
      <rect x="360" y="215" width="36" height="36" rx="9"/>
      <rect x="398" y="212" width="34" height="34" rx="9"/>
    </g>
    <path d="M90 178 Q320 68 550 178 Q320 305 90 178 Z" fill="none" stroke="${lipOuter}" stroke-width="14"/>
  </svg>`;
}

function renderBeforeAfter() {
  const mode = state.selectedCase;
  $('baAfterGraphic').innerHTML = buildSmileSvg(mode, true);
  $('baBeforeGraphic').innerHTML = buildSmileSvg(mode, false);
  const desc = $('baCaseDesc');
  if (mode === 'crown') {
    desc.innerHTML = `
      <h3>ন্যাচারাল জিরকোনিয়া সিরামিক ক্রাউন</h3>
      <p>ভাঙা বা রুট ক্যানেল করা দাঁতে বিএসএমএমইউ মানের নিখুঁত কালার-ম্যাচড জিরকোনিয়া ক্যাপ বসানোর পর স্বাভাবিক ও উজ্জ্বল হাসি।</p>
      <a href="#booking" class="d1-pill d1-dark"><span class="d1-pill-inner"><span>অ্যাপয়েন্টমেন্ট নিন</span><i class="d1-arrow">→</i></span></a>`;
  } else {
    desc.innerHTML = `
      <h3>আল্ট্রাসনিক স্কেলিং ও স্মাইল হোয়াইটেনিং</h3>
      <p>দাঁতের পাথর ও দীর্ঘদিনের দাগ দূর করে মাত্র এক ভিজিটেই সুস্থ মাড়ি ও ঝকঝকে হাসি।</p>
      <a href="#booking" class="d1-pill d1-dark"><span class="d1-pill-inner"><span>স্কেলিং বুক করুন</span><i class="d1-arrow">→</i></span></a>`;
  }
}

/* ==================== PUBLIC SITE RENDERING ==================== */
function applyLanguage() {
  const lang = state.lang;
  document.documentElement.lang = lang;
  const dict = I18N[lang];

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) el.textContent = dict[key];
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (dict[key]) el.setAttribute('placeholder', dict[key]);
  });

  document.querySelectorAll('#langSwitchBtn .lang-opt').forEach((opt) => {
    opt.classList.toggle('active', opt.dataset.lang === lang);
  });

  const doc = DOCTOR[lang];
  $('brandDoctorName').textContent = doc.name;
  $('heroDocName').textContent = doc.name;
  $('heroDocTitle').textContent = doc.shortTitle;
  $('heroDegreeList').innerHTML = doc.degrees.map((d) => `<li>${escapeHtml(d)}</li>`).join('');

  renderHeroWordStagger(dict, doc.bio);
  renderLiveStatus();
  renderServices();
  renderChambers();
  renderBookingSelectors();
}

function renderHeroWordStagger(dict, bioText) {
  const titleEl = document.querySelector('.hero-title');
  const bioEl = $('heroBio');
  if (titleEl) {
    titleEl.classList.remove('words-ready');
    const w1 = (dict.heroTitle1 || '').trim().split(/\s+/).filter(Boolean);
    const w2 = (dict.heroTitle2 || '').trim().split(/\s+/).filter(Boolean);
    let idx = 0;
    const part1 = w1
      .map((w) => `<span class="w-blur" style="--wd:${idx++ * 52}ms">${escapeHtml(w)}</span>`)
      .join(' ');
    const part2 = w2
      .map((w) => `<span class="w-blur w-blur-accent" style="--wd:${idx++ * 52}ms">${escapeHtml(w)}</span>`)
      .join(' ');
    titleEl.innerHTML = `${part1} ${part2}`;
  }
  if (bioEl) {
    bioEl.classList.remove('words-ready');
    const bw = (bioText || '').trim().split(/\s+/).filter(Boolean);
    bioEl.innerHTML = bw
      .map((w, i) => `<span class="w-blur" style="--wd:${180 + i * 24}ms">${escapeHtml(w)}</span>`)
      .join(' ');
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      titleEl?.classList.add('words-ready');
      bioEl?.classList.add('words-ready');
    });
  });
}

function renderLiveStatus() {
  const lang = state.lang;
  const cs = state.clinicState;
  const activeCh = state.chambers[0] || SINGLE_CHAMBER_FALLBACK;
  const chName = lang === 'bn' ? activeCh.name_bn : activeCh.name_en;

  const statusMap = {
    open: { bn: 'চেম্বার খোলা আছে', en: 'Open Now', cls: 'live-pill' },
    break: { bn: 'সাময়িক বিরতি', en: 'Short Break', cls: 'z-pill' },
    closed: { bn: 'এখন বন্ধ', en: 'Closed', cls: 'z-pill' }
  };
  const st = statusMap[cs.queue_status] || statusMap.open;

  $('liveQueueStatusBadge').className = st.cls;
  $('liveQueueStatusBadge').textContent = st[lang];
  $('liveActiveChamberName').textContent = chName;
  $('liveCurrentSerial').textContent =
    '#' + toBnDigits(String(cs.current_serial || 1).padStart(2, '0'), lang);
  $('liveTodayTotal').textContent = toBnDigits(
    String(state.queueSummary.total_today || 0).padStart(2, '0'),
    lang
  );
  $('liveTodayConfirmed').textContent = toBnDigits(
    String(state.queueSummary.confirmed_today || 0).padStart(2, '0'),
    lang
  );

  $('publicDoctorNotice').textContent = cleanSingleChamberNotice(
    lang === 'bn' ? cs.notice_bn : cs.notice_en,
    lang
  );
  $('ribbonStatusText').textContent =
    lang === 'bn'
      ? `${st.bn} • ${chName} • সিরিয়াল #${toBnDigits(cs.current_serial, 'bn')}`
      : `${st.en} • ${chName} • Serial #${cs.current_serial}`;
}

function renderServices() {
  const lang = state.lang;
  const cat = state.selectedServiceCat;
  const list = state.services.filter((s) => {
    if (cat === 'all') return true;
    if (cat === 'cosmetic') return s.category === 'cosmetic' || s.category === 'surgery';
    return s.category === cat;
  });

  $('servicesGrid').innerHTML = list
    .map((s, idx) => {
      const title = lang === 'bn' ? s.title_bn : s.title_en;
      const desc = lang === 'bn' ? s.desc_bn : s.desc_en || s.desc_bn;
      const priceText =
        s.price_max && s.price_max > s.price_min
          ? `${formatBdt(s.price_min, lang)} – ${formatBdt(s.price_max, lang)}`
          : formatBdt(s.price_min, lang);
      const durText =
        lang === 'bn'
          ? `~${toBnDigits(s.duration_mins || 30, 'bn')} মি.`
          : `~${s.duration_mins || 30}m`;

      return `
        <article class="service-card card-pop" style="--cd:${(idx % 3) * 85}ms">
          <div>
            <div class="sv-top">
              <span class="sv-index">${toBnDigits(String(idx + 1).padStart(2, '0'), lang)}</span>
              <span class="sv-dur">${escapeHtml(durText)}</span>
            </div>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(desc)}</p>
          </div>
          <div class="sv-foot">
            <span class="sv-price">${priceText}</span>
            <button type="button" class="btn-ice-pill btn-sm book-service-trigger" data-sv-id="${s.id}">
              ${escapeHtml(I18N[lang].bookThisBtn)} →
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
      const sv = state.services.find((x) => x.id === btn.dataset.svId);
      if (sv) {
        $('bkService').value = sv.title_bn;
        document.getElementById('booking').scrollIntoView({ behavior: 'smooth' });
      }
    });
  });
}

function renderChambers() {
  const lang = state.lang;
  const wrap = $('chamberCardsList');
  const c = state.chambers[0] || SINGLE_CHAMBER_FALLBACK;
  const name = lang === 'bn' ? c.name_bn : c.name_en;
  const addr = lang === 'bn' ? c.address_bn : c.address_en;
  const sched = lang === 'bn' ? c.schedule_bn : c.schedule_en;

  wrap.innerHTML = `
    <div class="chamber-card active">
      <span class="chamber-badge">${lang === 'bn' ? 'প্রধান চেম্বার' : 'Main Chamber'}</span>
      <h3>${escapeHtml(name)}</h3>
      <div class="chamber-meta">
        <div>📍 ${escapeHtml(addr)}</div>
        <div>🕔 ${escapeHtml(sched)}</div>
        <div>📞 ${lang === 'bn' ? DOCTOR.phoneDisplayBn : DOCTOR.phoneDisplayEn}</div>
      </div>
      <div class="btn-row-wrap">
        <a href="https://maps.app.goo.gl/cHWpYoLixBeQ1SYP9" target="_blank" rel="noopener" class="btn-ice-pill btn-sm">
          ${lang === 'bn' ? 'গুগল ম্যাপ খুলুন ↗' : 'Open Google Maps ↗'}
        </a>
        <a href="#booking" class="btn-blue-solid btn-sm">
          ${lang === 'bn' ? 'অ্যাপয়েন্টমেন্ট নিন →' : 'Book Appointment →'}
        </a>
      </div>
    </div>`;

  $('mapActiveTitle').textContent = name;
  $('mapActiveAddr').textContent = addr;
  const targetSrc =
    'https://www.openstreetmap.org/export/embed.html?bbox=90.4310%2C23.6965%2C90.4515%2C23.7070&layer=mapnik&marker=23.7018%2C90.4412';
  if ($('chamberMapIframe').getAttribute('src') !== targetSrc) {
    $('chamberMapIframe').setAttribute('src', targetSrc);
  }
}

function renderBookingSelectors() {
  const lang = state.lang;
  $('bkChamber').value = PRIMARY_CHAMBER_ID;

  const svSelect = $('bkService');
  const prevSv = svSelect.value;
  svSelect.innerHTML = state.services
    .map((s) => {
      const label =
        lang === 'bn'
          ? `${s.title_bn} (${formatBdt(s.price_min, 'bn')})`
          : `${s.title_en} (${formatBdt(s.price_min, 'en')})`;
      return `<option value="${escapeHtml(s.title_bn)}" data-fee="${s.price_min}">${escapeHtml(label)}</option>`;
    })
    .join('');
  if (prevSv) svSelect.value = prevSv;

  if (!$('bkDate').value) $('bkDate').value = todayIso();

  let curSlot = $('bkTime').value || '17:30';
  if (state.bookedSlots.has(curSlot)) {
    const firstFree = TIME_SLOTS.find((s) => !state.bookedSlots.has(s.value));
    curSlot = firstFree ? firstFree.value : '';
    $('bkTime').value = curSlot;
  }

  const allFull = TIME_SLOTS.every((s) => state.bookedSlots.has(s.value));
  const fullMsg = $('allSlotsFullMsg');
  if (fullMsg) {
    if (allFull) {
      fullMsg.textContent =
        lang === 'bn'
          ? 'এই তারিখের সব সময় বুক হয়ে গেছে। অনুগ্রহ করে অন্য তারিখ বেছে নিন।'
          : 'All time slots for this date are booked. Please pick another date.';
      fullMsg.classList.remove('hidden');
    } else {
      fullMsg.classList.add('hidden');
    }
  }
  if ($('bkSubmitBtn')) $('bkSubmitBtn').disabled = allFull;

  $('bkTimeSlots').innerHTML = TIME_SLOTS.map((slot) => {
    const isBooked = state.bookedSlots.has(slot.value);
    const isActive = !isBooked && slot.value === curSlot;
    return `<button type="button" class="slot-chip ${isActive ? 'active' : ''} ${isBooked ? 'slot-booked' : ''}" data-slot="${slot.value}" ${isBooked ? 'disabled' : ''}>
      <span>${slot[lang]}</span>
      ${isBooked ? `<small>${lang === 'bn' ? 'বুকড' : 'Booked'}</small>` : ''}
    </button>`;
  }).join('');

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

/* ==================== PUBLIC LOAD, REALTIME & BOOKING ==================== */
async function loadPublicData() {
  const [chRes, svRes, csRes] = await Promise.all([
    sb.from('chambers').select('*').order('is_primary', { ascending: false }),
    sb.from('services').select('*').order('sort_order', { ascending: true }),
    sb.from('clinic_state').select('*').eq('id', 1).single()
  ]);

  state.chambers = sanitizeSingleChamber(chRes.data);
  if (svRes.data) state.services = svRes.data;
  if (csRes.data) state.clinicState = { ...csRes.data, active_chamber_id: PRIMARY_CHAMBER_ID };

  const qRes = await sb.rpc('get_queue_summary', {
    p_date: todayIso(),
    p_chamber_id: PRIMARY_CHAMBER_ID
  });
  if (qRes.data) state.queueSummary = qRes.data;

  applyLanguage();
  await loadBookedSlots();
}

let realtimeDebounceTimer = null;
function setupRealtime() {
  sb.channel('clinic-live-channel')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'clinic_state' }, (payload) => {
      if (payload.new) {
        state.clinicState = payload.new;
        renderLiveStatus();
      }
      clearTimeout(realtimeDebounceTimer);
      const jitter = 600 + Math.floor(Math.random() * 1400);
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
  const btn = $('bkSubmitBtn');
  const lbl = $('bkSubmitLabel');
  const enteredPhone = $('bkPhone').value.trim();
  btn.disabled = true;
  if (lbl) lbl.textContent = 'বুকিং হচ্ছে...';

  try {
    const svOpt = $('bkService').selectedOptions[0];
    const estFee = Number(svOpt?.dataset?.fee || 500);
    const { data, error } = await sb.rpc('book_appointment', {
      p_name: $('bkName').value,
      p_phone: enteredPhone,
      p_age: $('bkAge').value ? Number($('bkAge').value) : null,
      p_chamber_id: $('bkChamber').value,
      p_service_name: $('bkService').value,
      p_date: $('bkDate').value,
      p_time: $('bkTime').value,
      p_fee: estFee,
      p_notes: $('bkNotes').value
    });

    if (error) throw error;

    // Trigger Automatic Confirmation SMS to Patient!
    const smsRes = await sendBookingSms({
      phone: enteredPhone,
      patientName: data.patient_name,
      chamberId: data.chamber_id,
      date: data.appointment_date,
      time: data.appointment_time,
      serialNo: data.serial_no
    });

    const chObj = state.chambers.find((c) => c.id === data.chamber_id);
    const chTitle = chObj ? chObj.name_bn : data.chamber_id;
    const serialBn = toBnDigits(String(data.serial_no).padStart(2, '0'), 'bn');
    const waMsg = encodeURIComponent(
      `আসসালামু আলাইকুম, আমি ${data.patient_name}। ${chTitle}-এ ${data.appointment_date} তারিখ (${formatTimeSlot(data.appointment_time, 'bn')}) আমার সিরিয়াল #${data.serial_no} বুক করেছি।`
    );

    const smsLine = smsRes?.configured
      ? '📩 আপনার মোবাইলে কনফার্মেশন SMS পাঠানো হয়েছে!'
      : '📩 আপনার বুকিং ও SMS তথ্য সিস্টেমে রেকর্ড হয়েছে।';

    const ticket = $('bookingSuccessTicket');
    ticket.innerHTML = `
      <h3>✓ অভিনন্দন! অ্যাপয়েন্টমেন্ট নিশ্চিত হয়েছে</h3>
      <p style="font-size:1.4rem;font-weight:800;margin:0.3rem 0;">সিরিয়াল নম্বর: #${serialBn}</p>
      <p style="margin:0.2rem 0;font-size:0.9rem;">${escapeHtml(chTitle)} • ${escapeHtml(data.appointment_date)} • ${escapeHtml(formatTimeSlot(data.appointment_time, 'bn'))}</p>
      <p style="margin:0.35rem 0 0.85rem;font-size:0.83rem;color:#BAE6FD;">${smsLine}</p>
      <a href="https://wa.me/8801784676307?text=${waMsg}" target="_blank" rel="noopener" class="btn-ice-pill btn-sm">WhatsApp-এ বুকিং কপি ↗</a>
    `;
    ticket.classList.remove('hidden');
    $('publicBookingForm').reset();
    $('bkDate').value = todayIso();
    showToast(`সিরিয়াল #${serialBn} নিশ্চিত হয়েছে!`);
    await loadBookedSlots();
    await loadPublicData();
  } catch (err) {
    const rawMsg = err.message || 'বুকিং সম্পন্ন করা যায়নি';
    if (rawMsg.includes('SLOT_TAKEN') || rawMsg.includes('uq_appointments_active_slot')) {
      showToast('এই সময়টি ইতিমধ্যে বুক হয়ে গেছে! অন্য একটি ফাঁকা সময় বেছে নিন।');
      await loadBookedSlots();
    } else {
      showToast(rawMsg);
    }
  } finally {
    btn.disabled = false;
    if (lbl) lbl.textContent = I18N[state.lang].formSubmit;
  }
}

async function handlePatientLookup(e) {
  e.preventDefault();
  const phone = $('lookupPhoneInput').value.trim();
  const box = $('lookupResults');
  box.innerHTML = '<div class="muted-sm">খোঁজা হচ্ছে...</div>';
  const { data, error } = await sb.rpc('check_my_booking', { p_phone: phone });
  if (error || !data || !data.length) {
    box.innerHTML = '<div class="lookup-item">এই মোবাইল নম্বরে কোনো বুকিং পাওয়া যায়নি।</div>';
    return;
  }
  box.innerHTML = data
    .map((a) => {
      const due = Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0));
      const ch = state.chambers.find((c) => c.id === a.chamber_id)?.name_bn || a.chamber_id;
      const badge =
        a.call_status === 'confirmed_press_1' || a.status === 'confirmed'
          ? '<span class="z-pill z-pill-ok">✓ কনফার্মড</span>'
          : '<span class="z-pill">অপেক্ষমাণ</span>';
      return `
        <div class="lookup-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
            <strong>সিরিয়াল #${toBnDigits(a.serial_no, 'bn')} — ${escapeHtml(a.patient_name)}</strong>
            ${badge}
          </div>
          <div>🏥 ${escapeHtml(ch)} • 📅 ${escapeHtml(a.appointment_date)} (${escapeHtml(formatTimeSlot(a.appointment_time, 'bn'))})</div>
          <div>💳 বিল: ${formatBdt(a.total_fee, 'bn')} • জমা: ${formatBdt(a.paid_amount, 'bn')} • বাকি: <b>${formatBdt(due, 'bn')}</b></div>
          ${a.next_visit_date ? `<div style="color:#0055CC;font-weight:700;margin-top:0.2rem;">📌 পরবর্তী ডেট: ${escapeHtml(a.next_visit_date)} (${escapeHtml(a.next_visit_note || 'ফলোআপ')})</div>` : ''}
        </div>`;
    })
    .join('');
}

/* ==================== ZEN DOCTOR APP AUTH & CLOUD SYNC ==================== */
async function attemptAdminLogin(pass, silent = false) {
  try {
    const { data: ok, error } = await sb.rpc('verify_admin', { p_pass: pass });
    if (error) {
      if (!silent) {
        $('adminLoginError').textContent = 'ডাটাবেজে সংযোগ করা যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।';
        $('adminLoginError').classList.remove('hidden');
      }
      return false;
    }
    if (!ok) {
      if (!silent) {
        $('adminLoginError').textContent = 'পাসওয়ার্ড সঠিক নয়!';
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
    if (!silent) showToast('ডক্টর অ্যাপে স্বাগতম!');
    return true;
  } catch (_) {
    return false;
  }
}

function showAdminScreen(show) {
  $('publicView').classList.toggle('hidden', show);
  $('siteHeader').classList.toggle('hidden', show);
  $('adminView').classList.toggle('hidden', !show);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadAdminDashboard(silent = false) {
  if (!state.adminPass) return;
  const { data, error } = await sb.rpc('admin_get_all', { p_pass: state.adminPass });
  if (error || !data) {
    if (!silent) showToast('ডাটা লোড করতে সমস্যা হয়েছে');
    return;
  }

  const rawAppts = data.appointments || [];
  // Extract private cloud-synced Quick Notes & SMS config record cleanly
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
  }

  state.appointments = rawAppts.filter((a) => a.patient_phone !== SYSTEM_NOTES_PHONE);
  state.transactions = data.transactions || [];
  state.dateSummary = (data.date_summary || []).filter(
    (d) => d.appointment_date !== SYSTEM_NOTES_DATE && Number(d.total_count) > 0
  );
  state.services = data.services || [];
  state.chambers = sanitizeSingleChamber(data.chambers);
  if (data.clinic_state) {
    const cs = data.clinic_state;
    const cleanedBn = cleanSingleChamberNotice(cs.notice_bn, 'bn');
    const cleanedEn = cleanSingleChamberNotice(cs.notice_en, 'en');
    if (cs.active_chamber_id !== PRIMARY_CHAMBER_ID || cleanedBn !== cs.notice_bn) {
      await sb.rpc('admin_update_clinic_state', {
        p_pass: state.adminPass,
        p_data: {
          active_chamber_id: PRIMARY_CHAMBER_ID,
          notice_bn: cleanedBn,
          notice_en: cleanedEn
        }
      });
    }
    state.clinicState = {
      ...cs,
      active_chamber_id: PRIMARY_CHAMBER_ID,
      notice_bn: cleanedBn,
      notice_en: cleanedEn
    };
  }
  if (data.twilio) state.twilio = data.twilio;

  renderZenHome();
  renderDoctorNotes();
  renderAdminFinance();
  renderAdminSettings();
}

async function persistNotesAndSmsToCloud() {
  localStorage.setItem('dr_rasel_notes_cache', JSON.stringify(state.doctorNotes));
  localStorage.setItem('dr_rasel_sms_cfg', JSON.stringify(state.smsConfig));
  if (!state.adminPass) return;

  const { data } = await sb.rpc('admin_upsert_appointment', {
    p_pass: state.adminPass,
    p_data: {
      id: state.notesRecordId || null,
      patient_name: 'Doctor Notes Vault',
      patient_phone: SYSTEM_NOTES_PHONE,
      chamber_id: 'islam-dental',
      service_name: 'system',
      appointment_date: SYSTEM_NOTES_DATE,
      appointment_time: '23:59',
      status: 'cancelled',
      total_fee: 0,
      paid_amount: 0,
      skip_auto_tx: true,
      prescription: {
        notes: state.doctorNotes,
        sms_cfg: state.smsConfig
      }
    }
  });
  if (data?.id) state.notesRecordId = data.id;
}

/* ==================== ZEN HOME: COUNTER, VISUAL SLOTS & MINIMAL LIST ==================== */
function renderZenHome() {
  const cs = state.clinicState;
  const focus = state.focusDate || todayIso();
  const activeCh = cs.active_chamber_id || 'islam-dental';

  $('adminActiveChamber').value = activeCh;
  $('adminQueueStatus').value = cs.queue_status || 'open';
  $('adminCurrentSerialVal').textContent =
    '#' + toBnDigits(String(cs.current_serial || 1).padStart(2, '0'), 'bn');
  $('zenFocusDate').value = focus;

  // Focus day appointments count (at the very top!)
  const focusAppts = state.appointments.filter(
    (a) => a.appointment_date === focus && a.status !== 'cancelled'
  );
  const confirmedFocus = focusAppts.filter(
    (a) => a.call_status === 'confirmed_press_1' || a.status === 'confirmed'
  ).length;

  $('zenTodayCount').textContent = toBnDigits(focusAppts.length, 'bn');
  $('zenConfirmedPill').textContent = `✓ ${toBnDigits(confirmedFocus, 'bn')}`;

  // Visual Free vs Booked Time Slots right on the Front Screen!
  const slotMap = new Map();
  focusAppts.forEach((a) => slotMap.set(a.appointment_time, a));

  const isToday = focus === todayIso();
  $('zenSlotsTitle').textContent = `${isToday ? 'আজকের সময়' : focus} • ইসলাম ডেন্টাল পয়েন্ট`;

  let freeCount = 0;
  let bookedCount = 0;

  $('homeSlotBoard').innerHTML = TIME_SLOTS.map((slot, idx) => {
    const booked = slotMap.get(slot.value);
    if (booked) {
      bookedCount++;
      const firstName = booked.patient_name.split(' ')[0];
      const check =
        booked.call_status === 'confirmed_press_1' || booked.status === 'confirmed' ? '✓' : '•';
      return `
        <button type="button" class="z-slot z-slot-booked spring-pop" style="animation-delay:${idx * 28}ms" data-open-appt="${booked.id}" title="${escapeHtml(booked.patient_name)} (${escapeHtml(booked.service_name)})">
          <div class="zs-time"><span>${slot.shortBn}</span><span>#${toBnDigits(booked.serial_no, 'bn')}</span></div>
          <div class="zs-sub">${check} ${escapeHtml(firstName)}</div>
        </button>`;
    }
    freeCount++;
    return `
      <button type="button" class="z-slot z-slot-free spring-pop" style="animation-delay:${idx * 28}ms" data-book-slot="${slot.value}" title="এই ফাঁকা সময়ে অ্যাপয়েন্টমেন্ট যোগ করুন">
        <div class="zs-time"><span>${slot.shortBn}</span><span style="color:#0091F2;">+</span></div>
        <div class="zs-sub">● ফাঁকা</div>
      </button>`;
  }).join('');

  $('zenFreeSlotsCount').textContent = `(${toBnDigits(freeCount, 'bn')})`;
  $('zenBookedSlotsCount').textContent = `(${toBnDigits(bookedCount, 'bn')})`;

  // Tap free slot -> open Add Appointment modal with that exact slot selected!
  $('homeSlotBoard').querySelectorAll('[data-book-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openApptEditModal(null, {
        date: focus,
        chamberId: activeCh,
        time: btn.dataset.bookSlot
      });
    });
  });

  // Tap booked slot -> open that patient's edit modal!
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
    wrap.innerHTML = `<div class="muted-sm" style="padding:1rem 0.4rem;text-align:center;margin:0;">কোনো অ্যাপয়েন্টমেন্ট নেই</div>`;
    return;
  }

  wrap.innerHTML = list
    .map((a, idx) => {
      const due = Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0));
      const isConfirmed = a.call_status === 'confirmed_press_1' || a.status === 'confirmed';
      const statusDot =
        a.call_status === 'confirmed_press_1'
          ? '<span class="z-pill z-pill-ok" title="কলে ১ চেপে কনফার্ম করেছেন">✓ ১</span>'
          : isConfirmed
            ? '<span class="z-pill z-pill-ok">✓</span>'
            : a.call_status === 'declined_press_2'
              ? '<span class="z-pill" style="background:#FEE2E2;color:#DC2626;">✕ ২</span>'
              : '';

      return `
        <div class="zen-p-row spring-pop ${isConfirmed ? 'is-confirmed' : ''}" style="animation-delay:${Math.min(idx, 8) * 32}ms">
          <div class="zen-p-left">
            <div class="zen-p-serial">#${toBnDigits(a.serial_no, 'bn')}</div>
            <div class="zen-p-info">
              <h4>
                <span>${escapeHtml(a.patient_name)}</span>
                ${statusDot}
              </h4>
              <div class="zen-p-meta">
                <span>🕔 ${escapeHtml(shortTimeSlot(a.appointment_time, 'bn'))}</span>
                ${state.apptFilter !== 'focus' ? `<span>📅 ${escapeHtml(a.appointment_date)}</span>` : ''}
                <span>🦷 ${escapeHtml(a.service_name)}</span>
                <span style="color:${due > 0 ? '#D97706' : '#059669'};font-weight:700;">
                  ${formatBdt(a.paid_amount, 'bn')}/${formatBdt(a.total_fee, 'bn')}
                </span>
                ${a.next_visit_date ? `<span style="color:#0055CC;font-weight:600;">🔁 ${escapeHtml(a.next_visit_date)}</span>` : ''}
              </div>
            </div>
          </div>

          <div class="zen-p-actions">
            <button type="button" class="z-act z-act-call" data-call-id="${a.id}" title="অটো রিমাইন্ডার কল">📞</button>
            <button type="button" class="z-act" data-sms-id="${a.id}" title="কনফার্মেশন SMS পাঠান">📩</button>
            <button type="button" class="z-act" data-clin-id="${a.id}" title="৩২ দাঁতের চার্ট ও প্রেসক্রিপশন">🦷</button>
            <button type="button" class="z-act" data-edit-id="${a.id}" title="এডিট ও পেমেন্ট">✎</button>
          </div>
        </div>`;
    })
    .join('');

  wrap.querySelectorAll('[data-call-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const appt = state.appointments.find((x) => x.id === btn.dataset.callId);
      if (appt) initiateIvrForAppointment(appt);
    });
  });

  wrap.querySelectorAll('[data-sms-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const appt = state.appointments.find((x) => x.id === btn.dataset.smsId);
      if (!appt) return;
      const res = await sendBookingSms({
        phone: appt.patient_phone,
        patientName: appt.patient_name,
        chamberId: appt.chamber_id,
        date: appt.appointment_date,
        time: appt.appointment_time,
        serialNo: appt.serial_no
      });
      if (res?.configured && res?.ok) {
        showToast(`📩 ${appt.patient_name}-এর মোবাইলে SMS পাঠানো হয়েছে!`);
      } else {
        // Fallback: open native phone SMS composer prefilled OR show ready message
        const body = encodeURIComponent(res?.message || '');
        if (/Android|iPhone|iPad/i.test(navigator.userAgent)) {
          window.location.href = `sms:${appt.patient_phone}?body=${body}`;
        } else {
          showToast('📩 SMS টেক্সট প্রস্তুত — সেটিংসে API Key বসালেই ১ ক্লিকে সরাসরি সিমে যাবে!');
        }
      }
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
  $('notesCountBadge').textContent = toBnDigits(state.doctorNotes.length, 'bn');

  const wrap = $('doctorNotesList');
  if (!filtered.length) {
    wrap.innerHTML = `<div class="muted-sm" style="margin:0;text-align:center;padding:0.8rem 0;">${q ? 'কোনো নোট মেলেনি' : 'ছোট নোট লিখে রাখুন'}</div>`;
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
          <button type="button" class="zn-btn" data-pin-note="${n.id}" title="পিন করুন">${n.pinned ? '📌' : '📍'}</button>
          <button type="button" class="zn-btn" data-del-note="${n.id}" title="মুছুন">✕</button>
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

/* ==================== DOCTOR ADD/EDIT MODAL WITH LIVE FREE/BOOKED SLOTS ==================== */
async function refreshModalBookedSlots() {
  const dt = $('edDate').value || todayIso();
  const ch = $('edChamber').value || 'islam-dental';
  const { data } = await sb.rpc('get_booked_slots', { p_date: dt, p_chamber_id: ch });
  const set = new Set(Array.isArray(data) ? data : []);
  // If editing an existing appointment on the same date/chamber, keep its own current slot selectable
  if ($('edApptId').value && state.editingOriginalSlot) {
    set.delete(state.editingOriginalSlot);
  }
  state.modalBookedSlots = set;
  renderModalSlotGrid();
}

function renderModalSlotGrid() {
  let cur = $('edTime').value || '17:30';
  if (state.modalBookedSlots.has(cur)) {
    const free = TIME_SLOTS.find((s) => !state.modalBookedSlots.has(s.value));
    cur = free ? free.value : cur;
    $('edTime').value = cur;
  }

  $('edTimeSlotGrid').innerHTML = TIME_SLOTS.map((s) => {
    const isBooked = state.modalBookedSlots.has(s.value);
    const isActive = !isBooked && s.value === cur;
    return `<button type="button" class="slot-chip ${isActive ? 'active' : ''} ${isBooked ? 'slot-booked' : ''}" data-ed-slot="${s.value}" ${isBooked ? 'disabled' : ''}>
      <span>${s.shortBn}</span>
      <small style="font-size:0.64rem;color:${isBooked ? '#DC2626' : isActive ? '#E0F2FE' : '#059669'};">${isBooked ? 'বুকড' : 'ফাঁকা'}</small>
    </button>`;
  }).join('');

  $('edTimeSlotGrid').querySelectorAll('[data-ed-slot]:not([disabled])').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('edTime').value = btn.dataset.edSlot;
      renderModalSlotGrid();
    });
  });
}

async function openApptEditModal(appt = null, preset = {}) {
  $('edServicesDatalist').innerHTML = state.services
    .map((s) => `<option value="${escapeHtml(s.title_bn)}"></option>`)
    .join('');

  if (appt) {
    $('apptModalTitle').textContent = `${appt.patient_name} (#${toBnDigits(appt.serial_no, 'bn')})`;
    $('edApptId').value = appt.id;
    $('edName').value = appt.patient_name || '';
    $('edPhone').value = appt.patient_phone || '';
    $('edAge').value = appt.patient_age || '';
    $('edChamber').value = appt.chamber_id || 'islam-dental';
    $('edDate').value = appt.appointment_date || todayIso();
    $('edTime').value = appt.appointment_time || '17:30';
    state.editingOriginalSlot = appt.appointment_time || '';
    $('edService').value = appt.service_name || '';
    $('edStatus').value = appt.status || 'confirmed';
    $('edTotalFee').value = Number(appt.total_fee || 0);
    $('edPaidAmount').value = Number(appt.paid_amount || 0);
    $('edNextDate').value = appt.next_visit_date || '';
    $('edNextNote').value = appt.next_visit_note || '';
    $('edNotes').value = appt.notes || '';
    $('edSendSmsCheck').checked = false;
    $('edDeleteBtn').classList.remove('hidden');
  } else {
    $('apptModalTitle').textContent = '+ নতুন অ্যাপয়েন্টমেন্ট';
    $('adminApptForm').reset();
    $('edApptId').value = '';
    $('edChamber').value = preset.chamberId || state.clinicState.active_chamber_id || 'islam-dental';
    $('edDate').value = preset.date || state.focusDate || todayIso();
    $('edTime').value = preset.time || '17:00';
    state.editingOriginalSlot = '';
    $('edService').value = state.services[0]?.title_bn || 'কনসালটেশন';
    $('edStatus').value = 'confirmed';
    $('edTotalFee').value = 500;
    $('edPaidAmount').value = 0;
    $('edSendSmsCheck').checked = true;
    $('edDeleteBtn').classList.add('hidden');
  }

  syncDueCalc();
  $('apptEditModal').classList.remove('hidden');
  await refreshModalBookedSlots();
}

function syncDueCalc() {
  const tot = Number($('edTotalFee').value || 0);
  const paid = Number($('edPaidAmount').value || 0);
  $('edDueDisplay').value = formatBdt(Math.max(0, tot - paid), 'bn');
}

/* ==================== WEEKLY / MONTHLY / YEARLY INCOME & EXPENSE GRAPH ==================== */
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

  const txs = state.transactions.filter((t) => inRange(t.tx_date));
  const income = txs.filter((t) => t.tx_type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
  const expense = txs.filter((t) => t.tx_type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
  const net = income - expense;
  const totalDue = state.appointments
    .filter((a) => a.status !== 'cancelled')
    .reduce((s, a) => s + Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0)), 0);

  $('financeKpiGrid').innerHTML = `
    <div class="zen-kpi kpi-inc"><small>আয় (+)</small><strong>${formatBdt(income, 'bn')}</strong></div>
    <div class="zen-kpi kpi-exp"><small>ব্যয় (−)</small><strong>${formatBdt(expense, 'bn')}</strong></div>
    <div class="zen-kpi kpi-net"><small>নিট উদ্বৃত্ত</small><strong>${formatBdt(net, 'bn')}</strong></div>
    <div class="zen-kpi kpi-due"><small>মোট বকেয়া</small><strong>${formatBdt(totalDue, 'bn')}</strong></div>
  `;

  // Build Chart Buckets for Weekly (7 days), Monthly (5 week-buckets), or Yearly (12 months)
  let buckets = [];
  if (period === 'weekly') {
    $('financeChartTitle').textContent = 'সাপ্তাহিক আয় ও ব্যয় (৭ দিন)';
    for (let i = 6; i >= 0; i--) {
      const iso = shiftIsoDate(today, -i);
      const inc = state.transactions
        .filter((t) => t.tx_date === iso && t.tx_type === 'income')
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      const exp = state.transactions
        .filter((t) => t.tx_date === iso && t.tx_type === 'expense')
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      buckets.push({ label: toBnDigits(iso.slice(5), 'bn'), inc, exp });
    }
  } else if (period === 'monthly') {
    $('financeChartTitle').textContent = `মাসিক আয় ও ব্যয় (${MONTHS_BN[Number(today.slice(5, 7)) - 1]})`;
    const ranges = [
      { label: '১–৭', min: 1, max: 7 },
      { label: '৮–১৪', min: 8, max: 14 },
      { label: '১৫–২১', min: 15, max: 21 },
      { label: '২২–২৮', min: 22, max: 28 },
      { label: '২৯–৩১', min: 29, max: 31 }
    ];
    buckets = ranges.map((r) => {
      const sub = state.transactions.filter((t) => {
        if (!t.tx_date?.startsWith(curMonth)) return false;
        const day = Number(t.tx_date.slice(8, 10));
        return day >= r.min && day <= r.max;
      });
      return {
        label: r.label,
        inc: sub.filter((t) => t.tx_type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0),
        exp: sub.filter((t) => t.tx_type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0)
      };
    });
  } else {
    $('financeChartTitle').textContent = `বাৎসরিক আয় ও ব্যয় (${toBnDigits(curYear, 'bn')})`;
    buckets = MONTHS_BN.map((mName, idx) => {
      const prefix = `${curYear}-${String(idx + 1).padStart(2, '0')}`;
      const sub = state.transactions.filter((t) => t.tx_date?.startsWith(prefix));
      return {
        label: mName,
        inc: sub.filter((t) => t.tx_type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0),
        exp: sub.filter((t) => t.tx_type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0)
      };
    });
  }

  const maxVal = Math.max(1000, ...buckets.flatMap((b) => [b.inc, b.exp]));
  const W = 680;
  const H = 240;
  const baseY = 198;
  const chartH = 156;
  const stepX = (W - 70) / buckets.length;
  const barW = Math.min(20, Math.max(10, stepX * 0.26));

  const ptsInc = buckets.map((b, i) => ({
    x: Math.round(46 + i * stepX + stepX * 0.35),
    y: Math.round(baseY - (b.inc / maxVal) * chartH)
  }));
  const smoothLine = ptsInc
    .map((p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `L ${p.x} ${p.y}`))
    .join(' ');
  const areaPath = `${smoothLine} L ${ptsInc[ptsInc.length - 1].x} ${baseY} L ${ptsInc[0].x} ${baseY} Z`;

  $('financeChartBox').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="incAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0091F2" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#0091F2" stop-opacity="0.0"/>
        </linearGradient>
        <linearGradient id="incBarGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#24A8FF"/>
          <stop offset="100%" stop-color="#0062D6"/>
        </linearGradient>
        <linearGradient id="expBarGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FB7185"/>
          <stop offset="100%" stop-color="#E11D48"/>
        </linearGradient>
      </defs>
      ${[0.25, 0.5, 0.75, 1]
        .map((r) => {
          const y = Math.round(baseY - chartH * r);
          return `<line x1="34" y1="${y}" x2="${W - 20}" y2="${y}" stroke="#E6EEF8" stroke-dasharray="4 4"/>`;
        })
        .join('')}
      <line x1="34" y1="${baseY}" x2="${W - 20}" y2="${baseY}" stroke="#CFDDF2" stroke-width="1.5"/>
      <path d="${areaPath}" fill="url(#incAreaGrad)"/>
      <path d="${smoothLine}" fill="none" stroke="#0091F2" stroke-width="2.2" stroke-linecap="round" opacity="0.65"/>
      ${buckets
        .map((b, i) => {
          const cx = Math.round(46 + i * stepX + stepX * 0.35);
          const incH = Math.max(3, Math.round((b.inc / maxVal) * chartH));
          const expH = Math.max(3, Math.round((b.exp / maxVal) * chartH));
          return `
            <g>
              <title>${b.label} — আয়: ${formatBdt(b.inc, 'bn')} | ব্যয়: ${formatBdt(b.exp, 'bn')}</title>
              <rect class="chart-bar-anim" style="animation-delay:${i * 35}ms" x="${cx - barW - 2}" y="${baseY - incH}" width="${barW}" height="${incH}" rx="5" fill="url(#incBarGrad)"/>
              <rect class="chart-bar-anim" style="animation-delay:${i * 35 + 25}ms" x="${cx + 2}" y="${baseY - expH}" width="${barW}" height="${expH}" rx="5" fill="url(#expBarGrad)"/>
              <text x="${cx}" y="${baseY + 20}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#5C6479">${b.label}</text>
            </g>`;
        })
        .join('')}
    </svg>`;

  if (!$('txDate').value) $('txDate').value = today;

  $('transactionsTableWrap').innerHTML = `
    <table class="clean-table">
      <thead>
        <tr><th>তারিখ</th><th>ধরন</th><th>খাত</th><th>পরিমাণ</th><th></th></tr>
      </thead>
      <tbody>
        ${txs
          .slice(0, 40)
          .map(
            (t) => `
          <tr>
            <td>${escapeHtml(t.tx_date)}</td>
            <td><span class="z-pill ${t.tx_type === 'income' ? 'z-pill-ok' : ''}" style="${t.tx_type === 'expense' ? 'background:#FEE2E2;color:#DC2626;' : ''}">${t.tx_type === 'income' ? '+' : '−'}</span></td>
            <td><b>${escapeHtml(t.category)}</b> ${t.note || t.patient_name ? `<small style="color:#5C6479;">(${escapeHtml([t.patient_name, t.note].filter(Boolean).join(' • '))})</small>` : ''}</td>
            <td style="font-weight:700;color:${t.tx_type === 'income' ? '#0055CC' : '#DC2626'};">${formatBdt(t.amount, 'bn')}</td>
            <td><button type="button" class="zn-btn" data-del-tx="${t.id}">✕</button></td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>`;

  $('transactionsTableWrap').querySelectorAll('[data-del-tx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sb.rpc('admin_delete_transaction', { p_pass: state.adminPass, p_id: btn.dataset.delTx });
      await loadAdminDashboard(true);
      showToast('মুছে ফেলা হয়েছে');
    });
  });
}

/* ==================== SETTINGS TAB: SMS, IVR, PRICING & ARCHIVE ==================== */
function renderAdminSettings() {
  const cs = state.clinicState;
  $('smsProvider').value = state.smsConfig.provider || 'bulksmsbd';
  $('smsSenderId').value = state.smsConfig.senderId || '';
  $('smsStatusPill').textContent =
    state.smsConfig.apiKey || SMS_PRESET.apiKey ? '✓ সক্রিয় (Live SMS)' : 'প্রস্তুত (API Key বাকি)';

  $('quickAutoCallToggle').checked = Boolean(cs.auto_call_enabled);
  $('ivrEnabledSelect').value = String(Boolean(cs.auto_call_enabled));
  $('ivrLeadMinutes').value = String(cs.call_lead_minutes || 120);
  $('ivrScriptTextarea').value = cs.ivr_script_bn || '';

  $('twSid').value = state.twilio.sid || '';
  $('twFrom').value = state.twilio.from || '';
  $('twWebhook').value = state.twilio.webhook_base || window.location.origin;
  $('twilioSavedBadge').textContent = state.twilio.configured ? '✓ Twilio সংযুক্ত' : 'সিমুলেটর সক্রিয়';

  $('adminNoticeBn').value = cs.notice_bn || '';
  $('adminNoticeEn').value = cs.notice_en || '';

  $('adminServicesList').innerHTML = state.services
    .map(
      (s) => `
      <div class="admin-sv-item">
        <div>
          <strong>${escapeHtml(s.title_bn)}</strong>
          <span style="color:#0055CC;font-weight:700;margin-left:0.4rem;">${formatBdt(s.price_min, 'bn')}</span>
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
      $('svTitleBn').value = sv.title_bn;
      $('svTitleEn').value = sv.title_en;
      $('svCategory').value = sv.category;
      $('svPriceMin').value = sv.price_min;
      $('svPriceMax').value = sv.price_max || '';
      $('svDescBn').value = sv.desc_bn || '';
    });
  });

  $('adminServicesList').querySelectorAll('[data-del-sv]').forEach((b) => {
    b.addEventListener('click', async () => {
      await sb.rpc('admin_delete_service', { p_pass: state.adminPass, p_id: b.dataset.delSv });
      await loadAdminDashboard(true);
      await loadPublicData();
      showToast('মুছে ফেলা হয়েছে');
    });
  });

  // Date archive quick chips (clicking jumps back to Home on that date!)
  $('adminDateSummaryChips').innerHTML = state.dateSummary
    .map(
      (ds) => `
      <button type="button" class="date-chip-btn" data-jump-date="${ds.appointment_date}">
        <strong>${escapeHtml(ds.appointment_date)}</strong>
        <span>${toBnDigits(ds.total_count, 'bn')} জন</span>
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

/* ==================== IVR CALL SIMULATOR & 32-TEETH CHART ==================== */
function initiateIvrForAppointment(appt) {
  triggerPatientCall({
    appointment: { ...appt, useRealTwilio: appt.useRealTwilio ?? state.twilio.configured },
    clinicState: state.clinicState,
    adminPass: state.adminPass,
    onStatusChange: (msg) => {
      showToast(msg);
      loadAdminDashboard(true);
    },
    openSimulator: openPhoneSimulatorModal
  });
}

function openPhoneSimulatorModal(appt) {
  state.activeSimAppt = appt;
  $('simPatientTarget').textContent = `${appt.patient_name} (${appt.patient_phone}) • ${formatTimeSlot(appt.appointment_time, 'bn')}`;
  $('simCallTimer').textContent = 'কল যাচ্ছে...';
  $('simCallBadge').textContent = 'অটো রিমাইন্ডার কল';
  $('simTranscriptBox').textContent = '“রিসিভ করুন” চেপে ১ বা ২ চাপুন।';
  $('simRingStage').classList.remove('hidden');
  $('simKeypadStage').classList.add('hidden');
  $('simVoiceWave').classList.remove('speaking');
  $('ivrSimulatorModal').classList.remove('hidden');
  startRingtone();
}

function playPromptForActiveCall() {
  const appt = state.activeSimAppt;
  if (!appt) return;
  const baseScript =
    state.clinicState.ivr_script_bn ||
    'আসসালামু আলাইকুম। ডাঃ মোঃ মফিজুল ইসলাম রাসেলের চেম্বার থেকে বলছি। আজ আপনার একটি অ্যাপয়েন্টমেন্ট রয়েছে। আসতে পারলে ১ চাপুন, না পারলে ২ চাপুন।';
  const fullSpeech = `${appt.patient_name}, ${baseScript} আপনার সময় ${formatTimeSlot(appt.appointment_time, 'bn')}।`;
  $('simTranscriptBox').textContent = `🔊 “${fullSpeech}”`;
  $('simVoiceWave').classList.add('speaking');
  speakBangla(fullSpeech, () => $('simVoiceWave').classList.remove('speaking'));
}

async function handleSimulatorDigit(digit) {
  const appt = state.activeSimAppt;
  if (!appt) return;
  playDtmf(digit);
  stopSpeech();

  if (digit === '0') return playPromptForActiveCall();
  if (digit === '1' || digit === '2') {
    await sb.rpc('record_ivr_response', { p_appointment_id: appt.id, p_digit: digit });
    const confirmSpeech =
      digit === '1'
        ? 'ধন্যবাদ! আপনার উপস্থিতি কনফার্ম করা হয়েছে।'
        : 'ধন্যবাদ। আপনার রিশিডিউল নোট করা হয়েছে।';
    $('simTranscriptBox').textContent = `✓ ${confirmSpeech}`;
    $('simCallBadge').textContent = digit === '1' ? '✓ আসবো' : '✕ রিশিডিউল';
    $('simVoiceWave').classList.add('speaking');
    speakBangla(confirmSpeech, () => $('simVoiceWave').classList.remove('speaking'));

    await loadAdminDashboard(true);
    showToast(digit === '1' ? `${appt.patient_name} ১ চেপে কনফার্ম করেছেন!` : 'রিশিডিউল মার্ক হয়েছে');
    setTimeout(() => {
      closePhoneSimulator();
      if (state.batchCallQueue.length) initiateIvrForAppointment(state.batchCallQueue.shift());
    }, 2200);
  }
}

function closePhoneSimulator() {
  stopRingtone();
  stopSpeech();
  $('ivrSimulatorModal').classList.add('hidden');
  state.activeSimAppt = null;
}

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
        <span>${info.bn}</span>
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
  const shortMap = {
    healthy: '•',
    caries: 'ক্ষয়',
    rct: 'RCT',
    crown: 'ক্যাপ',
    filling: 'ফিলিং',
    extraction: 'তোলা',
    missing: 'নেই'
  };
  const buildRow = (nums) =>
    nums
      .map((n) => {
        const entry = state.workingToothChart[String(n)] || { status: 'healthy' };
        const st = TOOTH_STATES[entry.status] || TOOTH_STATES.healthy;
        return `
          <button type="button" class="tooth-cell" data-tooth="${n}" style="background:${st.color};border-color:${st.stroke};">
            <strong>${n}</strong>
            <small>${shortMap[entry.status] || '•'}</small>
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
  const ch = state.chambers.find((c) => c.id === appt.chamber_id) || state.chambers[0];
  const rx = appt.prescription || {};
  const due = Math.max(0, Number(appt.total_fee || 0) - Number(appt.paid_amount || 0));
  const teethSummary = Object.entries(appt.tooth_chart || {})
    .map(([num, v]) => `#${num}: ${(TOOTH_STATES[v.status] || {}).bn || v.status}`)
    .join(', ');

  return `
    <div class="rx-pad-head">
      <div>
        <h2 style="margin:0;color:#0055CC;">ডাঃ মোঃ মফিজুল ইসলাম (রাসেল)</h2>
        <div style="font-size:12.5px;">বিডিএস (ঢাকা ডেন্টাল কলেজ) • বিসিএস (স্বাস্থ্য), ডেন্টাল সার্জন</div>
        <div style="font-size:12.5px;">এম.এস রেসিডেন্ট, প্রস্থডোনটিক্স (অন কোর্স) — বিএসএমএমইউ, ঢাকা</div>
      </div>
      <div style="text-align:right;font-size:12.5px;">
        <strong style="font-size:15px;color:#0055CC;">${escapeHtml(ch?.name_bn || 'ইসলাম ডেন্টাল পয়েন্ট')}</strong>
        <div>${escapeHtml(ch?.address_bn || '')}</div>
        <div>মোবাইল: ০১৭৮৪-৬৭৬৩০৭</div>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;border-bottom:1px solid #ccc;padding-bottom:8px;margin-bottom:12px;font-size:13px;">
      <span><b>রোগী:</b> ${escapeHtml(appt.patient_name)}</span>
      <span><b>বয়স:</b> ${appt.patient_age ? toBnDigits(appt.patient_age, 'bn') : '—'}</span>
      <span><b>সিরিয়াল:</b> #${toBnDigits(appt.serial_no, 'bn')}</span>
      <span><b>তারিখ:</b> ${escapeHtml(appt.appointment_date)}</span>
    </div>
    <div class="rx-pad-body">
      <div class="rx-left">
        <p><b>C/C:</b><br/>${escapeHtml(rx.complaints || '—')}</p>
        <p><b>Diagnosis:</b><br/>${escapeHtml(rx.diagnosis || '—')}</p>
        <p><b>Teeth:</b><br/>${escapeHtml(teethSummary || 'Normal')}</p>
        <div style="margin-top:24px;padding:10px;border:1px solid #0055CC;border-radius:8px;">
          <b>মানি রিসিট</b><br/>
          চিকিৎসা: ${escapeHtml(appt.service_name)}<br/>
          মোট বিল: ${formatBdt(appt.total_fee, 'bn')}<br/>
          জমা: ${formatBdt(appt.paid_amount, 'bn')}<br/>
          <b>বাকি: ${formatBdt(due, 'bn')}</b>
        </div>
        ${appt.next_visit_date ? `<p style="margin-top:14px;"><b>পরবর্তী ভিজিট:</b><br/>${escapeHtml(appt.next_visit_date)} (${escapeHtml(appt.next_visit_note || '')})</p>` : ''}
      </div>
      <div class="rx-right">
        <h3 style="margin:0 0 10px;font-size:22px;">Rx</h3>
        <ol style="line-height:1.9;padding-left:18px;">
          ${(rx.medicines || []).map((m) => `<li><b>${escapeHtml(m.name)}</b> — ${escapeHtml(m.dose)} ${m.duration ? `(${escapeHtml(m.duration)})` : ''}</li>`).join('')}
        </ol>
        ${rx.advice ? `<p style="margin-top:28px;"><b>পরামর্শ:</b> ${escapeHtml(rx.advice)}</p>` : ''}
      </div>
    </div>`;
}

/* ==================== EVENT BINDINGS ==================== */
function bindEvents() {
  $('langSwitchBtn').addEventListener('click', () => {
    state.lang = state.lang === 'bn' ? 'en' : 'bn';
    applyLanguage();
  });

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

  $('bkDate').addEventListener('change', () => {
    loadBookedSlots();
  });
  $('publicBookingForm').addEventListener('submit', handlePublicBooking);
  $('patientLookupForm').addEventListener('submit', handlePatientLookup);

  $('viewCardModalBtn').addEventListener('click', () => $('visitingCardModal').classList.remove('hidden'));
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => $(btn.dataset.close).classList.add('hidden'));
  });

  // Open Doctor App
  const triggerAdmin = async () => {
    if (state.isAdminUnlocked) return showAdminScreen(true);
    if (state.adminPass) {
      const ok = await attemptAdminLogin(state.adminPass, true);
      if (ok) return;
    }
    $('adminLoginModal').classList.remove('hidden');
    $('adminPassInput').focus();
  };
  $('openAdminBtn').addEventListener('click', triggerAdmin);
  $('footerAdminBtn').addEventListener('click', triggerAdmin);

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
    showToast('লগআউট সম্পন্ন');
  });

  $('adminInstallPwaBtn').addEventListener('click', async () => {
    unlockAdminPwa();
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        showToast('ডক্টর অ্যাপ ইনস্টল হচ্ছে!');
        state.deferredInstallPrompt = null;
      }
    } else if (window.matchMedia('(display-mode: standalone)').matches) {
      showToast('আপনি ডক্টর অ্যাপেই আছেন!');
    } else {
      showToast('ব্রাউজার মেনু (⋮ বা Share) থেকে "Install App / Add to Home Screen" চাপুন!');
    }
  });

  // Zen Nav Tabs
  document.querySelectorAll('.zen-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchZenTab(tab.dataset.atab));
  });

  // Zen Date & Clinic State Controls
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
  $('quickAutoCallToggle').addEventListener('change', (e) =>
    pushClinicState({ auto_call_enabled: e.target.checked })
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

  // Zen Filter Chips & Patient Search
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

  // Searchable Quick Notes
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

  // Add / Edit Appointment Modal + Slot Refresh + Auto SMS
  $('newApptModalBtn').addEventListener('click', () => openApptEditModal(null));
  $('edDate').addEventListener('change', refreshModalBookedSlots);
  $('edTotalFee').addEventListener('input', syncDueCalc);
  $('edPaidAmount').addEventListener('input', syncDueCalc);

  $('adminApptForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const isNew = !$('edApptId').value;
    const shouldSms = $('edSendSmsCheck').checked;
    const payload = {
      id: $('edApptId').value || null,
      patient_name: $('edName').value.trim(),
      patient_phone: $('edPhone').value.trim(),
      patient_age: $('edAge').value || null,
      chamber_id: $('edChamber').value,
      appointment_date: $('edDate').value,
      appointment_time: $('edTime').value,
      service_name: $('edService').value.trim(),
      status: $('edStatus').value,
      total_fee: $('edTotalFee').value || 0,
      paid_amount: $('edPaidAmount').value || 0,
      next_visit_date: $('edNextDate').value || null,
      next_visit_note: $('edNextNote').value.trim(),
      notes: $('edNotes').value.trim()
    };

    const { data, error } = await sb.rpc('admin_upsert_appointment', {
      p_pass: state.adminPass,
      p_data: payload
    });
    if (error) {
      showToast('এই সময়টি ইতিমধ্যে বুকড আছে, অন্য সময় নিন।');
      await refreshModalBookedSlots();
      return;
    }

    $('apptEditModal').classList.add('hidden');
    state.focusDate = payload.appointment_date;

    if (shouldSms && payload.patient_phone) {
      const smsRes = await sendBookingSms({
        phone: payload.patient_phone,
        patientName: payload.patient_name,
        chamberId: payload.chamber_id,
        date: payload.appointment_date,
        time: payload.appointment_time,
        serialNo: data?.serial_no || 1
      });
      showToast(
        smsRes?.configured
          ? '✓ সেভ হয়েছে এবং রোগীর মোবাইলে SMS পাঠানো হয়েছে!'
          : isNew
            ? '✓ নতুন অ্যাপয়েন্টমেন্ট সেভ হয়েছে (SMS রেডি)!'
            : '✓ তথ্য আপডেট হয়েছে!'
      );
    } else {
      showToast('✓ সংরক্ষিত হয়েছে!');
    }

    await loadAdminDashboard(true);
    await loadPublicData();
  });

  $('edDeleteBtn').addEventListener('click', async () => {
    const id = $('edApptId').value;
    if (!id) return;
    await sb.rpc('admin_delete_appointment', { p_pass: state.adminPass, p_id: id });
    $('apptEditModal').classList.add('hidden');
    await loadAdminDashboard(true);
    await loadPublicData();
    showToast('মুছে ফেলা হয়েছে');
  });

  // Finance Period & Collapsible Add Form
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
    showToast('হিসাব যুক্ত হয়েছে!');
  });

  // SMS Settings Form
  $('smsConfigForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.smsConfig.provider = $('smsProvider').value;
    state.smsConfig.senderId = $('smsSenderId').value.trim();
    if ($('smsApiKey').value.trim()) {
      state.smsConfig.apiKey = $('smsApiKey').value.trim();
      $('smsApiKey').value = '';
    }
    await persistNotesAndSmsToCloud();
    renderAdminSettings();
    showToast('📩 SMS সেটিংস সংরক্ষিত হয়েছে!');
  });

  $('testSmsBtn').addEventListener('click', async () => {
    const res = await sendBookingSms({
      phone: DOCTOR.phoneRaw,
      patientName: 'টেস্ট রোগী',
      chamberId: state.clinicState.active_chamber_id,
      date: todayIso(),
      time: '17:30',
      serialNo: 1
    });
    showToast(res?.configured ? '📩 টেস্ট SMS পাঠানো হয়েছে!' : `প্রিভিউ: ${res?.message || ''}`);
  });

  // IVR & Twilio Settings
  $('ivrSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await pushClinicState({
      auto_call_enabled: $('ivrEnabledSelect').value === 'true',
      call_lead_minutes: Number($('ivrLeadMinutes').value || 120),
      ivr_script_bn: $('ivrScriptTextarea').value.trim()
    });
    showToast('কল সেটিংস সেভ হয়েছে!');
  });

  $('batchCallTodayBtn').addEventListener('click', () => {
    const today = todayIso();
    const pendingToday = state.appointments.filter(
      (a) => a.appointment_date === today && a.call_status !== 'confirmed_press_1'
    );
    if (!pendingToday.length) return showToast('আজকের কোনো পেন্ডিং কল নেই!');
    state.batchCallQueue = pendingToday.slice(1);
    initiateIvrForAppointment(pendingToday[0]);
  });

  $('twilioConfigForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await sb.rpc('admin_save_twilio', {
      p_pass: state.adminPass,
      p_sid: $('twSid').value.trim(),
      p_token: $('twToken').value.trim(),
      p_from: $('twFrom').value.trim(),
      p_webhook: $('twWebhook').value.trim()
    });
    $('twToken').value = '';
    await loadAdminDashboard(true);
    showToast('Twilio সেভ হয়েছে!');
  });

  // Phone Call Simulator
  $('simAnswerBtn').addEventListener('click', () => {
    stopRingtone();
    $('simCallTimer').textContent = 'সংযুক্ত • 00:01';
    $('simRingStage').classList.add('hidden');
    $('simKeypadStage').classList.remove('hidden');
    playPromptForActiveCall();
  });
  $('simDeclineBtn').addEventListener('click', async () => {
    if (state.activeSimAppt) {
      await sb.rpc('record_ivr_response', { p_appointment_id: state.activeSimAppt.id, p_digit: 'no_answer' });
      await loadAdminDashboard(true);
    }
    closePhoneSimulator();
  });
  $('simHangupBtn').addEventListener('click', closePhoneSimulator);
  document.querySelectorAll('.dtmf-key').forEach((k) => {
    k.addEventListener('click', () => handleSimulatorDigit(k.dataset.digit));
  });
  window.addEventListener('keydown', (e) => {
    if (!$('ivrSimulatorModal').classList.contains('hidden') && !$('simKeypadStage').classList.contains('hidden')) {
      if (['1', '2', '0'].includes(e.key)) handleSimulatorDigit(e.key);
    }
  });

  // Clinical Chart & Prescription
  $('prescriptionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveClinicalRecord();
    $('clinicalModal').classList.add('hidden');
    showToast('চার্ট ও প্রেসক্রিপশন সেভ হয়েছে!');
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
      `🦷 *ডাঃ মোঃ মফিজুল ইসলাম (রাসেল)*\nরোগী: ${updated.patient_name}\n\n*Rx:*\n${medsList || '—'}\n\nপরামর্শ: ${rx.advice || '—'}\nমোট: ৳${updated.total_fee} | জমা: ৳${updated.paid_amount} | বাকি: ৳${due}`
    );
    const digits = String(updated.patient_phone || '').replace(/\D/g, '');
    window.open(`https://wa.me/${digits.startsWith('88') ? digits : '88' + digits}?text=${msg}`, '_blank');
  });

  // Services & Notice
  $('adminServiceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await sb.rpc('admin_save_service', {
      p_pass: state.adminPass,
      p_data: {
        id: $('svId').value || null,
        title_bn: $('svTitleBn').value.trim(),
        title_en: $('svTitleEn').value.trim(),
        category: $('svCategory').value,
        price_min: $('svPriceMin').value,
        price_max: $('svPriceMax').value || null,
        desc_bn: $('svDescBn').value.trim()
      }
    });
    $('adminServiceForm').reset();
    $('svId').value = '';
    await loadAdminDashboard(true);
    await loadPublicData();
    showToast('প্রাইসিং সেভ হয়েছে!');
  });
  $('svResetBtn').addEventListener('click', () => {
    $('adminServiceForm').reset();
    $('svId').value = '';
  });
  $('noticeUpdateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await pushClinicState({
      notice_bn: $('adminNoticeBn').value.trim(),
      notice_en: $('adminNoticeEn').value.trim()
    });
    await loadPublicData();
    showToast('নোটিশ আপডেট হয়েছে!');
  });
}

function animateCountUp(el) {
  if (el.dataset.counted === '1') return;
  el.dataset.counted = '1';
  const target = Number(el.dataset.countup || 0);
  const suffix = el.dataset.suffix || '';
  const start = performance.now();
  const dur = 1350;

  const tick = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - p, 4);
    const val = Math.round(target * eased);
    const formatted = val.toLocaleString('en-IN') + suffix;
    el.textContent = state.lang === 'bn' ? toBnDigits(formatted, 'bn') : formatted;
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
      <span class="tc-tag">★ ৫.০ • ${escapeHtml(r.tag)}</span>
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

      let tx = 0;
      let sc = 1;
      let op = 1;
      let bl = 0;
      let z = 30;
      if (Math.abs(diff) === 1) {
        tx = diff * step1;
        sc = 0.85;
        op = 0.56;
        bl = 2;
        z = 20;
      } else if (Math.abs(diff) >= 2) {
        tx = Math.sign(diff) * step2;
        sc = 0.72;
        op = 0.26;
        bl = 3.6;
        z = 10;
      }
      card.style.transform = `translate3d(${tx}px, 0, 0) scale(${sc})`;
      card.style.opacity = String(op);
      card.style.filter = bl ? `blur(${bl}px)` : 'none';
      card.style.zIndex = String(z);
    });

    dotsWrap.querySelectorAll('.tc-dot').forEach((d, i) => {
      d.classList.toggle('active', i === activeReviewIdx);
    });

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

  stage.querySelectorAll('.tc-card').forEach((c) => {
    c.addEventListener('click', () => go(Number(c.dataset.ridx)));
  });
  dotsWrap.querySelectorAll('.tc-dot').forEach((d) => {
    d.addEventListener('click', () => go(Number(d.dataset.rdot)));
  });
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
      lLeft.style.transform = `translate3d(${Math.round(-progress * 150)}px, 0, 0)`;
      lRight.style.transform = `translate3d(${Math.round(progress * 150)}px, 0, 0)`;
      lCenter.style.transform = `translate3d(0, ${Math.round(progress * -16)}px, 0) scale(${(1 + Math.abs(progress) * 0.03).toFixed(3)})`;
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Subtle interactive 3D cursor tilt on Doctor Portrait Frame
  const stage = $('heroTiltStage');
  const frame = stage?.querySelector('.portrait-frame');
  if (stage && frame && window.matchMedia('(pointer: fine)').matches) {
    stage.addEventListener('mousemove', (e) => {
      const r = stage.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5;
      const ny = (e.clientY - r.top) / r.height - 0.5;
      frame.style.transform = `rotateY(${(nx * 9).toFixed(2)}deg) rotateX(${(-ny * 8).toFixed(2)}deg)`;
    });
    stage.addEventListener('mouseleave', () => {
      frame.style.transform = 'rotateY(0deg) rotateX(0deg)';
    });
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

function dismissPreloader(immediate = false) {
  const pre = $('d1Preloader');
  if (!pre) return;
  setTimeout(() => pre.classList.add('is-done'), immediate ? 0 : 720);
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const isAdminBoot = params.get('mode') === 'admin';
  dismissPreloader(isAdminBoot);

  renderBeforeAfter();
  setupReviewCarousel();
  setupParallaxAndTilt();
  bindEvents();
  setupScrollAnimations();
  await loadPublicData();
  setupRealtime();

  if (isAdminBoot) {
    if (state.adminPass) await attemptAdminLogin(state.adminPass, true);
    else $('adminLoginModal').classList.remove('hidden');
  }
}

init();
