import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

export const SUPABASE_URL = 'https://aeunnbulojgzrukcwrli.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFldW5uYnVsb2pnenJ1a2N3cmxpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MTE5MDEsImV4cCI6MjExMTE4NzkwMX0.Z30DQ6FwbsR843qLp3SqNfVJ68rcMbF4NFvxfU9lgro';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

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
      'বঙ্গবন্ধু শেখ মুজিব মেডিকেল বিশ্ববিদ্যালয় (সাবেক পিজি হাসপাতাল), ঢাকা'
    ],
    bio: 'ঢাকা ডেন্টাল কলেজ ও বিএসএমএমইউ (পিজি হাসপাতাল)-এর আধুনিক চিকিৎসা প্রটোকল অনুসরণ করে ব্যথামুক্ত রুট ক্যানেল, জিরকোনিয়া ক্রাউন, ফিক্সড ব্রিজ, ডেন্টাল ইমপ্ল্যান্ট ও পূর্ণাঙ্গ ওরাল কেয়ার প্রদান করা হয়।'
  },
  en: {
    name: 'Dr. Md. Mofizul Islam (Rasel)',
    shortTitle: 'BCS (Health) Dental Surgeon & Prosthodontics Resident (BSMMU)',
    degrees: [
      'BDS (Dhaka Dental College)',
      'BCS (Health), Govt. Dental Surgeon',
      'MS Resident, Prosthodontics (On Course)',
      'Bangabandhu Sheikh Mujib Medical University (Ex-PG Hospital), Dhaka'
    ],
    bio: 'Precision restorative dentistry, painless rotary root canals, natural Zirconia crowns, fixed bridges, and complete oral rehabilitation following BSMMU clinical standards.'
  }
};

export const TIME_SLOTS = [
  { value: '17:00', bn: 'বিকাল ৫:০০', en: '5:00 PM' },
  { value: '17:30', bn: 'বিকাল ৫:৩০', en: '5:30 PM' },
  { value: '18:00', bn: 'সন্ধ্যা ৬:০০', en: '6:00 PM' },
  { value: '18:30', bn: 'সন্ধ্যা ৬:৩০', en: '6:30 PM' },
  { value: '19:00', bn: 'সন্ধ্যা ৭:০০', en: '7:00 PM' },
  { value: '19:30', bn: 'রাত ৭:৩০', en: '7:30 PM' },
  { value: '20:00', bn: 'রাত ৮:০০', en: '8:00 PM' },
  { value: '20:30', bn: 'রাত ৮:৩০', en: '8:30 PM' },
  { value: '21:00', bn: 'রাত ৯:০০', en: '9:00 PM' },
  { value: '21:30', bn: 'রাত ৯:৩০', en: '9:30 PM' }
];

// FDI 32-Teeth Standard Quadrants
export const TEETH_UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const TEETH_LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

export const TOOTH_STATES = {
  healthy: { bn: 'সুস্থ (Healthy)', color: '#ffffff', stroke: '#0B392E' },
  caries: { bn: 'ক্ষয় / ক্যাভিটি (Caries)', color: '#FEE2E2', stroke: '#DC2626' },
  rct: { bn: 'রুট ক্যানেল (RCT)', color: '#FEF3C7', stroke: '#D97706' },
  crown: { bn: 'ক্যাপ / ক্রাউন (Crown)', color: '#D1FAE5', stroke: '#059669' },
  filling: { bn: 'ফিলিং (Filling)', color: '#DBEAFE', stroke: '#2563EB' },
  extraction: { bn: 'তোলা হবে (Extraction)', color: '#FCE7F3', stroke: '#DB2777' },
  missing: { bn: 'দাঁত নেই / ইমপ্ল্যান্ট (Missing)', color: '#E5E7EB', stroke: '#6B7280' }
};

