import { sb, formatTimeSlot } from './data.js';

let audioCtx = null;
let ringTimer = null;

function getAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

export function playDtmf(digit) {
  const ctx = getAudio();
  if (!ctx) return;
  const map = {
    '1': [697, 1209],
    '2': [697, 1336],
    '3': [697, 1477],
    '4': [770, 1209],
    '5': [770, 1336],
    '6': [770, 1477],
    '7': [852, 1209],
    '8': [852, 1336],
    '9': [852, 1477],
    '*': [941, 1209],
    '0': [941, 1336],
    '#': [941, 1477]
  };
  const freqs = map[digit] || [700, 1200];
  const now = ctx.currentTime;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.12, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  gain.connect(ctx.destination);

  freqs.forEach((f) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, now);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.22);
  });
}

export function startRingtone() {
  stopRingtone();
  const pulse = () => {
    const ctx = getAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.35].forEach((offset) => {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.08, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.25);
      gain.connect(ctx.destination);
      [440, 480].forEach((f) => {
        const osc = ctx.createOscillator();
        osc.frequency.setValueAtTime(f, now + offset);
        osc.connect(gain);
        osc.start(now + offset);
        osc.stop(now + offset + 0.25);
      });
    });
  };
  pulse();
  ringTimer = setInterval(pulse, 2200);
}

export function stopRingtone() {
  if (ringTimer) {
    clearInterval(ringTimer);
    ringTimer = null;
  }
}

export function speakBangla(text, onEnd) {
  if (!('speechSynthesis' in window)) {
    if (onEnd) setTimeout(onEnd, 1500);
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  const bnVoice =
    voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('bn')) ||
    voices.find((v) => v.lang && v.lang.toLowerCase().includes('in'));
  if (bnVoice) utter.voice = bnVoice;
  utter.lang = bnVoice ? bnVoice.lang : 'bn-BD';
  utter.rate = 0.96;
  utter.pitch = 1.0;
  utter.onend = () => onEnd && onEnd();
  utter.onerror = () => onEnd && onEnd();
  window.speechSynthesis.speak(utter);
}

export function stopSpeech() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

export async function triggerPatientCall({ appointment, clinicState, adminPass, onStatusChange, openSimulator }) {
  // If Twilio is configured on backend, try real cellular call first unless user explicitly requested simulator
  if (appointment.useRealTwilio) {
    try {
      const res = await fetch('/api/ivr/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminPass,
          appointmentId: appointment.id,
          patientPhone: appointment.patient_phone,
          patientName: appointment.patient_name,
          appointmentTime: formatTimeSlot(appointment.appointment_time, 'bn')
        })
      });
      const data = await res.json();
      if (data.ok) {
        onStatusChange && onStatusChange('রোগীর আসল মোবাইল নম্বরে Twilio অটোমেটিক কল পাঠানো হয়েছে!');
        return { mode: 'twilio', ok: true };
      }
    } catch (_) {
      // Fallback cleanly to interactive browser call simulator
    }
  }

  await sb.rpc('record_ivr_response', {
    p_appointment_id: appointment.id,
    p_digit: 'calling',
    p_note: 'অটোমেটিক ভয়েস কল রিং হচ্ছে...'
  });

  openSimulator(appointment, clinicState);
  return { mode: 'simulator', ok: true };
}
