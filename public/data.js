import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

export const SUPABASE_URL = 'https://weuoxuszauoacifshvuy.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_eOYLlZ5-QcljD00uQP6LJQ_YrK9Vk8z';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ============================================================================
// 📩 FRONTEND SMS OVERRIDE (ঐচ্ছিক: api/sms.js অথবা এখানে API Key ও Sender ID বসানো যাবে)
// ============================================================================
export const SMS_PRESET = {
  apiKey: '',     // <-- আপনার SMS API Key পেলে api/sms.js বা এখানে বসিয়ে দেবো
  senderId: '',   // <-- আপনার SMS Sender ID পেলে এখানে বসিয়ে দেবো
  provider: 'bulksmsbd'
};

export const DOCTOR = {
  phoneRaw: '01784676307',
  phoneIntl: '+8801784676307',
  phoneDisplayBn: '০১৭৮৪-৬৭৬৩০৭',
  phoneDisplayEn: '+880 1784-676307',
  whatsappUrl: 'https://wa.me/8801784676307',
  mapUrl: 'https://maps.app.goo.gl/cHWpYoLixBeQ1SYP9',
  bn: {
    name: 'ডাঃ মোঃ মফিজুল ইসলাম (রাসেল)',
    shortTitle: 'বিসিএস (স্বাস্থ্য) ডেন্টাল সার্জন ও প্রস্থডোনটিক্স বিশেষজ্ঞ (অন কোর্স)',
    degrees: [
      'বিডিএস (ঢাকা ডেন্টাল কলেজ)',
      'বিসিএস (স্বাস্থ্য), সরকারি ডেন্টাল সার্জন',
      'এম.এস রেসিডেন্ট, প্রস্থডোনটিক্স (অন কোর্স)',
      'বঙ্গবন্ধু শেখ মুজিব মেডিকেল বিশ্ববিদ্যালয় (বিএসএমএমইউ), ঢাকা'
    ],
    bio: 'ঢাকা ডেন্টাল কলেজ ও বিএসএমএমইউ (পিজি হাসপাতাল)-এর আধুনিক প্রটোকলে ব্যথামুক্ত রুট ক্যানেল, জিরকোনিয়া ক্রাউন, ফিক্সড ব্রিজ, ডেন্টাল ইমপ্ল্যান্ট ও যত্নশীল দন্ত চিকিৎসা।'
  },
  en: {
    name: 'Dr. Md. Mofizul Islam (Rasel)',
    shortTitle: 'BCS (Health) Dental Surgeon & Prosthodontics Resident (BSMMU)',
    degrees: [
      'BDS (Dhaka Dental College)',
      'BCS (Health), Govt. Dental Surgeon',
      'MS Resident, Prosthodontics (On Course)',
      'Bangabandhu Sheikh Mujib Medical University (BSMMU), Dhaka'
    ],
    bio: 'Modern dental care, personalized prosthodontic treatment, painless rotary root canals, and natural Zirconia crowns—all designed around your smile.'
  }
};

export const TIME_SLOTS = [
  { value: '17:00', shortBn: '৫:০০', bn: 'বিকাল ৫:০০', en: '5:00 PM' },
  { value: '17:30', shortBn: '৫:৩০', bn: 'বিকাল ৫:৩০', en: '5:30 PM' },
  { value: '18:00', shortBn: '৬:০০', bn: 'সন্ধ্যা ৬:০০', en: '6:00 PM' },
  { value: '18:30', shortBn: '৬:৩০', bn: 'সন্ধ্যা ৬:৩০', en: '6:30 PM' },
  { value: '19:00', shortBn: '৭:০০', bn: 'সন্ধ্যা ৭:০০', en: '7:00 PM' },
  { value: '19:30', shortBn: '৭:৩০', bn: 'রাত ৭:৩০', en: '7:30 PM' },
  { value: '20:00', shortBn: '৮:০০', bn: 'রাত ৮:০০', en: '8:00 PM' },
  { value: '20:30', shortBn: '৮:৩০', bn: 'রাত ৮:৩০', en: '8:30 PM' },
  { value: '21:00', shortBn: '৯:০০', bn: 'রাত ৯:০০', en: '9:00 PM' },
  { value: '21:30', shortBn: '৯:৩০', bn: 'রাত ৯:৩০', en: '9:30 PM' }
];

