import {
  sb,
  DOCTOR,
  TIME_SLOTS,
  TEETH_UPPER,
  TEETH_LOWER,
  TOOTH_STATES,
  I18N,
  toBnDigits,
  formatBdt,
  formatTimeSlot
} from './data.js';
import {
  playDtmf,
  startRingtone,
  stopRingtone,
  speakBangla,
  stopSpeech,
  triggerPatientCall
} from './ivr.js';

const todayIso = () => {
  const d = new Date();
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
  // Admin state
  adminPass: localStorage.getItem('dr_rasel_admin_pass') || '',
  isAdminUnlocked: false,
  appointments: [],
  transactions: [],
  dateSummary: [],
  selectedAdminDate: '',
  twilio: { sid: '', from: '', webhook_base: '', configured: false },
  apptFilter: 'today',
  financePeriod: 'monthly',
  searchQuery: '',
  // Clinical modal state
  activeClinicalAppt: null,
  selectedBrush: 'crown',
  workingToothChart: {},
  // IVR simulator & batch queue
  activeSimAppt: null,
  batchCallQueue: [],
  autoCalledIds: new Set(),
  // Admin-only PWA prompt
  deferredInstallPrompt: null
};

const $ = (id) => document.getElementById(id);

// Suppress PWA install prompt for ordinary public visitors!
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

/* ==================== ADMIN-ONLY PWA ACTIVATION ==================== */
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

/* ==================== BEFORE / AFTER DENTAL SVG ARTWORK ==================== */
function buildSmileSvg(mode, isAfter) {
  const bg = isAfter ? '#0E4436' : '#262320';
  const lipOuter = '#B66368';
  const gum = isAfter ? '#E58D92' : '#C96D70';
  const toothFill = isAfter ? '#FCFBF7' : mode === 'whitening' ? '#E4CE9B' : '#EFE7D2';
  const calculus = !isAfter && mode === 'whitening';
  const brokenCrown = !isAfter && mode === 'crown';

  return `<svg viewBox="0 0 640 360" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
    <defs>
      <radialGradient id="glow_${mode}_${isAfter}" cx="50%" cy="50%" r="60%">
        <stop offset="0%" stop-color="${isAfter ? '#1B6B56' : '#3B3530'}"/>
        <stop offset="100%" stop-color="${bg}"/>
      </radialGradient>
      <linearGradient id="enamel_${isAfter}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${toothFill}"/>
        <stop offset="100%" stop-color="${isAfter ? '#EAE6DC' : '#D2BE8E'}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#glow_${mode}_${isAfter})"/>
    <!-- Soft studio smile frame -->
    <path d="M90 178 Q320 68 550 178 Q320 305 90 178 Z" fill="#3B1518" stroke="${lipOuter}" stroke-width="16" stroke-linejoin="round"/>
    <!-- Upper Gingiva -->
    <path d="M118 172 Q320 96 522 172 Q320 155 118 172 Z" fill="${gum}"/>
    <!-- Upper Anterior & Premolar Arch -->
    <g stroke="${isAfter ? '#D6D1C4' : '#A99260'}" stroke-width="1.6">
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
        ? `<circle cx="305" cy="154" r="3" fill="#fff" opacity="0.9"/><path d="M298 145 L312 145 M305 138 L305 152" stroke="#fff" stroke-width="1.8" opacity="0.85"/>`
        : ''
    }
    <!-- Lower Teeth Hint -->
    <g opacity="0.88" fill="${isAfter ? '#F3F0E8' : '#D9C799'}">
      <rect x="206" y="212" width="34" height="34" rx="9"/>
      <rect x="242" y="215" width="36" height="36" rx="9"/>
      <rect x="280" y="216" width="38" height="36" rx="9"/>
      <rect x="320" y="216" width="38" height="36" rx="9"/>
      <rect x="360" y="215" width="36" height="36" rx="9"/>
      <rect x="398" y="212" width="34" height="34" rx="9"/>
    </g>
    <!-- Lip Outline -->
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
      <h3>প্রাকৃতিক রঙের জিরকোনিয়া সিরামিক ক্রাউন (Prosthodontics)</h3>
      <p>ভাঙা, ফাঁকা বা রুট ক্যানেল করা দুর্বল দাঁতে বিএসএমএমইউ মানের নিখুঁত কালার-ম্যাচড জিরকোনিয়া ক্যাপ বসানোর পর স্বাভাবিক হাসির পূর্ণতা।</p>
      <a href="#booking" class="btn-bronze">স্মাইল কনসালটেশন বুক করুন →</a>`;
  } else {
    desc.innerHTML = `
      <h3>আল্ট্রাসনিক স্কেলিং, পলিশিং ও লেজার হোয়াইটেনিং</h3>
      <p>দাঁতের গোড়ায় জমে থাকা পাথর (Calculus), লালচে মাড়ি ও দীর্ঘদিনের দাগ দূর করে মাত্র এক ভিজিটেই সুস্থ মাড়ি ও উজ্জ্বল হাসি।</p>
      <a href="#booking" class="btn-bronze">স্কেলিং অ্যাপয়েন্টমেন্ট নিন →</a>`;
  }
}

/* ==================== LANGUAGE & PUBLIC RENDERING ==================== */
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
  $('heroBio').textContent = doc.bio;
  $('heroDegreeList').innerHTML = doc.degrees.map((d) => `<li>${escapeHtml(d)}</li>`).join('');

  renderLiveStatus();
  renderServices();
  renderChambers();
  renderBookingSelectors();
}

