// Strike Sports Arena – zero-dependency server: static files + booking API + confirmation email.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const CFG = {
  advance: 500, price: 1500, capacity: Number(process.env.CAPACITY || 1),
  open: 10, close: 22,                       // hourly sessions 10:00 → 22:00
};
const DATA = path.join(__dirname, 'data'), OUT = path.join(__dirname, 'outbox');
const DB = path.join(DATA, 'bookings.json');
fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const load = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch { return []; } };
const save = (b) => fs.writeFileSync(DB, JSON.stringify(b, null, 2));

const slotsFor = () => { const s = []; for (let h = CFG.open; h < CFG.close; h++) s.push(`${String(h).padStart(2, '0')}:00`); return s; };
const fmt = (t) => { const [h] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}`; };

function mailer() {
  if (!process.env.SMTP_HOST) return null;
  try {
    return require('nodemailer').createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  } catch { console.warn('SMTP_HOST set but nodemailer not installed (npm i nodemailer)'); return null; }
}

function emailHTML(b) {
  const nice = new Date(b.date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const row = (k, v, bold) => `<tr><td style="padding:10px 0;color:#586356;font-size:14px">${k}</td><td style="padding:10px 0;text-align:right;font-size:14px;color:#0A0C09;${bold ? 'font-weight:700' : ''}">${v}</td></tr>`;
  return `<div style="background:#F4F7F1;padding:32px 12px;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:520px;margin:auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #DDE5D6">
<div style="background:#0A0C09;color:#6DF50F;padding:28px 32px"><div style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;opacity:.85">Strike Sports Arena</div>
<div style="font-size:26px;font-weight:700;margin-top:6px">You're booked, ${b.name.split(' ')[0]}! 🎉</div></div>
<div style="padding:28px 32px"><div style="background:#EBFBDC;border-radius:12px;padding:16px;text-align:center">
<div style="font-size:12px;color:#586356;text-transform:uppercase;letter-spacing:.1em">Booking ID</div>
<div style="font-size:26px;font-weight:800;color:#0A0C09;letter-spacing:.06em">${b.id}</div></div>
<table style="width:100%;border-collapse:collapse;margin-top:18px">
${row('Date', nice)}${row('Time', `${fmt(b.time)} – ${fmt(String(Number(b.time.slice(0, 2)) + 1).padStart(2, '0') + ':00')}`)}${row('Guests', b.guests)}
<tr><td colspan="2"><hr style="border:0;border-top:1px solid #DDE5D6"></td></tr>
${row('Session total', '৳' + b.total)}${row('Advance paid (' + b.method + ')', '− ৳' + b.advance)}${row('Payment due at venue', '৳' + b.due, true)}</table>
<p style="font-size:13px;color:#586356;line-height:1.6;margin-top:20px">Please arrive 10 minutes early and show this Booking ID at the front desk. Grip socks are required. To reschedule, reply to this email at least 24 hours before your session.</p></div></div></div>`;
}

async function sendMail(b) {
  const html = emailHTML(b), subject = `Booking confirmed · ${b.id} · Strike Sports Arena`;
  fs.writeFileSync(path.join(OUT, `${b.id}.html`), `<!-- To: ${b.email} | Subject: ${subject} -->\n${html}`);
  const t = mailer(); if (!t) return { sent: false, saved: `outbox/${b.id}.html` };
  await t.sendMail({ from: process.env.MAIL_FROM || 'Strike Sports Arena <bookings@strikesports.example>', to: b.email, subject, html });
  return { sent: true };
}

const taken = (all, date, time) => all.filter(x => x.date === date && x.time === time && x.status !== 'cancelled').length;

function api(req, res, url, body) {
  const json = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.method === 'GET' && url.pathname === '/api/config') return json(200, CFG);
  if (req.method === 'GET' && url.pathname === '/api/availability') {
    const d = url.searchParams.get('date'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return json(400, { error: 'bad date' });
    const all = load(); return json(200, { date: d, slots: slotsFor().map(t => ({ time: t, left: Math.max(0, CFG.capacity - taken(all, d, t)) })) });
  }
  if (req.method === 'POST' && url.pathname === '/api/bookings') {
    const b = body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '') || !slotsFor().includes(b.time)) return json(400, { error: 'Invalid date or time.' });
    if (new Date(`${b.date}T${b.time}:00+06:00`) < new Date()) return json(400, { error: 'That time has passed.' });
    if (!b.name || b.name.trim().length < 2) return json(400, { error: 'Please enter your name.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email || '')) return json(400, { error: 'Invalid email.' });
    if (!/^(\+?88)?01[3-9]\d{8}$/.test((b.phone || '').replace(/[\s-]/g, ''))) return json(400, { error: 'Invalid Bangladeshi mobile number.' });
    const all = load();
    if (taken(all, b.date, b.time) >= CFG.capacity) return json(409, { error: 'Sorry, that slot was just taken. Please pick another time.' });
    const guests = Math.min(Math.max(parseInt(b.guests) || 1, 1), 30);
    const id = `SSA-${b.date.slice(2).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const rec = {
      id, date: b.date, time: b.time, name: b.name.trim(), email: b.email.trim(), phone: b.phone.trim(), guests,
      notes: (b.notes || '').slice(0, 300), method: b.method || 'bKash',
      // NOTE: payment is simulated. Replace with a verified bKash/Nagad/SSLCommerz callback before going live.
      txn: 'DEMO' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      total: CFG.price, advance: CFG.advance, due: CFG.price - CFG.advance, status: 'confirmed', createdAt: new Date().toISOString(),
    };
    all.push(rec); save(all);
    sendMail(rec).then(m => json(201, { booking: rec, email: m })).catch(e => { console.error(e); json(201, { booking: rec, email: { sent: false, error: true } }); });
    return;
  }
  json(404, { error: 'not found' });
}

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    let raw = ''; req.on('data', c => { raw += c; if (raw.length > 1e5) req.destroy(); });
    return req.on('end', () => { let body = null; try { body = raw ? JSON.parse(raw) : null; } catch {} api(req, res, url, body); });
  }
  const p = path.join(__dirname, 'public', path.normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[\/\\])+/, ''));
  if (!p.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (e, d) => {
    if (e) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(d);
  });
}).listen(PORT, () => console.log(`Strike Sports Arena → http://localhost:${PORT}`));
