// Higanteng Lente — booking + PayMongo server (Node 18+, walang dependencies)
// Run: node server.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// ---- load .env (simple KEY=VALUE parser) ----
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const PORT = Number(process.env.PORT || 3000);
// Render sets RENDER_EXTERNAL_URL automatically (e.g. https://higanteng-lente.onrender.com)
const BASE_URL = (process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const SECRET_KEY = process.env.PAYMONGO_SECRET_KEY || '';
const WEBHOOK_SECRET = process.env.PAYMONGO_WEBHOOK_SECRET || '';
const METHODS = (process.env.PAYMONGO_METHODS || 'gcash,paymaya,card,qrph')
  .split(',').map(s => s.trim()).filter(Boolean);
const PM_API = 'https://api.paymongo.com/v1';

// ---- prices: source of truth is the server, never the browser ----
const EVENTS = ['Wedding', 'Debut', 'Birthday', 'Corporate', 'Concert', 'Prenup'];
const PACKAGES = { essential: ['Essential', 18000], signature: ['Signature', 35000], cinematic: ['Cinematic', 60000] };
const ADDONS = { drone: ['Drone aerial coverage', 8000], sde: ['Same-Day Edit video', 12000], album: ['Premium layflat album', 6500], extra: ['Extra 2 hours coverage', 5000] };
const DOWNPAYMENT_RATE = 0.3;
const MIN_DAYS_AHEAD = 7;

// ---- tiny JSON "database" ----
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'bookings.json');
fs.mkdirSync(DATA_DIR, { recursive: true });
const loadDb = () => { try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return {}; } };
const saveDb = db => { fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db, null, 2)); fs.renameSync(DB_FILE + '.tmp', DB_FILE); };

// ---- helpers ----
const send = (res, status, body, headers = {}) => {
  const isStr = typeof body === 'string' || Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': isStr ? 'text/html; charset=utf-8' : 'application/json', ...headers });
  res.end(isStr ? body : JSON.stringify(body));
};
const readBody = (req, limit = 64 * 1024) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});
const authHeader = () => 'Basic ' + Buffer.from(SECRET_KEY + ':').toString('base64');
async function paymongo(method, endpoint, body) {
  const r = await fetch(PM_API + endpoint, {
    method,
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) {
    const detail = json?.errors?.map(e => e.detail).join('; ') || r.statusText;
    throw new Error(`PayMongo ${r.status}: ${detail}`);
  }
  return json;
}
const newRef = () => 'HL-' + crypto.randomBytes(4).toString('hex').toUpperCase();
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);

function validate(b) {
  const event = clean(b.event, 30);
  const date = clean(b.date, 10);
  const pk = clean(b.package, 20);
  const addons = Array.isArray(b.addons) ? [...new Set(b.addons.map(a => clean(a, 20)))] : [];
  const name = clean(b.name, 100);
  const email = clean(b.email, 120);
  const phone = clean(b.phone, 20).replace(/\D/g, '');
  const amountType = b.amountType === 'full' ? 'full' : 'dp';

  if (!EVENTS.includes(event)) return { error: 'Invalid event type.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'Invalid date.' };
  const min = new Date(); min.setHours(0, 0, 0, 0); min.setDate(min.getDate() + MIN_DAYS_AHEAD);
  if (new Date(date + 'T00:00:00') < min) return { error: `Bookings need at least ${MIN_DAYS_AHEAD} days notice.` };
  if (!PACKAGES[pk]) return { error: 'Invalid package.' };
  if (addons.some(a => !ADDONS[a])) return { error: 'Invalid add-on.' };
  if (!name) return { error: 'Name is required.' };
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: 'Invalid email.' };
  if (!/^(09|639)\d{9}$/.test(phone)) return { error: 'Invalid PH mobile number.' };

  const total = PACKAGES[pk][1] + addons.reduce((s, a) => s + ADDONS[a][1], 0);
  const amountDue = amountType === 'dp' ? Math.round(total * DOWNPAYMENT_RATE) : total;
  return {
    booking: {
      event, date, package: pk, addons, name, email, phone, amountType, total, amountDue,
      venue: clean(b.venue, 120), guests: clean(b.guests, 30), notes: clean(b.notes, 1000),
    },
  };
}

// Is a checkout session paid? (used when the customer returns, so it works even without webhooks)
function sessionPaid(cs) {
  const a = cs?.data?.attributes || {};
  const intentStatus = a.payment_intent?.attributes?.status;
  const paidPayment = (a.payments || []).find(p => p?.attributes?.status === 'paid');
  return { paid: intentStatus === 'succeeded' || !!paidPayment, method: a.payment_method_used || null, paymentId: paidPayment?.id || null };
}

function markPaid(db, ref, info) {
  const bk = db[ref];
  if (!bk || bk.status === 'paid') return;
  bk.status = 'paid';
  bk.paidAt = new Date().toISOString();
  bk.paymentMethod = info.method || bk.paymentMethod || null;
  bk.paymentId = info.paymentId || bk.paymentId || null;
  console.log(`[PAID] ${ref} ₱${bk.amountDue} via ${bk.paymentMethod} — ${bk.name} (${bk.event} ${bk.date})`);
}

const publicView = (ref, b) => ({
  ref, status: b.status, event: b.event, date: b.date, package: PACKAGES[b.package][0],
  amountPaid: b.status === 'paid' ? b.amountDue : 0, total: b.total, paymentMethod: b.paymentMethod || null,
});