function renderLiveStatus() {
  const lang = state.lang;
  const cs = state.clinicState;
  const activeCh =
    state.chambers.find((c) => c.id === cs.active_chamber_id) || state.chambers[0];
  const chName = activeCh ? (lang === 'bn' ? activeCh.name_bn : activeCh.name_en) : '';

  const statusMap = {
    open: { bn: 'চেম্বার খোলা আছে', en: 'Chamber Open Now', cls: 'live-pill' },
    break: { bn: 'সাময়িক বিরতি চলছে', en: 'Short Break', cls: 'badge badge-pending' },
    closed: { bn: 'চেম্বার এখন বন্ধ', en: 'Currently Closed', cls: 'badge badge-declined' }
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

  $('publicDoctorNotice').textContent = lang === 'bn' ? cs.notice_bn : cs.notice_en;
  $('ribbonStatusText').textContent =
    lang === 'bn'
      ? `${st.bn} • ${chName} • এখন চলছে সিরিয়াল #${toBnDigits(cs.current_serial, 'bn')}`
      : `${st.en} • ${chName} • Serving Serial #${cs.current_serial}`;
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
          ? `~${toBnDigits(s.duration_mins || 30, 'bn')} মিনিট`
          : `~${s.duration_mins || 30} mins`;

      return `
        <article class="service-card">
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
            <button type="button" class="btn-outline btn-sm book-service-trigger" data-sv-id="${s.id}">
              ${escapeHtml(I18N[lang].bookThisBtn)} →
            </button>
          </div>
        </article>`;
    })
    .join('');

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
  if (!state.chambers.length) return;

  wrap.innerHTML = state.chambers
    .map((c, idx) => {
      const isActive = c.id === state.selectedMapChamber;
      const badge =
        idx === 0
          ? lang === 'bn'
            ? 'প্রধান চেম্বার'
            : 'Primary Chamber'
          : lang === 'bn'
            ? 'দ্বিতীয় চেম্বার'
            : 'Second Chamber';
      const name = lang === 'bn' ? c.name_bn : c.name_en;
      const addr = lang === 'bn' ? c.address_bn : c.address_en;
      const sched = lang === 'bn' ? c.schedule_bn : c.schedule_en;

      return `
        <div class="chamber-card ${isActive ? 'active' : ''}" data-chamber-id="${c.id}">
          <span class="chamber-badge">${badge}</span>
          <h3>${escapeHtml(name)}</h3>
          <div class="chamber-meta">
            <div>📍 ${escapeHtml(addr)}</div>
            <div>🕔 ${escapeHtml(sched)}</div>
            <div>📞 ${lang === 'bn' ? DOCTOR.phoneDisplayBn : DOCTOR.phoneDisplayEn}</div>
          </div>
          <div class="btn-row-wrap">
            <button type="button" class="btn-outline btn-sm select-map-btn" data-chamber-id="${c.id}">
              ${lang === 'bn' ? 'ম্যাপে দেখুন' : 'Show on Map'}
            </button>
            <button type="button" class="btn-primary btn-sm book-chamber-btn" data-chamber-id="${c.id}">
              ${lang === 'bn' ? 'এই চেম্বারে বুকিং দিন' : 'Book Here'}
            </button>
          </div>
        </div>`;
    })
    .join('');

  const activeObj =
    state.chambers.find((c) => c.id === state.selectedMapChamber) || state.chambers[0];
  if (activeObj) {
    $('mapActiveTitle').textContent = lang === 'bn' ? activeObj.name_bn : activeObj.name_en;
    $('mapActiveAddr').textContent = lang === 'bn' ? activeObj.address_bn : activeObj.address_en;
    const coords =
      activeObj.id === 'abedin-dental'
        ? { lat: 23.7004, lon: 90.4458, bbox: '90.4360%2C23.6955%2C90.4555%2C23.7055' }
        : { lat: 23.7018, lon: 90.4412, bbox: '90.4310%2C23.6965%2C90.4515%2C23.7070' };
    const targetSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${coords.bbox}&layer=mapnik&marker=${coords.lat}%2C${coords.lon}`;
    if ($('chamberMapIframe').getAttribute('src') !== targetSrc) {
      $('chamberMapIframe').setAttribute('src', targetSrc);
    }
  }

  wrap.querySelectorAll('.chamber-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      const cid = card.dataset.chamberId;
      if (e.target.closest('.book-chamber-btn')) {
        $('bkChamber').value = cid;
        updateChamberDayHint();
        document.getElementById('booking').scrollIntoView({ behavior: 'smooth' });
        return;
      }
      state.selectedMapChamber = cid;
      renderChambers();
    });
  });
}

function renderBookingSelectors() {
  const lang = state.lang;
  const chSelect = $('bkChamber');
  const prevCh = chSelect.value || 'islam-dental';
  chSelect.innerHTML = state.chambers
    .map(
      (c) =>
        `<option value="${c.id}">${escapeHtml(lang === 'bn' ? c.name_bn : c.name_en)}</option>`
    )
    .join('');
  chSelect.value = prevCh;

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
          ? 'দুঃখিত, এই তারিখের সব সময় বুক হয়ে গেছে। অনুগ্রহ করে অন্য একটি তারিখ বেছে নিন।'
          : 'All time slots for this date are booked. Please choose another date.';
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

  updateChamberDayHint();
}

async function loadBookedSlots() {
  const dateVal = $('bkDate').value || todayIso();
  const chVal = $('bkChamber').value || 'islam-dental';
  const { data, error } = await sb.rpc('get_booked_slots', {
    p_date: dateVal,
    p_chamber_id: chVal
  });
  if (!error && Array.isArray(data)) {
    state.bookedSlots = new Set(data);
    renderBookingSelectors();
  }
}

function updateChamberDayHint() {
  const ch = $('bkChamber').value;
  const dtVal = $('bkDate').value;
  const hint = $('chamberDayHint');
  if (!dtVal) return hint.classList.add('hidden');
  const day = new Date(dtVal + 'T12:00:00').getDay(); // 0=Sun, 3=Wed
  if (ch === 'abedin-dental' && day !== 0 && day !== 3) {
    hint.textContent =
      'নোট: আবেদীন ডেন্টাল কেয়ারে সাধারণত রবিবার ও বুধবার বিকাল ৫টা–১০টা পর্যন্ত রোগী দেখা হয়। অন্যান্য দিন ইসলাম ডেন্টাল পয়েন্টে সিরিয়াল নিতে পারেন।';
    hint.classList.remove('hidden');
  } else {
    hint.classList.add('hidden');
  }
}

/* ==================== PUBLIC DATA LOAD & REALTIME ==================== */
async function loadPublicData() {
  const [chRes, svRes, csRes] = await Promise.all([
    sb.from('chambers').select('*').order('is_primary', { ascending: false }),
    sb.from('services').select('*').order('sort_order', { ascending: true }),
    sb.from('clinic_state').select('*').eq('id', 1).single()
  ]);

  if (chRes.data) state.chambers = chRes.data;
  if (svRes.data) state.services = svRes.data;
  if (csRes.data) state.clinicState = csRes.data;

  const qRes = await sb.rpc('get_queue_summary', {
    p_date: todayIso(),
    p_chamber_id: state.clinicState.active_chamber_id
  });
  if (qRes.data) state.queueSummary = qRes.data;

  applyLanguage();
  await loadBookedSlots();
}

let realtimeDebounceTimer = null;
function setupRealtime() {
  sb.channel('clinic-live-channel')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'clinic_state' },
      (payload) => {
        // Apply clinic_state instantly in memory (zero extra DB query for 1000+ viewers)
        if (payload.new) {
          state.clinicState = payload.new;
          renderLiveStatus();
        }
        // Jittered debounce avoids thundering-herd spikes when many users are online
        clearTimeout(realtimeDebounceTimer);
        const jitter = 600 + Math.floor(Math.random() * 1600);
        realtimeDebounceTimer = setTimeout(async () => {
          const qRes = await sb.rpc('get_queue_summary', {
            p_date: todayIso(),
            p_chamber_id: state.clinicState.active_chamber_id
          });
          if (qRes.data) {
            state.queueSummary = qRes.data;
            renderLiveStatus();
          }
          await loadBookedSlots();
          if (state.isAdminUnlocked) await loadAdminDashboard(true);
        }, jitter);
      }
    )
    .subscribe();
}

/* ==================== PUBLIC BOOKING & SELF-LOOKUP ==================== */
async function handlePublicBooking(e) {
  e.preventDefault();
  const btn = $('bkSubmitBtn');
  btn.disabled = true;
  btn.textContent = 'সিরিয়াল তৈরি হচ্ছে...';

  try {
    const svOpt = $('bkService').selectedOptions[0];
    const estFee = Number(svOpt?.dataset?.fee || 500);
    const { data, error } = await sb.rpc('book_appointment', {
      p_name: $('bkName').value,
      p_phone: $('bkPhone').value,
      p_age: $('bkAge').value ? Number($('bkAge').value) : null,
      p_chamber_id: $('bkChamber').value,
      p_service_name: $('bkService').value,
      p_date: $('bkDate').value,
      p_time: $('bkTime').value,
      p_fee: estFee,
      p_notes: $('bkNotes').value
    });

    if (error) throw error;

    const chObj = state.chambers.find((c) => c.id === data.chamber_id);
    const chTitle = chObj ? chObj.name_bn : data.chamber_id;
    const serialBn = toBnDigits(String(data.serial_no).padStart(2, '0'), 'bn');
    const waMsg = encodeURIComponent(
      `আসসালামু আলাইকুম, আমি ${data.patient_name}। ${chTitle}-এ ${data.appointment_date} তারিখ (${formatTimeSlot(data.appointment_time, 'bn')}) আমার সিরিয়াল #${data.serial_no} বুক করেছি।`
    );

    const ticket = $('bookingSuccessTicket');
    ticket.innerHTML = `
      <h3>✓ অভিনন্দন! আপনার অ্যাপয়েন্টমেন্ট নিশ্চিত হয়েছে</h3>
      <p style="font-size:1.35rem;font-weight:700;margin:0.35rem 0;">আপনার সিরিয়াল নম্বর: #${serialBn}</p>
      <p style="margin:0.2rem 0;font-size:0.9rem;">চেম্বার: ${escapeHtml(chTitle)} • তারিখ: ${escapeHtml(data.appointment_date)} • সময়: ${escapeHtml(formatTimeSlot(data.appointment_time, 'bn'))}</p>
      <p style="margin:0.4rem 0 0.9rem;font-size:0.84rem;opacity:0.9;">নির্ধারিত সময়ের আগে আমাদের ওয়েবসাইট থেকে আপনার ফোনে অটোমেটিক কনফার্মেশন কল যাবে।</p>
      <a href="https://wa.me/8801784676307?text=${waMsg}" target="_blank" rel="noopener" class="btn-bronze btn-sm">WhatsApp-এ বুকিং কপি পাঠান ↗</a>
    `;
    ticket.classList.remove('hidden');
    $('publicBookingForm').reset();
    $('bkDate').value = todayIso();
    showToast(`সিরিয়াল #${serialBn} সফলভাবে বুক হয়েছে!`);
    await loadBookedSlots();
    await loadPublicData();
  } catch (err) {
    const rawMsg = err.message || 'বুকিং সম্পন্ন করা যায়নি';
    if (rawMsg.includes('SLOT_TAKEN') || rawMsg.includes('uq_appointments_active_slot')) {
      showToast('দুঃখিত, এই সময়টি ইতিমধ্যে বুক হয়ে গেছে! অন্য একটি ফাঁকা সময় বেছে নিন।');
      await loadBookedSlots();
    } else {
      showToast(rawMsg);
    }
  } finally {
    btn.disabled = false;
    btn.textContent = I18N[state.lang].formSubmit;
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
      const callApproved =
        a.call_status === 'confirmed_press_1' || a.status === 'confirmed'
          ? '<span class="badge badge-approved">✓ আসবো (Approved)</span>'
          : '<span class="badge badge-pending">অপেক্ষমাণ</span>';
      return `
        <div class="lookup-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
            <strong>সিরিয়াল #${toBnDigits(a.serial_no, 'bn')} — ${escapeHtml(a.patient_name)}</strong>
            ${callApproved}
          </div>
          <div>🏥 ${escapeHtml(ch)} • 📅 ${escapeHtml(a.appointment_date)} (${escapeHtml(formatTimeSlot(a.appointment_time, 'bn'))})</div>
          <div>🦷 চিকিৎসা: ${escapeHtml(a.service_name)}</div>
          <div>💳 মোট বিল: ${formatBdt(a.total_fee, 'bn')} • জমা: ${formatBdt(a.paid_amount, 'bn')} • বাকি: <b>${formatBdt(due, 'bn')}</b></div>
          ${a.next_visit_date ? `<div style="color:#0B392E;font-weight:700;margin-top:0.25rem;">📌 আবার আসবেন: ${escapeHtml(a.next_visit_date)} (${escapeHtml(a.next_visit_note || 'ফলোআপ')})</div>` : ''}
        </div>`;
    })
    .join('');
}

