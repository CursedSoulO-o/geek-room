// Geek Room public site: hero update card, events + calendar, accounts, event registration, Instagram feed.
// Everything from the database is put on the page with textContent (never innerHTML), so event names,
// news and captions typed by admins or users can never inject markup.
(() => {
  const D = document;
  const $ = (s, c = D) => c.querySelector(s), $$ = (s, c = D) => [...c.querySelectorAll(s)];
  const G = window.__GR__ || {};
  const S = { events: G.events || [], dates: G.dates || [], news: G.news || [], social: G.social || [], insta: G.insta || '', me: null, mine: {}, tab: 'up', cal: null, sel: null, heroI: 0 };

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const pad = (n) => String(n).padStart(2, '0');

  /* ---------- tiny helpers ---------- */
  function el(tag, attrs, ...kids) {
    const e = D.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : D.createTextNode(kid));
    return e;
  }
  async function api(path, { method = 'GET', body } = {}) {
    const r = await fetch(path, { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'geekroom', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* empty */ }
    if (!r.ok) { const e = new Error((d && d.error) || 'Something went wrong. Please try again.'); e.status = r.status; e.code = d && d.code; throw e; }
    return d;
  }
  let tt;
  const toast = (msg) => { const t = $('#ts'); if (!t) return; t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 4200); };

  const parseD = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
  const toDate = (s) => { const p = parseD(s); return p ? new Date(p.y, p.m - 1, p.d) : null; };
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayS = () => ymd(new Date());
  const longDate = (s) => { const d = toDate(s); return d ? `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}` : 'Date to be announced'; };
  const parseTime = (t) => { const m = String(t || '').match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i); if (!m) return null; let h = +m[1]; const mi = +(m[2] || 0), ap = (m[3] || '').toLowerCase(); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; return h > 23 || mi > 59 ? null : h * 60 + mi; };
  const startAt = (ev) => { const d = toDate(ev.date); if (!d) return null; const t = parseTime(ev.time); if (t != null) d.setHours(Math.floor(t / 60), t % 60); return d; };
  const who = () => (S.me && (S.me.user ? { kind: 'user', name: S.me.user.name, email: S.me.user.email } : S.me.member ? { kind: 'member', name: S.me.member.display_name, email: '' } : null)) || null;

  /* ---------- event helpers ---------- */
  const byDate = (a, b) => (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : 0;
  const upcoming = () => S.events.filter((e) => e.state !== 'past').sort(byDate);
  const past = () => S.events.filter((e) => e.state === 'past').sort((a, b) => byDate(b, a));
  const canReg = (e) => e.state === 'open' || e.state === 'full';
  const chip = (e) => {
    const m = S.mine[e.id];
    if (m === 'registered') return el('span', { class: 'gx-chip mine' }, 'Registered');
    if (m === 'attended') return el('span', { class: 'gx-chip mine' }, 'Attended');
    if (m === 'waitlist') return el('span', { class: 'gx-chip wait' }, 'Waitlist');
    if (e.state === 'open') return el('span', { class: 'gx-chip open' }, 'Registration open');
    if (e.state === 'full') return el('span', { class: 'gx-chip full' }, 'Full');
    if (e.state === 'closed') return el('span', { class: 'gx-chip closed' }, 'Closed');
    if (e.state === 'past') return el('span', { class: 'gx-chip past' }, 'Past');
    return null;
  };
  const spots = (e) => (e.capacity ? el('div', { class: 'sp' }, el('div', {}, el('span', {}, `${e.taken} of ${e.capacity} spots taken`), el('span', {}, e.spots_left ? `${e.spots_left} left` : 'Waitlist')),
    el('div', { class: 'gx-bar' + (e.spots_left <= Math.ceil(e.capacity * 0.15) ? ' hot' : '') }, el('i', { style: `width:${Math.min(100, Math.round((e.taken / e.capacity) * 100))}%` }))) : null);
  const meta = (e) => [e.time, e.venue].filter(Boolean).join('  /  ');

  /* ---------- dialogs ---------- */
  let locks = 0, lockedByUs = false;
  function modal(build, { wide = false, bare = false, cls = '', label = 'Dialog', onClose } = {}) {
    const ov = el('div', { class: 'gx-ov ' + cls }), prev = D.activeElement;
    const close = () => {
      if (!ov.isConnected) return;
      D.removeEventListener('keydown', key, true); ov.classList.remove('on'); setTimeout(() => ov.remove(), 260);
      if (onClose) onClose();
      if (--locks <= 0) { locks = 0; if (lockedByUs) { D.body.classList.remove('lock'); lockedByUs = false; } }
      if (prev && prev.focus) try { prev.focus({ preventScroll: true }); } catch { /* gone */ }
    };
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      const f = $$('a[href],button:not([disabled]),input:not([disabled]),select,textarea,iframe', ov).filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && D.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && D.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    const xbtn = el('button', { class: 'gx-x', type: 'button', 'aria-label': 'Close', onclick: close }, '×');
    const box = bare ? el('div', { class: 'gx-ovbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': label }) : el('div', { class: 'gx-dlg' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': label });
    const api_ = { close, box, ov, set: (...kids) => { box.replaceChildren(...kids.flat(Infinity).filter(Boolean)); if (!bare) box.prepend(xbtn); else ov.append(xbtn); } };
    api_.set(build(api_));
    ov.append(box); if (bare) ov.append(xbtn);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov || (bare && e.target === box)) close(); });
    D.body.append(ov); D.addEventListener('keydown', key, true);
    if (++locks === 1 && !D.body.classList.contains('lock')) { D.body.classList.add('lock'); lockedByUs = true; }
    requestAnimationFrame(() => ov.classList.add('on'));
    setTimeout(() => { const f = $('input:not([readonly]),select,textarea', box) || $('.gx-btn', box) || xbtn; if (f) f.focus({ preventScroll: true }); }, 120);
    return api_;
  }
  const confirmDlg = (title, text, label) => new Promise((resolve) => {
    let done = false; const fin = (v) => { if (!done) { done = true; resolve(v); } };
    modal((mm) => [el('h2', {}, title), el('p', { class: 'sub' }, text), el('div', { class: 'acts' },
      el('button', { class: 'gx-btn dng', type: 'button', onclick: () => { fin(true); mm.close(); } }, label),
      el('button', { class: 'gx-btn ghost', type: 'button', onclick: () => { fin(false); mm.close(); } }, 'Keep it'))], { label: title, onClose: () => fin(false) });
  });

  /* ---------- add to calendar (.ics) ---------- */
  function downloadIcs(ev) {
    const p = parseD(ev.date); if (!p) return;
    const t = parseTime(ev.time), esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
    const d0 = new Date(p.y, p.m - 1, p.d), f = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    let a, b;
    if (t != null) { const s = new Date(p.y, p.m - 1, p.d, Math.floor(t / 60), t % 60), e = new Date(s.getTime() + 2 * 3600e3); const g = (d) => `${f(d)}T${pad(d.getHours())}${pad(d.getMinutes())}00`; a = `DTSTART:${g(s)}`; b = `DTEND:${g(e)}`; }
    else { const n = new Date(d0); n.setDate(n.getDate() + 1); a = `DTSTART;VALUE=DATE:${f(d0)}`; b = `DTEND;VALUE=DATE:${f(n)}`; }
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Geek Room//Events//EN', 'BEGIN:VEVENT', `UID:${ev.id}@geekroom`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`, a, b,
      `SUMMARY:${esc(ev.title)}`, `LOCATION:${esc(ev.venue)}`, `DESCRIPTION:${esc(ev.description)}`, 'END:VEVENT', 'END:VCALENDAR'];
    const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
    const a_ = el('a', { href: url, download: ev.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.ics' });
    D.body.append(a_); a_.click(); a_.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /* ---------- accounts ---------- */
  function openAuth({ reason, then, mode: start = 'login' } = {}) {
    let mode = start;
    const build = (mm) => {
      const err = el('p', { class: 'gx-err', role: 'alert' }), okBox = el('div');
      const name = el('input', { type: 'text', autocomplete: 'name', maxlength: 80, required: true }), email = el('input', { type: 'email', autocomplete: 'email', maxlength: 120, required: true });
      const pw = el('input', { type: 'password', autocomplete: mode === 'signup' ? 'new-password' : 'current-password', maxlength: 100, required: true });
      const submit = el('button', { class: 'gx-btn', type: 'submit' });
      const f = el('form', { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); err.textContent = ''; okBox.replaceChildren(); submit.disabled = true;
        try {
<<<<<<< HEAD
<<<<<<< HEAD
          if (mode === 'signup') {
            await api('/api/auth/signup', { method: 'POST', body: { name: name.value, email: email.value, password: pw.value } });
            mm.close(); await load(); toast('Account created. You are signed in.'); if (then) then();
=======
<<<<<<< HEAD
          if (mode === 'signup') {
            await api('/api/auth/signup', { method: 'POST', body: { name: name.value, email: email.value, password: pw.value } });
            mm.close(); await load(); toast('Account created. You are signed in.'); if (then) then();
=======
          if (mode === 'forgot') { await api('/api/auth/forgot', { method: 'POST', body: { email: email.value } }); okBox.append(el('div', { class: 'gx-ok' }, 'If that address has an account, a reset link is on its way. Check your inbox.')); }
          else if (mode === 'signup') {
            const r = await api('/api/auth/signup', { method: 'POST', body: { name: name.value, email: email.value, password: pw.value } });
            if (r.confirm) { okBox.append(el('div', { class: 'gx-ok' }, el('b', {}, 'Check your email'), 'We sent a link to confirm your address. Open it, then come back and log in.')); }
            else { mm.close(); await load(); toast('Account created. You are signed in.'); if (then) then(); }
>>>>>>> origin/main
>>>>>>> origin/main
=======
          if (mode === 'signup') {
            await api('/api/auth/signup', { method: 'POST', body: { name: name.value, email: email.value, password: pw.value } });
            mm.close(); await load(); toast('Account created. You are signed in.'); if (then) then();
>>>>>>> 5616128 (ai_chat_bot)
          } else {
            await api('/api/auth/login', { method: 'POST', body: { email: email.value, password: pw.value } });
            mm.close(); await load(); toast('Signed in'); if (then) then();
          }
        } catch (x) { err.textContent = x.message; }
        submit.disabled = false;
      } },
        mode === 'signup' ? el('label', { class: 'gx-f' }, el('span', {}, 'Your name'), name) : null,
        el('label', { class: 'gx-f' }, el('span', {}, 'Email'), email),
<<<<<<< HEAD
<<<<<<< HEAD
=======
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 5616128 (ai_chat_bot)
        el('label', { class: 'gx-f' }, el('span', {}, 'Password'), pw, mode === 'signup' ? el('small', {}, 'At least 8 characters') : null),
        err, okBox, submit);
      submit.textContent = mode === 'signup' ? 'Create account' : 'Log in';
      const tabs = el('div', { class: 'gx-tabs2', role: 'tablist' },
        ['login', 'signup'].map((k) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(mode === k), onclick: () => { mode = k; mm.set(build(mm)); } }, k === 'login' ? 'Log in' : 'Create account')));
      return [
        el('h2', {}, 'Join to register'),
        el('p', { class: 'sub' }, reason || 'Free account. Takes a minute.'),
        tabs,
        f,
        mode === 'login' ? el('p', { class: 'note', style: 'margin:1rem 0 0' }, 'Forgot your password? Ask a Geek Room admin to reset it for you.') : null,
<<<<<<< HEAD
<<<<<<< HEAD
=======
=======
        mode !== 'forgot' ? el('label', { class: 'gx-f' }, el('span', {}, 'Password'), pw, mode === 'signup' ? el('small', {}, 'At least 8 characters') : null) : null,
        err, okBox, submit);
      submit.textContent = mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Log in';
      const tabs = el('div', { class: 'gx-tabs2', role: 'tablist' },
        ['login', 'signup'].map((k) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(mode === k || (mode === 'forgot' && k === 'login')), onclick: () => { mode = k; mm.set(build(mm)); } }, k === 'login' ? 'Log in' : 'Create account')));
      return [
        el('h2', {}, mode === 'forgot' ? 'Reset password' : 'Join to register'),
        el('p', { class: 'sub' }, reason || 'Free account. Takes a minute.'),
        tabs,
        S.me && S.me.google && mode !== 'forgot' ? [el('a', { class: 'gx-btn ghost', href: '/api/auth/google', style: 'width:100%' }, 'Continue with Google'), el('div', { class: 'gx-or' }, 'or use email')] : null,
        f,
        mode === 'login' ? el('p', { style: 'margin:1rem 0 0' }, el('button', { class: 'gx-link', type: 'button', onclick: () => { mode = 'forgot'; mm.set(build(mm)); } }, 'Forgot your password?')) : null,
        mode === 'forgot' ? el('p', { style: 'margin:1rem 0 0' }, el('button', { class: 'gx-link', type: 'button', onclick: () => { mode = 'login'; mm.set(build(mm)); } }, '← Back to log in')) : null,
>>>>>>> origin/main
>>>>>>> origin/main
=======
>>>>>>> 5616128 (ai_chat_bot)
        el('p', { class: 'note' }, 'Club member? Log in via the ', el('a', { href: '/member', class: 'gx-link' }, 'member panel'), ' and register there.'),
      ];
    };
    return modal(build, { label: 'Log in or create an account' });
  }

  /* ---------- my registrations / account ---------- */
  async function openMine() {
    const m = modal(() => [el('h2', {}, 'My registrations'), el('p', { class: 'sub' }, 'Loading…')], { label: 'My registrations' });
    try {
      const list = await api('/api/my/registrations');
      const body = list.length ? list.map((r) => el('div', { class: 'gx-reg' },
        el('div', {}, el('b', {}, r.event.title), el('small', {}, [r.event.date ? longDate(r.event.date) : 'Date to be announced', r.event.time, r.event.venue].filter(Boolean).join('  /  ')),
          r.team_name ? el('small', {}, 'Team: ' + r.team_name) : null),
        el('div', { style: 'display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;justify-content:flex-end' }, el('span', { class: 'gx-chip ' + (r.status === 'waitlist' ? 'wait' : 'mine') }, r.status === 'waitlist' ? 'Waitlist' : r.status === 'attended' ? 'Attended' : 'Registered'),
          (r.event.date || '9999') >= todayS() && r.status !== 'attended' ? el('button', { class: 'gx-btn dng sm', type: 'button', onclick: async () => { m.close(); await cancelReg({ id: r.event_id, title: r.event.title }); } }, 'Cancel') : null)))
        : [el('p', { class: 'sub' }, 'Nothing yet.')];
      m.set(el('h2', {}, 'My registrations'), body);
    } catch (e) { m.set(el('h2', {}, 'My registrations'), el('p', { class: 'gx-err' }, e.message)); }
  }
