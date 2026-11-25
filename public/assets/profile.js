// Member profile view: click a member (or a "by …" tag) and their profile expands out of it.
(() => {
  const D = document, H = D.documentElement;
  const members = (window.__GR__ && window.__GR__.members) || [];
  const RM = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const pf = D.createElement('div');
  pf.id = 'pf'; pf.hidden = true; pf.setAttribute('role', 'dialog'); pf.setAttribute('aria-modal', 'true'); pf.setAttribute('aria-label', 'Member profile');
  D.body.append(pf);

  const el = (tag, cls, text) => { const e = D.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  const ext = (label, url, cls = 'pf-btn') => { const a = el('a', cls, label + ' ↗'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
  const origTitle = D.title;
  let cur = null, pushed = false, busy = null, lastFocus = null, origin = null, closing = false, inerted = [];

  function build(m) {
    pf.replaceChildren();
    const top = el('div', 'pf-top'); top.dataset.r = '';
    const back = el('button', 'pf-back', '← Geek Room'); back.type = 'button'; back.addEventListener('click', () => close());
    top.append(back, el('span', 'lab', '// Member profile'));

    const grid = el('div', 'pf-grid');
    const ph = el('div', 'pf-ph'); ph.dataset.r = '';
    if (m.avatar) { const img = el('img'); img.src = m.avatar; img.alt = m.name; ph.append(img); } else ph.append(el('b', '', initials(m.name)));

    const info = el('div', 'pf-info');
    const role = el('span', 'pf-role', m.role); role.dataset.r = '';
    const name = el('h1', 'pf-name', m.name); name.dataset.r = '';
    const user = el('p', 'pf-user', '@' + m.username); user.dataset.r = '';
    const bio = el('p', m.bio ? 'pf-bio' : 'pf-bio empty', m.bio || 'This member hasn’t written a bio yet.'); bio.dataset.r = '';
    const links = el('div', 'pf-links'); links.dataset.r = '';
    if (m.github) links.append(ext('GitHub', m.github));
    if (m.linkedin) links.append(ext('LinkedIn', m.linkedin));
    (m.links || []).forEach((l) => links.append(ext(l.label || host(l.url), l.url)));
    const share = el('button', 'pf-btn', 'Copy profile link'); share.type = 'button';
    share.addEventListener('click', async () => {
      const u = location.origin + '/m/' + m.username;
      try { await navigator.clipboard.writeText(u); share.textContent = 'Link copied ✓'; } catch { share.textContent = u; }
      setTimeout(() => (share.textContent = 'Copy profile link'), 2200);
    });
    links.append(share);
    info.append(role, name, user, bio, links);
    grid.append(ph, info);

    const h = el('h2', 'pf-h', 'Projects'); h.dataset.r = '';
    h.append(el('span', '', String(m.projects.length).padStart(2, '0')));
    const list = el('div', 'pf-projects');
    if (!m.projects.length) { const p = el('p', 'pf-empty', 'No projects added yet.'); p.dataset.r = ''; list.append(p); }
    m.projects.forEach((p) => {
      const c = el('article', 'pf-card'); c.dataset.r = '';
      const pi = el('div', p.image ? 'pi' : 'pi none', p.image ? '' : '</>');
      if (p.image) pi.style.backgroundImage = `url("${encodeURI(p.image).replace(/"/g, '%22')}")`;
      const pb = el('div', 'pb');
      pb.append(el('h3', '', p.title));
      if (p.description) pb.append(el('p', '', p.description));
      if (p.tags && p.tags.length) { const tg = el('div', 'tg'); p.tags.forEach((t) => tg.append(el('span', '', t))); pb.append(tg); }
      if (p.url || p.repo) { const ac = el('div', 'ac'); if (p.url) ac.append(ext('Live', p.url, '')); if (p.repo) ac.append(ext('Code', p.repo, '')); pb.append(ac); }
      c.append(pi, pb); list.append(c);
    });
    pf.append(top, grid, h, list);
  }

  const FULL = 'inset(0px 0px 0px 0px round 0px)';
  const EASE = 'cubic-bezier(.8,0,.2,1)';
  const anim = (node, kf, opt) => (RM ? null : node.animate(kf, opt));
  // Cancel every running/finished-but-held animation on the overlay. A finished `fill:forwards`
  // animation keeps applying its last keyframe, which used to leave a re-opened profile clipped
  // to the old card's rectangle.
  const cancelAll = () => { pf.getAnimations({ subtree: true }).forEach((a) => { a.onfinish = null; a.cancel(); }); busy = null; };
  const cardOf = (u) => D.querySelector(`.mb[data-u="${CSS.escape(u)}"]`);
  const rectOf = (u, from) => {
    const pr = pf.getBoundingClientRect();
    const w = pr.width || innerWidth, h = pr.height || innerHeight;
    const src = from && from.isConnected ? from : cardOf(u);
    const r = src && src.getBoundingClientRect();
    if (!r || !r.width || r.bottom <= 0 || r.top >= h || r.right <= 0 || r.left >= w) return { t: h / 2, r: w / 2, b: h / 2, l: w / 2 };
    return { t: Math.max(0, r.top), r: Math.max(0, w - r.right), b: Math.max(0, h - r.bottom), l: Math.max(0, r.left) };
  };
  const inset = (o, round) => `inset(${o.t}px ${o.r}px ${o.b}px ${o.l}px round ${round}px)`;
  const ensureVisible = (el) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > 0 && r.top < innerHeight) return;
    scrollTo({ top: scrollY + r.top - (innerHeight - r.height) / 2, behavior: 'instant' });
  };
  // while the profile is open nothing behind it can be tabbed to or clicked
  const lock = (on) => {
    H.classList.toggle('pf-open', on);
    if (on) {
      if (inerted.length) return;
      inerted = [...D.body.children].filter((c) => c !== pf && !c.hasAttribute('inert'));
      inerted.forEach((c) => c.setAttribute('inert', ''));
    } else { inerted.forEach((c) => c.removeAttribute('inert')); inerted = []; }
  };

  // mode: 'push' (clicked a card), 'pop' (back/forward button), 'deep' (page loaded on /m/<user>)
  const still = (on) => H.classList.toggle('pf-still', on); // pauses the 3D render loop behind a fully open profile
  function open(u, from, mode = 'push') {
    const m = members.find((x) => x.username === u);
    if (!m || (cur === u && !closing)) return;
    cancelAll(); closing = false;
    if (!cur) lastFocus = D.activeElement;
    cur = u; origin = from || null;
    build(m);
    pf.hidden = false; pf.scrollTop = 0;
    lock(true);
    D.title = m.name + ' — GEEK ROOM';
    if (mode === 'push') { history.pushState({ pf: u }, '', '/m/' + u); pushed = true; }
    else pushed = mode === 'pop';
    const instant = mode === 'deep';
    still(instant);
    if (!instant) {
      const o = rectOf(u, origin);
      busy = anim(pf, [{ clipPath: inset(o, 4) }, { clipPath: FULL }], { duration: 850, easing: EASE });
      if (busy) busy.onfinish = () => still(true); else still(true);
      pf.querySelectorAll('[data-r]').forEach((n, i) => anim(n, [{ opacity: 0, transform: 'translateY(46px)' }, { opacity: 1, transform: 'none' }], { duration: 800, delay: 480 + i * 70, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
    }
    setTimeout(() => { if (cur !== u || closing) return; const b = pf.querySelector('.pf-back'); if (b) b.focus({ preventScroll: true }); }, instant ? 0 : 700);
  }

  function finish() {
    cancelAll();
    pf.hidden = true; pf.replaceChildren();
    cur = null; closing = false; origin = null;
    still(false); lock(false); D.title = origTitle;
    if (lastFocus && lastFocus.isConnected && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    lastFocus = null;
  }
  function closeAnimated() {
    if (!cur || closing) return;
    closing = true; still(false);
    // deep links start at the top of the page: bring the card on screen so the profile shrinks back into it
    ensureVisible(origin && origin.isConnected ? origin : cardOf(cur));
    const now = getComputedStyle(pf).clipPath;            // continue from wherever an interrupted opening got to
    const start = now && now !== 'none' ? now : FULL;
    cancelAll();
    const o = rectOf(cur, origin);
    const a = anim(pf, [{ clipPath: start }, { clipPath: inset(o, 4) }], { duration: 650, easing: EASE, fill: 'forwards' });
    pf.querySelectorAll('[data-r]').forEach((n) => anim(n, [{ opacity: getComputedStyle(n).opacity }, { opacity: 0 }], { duration: 250, fill: 'forwards' }));
    if (a) { busy = a; a.onfinish = finish; } else finish();
  }
  function close() {
    if (!cur || closing) return;
    if (pushed && history.state && history.state.pf) {
      pushed = false; history.back();                        // popstate runs the animation
      setTimeout(() => { if (cur && !closing) closeAnimated(); }, 300); // safety net if popstate never arrives
    } else { history.replaceState(null, '', '/'); closeAnimated(); }
  }

  addEventListener('popstate', (e) => {
    const u = e.state && e.state.pf;
    if (u) { if (cur === u && !closing) return; open(u, null, 'pop'); }
    else if (cur) closeAnimated();
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && cur) { e.stopPropagation(); close(); } }, true);

  D.addEventListener('click', (e) => {
    const t = e.target.closest('[data-u]');
    if (!t || cur || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    if (!members.some((m) => m.username === t.dataset.u)) return;
    e.preventDefault();
    open(t.dataset.u, t);
  });
  D.addEventListener('keydown', (e) => {
    if (cur || e.repeat) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.mb[data-u]')) { e.preventDefault(); open(e.target.dataset.u, e.target); }
  });


  // Safety net: whatever the cause, never leave the overlay in a stuck state (visible but clipped, hidden but still locking the page).
  setInterval(() => {
    const anims = pf.getAnimations();
    if (!cur && !pf.hidden) { finish(); return; }                           // visible with nothing open
    if (!cur && pf.hidden && (H.classList.contains('pf-open') || H.classList.contains('pf-still') || inerted.length)) { still(false); lock(false); return; }
    if (cur && !closing && !pf.hidden) {
      const running = anims.some((a) => a.playState === 'running' || a.pending);
      if (!running && getComputedStyle(pf).clipPath !== 'none') { cancelAll(); still(true); }   // stale clip-path left behind
    }
  }, 400);

  // deep link (/m/username) or in-app back/forward
  if (window.__OPEN__) {
    const u = window.__OPEN__;
    if (members.some((m) => m.username === u)) {
      history.replaceState({ pf: u }, '', location.pathname);
      const go = () => open(u, null, 'deep');
      D.body.classList.contains('go') ? go() : setTimeout(go, 50);
    } else history.replaceState(null, '', '/');            // unknown or hidden member: just show the home page
  }
})();
