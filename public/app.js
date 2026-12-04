/* Strike Sports Arena – site interactions + 5-step booking flow */
const CFG = { price: 1500, advance: 500, open: 10, close: 22, slotMin: 90, capacity: 1, maxDays: 90, bulkMin: 3, bulkPct: 10 }; // price is per 90-min slot; advance is one flat amount per booking
const $ = (s, r = document) => r.querySelector(s);
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW = ['SUN','MON','TUE','WED','THU','FRI','SAT'];
const pad = n => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const fromMin = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const t12 = t => { const h = +t.slice(0, 2); return `${((h + 11) % 12) + 1}:${t.slice(3, 5)} ${h < 12 ? 'AM' : 'PM'}`; };
const endOf = t => fromMin(mins(t) + CFG.slotMin);
const rng = t => `${t12(t)} – ${t12(endOf(t))}`;
const slotStarts = () => { const o = []; for (let m = CFG.open * 60; m + CFG.slotMin <= CFG.close * 60; m += CFG.slotMin) o.push(fromMin(m)); return o; };
const money = n => '৳' + n.toLocaleString('en-US');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// "Now" in Dhaka (UTC+6) regardless of visitor timezone
function dhakaNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month - 1, d: +p.day, h: +p.hour, min: +p.hour * 60 + +p.minute };
}

/* ---------- Marketing page niceties ---------- */
(() => {
  const nav = $('#nav'); const onScroll = () => nav.classList.toggle('stuck', scrollY > 10); onScroll(); addEventListener('scroll', onScroll, { passive: true });
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
  document.querySelectorAll('.rv').forEach(el => io.observe(el));
  const words = ['⚽ Football', '🏏 Cricket', '🏸 Badminton', '🥅 Futsal', '🏆 Team Tournaments', '🎂 Birthday Events'];
  $('#marquee').innerHTML = [...words, ...words, ...words, ...words].map(w => `<span>${w}</span>`).join('');
  document.addEventListener('click', e => { if (e.target.closest('[data-book]')) openBooking(); });
  // FAQ: one card open at a time; the open one is in focus
  const faq = $('#faqList');
  faq.addEventListener('click', e => {
    const q = e.target.closest('.q'); if (!q) return;
    const item = q.parentElement, wasOpen = item.classList.contains('open');
    faq.querySelectorAll('.qa').forEach(x => { x.classList.remove('open'); x.querySelector('.q').setAttribute('aria-expanded', 'false'); });
    if (!wasOpen) { item.classList.add('open'); q.setAttribute('aria-expanded', 'true'); }
  });
})();

/* ---------- API layer (server, with local fallback if opened as static files) ---------- */
const Api = {
  local: false,
  _store() { try { return JSON.parse(localStorage.getItem('ssa_bookings') || '[]'); } catch { return []; } },
  async availability(date) {
    if (!this.local) {
      try { const r = await fetch('/api/availability?date=' + date); if (r.ok) return (await r.json()).slots; } catch {}
      this.local = true;
    }
    const all = this._store();
    return slotStarts().map(t => ({ time: t, left: Math.max(0, CFG.capacity - all.filter(b => b.date === date && (b.slots || []).includes(t)).length) }));
  },
  async book(payload) {
    if (!this.local) {
      const r = await fetch('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Booking failed'); return j;
    }
    const all = this._store();
    if (payload.slots.some(t => all.some(b => b.date === payload.date && (b.slots || []).includes(t)))) throw new Error('Sorry, one of those slots was just taken.');
    const total = calcTotal(payload.slots.length);
    const rec = { ...payload, id: `SSA-${payload.date.slice(2).replace(/-/g, '')}-${Math.random().toString(16).slice(2, 6).toUpperCase()}`, total, advance: CFG.advance, due: total - CFG.advance };
    all.push(rec); try { localStorage.setItem('ssa_bookings', JSON.stringify(all)); } catch {}
    return { booking: rec, email: { sent: false, offline: true } };
  },
};