/* ==================== ADMIN AUTH & DASHBOARD ==================== */
async function attemptAdminLogin(pass, silent = false) {
  try {
    const { data: ok, error } = await sb.rpc('verify_admin', { p_pass: pass });
    if (error) {
      if (!silent) {
        $('adminLoginError').textContent = 'সার্ভার বা ডাটাবেজে সংযোগ করা যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।';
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

    // Unlock Doctor-Only PWA Download & Service Worker!
    unlockAdminPwa();

    await loadAdminDashboard();
    showAdminScreen(true);
    if (!silent) showToast('ডক্টর অ্যাডমিন প্যানেলে স্বাগতম!');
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
  state.appointments = data.appointments || [];
  state.transactions = data.transactions || [];
  state.dateSummary = data.date_summary || [];
  state.services = data.services || [];
  state.chambers = data.chambers || [];
  if (data.clinic_state) state.clinicState = data.clinic_state;
  if (data.twilio) state.twilio = data.twilio;

  renderAdminTopStrip();
  renderAdminDateWiseBar();
  renderAdminAppointments();
  renderAdminFinance();
  renderAdminIvrTab();
  renderAdminPricingTab();
}

function renderAdminDateWiseBar() {
  const today = todayIso();
  const tmr = new Date(Date.now() + 86400000 - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);

  if ($('adminDateFilterInput')) {
    $('adminDateFilterInput').value = state.selectedAdminDate || '';
  }

  const chipsWrap = $('adminDateSummaryChips');
  if (chipsWrap) {
    // Fallback compute dateSummary client-side if SQL upgrade hasn't run yet
    const summaryList = state.dateSummary.length
      ? state.dateSummary
      : Object.values(
          state.appointments.reduce((acc, a) => {
            const d = a.appointment_date;
            if (!acc[d]) {
              acc[d] = {
                appointment_date: d,
                total_count: 0,
                confirmed_count: 0,
                completed_count: 0,
                total_paid: 0,
                total_due: 0
              };
            }
            if (a.status !== 'cancelled') {
              acc[d].total_count++;
              if (a.call_status === 'confirmed_press_1' || a.status === 'confirmed') acc[d].confirmed_count++;
              if (a.status === 'completed') acc[d].completed_count++;
              acc[d].total_paid += Number(a.paid_amount || 0);
              acc[d].total_due += Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0));
            }
            return acc;
          }, {})
        ).sort((a, b) => (a.appointment_date < b.appointment_date ? 1 : -1));

    chipsWrap.innerHTML = summaryList
      .map((ds) => {
        const tag =
          ds.appointment_date === today
            ? 'আজ'
            : ds.appointment_date === tmr
              ? 'আগামীকাল'
              : ds.appointment_date < today
                ? 'গত'
                : 'আসন্ন';
        const isActive = state.selectedAdminDate === ds.appointment_date;
        return `
          <button type="button" class="date-chip-btn ${isActive ? 'active' : ''}" data-pick-date="${ds.appointment_date}">
            <strong>${escapeHtml(ds.appointment_date)} (${tag})</strong>
            <span>মোট ${toBnDigits(ds.total_count, 'bn')} জন • ✓ ${toBnDigits(ds.confirmed_count, 'bn')}</span>
          </button>`;
      })
      .join('');

    chipsWrap.querySelectorAll('[data-pick-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedAdminDate = btn.dataset.pickDate;
        state.apptFilter = 'bydate';
        $('apptFilterPills').querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
        renderAdminDateWiseBar();
        renderAdminAppointments();
      });
    });

    const banner = $('adminSelectedDateBanner');
    if (banner) {
      if (state.selectedAdminDate) {
        const matched = summaryList.find((x) => x.appointment_date === state.selectedAdminDate) || {
          total_count: 0,
          confirmed_count: 0,
          completed_count: 0,
          total_paid: 0,
          total_due: 0
        };
        const tense = state.selectedAdminDate < today ? 'এসেছিল' : 'আসবে';
        banner.innerHTML = `
          <span>📅 তারিখ: <b>${escapeHtml(state.selectedAdminDate)}</b></span>
          <span>👥 মোট রোগী (${tense}): <b>${toBnDigits(matched.total_count, 'bn')} জন</b></span>
          <span>✓ আসবো কনফার্মড: <b>${toBnDigits(matched.confirmed_count, 'bn')} জন</b></span>
          <span>✅ সম্পন্ন: <b>${toBnDigits(matched.completed_count, 'bn')} জন</b></span>
          <span>💰 জমা: <b>${formatBdt(matched.total_paid, 'bn')}</b> • বাকি: <b>${formatBdt(matched.total_due, 'bn')}</b></span>
        `;
        banner.classList.remove('hidden');
      } else {
        banner.classList.add('hidden');
      }
    }
  }
}

