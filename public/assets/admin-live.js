/* Geek Room on-page live visual editor — loaded only when isAdmin(req) is true */
(() => {
  'use strict';

  const HDR = { 'Content-Type': 'application/json', 'X-Requested-With': 'geekroom' };
  const POS_KEY = 'gr_live_dock_pos';
  const isPreview = !!(window.__GR_ADMIN__ && window.__GR_ADMIN__.previewDraft);

  const state = {
    hasDraft: false,
    draft: null,
    published: null,
    editing: false,
    dirty: false,
    busy: false,
  };

  let dockPos = loadPos();

  function loadPos() {
    try {
      const raw = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      if (raw && typeof raw.x === 'number' && typeof raw.y === 'number') return raw;
    } catch {}
    return null;
  }

  function savePos(pos) {
    dockPos = pos;
    try {
      if (pos) localStorage.setItem(POS_KEY, JSON.stringify(pos));
      else localStorage.removeItem(POS_KEY);
    } catch {}
  }

  function clampDock(bar, x, y) {
    const r = bar.getBoundingClientRect();
    const w = r.width || 320;
    const h = r.height || 40;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    return {
      x: Math.round(Math.min(maxX, Math.max(8, x))),
      y: Math.round(Math.min(maxY, Math.max(8, y))),
    };
  }

  function applyDockPos(bar) {
    if (!dockPos) {
      bar.style.left = '18px';
      bar.style.top = 'auto';
      bar.style.bottom = '18px';
      bar.style.right = 'auto';
      return;
    }
    const c = clampDock(bar, dockPos.x, dockPos.y);
    bar.style.left = c.x + 'px';
    bar.style.top = c.y + 'px';
    bar.style.bottom = 'auto';
    bar.style.right = 'auto';
  }

  function injectStyles() {
    if (document.getElementById('gr-live-css')) return;
    const s = document.createElement('style');
    s.id = 'gr-live-css';
    s.textContent = `
      #gr-live-bar{
        position:fixed;left:18px;bottom:18px;z-index:2147483000;
        display:inline-flex;align-items:stretch;flex-wrap:nowrap;
        background:#0b0d0f;
        border:1px solid rgba(255,255,255,.16);
        border-top:2px solid #19c6d6;
        border-radius:4px;
        box-shadow:0 14px 36px rgba(0,0,0,.62),0 1px 0 rgba(255,255,255,.06) inset;
        font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
        color:#e6edf3;letter-spacing:.06em;text-transform:uppercase;
        user-select:none;-webkit-user-select:none;
        max-width:calc(100vw - 16px);
        transition:border-top-color .18s ease,box-shadow .18s ease;
      }
      #gr-live-bar.is-draft{border-top-color:#ff5a2a}
      #gr-live-bar.is-editing{border-top-color:#19c6d6;box-shadow:0 16px 40px rgba(0,0,0,.7),0 0 0 1px rgba(25,198,214,.35)}
      #gr-live-bar.is-dragging{transition:none;cursor:grabbing !important;box-shadow:0 22px 48px rgba(0,0,0,.78)}
      #gr-live-bar *{box-sizing:border-box;font-family:inherit}
      #gr-live-bar .gr-grip{
        display:inline-flex;align-items:center;justify-content:center;
        width:26px;padding:0 4px;cursor:grab;color:rgba(255,255,255,.38);
        border-right:1px solid rgba(255,255,255,.09);
        transition:color .14s,background .14s;touch-action:none;
      }
      #gr-live-bar .gr-grip:hover{color:#19c6d6;background:rgba(255,255,255,.04)}
      #gr-live-bar.is-dragging .gr-grip{cursor:grabbing;color:#19c6d6}
      #gr-live-bar .gr-grip svg{width:12px;height:14px;display:block}
      #gr-live-bar .gr-st{
        display:inline-flex;align-items:center;gap:7px;
        padding:0 11px;height:36px;color:#cbd5e1;
        border-right:1px solid rgba(255,255,255,.09);
        white-space:nowrap;font-size:10.5px;letter-spacing:.11em;
      }
      #gr-live-bar .gr-dot{
        width:6px;height:6px;border-radius:1px;background:#19c6d6;
        box-shadow:0 0 8px rgba(25,198,214,.7);flex:0 0 auto;
      }
      #gr-live-bar .gr-dot.draft{background:#ff5a2a;box-shadow:0 0 8px rgba(255,90,42,.75)}
      #gr-live-bar .gr-acts{display:inline-flex;align-items:stretch}
      #gr-live-bar button,#gr-live-bar a.gr-lk{
        appearance:none;border:0;border-right:1px solid rgba(255,255,255,.09);
        background:transparent;color:#e6edf3;
        height:36px;padding:0 12px;
        font-size:11px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;
        cursor:pointer;text-decoration:none;white-space:nowrap;
        display:inline-flex;align-items:center;gap:5px;
        transition:background .13s,color .13s,opacity .13s;
      }
      #gr-live-bar .gr-acts>:last-child{border-right:0}
      #gr-live-bar button:hover:not(:disabled),#gr-live-bar a.gr-lk:hover{
        background:rgba(255,255,255,.08);color:#fff;
      }
      #gr-live-bar button:disabled{opacity:.38;cursor:not-allowed}
      #gr-live-bar button.gr-edit-on{
        background:#19c6d6;color:#051014;
      }
      #gr-live-bar button.gr-edit-on:hover:not(:disabled){
        background:#35d7e6;color:#030a0d;
      }
      #gr-live-bar button.gr-save{
        color:#6ef2ff;background:rgba(25,198,214,.1);
      }
      #gr-live-bar button.gr-save:hover:not(:disabled){
        background:rgba(25,198,214,.22);color:#b7f9ff;
      }
      #gr-live-bar button.gr-pub{
        background:#ff5a2a;color:#0a0a0a;font-weight:700;
      }
      #gr-live-bar button.gr-pub:hover:not(:disabled){
        background:#ff7045;color:#000;
      }
      #gr-live-bar button.gr-disc{
        color:#94a3b8;
      }
      #gr-live-bar button.gr-disc:hover:not(:disabled){
        color:#fca5a5;background:rgba(239,68,68,.12);
      }
      #gr-live-toast{
        position:fixed;left:18px;bottom:62px;z-index:2147483000;
        padding:7px 11px;border-radius:3px;background:#0b0d0f;
        border:1px solid rgba(255,255,255,.16);border-left:2px solid #19c6d6;
        color:#e6edf3;font:600 11px/1.25 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
        letter-spacing:.03em;box-shadow:0 10px 26px rgba(0,0,0,.55);
        opacity:0;pointer-events:none;transform:translateY(4px);
        transition:opacity .16s,transform .16s;max-width:min(360px,calc(100vw - 32px));
      }
      #gr-live-toast.show{opacity:1;transform:translateY(0)}
      #gr-live-toast.err{border-left-color:#ef4444;color:#fecaca}
      #gr-live-toast.ok{border-left-color:#19c6d6;color:#d6fafd}
      body.gr-editing [data-edit]{
        outline:1px dashed rgba(25,198,214,.62);outline-offset:3px;border-radius:2px;
        cursor:text !important;pointer-events:auto !important;
        transition:outline-color .12s,background-color .12s;
      }
      body.gr-editing [data-edit]:hover{
        outline-color:#19c6d6;background-color:rgba(25,198,214,.09);
      }
      body.gr-editing [data-edit]:focus{
        outline:1.5px solid #19c6d6;outline-offset:3px;background-color:rgba(25,198,214,.14);
      }
      body.gr-editing [data-edit][contenteditable="plaintext-only"],
      body.gr-editing [data-edit][contenteditable="true"]{
        -webkit-user-select:text;user-select:text;
      }
      .gr-stat-chip{
        display:inline-flex;align-items:center;margin-left:6px;padding:2px 5px;
        border-radius:2px;font:700 9px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
        letter-spacing:.08em;text-transform:uppercase;vertical-align:middle;
        background:#0b0d0f;color:#19c6d6;border:1px solid rgba(25,198,214,.45);
        user-select:none;
      }
      .gr-stat-chip.manual{color:#ff845e;border-color:rgba(255,90,42,.5)}
      body.gr-editing #cr,body.gr-editing #cd{opacity:0 !important;pointer-events:none !important}
      body.gr-editing,body.gr-editing *{cursor:auto !important}
      body.gr-editing [data-edit]{cursor:text !important}
      body.gr-editing [data-edit-img]{position:relative;outline:1.5px dashed rgba(25,198,214,.75);outline-offset:3px;cursor:pointer !important}
      body.gr-editing [data-edit-img]::after{content:'CLICK TO SWAP IMAGE';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:6px 10px;border-radius:3px;background:rgba(11,13,15,.92);border:1px solid #19c6d6;color:#d6fafd;font:700 10px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.09em;white-space:nowrap;pointer-events:none;opacity:.88;transition:opacity .15s,background .15s}
      body.gr-editing [data-edit-img]:hover::after{opacity:1;background:#19c6d6;color:#051014}
      body.gr-editing #gr-live-bar button,body.gr-editing #gr-live-bar a,body.gr-editing #gr-hist-pop button{cursor:pointer !important}
      body.gr-editing #gr-live-bar .gr-grip{cursor:grab !important}
      body.gr-editing #gr-live-bar.is-dragging .gr-grip{cursor:grabbing !important}
      #gr-hist-pop{position:fixed;z-index:2147483001;width:300px;max-width:calc(100vw - 24px);max-height:320px;overflow-y:auto;background:#0b0d0f;border:1px solid rgba(255,255,255,.18);border-top:2px solid #19c6d6;border-radius:4px;box-shadow:0 18px 44px rgba(0,0,0,.72);padding:8px;font:600 11px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#e6edf3}
      #gr-hist-pop .gr-hh{display:flex;justify-content:space-between;align-items:center;padding:2px 2px 8px;border-bottom:1px solid rgba(255,255,255,.1);margin-bottom:6px;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#94a3b8}
      #gr-hist-pop .gr-hh button{background:none;border:0;color:#94a3b8;cursor:pointer;font-size:14px;line-height:1;padding:0 2px}
      #gr-hist-pop .gr-hh button:hover{color:#fff}
      #gr-hist-pop .gr-hi{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 6px;border-bottom:1px solid rgba(255,255,255,.06)}
      #gr-hist-pop .gr-hi:last-child{border-bottom:0}
      #gr-hist-pop .gr-hi small{display:block;font-weight:500;font-size:10px;color:#94a3b8;margin-top:2px}
      #gr-hist-pop .gr-hi button{appearance:none;background:rgba(25,198,214,.12);border:1px solid rgba(25,198,214,.5);color:#7ef7ff;border-radius:3px;padding:4px 8px;font:700 10px/1 inherit;letter-spacing:.06em;text-transform:uppercase;cursor:pointer;flex:0 0 auto}
      #gr-hist-pop .gr-hi button:hover{background:#19c6d6;color:#051014}
      #gr-hist-pop .gr-he{padding:12px 6px;font-size:10.5px;color:#94a3b8;text-align:center}
    `;
    document.head.appendChild(s);
  }

  let toastTimer = null;
  function positionToast() {
    const t = document.getElementById('gr-live-toast');
    const bar = document.getElementById('gr-live-bar');
    if (!t || !bar) return;
    const r = bar.getBoundingClientRect();
    const above = r.top > 56;
    t.style.left = Math.max(8, Math.min(window.innerWidth - 368, r.left)) + 'px';
    if (above) {
      t.style.bottom = (window.innerHeight - r.top + 8) + 'px';
      t.style.top = 'auto';
    } else {
      t.style.top = (r.bottom + 8) + 'px';
      t.style.bottom = 'auto';
    }
  }

  function toast(msg, kind = 'ok', ms = 3200) {
    const el = document.getElementById('gr-live-toast');
    if (!el) return;
    positionToast();
    el.textContent = msg;
    el.className = 'show ' + kind;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, ms);
  }

  function cleanText(el) {
    return String(el.textContent || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeStatInput(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s || s === 'auto') return 'auto';
    const digits = s.replace(/[^\d]/g, '');
    return digits ? String(Math.min(999999, +digits)) : 'auto';
  }

  function setByPath(layout, path, value) {
    if (!layout || !path) return;
    const parts = path.split('.');
    if (parts[0] === 'copy' && parts[1]) {
      layout.copy = layout.copy || {};
      layout.copy[parts[1]] = value;
      return;
    }
    if (parts[0] === 'hero' && parts[1]) {
      layout.hero = layout.hero || {};
      layout.hero[parts[1]] = value;
      return;
    }
    if (parts[0] === 'sec' && parts[1]) {
      const sec = (layout.sections || []).find((x) => x.id === parts[1]);
      if (!sec) return;
      if (parts.length === 3 && (parts[2] === 'label' || parts[2] === 'heading' || parts[2] === 'subheading')) {
        sec[parts[2]] = value;
        return;
      }
      if (parts[2] === 'data') {
        sec.data = sec.data || {};
        let cur = sec.data;
        for (let i = 3; i < parts.length - 1; i++) {
          const k = parts[i];
          if (cur == null || typeof cur !== 'object') return;
          if (/^\d+$/.test(k)) cur = cur[+k];
          else {
            if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
            cur = cur[k];
          }
        }
        const last = parts[parts.length - 1];
        if (cur && typeof cur === 'object') {
          cur[/^\d+$/.test(last) ? +last : last] = value;
        }
      }
    }
  }

  function collectLayoutFromDom() {
    const next = JSON.parse(JSON.stringify(state.draft || state.published || {}));
    document.querySelectorAll('[data-edit]').forEach((el) => {
      const key = el.getAttribute('data-edit');
      let val = cleanText(el);
      if (el.hasAttribute('data-stat-key')) {
        val = normalizeStatInput(val);
      }
      if (key) setByPath(next, key, val);
    });
    return next;
  }

  function updateStatChips(on) {
    document.querySelectorAll('.gr-stat-chip').forEach((c) => c.remove());
    if (!on) return;
    document.querySelectorAll('[data-stat-key]').forEach((el) => {
      const mode = normalizeStatInput(cleanText(el)) === 'auto' ? 'auto' : 'manual';
      const autoN = el.getAttribute('data-stat-auto') || '0';
      const lab = el.nextElementSibling;
      if (!lab) return;
      const chip = document.createElement('span');
      chip.className = 'gr-stat-chip' + (mode === 'manual' ? ' manual' : '');
      chip.textContent = mode === 'auto' ? `AUTO · ${autoN}` : 'MANUAL';
      chip.title = mode === 'auto'
        ? `Auto-calculated from database (${autoN}). Type a number to override.`
        : `Manual override. Type "auto" or leave blank to auto-count (${autoN}).`;
      lab.insertAdjacentElement('afterend', chip);
    });
  }

  function setEditing(on) {
    state.editing = !!on;
    document.body.classList.toggle('gr-editing', state.editing);
    document.querySelectorAll('[data-edit]').forEach((el) => {
      if (state.editing) {
        if (el.hasAttribute('data-split') || el.hasAttribute('data-words')) {
          if (!el.dataset.origHtml) el.dataset.origHtml = el.innerHTML;
          el.textContent = cleanText(el);
        }
        if (el.hasAttribute('data-stat-key')) {
          const mode = el.getAttribute('data-stat-mode') || 'auto';
          const autoN = el.getAttribute('data-stat-auto') || '0';
          el.title = `Type a number to override, or "auto" to count from DB (${autoN})`;
          if (!state.dirty && mode === 'auto') el.textContent = 'auto';
          else if (!state.dirty && el.dataset.n) el.textContent = el.dataset.n;
        }
        el.setAttribute('contenteditable', 'plaintext-only');
        el.setAttribute('spellcheck', el.hasAttribute('data-stat-key') ? 'false' : 'true');
        if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
      } else {
        el.removeAttribute('contenteditable');
        if (el.dataset.origHtml && !state.dirty) {
          el.innerHTML = el.dataset.origHtml;
        }
        if (el.hasAttribute('data-stat-key') && !state.dirty) {
          const mode = el.getAttribute('data-stat-mode') || 'auto';
          el.textContent = mode === 'auto' ? (el.getAttribute('data-stat-auto') || el.dataset.n || '0') : (el.dataset.n || '0');
        }
      }
    });
    updateStatChips(state.editing);
    renderBar();
    if (state.editing) toast('Edit any highlighted text. Stats accept a number or "auto".', 'ok', 3400);
  }

  async function api(url, method = 'GET', body) {
    const opts = { method, headers: HDR, credentials: 'same-origin' };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function loadDraft() {
    try {
      const data = await api('/api/admin/layout/draft');
      state.hasDraft = !!data.hasDraft;
      state.draft = data.draft;
      state.published = data.published;
      renderBar();
    } catch (e) {
      toast('Could not load draft: ' + e.message, 'err');
    }
  }

  async function saveDraft() {
    if (state.busy) return;
    state.busy = true;
    renderBar();
    try {
      const payload = collectLayoutFromDom();
      const data = await api('/api/admin/layout/draft', 'PUT', payload);
      state.draft = data.draft;
      state.hasDraft = true;
      state.dirty = false;
      toast('Draft saved (unpublished) — click Publish to go live.', 'ok', 4200);
    } catch (e) {
      toast('Save failed: ' + e.message, 'err', 4500);
    } finally {
      state.busy = false;
      renderBar();
    }
  }

  async function publishDraft() {
    if (state.busy) return;
    if (state.dirty) {
      await saveDraft();
      if (state.dirty) return;
    }
    if (!state.hasDraft) {
      toast('No draft to publish', 'err');
      return;
    }
    state.busy = true;
    renderBar();
    try {
      const data = await api('/api/admin/layout/publish', 'POST');
      state.hasDraft = false;
      state.dirty = false;
      state.published = data.layout;
      state.draft = data.layout;
      toast('Published live — reloading…', 'ok', 1500);
      setTimeout(() => { location.href = '/'; }, 600);
    } catch (e) {
      toast('Publish failed: ' + e.message, 'err', 4500);
      state.busy = false;
      renderBar();
    }
  }

  async function discardDraft() {
    if (state.busy || (!state.hasDraft && !state.dirty)) return;
    if (!confirm('Discard all unpublished draft changes and revert to the live site?')) return;
    state.busy = true;
    renderBar();
    try {
      await api('/api/admin/layout/draft', 'DELETE');
      state.hasDraft = false;
      state.dirty = false;
      toast('Draft discarded — reloading…', 'ok', 1400);
      setTimeout(() => { location.href = '/'; }, 500);
    } catch (e) {
      toast('Discard failed: ' + e.message, 'err');
      state.busy = false;
      renderBar();
    }
  }

  function wireDrag(grip, bar) {
    let dragging = false;
    let startX = 0, startY = 0, origX = 0, origY = 0;

    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      const r = bar.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origX = r.left;
      origY = r.top;
      bar.classList.add('is-dragging');
      grip.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    grip.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const c = clampDock(bar, origX + (e.clientX - startX), origY + (e.clientY - startY));
      bar.style.left = c.x + 'px';
      bar.style.top = c.y + 'px';
      bar.style.bottom = 'auto';
      bar.style.right = 'auto';
      dockPos = c;
    });

    const stop = (e) => {
      if (!dragging) return;
      dragging = false;
      bar.classList.remove('is-dragging');
      try { grip.releasePointerCapture(e.pointerId); } catch {}
      savePos(dockPos);
      positionToast();
    };
    grip.addEventListener('pointerup', stop);
    grip.addEventListener('pointercancel', stop);

    grip.addEventListener('dblclick', () => {
      savePos(null);
      applyDockPos(bar);
      positionToast();
      toast('Dock reset to bottom-left', 'ok', 1800);
    });
  }

  function renderBar() {
    let bar = document.getElementById('gr-live-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'gr-live-bar';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Admin live editor');
      document.body.appendChild(bar);
    }
    const isDraftState = state.hasDraft || state.dirty;
    bar.classList.toggle('is-draft', isDraftState);
    bar.classList.toggle('is-editing', state.editing);

    const statusText = state.dirty
      ? 'Unsaved'
      : isPreview && state.hasDraft
        ? 'Draft view'
        : state.hasDraft
          ? 'Draft'
          : 'Live';

    bar.innerHTML = '';

    const grip = document.createElement('div');
    grip.className = 'gr-grip';
    grip.title = 'Drag to move · double-click to reset';
    grip.innerHTML = '<svg viewBox="0 0 12 14" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="2.5" r="1.2"/><circle cx="8.5" cy="2.5" r="1.2"/><circle cx="3.5" cy="7" r="1.2"/><circle cx="8.5" cy="7" r="1.2"/><circle cx="3.5" cy="11.5" r="1.2"/><circle cx="8.5" cy="11.5" r="1.2"/></svg>';
    wireDrag(grip, bar);
    bar.appendChild(grip);

    const st = document.createElement('span');
    st.className = 'gr-st';
    st.innerHTML = `<i class="gr-dot${isDraftState ? ' draft' : ''}"></i><span></span>`;
    st.lastChild.textContent = statusText;
    bar.appendChild(st);

    const acts = document.createElement('div');
    acts.className = 'gr-acts';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = state.editing ? 'gr-edit-on' : '';
    editBtn.textContent = state.editing ? 'Done' : 'Edit';
    editBtn.disabled = state.busy;
    editBtn.addEventListener('click', () => setEditing(!state.editing));
    acts.appendChild(editBtn);

    if (state.editing || state.dirty) {
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'gr-save';
      saveBtn.textContent = state.busy ? 'Saving…' : 'Save Draft';
      saveBtn.disabled = state.busy;
      saveBtn.addEventListener('click', saveDraft);
      acts.appendChild(saveBtn);
    }

    if (state.hasDraft || state.dirty) {
      const pubBtn = document.createElement('button');
      pubBtn.type = 'button';
      pubBtn.className = 'gr-pub';
      pubBtn.textContent = 'Publish';
      pubBtn.disabled = state.busy;
      pubBtn.addEventListener('click', publishDraft);
      acts.appendChild(pubBtn);

      if (state.hasDraft && !state.editing) {
        const prev = document.createElement('a');
        prev.className = 'gr-lk';
        prev.href = isPreview ? '/' : '/?preview=draft';
        prev.textContent = isPreview ? 'Live' : 'Preview';
        acts.appendChild(prev);
      }

      const discBtn = document.createElement('button');
      discBtn.type = 'button';
      discBtn.className = 'gr-disc';
      discBtn.textContent = 'Discard';
      discBtn.disabled = state.busy;
      discBtn.addEventListener('click', discardDraft);
      acts.appendChild(discBtn);
    }

    const histBtn = document.createElement('button');
    histBtn.type = 'button';
    histBtn.textContent = 'History';
    histBtn.disabled = state.busy;
    histBtn.addEventListener('click', toggleHistory);
    acts.appendChild(histBtn);

    const adm = document.createElement('a');
    adm.className = 'gr-lk';
    adm.href = '/admin';
    adm.textContent = 'Admin ↗';
    acts.appendChild(adm);

    bar.appendChild(acts);
    applyDockPos(bar);
  }

  function closeHistory() {
    const old = document.getElementById('gr-hist-pop');
    if (old) old.remove();
  }

  async function toggleHistory() {
    const existing = document.getElementById('gr-hist-pop');
    if (existing) { existing.remove(); return; }
    const bar = document.getElementById('gr-live-bar');
    if (!bar) return;
    const pop = document.createElement('div');
    pop.id = 'gr-hist-pop';
    pop.innerHTML = '<div class="gr-hh"><span>Revision History</span><button type="button" aria-label="Close">×</button></div><div class="gr-he">Loading…</div>';
    pop.querySelector('button').addEventListener('click', closeHistory);
    const r = bar.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(window.innerWidth - 312, r.left)) + 'px';
    if (r.top > 240) {
      pop.style.bottom = (window.innerHeight - r.top + 8) + 'px';
    } else {
      pop.style.top = (r.bottom + 8) + 'px';
    }
    document.body.appendChild(pop);
    try {
      const data = await api('/api/admin/layout/history');
      const list = Array.isArray(data.history) ? data.history : [];
      const body = pop.querySelector('.gr-he');
      if (!list.length) {
        body.textContent = 'No previous versions yet. Snapshots appear whenever you publish.';
        return;
      }
      body.replaceWith(...list.map((rev) => {
        const row = document.createElement('div');
        row.className = 'gr-hi';
        const info = document.createElement('div');
        const t = document.createElement('div');
        t.textContent = rev.label || 'Snapshot';
        const sm = document.createElement('small');
        sm.textContent = new Date(rev.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
        info.append(t, sm);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Rollback';
        btn.addEventListener('click', async () => {
          if (!confirm(`Restore "${rev.label}" (${sm.textContent}) live?`)) return;
          btn.disabled = true;
          btn.textContent = '…';
          try {
            await api('/api/admin/layout/rollback', 'POST', { id: rev.id });
            toast('Rolled back live — reloading…', 'ok', 1400);
            setTimeout(() => { location.href = '/'; }, 500);
          } catch (e) {
            toast('Rollback failed: ' + e.message, 'err');
            btn.disabled = false;
            btn.textContent = 'Rollback';
          }
        });
        row.append(info, btn);
        return row;
      }));
    } catch (e) {
      const body = pop.querySelector('.gr-he');
      if (body) body.textContent = 'Could not load history: ' + e.message;
    }
  }

  function pickAndSwapImage(container) {
    const path = container.getAttribute('data-edit-img');
    if (!path || state.busy) return;
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/jpeg,image/png,image/webp';
    inp.addEventListener('change', async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) {
        toast('Image must be 3 MB or smaller', 'err');
        return;
      }
      state.busy = true;
      renderBar();
      toast('Uploading image…', 'ok', 2000);
      try {
        const res = await fetch('/api/upload?kind=project', {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'image/jpeg', 'X-Requested-With': 'geekroom' },
          credentials: 'same-origin',
          body: file,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.url) throw new Error(data.error || 'Upload failed');
        state.draft = state.draft || JSON.parse(JSON.stringify(state.published || {}));
        setByPath(state.draft, path, data.url);
        container.classList.remove('empty');
        let img = container.querySelector('img');
        if (!img) {
          container.innerHTML = '';
          img = document.createElement('img');
          img.alt = '';
          container.appendChild(img);
        }
        img.src = data.url;
        state.dirty = true;
        toast('Image updated in draft — click Save Draft, then Publish.', 'ok', 4200);
      } catch (e) {
        toast('Upload failed: ' + e.message, 'err', 4500);
      } finally {
        state.busy = false;
        renderBar();
      }
    });
    inp.click();
  }

  function wireEvents() {
    document.addEventListener('input', (e) => {
      if (!state.editing) return;
      const hit = e.target && e.target.closest && e.target.closest('[data-edit]');
      if (hit) {
        if (hit.hasAttribute('data-stat-key')) {
          updateStatChips(true);
        }
        if (!state.dirty) {
          state.dirty = true;
          renderBar();
        }
      }
    });

    document.addEventListener('click', (e) => {
      const pop = document.getElementById('gr-hist-pop');
      if (pop && !e.target.closest('#gr-hist-pop') && !e.target.closest('#gr-live-bar')) closeHistory();
      if (!state.editing) return;
      if (e.target && e.target.closest && (e.target.closest('#gr-live-bar') || e.target.closest('#gr-hist-pop'))) return;
      const imgBox = e.target && e.target.closest && e.target.closest('[data-edit-img]');
      if (imgBox) {
        e.preventDefault();
        e.stopPropagation();
        pickAndSwapImage(imgBox);
        return;
      }
      const ed = e.target && e.target.closest && e.target.closest('[data-edit]');
      if (ed) {
        const interactive = ed.closest('a, button, summary');
        if (interactive) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    }, true);

    document.addEventListener('submit', (e) => {
      if (state.editing) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (!state.editing) return;
      if (e.key === 'Escape') {
        setEditing(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveDraft();
        return;
      }
      if (e.key === 'Enter' && e.target && e.target.closest && e.target.closest('[data-edit]')) {
        e.preventDefault();
      }
    });

    window.addEventListener('resize', () => {
      const bar = document.getElementById('gr-live-bar');
      if (bar && dockPos) applyDockPos(bar);
    });
  }

  function init() {
    injectStyles();
    const t = document.createElement('div');
    t.id = 'gr-live-toast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    document.body.appendChild(t);
    wireEvents();
    renderBar();
    loadDraft();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
