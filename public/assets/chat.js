/* Geek Room assistant overlay. No dependencies. Talks to /api/chat (NDJSON stream). */
(function () {
  'use strict';
  if (window.__gxc) return; window.__gxc = 1;
  var $ = function (t, c, h) { var e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ICON = {
    send: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    clear: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11"/><path d="M5 15V5h10"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M7 11v9H4v-9zM7 11l4-8c2 0 3 1 3 3l-1 4h6l-2 9H7"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M7 13V4H4v9zM7 13l4 8c2 0 3-1 3-3l-1-4h6l-2-9H7"/></svg>'
  };

  // ---- tiny, safe markdown: escapes everything first, then allows a fixed set of tags ----
  function inline(s, srcs) {
    s = esc(s);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, function (m, t, u) { return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + t + '</a>'; });
    s = s.replace(/\[(\d{1,2})\]/g, function (m, n) { return srcs && srcs[n - 1] ? '<sup><a href="#" data-src="' + n + '" aria-label="Source ' + n + '">' + n + '</a></sup>' : m; });
    return s;
  }
  function md(text, srcs) {
    var lines = String(text).replace(/\r/g, '').split('\n'), out = [], i = 0;
    while (i < lines.length) {
      var l = lines[i];
      if (!l.trim()) { i++; continue; }
      var h = /^#{1,4}\s+(.*)$/.exec(l);
      if (h) { out.push('<h4>' + inline(h[1], srcs) + '</h4>'); i++; continue; }
      if (/^\s*[-*•]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l)) {
        var ord = /^\s*\d+[.)]/.test(l), items = [];
        while (i < lines.length && (ord ? /^\s*\d+[.)]\s+/ : /^\s*[-*•]\s+/).test(lines[i])) { items.push('<li>' + inline(lines[i].replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''), srcs) + '</li>'); i++; }
        out.push((ord ? '<ol>' : '<ul>') + items.join('') + (ord ? '</ol>' : '</ul>')); continue;
      }
      if (/^\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        var row = function (r) { return r.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); };
        var head = row(l); i += 2; var body = [];
        while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) { body.push(row(lines[i])); i++; }
        out.push('<div class="gxc-tw"><table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c, srcs) + '</th>'; }).join('') + '</tr></thead><tbody>' + body.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inline(c, srcs) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>'); continue;
      }
      var para = [];
      while (i < lines.length && lines[i].trim() && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i])) { para.push(inline(lines[i], srcs)); i++; }
      out.push('<p>' + para.join('<br>') + '</p>');
    }
    return out.join('');
  }

  var cfg = null, history = [], busy = false, ctrl = null, root, panel, log, ta, sendBtn, cnt, fab, lastQ = '';
  var KEY = 'gxc:v1';
  function load() { try { var d = JSON.parse(sessionStorage.getItem(KEY) || '[]'); return Array.isArray(d) ? d.slice(-16) : []; } catch (e) { return []; } }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(history.slice(-16))); } catch (e) {} }

  function scroll() { log.scrollTop = log.scrollHeight; }
  function addUser(t) { var m = $('div', 'gxc-m u'); m.appendChild($('div', 'gxc-b')).textContent = t; log.appendChild(m); scroll(); }
  function addBot() {
    var m = $('div', 'gxc-m b'), b = $('div', 'gxc-b'); m.appendChild(b); log.appendChild(m); scroll();
    return { m: m, b: b, text: '', srcs: [] };
  }
  function renderBot(r) { r.b.innerHTML = md(r.text, r.srcs); scroll(); }
  function status(r, label) { r.b.innerHTML = '<div class="gxc-st"><span class="gxc-ty"><i></i><i></i><i></i></span><span>' + esc(label || 'Thinking…') + '</span></div>'; }

  function addSources(r) {
    if (!r.srcs.length) return;
    var d = $('details', 'gxc-src'), s = $('summary', null, r.srcs.length + ' source' + (r.srcs.length > 1 ? 's' : '')), ol = $('ol');
    r.srcs.forEach(function (x, i) {
      var li = $('li'); li.id = 'gxc-s' + i + '-' + Date.now();
      var t = x.url ? '<a href="' + esc(x.url) + '">' + esc(x.title) + '</a>' : esc(x.title);
      li.innerHTML = '<b>[' + (i + 1) + ']</b> ' + t + (x.page ? ' · page ' + esc(x.page) : '') + '<span>' + esc(x.snippet || '') + '</span>';
      li.dataset.n = i + 1; ol.appendChild(li);
    });
    d.appendChild(s); d.appendChild(ol); r.m.appendChild(d); r.src = d;
  }
  function addActions(r, id) {
    var a = $('div', 'gxc-act'), cp = $('button', null, ICON.copy + 'Copy'), up = $('button', null, ICON.up), dn = $('button', null, ICON.down);
    cp.type = up.type = dn.type = 'button'; up.setAttribute('aria-label', 'Good answer'); dn.setAttribute('aria-label', 'Bad answer');
    cp.onclick = function () { try { navigator.clipboard.writeText(r.text); cp.lastChild.textContent = 'Copied'; setTimeout(function () { cp.lastChild.textContent = 'Copy'; }, 1500); } catch (e) {} };
    var rate = function (v, btn, other) {
      if (!id) return; btn.setAttribute('aria-pressed', 'true'); other.removeAttribute('aria-pressed');
      fetch('/api/chat/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'geekroom' }, body: JSON.stringify({ id: id, rating: v }) }).catch(function () {});
    };
    up.onclick = function () { rate(1, up, dn); }; dn.onclick = function () { rate(-1, dn, up); };
    a.appendChild(cp); if (id) { a.appendChild(up); a.appendChild(dn); }
    r.m.appendChild(a);
  }
  function addRetry(r) {
    var b = $('button', 'gxc-retry', 'Try again'); b.type = 'button';
    b.onclick = function () { r.m.remove(); history.pop(); ask(lastQ, true); };
    r.b.appendChild(b);
  }

  function chips(list) {
    if (!list || !list.length) return;
    var w = $('div', 'gxc-chips');
    list.forEach(function (q) { var c = $('button', 'gxc-chip'); c.type = 'button'; c.textContent = q; c.onclick = function () { w.remove(); ask(q); }; w.appendChild(c); });
    log.appendChild(w); scroll();
  }
  function hello() {
    var r = addBot(); r.text = cfg.intro; renderBot(r); chips(cfg.starters);
  }

  function setBusy(v) { busy = v; sendBtn.disabled = v; ta.setAttribute('aria-busy', v); }
  function ask(q, retry) {
    q = String(q || '').trim();
    if (!q || busy) return;
    if (q.length > 600) { var e = addBot(); e.b.parentNode.classList.add('err'); e.text = 'Please keep your question under 600 characters.'; renderBot(e); return; }
    lastQ = q;
    var old = log.querySelector('.gxc-chips'); if (old) old.remove();
    if (!retry) addUser(q); else addUser(q);
    var r = addBot(); status(r, 'Thinking…'); setBusy(true);
    ctrl = new AbortController();
    var hist = history.slice(-8);
    fetch('/api/chat', { method: 'POST', credentials: 'same-origin', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'geekroom' }, body: JSON.stringify({ message: q, history: hist }) })
      .then(function (res) {
        if (!res.ok) return res.json().catch(function () { return {}; }).then(function (j) { var er = new Error(j.error || j.message || 'The assistant is unavailable right now.'); er.status = res.status; throw er; });
        var rd = res.body.getReader(), dec = new TextDecoder(), buf = '', done = false, mode = '', id = null, bad = false;
        function handle(ev) {
          if (ev.type === 'status') { if (!r.text) status(r, ev.label); }
          else if (ev.type === 'sources') r.srcs = ev.sources || [];
          else if (ev.type === 'delta') { r.text += ev.text; renderBot(r); }
          else if (ev.type === 'replace') { r.text = ev.text; renderBot(r); }
          else if (ev.type === 'moderated') { r.text = ev.message; r.m.classList.add('mod'); renderBot(r); mode = 'moderated'; }
          else if (ev.type === 'error') { bad = true; r.m.classList.add('err'); r.text = ev.message; renderBot(r); addRetry(r); }
          else if (ev.type === 'done') { done = true; mode = ev.mode; id = ev.id; }
        }
        function pump() {
          return rd.read().then(function (x) {
            if (x.value) buf += dec.decode(x.value, { stream: !x.done });
            var p = buf.split('\n'); buf = p.pop();
            p.forEach(function (ln) { if (ln.trim()) { try { handle(JSON.parse(ln)); } catch (e) {} } });
            if (!x.done) return pump();
          });
        }
        return pump().then(function () {
          if (!done && !bad) { r.m.classList.add('err'); r.text = r.text || 'The answer was cut short. Please try again.'; renderBot(r); addRetry(r); return; }
          if (bad) return;
          renderBot(r);
          if (mode !== 'moderated') { addSources(r); }
          addActions(r, id);
          history.push({ role: 'user', content: q }, { role: 'assistant', content: r.text.slice(0, 1500) }); save();
        });
      })
      .catch(function (e) {
        if (e && e.name === 'AbortError') { if (!r.text) r.m.remove(); return; }
        r.m.classList.add('err');
        r.text = e.status === 429 ? (e.message || 'You are asking quickly. Please wait a moment.') : (e.message && e.status ? e.message : 'Could not reach the assistant. Check your connection and try again.');
        renderBot(r);
        if (e.status !== 429 && e.status !== 503) addRetry(r);
      })
      .then(function () { setBusy(false); ctrl = null; ta.focus(); });
  }

  function open() {
    root.classList.add('open'); fab.classList.add('seen'); fab.setAttribute('aria-expanded', 'true');
    setTimeout(function () { ta.focus(); }, 60);
  }
  function close() { if (ctrl) ctrl.abort(); root.classList.remove('open'); fab.setAttribute('aria-expanded', 'false'); fab.focus(); }
  function clear() { if (ctrl) ctrl.abort(); history = []; save(); log.innerHTML = ''; setBusy(false); hello(); }

  function build() {
    root = $('div', 'gxc');
    fab = $('button', 'gxc-fab', '<span class="gl">&gt;_</span><span class="lb">Ask Geek Room</span><span class="dot"></span>'); fab.type = 'button';
    fab.setAttribute('aria-haspopup', 'dialog'); fab.setAttribute('aria-expanded', 'false'); fab.setAttribute('aria-label', 'Open the Geek Room assistant');
    panel = $('div', 'gxc-panel'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', cfg.name);
    var hd = $('div', 'gxc-hd', '<div class="dots" aria-hidden="true"><i></i><i></i><i></i></div><div class="ti">' + esc(cfg.name) + '<small>' + (cfg.mode === 'ai' ? 'Answers from approved info' : 'Search mode · approved info') + '</small></div>');
    var cl = $('button', 'gxc-ib', ICON.clear); cl.type = 'button'; cl.title = 'Clear chat'; cl.setAttribute('aria-label', 'Clear chat'); cl.onclick = clear;
    var x = $('button', 'gxc-ib', ICON.x); x.type = 'button'; x.title = 'Close (Esc)'; x.setAttribute('aria-label', 'Close assistant'); x.onclick = close;
    hd.appendChild(cl); hd.appendChild(x);
    log = $('div', 'gxc-log'); log.setAttribute('role', 'log'); log.setAttribute('aria-live', 'polite');
    var ft = $('div', 'gxc-ft'), row = $('div', 'gxc-row');
    ta = $('textarea'); ta.rows = 1; ta.maxLength = 700; ta.placeholder = 'Ask about events, projects, joining…'; ta.setAttribute('aria-label', 'Your question');
    sendBtn = $('button', 'gxc-send', ICON.send); sendBtn.type = 'button'; sendBtn.setAttribute('aria-label', 'Send');
    row.appendChild(ta); row.appendChild(sendBtn);
    var note = $('p', 'gxc-note');
    cnt = $('span', 'gxc-cnt'); note.appendChild(cnt);
    var t = 'AI can be wrong. Check important details with a member' + (cfg.contact ? ' (' + esc(cfg.contact) + ')' : '') + '. ' + (cfg.log_chats ? 'Questions are saved for ' + cfg.retention_days + ' days to improve answers; don’t share personal data. ' : 'Chats are not saved. ') + '<a href="/privacy">Privacy</a>';
    note.insertAdjacentHTML('beforeend', t);
    ft.appendChild(row); ft.appendChild(note);
    panel.appendChild(hd); panel.appendChild(log); panel.appendChild(ft);
    root.appendChild(fab); root.appendChild(panel); document.body.appendChild(root);

    fab.onclick = open;
    sendBtn.onclick = function () { var v = ta.value; ta.value = ''; fit(); ask(v); };
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendBtn.onclick(); } });
    function fit() { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; var n = ta.value.length; cnt.textContent = n > 450 ? n + '/600' : ''; cnt.classList.toggle('over', n > 600); }
    ta.addEventListener('input', fit);
    root.addEventListener('keydown', function (e) { if (e.key === 'Escape' && root.classList.contains('open')) { e.stopPropagation(); close(); } });
    log.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[data-src]'); if (!a) return;
      e.preventDefault(); var msg = a.closest('.gxc-m'), d = msg && msg.querySelector('.gxc-src'); if (!d) return;
      d.open = true; var li = d.querySelector('li[data-n="' + a.dataset.src + '"]');
      d.querySelectorAll('li.hi').forEach(function (n) { n.classList.remove('hi'); });
      if (li) { li.classList.add('hi'); li.scrollIntoView({ block: 'nearest' }); }
    });
    // restore this tab's conversation
    var saved = load();
    if (saved.length) { history = saved; saved.forEach(function (t) { if (t.role === 'user') addUser(t.content); else { var r = addBot(); r.text = t.content; renderBot(r); } }); }
    else hello();
  }

  fetch('/api/chat/config', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
    if (!c || !c.enabled) return; cfg = c; build();
  }).catch(function () {});
})();