function renderAdminTopStrip() {
  const cs = state.clinicState;
  $('adminCurrentSerialVal').textContent = '#' + String(cs.current_serial || 1).padStart(2, '0');
  $('adminActiveChamber').value = cs.active_chamber_id || 'islam-dental';
  $('adminQueueStatus').value = cs.queue_status || 'open';
  $('quickAutoCallToggle').checked = Boolean(cs.auto_call_enabled);
}

function getCallBadgeHtml(a) {
  if (a.call_status === 'confirmed_press_1') {
    return `<span class="badge badge-approved">✓ আসবো — Approved (১ চেপেছেন)</span>`;
  }
  if (a.call_status === 'declined_press_2') {
    return `<span class="badge badge-declined">✕ আসবেন না / রিশিডিউল (২ চেপেছেন)</span>`;
  }
  if (a.call_status === 'calling') {
    return `<span class="badge badge-pending">📞 কল চলছে...</span>`;
  }
  if (a.call_status === 'no_answer') {
    return `<span class="badge badge-neutral">কল রিসিভ করেননি</span>`;
  }
  if (a.status === 'confirmed') {
    return `<span class="badge badge-approved">✓ আসবো (Approved)</span>`;
  }
  return `<span class="badge badge-neutral">কল যায়নি</span>`;
}

function renderAdminAppointments() {
  const today = todayIso();
  const q = state.searchQuery.toLowerCase();

  const filtered = state.appointments.filter((a) => {
    if (q) {
      const hay = `${a.patient_name} ${a.patient_phone} ${a.service_name}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const due = Number(a.total_fee || 0) - Number(a.paid_amount || 0);
    if (state.selectedAdminDate && state.apptFilter === 'bydate') {
      return a.appointment_date === state.selectedAdminDate;
    }
    if (state.apptFilter === 'today') return a.appointment_date === today;
    if (state.apptFilter === 'upcoming') return a.appointment_date > today;
    if (state.apptFilter === 'approved')
      return a.call_status === 'confirmed_press_1' || a.status === 'confirmed';
    if (state.apptFilter === 'nextvisit') return Boolean(a.next_visit_date);
    if (state.apptFilter === 'due') return due > 0;
    return true;
  });

  const wrap = $('adminAppointmentsList');
  if (!filtered.length) {
    wrap.innerHTML = `<div class="admin-card"><p class="muted-sm" style="margin:0;">এই ফিল্টারে কোনো রোগীর অ্যাপয়েন্টমেন্ট নেই।</p></div>`;
    return;
  }

  wrap.innerHTML = filtered
    .map((a) => {
      const due = Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0));
      const chName =
        state.chambers.find((c) => c.id === a.chamber_id)?.name_bn || a.chamber_id;
      const highlightCls =
        a.call_status === 'confirmed_press_1' || a.status === 'confirmed'
          ? 'approved-highlight'
          : a.call_status === 'declined_press_2'
            ? 'declined-highlight'
            : '';

      const cleanDigits = String(a.patient_phone || '').replace(/\D/g, '');
      const waPhone = cleanDigits.startsWith('88') ? cleanDigits : `88${cleanDigits}`;
      const waReminder = encodeURIComponent(
        `আসসালামু আলাইকুম ${a.patient_name}, ডাঃ মোঃ মফিজুল ইসলাম (রাসেল)-এর চেম্বার (${chName}) থেকে জানানো যাচ্ছে আপনার অ্যাপয়েন্টমেন্ট ${a.appointment_date} তারিখ ${formatTimeSlot(a.appointment_time, 'bn')} (সিরিয়াল #${a.serial_no})।`
      );

      return `
        <div class="appt-row-card ${highlightCls}">
          <div class="appt-serial-badge">#${toBnDigits(a.serial_no, 'bn')}</div>
          <div class="appt-main">
            <h4>${escapeHtml(a.patient_name)} ${a.patient_age ? `<small style="font-weight:400;color:#52615B;">(${toBnDigits(a.patient_age, 'bn')} বছর)</small>` : ''}</h4>
            <div class="appt-sub">
              <span>📱 <a href="tel:${escapeHtml(a.patient_phone)}">${escapeHtml(a.patient_phone)}</a></span>
              <span>📅 ${escapeHtml(a.appointment_date)} • ${escapeHtml(formatTimeSlot(a.appointment_time, 'bn'))}</span>
              <span>🏥 ${escapeHtml(chName)}</span>
            </div>
            <div class="appt-sub">
              <span>🦷 <b>${escapeHtml(a.service_name)}</b></span>
              ${a.next_visit_date ? `<span style="color:#0B392E;font-weight:700;">🔁 আবার আসবে: ${escapeHtml(a.next_visit_date)} ${a.next_visit_note ? `(${escapeHtml(a.next_visit_note)})` : ''}</span>` : ''}
            </div>
          </div>

          <div class="appt-finance-col">
            <div>মোট বিল: <b>${formatBdt(a.total_fee, 'bn')}</b></div>
            <div class="paid-tag">জমা দিলো: ${formatBdt(a.paid_amount, 'bn')}</div>
            <div class="${due > 0 ? 'due-tag' : 'muted-sm'}">বাকি: ${formatBdt(due, 'bn')}</div>
          </div>

          <div class="status-stack">
            ${getCallBadgeHtml(a)}
            ${a.call_log_note ? `<small style="font-size:0.74rem;color:#52615B;">${escapeHtml(a.call_log_note)}</small>` : ''}
          </div>

          <div class="appt-actions">
            <button type="button" class="act-btn act-call" data-call-id="${a.id}">📞 কল দিন</button>
            <button type="button" class="act-btn" data-clin-id="${a.id}">🦷 চার্ট ও Rx</button>
            <button type="button" class="act-btn" data-edit-id="${a.id}">✎ পেমেন্ট/ডেট</button>
            <a href="https://wa.me/${waPhone}?text=${waReminder}" target="_blank" rel="noopener" class="act-btn">💬 WA</a>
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

  wrap.querySelectorAll('[data-edit-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const appt = state.appointments.find((x) => x.id === btn.dataset.editId);
      if (appt) openApptEditModal(appt);
    });
  });

  wrap.querySelectorAll('[data-clin-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const appt = state.appointments.find((x) => x.id === btn.dataset.clinId);
      if (appt) openClinicalModal(appt);
    });
  });
}

/* ==================== FINANCIAL ANALYTICS (DAILY / WEEKLY / MONTHLY) ==================== */
function renderAdminFinance() {
  const today = todayIso();
  const now = new Date(today + 'T00:00:00');
  const period = state.financePeriod;

  const inRange = (dStr) => {
    if (!dStr) return false;
    if (period === 'all') return true;
    if (period === 'daily') return dStr === today;
    const dt = new Date(dStr + 'T00:00:00');
    const diffDays = (now - dt) / 86400000;
    if (period === 'weekly') return diffDays >= -1 && diffDays <= 7;
    if (period === 'monthly') return dStr.slice(0, 7) === today.slice(0, 7);
    return true;
  };

  const txs = state.transactions.filter((t) => inRange(t.tx_date));
  const income = txs
    .filter((t) => t.tx_type === 'income')
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const expense = txs
    .filter((t) => t.tx_type === 'expense')
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const net = income - expense;

  const totalDue = state.appointments
    .filter((a) => a.status !== 'cancelled')
    .reduce((sum, a) => sum + Math.max(0, Number(a.total_fee || 0) - Number(a.paid_amount || 0)), 0);

  const apptsInPeriod = state.appointments.filter((a) => inRange(a.appointment_date));
  const approvedCount = apptsInPeriod.filter(
    (a) => a.call_status === 'confirmed_press_1' || a.status === 'confirmed'
  ).length;

  $('financeKpiGrid').innerHTML = `
    <div class="kpi-card kpi-income">
      <small>মোট আয় — কত টাকা আসলো</small>
      <strong>${formatBdt(income, 'bn')}</strong>
    </div>
    <div class="kpi-card kpi-expense">
      <small>মোট খরচ — কত টাকা গেলো</small>
      <strong>${formatBdt(expense, 'bn')}</strong>
    </div>
    <div class="kpi-card">
      <small>নিট প্রফিট / উদ্বৃত্ত</small>
      <strong>${formatBdt(net, 'bn')}</strong>
    </div>
    <div class="kpi-card kpi-due">
      <small>রোগীদের কাছে মোট বকেয়া</small>
      <strong>${formatBdt(totalDue, 'bn')}</strong>
    </div>
    <div class="kpi-card">
      <small>বুকিং ও কনফার্মড (১ চাপা)</small>
      <strong>${toBnDigits(apptsInPeriod.length, 'bn')} জন (${toBnDigits(approvedCount, 'bn')} Approved)</strong>
    </div>
  `;

  // Build 7-Day SVG Bar Chart
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const inc = state.transactions
      .filter((t) => t.tx_date === iso && t.tx_type === 'income')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const exp = state.transactions
      .filter((t) => t.tx_date === iso && t.tx_type === 'expense')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    days.push({ label: iso.slice(5), inc, exp });
  }
  const maxVal = Math.max(1000, ...days.flatMap((d) => [d.inc, d.exp]));

  $('financeChartBox').innerHTML = `
    <svg viewBox="0 0 560 220" xmlns="http://www.w3.org/2000/svg">
      <line x1="30" y1="185" x2="540" y2="185" stroke="#CBD5E1" stroke-width="1"/>
      ${days
        .map((d, idx) => {
          const x = 52 + idx * 70;
          const incH = Math.round((d.inc / maxVal) * 145);
          const expH = Math.round((d.exp / maxVal) * 145);
          return `
            <g>
              <rect x="${x}" y="${185 - incH}" width="20" height="${Math.max(2, incH)}" rx="4" fill="#0C7A53"/>
              <rect x="${x + 24}" y="${185 - expH}" width="20" height="${Math.max(2, expH)}" rx="4" fill="#DC2626"/>
              <text x="${x + 22}" y="204" text-anchor="middle" font-size="11" fill="#52615B">${d.label}</text>
            </g>`;
        })
        .join('')}
      <rect x="360" y="10" width="12" height="12" rx="3" fill="#0C7A53"/>
      <text x="377" y="20" font-size="12" fill="#121A17">আয় (আসলো)</text>
      <rect x="455" y="10" width="12" height="12" rx="3" fill="#DC2626"/>
      <text x="472" y="20" font-size="12" fill="#121A17">খরচ (গেলো)</text>
    </svg>`;

  if (!$('txDate').value) $('txDate').value = today;

  $('transactionsTableWrap').innerHTML = `
    <table class="clean-table">
      <thead>
        <tr>
          <th>তারিখ</th>
          <th>ধরন</th>
          <th>খাত / ক্যাটাগরি</th>
          <th>বিবরণ</th>
          <th>পরিমাণ</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${txs
          .map(
            (t) => `
          <tr>
            <td>${escapeHtml(t.tx_date)}</td>
            <td><span class="badge ${t.tx_type === 'income' ? 'badge-approved' : 'badge-declined'}">${t.tx_type === 'income' ? 'আয় (+)' : 'খরচ (−)'}</span></td>
            <td><b>${escapeHtml(t.category)}</b></td>
            <td>${escapeHtml([t.patient_name, t.note].filter(Boolean).join(' — '))}</td>
            <td style="font-weight:700;color:${t.tx_type === 'income' ? '#0C7A53' : '#B91C1C'};">${formatBdt(t.amount, 'bn')}</td>
            <td><button type="button" class="act-btn" data-del-tx="${t.id}">মুছুন</button></td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>`;

  $('transactionsTableWrap').querySelectorAll('[data-del-tx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sb.rpc('admin_delete_transaction', {
        p_pass: state.adminPass,
        p_id: btn.dataset.delTx
      });
      await loadAdminDashboard(true);
      showToast('হিসাবের এন্ট্রি মুছে ফেলা হয়েছে');
    });
  });
}

