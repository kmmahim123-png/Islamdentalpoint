// ============================================================================
// 📩 SMS GATEWAY CONFIGURATION (আপনার API Key এবং Sender ID নিচে বসান)
// Vercel Environment Variables অথবা সরাসরি নিচের খালি কোটেশনে বসালেই অটো SMS চালু হবে।
// ============================================================================
const SMS_CONFIG = {
  API_KEY: process.env.SMS_API_KEY || '',         // <-- এখানে আপনার SMS API Key দিন
  SENDER_ID: process.env.SMS_SENDER_ID || '',     // <-- এখানে আপনার Sender ID দিন
  // Supported providers: 'bulksmsbd' | 'mimsms' | 'smsnetbd' | 'greenweb' | 'custom'
  PROVIDER: process.env.SMS_PROVIDER || 'bulksmsbd',
  API_URL: process.env.SMS_API_URL || 'http://bulksmsbd.net/api/smsapi'
};

function normalizeBdSmsNumber(phone = '') {
  const digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

function buildBookingSmsText({ patientName, chamberName, date, timeLabel, serialNo, customMessage }) {
  if (customMessage && String(customMessage).trim()) return String(customMessage).trim();
  const cleanName = (patientName || 'রোগী').trim();
  const cleanChamber = (chamberName || 'ইসলাম ডেন্টাল পয়েন্ট').trim();
  return `প্রিয় ${cleanName}, ডাঃ মোঃ মফিজুল ইসলাম (রাসেল)-এর চেম্বারে (${cleanChamber}) আপনার অ্যাপয়েন্টমেন্ট নিশ্চিত হয়েছে। তারিখ: ${date}, সময়: ${timeLabel}, সিরিয়াল: #${serialNo}। যোগাযোগ: 01784676307`;
}

async function dispatchSms({ phone, message, overrideKey, overrideSender, overrideUrl, overrideProvider }) {
  const apiKey = (overrideKey || SMS_CONFIG.API_KEY || '').trim();
  const senderId = (overrideSender || SMS_CONFIG.SENDER_ID || '').trim();
  const apiUrl = (overrideUrl || SMS_CONFIG.API_URL || 'http://bulksmsbd.net/api/smsapi').trim();
  const provider = (overrideProvider || SMS_CONFIG.PROVIDER || 'bulksmsbd').toLowerCase();
  const to = normalizeBdSmsNumber(phone);

  if (!to || to.length < 11) {
    return { ok: false, error: 'সঠিক মোবাইল নম্বর পাওয়া যায়নি।' };
  }

  // Ready-mode fallback until user provides API_KEY & SENDER_ID
  if (!apiKey) {
    return {
      ok: true,
      configured: false,
      mode: 'ready_awaiting_credentials',
      to,
      message,
      note: 'SMS সিস্টেম প্রস্তুত আছে — API Key ও Sender ID বসালেই সরাসরি রোগীর সিমে SMS যাবে।'
    };
  }

  let res;
  if (provider === 'greenweb') {
    const body = new URLSearchParams({ token: apiKey, to, message });
    res = await fetch(apiUrl || 'http://api.greenweb.com.bd/api.php?json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
  } else if (provider === 'smsnetbd') {
    const body = new URLSearchParams({ api_key: apiKey, msg: message, to });
    if (senderId) body.set('sender_id', senderId);
    res = await fetch(apiUrl || 'https://api.sms.net.bd/sendsms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
  } else {
    // Standard BulkSMSBD / BD HTTP Gateway format (api_key, senderid, number, message, type=text)
    const params = new URLSearchParams({
      api_key: apiKey,
      type: 'text',
      number: to,
      senderid: senderId,
      message
    });
    res = await fetch(`${apiUrl}?${params.toString()}`, { method: 'GET' });
  }

  const rawText = await res.text();
  return {
    ok: res.ok,
    configured: true,
    mode: 'live_gateway',
    to,
    message,
    gatewayResponse: rawText.slice(0, 300)
  };
}

// Vercel Serverless Function Handler (POST /api/sms)
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const message = buildBookingSmsText(body);
    const result = await dispatchSms({
      phone: body.phone,
      message,
      overrideKey: body.apiKey,
      overrideSender: body.senderId,
      overrideUrl: body.apiUrl,
      overrideProvider: body.provider
    });
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'SMS dispatch failed' });
  }
};

module.exports.SMS_CONFIG = SMS_CONFIG;
module.exports.buildBookingSmsText = buildBookingSmsText;
module.exports.dispatchSms = dispatchSms;