export const TEETH_UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const TEETH_LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

export const TOOTH_STATES = {
  healthy: { bn: 'সুস্থ', color: '#FFFFFF', stroke: '#0091F2' },
  caries: { bn: 'ক্ষয় / ক্যাভিটি', color: '#FEE2E2', stroke: '#DC2626' },
  rct: { bn: 'রুট ক্যানেল (RCT)', color: '#FEF3C7', stroke: '#D97706' },
  crown: { bn: 'ক্যাপ / ক্রাউন', color: '#E0F2FE', stroke: '#0284C7' },
  filling: { bn: 'ফিলিং', color: '#DCFCE7', stroke: '#059669' },
  extraction: { bn: 'তোলা হবে', color: '#FCE7F3', stroke: '#DB2777' },
  missing: { bn: 'দাঁত নেই', color: '#E5E7EB', stroke: '#6B7280' }
};

export const PATIENT_REVIEWS = [
  {
    name: 'মোঃ রফিকুল আলম',
    role: 'জিরকোনিয়া ক্রাউন পেশেন্ট • দনিয়া',
    avatar: 'র',
    color: 'linear-gradient(135deg,#0091F2,#0055CC)',
    tag: 'Zirconia Crown',
    quote: 'ডাঃ রাসেল স্যারের হাতে জিরকোনিয়া ক্যাপ বসিয়েছি। আসল দাঁতের সাথে কোনো পার্থক্যই বোঝা যায় না, একদম ব্যথামুক্ত অভিজ্ঞতা!'
  },
  {
    name: 'সাদিয়া সুলতানা',
    role: 'রুট ক্যানেল পেশেন্ট • যাত্রাবাড়ী',
    avatar: 'সা',
    color: 'linear-gradient(135deg,#10B981,#047857)',
    tag: 'Painless RCT',
    quote: 'রুট ক্যানেল নিয়ে খুব ভয়ে ছিলাম, কিন্তু স্যার এত যত্ন নিয়ে আধুনিক মেশিনে চিকিৎসা করেছেন যে একটুও ব্যথা পাইনি।'
  },
  {
    name: 'মাহমুদুল হাসান',
    role: 'স্মাইল ডিজাইন • শনির আখড়া',
    avatar: 'মা',
    color: 'linear-gradient(135deg,#6366F1,#4338CA)',
    tag: 'Smile Makeover',
    quote: 'অনলাইনে ফাঁকা সময় দেখে সিরিয়াল নিয়েছিলাম, সাথে সাথে কনফার্মেশন ও সিরিয়াল আপডেট পেয়েছি। চেম্বারের পরিবেশ অসাধারণ পরিচ্ছন্ন।'
  },
  {
    name: 'ফারজানা ইয়াসমিন',
    role: 'স্কেলিং ও ফিলিং • ধোলাইপাড়',
    avatar: 'ফা',
    color: 'linear-gradient(135deg,#EC4899,#BE185D)',
    tag: 'Laser Filling',
    quote: 'সামনের ভাঙা দাঁতে লেজার ফিলিং করানোর পর হাসিই বদলে গেছে। দনিয়া এলাকায় বিএসএমএমইউ মানের সেরা ডেন্টাল চেম্বার।'
  },
  {
    name: 'আব্দুল করিম মুন্সী',
    role: 'ফিক্সড ব্রিজ ও ডেনচার • কদমতলী',
    avatar: 'আ',
    color: 'linear-gradient(135deg,#F59E0B,#B45309)',
    tag: 'Prosthodontics',
    quote: 'প্রস্থডোনটিক্স বিশেষজ্ঞ হওয়ায় নতুন দাঁত বসানোর মাপ ও ফিটিং এত নিখুঁত হয়েছে যে এখন স্বাভাবিকভাবে সব খাবার খেতে পারছি।'
  }
];