/* ==================== IVR CONTROL TAB & LIVE CALL SIMULATOR ==================== */
function renderAdminIvrTab() {
  const cs = state.clinicState;
  $('ivrEnabledSelect').value = String(Boolean(cs.auto_call_enabled));
  $('ivrLeadMinutes').value = String(cs.call_lead_minutes || 120);
  $('ivrScriptTextarea').value = cs.ivr_script_bn || '';

  $('twSid').value = state.twilio.sid || '';
  $('twFrom').value = state.twilio.from || '';
  $('twWebhook').value = state.twilio.webhook_base || window.location.origin;
  $('twilioSavedBadge').textContent = state.twilio.configured
    ? '✓ Twilio টোকেন সংরক্ষিত আছে (আসল কলে প্রস্তুত)'
    : 'বর্তমানে বিল্ট-ইন বাংলা কল সিমুলেটর সক্রিয় আছে';

  const today = todayIso();
  const todaysList = state.appointments.filter((a) => a.appointment_date === today);
  const wrap = $('ivrCallQueueList');
  if (!todaysList.length) {
    wrap.innerHTML = `<p class="muted-sm">আজকের জন্য কোনো অ্যাপয়েন্টমেন্ট নেই।</p>`;
    return;
  }

  wrap.innerHTML = todaysList
    .map(
      (a) => `
      <div class="appt-row-card ${a.call_status === 'confirmed_press_1' ? 'approved-highlight' : ''}">
        <div class="appt-serial-badge">#${toBnDigits(a.serial_no, 'bn')}</div>
        <div class="appt-main">
          <h4>${escapeHtml(a.patient_name)} — ${escapeHtml(a.patient_phone)}</h4>
          <div class="appt-sub">সময়: ${escapeHtml(formatTimeSlot(a.appointment_time, 'bn'))} • ${escapeHtml(a.service_name)}</div>
        </div>
        <div>${getCallBadgeHtml(a)}</div>
        <div style="font-size:0.82rem;color:#52615B;">${escapeHtml(a.call_log_note || 'এখনও কল যায়নি')}</div>
        <div class="appt-actions">
          <button type="button" class="act-btn act-call" data-sim-call="${a.id}">📞 লাইভ কল দিন</button>
          ${state.twilio.configured ? `<button type="button" class="act-btn" data-real-call="${a.id}">📡 সিম কল</button>` : ''}
        </div>
      </div>`
    )
    .join('');

  wrap.querySelectorAll('[data-sim-call]').forEach((b) => {
    b.addEventListener('click', () => {
      const appt = state.appointments.find((x) => x.id === b.dataset.simCall);
      if (appt) initiateIvrForAppointment({ ...appt, useRealTwilio: false });
    });
  });

  wrap.querySelectorAll('[data-real-call]').forEach((b) => {
    b.addEventListener('click', () => {
      const appt = state.appointments.find((x) => x.id === b.dataset.realCall);
      if (appt) initiateIvrForAppointment({ ...appt, useRealTwilio: true });
    });
  });
}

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

function openPhoneSimulatorModal(appt, clinicState) {
  state.activeSimAppt = appt;
  $('simPatientTarget').textContent = `${appt.patient_name} (${appt.patient_phone}) • ${formatTimeSlot(appt.appointment_time, 'bn')}`;
  $('simCallTimer').textContent = 'ইনকামিং কল রিং হচ্ছে...';
  $('simCallBadge').textContent = 'অটোমেটিক অ্যাপয়েন্টমেন্ট কল';
  $('simTranscriptBox').textContent =
    'রোগীর ফোনে কল যাচ্ছে... “রিসিভ করুন” বাটনে ক্লিক করে ১ বা ২ চাপুন।';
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
    'আসসালামু আলাইকুম। ডাঃ মোঃ মফিজুল ইসলাম রাসেলের চেম্বার থেকে বলছি। আজ আপনার একটি অ্যাপয়েন্টমেন্ট রয়েছে। আপনি আসতে পারলে ১ চাপুন, না পারলে ২ চাপুন।';
  const fullSpeech = `${appt.patient_name}, ${baseScript} আপনার সময় আজ ${formatTimeSlot(appt.appointment_time, 'bn')}।`;
  $('simTranscriptBox').textContent = `🔊 “${fullSpeech}”`;
  $('simVoiceWave').classList.add('speaking');
  speakBangla(fullSpeech, () => {
    $('simVoiceWave').classList.remove('speaking');
  });
}

