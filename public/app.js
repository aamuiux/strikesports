/* Strike Sports Arena – site interactions + 5-step booking flow */
const CFG = { price: 1500, advance: 500, open: 10, close: 22, slotMin: 90, capacity: 1, maxDays: 90 }; // price is per 90-min slot; advance is one flat amount per booking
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
  const words = ['Football', 'Cricket', 'Badminton', 'Futsal', 'Team Tournaments', 'Birthday Events', 'Book Your Slot'];
  $('#marquee').innerHTML = [...words, ...words].map(w => `<span>${w}</span>`).join('');
  // hero mock calendar
  const g = $('#mockGrid'); let h = DOW.map(d => `<span class="dow">${d[0]}</span>`).join('');
  const av = [2, 3, 4, 5, 9, 10, 11, 12, 16, 17, 18, 19, 23, 24, 25, 26, 30, 31];
  for (let i = 0; i < 2; i++) h += '<span></span>';
  for (let d = 1; d <= 31; d++) h += `<span class="${d === 11 ? 'sel' : av.includes(d) ? 'av' : ''}">${d}</span>`;
  g.innerHTML = h;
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
    const total = CFG.price * payload.slots.length;
    const rec = { ...payload, id: `SSA-${payload.date.slice(2).replace(/-/g, '')}-${Math.random().toString(16).slice(2, 6).toUpperCase()}`, total, advance: CFG.advance, due: total - CFG.advance };
    all.push(rec); try { localStorage.setItem('ssa_bookings', JSON.stringify(all)); } catch {}
    return { booking: rec, email: { sent: false, offline: true } };
  },
};

/* ---------- Booking widget ---------- */
const S = { step: 0, date: null, times: [], view: null, form: { name: '', email: '', phone: '', guests: 1, notes: '' }, method: 'bKash', booking: null, email: null };
const pane = $('#pane'), overlay = $('#overlay');
let lastFocus = null;
const total = () => CFG.price * S.times.length;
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
    <div class="bill"><div><span>${n} slot${n > 1 ? 's' : ''} × ${money(CFG.price)}</span><span>${money(total())}</span></div>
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
