const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { buildBookingSmsText, dispatchSms, dispatchBulkSms, verifyAdminPass, isPublicSmsRateLimited } = require('./api/sms');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://weuoxuszauoacifshvuy.supabase.co';
const SUPABASE_KEY =
  process.env.SUPABASE_ANON_KEY || 'sb_publishable_eOYLlZ5-QcljD00uQP6LJQ_YrK9Vk8z';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg']);
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin'
};

// In-memory static asset cache (handles thousands of concurrent visitors without disk I/O bottleneck)
const assetCache = new Map();
function getCachedAsset(filePath) {
  const stat = fs.statSync(filePath);
  const prev = assetCache.get(filePath);
  if (prev && prev.mtimeMs === stat.mtimeMs) return prev;
  const raw = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const gz = COMPRESSIBLE.has(ext) ? zlib.gzipSync(raw, { level: 6 }) : null;
  const entry = { mtimeMs: stat.mtimeMs, raw, gz, ext, etag: `"${stat.size}-${Math.floor(stat.mtimeMs)}"` };
  assetCache.set(filePath, entry);
  return entry;
}

// Lightweight sliding-window rate limiter for API routes (30 req / min per IP)
const ipHits = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  const list = (ipHits.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now);
  ipHits.set(ip, list);
  if (ipHits.size > 5000) ipHits.clear();
  return list.length > 30;
}

function sbHeaders(extra = {}) {
  const h = { apikey: SUPABASE_KEY, ...extra };
  if (SUPABASE_KEY.startsWith('eyJ')) h.Authorization = `Bearer ${SUPABASE_KEY}`;
  return h;
}

async function sbRpc(fn, body = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: sbHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `Supabase RPC ${fn} failed`);
  return text ? JSON.parse(text) : null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 262144) req.destroy();
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function xmlEscape(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeBdPhone(phone = '') {
  const digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length >= 13) return `+${digits}`;
  if (digits.startsWith('01') && digits.length === 11) return `+88${digits}`;
  return phone.startsWith('+') ? phone : `+${digits}`;
}