/* ---------- Booking widget ---------- */
const S = { step: 0, date: null, times: [], view: null, form: { name: '', email: '', phone: '', guests: 1, notes: '' }, method: 'bKash', booking: null, email: null };
const pane = $('#pane'), overlay = $('#overlay');
let lastFocus = null;
const calcTotal = n => Math.round(CFG.price * n * (n >= CFG.bulkMin ? 1 - CFG.bulkPct / 100 : 1)); // offer: bulkPct% off when booking bulkMin+ slots
const total = () => calcTotal(S.times.length);
const niceDate = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function openBooking() {
  lastFocus = document.activeElement;
  const n = dhakaNow(); Object.assign(S, { step: 0, date: null, times: [], booking: null, view: { y: n.y, m: n.m } });
  overlay.classList.add('open'); document.body.style.overflow = 'hidden'; render();
  setTimeout(() => $('#close').focus(), 50);
}
function closeBooking() { overlay.classList.remove('open'); document.body.style.overflow = ''; lastFocus && lastFocus.focus(); }
$('#close').onclick = closeBooking;
overlay.addEventListener('mousedown', e => { if (e.target === overlay) closeBooking(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.classList.contains('open')) closeBooking(); });
$('#back').onclick = () => go(S.step - 1, true);
function go(step, back) { S.step = step; render(back); }

function summary() {
  const m = [];
  if (S.date) m.push(`<div class="sum">📅 ${niceDate(S.date)}</div>`);
  S.times.forEach(t => m.push(`<div class="sum">🕐 ${rng(t)}</div>`));
  $('#meta').innerHTML = `<div>⏱ ${CFG.slotMin} min per slot</div><div>📍 Strike Sports Arena, Dhaka</div><div>💳 ${money(CFG.price)} per slot</div>` + m.join('');
  $('#payNote').innerHTML = S.times.length
    ? `Pay only <b>${money(CFG.advance)}</b> now to confirm. The remaining <b>${money(total() - CFG.advance)}</b> is due at the venue.`
    : `Pay only <b>${money(CFG.advance)}</b> now to confirm. The balance is due at the venue.`;
}

function render(back) {
  document.querySelectorAll('#stepper i').forEach((el, i) => el.classList.toggle('on', i <= S.step));
  $('#back').classList.toggle('show', S.step > 0 && S.step < 4);
  summary();
  pane.className = 'pane' + (back ? ' back-dir' : ''); pane.style.animation = 'none'; void pane.offsetWidth; pane.style.animation = '';
  [stepDate, stepDetails, stepPay, stepDone][[0, 1, 2, 2, 3][S.step]]();
}

