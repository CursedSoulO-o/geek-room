// Flap: a small endless-flyer in the contact section. Plain canvas, no libraries.
(() => {
  const cv = document.getElementById('gxCv'), wrap = document.getElementById('gxGame');
  if (!cv || !wrap) return;
  const ctx = cv.getContext('2d'), scoreEl = document.getElementById('gxScore'), bestEl = document.getElementById('gxBest'), live = document.getElementById('gxLive2');
  const W = 480, H = 640, GROUND = 56, PX = 130;
  const TQ = '#19c6d6', OR = '#ff5a2a', PAPER = '#e9e6df';
  let best = 0; try { best = +localStorage.getItem('gr_flap_best') || 0; } catch { best = 0; }
  bestEl.textContent = best;

  /* ----- state ----- */
  let state = 'idle', score = 0, speed = 170, dist = 0, t = 0, shake = 0, flash = 0, wing = 0, overAt = 0;
  const plane = { y: H / 2, vy: 0, rot: 0 };
  let pipes = [], bits = [], lastGapY = H / 2;
  // fixed skyline so it does not reshuffle every run
  const sky = []; { let x = 0, s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; while (x < W * 2) { const w = 30 + rnd() * 46, h = 70 + rnd() * 190; sky.push({ x, w, h, win: Array.from({ length: 8 }, () => [rnd(), rnd(), rnd()]) }); x += w + 6 + rnd() * 18; } }
  const SKY_W = sky[sky.length - 1].x + sky[sky.length - 1].w + 24;

  function reset() { plane.y = H / 2 - 30; plane.vy = 0; plane.rot = 0; pipes = []; bits = []; score = 0; speed = 170; dist = 0; lastGapY = H / 2; scoreEl.textContent = '0'; }
  function puff(n, x, y, c, p) { for (let i = 0; i < n; i++) bits.push({ x, y, vx: -40 - Math.random() * 60 + (p ? (Math.random() - .5) * p : 0), vy: (Math.random() - .5) * (p || 50), life: 1, s: 2 + Math.random() * 3, c: c || (Math.random() < .5 ? TQ : PAPER) }); }
  function flap() {
    const now = performance.now();
    if (state === 'over') { if (now - overAt < 450) return; reset(); state = 'play'; }
    else if (state === 'idle') { reset(); state = 'play'; }
    plane.vy = -430; wing = 1; puff(4, PX - 16, plane.y + 4);
  }
  function die() {
    state = 'over'; overAt = performance.now(); shake = 12; flash = 1;
    puff(26, PX, plane.y, null, 360);
    if (score > best) { best = score; try { localStorage.setItem('gr_flap_best', String(best)); } catch { /* private mode */ } bestEl.textContent = best; }
    if (live) live.textContent = `Crashed. Score ${score}. Best ${best}.`;
  }

  /* ----- update ----- */
  function hit(px, py) {
    for (const p of pipes) {
      if (px > p.x + 2 && px < p.x + p.w - 2 && (py < p.gy - p.gh / 2 || py > p.gy + p.gh / 2)) return true;
    }
    return false;
  }
  function update(dt) {
    t += dt; wing = Math.max(0, wing - dt * 5); shake = Math.max(0, shake - dt * 40); flash = Math.max(0, flash - dt * 3);
    for (const b of bits) { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt * 1.7; }
    bits = bits.filter((b) => b.life > 0);
    if (state === 'idle') { plane.y = H / 2 - 30 + Math.sin(t * 3) * 9; plane.rot = Math.sin(t * 3) * .08; dist += 40 * dt; return; }
    if (state === 'over') { plane.vy += 1500 * dt; plane.y = Math.min(H - GROUND - 6, plane.y + plane.vy * dt); plane.rot = Math.min(1.3, plane.rot + dt * 4); return; }
    speed = 170 + Math.min(90, score * 4);
    dist += speed * dt;
    plane.vy = Math.min(720, plane.vy + 1450 * dt); plane.y += plane.vy * dt;
    plane.rot += (Math.max(-.5, Math.min(1, plane.vy / 560)) - plane.rot) * Math.min(1, dt * 10);
    if (plane.y < 12) { plane.y = 12; plane.vy = Math.max(0, plane.vy); }
    const last = pipes[pipes.length - 1];
    if (!last || last.x < W - 230) {
      const gh = Math.max(136, 182 - score * 1.5), lo = gh / 2 + 56, hi = H - GROUND - gh / 2 - 56;
      let gy = lo + Math.random() * (hi - lo);
      if (Math.abs(gy - lastGapY) > 210) gy = lastGapY + Math.sign(gy - lastGapY) * 210; // keep every gap reachable
      lastGapY = gy; pipes.push({ x: W + 40, w: 62, gy, gh, done: false });
    }
    for (const p of pipes) { p.x -= speed * dt; if (!p.done && p.x + p.w < PX - 14) { p.done = true; score++; scoreEl.textContent = score; flash = score % 10 === 0 ? 1 : flash; puff(6, PX + 10, plane.y, OR, 120); } }
    pipes = pipes.filter((p) => p.x > -90);
    const c = Math.cos(plane.rot), s = Math.sin(plane.rot);
    const pts = [[20, 0], [-16, -9], [-16, 9], [0, 0], [6, -4], [6, 4]];
    if (plane.y > H - GROUND - 8) return die();
    for (const [x, y] of pts) if (hit(PX + x * c - y * s, plane.y + x * s + y * c)) return die();
  }

  /* ----- draw ----- */
  function hatch(x, y, w, h) {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = 'rgba(25,198,214,.22)'; ctx.lineWidth = 2;
    for (let i = -h; i < w + h; i += 12) { ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + h, y); ctx.stroke(); }
    ctx.restore();
  }
  function tower(x, y, w, h, capTop) {
    if (h <= 0) return;
    ctx.fillStyle = '#0f1517'; ctx.fillRect(x, y, w, h); hatch(x, y, w, h);
    ctx.strokeStyle = TQ; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    const cy = capTop ? y + h - 14 : y; ctx.fillStyle = OR; ctx.fillRect(x - 5, cy, w + 10, 14);
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(x + 3, cy + 5, w - 6, 3);
  }
  function drawPlane() {
    ctx.save(); ctx.translate(PX, plane.y); ctx.rotate(plane.rot);
    const f = 1 + wing * .35;
    ctx.fillStyle = '#f2e8d4'; ctx.beginPath(); ctx.moveTo(24, 0); ctx.lineTo(-18, -13 * f); ctx.lineTo(-5, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#cdbd9f'; ctx.beginPath(); ctx.moveTo(24, 0); ctx.lineTo(-5, 0); ctx.lineTo(-18, 13); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a99a7c'; ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(-18, 13); ctx.lineTo(-10, 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(10,10,10,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(24, 0); ctx.lineTo(-5, 0); ctx.stroke();
    ctx.restore();
  }
  function txt(s, x, y, size, color, align = 'center', stroke) {
    ctx.font = `700 ${size}px "Space Mono", monospace`; ctx.textAlign = align; ctx.textBaseline = 'middle';
    if (stroke) { ctx.lineWidth = 6; ctx.strokeStyle = stroke; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); }
    ctx.fillStyle = color; ctx.fillText(s, x, y);
  }
  function draw() {
    ctx.save();
    if (shake > .5) ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake);
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0e1517'); g.addColorStop(1, '#0a0a0a'); ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
    // moving grid
    ctx.strokeStyle = 'rgba(25,198,214,.07)'; ctx.lineWidth = 1; const off = (dist * .35) % 40;
    for (let x = -off; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    // skyline
    const so = (dist * .22) % SKY_W;
    for (const pass of [0, 1]) for (const b of sky) {
      const x = b.x - so + pass * SKY_W; if (x > W || x + b.w < 0) continue;
      ctx.fillStyle = '#10181a'; ctx.fillRect(x, H - GROUND - b.h, b.w, b.h);
      ctx.fillStyle = 'rgba(25,198,214,.28)';
      for (const [a, c, d] of b.win) if (d > .45) ctx.fillRect(x + 5 + a * (b.w - 14), H - GROUND - b.h + 8 + c * (b.h - 24), 4, 4);
    }
    for (const p of pipes) { tower(p.x, -4, p.w, p.gy - p.gh / 2 + 4, true); tower(p.x, p.gy + p.gh / 2, p.w, H - GROUND - (p.gy + p.gh / 2), false); }
    // ground
    ctx.fillStyle = '#0c1113'; ctx.fillRect(0, H - GROUND, W, GROUND); ctx.fillStyle = OR; ctx.fillRect(0, H - GROUND, W, 3);
    ctx.fillStyle = 'rgba(233,230,223,.18)'; const go = (dist * 1) % 36; for (let x = -go; x < W; x += 36) ctx.fillRect(x, H - GROUND + 26, 18, 3);
    for (const b of bits) { ctx.globalAlpha = Math.max(0, b.life); ctx.fillStyle = b.c; ctx.fillRect(b.x - b.s / 2, b.y - b.s / 2, b.s, b.s); }
    ctx.globalAlpha = 1;
    drawPlane();
    if (flash > 0) { ctx.fillStyle = `rgba(233,230,223,${flash * .12})`; ctx.fillRect(0, 0, W, H); }
    if (state === 'play') txt(String(score), W / 2, 70, 64, PAPER, 'center', 'rgba(10,10,10,.8)');
    if (state === 'idle') {
      txt('FLAP', W / 2, 150, 56, PAPER, 'center', 'rgba(10,10,10,.8)');
      if (Math.floor(t * 1.6) % 2 === 0) txt('TAP OR PRESS SPACE', W / 2, 420, 17, TQ);
      txt('Fly through the gaps', W / 2, 450, 13, 'rgba(233,230,223,.6)');
    }
    if (state === 'over') {
      ctx.fillStyle = 'rgba(8,10,11,.62)'; ctx.fillRect(0, 0, W, H);
      txt('CRASHED', W / 2, 200, 46, OR);
      txt(`SCORE ${score}`, W / 2, 270, 22, PAPER);
      txt(score >= best && score > 0 ? 'NEW BEST' : `BEST ${best}`, W / 2, 302, 15, TQ);
      if (performance.now() - overAt > 450) txt('TAP TO RETRY', W / 2, 400, 17, PAPER);
    }
    ctx.restore();
  }

  /* ----- sizing, loop, input ----- */
  function size() {
    const r = cv.getBoundingClientRect(); if (!r.width) return;
    const d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
    ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
  }
  let raf = 0, last = 0, visible = false;
  function frame(now) {
    raf = 0; if (!visible || document.hidden) return;
    const dt = Math.min(.033, (now - (last || now)) / 1000); last = now;
    update(dt); draw(); raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }, { threshold: .1 }).observe(wrap);
  document.addEventListener('visibilitychange', kick);
  new ResizeObserver(() => { size(); if (!raf) draw(); }).observe(cv);
  size(); draw();

  let hover = false; const cd = document.getElementById('cd');
  wrap.addEventListener('pointerenter', () => { hover = true; if (cd) cd.classList.add('gx-hide'); }); wrap.addEventListener('pointerleave', () => { hover = false; if (cd) cd.classList.remove('gx-hide'); });
  if (/flapdebug/.test(location.search)) window.__flap = () => ({ state, score, y: plane.y, pipes: pipes.map((p) => ({ x: p.x, w: p.w, gy: p.gy })) });
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.focus({ preventScroll: true }); flap(); });
  document.addEventListener('keydown', (e) => {
    if (!(hover || document.activeElement === cv)) return;
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      if (e.target && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(e.target.tagName)) return;
      e.preventDefault(); if (!e.repeat) flap();
    }
  });
})();
