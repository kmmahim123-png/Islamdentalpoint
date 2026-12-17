// ============================================================================
// SMS GATEWAY CONFIGURATION (BulkSMSBD)
// ============================================================================
const SMS_CONFIG = {
  API_KEY: process.env.SMS_API_KEY || 'BUZgI9LVgvpZzXjujlBz',
  SENDER_ID: process.env.SMS_SENDER_ID || '8809617645780',
  PROVIDER: process.env.SMS_PROVIDER || 'bulksmsbd',
  API_URL: process.env.SMS_API_URL || 'http://bulksmsbd.net/api/smsapi',
  BALANCE_URL: 'http://bulksmsbd.net/api/getBalanceApi'
};

const BULKSMSBD_CODES = {
  202: 'SMS Submitted Successfully',
  1001: 'Invalid Number',
  1002: 'Sender ID not correct or disabled',
  1003: 'Required fields missing',
  1005: 'Internal Error',
  1006: 'Balance Validity Not Available',
  1007: 'Balance Insufficient',
  1011: 'User ID not found',
  1012: 'Masking SMS must be sent in Bengali',
  1013: 'Sender ID has no gateway for API key',
  1031: 'Account Not Verified',
  1032: 'IP Not Whitelisted'
};

function normalizeBdSmsNumber(phone = '') {
  const bnToEn = String(phone).replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  const digits = bnToEn.replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

function buildBookingSmsText({ patientName, chamberName, date, timeLabel, serialNo, customMessage }) {
  if (customMessage && String(customMessage).trim()) return String(customMessage).trim();
  const cleanName = (patientName || 'Patient').trim();
  const cleanChamber = (chamberName || 'Islam Dental Point').trim();
  return `Dear ${cleanName}, your appointment at ${cleanChamber} (Dr. Md. Mofizul Islam Rasel) is confirmed. Date: ${date}, Time: ${timeLabel}, Serial: #${serialNo}. Hotline: 01784676307`;
}

async function dispatchSms({ phone, message, overrideKey, overrideSender, overrideUrl, overrideProvider }) {
  const apiKey = (overrideKey || SMS_CONFIG.API_KEY || '').trim();
  const senderId = (overrideSender || SMS_CONFIG.SENDER_ID || '').trim();
  const apiUrl = (overrideUrl || SMS_CONFIG.API_URL || 'http://bulksmsbd.net/api/smsapi').trim();
  const provider = (overrideProvider || SMS_CONFIG.PROVIDER || 'bulksmsbd').toLowerCase();
  const to = normalizeBdSmsNumber(phone);

  if (!to || to.length < 11) {
    return { ok: false, error: 'Invalid mobile number.' };
  }

  if (!apiKey) {
    return {
      ok: true,
      configured: false,
      mode: 'ready_awaiting_credentials',
      to,
      message,
      note: 'SMS system ready — add API Key & Sender ID.'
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
    const body = new URLSearchParams({
      api_key: apiKey,
      type: 'text',
      number: to,
      senderid: senderId,
      message
    });
    res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
  }

  const rawText = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch (_) {}

  const code = parsed && parsed.response_code ? Number(parsed.response_code) : null;
  const isSuccess = provider === 'bulksmsbd' && code !== null ? code === 202 : res.ok;

  return {
    ok: isSuccess,
    configured: true,
    mode: 'live_gateway',
    responseCode: code,
    statusText: (code && BULKSMSBD_CODES[code]) || (parsed && parsed.error_message) || (isSuccess ? 'Sent' : 'Failed'),
    to,
    message,
    gatewayResponse: parsed || rawText.slice(0, 300)
  };
}

async function dispatchBulkSms({ items = [], overrideKey, overrideSender, overrideUrl, overrideProvider }) {
  const apiKey = (overrideKey || SMS_CONFIG.API_KEY || '').trim();
  const senderId = (overrideSender || SMS_CONFIG.SENDER_ID || '').trim();
  const provider = (overrideProvider || SMS_CONFIG.PROVIDER || 'bulksmsbd').toLowerCase();

  const prepared = items
    .map((item) => ({
      rawPhone: item.phone,
      to: normalizeBdSmsNumber(item.phone),
      message: buildBookingSmsText(item)
    }))
    .filter((x) => x.to && x.to.length >= 11 && x.message);

  if (!prepared.length) {
    return { ok: false, sent: 0, total: items.length, error: 'No valid mobile numbers found.' };
  }

  if (!apiKey) {
    return {
      ok: true,
      configured: false,
      mode: 'ready_awaiting_credentials',
      sent: prepared.length,
      total: items.length,
      results: prepared.map((p) => ({ ok: true, to: p.to, statusText: 'Ready (No API Key)' }))
    };
  }

  // Try BulkSMSBD One-to-Many / Many-to-Many batch endpoint first when sending multiple SMS
  if (provider === 'bulksmsbd' && prepared.length > 1) {
    try {
      const manyUrl = 'http://bulksmsbd.net/api/smsapimany';
      const payload = {
        api_key: apiKey,
        senderid: senderId,
        messages: JSON.stringify(prepared.map((p) => ({ to: p.to, message: p.message })))
      };
      const res = await fetch(manyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const raw = await res.text();
      let parsed = null;
      try {
        parsed = JSON.parse(raw);
      } catch (_) {}
      const code = parsed && parsed.response_code ? Number(parsed.response_code) : null;
      if (code === 202) {
        return {
          ok: true,
          configured: true,
          mode: 'bulksmsbd_many',
          responseCode: 202,
          sent: prepared.length,
          total: items.length,
          results: prepared.map((p) => ({ ok: true, to: p.to, statusText: 'SMS Submitted Successfully' }))
        };
      }
    } catch (_) {
      // Fall back to parallel-chunked individual dispatch below
    }
  }

  // Parallel-chunked fallback (5 at a time) for reliability across all gateways
  const results = [];
  const CHUNK_SIZE = 5;
  for (let i = 0; i < prepared.length; i += CHUNK_SIZE) {
    const chunk = prepared.slice(i, i + CHUNK_SIZE);
    const chunkRes = await Promise.all(
      chunk.map((item) =>
        dispatchSms({
          phone: item.to,
          message: item.message,
          overrideKey,
          overrideSender,
          overrideUrl,
          overrideProvider
        }).catch((err) => ({ ok: false, to: item.to, error: err.message }))
      )
    );
    results.push(...chunkRes);
  }

  const sent = results.filter((r) => r && r.ok).length;
  return {
    ok: sent > 0,
    configured: true,
    mode: 'bulk_chunked',
    sent,
    total: items.length,
    results
  };
}

async function getSmsBalance(overrideKey) {
  const apiKey = (overrideKey || SMS_CONFIG.API_KEY || '').trim();
  if (!apiKey) return { ok: false, error: 'API Key missing' };
  const res = await fetch(`${SMS_CONFIG.BALANCE_URL}?api_key=${encodeURIComponent(apiKey)}`);
  const text = await res.text();
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch (_) {
    return { ok: res.ok, raw: text };
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  if (req.method === 'GET' && req.query && req.query.action === 'balance') {
    const bal = await getSmsBalance();
    return res.status(200).json(bal);
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    if (Array.isArray(body.batch)) {
      const bulkResult = await dispatchBulkSms({
        items: body.batch,
        overrideKey: body.apiKey,
        overrideSender: body.senderId,
        overrideUrl: body.apiUrl,
        overrideProvider: body.provider
      });
      return res.status(bulkResult.ok ? 200 : 400).json(bulkResult);
    }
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
module.exports.dispatchBulkSms = dispatchBulkSms;
module.exports.getSmsBalance = getSmsBalance;