function sendJson(res, code, payload) {
  res.writeHead(code, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function sendXml(res, twiml) {
  res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/xml; charset=utf-8' });
  res.end(`<?xml version="1.0" encoding="UTF-8"?>\n${twiml}`);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const clientIp = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();

    if (url.pathname.startsWith('/api/') && isRateLimited(clientIp)) {
      return sendJson(res, 429, { ok: false, error: 'Too many requests. Please wait a minute.' });
    }

    // Health check for hosting platforms (Render / Railway / Fly)
    if (url.pathname === '/health') {
      return sendJson(res, 200, { ok: true, status: 'healthy' });
    }

    // 0. Automatic Booking Confirmation SMS Endpoint (/api/sms)
    if (url.pathname === '/api/sms' && req.method === 'POST') {
      const payload = JSON.parse((await readBody(req)) || '{}');
      const isAdmin = payload.adminPass ? await verifyAdminPass(payload.adminPass) : false;

      if (Array.isArray(payload.batch)) {
        if (!isAdmin) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        const bulkResult = await dispatchBulkSms({
          items: payload.batch,
          overrideKey: payload.apiKey,
          overrideSender: payload.senderId,
          overrideUrl: payload.apiUrl,
          overrideProvider: payload.provider
        });
        return sendJson(res, bulkResult.ok ? 200 : 400, bulkResult);
      }

      if (payload.customMessage && String(payload.customMessage).trim() && !isAdmin) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      if (!isAdmin) {
        if (isPublicSmsRateLimited(clientIp)) {
          return sendJson(res, 429, { ok: false, error: 'Too many SMS requests.' });
        }
        if (!payload.appointmentId || typeof payload.appointmentId !== 'string') {
          return sendJson(res, 400, { ok: false, error: 'Valid booking reference required.' });
        }
      }

      const message = buildBookingSmsText({
        patientName: payload.patientName,
        chamberName: 'Islam Dental Point',
        date: payload.date,
        timeLabel: payload.timeLabel,
        serialNo: payload.serialNo,
        customMessage: isAdmin ? payload.customMessage : ''
      });
      const result = await dispatchSms({
        phone: payload.phone,
        message,
        overrideKey: isAdmin ? payload.apiKey : '',
        overrideSender: isAdmin ? payload.senderId : '',
        overrideUrl: isAdmin ? payload.apiUrl : '',
        overrideProvider: isAdmin ? payload.provider : ''
      });
      return sendJson(res, result.ok ? 200 : 400, result);
    }

    // 1. Outbound Real Twilio IVR Call Trigger
    if (url.pathname === '/api/ivr/call' && req.method === 'POST') {
      const payload = JSON.parse((await readBody(req)) || '{}');
      const { adminPass, appointmentId, patientPhone, patientName, appointmentTime } = payload;
      const cfg = await sbRpc('admin_get_twilio', { p_pass: adminPass || '' });

      if (!cfg || !cfg.sid || !cfg.token || !cfg.from) {
        return sendJson(res, 400, {
          ok: false,
          mode: 'simulator_fallback',
          error: 'Twilio API সংযুক্ত নেই। অ্যাডমিন সেটিংসে Twilio SID/Token দিন অথবা লাইভ সিমুলেটর ব্যবহার করুন।'
        });
      }

      const baseUrl = (cfg.webhook_base || `${url.protocol}//${url.host}`).replace(/\/$/, '');
      const twimlUrl = `${baseUrl}/api/ivr/twiml?id=${encodeURIComponent(appointmentId)}&name=${encodeURIComponent(patientName || '')}&time=${encodeURIComponent(appointmentTime || '')}`;

      await sbRpc('record_ivr_response', {
        p_appointment_id: appointmentId,
        p_digit: 'calling',
        p_note: 'Twilio ভয়েস কল পাঠানো হয়েছে...'
      });

      const form = new URLSearchParams({
        To: normalizeBdPhone(patientPhone),
        From: cfg.from,
        Url: twimlUrl,
        Method: 'POST'
      });

      const twRes = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.sid)}/Calls.json`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Basic ' + Buffer.from(`${cfg.sid}:${cfg.token}`).toString('base64'),
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: form.toString()
        }
      );
      const twJson = await twRes.json();
      if (!twRes.ok) {
        return sendJson(res, 400, { ok: false, error: twJson.message || 'Twilio call failed' });
      }
      return sendJson(res, 200, { ok: true, callSid: twJson.sid });
    }

    // 2. Twilio TwiML Bangla Voice Prompt + Keypress Gather (1 or 2)
    if (url.pathname === '/api/ivr/twiml') {
      const id = url.searchParams.get('id') || '';
      const name = url.searchParams.get('name') || '';
      const time = url.searchParams.get('time') || '';
      const stateRes = await fetch(`${SUPABASE_URL}/rest/v1/clinic_state?id=eq.1&select=ivr_script_bn`, {
        headers: sbHeaders()
      });
      const stateRows = await stateRes.json().catch(() => []);
      const baseScript =
        (stateRows[0] && stateRows[0].ivr_script_bn) ||
        'আসসালামু আলাইকুম। ডাঃ মোঃ মফিজুল ইসলাম রাসেলের ডেন্টাল চেম্বার থেকে বলছি। আজ আপনার একটি অ্যাপয়েন্টমেন্ট রয়েছে। আপনি যদি আজ নির্দিষ্ট সময়ে আসতে পারেন তবে ১ চাপুন। আর না আসতে পারলে ২ চাপুন।';
      const personalized = name ? `${name}, ${baseScript} আপনার সময় ${time || 'আজ বিকাল'}।` : baseScript;
      const gatherUrl = `/api/ivr/gather?id=${encodeURIComponent(id)}`;

      return sendXml(
        res,
        `<Response>
  <Gather input="dtmf" numDigits="1" timeout="8" action="${xmlEscape(gatherUrl)}" method="POST">
    <Say language="bn-IN">${xmlEscape(personalized)}</Say>
  </Gather>
  <Say language="bn-IN">কোনো উত্তর পাওয়া যায়নি। ধন্যবাদ।</Say>
</Response>`
      );
    }

    // 3. Twilio Gather Webhook: Patient Pressed 1 or 2
    if (url.pathname === '/api/ivr/gather' && req.method === 'POST') {
      const id = url.searchParams.get('id') || '';
      const params = new URLSearchParams(await readBody(req));
      const digit = params.get('Digits') || '';

      if (id && (digit === '1' || digit === '2')) {
        await sbRpc('record_ivr_response', { p_appointment_id: id, p_digit: digit });
      }

      const replySpeech =
        digit === '1'
          ? 'ধন্যবাদ। আপনার অ্যাপয়েন্টমেন্ট নিশ্চিত ও অ্যাপ্রুভ করা হয়েছে। চেম্বারে আপনার জন্য অপেক্ষা করা হবে।'
          : digit === '2'
            ? 'ধন্যবাদ। আপনার রিশিডিউল অনুরোধ ড্যাশবোর্ডে নোট করা হয়েছে।'
            : 'সঠিক নম্বর চাপা হয়নি। ধন্যবাদ।';

      return sendXml(res, `<Response><Say language="bn-IN">${xmlEscape(replySpeech)}</Say></Response>`);
    }

    // 4. High-Throughput Cached & Gzipped Static Asset Server
    let reqPath = url.pathname === '/' ? '/index.html' : url.pathname;
    const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(PUBLIC_DIR, safePath);

    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403, SECURITY_HEADERS);
      return res.end('Forbidden');
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    const asset = getCachedAsset(filePath);
    if (req.headers['if-none-match'] === asset.etag) {
      res.writeHead(304, { ...SECURITY_HEADERS, ETag: asset.etag });
      return res.end();
    }

    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const useGzip = Boolean(asset.gz && acceptEnc.includes('gzip'));
    const cacheHdr =
      asset.ext === '.png' || asset.ext === '.jpg'
        ? 'public, max-age=86400, immutable'
        : 'public, max-age=60, must-revalidate';

    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': MIME[asset.ext] || 'application/octet-stream',
      'Cache-Control': cacheHdr,
      ETag: asset.etag,
      ...(useGzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {})
    });
    res.end(useGzip ? asset.gz : asset.raw);
  } catch (err) {
    sendJson(res, 500, { ok: false, error: 'Internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`Islam Dental Point server running at http://localhost:${PORT}`);
});
