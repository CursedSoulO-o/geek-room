// Shared helpers for the admin and member panels (no framework).
(() => {
  const $ = (s, c = document) => c.querySelector(s);
  // h('div',{class:'x',onclick:fn},child,…): builds DOM safely (text is never parsed as HTML)
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(kid));
    return e;
  };

  async function api(path, o = {}) {
    const r = await fetch(path, {
      method: o.method || 'GET', credentials: 'same-origin',
      headers: { 'X-Requested-With': 'geekroom', ...(o.body && !o.raw ? { 'Content-Type': 'application/json' } : {}), ...(o.headers || {}) },
      body: o.raw ? o.body : o.body ? JSON.stringify(o.body) : undefined,
    });
    let d = null;
    try { d = await r.json(); } catch { /* empty */ }
    if (!r.ok) { const e = new Error((d && d.error) || `Request failed (${r.status})`); e.status = r.status; e.code = d && d.code; throw e; }
    return d;
  }

  let tt;
  function toast(msg, err) {
    let t = $('.toast');
    if (!t) { t = h('div', { class: 'toast', role: 'status' }); document.body.append(t); }
    t.textContent = msg; t.className = 'toast on' + (err ? ' err' : '');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200);
  }

  // Resizes in the browser first (avatars: centred square 640px; others: max 1400px wide) so uploads stay small and fast.
  async function uploadImage(file, { kind, member }) {
    if (!file || !/^image\//.test(file.type)) throw new Error('Please choose an image file');
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error('That image format is not supported. Use JPG, PNG or WebP.'); }
    const c = document.createElement('canvas'), x = c.getContext('2d');
    if (kind === 'avatar') {
      const s = Math.min(bmp.width, bmp.height), out = Math.min(s, 640);
      c.width = c.height = out; x.fillStyle = '#fff'; x.fillRect(0, 0, out, out);
      x.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, out, out);
    } else {
      const k = Math.min(1, 1400 / bmp.width);
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    const q = new URLSearchParams({ kind }); if (member) q.set('member', member);
    return (await api('/api/upload?' + q, { method: 'POST', body: blob, raw: true, headers: { 'Content-Type': 'image/jpeg' } })).url;
  }

  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const avatar = (m, cls = '') => (m.avatar_url ? h('img', { class: 'av ' + cls, src: m.avatar_url, alt: '' }) : h('span', { class: 'av ' + cls }, initials(m.display_name)));

  function overlay(onClose) {
    const ov = h('div', { class: 'ov' });
    ov.addEventListener('click', onClose);
    document.body.append(ov); requestAnimationFrame(() => ov.classList.add('on'));
    return ov;
  }

  function modal(children) {
    return new Promise((resolve) => {
      const done = () => { m.classList.remove('on'); ov.classList.remove('on'); setTimeout(() => { m.remove(); ov.remove(); }, 250); resolve(); };
      const ov = overlay(done), m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, children(done));
      ov.style.zIndex = 40; document.body.append(m); requestAnimationFrame(() => m.classList.add('on'));
    });
  }
  const confirmBox = (title, text, label = 'Delete') => new Promise((resolve) => {
    modal((close) => [h('h2', {}, title), h('p', {}, text), h('div', { class: 'row', style: 'margin-top:1.2rem' },
      h('button', { class: 'btn dng', onclick: () => { resolve(true); close(); } }, label),
      h('button', { class: 'btn', onclick: () => { resolve(false); close(); } }, 'Cancel'))]).then(() => resolve(false));
  });

  async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); } catch { toast('Copy failed: select the text manually', true); } }

  // Generic slide-in form. fields: [{k,l,t,req,hint,ph,opts,kind,member,readonly}]
  // t: text | textarea | url | number | date | check | select | image | tags | links
  function form({ title, fields, values = {}, submitLabel = 'Save', onSubmit, note, preview }) {
    const st = { ...values };
    let upd = () => {}; // live preview refresher (set below)
    const fm = h('form', { novalidate: true });
    const err = h('p', { class: 'ferr', role: 'alert' });
    const save = h('button', { class: 'btn pri', type: 'submit' }, submitLabel);
    const close = () => { dr.classList.remove('on'); ov.classList.remove('on'); setTimeout(() => { dr.remove(); ov.remove(); }, 350); };
    const ov = overlay(close);

    fields.forEach((f) => {
      const lab = (inner) => h('label', { class: 'f' }, h('span', {}, f.l + (f.req ? ' *' : '')), inner, f.hint ? h('small', {}, f.hint) : null);
      const val = st[f.k];
      if (f.t === 'check') {
        const i = h('input', { type: 'checkbox', checked: !!val, onchange: () => (st[f.k] = i.checked) });
        fm.append(h('label', { class: 'chk' }, i, f.l)); return;
      }
      if (f.t === 'image') {
        const prev = h('div', { class: 'prev' + (f.kind === 'avatar' ? '' : ' wide') }, 'No image');
        const show = () => { upd(); prev.replaceChildren(); if (st[f.k]) prev.append(h('img', { src: st[f.k], alt: '', style: 'width:100%;height:100%;object-fit:cover' })); else prev.textContent = 'No image'; };
        const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
        const pick = h('button', { type: 'button', class: 'btn sm', onclick: () => file.click() }, 'Choose image');
        const del = h('button', { type: 'button', class: 'btn sm dng', onclick: () => { st[f.k] = ''; show(); } }, 'Remove');
        file.addEventListener('change', async () => {
          if (!file.files[0]) return;
          pick.disabled = true; pick.textContent = 'Uploading…'; err.textContent = '';
          try { st[f.k] = await uploadImage(file.files[0], { kind: f.kind, member: typeof f.member === 'function' ? f.member() : f.member }); show(); }
          catch (e) { err.textContent = e.message; }
          pick.disabled = false; pick.textContent = 'Choose image'; file.value = '';
        });
        show();
        fm.append(lab(h('div', { class: 'imgf' }, prev, h('div', { class: 'row', style: 'flex-direction:column;align-items:flex-start' }, pick, del, file)))); return;
      }
      let inp;
      if (f.t === 'textarea') inp = h('textarea', { maxlength: f.max, placeholder: f.ph }, val || '');
      else if (f.t === 'select') inp = h('select', {}, f.opts.map(([v, t]) => h('option', { value: v, selected: String(val ?? '') === String(v) }, t)));
      else if (f.t === 'tags') inp = h('input', { type: 'text', placeholder: f.ph || 'Web, React, AI', value: (val || []).join(', ') });
      else if (f.t === 'links') {
        inp = h('textarea', { placeholder: f.ph || 'Portfolio | https://me.dev\nTwitter | https://x.com/me', rows: 4 }, (val || []).map((l) => (l.url ? `${l.label} | ${l.url}` : l.label)).join('\n'));
      } else inp = h('input', { type: f.t === 'number' ? 'number' : f.t === 'url' ? 'text' : f.t || 'text', maxlength: f.max, placeholder: f.ph, value: val ?? '', readonly: f.readonly, min: f.t === 'number' ? 0 : null });
      const read = () => {
        if (f.t === 'tags') return inp.value.split(',').map((x) => x.trim()).filter(Boolean);
        if (f.t === 'links') return inp.value.split('\n').map((ln) => ln.trim()).filter(Boolean).map((ln) => { const i = ln.indexOf('|'); return i < 0 ? { label: '', url: ln } : { label: ln.slice(0, i).trim(), url: ln.slice(i + 1).trim() }; });
        return inp.value;
      };
      st[Symbol.for(f.k)] = read; // reader, evaluated on submit
      fm.append(lab(inp));
      if (f.onInput) inp.addEventListener('input', () => f.onInput(inp.value, fm));
      inp.dataset.k = f.k;
    });

    let box = null;
    if (preview) {
      box = h('div', { class: 'pvbox' });
      upd = () => { const out = { ...st }; fields.forEach((f) => { const r = st[Symbol.for(f.k)]; if (r) out[f.k] = r(); }); try { box.replaceChildren(h('small', { class: 'pvl' }, 'Live preview: how it looks on the website'), preview(out)); } catch { /* keep the last preview */ } };
      fm.addEventListener('input', upd); fm.addEventListener('change', upd);
    }
    fm.append(err, h('div', { class: 'row' }, save, h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel')));
    fm.addEventListener('submit', async (e) => {
      e.preventDefault(); err.textContent = ''; save.disabled = true;
      const out = { ...st };
      fields.forEach((f) => { const r = st[Symbol.for(f.k)]; if (r) out[f.k] = r(); });
      for (const f of fields) if (f.req && (out[f.k] === '' || out[f.k] == null)) { err.textContent = `${f.l} is required`; save.disabled = false; return; }
      try { await onSubmit(out); close(); } catch (ex) { err.textContent = ex.message; save.disabled = false; }
    });
    const dr = h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), note ? h('p', { class: 'muted' }, note) : null, box, fm);
    if (preview) { dr.classList.add('wide'); upd(); }
    document.body.append(dr); requestAnimationFrame(() => dr.classList.add('on'));
    const first = fm.querySelector('input:not([type=checkbox]):not([hidden]),textarea'); if (first) setTimeout(() => first.focus(), 300);
    return { close, fm };
  }

  // Same look as a project card on the website (title split rule, tags, cover, numeral).
  function projectPreview(v, owner) {
    const t = String(v.title || '').trim(), m = t.match(/^(.*?)([ .][^ .]+)$/);
    const tags = (Array.isArray(v.tags) ? v.tags : String(v.tags || '').split(',')).map((x) => String(x).trim()).filter(Boolean).slice(0, 6);
    const link = (u, l) => (u ? h('span', { class: 'pvlk' }, l + ' ↗') : null);
    return h('article', { class: 'pvcard' },
      h('span', { class: 'pvno' }, '01'),
      v.live_preview && /^https:\/\//.test(v.url || '') ? h('div', { class: 'pvim live' }, h('iframe', { src: v.url, loading: 'lazy', sandbox: 'allow-scripts allow-same-origin allow-forms', referrerpolicy: 'no-referrer', tabindex: '-1', title: 'Live preview' }), h('span', {}, 'Live preview')) : v.image_url ? h('img', { class: 'pvim', src: v.image_url, alt: '' }) : h('div', { class: 'pvim empty' }, 'Cover image'),
      h('h3', {}, t ? (m && m[1] ? [m[1], h('em', {}, m[2])] : t) : 'Project title'),
      h('p', {}, v.description || 'A short description shows here.'),
      h('div', {}, tags.length ? tags.map((x) => h('span', { class: 'pvt' }, x)) : h('span', { class: 'pvt off' }, 'tags')),
      h('div', { class: 'pvmeta' }, owner ? 'By ' + owner : null, link(v.url, 'Live'), link(v.repo_url, 'Code')));
  }

  window.GRP = { projectPreview, $, h, api, toast, uploadImage, form, modal, confirmBox, copy, avatar, initials };
})();