async function handleSimulatorDigit(digit) {
  const appt = state.activeSimAppt;
  if (!appt) return;
  playDtmf(digit);
  stopSpeech();

  if (digit === '0') {
    playPromptForActiveCall();
    return;
  }

  if (digit === '1' || digit === '2') {
    await sb.rpc('record_ivr_response', {
      p_appointment_id: appt.id,
      p_digit: digit
    });

    const confirmSpeech =
      digit === '1'
        ? 'ধন্যবাদ! আপনি ১ চেপেছেন। আপনার উপস্থিতি ও অ্যাপয়েন্টমেন্ট অ্যাপ্রুভ করা হয়েছে।'
        : 'ধন্যবাদ। আপনি ২ চেপেছেন। আপনার রিশিডিউল অনুরোধ ড্যাশবোর্ডে নোট করা হয়েছে।';

    $('simTranscriptBox').textContent = `✓ ${confirmSpeech}`;
    $('simCallBadge').textContent =
      digit === '1' ? '✓ আসবো — Approved!' : '✕ রিশিডিউল অনুরোধ';
    $('simVoiceWave').classList.add('speaking');
    speakBangla(confirmSpeech, () => $('simVoiceWave').classList.remove('speaking'));

    await loadAdminDashboard(true);
    showToast(
      digit === '1'
        ? `${appt.patient_name} ১ চেপেছেন — ড্যাশবোর্ডে ‘আসবো (Approved)’ হয়েছে!`
        : `${appt.patient_name} ২ চেপেছেন — রিশিডিউল মার্ক হয়েছে।`
    );

    setTimeout(() => {
      closePhoneSimulator();
      runNextBatchCall();
    }, 2400);
  }
}

function closePhoneSimulator() {
  stopRingtone();
  stopSpeech();
  $('ivrSimulatorModal').classList.add('hidden');
  state.activeSimAppt = null;
}

function runNextBatchCall() {
  if (!state.batchCallQueue.length) return;
  const nextAppt = state.batchCallQueue.shift();
  if (nextAppt) initiateIvrForAppointment(nextAppt);
}

// Auto-Call Lead-Time Watcher (runs every 45s while Doctor Admin is active)
setInterval(() => {
  if (!state.isAdminUnlocked || !state.clinicState.auto_call_enabled) return;
  if (state.activeSimAppt) return;
  const today = todayIso();
  const leadMs = Number(state.clinicState.call_lead_minutes || 120) * 60000;
  const nowMs = Date.now();

  const dueAppt = state.appointments.find((a) => {
    if (a.appointment_date !== today || a.status !== 'pending' || a.call_status !== 'not_called') {
      return false;
    }
    if (state.autoCalledIds.has(a.id)) return false;
    const apptMs = new Date(`${a.appointment_date}T${a.appointment_time || '17:30'}:00`).getTime();
    const diff = apptMs - nowMs;
    return diff <= leadMs && diff >= -30 * 60000;
  });

  if (dueAppt) {
    state.autoCalledIds.add(dueAppt.id);
    showToast(`অটো-কল সময় হয়েছে: ${dueAppt.patient_name}-কে কল পাঠানো হচ্ছে...`);
    initiateIvrForAppointment(dueAppt);
  }
}, 45000);

/* ==================== APPOINTMENT EDIT MODAL ==================== */
function openApptEditModal(appt = null) {
  $('edTime').innerHTML = TIME_SLOTS.map(
    (s) => `<option value="${s.value}">${s.bn}</option>`
  ).join('');
  $('edServicesDatalist').innerHTML = state.services
    .map((s) => `<option value="${escapeHtml(s.title_bn)}"></option>`)
    .join('');

  if (appt) {
    $('apptModalTitle').textContent = `এডিট: ${appt.patient_name} (সিরিয়াল #${toBnDigits(appt.serial_no, 'bn')})`;
    $('edApptId').value = appt.id;
    $('edName').value = appt.patient_name || '';
    $('edPhone').value = appt.patient_phone || '';
    $('edAge').value = appt.patient_age || '';
    $('edChamber').value = appt.chamber_id || 'islam-dental';
    $('edDate').value = appt.appointment_date || todayIso();
    $('edTime').value = appt.appointment_time || '17:30';
    $('edService').value = appt.service_name || '';
    $('edStatus').value = appt.status || 'pending';
    $('edTotalFee').value = Number(appt.total_fee || 0);
    $('edPaidAmount').value = Number(appt.paid_amount || 0);
    $('edNextDate').value = appt.next_visit_date || '';
    $('edNextNote').value = appt.next_visit_note || '';
    $('edNotes').value = appt.notes || '';
    $('edDeleteBtn').classList.remove('hidden');
  } else {
    $('apptModalTitle').textContent = 'নতুন রোগী ও অ্যাপয়েন্টমেন্ট যোগ করুন';
    $('adminApptForm').reset();
    $('edApptId').value = '';
    $('edDate').value = todayIso();
    $('edTime').value = '17:30';
    $('edStatus').value = 'confirmed';
    $('edTotalFee').value = 500;
    $('edPaidAmount').value = 0;
    $('edDeleteBtn').classList.add('hidden');
  }
  syncDueCalc();
  $('apptEditModal').classList.remove('hidden');
}

function syncDueCalc() {
  const tot = Number($('edTotalFee').value || 0);
  const paid = Number($('edPaidAmount').value || 0);
  $('edDueDisplay').value = formatBdt(Math.max(0, tot - paid), 'bn');
}

/* ==================== 32-TEETH CHART & PRESCRIPTION / RECEIPT ==================== */
function openClinicalModal(appt) {
  state.activeClinicalAppt = appt;
  state.workingToothChart = JSON.parse(JSON.stringify(appt.tooth_chart || {}));
  const rx = appt.prescription || {};

  $('clinPatientHeader').textContent = `🦷 ${appt.patient_name} — দাঁতের চার্ট, প্রেসক্রিপশন ও মানি রিসিট`;
  $('rxComplaints').value = rx.complaints || appt.notes || '';
  $('rxDiagnosis').value = rx.diagnosis || '';
  $('rxAdvice').value = rx.advice || '';
  const meds = Array.isArray(rx.medicines)
    ? rx.medicines.map((m) => `${m.name || ''} | ${m.dose || ''} | ${m.duration || ''}`).join('\n')
    : '';
  $('rxMedicinesText').value = meds;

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
        const shortLabel = shortMap[entry.status] || '•';
        return `
          <button type="button" class="tooth-cell" data-tooth="${n}" style="background:${st.color};border-color:${st.stroke};">
            <strong>${n}</strong>
            <small>${shortLabel}</small>
          </button>`;
      })
      .join('');

  $('upperTeethRow').innerHTML = buildRow(TEETH_UPPER);
  $('lowerTeethRow').innerHTML = buildRow(TEETH_LOWER);

  document.querySelectorAll('#clinicalModal .tooth-cell').forEach((cell) => {
    cell.addEventListener('click', () => {
      const t = cell.dataset.tooth;
      if (state.selectedBrush === 'healthy') {
        delete state.workingToothChart[t];
      } else {
        state.workingToothChart[t] = { status: state.selectedBrush };
      }
      renderTeethArch();
    });
  });
}

function collectPrescriptionObject() {
  const medicines = $('rxMedicinesText')
    .value.split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', dose = '', duration = ''] = line.split('|').map((x) => x.trim());
      return { name, dose, duration };
    });

  return {
    complaints: $('rxComplaints').value.trim(),
    diagnosis: $('rxDiagnosis').value.trim(),
    medicines,
    advice: $('rxAdvice').value.trim()
  };
}