/* Steps: 0 = date + time(s), 1 = details, 2 = payment, 4 = confirmation */
function stepDate() {
  pane.innerHTML = `<h4>Select a Date &amp; Time</h4><div class="cal-layout ${S.date ? '' : 'no-slots'}" id="cl"><div>
    <div class="cal-nav"><button id="pm" aria-label="Previous month">‹</button><span id="mt"></span><button id="nm" aria-label="Next month">›</button></div>
    <div class="cal" id="cal"></div><div class="tz">🌐 Time zone: Bangladesh Standard Time (GMT+6)</div></div><div id="slots"></div></div>
    <div class="step-foot"><span class="foot-info" id="fi"></span><button class="btn btn-primary" id="nextBtn" disabled>Next <span class="arrow">→</span></button></div>`;
  $('#nextBtn').onclick = () => S.times.length && go(1);
  drawCal(); updateFoot(); if (S.date) loadSlots();
}
function updateFoot() {
  const n = S.times.length, nb = $('#nextBtn'); if (!nb) return;
  nb.disabled = !n;
  $('#fi').innerHTML = n ? `<b>${n} slot${n > 1 ? 's' : ''}</b> · ${money(total())}` : (S.date ? 'Pick one or more time slots' : 'Pick a date to see times');
}
function drawCal() {
  const n = dhakaNow(), { y, m } = S.view, first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  const todayIso = iso(n.y, n.m, n.d), max = new Date(n.y, n.m, n.d + CFG.maxDays);
  const lastStart = CFG.close * 60 - CFG.slotMin;
  $('#mt').textContent = `${MONTHS[m]} ${y}`;
  $('#pm').disabled = y === n.y && m === n.m;
  $('#nm').disabled = new Date(y, m + 1, 1) > max;
  let h = DOW.map(d => `<div class="dow">${d}</div>`).join('') + '<div></div>'.repeat(first);
  for (let d = 1; d <= days; d++) {
    const id = iso(y, m, d), past = id < todayIso, far = new Date(y, m, d) > max;
    const todayClosed = id === todayIso && n.min >= lastStart; // no slot left today
    const ok = !past && !far && !todayClosed;
    h += `<button class="day ${ok ? 'ok' : ''} ${id === S.date ? 'sel' : ''} ${id === todayIso ? 'today' : ''}" ${ok ? '' : 'disabled'} data-d="${id}" aria-label="${d} ${MONTHS[m]}">${d}</button>`;
  }
  $('#cal').innerHTML = h;
  $('#pm').onclick = () => { S.view = m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }; drawCal(); };
  $('#nm').onclick = () => { S.view = m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }; drawCal(); };
  $('#cal').onclick = e => {
    const b = e.target.closest('.day.ok'); if (!b) return;
    if (S.date !== b.dataset.d) S.times = []; // slots belong to one day
    S.date = b.dataset.d; $('#cl').classList.remove('no-slots'); drawCal(); summary(); updateFoot(); loadSlots();
  };
}
async function loadSlots() {
  const box = $('#slots'); box.innerHTML = `<div class="slots-col"><h5>Loading…</h5></div>`;
  const date = S.date; let slots;
  try { slots = await Api.availability(date); } catch { slots = []; }
  if (date !== S.date) return;
  const n = dhakaNow(), today = date === iso(n.y, n.m, n.d);
  slots = slots.filter(s => !(today && mins(s.time) <= n.min));
  S.times = S.times.filter(t => slots.some(s => s.time === t && s.left));
  const label = new Date(date + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  box.innerHTML = `<div class="slots-col"><h5>${label}</h5><p class="hint">Tap to select. You can choose more than one.</p>${slots.length ? slots.map(s => `
    <button class="slot ${s.left ? '' : 'full'} ${S.times.includes(s.time) ? 'on' : ''}" data-t="${s.time}" ${s.left ? '' : 'disabled'} aria-pressed="${S.times.includes(s.time)}">${rng(s.time)}</button>`).join('') : '<div class="empty">No times left on this day.</div>'}</div>`;
  summary(); updateFoot();
  box.onclick = e => {
    const b = e.target.closest('.slot'); if (!b || b.disabled) return;
    const t = b.dataset.t, i = S.times.indexOf(t);
    if (i > -1) S.times.splice(i, 1); else S.times.push(t);
    S.times.sort();
    b.classList.toggle('on', i === -1); b.setAttribute('aria-pressed', i === -1);
    summary(); updateFoot();
  };
}

function stepDetails() {
  const f = S.form;
  pane.innerHTML = `<h4>Enter Your Details</h4><form id="df" novalidate>
    <div class="field" data-f="name"><label for="n">Full name *</label><input id="n" autocomplete="name" value="${esc(f.name)}"><div class="msg">Please enter your name.</div></div>
    <div class="field" data-f="email"><label for="e">Email *</label><input id="e" type="email" autocomplete="email" value="${esc(f.email)}" placeholder="Your confirmation will be sent here"><div class="msg">Enter a valid email address.</div></div>
    <div class="field" data-f="phone"><label for="p">Mobile number *</label><div class="phone"><span>🇧🇩 +88</span><input id="p" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="11" placeholder="01XXXXXXXXX" value="${esc(f.phone)}"></div><div class="msg">Enter a valid 11-digit Bangladeshi mobile number.</div></div>
    <div class="field"><label>Number of players</label><div class="stepper-qty"><button type="button" id="gm" aria-label="Fewer">−</button><b id="gv">${f.guests}</b><button type="button" id="gp" aria-label="More">+</button></div></div>
    <div class="field"><label for="no">Anything we should know? (optional)</label><textarea id="no" rows="2" placeholder="Which sport, team name, birthday, special needs…">${esc(f.notes)}</textarea></div>
    <div class="actions"><button class="btn btn-primary" type="submit">Next <span class="arrow">→</span></button></div></form>`;
  const setG = v => { f.guests = Math.min(30, Math.max(1, v)); $('#gv').textContent = f.guests; };
  $('#gm').onclick = () => setG(f.guests - 1); $('#gp').onclick = () => setG(f.guests + 1);
  $('#p').oninput = e => { e.target.value = e.target.value.replace(/\D/g, ''); };
  $('#df').onsubmit = ev => {
    ev.preventDefault();
    f.name = $('#n').value.trim(); f.email = $('#e').value.trim(); f.phone = $('#p').value.trim(); f.notes = $('#no').value.trim();
    const bad = { name: f.name.length < 2, email: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email), phone: !/^01[3-9]\d{8}$/.test(f.phone) };
    document.querySelectorAll('.field[data-f]').forEach(x => x.classList.toggle('err', !!bad[x.dataset.f]));
    const first = Object.keys(bad).find(k => bad[k]); if (first) return $('.field[data-f=' + first + '] input').focus();
    go(2);
  };
  $('#n').focus();
}

