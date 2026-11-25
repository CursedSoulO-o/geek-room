// Members directory: its own view at /members. Office bearers, department heads, then every department.
// Uses the same expanding cards as the home page; clicking one opens the profile.
(() => {
  const D = document, H = D.documentElement, members = (window.__GR__ && window.__GR__.members) || [];
  const RM = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const OFFICE = ['president', 'vice_president', 'general_secretary'];
  const DEPTS = [['technical', 'Technical'], ['designing', 'Designing'], ['social_media', 'Social Media']];
  const el = (tag, cls, text) => { const e = D.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const pad = (n) => String(n).padStart(2, '0');

  const mv = el('div'); mv.id = 'mv'; mv.hidden = true; mv.setAttribute('role', 'dialog'); mv.setAttribute('aria-modal', 'true'); mv.setAttribute('aria-label', 'All members');
  D.body.append(mv);

  function card(m, i) {
    const c = el('div', 'mb' + (m.avatar ? ' has-img' : '')); c.dataset.u = m.username; c.dataset.c = 'VIEW'; c.dataset.type = m.type || 'member'; c.dataset.dept = m.dept || '';
    c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-label', `Open ${m.name}'s profile`);
    if (m.avatar) { const im = el('img', 'av'); im.src = m.avatar; im.alt = ''; im.loading = 'lazy'; im.decoding = 'async'; c.append(im); }
    const d = el('div'); d.append(el('b', '', initials(m.name)), el('small', '', m.name));
    c.append(el('small', '', m.role), el('i', 'rk', pad(i + 1)), d);
    return c;
  }
  function rows(list, cls) {
    const out = [];
    for (let i = 0; i < list.length; i += 6) {
      const row = el('div', 'mem tier ' + cls), chunk = list.slice(i, i + 6);
      chunk.forEach((m, j) => row.append(card(m, i + j)));
      for (let k = chunk.length; k < 6 && (cls === 'dept' || list.length > 6); k++) { const sp = el('div', 'mb sp'); sp.setAttribute('aria-hidden', 'true'); row.append(sp); }
      out.push(row);
    }
    return out;
  }
  function group(title, list, cls) {
    if (!list.length) return null;
    const g = el('div', 'gx-tier'), h = el('div', 'gx-tl'); h.append(el('span', '', title), el('i'), el('em', '', pad(list.length)));
    g.append(h, ...rows(list, cls)); return g;
  }

  function build() {
    mv.replaceChildren();
    const top = el('div', 'mv-top'), back = el('button', 'pf-back', '← Geek Room'); back.type = 'button'; back.addEventListener('click', goBack);
    top.append(back, el('span', 'lab', '// Members'));
    const h1 = el('h1', 'mv-h'); h1.append('Members', el('span', '', String(members.length).padStart(2, '0')));
    const body = el('div', 'mv-body');
    const office = OFFICE.flatMap((t) => members.filter((m) => m.type === t));
    const heads = DEPTS.flatMap(([d]) => members.filter((m) => m.type === 'head' && m.dept === d));
    const parts = [group('Office bearers', office, 'core'), group('Department heads', heads, 'heads')];
    DEPTS.forEach(([d, label]) => parts.push(group(label + ' department', members.filter((m) => m.type === 'member' && m.dept === d), 'dept')));
    parts.push(group('Editors', members.filter((m) => m.type === 'editor'), 'dept'));
    parts.push(group('Members', members.filter((m) => m.type === 'member' && !m.dept), 'dept'));
    const shown = parts.filter(Boolean);
    if (shown.length) body.append(...shown); else body.append(el('p', 'mv-empty', 'No members to show yet.'));
    mv.append(top, h1, body);
  }

  let open = false, pushed = false, lastFocus = null, inerted = [];
  const origTitle = D.title;
  const lock = (on) => {
    H.classList.toggle('mv-open', on); H.classList.toggle('pf-still', on);
    if (on) { inerted = [...D.body.children].filter((c) => c !== mv && c.id !== 'pf' && !c.hasAttribute('inert')); inerted.forEach((c) => c.setAttribute('inert', '')); }
    else { inerted.forEach((c) => c.removeAttribute('inert')); inerted = []; }
  };
  function show(mode = 'push') {
    if (open) return;
    lastFocus = D.activeElement; build(); mv.hidden = false; mv.scrollTop = 0; open = true; lock(true);
    D.title = 'Members — GEEK ROOM';
    if (mode === 'push') { history.pushState({ mv: 1 }, '', '/members'); pushed = true; } else pushed = mode === 'pop';
    if (!RM) {
      mv.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
      mv.querySelectorAll('.mv-h,.gx-tier').forEach((n, i) => n.animate([{ opacity: 0, transform: 'translateY(40px)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 120 + i * 90, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
    }
    setTimeout(() => { const b = mv.querySelector('.pf-back'); if (open && b) b.focus({ preventScroll: true }); }, 60);
  }
  function hide() {
    if (!open) return;
    open = false; mv.hidden = true; mv.replaceChildren(); lock(false); D.title = origTitle;
    if (lastFocus && lastFocus.isConnected && lastFocus.focus) lastFocus.focus({ preventScroll: true }); lastFocus = null;
  }
  function goBack() {
    if (pushed && history.state && history.state.mv) { pushed = false; history.back(); setTimeout(() => { if (open) hide(); }, 300); }
    else { history.replaceState(null, '', '/'); hide(); }
  }
  addEventListener('popstate', (e) => {
    if (e.state && e.state.pf) return;                       // a profile opened over this view
    if (e.state && e.state.mv) { if (!open) show('pop'); } else if (open) hide();
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && !H.classList.contains('pf-open')) goBack(); });
  D.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-members]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    const menu = D.getElementById('menu'); if (menu && menu.classList.contains('o')) { const b = D.getElementById('bg'); if (b) b.click(); }
    show('push');
  });
  if (window.__VIEW__ === 'members' && !window.__OPEN__) {
    history.replaceState({ mv: 1 }, '', '/members'); pushed = false;
    const go = () => show('deep'); D.body.classList.contains('go') ? go() : setTimeout(function w() { D.body.classList.contains('go') ? go() : setTimeout(w, 100); }, 50);
  }
})();