export const MONTHS_BN = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];

export const I18N = {
  bn: {
    brandSub: 'ইসলাম ডেন্টাল পয়েন্ট • দনিয়া, ঢাকা',
    navAbout: 'বিশেষজ্ঞ',
    navLive: 'লাইভ সিরিয়াল',
    navServices: 'চিকিৎসা ও ফি',
    navCases: 'স্মাইল গ্যালারি',
    navChambers: 'চেম্বার ও ম্যাপ',
    navBook: 'অ্যাপয়েন্টমেন্ট নিন',
    doctorLogin: 'ডক্টর অ্যাপ',
    heroBadge: 'বিশ্বস্ত ও আধুনিক ডেন্টাল কেয়ার',
    heroTitle1: 'সুন্দর হাসি ও সুস্থ জীবনের জন্য ',
    heroTitle2: 'আধুনিক ডেন্টাল চিকিৎসা',
    heroCheckServices: 'চিকিৎসাসমূহ দেখুন',
    heroBookBtn: 'অ্যাপয়েন্টমেন্ট বুক করুন',
    happySmiles: '১০,০০০+ সুস্থ হাসি',
    happySmilesUnit: 'সুস্থ হাসি',
    ratingText: '৪.৯/৫ রেটিং',
    floatModern: 'মডার্ন ডেন্টিস্ট্রি',
    floatSms: 'ইনস্ট্যান্ট SMS কনফার্ম',
    step1Title: 'ফাঁকা সময় বেছে নিন',
    step1Desc: 'তারিখ অনুযায়ী রিয়েল-টাইম ফাঁকা স্লট দেখে এক ক্লিকে সিলেক্ট করুন।',
    step2Title: 'তৎক্ষণাৎ SMS কনফার্মেশন',
    step2Desc: 'বুকিং দিলেই রোগীর মোবাইলে সিরিয়াল ও সময়সহ কনফার্মেশন মেসেজ যাবে।',
    step3Title: 'স্মার্ট কল ও সিরিয়াল ট্র্যাকিং',
    step3Desc: 'ভিজিটের আগে অটো রিমাইন্ডার কল এবং লাইভ সিরিয়াল দেখার সুবিধা।',
    sec02: 'লাইভ চেম্বার আপডেট',
    sec03: 'চিকিৎসা ও স্বচ্ছ ফি',
    sec04: 'স্মাইল ট্রান্সফরমেশন',
    sec05: 'চেম্বার ও লোকেশন',
    sec06: 'অনলাইন বুকিং',
    currentSerialLabel: 'চেম্বারে এখন চলছে সিরিয়াল',
    todayTotalBooked: 'আজকের মোট সিরিয়াল',
    checkBookingTitle: 'আপনার সিরিয়াল ও পরবর্তী ডেট ট্র্যাক করুন',
    checkBookingPlaceholder: 'মোবাইল নম্বর লিখুন (017XXXXXXXX)',
    checkBookingBtn: 'খুঁজুন',
    catAll: 'সব সেবা',
    catProstho: 'ক্যাপ ও ব্রিজ',
    catEndo: 'রুট ক্যানেল',
    catGeneral: 'চেকআপ ও স্কেলিং',
    catCosmetic: 'ফিলিং ও সার্জারি',
    bookThisBtn: 'বুক করুন',
    formChamber: 'চেম্বার নির্বাচন করুন',
    formService: 'চিকিৎসার ধরন',
    formDate: 'তারিখ',
    formTime: 'ফাঁকা সময় বেছে নিন',
    formName: 'রোগীর নাম',
    formPhone: 'মোবাইল নম্বর (কনফার্মেশন SMS যাবে)',
    formAge: 'বয়স',
    formNotes: 'সমস্যা সংক্ষেপে (ঐচ্ছিক)',
    formSubmit: 'অ্যাপয়েন্টমেন্ট নিশ্চিত করুন',
    openMapBtn: 'গুগল ম্যাপে ডিরেকশন',
    viewCardBtn: 'ভিজিটিং কার্ড দেখুন'
  },
  en: {
    brandSub: 'Islam Dental Point • Dania, Dhaka',
    navAbout: 'Specialist',
    navLive: 'Live Queue',
    navServices: 'Services',
    navCases: 'Smile Gallery',
    navChambers: 'Location',
    navBook: 'Book Appointment',
    doctorLogin: 'Doctor App',
    heroBadge: 'Trusted Dental Care',
    heroTitle1: 'Gorgeous Smile for ',
    heroTitle2: 'a Brighter Life',
    heroCheckServices: 'Check Services',
    heroBookBtn: 'Book Appointments',
    happySmiles: '10,000+ Happy Smiles',
    happySmilesUnit: 'Happy Smiles',
    ratingText: '4.9/5 Stars',
    floatModern: 'Modern Dentistry',
    floatSms: 'Instant SMS Confirm',
    step1Title: 'Pick an Open Slot',
    step1Desc: 'See real-time available evening time slots at Islam Dental Point.',
    step2Title: 'Instant SMS Confirmation',
    step2Desc: 'Patients immediately receive an SMS with serial token and time.',
    step3Title: 'Smart Call & Live Queue',
    step3Desc: 'Automated voice reminder call before visit and live serial tracking.',
    sec02: 'Live Queue Tracker',
    sec03: 'Services & Pricing',
    sec04: 'Smile Transformation',
    sec05: 'Chambers & Map',
    sec06: 'Book Appointment',
    currentSerialLabel: 'Currently Serving Serial',
    todayTotalBooked: 'Booked Today',
    checkBookingTitle: 'Track Your Serial & Next Visit Date',
    checkBookingPlaceholder: 'Enter mobile number (017XXXXXXXX)',
    checkBookingBtn: 'Track',
    catAll: 'All Services',
    catProstho: 'Crowns & Bridges',
    catEndo: 'Root Canal',
    catGeneral: 'Checkup & Scaling',
    catCosmetic: 'Fillings & Surgery',
    bookThisBtn: 'Get Appointment',
    formChamber: 'Select Chamber',
    formService: 'Treatment',
    formDate: 'Appointment Date',
    formTime: 'Select Available Time',
    formName: 'Patient Name',
    formPhone: 'Mobile Number (For SMS Confirmation)',
    formAge: 'Age',
    formNotes: 'Symptoms (Optional)',
    formSubmit: 'Get Appointment',
    openMapBtn: 'Google Maps Directions',
    viewCardBtn: 'View Visiting Card'
  }
};

export function toBnDigits(val, lang = 'bn') {
  const s = String(val ?? '');
  if (lang !== 'bn') return s;
  return s.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
}

export function formatBdt(amount, lang = 'bn') {
  const num = Number(amount || 0);
  const formatted = num.toLocaleString('en-IN');
  return '৳' + (lang === 'bn' ? toBnDigits(formatted, 'bn') : formatted);
}

export function formatTimeSlot(val, lang = 'bn') {
  const found = TIME_SLOTS.find((s) => s.value === val);
  if (found) return found[lang];
  return val || '';
}

export function shortTimeSlot(val, lang = 'bn') {
  const found = TIME_SLOTS.find((s) => s.value === val);
  if (found) return lang === 'bn' ? found.shortBn : found.en.replace(' PM', '');
  if (val && /^\d{1,2}:\d{2}$/.test(val)) {
    const [hStr, mStr] = val.split(':');
    let h = Number(hStr);
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
    const formatted = `${h}:${mStr}`;
    return lang === 'bn' ? toBnDigits(formatted, 'bn') : formatted;
  }
  return val || '';
}