<<<<<<< HEAD
<<<<<<< HEAD
=======
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 5616128 (ai_chat_bot)
  function openPassword() {
    modal((mm) => {
      const err = el('p', { class: 'gx-err', role: 'alert' });
      const cur = el('input', { type: 'password', autocomplete: 'current-password', maxlength: 100, required: true }), nxt = el('input', { type: 'password', autocomplete: 'new-password', maxlength: 100, required: true });
      const submit = el('button', { class: 'gx-btn', type: 'submit' }, 'Save new password');
      return [el('h2', {}, 'Change password'), el('form', { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); err.textContent = ''; submit.disabled = true;
        try { await api('/api/auth/password', { method: 'POST', body: { current: cur.value, next: nxt.value } }); mm.close(); toast('Password changed'); } catch (x) { err.textContent = x.message; }
        submit.disabled = false;
      } }, el('label', { class: 'gx-f' }, el('span', {}, 'Current password'), cur), el('label', { class: 'gx-f' }, el('span', {}, 'New password'), nxt, el('small', {}, 'At least 8 characters')), err, submit)];
    }, { label: 'Change password' });
  }
<<<<<<< HEAD
<<<<<<< HEAD
=======
=======
>>>>>>> origin/main
>>>>>>> origin/main
=======
>>>>>>> 5616128 (ai_chat_bot)
  function openAccount() {
    const w = who();
    if (!w) return openAuth({});
    modal((mm) => [el('h2', {}, w.name), el('p', { class: 'sub' }, w.kind === 'member' ? 'Geek Room member' : w.email),
      el('div', { class: 'acts' },
        el('button', { class: 'gx-btn', type: 'button', onclick: () => { mm.close(); openMine(); } }, 'My registrations'),
        w.kind === 'member' ? el('a', { class: 'gx-btn ghost', href: '/member' }, 'Member panel') : null,
<<<<<<< HEAD
<<<<<<< HEAD
        w.kind === 'user' ? el('button', { class: 'gx-btn ghost', type: 'button', onclick: () => { mm.close(); openPassword(); } }, 'Change password') : null,
=======
<<<<<<< HEAD
        w.kind === 'user' ? el('button', { class: 'gx-btn ghost', type: 'button', onclick: () => { mm.close(); openPassword(); } }, 'Change password') : null,
=======
>>>>>>> origin/main
>>>>>>> origin/main
=======
        w.kind === 'user' ? el('button', { class: 'gx-btn ghost', type: 'button', onclick: () => { mm.close(); openPassword(); } }, 'Change password') : null,
>>>>>>> 5616128 (ai_chat_bot)
        el('button', { class: 'gx-btn ghost', type: 'button', onclick: async () => { await api('/api/auth/logout', { method: 'POST', body: {} }); mm.close(); S.mine = {}; await load(); toast('Signed out'); } }, 'Log out'))], { label: 'Your account' });
  }
  function renderAcct() {
    const w = who(), t = w ? w.name.split(' ')[0] : 'Sign in';
    const b = $('#gxAcct'); if (b) b.textContent = t;
    const bm = $('#gxAcctM'); if (bm) bm.textContent = w ? 'Account: ' + t : 'Sign in';
  }

  /* ---------- event dialog + registration ---------- */
  async function cancelReg(ev) {
    if (!(await confirmDlg('Cancel registration?', `You will give up your spot for “${ev.title}”. You can register again later if spots are free.`, 'Cancel registration'))) return;
    try { await api(`/api/events/${ev.id}/register`, { method: 'DELETE' }); await load(); toast('Registration cancelled'); } catch (e) { toast(e.message); }
  }
  function startRegister(ev) {
    if (!who()) return openAuth({ reason: `Log in or create a free account to register for “${ev.title}”.`, then: () => startRegister(S.events.find((x) => x.id === ev.id) || ev) });
    openRegister(ev);
  }
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function openRegister(ev) {
    const w = who(), waitlist = ev.state === 'full', team = ev.team_max > 1;
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('gr_reg') || '{}') || {}; } catch { saved = {}; }
    const v = { name: w.name || '', email: w.email || '', phone: saved.phone || '', enrollment: saved.enrollment || '', course: saved.course || '', note: '', team_name: '', tms: team ? [{ name: '', email: '' }] : [] };
    const steps = team ? ['Details', 'Team', 'Confirm'] : ['Details', 'Confirm'];
    let step = 0, busy = false, fe = {}, banner = '';
    const dlg = modal(() => [], { wide: true, label: `Register for ${ev.title}` });
    const field = (key, label, attrs, hint, host = v) => {
      const inp = el(attrs.tag || 'input', { ...attrs, tag: null, value: attrs.tag === 'textarea' ? null : host[key], oninput: (e) => { host[key] = e.target.value; e.target.removeAttribute('aria-invalid'); const m = e.target.parentNode.querySelector('.gx-fe'); if (m) m.textContent = ''; } });
      if (attrs.tag === 'textarea') inp.value = host[key];
      fe[key] = inp;
      return el('label', { class: 'gx-f' }, el('span', {}, label), inp, hint ? el('small', {}, hint) : null, el('em', { class: 'gx-fe', role: 'alert' }, ''));
    };
    const bad = (inp, msg) => { inp.setAttribute('aria-invalid', 'true'); const m = inp.parentNode.querySelector('.gx-fe'); if (m) m.textContent = msg; return inp; };
    const check = (name) => {
      let first = null; const mark = (inp, msg) => { const x = bad(inp, msg); first = first || x; };
      if (name === 'Details') {
        if (v.name.trim().length < 2) mark(fe.name, 'Enter your full name');
        if (!EMAIL_RE.test(v.email.trim())) mark(fe.email, 'Enter a valid email address');
        const digits = v.phone.replace(/\D/g, '');
        if (v.phone.trim() && (digits.length < 8 || digits.length > 15 || /[^+()\d\s-]/.test(v.phone))) mark(fe.phone, 'Enter a valid phone number');
      }
      if (name === 'Team') {
        if (v.team_name.trim().length < 2) mark(fe.team_name, 'Give your team a name');
        const seen = new Set([v.email.trim().toLowerCase()]);
        v.tms.forEach((t, i) => {
          const n = fe['tn' + i], e = fe['te' + i], em = t.email.trim().toLowerCase();
          if (!t.name.trim() && !em) return;
          if (t.name.trim().length < 2) mark(n, 'Add a name');
          if (em && !EMAIL_RE.test(em)) mark(e, 'Check this email');
          else if (em && seen.has(em)) mark(e, 'Already used in this team');
          if (em) seen.add(em);
        });
      }
      if (first) first.focus();
      return !first;
    };
    const stepper = () => el('ol', { class: 'gx-steps', 'aria-label': 'Progress' }, steps.map((n, i) => el('li', { class: i < step ? 'done' : i === step ? 'on' : '', 'aria-current': i === step ? 'step' : null }, el('b', {}, i < step ? '✓' : String(i + 1)), el('span', {}, n))));
    const head = () => [el('h2', {}, waitlist ? 'Join the waitlist' : 'Register'), el('p', { class: 'sub' }, `${ev.title}${ev.date ? '  /  ' + longDate(ev.date) : ''}`), stepper()];
    const nav = (next, label) => el('div', { class: 'acts' }, el('button', { class: 'gx-btn', type: 'submit', disabled: busy }, label), step > 0 ? el('button', { class: 'gx-btn ghost', type: 'button', onclick: () => { step--; paint(); } }, 'Back') : el('button', { class: 'gx-btn ghost', type: 'button', onclick: dlg.close }, 'Cancel'));
    function viewDetails() {
      fe = {};
      return el('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (check('Details')) { step++; paint(); } } },
        el('div', { class: 'gx-g2' }, field('name', 'Full name', { type: 'text', maxlength: 80, autocomplete: 'name' }), field('email', 'Email', { type: 'email', maxlength: 120, autocomplete: 'email', readonly: w.kind === 'user' }, w.kind === 'user' ? 'From your account' : null)),
        el('div', { class: 'gx-g2' }, field('phone', 'Phone', { type: 'tel', maxlength: 20, autocomplete: 'tel', placeholder: '+91 98765 43210' }), field('enrollment', 'Enrollment no.', { type: 'text', maxlength: 30 })),
        field('course', 'Course and year', { type: 'text', maxlength: 60, placeholder: 'BCA, 1st year' }),
        nav(true, team ? 'Continue' : 'Review'));
    }
    function viewTeam() {
      fe = {};
      const rows = el('div');
      const draw = () => {
        fe = { team_name: fe.team_name };
        rows.replaceChildren(...v.tms.map((t, i) => {
          const n = el('input', { type: 'text', maxlength: 80, placeholder: `Teammate ${i + 2} name`, 'aria-label': `Teammate ${i + 2} name`, value: t.name, oninput: (e) => { t.name = e.target.value; e.target.removeAttribute('aria-invalid'); } });
          const m = el('input', { type: 'email', maxlength: 120, placeholder: 'Email (optional)', 'aria-label': `Teammate ${i + 2} email`, value: t.email, oninput: (e) => { t.email = e.target.value; e.target.removeAttribute('aria-invalid'); const x = e.target.parentNode.querySelector('.gx-fe'); if (x) x.textContent = ''; } });
          fe['tn' + i] = n; fe['te' + i] = m;
          return el('div', { class: 'gx-tm' }, el('div', {}, n), el('div', {}, m, el('em', { class: 'gx-fe', role: 'alert' })), el('button', { class: 'gx-btn ghost sm', type: 'button', 'aria-label': `Remove teammate ${i + 2}`, onclick: () => { v.tms.splice(i, 1); draw(); } }, 'Remove'));
        }));
        addBtn.style.display = v.tms.length >= ev.team_max - 1 ? 'none' : '';
        count.textContent = `${v.tms.length + 1} of ${ev.team_max} in your team`;
      };
      const count = el('small', { class: 'gx-cnt' }), addBtn = el('button', { class: 'gx-btn ghost sm', type: 'button', onclick: () => { v.tms.push({ name: '', email: '' }); draw(); const l = fe['tn' + (v.tms.length - 1)]; if (l) l.focus(); } }, '+ Add teammate');
      const f = el('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (check('Team')) { step++; paint(); } } },
        el('div', { class: 'gx-team' }, field('team_name', 'Team name', { type: 'text', maxlength: 50, placeholder: 'Null Pointers' }, 'You are the team lead. Teammates can also register separately with the same team name.'),
          el('div', { class: 'gx-tmh' }, el('span', {}, 'Teammates'), count), rows, addBtn), nav(true, 'Review'));
      draw(); return f;
    }
    function viewConfirm() {
      fe = {};
      const rowsKv = [['Name', v.name], ['Email', v.email], v.phone && ['Phone', v.phone], v.enrollment && ['Enrollment', v.enrollment], v.course && ['Course', v.course], team && ['Team', v.team_name],
        team && v.tms.some((t) => t.name.trim()) && ['Teammates', v.tms.filter((t) => t.name.trim()).map((t) => t.name.trim()).join(', ')]].filter(Boolean);
      const err = el('p', { class: 'gx-err', role: 'alert' }, banner);
      return el('form', { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); if (busy) return; busy = true; err.textContent = ''; const btn = $('button[type=submit]', e.target); btn.disabled = true; btn.textContent = 'Saving…';
        try {
          const r = await api(`/api/events/${ev.id}/register`, { method: 'POST', body: { name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim(), enrollment: v.enrollment.trim(), course: v.course.trim(), note: v.note.trim(),
            team_name: v.team_name.trim(), team_members: v.tms.filter((t) => t.name.trim()).map((t) => ({ name: t.name.trim(), email: t.email.trim() })) } });
          try { localStorage.setItem('gr_reg', JSON.stringify({ phone: v.phone.trim(), enrollment: v.enrollment.trim(), course: v.course.trim() })); } catch { /* private mode */ }
          await load(); busy = false; done(r);
        } catch (x) {
          busy = false;
          if (x.code === 'login_required') { dlg.close(); return openAuth({ then: () => startRegister(ev) }); }
          banner = x.message; if (x.status === 409 || x.status === 400) await load().catch(() => {});
          paint();
        }
      } },
        el('dl', { class: 'kv sum' }, rowsKv.map(([k, val]) => [el('dt', {}, k), el('dd', {}, val)])),
        field('note', 'Note (optional)', { tag: 'textarea', maxlength: 300, rows: 2, placeholder: 'Food, accessibility, questions' }),
        err, nav(false, waitlist ? 'Join the waitlist' : 'Confirm registration'));
    }
    function done(r) {
      const listed = r.status === 'registered', id = String((r.registration && r.registration.id) || '').replace(/-/g, '').slice(0, 8).toUpperCase();
      dlg.set(el('h2', {}, listed ? 'You are in' : 'You are on the waitlist'),
        el('div', { class: 'gx-tkt' + (listed ? '' : ' wait') },
          el('div', { class: 'tk-top' }, el('small', {}, listed ? 'Confirmed' : 'Waitlist'), id ? el('small', {}, 'ID ' + id) : null),
          el('h3', {}, ev.title),
          el('div', { class: 'tk-mid' }, el('span', {}, longDate(ev.date)), ev.time ? el('span', {}, ev.time) : null, ev.venue ? el('span', {}, ev.venue) : null),
          el('div', { class: 'tk-bot' }, el('b', {}, v.name), team && v.team_name ? el('span', {}, 'Team ' + v.team_name) : null)),
        !listed ? el('p', { class: 'note' }, 'The event is full. If a spot opens you move up automatically.') : null,
        el('div', { class: 'acts' }, ev.date ? el('button', { class: 'gx-btn', type: 'button', onclick: () => downloadIcs(ev) }, 'Add to calendar') : null, el('button', { class: 'gx-btn ghost', type: 'button', onclick: () => { dlg.close(); openMine(); } }, 'My registrations'), el('button', { class: 'gx-btn ghost', type: 'button', onclick: dlg.close }, 'Close')));
    }
    function paint() {
      const name = steps[step];
      dlg.set(head(), name === 'Details' ? viewDetails() : name === 'Team' ? viewTeam() : viewConfirm());
      banner = '';
      setTimeout(() => { const f = $('input:not([readonly]),textarea', dlg.box); if (f) f.focus({ preventScroll: true }); }, 60);
    }
    paint();
  }
  function openEvent(ev) {
    modal((mm) => {
      const mine = S.mine[ev.id], c = chip(ev);
      const acts = el('div', { class: 'acts' });
      if (!mine && canReg(ev)) acts.append(el('button', { class: 'gx-btn', type: 'button', onclick: () => { mm.close(); startRegister(ev); } }, ev.state === 'full' ? 'Join the waitlist' : 'Register now'));
      if (mine && ev.state !== 'past') acts.append(el('button', { class: 'gx-btn dng', type: 'button', onclick: () => { mm.close(); cancelReg(ev); } }, 'Cancel registration'));
      if (ev.date && ev.state !== 'past') acts.append(el('button', { class: 'gx-btn ghost', type: 'button', onclick: () => downloadIcs(ev) }, 'Add to calendar'));
      const msg = mine ? (mine === 'waitlist' ? 'You are on the waitlist. You move up automatically if a spot opens.' : mine === 'attended' ? 'Thanks for coming.' : 'You are registered for this event.')
        : ev.state === 'closed' ? 'Registration for this event has closed.' : ev.state === 'none' ? 'Registration is not open for this event. Check back later.' : ev.state === 'past' ? 'This event has finished.' : null;
      return [el('div', { style: 'display:flex;gap:.5rem;flex-wrap:wrap;margin-right:2.6rem' }, el('span', { class: 'gx-chip', style: 'color:var(--tq)' }, ev.type), c),
        el('h2', {}, ev.title),
        el('dl', { class: 'kv' }, el('dt', {}, 'Date'), el('dd', {}, longDate(ev.date)), ev.time ? [el('dt', {}, 'Time'), el('dd', {}, ev.time)] : null, ev.venue ? [el('dt', {}, 'Venue'), el('dd', {}, ev.venue)] : null,
          ev.capacity ? [el('dt', {}, 'Spots'), el('dd', {}, ev.spots_left ? `${ev.spots_left} of ${ev.capacity} left` : `Full (${ev.capacity}). Waitlist open`)] : null,
          ev.team_max > 1 ? [el('dt', {}, 'Teams'), el('dd', {}, `Up to ${ev.team_max} people`)] : null,
          ev.state === 'open' && ev.deadline ? [el('dt', {}, 'Register by'), el('dd', {}, longDate(ev.deadline))] : null),
        ev.description ? el('p', { class: 'desc' }, ev.description) : null,
<<<<<<< HEAD
=======
        ev.recap ? [el('h3', { style: 'margin:1rem 0 .3rem;font-size:.8rem;letter-spacing:.1em;text-transform:uppercase' }, 'Recap'), el('p', { class: 'desc', style: 'white-space:pre-line' }, ev.recap)] : null,
>>>>>>> 5616128 (ai_chat_bot)
        msg ? el('div', { class: 'gx-ok' + (mine === 'waitlist' ? ' wait' : '') }, msg) : null, acts];
    }, { label: ev.title });
  }

  /* ---------- hero panel: registration open > latest news > welcome ---------- */
  function heroItems() {
    return [...upcoming().filter(canReg).map((e) => ({ t: 'event', e })), ...S.news.map((n) => ({ t: 'news', n }))];
  }
  const shortD = (s) => { const d = toDate(s); return d ? `${pad(d.getDate())} ${MON[d.getMonth()].toUpperCase()}` : 'TBA'; };
  let heroTimer = null;
  function renderHero(animate) {
    const box = $('#gxLive'); if (!box) return;
    const items = heroItems(); if (S.heroI >= items.length) S.heroI = 0;
    const it = items[S.heroI];
    let label, body;
    if (it && it.t === 'event') {
      const e = it.e, mine = S.mine[e.id], d = toDate(e.date);
      label = e.state === 'full' ? 'Registration full' : 'Registration open';
      body = [
        el('div', { class: 'lv-ev' }, el('div', { class: 'lv-d' }, el('b', {}, d ? pad(d.getDate()) : '--'), el('span', {}, d ? `${MON[d.getMonth()]} ${d.getFullYear()}` : 'TBA')),
          el('div', {}, el('h3', {}, e.title), el('div', { class: 'mt' }, el('span', {}, [e.time, e.venue].filter(Boolean).join('  /  ')), e.team_max > 1 ? el('span', {}, `Teams of up to ${e.team_max}`) : null))),
        spots(e),
        el('div', { class: 'acts' }, mine ? el('span', { class: 'gx-chip mine', style: 'align-self:center' }, mine === 'waitlist' ? 'On the waitlist' : 'You are registered') : el('button', { class: 'gx-btn sm', type: 'button', onclick: () => startRegister(e) }, e.state === 'full' ? 'Join waitlist' : 'Register now'),
          el('button', { class: 'gx-btn ghost sm', type: 'button', onclick: () => openEvent(e) }, 'Details'))];
    } else if (it) {
      const n = it.n, d = n.at ? new Date(n.at) : null; label = 'Latest update';
      body = [d && !isNaN(d) ? el('div', { class: 'lv-d' }, el('span', {}, `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`)) : null, el('h3', {}, n.title), n.body ? el('p', {}, n.body) : null,
        n.link ? el('div', { class: 'acts' }, el('a', { class: 'gx-btn sm', href: n.link, target: '_blank', rel: 'noopener noreferrer' }, (n.label || 'Read more') + ' ↗')) : null];
    } else {
      label = 'Welcome';
      body = [el('h3', {}, 'Join the room'), el('p', {}, 'Hackathons, workshops and late-night builds at BVIMR.'), el('div', { class: 'acts' }, el('a', { class: 'gx-btn sm', href: '#contact' }, 'Say hello'))];
    }
    const others = items.map((x, i) => ({ x, i })).filter((o) => o.i !== S.heroI).slice(0, 3);
    const list = others.length ? el('ul', { class: 'lv-l' }, others.map((o) => el('li', {}, el('button', { type: 'button', onclick: () => { S.heroI = o.i; renderHero(true); } },
      el('span', { class: 'k' }, o.x.t === 'event' ? shortD(o.x.e.date) : 'News'), el('span', { class: 't' }, o.x.t === 'event' ? o.x.e.title : o.x.n.title), el('span', { 'aria-hidden': 'true' }, '→'))))) : null;
    const bar = items.length > 1 && !reduce ? el('div', { class: 'lv-bar', 'aria-hidden': 'true' }, el('i')) : null;
    const b = el('div', { class: 'lv-b' }, body);
    box.replaceChildren(el('div', { class: 'lv-h' }, el('span', { class: 'lv-dot', 'aria-hidden': 'true' }), el('span', {}, label), items.length > 1 ? el('span', { class: 'lv-n' }, `${S.heroI + 1}/${items.length}`) : null), b, list, bar);
    if (animate && !reduce) { b.classList.add('sw'); }
    clearTimeout(heroTimer);
    if (bar) {
      requestAnimationFrame(() => bar.classList.add('run'));
      heroTimer = setTimeout(function next() {
        if (D.hidden || locks || box.matches(':hover') || box.contains(D.activeElement)) { heroTimer = setTimeout(next, 1500); return; }
        S.heroI = (S.heroI + 1) % items.length; renderHero(true);
      }, 7000);
    }
  }

  /* ---------- events: next up ---------- */
  let cdTimer = null;
  function renderNext() {
    const box = $('#gxNx'); if (!box) return;
    const e = upcoming().find((x) => x.date) || upcoming()[0];
    clearInterval(cdTimer);
    if (!e) { box.className = 'gx-nx none'; box.replaceChildren(el('div', { class: 'lab' }, 'Next up'), el('h3', {}, 'Nothing scheduled yet')); return; }
    const d = toDate(e.date), mine = S.mine[e.id];
    box.className = 'gx-nx';
    const cd = el('div', { class: 'cd', 'aria-hidden': 'true' }, ['Days', 'Hrs', 'Min', 'Sec'].map((l) => el('div', {}, el('b', {}, '00'), el('small', {}, l))));
    const live = el('p', { class: 'gx-sr', 'aria-live': 'off' });
    box.replaceChildren(
      el('div', { class: 'dd' }, el('b', {}, d ? pad(d.getDate()) : '--'), el('span', {}, d ? `${MON[d.getMonth()]} ${d.getFullYear()}` : 'TBA')),
      el('div', {}, el('div', { style: 'display:flex;gap:.6rem;align-items:center;flex-wrap:wrap' }, el('span', { class: 'lab', style: 'color:var(--tq)' }, 'Next up'), chip(e)),
        el('h3', {}, e.title), el('div', { class: 'mt' }, [e.type, meta(e)].filter(Boolean).join('  /  ')),
        startAt(e) ? cd : null, live, spots(e),
        el('div', { class: 'acts' }, !mine && canReg(e) ? el('button', { class: 'gx-btn', type: 'button', onclick: () => startRegister(e) }, e.state === 'full' ? 'Join the waitlist' : 'Register now') : null,
          el('button', { class: 'gx-btn ghost', type: 'button', onclick: () => openEvent(e) }, 'Details'))));
    const t0 = startAt(e);
    if (t0) {
      const nums = $$('.cd b', box), tick = () => {
        let s = Math.max(0, Math.floor((t0 - Date.now()) / 1000));
        const v = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60];
        nums.forEach((n, i) => { n.textContent = pad(v[i]); });
        if (!s) clearInterval(cdTimer);
      };
      tick(); cdTimer = setInterval(tick, 1000);
    }
  }

  /* ---------- events: list ---------- */
  function renderList() {
    const box = $('#gxList'); if (!box) return;
    const tabs = $('#gxTabs');
    const up = upcoming(), pa = past();
    tabs.replaceChildren(el('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === 'up'), onclick: () => { S.tab = 'up'; renderList(); } }, 'Upcoming', el('sup', {}, String(up.length))),
      el('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === 'past'), onclick: () => { S.tab = 'past'; renderList(); } }, 'Past events', el('sup', {}, String(pa.length))));
    const list = S.tab === 'up' ? up : pa, out = [];
    let cur = '';
    if (!list.length) out.push(el('div', { class: 'gx-empty' }, S.tab === 'up' ? 'No upcoming events.' : 'No past events yet.'));
    for (const e of list) {
      const d = toDate(e.date), key = d ? `${MONTH[d.getMonth()]} ${d.getFullYear()}` : 'Date to be announced';
      if (key !== cur) { cur = key; out.push(el('div', { class: 'gx-mon' }, key)); }
      out.push(el('button', { type: 'button', class: 'gx-it' + (e.state === 'past' ? ' past' : ''), onclick: () => openEvent(e), 'aria-label': `${e.title}, ${longDate(e.date)}. Open details` },
        el('div', { class: 'dd' }, el('b', {}, d ? pad(d.getDate()) : '--'), el('span', {}, d ? DOW[d.getDay()] : 'TBA')),
        el('div', {}, el('h3', {}, e.title), el('div', { class: 'mt' }, el('em', {}, e.type), meta(e) ? el('span', {}, meta(e)) : null)),
        el('div', { class: 'sd' }, chip(e), el('span', { class: 'go', 'aria-hidden': 'true' }, '↗'))));
    }
    box.replaceChildren(...out);
  }

  /* ---------- calendar ---------- */
  function calItems(dateS) {
    return [...S.events.filter((e) => e.date === dateS).map((e) => ({ k: 'ev', e, title: e.title, sub: [e.time, e.venue].filter(Boolean).join(' / ') })),
      ...S.dates.filter((d) => d.date === dateS).map((d) => ({ k: 'dt', d, title: d.title, sub: d.note || d.kind }))];
  }
  function renderCal() {
    const box = $('#gxCal'); if (!box) return;
    if (!S.cal) { const n = upcoming().find((x) => x.date), d = n ? toDate(n.date) : new Date(); S.cal = { y: d.getFullYear(), m: d.getMonth() }; }
    const { y, m } = S.cal, first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate(), t = todayS();
    const mark = new Map();
    for (const e of S.events) if (e.date) mark.set(e.date, { ...(mark.get(e.date) || {}), ev: true });
    for (const d of S.dates) mark.set(d.date, { ...(mark.get(d.date) || {}), dt: true });
    const go = (n) => { const d = new Date(y, m + n, 1); S.cal = { y: d.getFullYear(), m: d.getMonth() }; S.sel = null; renderCal(); };
    const cells = [];
    for (const w of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) cells.push(el('div', { class: 'wd' }, w));
    for (let i = 0; i < lead; i++) cells.push(el('div', { class: 'dy o', 'aria-hidden': 'true' }));
    for (let d = 1; d <= days; d++) {
      const ds = `${y}-${pad(m + 1)}-${pad(d)}`, mk = mark.get(ds);
      cells.push(el('button', { type: 'button', class: 'dy' + (mk ? ' has' : '') + (ds === t ? ' tdy' : '') + (S.sel === ds ? ' sel' : ''), disabled: !mk, 'aria-label': `${d} ${MONTH[m]}${mk ? ', has items' : ''}`, onclick: () => { S.sel = S.sel === ds ? null : ds; renderCal(); } },
        String(d), mk ? el('i', {}, mk.ev ? el('s') : null, mk.dt ? el('s', { class: 'k' }) : null) : null));
    }
    const item = (x, dateS) => {
      const dd = toDate(dateS), label = el('div', { class: 'dt' }, `${dd.getDate()} ${MON[dd.getMonth()]}`), body = el('div', {}, el('b', {}, x.title), x.sub ? el('small', {}, x.sub) : null);
      return x.k === 'ev' ? el('button', { type: 'button', class: 'ci ev', onclick: () => openEvent(x.e) }, label, body) : el('div', { class: 'ci' }, label, body);
    };
    let list;
    if (S.sel) list = [el('h4', {}, longDate(S.sel)), ...calItems(S.sel).map((x) => item(x, S.sel))];
    else {
      const all = [...S.events.filter((e) => e.date && e.date >= t).map((e) => ({ date: e.date, k: 'ev', e, title: e.title, sub: [e.time, e.venue].filter(Boolean).join(' / ') })),
        ...S.dates.filter((d) => d.date >= t).map((d) => ({ date: d.date, k: 'dt', d, title: d.title, sub: d.note || d.kind }))].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(0, 7);
      list = [el('h4', {}, 'Coming up'), ...(all.length ? all.map((x) => item(x, x.date)) : [el('small', { style: 'opacity:.6;font:400 .75rem var(--m)' }, 'Nothing on the calendar yet.')])];
    }
    box.replaceChildren(
      el('div', { class: 'hd' }, el('b', {}, `${MONTH[m]} ${y}`), el('div', {}, el('button', { type: 'button', 'aria-label': 'Previous month', onclick: () => go(-1) }, '<'), el('button', { type: 'button', 'aria-label': 'Next month', onclick: () => go(1) }, '>'))),
      el('div', { class: 'gr' }, cells),
      el('div', { class: 'lg' }, el('span', {}, el('s'), 'Event'), el('span', {}, el('s', { class: 'k' }), 'Important date')),
      el('div', { class: 'lst' }, list));
  }

  /* ---------- Instagram feed ---------- */
  function openFeed(i) {
    const posts = S.social; if (!posts.length) return;
    let idx = (i + posts.length) % posts.length, m;
    const step = (n) => { idx = (idx + n + posts.length) % posts.length; m.set(build()); };
    const build = () => {
      const p = posts[idx], ok = /^[A-Za-z0-9_-]{5,30}$/.test(p.code);
      const frame = el('div', { class: 'ph' }, ok ? el('iframe', { src: `https://www.instagram.com/${p.kind === 'post' ? 'p' : 'reel'}/${p.code}/embed`, title: p.caption || 'Instagram post', allowfullscreen: true, sandbox: 'allow-scripts allow-same-origin allow-popups allow-presentation', referrerpolicy: 'strict-origin-when-cross-origin' }) : null);
      const nav = (n) => el('button', { class: 'nv', type: 'button', 'aria-label': n < 0 ? 'Previous post' : 'Next post', onclick: () => step(n) }, n < 0 ? '<' : '>');
      return [el('div', {}, el('div', { class: 'gx-lb' }, posts.length > 1 ? nav(-1) : null, frame, posts.length > 1 ? nav(1) : null),
        el('div', { class: 'gx-lbf' }, p.caption ? el('span', {}, p.caption) : null, el('a', { class: 'gx-btn ghost sm', href: p.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open on Instagram ↗')))];
    };
    const onKey = (e) => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); };
    m = modal(build, { bare: true, cls: 'lb', label: 'Instagram post', onClose: () => D.removeEventListener('keydown', onKey) });
    D.addEventListener('keydown', onKey);
  }
  function wireFeed() {
    const rail = $('#gxRail'); if (!rail) return;
    $$('.gx-ig', rail).forEach((b) => b.addEventListener('click', () => openFeed(+b.dataset.i)));
    $$('[data-rail]').forEach((b) => b.addEventListener('click', () => rail.scrollBy({ left: +b.dataset.rail * rail.clientWidth * 0.8, behavior: 'smooth' })));
  }

  /* ---------- boot ---------- */
  /* ---------- scroll motion ---------- */
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rvIO = reduce ? null : new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('gx-in'); rvIO.unobserve(e.target); } }), { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });
  function reveal(sel, kind, step = 70, mod = 6) {
    if (!rvIO) return;
    $$(sel).forEach((e, i) => { if (e.dataset.rv) return; e.dataset.rv = kind; e.style.setProperty('--rd', (i % mod) * step + 'ms'); e.classList.add('gx-rv'); rvIO.observe(e); });
  }
  function revealAll() {
    reveal('.gx-nx', 'up'); reveal('.gx-tabs', 'up'); reveal('.gx-mon', 'left', 40); reveal('.gx-it', 'up', 70); reveal('.gx-empty', 'up');
    reveal('.gx-cal', 'left'); reveal('.gx-fh', 'up'); reveal('.gx-ig', 'up', 90, 5);
  }
  function scrollFx() {
    if (reduce) return;
    let last = scrollY, vel = 0, tick = false;
    const mq = $('.mq div'), anim = mq && mq.getAnimations ? mq.getAnimations()[0] : null;
    const heads = $$('.h2');
    const run = () => {
      tick = false;
      const y = scrollY; vel = vel * 0.8 + (y - last) * 0.2; last = y;
      if (anim) { anim.playbackRate = Math.max(-4, Math.min(5, (vel < 0 ? -1 : 1) * (1 + Math.abs(vel) * 0.35))); }
      const vh = innerHeight;
      for (const h of heads) {
        const r = h.getBoundingClientRect(); if (r.bottom < -50 || r.top > vh + 50) continue;
        h.style.setProperty('--p', Math.max(-1, Math.min(1, (r.top + r.height / 2 - vh / 2) / vh)).toFixed(3));
      }
      if (Math.abs(vel) > 0.05) requestAnimationFrame(run), tick = true;
    };
    addEventListener('scroll', () => { if (!tick) { tick = true; requestAnimationFrame(run); } }, { passive: true });
    run();
  }

  function renderAll() { renderAcct(); renderHero(false); renderNext(); renderList(); renderCal(); revealAll(); }
  async function load() {
    const [me, ev] = await Promise.all([api('/api/auth/me').catch(() => null), api('/api/events').catch(() => null)]);
    if (me) S.me = me;
    if (ev) { S.events = ev.events; S.dates = ev.dates; S.mine = ev.mine || {}; }
    renderAll();
  }
  /* ---------- cursor: logo that follows, leans, squashes and sparks ---------- */
  function cursorLife() {
    const cd = $('#cd'); if (!cd || !matchMedia('(hover:hover) and (pointer:fine)').matches) return;
    let mx = innerWidth / 2, my = innerHeight / 2, cx = mx, cy = my, px = mx, py = my, frame = 0, rot = 0, sp = 0;
    addEventListener('mousemove', (e) => { mx = e.clientX; my = e.clientY; }, { passive: true });
    const spark = (x, y, n, power) => {
      if (reduce) return;
      for (let i = 0; i < n; i++) {
        const p = el('i', { 'aria-hidden': 'true' }); const sz = 3 + Math.random() * 4;
        p.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${sz}px;height:${sz}px;z-index:99;pointer-events:none;background:${['#19c6d6', '#ff5a2a', '#e9e6df'][i % 3]}`;
        D.body.append(p);
        const a = Math.random() * Math.PI * 2, d = power * (0.5 + Math.random());
        const an = p.animate([{ transform: 'translate(-50%,-50%) rotate(0)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) rotate(${Math.random() * 270}deg) scale(.2)`, opacity: 0 }], { duration: 450 + Math.random() * 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
        an.onfinish = () => p.remove();
      }
    };
    addEventListener('mousedown', () => { cd.classList.add('dn'); spark(mx, my, 9, 38); });
    addEventListener('mouseup', () => cd.classList.remove('dn'));
    D.addEventListener('mouseleave', () => { cd.style.opacity = '0'; }); D.addEventListener('mouseenter', () => { cd.style.opacity = ''; });
    (function loop() {
      frame++;
      cx += (mx - cx) * 0.3; cy += (my - cy) * 0.3;
      const vx = mx - cx, vy = my - cy, speed = Math.hypot(vx, vy);
      rot += (Math.max(-22, Math.min(22, vx * 0.9)) - rot) * 0.25; sp += (Math.min(9, speed * 0.16) - sp) * 0.3;
      cd.style.transform = `translate(${cx}px,${cy}px)`;
      cd.style.setProperty('--rot', rot.toFixed(2) + 'deg');
      cd.style.setProperty('--sp', (sp + (cd.classList.contains('hv') ? 4 : 0)).toFixed(2) + 'px');
      if (!reduce && speed > 9 && frame % 3 === 0) {
        const t = el('i', { 'aria-hidden': 'true' });
        t.style.cssText = `position:fixed;left:${px}px;top:${py}px;width:6px;height:6px;z-index:98;pointer-events:none;background:${frame % 6 ? '#19c6d6' : '#ff5a2a'}`;
        D.body.append(t);
        const an = t.animate([{ transform: 'translate(-50%,-50%) scale(1)', opacity: 0.8 }, { transform: 'translate(-50%,-50%) scale(.1)', opacity: 0 }], { duration: 500, easing: 'ease-out' }); an.onfinish = () => t.remove();
      }
      px = cx; py = cy;
      requestAnimationFrame(loop);
    })();
  }

  function init() {
    $('#gxLive') && renderAll();
    $('#gxAcct') && $('#gxAcct').addEventListener('click', openAccount);
    const am = $('#gxAcctM'); if (am) am.addEventListener('click', (e) => { e.preventDefault(); openAccount(); });
    wireFeed(); scrollFx(); revealAll(); cursorLife();
    const q = new URLSearchParams(location.search);
<<<<<<< HEAD
<<<<<<< HEAD
=======
<<<<<<< HEAD
=======
    if (q.get('auth') === 'google-off') { toast('Google sign-in is not set up on this server yet.'); history.replaceState(null, '', location.pathname); }
>>>>>>> origin/main
>>>>>>> origin/main
=======
>>>>>>> 5616128 (ai_chat_bot)
    load();
    // keep spot counts fresh while the page stays open
    setInterval(() => { if (!D.hidden && !locks) load(); }, 60000);
    D.addEventListener('visibilitychange', () => { if (!D.hidden && !locks) load(); });
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', init); else init();
})();