async function saveClinicalRecord() {
  const appt = state.activeClinicalAppt;
  if (!appt) return null;
  const prescription = collectPrescriptionObject();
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
        <h2 style="margin:0;color:#0B392E;">ডাঃ মোঃ মফিজুল ইসলাম (রাসেল)</h2>
        <div style="font-size:12.5px;">বিডিএস (ঢাকা ডেন্টাল কলেজ) • বিসিএস (স্বাস্থ্য), ডেন্টাল সার্জন</div>
        <div style="font-size:12.5px;">এম.এস রেসিডেন্ট, প্রস্থডোনটিক্স (অন কোর্স) — বিএসএমএমইউ (পিজি হাসপাতাল), ঢাকা</div>
      </div>
      <div style="text-align:right;font-size:12.5px;">
        <strong style="font-size:15px;color:#0B392E;">${escapeHtml(ch?.name_bn || 'ইসলাম ডেন্টাল পয়েন্ট')}</strong>
        <div>${escapeHtml(ch?.address_bn || '')}</div>
        <div>মোবাইল: ০১৭৮৪-৬৭৬৩০৭</div>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;border-bottom:1px solid #ccc;padding-bottom:8px;margin-bottom:12px;font-size:13px;">
      <span><b>রোগীর নাম:</b> ${escapeHtml(appt.patient_name)}</span>
      <span><b>বয়স:</b> ${appt.patient_age ? toBnDigits(appt.patient_age, 'bn') : '—'}</span>
      <span><b>সিরিয়াল:</b> #${toBnDigits(appt.serial_no, 'bn')}</span>
      <span><b>তারিখ:</b> ${escapeHtml(appt.appointment_date)}</span>
    </div>
    <div class="rx-pad-body">
      <div class="rx-left">
        <p><b>C/C (সমস্যা):</b><br/>${escapeHtml(rx.complaints || '—')}</p>
        <p><b>Diagnosis:</b><br/>${escapeHtml(rx.diagnosis || '—')}</p>
        <p><b>Marked Teeth (দাঁতের চার্ট):</b><br/>${escapeHtml(teethSummary || 'Normal')}</p>
        <div style="margin-top:24px;padding:10px;border:1px solid #0B392E;border-radius:8px;">
          <b>মানি রিসিট / বিল হিসাব</b><br/>
          চিকিৎসা: ${escapeHtml(appt.service_name)}<br/>
          মোট বিল: ${formatBdt(appt.total_fee, 'bn')}<br/>
          জমা: ${formatBdt(appt.paid_amount, 'bn')}<br/>
          <b>বাকি (Due): ${formatBdt(due, 'bn')}</b>
        </div>
        ${appt.next_visit_date ? `<p style="margin-top:14px;"><b>পরবর্তী ভিজিট:</b><br/>${escapeHtml(appt.next_visit_date)}<br/>${escapeHtml(appt.next_visit_note || '')}</p>` : ''}
      </div>
      <div class="rx-right">
        <h3 style="margin:0 0 10px;font-family:serif;font-size:22px;">Rx</h3>
        <ol style="line-height:1.9;padding-left:18px;">
          ${(rx.medicines || [])
            .map(
              (m) =>
                `<li><b>${escapeHtml(m.name)}</b> — ${escapeHtml(m.dose)} ${m.duration ? `(${escapeHtml(m.duration)})` : ''}</li>`
            )
            .join('')}
        </ol>
        ${rx.advice ? `<p style="margin-top:28px;"><b>পরামর্শ (Advice):</b> ${escapeHtml(rx.advice)}</p>` : ''}
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;padding-top:12px;font-size:12px;">
      <span>রোগী দেখার সময়: বিকাল ৫টা থেকে রাত ১০টা • জরুরি প্রয়োজনে: ০১৭৮৪-৬৭৬৩০৭</span>
      <span>স্বাক্ষর ও সিল</span>
    </div>`;
}

/* ==================== PRICING & NOTICE ADMIN TAB ==================== */
function renderAdminPricingTab() {
  $('adminNoticeBn').value = state.clinicState.notice_bn || '';
  $('adminNoticeEn').value = state.clinicState.notice_en || '';

  $('adminServicesList').innerHTML = state.services
    .map(
      (s) => `
      <div class="admin-sv-item">
        <div>
          <strong>${escapeHtml(s.title_bn)}</strong>
          <div class="muted-sm" style="margin:0;">${escapeHtml(s.title_en)} • ${formatBdt(s.price_min, 'bn')}${s.price_max ? `–${formatBdt(s.price_max, 'bn')}` : ''}</div>
        </div>
        <div class="btn-row-wrap">
          <button type="button" class="act-btn" data-edit-sv="${s.id}">এডিট</button>
          <button type="button" class="act-btn" data-del-sv="${s.id}">✕</button>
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
      await sb.rpc('admin_delete_service', {
        p_pass: state.adminPass,
        p_id: b.dataset.delSv
      });
      await loadAdminDashboard(true);
      await loadPublicData();
      showToast('সেবাটি মুছে ফেলা হয়েছে');
    });
  });
}

