import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

export const SUPABASE_URL = 'https://weuoxuszauoacifshvuy.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_eOYLlZ5-QcljD00uQP6LJQ_YrK9Vk8z';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const DOCTOR = {
  name: 'Dr. Md. Mofizul Islam (Rasel)',
  shortName: 'Dr. Rasel',
  clinicName: 'Islam Dental Point',
  address: '768 Dhonia - Dholaipar Rd, Dania, Dhaka',
  hours: 'Sat–Thu 5:00 PM – 10:00 PM (Friday Weekly Off)',
  phoneRaw: '01784676307',
  phoneIntl: '+8801784676307',
  phoneDisplay: '+880 1784-676307',
  whatsappUrl: 'https://wa.me/8801784676307',
  mapUrl: 'https://maps.app.goo.gl/cHWpYoLixBeQ1SYP9',
  shortTitle: 'BCS (Health) Dental Surgeon & Prosthodontics Resident (BSMMU)',
  degrees: [
    'BDS (Dhaka Dental College)',
    'BCS (Health), Govt. Dental Surgeon',
    'MS Resident, Prosthodontics (On Course)',
    'BSMMU (Ex-PG Hospital), Dhaka'
  ],
  bio: "Don't risk your oral health with unqualified technicians or short-course quacks. Receive safe, sterile treatment from a Govt. BCS (Health) Dental Surgeon—BDS (Dhaka Dental College) & BSMMU Prosthodontics specialist."
};

// Standard 30-min evening slots (10 slots)
export const REGULAR_SLOTS = [
  { value: '17:00', label: '5:00 PM', short: '5:00' },
  { value: '17:30', label: '5:30 PM', short: '5:30' },
  { value: '18:00', label: '6:00 PM', short: '6:00' },
  { value: '18:30', label: '6:30 PM', short: '6:30' },
  { value: '19:00', label: '7:00 PM', short: '7:00' },
  { value: '19:30', label: '7:30 PM', short: '7:30' },
  { value: '20:00', label: '8:00 PM', short: '8:00' },
  { value: '20:30', label: '8:30 PM', short: '8:30' },
  { value: '21:00', label: '9:00 PM', short: '9:00' },
  { value: '21:30', label: '9:30 PM', short: '9:30' }
];

// Tuesday Peak Rush 15-min Express Slots (20 high-capacity slots!)
export const TUESDAY_RUSH_SLOTS = [
  { value: '17:00', label: '5:00 PM', short: '5:00' },
  { value: '17:15', label: '5:15 PM', short: '5:15' },
  { value: '17:30', label: '5:30 PM', short: '5:30' },
  { value: '17:45', label: '5:45 PM', short: '5:45' },
  { value: '18:00', label: '6:00 PM', short: '6:00' },
  { value: '18:15', label: '6:15 PM', short: '6:15' },
  { value: '18:30', label: '6:30 PM', short: '6:30' },
  { value: '18:45', label: '6:45 PM', short: '6:45' },
  { value: '19:00', label: '7:00 PM', short: '7:00' },
  { value: '19:15', label: '7:15 PM', short: '7:15' },
  { value: '19:30', label: '7:30 PM', short: '7:30' },
  { value: '19:45', label: '7:45 PM', short: '7:45' },
  { value: '20:00', label: '8:00 PM', short: '8:00' },
  { value: '20:15', label: '8:15 PM', short: '8:15' },
  { value: '20:30', label: '8:30 PM', short: '8:30' },
  { value: '20:45', label: '8:45 PM', short: '8:45' },
  { value: '21:00', label: '9:00 PM', short: '9:00' },
  { value: '21:15', label: '9:15 PM', short: '9:15' },
  { value: '21:30', label: '9:30 PM', short: '9:30' },
  { value: '21:45', label: '9:45 PM', short: '9:45' }
];

export const DEFAULT_CHAMBER_HOURS = { start: '17:00', end: '22:00' };

export function isTuesday(isoDate) {
  if (!isoDate) return false;
  return new Date(isoDate + 'T12:00:00').getDay() === 2;
}

export function isFriday(isoDate) {
  if (!isoDate) return false;
  return new Date(isoDate + 'T12:00:00').getDay() === 5;
}