// ---- webhook signature check (Paymongo-Signature: t=...,te=...,li=...) ----
function verifySignature(raw, header) {
  if (!WEBHOOK_SECRET || !header) return false;
  const parts = Object.fromEntries(header.split(',').map(p => p.split('=').map(s => s.trim())));
  const t = parts.t;
  const given = SECRET_KEY.startsWith('sk_live') ? parts.li : parts.te;
  if (!t || !given) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // 5 min tolerance (replay protection)
  const expected = crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const WEEK = 'public, max-age=604800';
const STATIC = {
  '/sw.js': ['sw.js', 'application/javascript; charset=utf-8', 'no-cache'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json', 'no-cache'],
  '/icons/icon-192.png': ['icons/icon-192.png', 'image/png', WEEK],
  '/icons/icon-512.png': ['icons/icon-512.png', 'image/png', WEEK],
  '/icons/icon-maskable-512.png': ['icons/icon-maskable-512.png', 'image/png', WEEK],
  '/icons/apple-touch-icon.png': ['icons/apple-touch-icon.png', 'image/png', WEEK],
  '/apple-touch-icon.png': ['icons/apple-touch-icon.png', 'image/png', WEEK],
  '/favicon.ico': ['icons/icon-192.png', 'image/png', WEEK],
};

// ---- routes ----
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE_URL);
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      return send(res, 200, fs.readFileSync(path.join(ROOT, 'index.html')), { 'Cache-Control': 'no-cache' });
    }

    // PWA files (whitelist lang — walang ibang file na mabubuksan mula sa server folder)
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type, cache] = STATIC[url.pathname];
      return send(res, 200, fs.readFileSync(path.join(ROOT, file)), { 'Content-Type': type, 'Cache-Control': cache });
    }

    if (req.method === 'POST' && url.pathname === '/api/checkout') {
      if (!SECRET_KEY) return send(res, 500, { error: 'Payment not configured: set PAYMONGO_SECRET_KEY in .env' });
      let body;
      try { body = JSON.parse((await readBody(req)).toString('utf8')); } catch { return send(res, 400, { error: 'Invalid JSON.' }); }
      const { booking, error } = validate(body);
      if (error) return send(res, 400, { error });

      const ref = newRef();
      const pkName = PACKAGES[booking.package][0];
      const label = booking.amountType === 'dp' ? '30% Downpayment' : 'Full Payment';
      const cs = await paymongo('POST', '/checkout_sessions', {
        data: {
          attributes: {
            line_items: [{
              name: `${pkName} Package — ${booking.event} (${label})`,
              amount: booking.amountDue * 100, // centavos
              currency: 'PHP',
              quantity: 1,
            }],
            payment_method_types: METHODS,
            billing: { name: booking.name, email: booking.email, phone: booking.phone },
            description: `Higanteng Lente booking ${ref} · ${booking.event} on ${booking.date}`,
            reference_number: ref,
            send_email_receipt: true,
            show_description: true,
            show_line_items: true,
            success_url: `${BASE_URL}/?ref=${ref}#book`,
            cancel_url: `${BASE_URL}/?cancelled=1#book`,
            metadata: { booking_ref: ref },
          },
        },
      });

      const db = loadDb();
      db[ref] = { ...booking, status: 'pending', checkoutId: cs.data.id, createdAt: new Date().toISOString() };
      saveDb(db);
      return send(res, 200, { ref, checkout_url: cs.data.attributes.checkout_url });
    }

    if (req.method === 'GET' && url.pathname === '/api/booking') {
      const ref = clean(url.searchParams.get('ref'), 20);
      const db = loadDb();
      const bk = db[ref];
      if (!bk) return send(res, 404, { error: 'Booking not found.' });
      if (bk.status !== 'paid' && bk.checkoutId && SECRET_KEY) {
        const info = sessionPaid(await paymongo('GET', `/checkout_sessions/${bk.checkoutId}`));
        if (info.paid) { markPaid(db, ref, info); saveDb(db); }
      }
      return send(res, 200, publicView(ref, db[ref]));
    }

    if (req.method === 'POST' && url.pathname === '/api/webhook') {
      const raw = (await readBody(req, 1024 * 1024)).toString('utf8');
      if (!verifySignature(raw, req.headers['paymongo-signature'])) return send(res, 401, { error: 'Invalid signature' });
      const evt = JSON.parse(raw)?.data?.attributes;
      if (evt?.type === 'checkout_session.payment.paid') {
        const cs = evt.data;
        const ref = cs?.attributes?.reference_number || cs?.attributes?.metadata?.booking_ref;
        const db = loadDb();
        if (db[ref]) { markPaid(db, ref, sessionPaid({ data: cs })); saveDb(db); }
      }
      return send(res, 200, { received: true });
    }

    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    send(res, 502, { error: 'We could not process the payment right now. Please try again later.' });
  }
});

server.listen(PORT, () => {
  console.log(`Higanteng Lente running at ${BASE_URL}`);
  if (!SECRET_KEY) console.warn('WARNING: PAYMONGO_SECRET_KEY not set — checkout will fail.');
  else console.log(`PayMongo mode: ${SECRET_KEY.startsWith('sk_live') ? 'LIVE' : 'TEST'} · methods: ${METHODS.join(', ')}`);
  if (!WEBHOOK_SECRET) console.warn('Note: PAYMONGO_WEBHOOK_SECRET not set — webhook disabled (return-page check still works).');
});