/* ==================== EVENT BINDINGS & INIT ==================== */
function bindEvents() {
  // Language toggle
  $('langSwitchBtn').addEventListener('click', () => {
    state.lang = state.lang === 'bn' ? 'en' : 'bn';
    applyLanguage();
  });

  // Service category filter
  $('serviceFilterBar').querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedServiceCat = btn.dataset.cat;
      $('serviceFilterBar').querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      renderServices();
    });
  });

  // Before/After Smile Slider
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

  // Booking & Lookup
  $('bkChamber').addEventListener('change', () => {
    updateChamberDayHint();
    loadBookedSlots();
  });
  $('bkDate').addEventListener('change', () => {
    updateChamberDayHint();
    loadBookedSlots();
  });
  $('publicBookingForm').addEventListener('submit', handlePublicBooking);
  $('patientLookupForm').addEventListener('submit', handlePatientLookup);

  // Visiting Card modal
  $('viewCardModalBtn').addEventListener('click', () =>
    $('visitingCardModal').classList.remove('hidden')
  );

  // Close buttons on modals
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => $(btn.dataset.close).classList.add('hidden'));
  });

  // Open Admin Panel
  const triggerAdmin = async () => {
    if (state.isAdminUnlocked) {
      showAdminScreen(true);
      return;
    }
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
    const mf = document.getElementById('dynamicAdminManifest');
    if (mf) mf.remove();
    showAdminScreen(false);
    showToast('অ্যাডমিন প্যানেল থেকে লগআউট হয়েছে');
  });

  // ADMIN-ONLY PWA INSTALL BUTTON
  $('adminInstallPwaBtn').addEventListener('click', async () => {
    unlockAdminPwa();
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        showToast('ডক্টর অ্যাপ সফলভাবে ডাউনলোড/ইনস্টল হচ্ছে!');
        state.deferredInstallPrompt = null;
      }
    } else if (window.matchMedia('(display-mode: standalone)').matches) {
      showToast('আপনি ইতিমধ্যে ডাউনলোড করা ডক্টর অ্যাপেই আছেন!');
    } else {
      showToast(
        'ব্রাউজার মেনু (⋮ বা Share) থেকে "Install App / Add to Home Screen" চাপলেই ডক্টর অ্যাপ ইনস্টল হয়ে যাবে!'
      );
    }
  });

  // Admin Live Queue Strip Controls
  const pushClinicState = async (patch) => {
    await sb.rpc('admin_update_clinic_state', {
      p_pass: state.adminPass,
      p_data: patch
    });
    await loadAdminDashboard(true);
  };

  $('serialPrevBtn').addEventListener('click', () =>
    pushClinicState({ current_serial: Math.max(1, (state.clinicState.current_serial || 1) - 1) })
  );
  $('serialNextBtn').addEventListener('click', () =>
    pushClinicState({ current_serial: (state.clinicState.current_serial || 1) + 1 })
  );
  $('adminActiveChamber').addEventListener('change', (e) =>
    pushClinicState({ active_chamber_id: e.target.value })
  );
  $('adminQueueStatus').addEventListener('change', (e) =>
    pushClinicState({ queue_status: e.target.value })
  );
  $('quickAutoCallToggle').addEventListener('change', (e) =>
    pushClinicState({ auto_call_enabled: e.target.checked })
  );

  // Admin Tabs
  document.querySelectorAll('.admin-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.admin-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      $(`apanel-${tab.dataset.atab}`).classList.add('active');
    });
  });

  // Admin Date-Wise Filter Controls
  const selectAdminDate = (iso) => {
    state.selectedAdminDate = iso;
    state.apptFilter = iso ? 'bydate' : 'all';
    $('apptFilterPills').querySelectorAll('.pill').forEach((p) => {
      p.classList.toggle('active', !iso && p.dataset.afilter === 'all');
    });
    renderAdminDateWiseBar();
    renderAdminAppointments();
  };
  $('adminDateFilterInput').addEventListener('change', (e) => selectAdminDate(e.target.value));
  $('adminDateTodayBtn').addEventListener('click', () => selectAdminDate(todayIso()));
  $('adminDateTomorrowBtn').addEventListener('click', () => {
    const tmr = new Date(Date.now() + 86400000 - new Date().getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
    selectAdminDate(tmr);
  });
  $('adminDateClearBtn').addEventListener('click', () => selectAdminDate(''));

  // Appointment Filters & Search
  $('apptFilterPills').querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedAdminDate = '';
      state.apptFilter = btn.dataset.afilter;
      $('apptFilterPills').querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      renderAdminDateWiseBar();
      renderAdminAppointments();
    });
  });

  $('adminSearchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value.trim();
    renderAdminAppointments();
  });

  $('newApptModalBtn').addEventListener('click', () => openApptEditModal(null));
  $('edTotalFee').addEventListener('input', syncDueCalc);
  $('edPaidAmount').addEventListener('input', syncDueCalc);

  $('adminApptForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await sb.rpc('admin_upsert_appointment', {
      p_pass: state.adminPass,
      p_data: {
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
      }
    });
    $('apptEditModal').classList.add('hidden');
    await loadAdminDashboard(true);
    showToast('রোগীর তথ্য ও পেমেন্ট হিসাব সংরক্ষিত হয়েছে!');
  });

  $('edDeleteBtn').addEventListener('click', async () => {
    const id = $('edApptId').value;
    if (!id) return;
    await sb.rpc('admin_delete_appointment', { p_pass: state.adminPass, p_id: id });
    $('apptEditModal').classList.add('hidden');
    await loadAdminDashboard(true);
    showToast('অ্যাপয়েন্টমেন্ট মুছে ফেলা হয়েছে');
  });

  // Finance Period & Add Transaction
  $('financePeriodPills').querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.financePeriod = btn.dataset.period;
      $('financePeriodPills').querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      renderAdminFinance();
    });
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
    await loadAdminDashboard(true);
    showToast('আয়-ব্যয়ের খাতায় নতুন হিসাব যুক্ত হয়েছে!');
  });

  // IVR Settings & Batch Call
  $('ivrSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await pushClinicState({
      auto_call_enabled: $('ivrEnabledSelect').value === 'true',
      call_lead_minutes: Number($('ivrLeadMinutes').value || 120),
      ivr_script_bn: $('ivrScriptTextarea').value.trim()
    });
    showToast('অটো-কল ও ভয়েস স্ক্রিপ্ট সেভ হয়েছে!');
  });

  $('batchCallTodayBtn').addEventListener('click', () => {
    const today = todayIso();
    const pendingToday = state.appointments.filter(
      (a) => a.appointment_date === today && a.call_status !== 'confirmed_press_1'
    );
    if (!pendingToday.length) {
      showToast('আজকের সব রোগী ইতিমধ্যে কনফার্মড অথবা কোনো পেন্ডিং রোগী নেই!');
      return;
    }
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
    showToast('Twilio API কনফিগারেশন সেভ হয়েছে!');
  });

  // Phone Call Simulator Buttons & Keyboard Press (1 / 2)
  $('simAnswerBtn').addEventListener('click', () => {
    stopRingtone();
    $('simCallTimer').textContent = 'কল সংযুক্ত • 00:01';
    $('simRingStage').classList.add('hidden');
    $('simKeypadStage').classList.remove('hidden');
    playPromptForActiveCall();
  });

  $('simDeclineBtn').addEventListener('click', async () => {
    if (state.activeSimAppt) {
      await sb.rpc('record_ivr_response', {
        p_appointment_id: state.activeSimAppt.id,
        p_digit: 'no_answer'
      });
      await loadAdminDashboard(true);
    }
    closePhoneSimulator();
    runNextBatchCall();
  });

  $('simHangupBtn').addEventListener('click', () => {
    closePhoneSimulator();
    runNextBatchCall();
  });

  document.querySelectorAll('.dtmf-key').forEach((keyBtn) => {
    keyBtn.addEventListener('click', () => handleSimulatorDigit(keyBtn.dataset.digit));
  });

  window.addEventListener('keydown', (e) => {
    if (!$('ivrSimulatorModal').classList.contains('hidden') && !$('simKeypadStage').classList.contains('hidden')) {
      if (['1', '2', '0'].includes(e.key)) handleSimulatorDigit(e.key);
    }
  });

  // Clinical Chart & Prescription Print / WhatsApp
  $('prescriptionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveClinicalRecord();
    $('clinicalModal').classList.add('hidden');
    showToast('দাঁতের চার্ট ও প্রেসক্রিপশন সেভ হয়েছে!');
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
    const medsList = (rx.medicines || [])
      .map((m, i) => `${i + 1}. ${m.name} (${m.dose}) - ${m.duration}`)
      .join('\n');
    const msg = encodeURIComponent(
      `🦷 *ডাঃ মোঃ মফিজুল ইসলাম (রাসেল)*\nরোগী: ${updated.patient_name}\nচিকিৎসা: ${updated.service_name}\n\n*ওষুধ (Rx):*\n${medsList || 'প্রযোজ্য নয়'}\n\nপরামর্শ: ${rx.advice || 'নিয়মিত যত্ন নিন'}\nমোট বিল: ৳${updated.total_fee} | জমা: ৳${updated.paid_amount} | বাকি: ৳${due}${updated.next_visit_date ? `\n📌 পরবর্তী ভিজিট: ${updated.next_visit_date} (${updated.next_visit_note || ''})` : ''}`
    );
    const digits = String(updated.patient_phone || '').replace(/\D/g, '');
    const waNum = digits.startsWith('88') ? digits : `88${digits}`;
    window.open(`https://wa.me/${waNum}?text=${msg}`, '_blank');
  });

  // Pricing & Notice Forms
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
    showToast('প্রাইসিং তালিকা আপডেট হয়েছে!');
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
    showToast('হোমপেজের নোটিশ আপডেট হয়েছে!');
  });
}

function setupScrollAnimations() {
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) en.target.classList.add('in-view');
      });
    },
    { threshold: 0.1 }
  );
  document.querySelectorAll('.reveal').forEach((el) => io.observe(el));
}

async function init() {
  renderBeforeAfter();
  bindEvents();
  setupScrollAnimations();
  await loadPublicData();
  setupRealtime();

  // If launched from Installed Doctor App (?mode=admin), boot straight into Admin!
  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') === 'admin') {
    if (state.adminPass) {
      await attemptAdminLogin(state.adminPass, true);
    } else {
      $('adminLoginModal').classList.remove('hidden');
    }
  }
}

init();