export function timeToMinutes(hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return 17 * 60;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToHHMM(totalMins) {
  const h = Math.floor(totalMins / 60) % 24;
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getHoursForDate(isoDate, scheduleCfg = null) {
  const def = scheduleCfg?.default || DEFAULT_CHAMBER_HOURS;
  const custom = isoDate && scheduleCfg?.dates?.[isoDate] ? scheduleCfg.dates[isoDate] : null;
  const start = custom?.start || def.start || DEFAULT_CHAMBER_HOURS.start;
  const end = custom?.end || def.end || DEFAULT_CHAMBER_HOURS.end;
  return { start, end, isCustom: Boolean(custom) };
}

export function generateSlotsForRange(startHHMM = '17:00', endHHMM = '22:00', stepMins = 30) {
  const startM = timeToMinutes(startHHMM);
  let endM = timeToMinutes(endHHMM);
  if (endM <= startM) endM = startM + stepMins;
  const slots = [];
  for (let m = startM; m < endM; m += stepMins) {
    const value = minutesToHHMM(m);
    slots.push({
      value,
      label: formatTimeSlot(value),
      short: shortTimeSlot(value)
    });
  }
  return slots.length ? slots : REGULAR_SLOTS;
}

export function getSlotsForDate(isoDate, scheduleCfg = null) {
  const { start, end } = getHoursForDate(isoDate, scheduleCfg);
  const step = isTuesday(isoDate) ? 15 : 30;
  return generateSlotsForRange(start, end, step);
}

export function getHourOptionsList() {
  const opts = [];
  for (let m = 8 * 60; m <= 23 * 60 + 30; m += 30) {
    const val = minutesToHHMM(m);
    opts.push({ value: val, label: formatTimeSlot(val) });
  }
  return opts;
}

export const TEETH_UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const TEETH_LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

export const TOOTH_STATES = {
  healthy: { label: 'Healthy', short: '•', color: '#FFFFFF', stroke: '#0091F2' },
  caries: { label: 'Caries', short: 'CAR', color: '#FEE2E2', stroke: '#DC2626' },
  rct: { label: 'Root Canal', short: 'RCT', color: '#FEF3C7', stroke: '#D97706' },
  crown: { label: 'Crown / Cap', short: 'CAP', color: '#E0F2FE', stroke: '#0284C7' },
  filling: { label: 'Filling', short: 'FIL', color: '#DCFCE7', stroke: '#059669' },
  extraction: { label: 'Extract', short: 'EXT', color: '#FCE7F3', stroke: '#DB2777' },
  missing: { label: 'Missing', short: 'MIS', color: '#E5E7EB', stroke: '#6B7280' }
};

export const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const PATIENT_REVIEWS = [
  {
    name: 'Md. Rafiqul Alam',
    role: 'Zirconia Crown • Dania',
    avatar: 'RA',
    color: 'linear-gradient(135deg,#0091F2,#0055CC)',
    tag: 'Zirconia Crown',
    quote: 'Dr. Rasel fitted my Zirconia crown with absolute precision. It looks completely natural and the entire procedure was painless.'
  },
  {
    name: 'Sadia Sultana',
    role: 'Root Canal • Jatrabari',
    avatar: 'SS',
    color: 'linear-gradient(135deg,#10B981,#047857)',
    tag: 'Painless RCT',
    quote: 'I was terrified of root canal treatment, but Dr. Rasel made it quick, gentle, and completely pain-free.'
  },
  {
    name: 'Mahmudul Hasan',
    role: 'Smile Design • Shonir Akhra',
    avatar: 'MH',
    color: 'linear-gradient(135deg,#6366F1,#4338CA)',
    tag: 'Smile Makeover',
    quote: 'Booked my open slot online, got an instant SMS confirmation, and waited barely 5 minutes at the chamber.'
  },
  {
    name: 'Farzana Yasmin',
    role: 'Scaling & Filling • Dholaipar',
    avatar: 'FY',
    color: 'linear-gradient(135deg,#EC4899,#BE185D)',
    tag: 'Laser Filling',
    quote: 'Seamless tooth-colored composite filling on my front tooth. Cleanest and most professional dental clinic in Dania.'
  },
  {
    name: 'Abdul Karim Munshi',
    role: 'Bridge & Denture • Kadamtali',
    avatar: 'AK',
    color: 'linear-gradient(135deg,#F59E0B,#B45309)',
    tag: 'Prosthodontics',
    quote: 'As a BSMMU Prosthodontics specialist, his denture fitting is remarkably comfortable. I can chew normally again.'
  }
];

export function formatBdt(amount) {
  const num = Number(amount || 0);
  return '৳' + num.toLocaleString('en-IN');
}

export function formatTimeSlot(val) {
  const found = TUESDAY_RUSH_SLOTS.find((s) => s.value === val);
  if (found) return found.label;
  if (val && /^\d{1,2}:\d{2}$/.test(val)) {
    const [hStr, mStr] = val.split(':');
    let h = Number(hStr);
    const ampm = h >= 12 ? 'PM' : 'AM';
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
    return `${h}:${mStr} ${ampm}`;
  }
  return val || '';
}

export function shortTimeSlot(val) {
  const found = TUESDAY_RUSH_SLOTS.find((s) => s.value === val);
  if (found) return found.short;
  if (val && /^\d{1,2}:\d{2}$/.test(val)) {
    const [hStr, mStr] = val.split(':');
    let h = Number(hStr);
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
    return `${h}:${mStr}`;
  }
  return val || '';
}