function stepPay(error) {
  const M = [['bKash', 'bk', 'Mobile wallet'], ['Nagad', 'ng', 'Mobile wallet'], ['Card', 'cd', 'Visa / Master']], n = S.times.length;
  pane.innerHTML = `<h4>Pay Advance to Confirm</h4>${typeof error === 'string' ? `<div class="err-banner">${esc(error)}</div>` : ''}
    <div class="methods">${M.map(([k, c, s]) => `<button class="method ${S.method === k ? 'on' : ''}" data-m="${k}"><span class="${c}">${k}</span><em>${s}</em></button>`).join('')}</div>
    <div class="bill"><div><span>${n} slot${n > 1 ? 's' : ''} × ${money(CFG.price)}</span><span>${money(CFG.price * n)}</span></div>${n >= CFG.bulkMin ? `<div class="save"><span>🔥 Offer: ${CFG.bulkPct}% off ${CFG.bulkMin}+ slots</span><span>− ${money(CFG.price * n - total())}</span></div>` : ''}
      <div><span>Due at venue</span><span>${money(total() - CFG.advance)}</span></div>
      <div class="pay"><span>Pay now (advance)</span><span>${money(CFG.advance)}</span></div></div>
    <p class="demo">🔒 Demo checkout. No real money is charged. A live bKash / Nagad / SSLCommerz gateway plugs in at this step.</p>
    <div class="actions"><button class="btn btn-primary btn-lg" id="pay">Pay ${money(CFG.advance)} &amp; Confirm</button></div>`;
  pane.onclick = e => { const b = e.target.closest('.method'); if (!b) return; S.method = b.dataset.m; pane.querySelectorAll('.method').forEach(x => x.classList.toggle('on', x === b)); };
  $('#pay').onclick = async () => {
    const btn = $('#pay'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Processing…';
    try {
      await new Promise(r => setTimeout(r, 1100)); // simulated gateway latency
      const res = await Api.book({ date: S.date, slots: S.times, ...S.form, method: S.method });
      S.booking = res.booking; S.email = res.email; pane.onclick = null; go(4);
    } catch (err) {
      if (/taken|passed/i.test(err.message)) { S.times = []; S.step = 0; render(); pane.insertAdjacentHTML('afterbegin', `<div class="err-banner">${esc(err.message)} Please pick again.</div>`); }
      else stepPay(err.message || 'Something went wrong. Please try again.');
    }
  };
}

function stepDone() {
  const b = S.booking;
  const mail = S.email && S.email.sent ? `We've emailed your confirmation to <b>${esc(b.email)}</b>.` : S.email && S.email.offline ? 'This is a live preview, so no real email is sent. Run the full site with <code>npm start</code> to send confirmation emails.' : `Confirmation prepared for <b>${esc(b.email)}</b>.`;
  pane.innerHTML = `<div class="done"><svg class="tick" viewBox="0 0 84 84"><circle cx="42" cy="42" r="40"/><path d="M26 43l11 11 21-23"/></svg>
    <h4>You're booked, ${esc(b.name.split(' ')[0])}!</h4><p>${mail}</p>
    <div class="ticket"><div class="top"><span>Booking ID</span><b>${b.id}</b></div><div class="rows">
      <div><span>Date</span><b>${niceDate(b.date)}</b></div><div><span>Time</span><b class="multi">${b.slots.map(rng).join('<br>')}</b></div>
      <div><span>Players</span><b>${b.guests}</b></div><div><span>Total (${b.slots.length} slot${b.slots.length > 1 ? 's' : ''})</span><b>${money(b.total)}</b></div>
      <div><span>Advance paid (${esc(b.method)})</span><b>${money(b.advance)}</b></div>
      <div class="due"><span>Payment due at venue</span><b>${money(b.due)}</b></div></div></div>
    <div class="actions" style="justify-content:center;margin-top:20px"><button class="btn btn-ghost" id="ics">📅 Add to calendar</button><button class="btn btn-primary" id="fin">Done</button></div></div>`;
  $('#fin').onclick = closeBooking; $('#ics').onclick = () => downloadICS(b);
  confetti();
}

function downloadICS(b) {
  const d = b.date.replace(/-/g, ''), stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const ev = b.slots.flatMap((t, i) => ['BEGIN:VEVENT', `UID:${b.id}-${i}@strikesports`, `DTSTAMP:${stamp}`, `DTSTART;TZID=Asia/Dhaka:${d}T${t.replace(':', '')}00`, `DTEND;TZID=Asia/Dhaka:${d}T${endOf(t).replace(':', '')}00`, `SUMMARY:Strike Sports Arena (${b.id})`, `DESCRIPTION:Payment due at venue: BDT ${b.due}`, 'LOCATION:Strike Sports Arena', 'END:VEVENT']);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Strike Sports Arena//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: b.id + '.ics' }); a.click();
}
function confetti() {
  const box = $('#confetti'), cols = ['#6DF50F', '#0A0C09', '#E0202B', '#FFFFFF', '#58D400']; box.innerHTML = '';
  for (let i = 0; i < 46; i++) { const p = document.createElement('i'); p.style.cssText = `left:${Math.random() * 100}%;background:${cols[i % 5]};animation-duration:${1.6 + Math.random() * 1.6}s;animation-delay:${Math.random() * .5}s`; box.appendChild(p); }
  setTimeout(() => box.innerHTML = '', 4000);
}

/* ---------- Theme toggle ---------- */
(() => {
  const root = document.documentElement;
  try { const t = localStorage.getItem('ssa_theme'); if (t) root.dataset.theme = t; } catch {}
  $('#theme').onclick = () => {
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('ssa_theme', root.dataset.theme); } catch {}
  };
})();