export const I18N = {
  bn: {
    brandSub: 'ইসলাম ডেন্টাল পয়েন্ট • আবেদীন ডেন্টাল কেয়ার',
    navAbout: 'বিশেষজ্ঞ পরিচিতি',
    navLive: 'লাইভ সিরিয়াল',
    navServices: 'চিকিৎসা ও ফি',
    navCases: 'স্মাইল গ্যালারি',
    navChambers: 'চেম্বার ও ম্যাপ',
    navBook: 'অ্যাপয়েন্টমেন্ট নিন',
    doctorLogin: 'ডক্টর প্যানেল',
    heroEyebrow: 'বিডিএস (ঢাকা ডেন্টাল কলেজ) • বিসিএস (স্বাস্থ্য) • বিএসএমএমইউ',
    heroHeadline: 'নিখুঁত দাঁতের যত্ন ও আধুনিক প্রস্থডোনটিক্স চিকিৎসা',
    heroCtaPrimary: 'সিরিয়াল বুক করুন',
    heroCtaSecondary: 'লাইভ সিরিয়াল দেখুন',
    statExpLabel: 'সরকারি ও বিশেষায়িত অভিজ্ঞতা',
    statExpVal: 'বিসিএস (স্বাস্থ্য)',
    statSpecLabel: 'উচ্চতর বিশেষায়ন (বিএসএমএমইউ)',
    statSpecVal: 'প্রস্থডোনটিক্স',
    statSterileLabel: 'শতভাগ জীবাণুমুক্ত স্টেরিলাইজেশন',
    statSterileVal: 'অটোক্লেভ গ্রেড-বি',
    sec01: '০১ — বিশেষজ্ঞ ডেন্টাল সার্জন',
    sec02: '০২ — লাইভ চেম্বার সিরিয়াল ও বুকিং ট্র্যাকার',
    sec03: '০৩ — চিকিৎসাসমূহ ও স্বচ্ছ প্রাইসিং',
    sec04: '০৪ — বিফোর ও আফটার স্মাইল ট্রান্সফরমেশন',
    sec05: '০৫ — চেম্বারসমূহ ও গুগল ম্যাপ লোকেশন',
    sec06: '০৬ — অনলাইন অ্যাপয়েন্টমেন্ট বুকিং',
    currentSerialLabel: 'চেম্বারে এখন চলছে সিরিয়াল নম্বর',
    todayTotalBooked: 'আজকের মোট সিরিয়াল',
    checkBookingTitle: 'আপনার সিরিয়াল, পেমেন্ট ও পরবর্তী ডেট দেখুন',
    checkBookingPlaceholder: 'আপনার মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)',
    checkBookingBtn: 'খুঁজুন',
    catAll: 'সব সেবা',
    catProstho: 'ক্যাপ, ব্রিজ ও ডেনচার',
    catEndo: 'রুট ক্যানেল',
    catGeneral: 'চেকআপ ও স্কেলিং',
    catCosmetic: 'ফিলিং, হোয়াইটেনিং ও সার্জারি',
    bookThisBtn: 'বুক করুন',
    formChamber: 'চেম্বার নির্বাচন করুন',
    formService: 'চিকিৎসার ধরন',
    formDate: 'অ্যাপয়েন্টমেন্টের তারিখ',
    formTime: 'পছন্দের সময়',
    formName: 'রোগীর পূর্ণ নাম',
    formPhone: 'মোবাইল নম্বর (কনফার্মেশন কল যাবে)',
    formAge: 'বয়স',
    formNotes: 'দাঁতের সমস্যা সংক্ষেপে লিখুন (ঐচ্ছিক)',
    formSubmit: 'অ্যাপয়েন্টমেন্ট নিশ্চিত করুন',
    openMapBtn: 'গুগল ম্যাপে ডিরেকশন দেখুন',
    viewCardBtn: 'ভিজিটিং কার্ড দেখুন'
  },
  en: {
    brandSub: 'Islam Dental Point • Abedin Dental Care',
    navAbout: 'About Doctor',
    navLive: 'Live Queue',
    navServices: 'Pricing',
    navCases: 'Smile Gallery',
    navChambers: 'Chambers & Map',
    navBook: 'Book Visit',
    doctorLogin: 'Doctor Admin',
    heroEyebrow: 'BDS (Dhaka Dental College) • BCS (Health) • BSMMU',
    heroHeadline: 'Precision Restorative & Prosthodontic Dental Care',
    heroCtaPrimary: 'Book Appointment',
    heroCtaSecondary: 'Check Live Serial',
    statExpLabel: 'Public Health Cadre',
    statExpVal: 'BCS (Health)',
    statSpecLabel: 'Residency Specialty (BSMMU)',
    statSpecVal: 'Prosthodontics',
    statSterileLabel: 'Clinical Sterilization',
    statSterileVal: 'Class-B Autoclave',
    sec01: '01 — Specialist Profile',
    sec02: '02 — Live Chamber Serial & Booking Lookup',
    sec03: '03 — Treatments & Transparent Pricing',
    sec04: '04 — Before & After Smile Transformation',
    sec05: '05 — Chamber Locations & Interactive Map',
    sec06: '06 — Book Your Appointment',
    currentSerialLabel: 'Currently Serving Serial Token',
    todayTotalBooked: 'Booked Today',
    checkBookingTitle: 'Track Your Serial, Payment & Next Visit Date',
    checkBookingPlaceholder: 'Enter your mobile number (e.g. 017XXXXXXXX)',
    checkBookingBtn: 'Check',
    catAll: 'All Treatments',
    catProstho: 'Crowns, Bridges & Dentures',
    catEndo: 'Root Canal',
    catGeneral: 'Checkup & Scaling',
    catCosmetic: 'Fillings, Whitening & Surgery',
    bookThisBtn: 'Select & Book',
    formChamber: 'Select Chamber',
    formService: 'Select Treatment',
    formDate: 'Appointment Date',
    formTime: 'Preferred Evening Slot',
    formName: 'Patient Full Name',
    formPhone: 'Mobile Number (For Auto IVR Confirmation Call)',
    formAge: 'Age',
    formNotes: 'Describe dental symptoms briefly (optional)',
    formSubmit: 'Confirm Appointment Token',
    openMapBtn: 'Open Directions in Google Maps',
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
