/* Geek Room Apple Liquid Glass cursor for admin & member panels */
(() => {
  'use strict';
  if (!matchMedia('(hover:hover) and (pointer:fine)').matches) return;
  if (document.getElementById('cd') || document.getElementById('cr')) return;

  const s = document.createElement('style');
  s.id = 'gr-glass-cursor-css';
  s.textContent = `
    html,body,a,button,[role=button],label,.ly-tpl,.ly-drag,.chk{cursor:none !important}
    input[type=text],input[type=url],input[type=number],input[type=password],input[type=email],input[type=date],textarea,select{cursor:text !important}
    select{cursor:pointer !important}
    #cd,#cr{position:fixed;top:0;left:0;z-index:2147483640;pointer-events:none;border-radius:0;margin:0}
    #cd{width:0;height:0;transition:opacity .18s ease,transform .22s cubic-bezier(.22,1,.36,1)}
    #cd svg{position:absolute;left:0;top:0;width:30px;height:20px;padding:5px 6px;box-sizing:content-box;translate:-50% -50%;overflow:visible;
      background:linear-gradient(135deg,rgba(255,255,255,.10) 0%,rgba(255,255,255,.02) 48%,rgba(25,198,214,.06) 100%);
      -webkit-backdrop-filter:saturate(155%) brightness(1.12);backdrop-filter:saturate(155%) brightness(1.12);
      border:1px solid rgba(255,255,255,.42);border-radius:9px;
      box-shadow:inset 0 1px 0.5px rgba(255,255,255,.68),inset 0 -1px 0.5px rgba(255,255,255,.22),0 6px 18px rgba(0,0,0,.35);
      transform:scale(var(--sc,1));transition:transform .18s cubic-bezier(.22,1,.36,1),border-color .18s,background .18s}
    #cd path{fill:none;stroke-width:5}
    #cd .l{stroke:#19c6d6}
    #cd .r{stroke:#ff5a2a}
    #cd .m{stroke:#fff;stroke-width:4;transform-box:fill-box;transform-origin:center}
    #cd.dn{--sc:.82}
    #cd.lg-hide{opacity:0 !important;transform:scale(.45)}
    body:not(.mv) #cd,body:not(.mv) #cr{opacity:0}
    #cr{width:0;height:0;transform-origin:center center;opacity:0;
      transition:width .26s cubic-bezier(.22,1,.36,1),height .26s cubic-bezier(.22,1,.36,1),border-radius .26s cubic-bezier(.22,1,.36,1),background .22s ease,border-color .22s ease,box-shadow .24s ease,opacity .18s ease;
      will-change:transform,width,height,border-radius}
    #cr.lg{opacity:1;border:1px solid rgba(255,255,255,.52);
      background:radial-gradient(110% 110% at var(--lx,30%) var(--ly,20%),rgba(255,255,255,.16) 0%,rgba(255,255,255,.02) 48%,rgba(255,255,255,.005) 100%);
      -webkit-backdrop-filter:saturate(155%) brightness(1.12);backdrop-filter:saturate(155%) brightness(1.12);
      box-shadow:inset 0 1px 0.5px rgba(255,255,255,.78),inset 0 -1px 0.5px rgba(255,255,255,.26),inset 0 0 10px rgba(255,255,255,.08),0 8px 24px rgba(0,0,0,.28)}
    #cr.lg::after{content:"";position:absolute;inset:0;border-radius:inherit;
      background:linear-gradient(135deg,rgba(255,255,255,.20) 0%,transparent 28%,transparent 76%,rgba(25,198,214,.14) 100%);pointer-events:none}
    .lg-zoom{scale:1.04;transition:scale .2s cubic-bezier(.22,1,.36,1),text-shadow .2s ease !important;position:relative;z-index:2}
    .lg-zoom.lg-txt{scale:1.08;text-shadow:0 0 12px rgba(25,198,214,.28)}
    #cd.gx-txt-hide{opacity:0 !important}
  `;
  document.head.appendChild(s);

  const cd = document.createElement('div');
  cd.id = 'cd';
  cd.setAttribute('aria-hidden', 'true');
  cd.innerHTML = '<svg viewBox="0 0 60 40"><path class="l" d="M22 6L6 20l16 14"/><path class="r" d="M38 6l16 14-16 14"/><path class="m" d="M33 7l-6 26"/></svg>';

  const cr = document.createElement('div');
  cr.id = 'cr';
  cr.setAttribute('aria-hidden', 'true');

  document.body.append(cd, cr);

  let mx = innerWidth / 2, my = innerHeight / 2, rx = mx, ry = my;
  let lgEl = null, lgW = 0, lgH = 0;

  const lgSel = 'a,button,[role="button"],[role="tab"],.ly-tpl';
  const inputSel = 'input[type=text],input[type=url],input[type=number],input[type=password],input[type=email],input[type=date],textarea,select';

  const resetCr = () => {
    if (lgEl) lgEl.classList.remove('lg-zoom', 'lg-txt');
    lgEl = null;
    cr.classList.remove('lg');
    cr.style.width = '';
    cr.style.height = '';
    cr.style.borderRadius = '';
    cd.classList.remove('lg-hide');
  };

  const attachLg = (el, padX, padY, br, scale = 1.04, isTxt = false) => {
    if (lgEl && lgEl !== el) lgEl.classList.remove('lg-zoom', 'lg-txt');
    el.classList.remove('lg-zoom', 'lg-txt');
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    lgEl = el;
    lgW = r.width * scale + padX * 2;
    lgH = r.height * scale + padY * 2;
    el.classList.add('lg-zoom');
    if (isTxt) el.classList.add('lg-txt');
    cr.classList.add('lg');
    cd.classList.add('lg-hide');
    cr.style.width = lgW + 'px';
    cr.style.height = lgH + 'px';
    cr.style.borderRadius = br + 'px';
  };

  addEventListener('mousemove', (e) => {
    mx = e.clientX;
    my = e.clientY;
    document.body.classList.add('mv');
    cd.style.transform = `translate3d(${mx}px,${my}px,0)`;
    if (lgEl && cr.classList.contains('lg')) {
      const r = lgEl.getBoundingClientRect();
      cr.style.setProperty('--lx', (((mx - r.left) / Math.max(1, r.width)) * 100).toFixed(1) + '%');
      cr.style.setProperty('--ly', (((my - r.top) / Math.max(1, r.height)) * 100).toFixed(1) + '%');
    }
  }, { passive: true });

  document.addEventListener('mouseover', (e) => {
    const t = e.target && e.target.closest ? e.target : (e.target && e.target.parentElement);
    if (!t) { resetCr(); return; }
    if (t.closest(inputSel)) {
      resetCr();
      cd.classList.add('gx-txt-hide');
      return;
    }
    cd.classList.remove('gx-txt-hide');
    const el = t.closest(lgSel);
    if (el && !el.disabled) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.width < 460 && r.height < 160) {
        const isTab = el.matches('.tabs button');
        if (isTab) { attachLg(el, 4, 2, 6, 1.08, true); return; }
        const isTpl = el.matches('.ly-tpl');
        if (isTpl) { attachLg(el, 3, 3, 6, 1.02, false); return; }
        const rawBr = parseFloat(getComputedStyle(el).borderRadius) || 0;
        const br = rawBr >= 8 ? Math.min(999, rawBr + 4) : Math.max(4, rawBr + 3);
        attachLg(el, 5, 4, br, 1.04, false);
        return;
      }
    }
    resetCr();
  });

  addEventListener('mousedown', () => cd.classList.add('dn'));
  addEventListener('mouseup', () => cd.classList.remove('dn'));
  addEventListener('scroll', () => { if (lgEl && !lgEl.matches(':hover')) resetCr(); }, { passive: true });
  document.addEventListener('mouseleave', () => { resetCr(); document.body.classList.remove('mv'); });

  (function loop() {
    if (lgEl && cr.classList.contains('lg')) {
      const r = lgEl.getBoundingClientRect();
      const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
      rx += (tx - rx) * 0.28;
      ry += (ty - ry) * 0.28;
      cr.style.transform = `translate3d(${rx - lgW / 2}px,${ry - lgH / 2}px,0)`;
    } else {
      rx += (mx - rx) * 0.18;
      ry += (my - ry) * 0.18;
      cr.style.transform = `translate3d(${rx}px,${ry}px,0)`;
    }
    requestAnimationFrame(loop);
  })();
})();
