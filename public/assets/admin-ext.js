// Admin tabs for the assistant, knowledge base, chats, security and access. Loaded after panel.js.
(() => {
  const { h, api, toast, form, modal, confirmBox } = GRP;
  const when = (d) => (d ? new Date(d.includes('T') ? d : d.replace(' ', 'T') + 'Z').toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const stat = (n, l, tone) => h('div', { class: 'card', style: 'padding:.8rem 1rem' }, h('b', { style: 'font:900 1.6rem var(--d);' + (tone ? 'color:var(--or)' : '') }, String(n)), h('small', { class: 'muted', style: 'display:block' }, l));
  const grid = (...k) => h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.8rem;margin-bottom:1.2rem' }, k);
  const sec = (t, ...k) => h('div', { class: 'card', style: 'margin-bottom:1.2rem' }, h('h3', { style: 'margin:0 0 .8rem;font:800 .9rem var(--d);letter-spacing:.08em;text-transform:uppercase' }, t), k);
  const chk = (label, on, set) => { const i = h('input', { type: 'checkbox', checked: !!on, onchange: () => set(i.checked) }); return h('label', { class: 'chk' }, i, label); };
  const lazy = (fn) => { const w = h('div'); w.append(h('p', { class: 'muted' }, 'Loading…')); fn(w).catch((e) => w.replaceChildren(h('div', { class: 'card empty' }, e.message))); return w; };
  const empty = (t) => h('div', { class: 'card empty' }, t);
  const dur = (s) => (s > 86400 ? Math.floor(s / 86400) + 'd ' : '') + Math.floor((s % 86400) / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';

  // ---------- Overview ----------
  const overview = () => lazy(async (w) => {
    const o = await api('/api/admin/overview'), a = o.assistant;
    const todo = [];
    if (o.members.pending) todo.push(`${o.members.pending} access request${o.members.pending > 1 ? 's' : ''} waiting (Members)`);
    if (o.projects.pending) todo.push(`${o.projects.pending} project${o.projects.pending > 1 ? 's' : ''} to review (Projects)`);
    if (a.unanswered) todo.push(`${a.unanswered} question${a.unanswered > 1 ? 's' : ''} the assistant could not answer (Chats)`);
    if (!a.ready) todo.push('The assistant is in search mode: add an API key under Assistant to get written answers');
    w.replaceChildren(
      h('div', { class: 'head' }, h('h2', {}, 'Overview')),
      todo.length ? sec('Needs your attention', h('ul', { style: 'margin:0;padding-left:1.1rem;line-height:1.8' }, todo.map((t) => h('li', {}, t)))) : h('p', { class: 'ok' }, 'Nothing is waiting for you.'),
      grid(stat(o.members.active, 'Active members'), stat(o.members.pending, 'Access requests', o.members.pending), stat(o.projects.published, 'Published projects'), stat(o.projects.pending, 'Projects to review', o.projects.pending), stat(o.accounts, 'Logins')),
      sec('Assistant', grid(stat(a.chats_24h, 'Questions, last 24h'), stat(a.unanswered, 'Unanswered', a.unanswered), stat(a.docs, 'Documents'), stat(a.chunks, 'Passages')),
        h('p', { class: 'muted' }, a.enabled ? (a.ready ? `On · ${a.provider} · ${a.model}` : 'On · search mode (no AI key set)') : 'Switched off')),
      sec('Upcoming events', o.upcoming.length ? h('table', {}, h('tbody', {}, o.upcoming.map((e) => h('tr', {}, h('td', {}, h('b', {}, e.title)), h('td', {}, e.date || 'TBA'), h('td', {}, `${e.taken}${e.capacity ? ' / ' + e.capacity : ''} registered`), h('td', {}, h('span', { class: 'pill off' }, e.state)))))) : h('p', { class: 'muted' }, 'No upcoming events.')),
      sec('System', h('p', { class: 'muted', style: 'margin:0;line-height:1.8' },
        `Failed logins (24h): ${o.security.auth_failures_24h} · Rate-limited (24h): ${o.security.rate_limited_24h}`, h('br'),
        `Google sign-in: ${o.system.google ? 'on' : 'off'} · Project review: ${o.system.review_required ? 'on' : 'off'}`, h('br'),
        `Last backup: ${o.system.backup || 'none yet'} · Uptime ${dur(o.system.uptime_s)} · Node ${o.system.node}`)));
  });

  // ---------- Assistant ----------
  const assistant = () => lazy(async (w) => {
    let P = await api('/api/admin/ai');
    const draw = () => {
      const s = P.settings, st = P.status;
      const L = { ...s.limits }, M = { ...s.moderation }, SK = { ...s.site_knowledge };
      const f = {};
      const inp = (k, o = {}) => { const e = h(o.area ? 'textarea' : 'input', { type: o.type || 'text', value: o.area ? null : (s[k] ?? ''), rows: o.rows, placeholder: o.ph, maxlength: o.max }); if (o.area) e.value = s[k] ?? ''; f[k] = e; return h('label', { class: 'f' }, h('span', {}, o.l), e, o.hint ? h('small', {}, o.hint) : null); };
      const prov = h('select', {}, Object.entries(P.providers).map(([k, v]) => h('option', { value: k, selected: s.provider === k }, v.label)));
      const modelIn = h('input', { type: 'text', value: s.model, placeholder: P.providers[s.provider]?.model || '' });
      const baseIn = h('input', { type: 'text', value: s.base_url, placeholder: P.providers[s.provider]?.base || 'https://…' });
      const embIn = h('input', { type: 'text', value: s.embedding_model, placeholder: 'optional, e.g. text-embedding-3-small' });
      prov.onchange = () => { modelIn.placeholder = P.providers[prov.value]?.model || ''; baseIn.placeholder = P.providers[prov.value]?.base || 'https://…'; };
      const startersIn = h('textarea', { rows: 4 }); startersIn.value = (s.starters || []).join('\n');
      const blockedIn = h('textarea', { rows: 3, placeholder: 'one word or phrase per line' }); blockedIn.value = (M.blocked || []).join('\n');
      const num = (obj, k, l, max) => h('label', { class: 'f' }, h('span', {}, l), h('input', { type: 'number', min: 1, max, value: obj[k], onchange: (e) => { obj[k] = +e.target.value; } }));
      const ret = h('input', { type: 'number', min: 1, max: 365, value: s.retention_days });
      let enabled = s.enabled, members = s.members_enabled, log = s.log_chats;
      const strict = h('select', {}, [['standard', 'Standard'], ['strict', 'Strict']].map(([v, t]) => h('option', { value: v, selected: M.strictness === v }, t)));
      const msg = h('p', { class: 'ferr', role: 'alert' });
      const saveBtn = h('button', { class: 'btn pri', onclick: async () => {
        msg.textContent = ''; saveBtn.disabled = true;
        try {
          P = await api('/api/admin/ai', { method: 'PUT', body: {
            enabled, name: f.name.value, provider: prov.value, model: modelIn.value, base_url: baseIn.value, embedding_model: embIn.value, intro: f.intro.value, starters: startersIn.value.split('\n'),
            about: f.about.value, contact: f.contact.value, not_found: f.not_found.value, members_enabled: members, log_chats: log, retention_days: +ret.value,
            site_knowledge: SK, limits: L, moderation: { ...M, strictness: strict.value, blocked: blockedIn.value.split('\n') } } });
          toast('Assistant settings saved'); draw();
        } catch (e) { msg.textContent = e.message; saveBtn.disabled = false; }
      } }, 'Save settings');
      const dot = h('span', { class: 'pill ' + (st.available ? 'on' : 'off') }, st.available ? 'Ready' : st.provider === 'none' ? 'Search mode' : 'Needs a key');
      const keyBox = (p) => {
        const k = P.keys[p]; if (!k) return null;
        const pw = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Paste API key', style: 'flex:1;min-width:12rem' });
        return h('div', { style: 'margin:.5rem 0 1rem' },
          h('p', { class: 'muted', style: 'margin:0 0 .4rem' }, `${P.providers[p].label}: ${k.env ? k.env + ' key(s) set on the server (.env). ' : ''}${k.stored.length ? k.stored.length + ' saved here.' : (k.env ? '' : 'No key yet.')}`),
          k.stored.map((m, i) => h('div', { class: 'row', style: 'margin-bottom:.3rem' }, h('code', {}, m), h('button', { class: 'btn sm dng', onclick: async () => { if (!(await confirmBox('Remove this key?', 'The assistant stops using it right away.', 'Remove'))) return; try { P = await api(`/api/admin/ai/keys/${p}/${i}`, { method: 'DELETE' }); draw(); } catch (e) { toast(e.message, true); } } }, 'Remove'))),
          h('div', { class: 'row' }, pw, h('button', { class: 'btn sm', onclick: async () => { if (!pw.value.trim()) return; try { P = await api('/api/admin/ai/keys', { method: 'POST', body: { provider: p, key: pw.value } }); toast('Key saved. It is stored encrypted and never shown again.'); draw(); } catch (e) { toast(e.message, true); } } }, 'Add key')));
      };
      const testOut = h('p', { class: 'muted' });
      w.replaceChildren(
        h('div', { class: 'head' }, h('h2', {}, 'Assistant'), dot),
        sec('Model and keys',
          chk('Assistant is switched on (visitors see the chat button)', enabled, (v) => (enabled = v)),
          h('label', { class: 'f' }, h('span', {}, 'AI provider'), prov, h('small', {}, 'Without a provider the assistant still works: it shows the best matching passages from your documents.')),
          h('label', { class: 'f' }, h('span', {}, 'Model'), modelIn), h('label', { class: 'f' }, h('span', {}, 'Server address (optional)'), baseIn, h('small', {}, 'For OpenAI-compatible servers, e.g. Groq, Ollama or LM Studio.')),
          h('label', { class: 'f' }, h('span', {}, 'Embedding model (optional)'), embIn, h('small', {}, 'Adds meaning-based search on top of keyword search. Leave empty to use keyword search only.')),
          Object.keys(P.keys).map(keyBox),
          h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async (e) => { e.target.disabled = true; testOut.textContent = 'Testing…'; try { const r = await api('/api/admin/ai/test', { method: 'POST' }); testOut.textContent = r.ok ? `✓ Connected to ${r.model} in ${r.ms} ms` : '✗ ' + r.error; testOut.className = r.ok ? 'ok' : 'ferr'; } catch (x) { testOut.textContent = x.message; } e.target.disabled = false; } }, 'Test connection'), testOut),
          h('p', { class: 'muted', style: 'font-size:.75rem' }, 'Keys saved here are encrypted on the server and are never sent back to any browser. Save your settings below after changing the provider.')),
        sec('What visitors see',
          inp('name', { l: 'Assistant name', max: 40 }), inp('intro', { l: 'Welcome message', area: true, rows: 2, max: 300 }),
          h('label', { class: 'f' }, h('span', {}, 'Suggested questions (one per line)'), startersIn),
          inp('contact', { l: 'Contact line', max: 200, hint: 'Shown in the chat footer, e.g. an email or Instagram handle.' }),
          inp('not_found', { l: 'Reply when nothing is found', area: true, rows: 2, max: 300 })),
        sec('Knowledge from the website',
          h('p', { class: 'muted' }, 'These are generated from the site itself and refresh automatically when you change events, projects, members or news.'),
          Object.entries({ about: 'About text (below)', events: 'Events and dates', projects: 'Published projects', members: 'Public members and roles', news: 'News' }).map(([k, l]) => chk(l, SK[k], (v) => (SK[k] = v))),
          inp('about', { l: 'About Geek Room', area: true, rows: 5, max: 3000, hint: 'The assistant treats this as true. Keep it factual.' })),
        sec('Who can ask', chk('Logged-in members can also get answers from documents marked “Members only”', members, (v) => (members = v)),
          h('p', { class: 'muted' }, 'Guests never see members-only documents. This is enforced on the server.'),
          h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.8rem' }, num(L, 'ip_per_min', 'Guest questions / minute', 120), num(L, 'ip_per_day', 'Guest questions / day', 5000), num(L, 'member_per_min', 'Member questions / minute', 240), num(L, 'member_per_day', 'Member questions / day', 20000), num(L, 'global_per_day', 'All questions / day (cap)', 1000000), num(L, 'concurrent', 'Answers at once', 32))),
        sec('Safety and privacy',
          chk('Filter abusive or unsafe messages', M.enabled, (v) => (M.enabled = v)),
          h('label', { class: 'f' }, h('span', {}, 'Strictness'), strict),
          h('label', { class: 'f' }, h('span', {}, 'Extra blocked words'), blockedIn),
          chk('Save questions and answers so you can review them (shown in Chats)', log, (v) => (log = v)),
          h('label', { class: 'f' }, h('span', {}, 'Delete saved chats after (days)'), ret)),
        msg, h('div', { class: 'row', style: 'margin-bottom:2rem' }, saveBtn));
    };
    draw();
  });

  // ---------- Knowledge ----------
  const KB = { q: '', scope: 'public' };
  const knowledge = () => lazy(async (w) => {
    const draw = async () => {
      const d = await api('/api/admin/kb');
      const status = (x) => h('span', { class: 'pill ' + (x.status === 'indexed' ? 'on' : 'off'), title: x.error || '' }, x.status === 'indexed' ? 'Ready' : x.status === 'failed' ? 'Failed' : x.status);
      const scopeSel = h('select', { style: 'width:auto' }, [['public', 'Public (everyone)'], ['members', 'Members only']].map(([v, t]) => h('option', { value: v }, t)));
      const file = h('input', { type: 'file', hidden: true, accept: '.pdf,.docx,.txt,.md,.csv,.json,.html,.htm' });
      file.onchange = async () => {
        const f = file.files[0]; if (!f) return;
        if (f.size > 15 * 1024 * 1024) { toast('That file is over 15 MB', true); return; }
        toast('Uploading and reading ' + f.name + '…');
        try { await api(`/api/admin/kb/upload?filename=${encodeURIComponent(f.name)}&scope=${scopeSel.value}`, { method: 'POST', body: f, raw: true, headers: { 'Content-Type': 'application/octet-stream' } }); toast('Document added'); draw(); }
        catch (e) { toast(e.message, true); } file.value = '';
      };
      const test = h('div');
      const q = h('input', { type: 'text', placeholder: 'Try a question, e.g. “When is the next hackathon?”', value: KB.q, style: 'flex:1;min-width:14rem' });
      const sc = h('select', { style: 'width:auto' }, [['public', 'As a guest'], ['members', 'As a member']].map(([v, t]) => h('option', { value: v, selected: KB.scope === v }, t)));
      const run = async () => {
        KB.q = q.value; KB.scope = sc.value; if (!q.value.trim()) return;
        try {
          const r = await api(`/api/admin/kb/search?q=${encodeURIComponent(q.value)}&scope=${sc.value}`);
          test.replaceChildren(h('p', { class: r.relevant ? 'ok' : 'ferr' }, r.relevant ? 'The assistant would answer from these passages:' : 'Not enough relevant material. The assistant would say it could not find this.'),
            r.chunks.map((c) => h('div', { class: 'card', style: 'margin-bottom:.5rem;padding:.7rem 1rem' }, h('b', {}, c.title + (c.page ? ' · page ' + c.page : '')), h('small', { class: 'muted' }, '  match ' + Math.round(c.coverage * 100) + '%'), h('p', { style: 'margin:.3rem 0 0;font-size:.8rem' }, c.content))));
        } catch (e) { toast(e.message, true); }
      };
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
      const rows = d.docs.map((x) => h('tr', {},
        h('td', {}, h('b', {}, x.title), h('br'), h('small', { class: 'muted' }, x.kind === 'site' ? 'From the website' : x.kind === 'url' ? x.source : x.source || x.kind)),
        h('td', {}, status(x)), h('td', { class: 'hide' }, `${x.chunks || 0} passages`),
        h('td', {}, x.kind === 'site' ? h('span', { class: 'pill off' }, 'Public') : h('select', { style: 'width:auto', onchange: async (e) => { try { await api('/api/admin/kb/' + x.id, { method: 'PATCH', body: { scope: e.target.value } }); toast('Updated'); } catch (er) { toast(er.message, true); } } }, [['public', 'Public'], ['members', 'Members only']].map(([v, t]) => h('option', { value: v, selected: x.scope === v }, t)))),
        h('td', {}, x.kind === 'site' ? '' : chk('On', x.enabled, async (v) => { try { await api('/api/admin/kb/' + x.id, { method: 'PATCH', body: { enabled: v } }); } catch (er) { toast(er.message, true); } })),
        h('td', {}, h('div', { class: 'actions' },
          h('button', { class: 'btn sm', onclick: async () => { const p = await api(`/api/admin/kb/${x.id}/preview`); modal((close) => [h('h2', {}, x.title), p.length ? p.map((c) => h('p', { style: 'font-size:.8rem;border-left:2px solid var(--tq);padding-left:.6rem' }, (c.page ? `[p.${c.page}] ` : '') + c.content.slice(0, 500))) : h('p', { class: 'muted' }, 'No text.'), h('button', { class: 'btn', onclick: close }, 'Close')]); } }, 'Preview'),
          x.kind === 'url' || x.kind === 'site' ? h('button', { class: 'btn sm', onclick: async () => { try { await api(`/api/admin/kb/${x.id}/reindex`, { method: 'POST' }); toast('Refreshed'); draw(); } catch (e) { toast(e.message, true); } } }, 'Refresh') : null,
          x.kind === 'site' ? null : h('button', { class: 'btn sm dng', onclick: async () => { if (!(await confirmBox('Delete document?', `“${x.title}” will be removed from the assistant.`))) return; try { await api('/api/admin/kb/' + x.id, { method: 'DELETE' }); toast('Deleted'); draw(); } catch (e) { toast(e.message, true); } } }, 'Delete')))));
      w.replaceChildren(
        h('div', { class: 'head' }, h('h2', {}, `Knowledge (${d.totals.docs} documents, ${d.totals.chunks} passages)`), h('div', { class: 'row' }, scopeSel,
          h('button', { class: 'btn pri', onclick: () => file.click() }, '+ Upload file'), file,
          h('button', { class: 'btn', onclick: () => form({ title: 'Paste text', fields: [{ k: 'title', l: 'Title', req: true, max: 120 }, { k: 'text', l: 'Text', t: 'textarea', req: true }], values: {}, onSubmit: async (v) => { await api('/api/admin/kb/text', { method: 'POST', body: { ...v, scope: scopeSel.value } }); toast('Added'); draw(); } }) }, 'Paste text'),
          h('button', { class: 'btn', onclick: () => form({ title: 'Add a web page', fields: [{ k: 'url', l: 'Address', req: true, ph: 'https://…', hint: 'Public pages only. Refresh it any time to re-read the page.' }, { k: 'title', l: 'Title (optional)', max: 120 }], values: {}, onSubmit: async (v) => { await api('/api/admin/kb/url', { method: 'POST', body: { ...v, scope: scopeSel.value } }); toast('Added'); draw(); } }) }, 'Add web page'))),
        h('p', { class: 'muted' }, 'The assistant answers only from these documents. PDF, Word, text, Markdown, CSV, JSON and HTML work (scanned PDFs without text cannot be read). The scope menu above applies to the next thing you add.'),
        d.docs.length ? h('div', { class: 'card', style: 'padding:0;overflow-x:auto;margin-bottom:1.2rem' }, h('table', {}, h('thead', {}, h('tr', {}, ['Document', 'State', 'Size', 'Who can see it', 'Use', ''].map((t, i) => h('th', { class: i === 2 ? 'hide' : '' }, t)))), h('tbody', {}, rows))) : empty('No documents yet. Upload a file to start.'),
        h('div', { class: 'row', style: 'margin-bottom:1rem' }, h('button', { class: 'btn sm', onclick: async () => { await api('/api/admin/kb/sync-site', { method: 'POST' }); toast('Website content refreshed'); draw(); } }, 'Refresh website content'),
          d.embedded || d.totals.chunks ? h('button', { class: 'btn sm', onclick: async () => { try { await api('/api/admin/kb/reembed', { method: 'POST' }); toast('Rebuilding meaning-based search in the background'); } catch (e) { toast(e.message, true); } } }, 'Rebuild meaning search') : null,
          h('small', { class: 'muted' }, `${d.embedded} passages have meaning vectors${d.reembed && d.reembed.running ? ' · rebuilding…' : ''}`)),
        sec('Test what the assistant can find', h('div', { class: 'row', style: 'margin-bottom:.8rem' }, q, sc, h('button', { class: 'btn', onclick: run }, 'Search')), test));
    };
    await draw();
  });

  // ---------- Chats ----------
  const chats = () => lazy(async (w) => {
    let flt = '';
    const draw = async () => {
      const [rows, un] = await Promise.all([api('/api/admin/chats' + (flt === 'down' ? '?rating=down' : flt ? '?mode=' + flt : '')), api('/api/admin/unanswered')]);
      const f = h('select', { style: 'width:auto', onchange: (e) => { flt = e.target.value; draw(); } }, [['', 'All chats'], ['down', 'Thumbs down'], ['not_found', 'Not found'], ['moderated', 'Filtered'], ['error', 'Errors']].map(([v, t]) => h('option', { value: v, selected: flt === v }, t)));
      w.replaceChildren(
        h('div', { class: 'head' }, h('h2', {}, 'Chats'), h('div', { class: 'row' }, f, rows.length ? h('button', { class: 'btn sm dng', onclick: async () => { if (!(await confirmBox('Delete all saved chats?', 'This cannot be undone.', 'Delete all'))) return; await api('/api/admin/chats', { method: 'DELETE' }); draw(); } }, 'Delete all') : null)),
        sec(`Questions it could not answer (${un.filter((x) => !x.resolved).length} open)`, un.length ? h('table', {}, h('tbody', {}, un.map((x) => h('tr', { style: x.resolved ? 'opacity:.5' : '' }, h('td', {}, h('b', {}, x.question)), h('td', {}, x.hits + '×'), h('td', {}, when(x.last_seen)),
          h('td', {}, h('div', { class: 'actions' }, h('button', { class: 'btn sm', onclick: async () => { await api('/api/admin/unanswered/' + x.id, { method: 'PATCH', body: { resolved: !x.resolved } }); draw(); } }, x.resolved ? 'Reopen' : 'Done'), h('button', { class: 'btn sm dng', onclick: async () => { await api('/api/admin/unanswered/' + x.id, { method: 'DELETE' }); draw(); } }, 'Delete'))))))) : h('p', { class: 'muted' }, 'None. Add a document that covers a question, then mark it done.')),
        rows.length ? h('div', { class: 'card', style: 'padding:0;overflow-x:auto' }, h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Who', 'Question and answer', 'Result', ''].map((t) => h('th', {}, t)))), h('tbody', {}, rows.map((r) => h('tr', {},
          h('td', {}, when(r.created_at)), h('td', {}, r.actor), h('td', { style: 'max-width:34rem' }, h('b', {}, r.question), h('br'), h('small', { class: 'muted' }, (r.answer || '').slice(0, 260)), r.sources.length ? h('br') : null, r.sources.length ? h('small', {}, 'Sources: ' + r.sources.join(', ')) : null),
          h('td', {}, h('span', { class: 'pill ' + (r.mode === 'grounded' || r.mode === 'retrieval_only' || r.mode === 'smalltalk' ? 'on' : 'off') }, r.mode), r.rating ? h('span', {}, r.rating > 0 ? ' 👍' : ' 👎') : null),
          h('td', {}, h('button', { class: 'btn sm dng', onclick: async () => { await api('/api/admin/chats/' + r.id, { method: 'DELETE' }); draw(); } }, 'Delete'))))))) : empty('No saved chats. They appear here when chat saving is on (Assistant → Safety and privacy).'));
    };
    await draw();
  });

  // ---------- Security ----------
  const security = () => lazy(async (w) => {
    let flt = 'security';
    const draw = async () => {
      const rows = await api('/api/admin/audit?limit=300&filter=' + (flt === 'security' ? 'security' : ''));
      const f = h('select', { style: 'width:auto', onchange: (e) => { flt = e.target.value; draw(); } }, [['security', 'Sign-ins and blocks'], ['all', 'Everything']].map(([v, t]) => h('option', { value: v, selected: flt === v }, t)));
      w.replaceChildren(h('div', { class: 'head' }, h('h2', {}, 'Security log'), f),
        h('p', { class: 'muted' }, 'Every admin change, sign-in and block is recorded. IP addresses are stored only as a one-way hash. Entries are kept for a year.'),
        rows.length ? h('div', { class: 'card', style: 'padding:0;overflow-x:auto' }, h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Who', 'What'].map((t) => h('th', {}, t)))), h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, when(r.created_at)), h('td', {}, r.actor), h('td', {}, h('span', { class: 'pill ' + (/failed|rate_limit/.test(r.action) ? 'off' : 'on') }, r.action), ' ', r.summary || '')))))) : empty('Nothing logged yet.'));
    };
    await draw();
  });

  // ---------- Access ----------
  const access = () => lazy(async (w) => {
    const a = await api('/api/admin/access');
    let rev = a.review_required, gs = a.google_signup;
    const sel = h('select', {}, [['request', 'Unknown Google accounts can request access'], ['off', 'Only members I have added can use Google']].map(([v, t]) => h('option', { value: v, selected: gs === v }, t)));
    w.replaceChildren(h('div', { class: 'head' }, h('h2', {}, 'Access')),
      sec('Google sign-in', h('p', { class: a.google_enabled ? 'ok' : 'muted' }, a.google_enabled ? 'Google sign-in is configured on the server.' : 'Not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the server settings (.env) and restart.'),
        h('label', { class: 'f' }, h('span', {}, 'New Google accounts'), sel, h('small', {}, 'Signing in with Google never gives access by itself. A new account becomes a pending request that you approve under Members.'))),
      sec('Project review', chk('Member projects and edits need my approval before they appear on the website', rev, (v) => (rev = v)),
        h('p', { class: 'muted' }, 'When on, a new or edited member project waits under Projects → Needs review.')),
      h('button', { class: 'btn pri', onclick: async () => { try { await api('/api/admin/access', { method: 'PUT', body: { review_required: rev, google_signup: sel.value } }); toast('Access settings saved'); } catch (e) { toast(e.message, true); } } }, 'Save'));
  });

  window.GRX = { tabs: [['overview', 'Overview'], ['assistant', 'Assistant'], ['knowledge', 'Knowledge'], ['chats', 'Chats'], ['security', 'Security'], ['access', 'Access']], views: { overview, assistant, knowledge, chats, security, access } };
})();