/* ---------- Hero slideshow ---------- */
(() => {
  const slides = [...document.querySelectorAll('#slides .slide')], dots = [...document.querySelectorAll('#slideUi .dot')];
  let i = 0, timer;
  const show = n => { i = (n + slides.length) % slides.length; slides.forEach((s, k) => s.classList.toggle('on', k === i)); dots.forEach((d, k) => d.classList.toggle('on', k === i)); };
  const start = () => { clearInterval(timer); timer = setInterval(() => show(i + 1), 5500); };
  dots.forEach(d => d.onclick = () => { show(+d.dataset.i); start(); });
  document.addEventListener('visibilitychange', () => document.hidden ? clearInterval(timer) : start());
  start();
})();

/* ---------- Login (customer: find my bookings · admin: all bookings) ---------- */
const Auth = {
  token: null, role: 'customer',
  async post(path, body, headers = {}) {
    if (!Api.local) {
      try {
        const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
        const ct = r.headers.get('content-type') || '';
        if (ct.includes('json')) { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Request failed'); return j; }
      } catch (e) { if (e.message && !/fetch|network|Failed/i.test(e.message)) throw e; }
      Api.local = true;
    }
    return this.localPost(path, body);
  },
  localPost(path, body) { // preview mode: bookings live in this browser only
    const all = Api._store();
    if (path === '/api/my-bookings') {
      const ph = String(body.phone || '').replace(/\D/g, '').slice(-11), em = String(body.email || '').trim().toLowerCase();
      return { bookings: all.filter(b => b.email.toLowerCase() === em && String(b.phone).replace(/\D/g, '').slice(-11) === ph) };
    }
    if (path === '/api/admin/login') { if (body.password !== 'admin123') throw new Error('Wrong password.'); return { token: 'local' }; }
    return { bookings: all };
  },
  async adminList() {
    if (Api.local) return this.localPost('/api/admin/bookings', {});
    const r = await fetch('/api/admin/bookings', { headers: { Authorization: 'Bearer ' + this.token } });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Failed'); return j;
  },
};
const loginOv = $('#loginOv'), loginCard = $('#loginCard'), loginBody = $('#loginBody');
const bkCard = b => `<div class="bk"><div class="bk-top"><span class="bk-id">${esc(b.id)}</span><span class="bk-due">Due at venue ${money(b.due)}</span></div>
  <div class="bk-meta"><b>${niceDate(b.date)}</b><br>${b.slots.map(rng).join(' · ')}<br>${b.guests} player${b.guests > 1 ? 's' : ''} · Advance paid ${money(b.advance)}</div></div>`;
function openLogin() { loginOv.classList.add('open'); document.body.style.overflow = 'hidden'; Auth.token = null; showRole(Auth.role); }
function closeLogin() { loginOv.classList.remove('open'); if (!overlay.classList.contains('open')) document.body.style.overflow = ''; }
$('#loginBtn').onclick = openLogin; $('#loginClose').onclick = closeLogin;
loginOv.addEventListener('mousedown', e => { if (e.target === loginOv) closeLogin(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && loginOv.classList.contains('open')) closeLogin(); });
document.querySelectorAll('.tab').forEach(t => t.onclick = () => showRole(t.dataset.role));
function showRole(role) {
  Auth.role = role; loginCard.classList.remove('wide');
  document.querySelectorAll('.tab').forEach(t => { const on = t.dataset.role === role; t.classList.toggle('on', on); t.setAttribute('aria-selected', on); });
  if (role === 'customer') {
    loginBody.innerHTML = `<h4>Find your bookings</h4><p class="sub">Use the email and mobile number you booked with.</p>
      <form id="cf" novalidate><div class="field"><label for="ce">Email</label><input id="ce" type="email" autocomplete="email"></div>
      <div class="field"><label for="cp">Mobile number</label><div class="phone"><span>🇧🇩 +88</span><input id="cp" type="tel" inputmode="numeric" maxlength="11" placeholder="01XXXXXXXXX"></div></div>
      <div id="cerr"></div><button class="btn btn-primary btn-lg" type="submit">Show my bookings</button></form><div id="cout"></div>`;
    $('#cp').oninput = e => { e.target.value = e.target.value.replace(/\D/g, ''); };
    $('#cf').onsubmit = async ev => {
      ev.preventDefault(); $('#cerr').innerHTML = ''; $('#cout').innerHTML = '';
      try {
        const { bookings } = await Auth.post('/api/my-bookings', { email: $('#ce').value, phone: $('#cp').value });
        $('#cout').innerHTML = bookings.length ? `<div class="bk-list" style="margin-top:20px">${bookings.map(bkCard).join('')}</div>` : '<p class="sub" style="margin-top:18px">No bookings found for those details.</p>';
      } catch (e) { $('#cerr').innerHTML = `<div class="err-banner">${esc(e.message)}</div>`; }
    };
  } else {
    loginBody.innerHTML = `<h4>Admin login</h4><p class="sub">Enter the admin password to see every booking.</p>
      <form id="af" novalidate><div class="field"><label for="ap">Password</label><input id="ap" type="password" autocomplete="current-password"></div>
      <div id="aerr"></div><button class="btn btn-primary btn-lg" type="submit">Log in</button></form>
      ${Api.local ? '<p class="hint-demo">Preview mode password: <b>admin123</b></p>' : ''}`;
    $('#af').onsubmit = async ev => {
      ev.preventDefault(); $('#aerr').innerHTML = '';
      try { const r = await Auth.post('/api/admin/login', { password: $('#ap').value }); Auth.token = r.token; await renderAdmin(); }
      catch (e) { $('#aerr').innerHTML = `<div class="err-banner">${esc(e.message)}</div>`; }
    };
  }
}
async function renderAdmin() {
  const { bookings } = await Auth.adminList(); loginCard.classList.add('wide');
  const sum = k => bookings.reduce((a, b) => a + (b[k] || 0), 0);
  const row = b => `<tr><td><b>${esc(b.id)}</b></td><td>${niceDate(b.date)}</td><td>${b.slots.map(rng).join('<br>')}</td><td>${esc(b.name)}<small>${esc(b.phone)} · ${esc(b.email)}</small></td><td>${b.guests}</td><td>${money(b.total)}<small>paid ${money(b.advance)} · due ${money(b.due)}</small></td></tr>`;
  loginBody.innerHTML = `<h4>All bookings</h4><p class="sub">${bookings.length} booking${bookings.length === 1 ? '' : 's'}, sorted by date.</p>
    <div class="stats"><div class="stat"><span>Bookings</span><b>${bookings.length}</b></div><div class="stat"><span>Advance collected</span><b>${money(sum('advance'))}</b></div><div class="stat"><span>Due at venue</span><b>${money(sum('due'))}</b></div></div>
    <div class="field search"><input id="aq" placeholder="Search by ID, name, phone or email" aria-label="Search bookings"></div>
    <div class="tbl"><table><thead><tr><th>ID</th><th>Date</th><th>Slots</th><th>Customer</th><th>Players</th><th>Payment</th></tr></thead><tbody id="atb">${bookings.map(row).join('') || '<tr><td colspan="6">No bookings yet.</td></tr>'}</tbody></table></div>`;
  $('#aq').oninput = e => { const q = e.target.value.toLowerCase(); $('#atb').innerHTML = bookings.filter(b => [b.id, b.name, b.phone, b.email].join(' ').toLowerCase().includes(q)).map(row).join('') || '<tr><td colspan="6">No matches.</td></tr>'; };
}

document.addEventListener('click', e => { if (e.target.closest('[data-login]')) openLogin(); });
