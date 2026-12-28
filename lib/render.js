// Server-side rendering of the public site: the HTML template has marked regions
// (<!--SSR:name-->…<!--/SSR:name-->) that are filled from the database before the page is sent,
// so all existing scroll/3D scripts bind to complete DOM. If the database is unreachable the
// built-in default content between the markers is left untouched.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const initials = (n) => String(n).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const pad = (n) => String(n).padStart(2, '0');
const cssUrl = (u) => encodeURI(u).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29');

const PC_T = ['', 'scale(1.6) translate(-100 -140)', 'translate(400 0) scale(-1.3 1.3) translate(0 -60)', 'scale(1.3) translate(-40 -60)'];
const PC_S = ['-.05', '.08', '.06', '-.04'];

const EV = require('./events');
const ROLES = require('./roles');
const { sanitizeLayout, renderCustomSection, DEFAULT_LAYOUT } = require('./layout');

let cache = null, cacheAt = 0;
const TTL = 15000;
const invalidate = () => { cache = null; };

async function publicEvents(db, events, regs) {
  const taken = EV.takenByEvent(regs || await db.select('registrations'));
  return events.map((e) => EV.publicEvent(e, taken.get(e.id) || 0));
}

async function publicData(db) {
  if (cache && Date.now() - cacheAt < TTL) return cache;
  const [members, projects, events, settings, dates, news, social, regs] = await Promise.all([
    db.select('members', { client: 'pub', eq: { is_public: true, status: 'active' }, order: [['sort_order'], ['created_at']] }), // pending / suspended accounts never appear
    db.select('projects', { client: 'pub', eq: { status: 'published' }, order: [['sort_order'], ['created_at']] }), // only reviewed projects are public
    db.select('events', { client: 'pub', order: [['event_date'], ['sort_order']] }),
    db.select('site_settings', { client: 'pub' }),
    db.select('important_dates', { client: 'pub', order: [['date_on']] }),
    db.select('announcements', { client: 'pub', eq: { published: true }, order: [['created_at', false]] }),
    db.select('social_posts', { client: 'pub', order: [['sort_order'], ['created_at', false]] }),
    db.select('registrations'), // server key: only counts leave this function
  ]);
  const byId = new Map(members.map((m) => [m.id, m]));
  const shape = (p) => {
    const o = p.member_id ? byId.get(p.member_id) : null;
    return { title: p.title, description: p.description, tags: p.tags || [], url: p.url, repo: p.repo_url, image: p.image_url, live: !!p.live_preview && !!p.embed_ok && /^https:\/\//.test(p.url || ''), owner: o ? { username: o.username, name: o.display_name } : null, featured: !!p.featured };
  };
  const visible = projects.filter((p) => !p.member_id || byId.has(p.member_id));
  const stats = (settings.find((s) => s.key === 'stats') || {}).value || null;
  const rawLayout = (settings.find((s) => s.key === 'home_layout') || {}).value || null;
  cache = {
    members: members.map((m) => ({
      username: m.username, name: m.display_name, role: m.role, type: m.member_type || 'member', dept: m.department || '', bio: m.bio, avatar: m.avatar_url,
      github: m.github, linkedin: m.linkedin, links: m.links || [],
      projects: visible.filter((p) => p.member_id === m.id).map(shape),
    })),
    home: visible.filter((p) => p.featured).map(shape),
    events: await publicEvents(db, events, regs),
    dates: dates.map((d) => ({ id: d.id, title: d.title, note: d.note, date: d.date_on, kind: d.kind })),
    news: news.slice(0, 6).map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link_url, label: n.link_label, at: n.created_at })),
    social: social.map((p) => ({ id: p.id, code: p.code, kind: p.kind, url: p.url, caption: p.caption, cover: p.cover_url })),
    insta: ((settings.find((x) => x.key === 'social') || {}).value || {}).handle || '',
    stats,
    autoStats: {
      members: members.length,
      events: events.length,
      projects: visible.length,
    },
    layout: rawLayout ? sanitizeLayout(rawLayout) : DEFAULT_LAYOUT(),
  };
  cacheAt = Date.now();
  return cache;
}

const statsHtml = (d, cfg, editable) => {
  const auto = d.autoStats || { members: 0, events: 0, projects: 0 };
  const defaults = { members: 'Members', events: 'Events', projects: 'Projects' };
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  return ['members', 'events', 'projects'].map((k) => {
    const item = c[k] || {};
    const rawVal = item.value == null || item.value === '' ? 'auto' : String(item.value).trim().toLowerCase();
    const isAuto = rawVal === 'auto' || !/^\d+$/.test(rawVal);
    const num = isAuto ? (+auto[k] || 0) : (+rawVal || 0);
    const label = item.label || defaults[k];
    const meta = editable ? ` data-stat-key="${k}" data-stat-mode="${isAuto ? 'auto' : 'manual'}" data-stat-auto="${+auto[k] || 0}"` : '';
    const edVal = editable ? ` data-edit="sec.about.data.stats.${k}.value"` : '';
    const edLab = editable ? ` data-edit="sec.about.data.stats.${k}.label"` : '';
    return `<div><b class="cnt" data-n="${num}"${edVal}${meta}>0</b><span${edLab}>${esc(label)}</span></div>`;
  }).join('');
};

function titleHtml(t) {
  const m = String(t).match(/^(.*?)([ .][^ .]+)$/);
  return m && m[1] ? `${esc(m[1])}<em>${esc(m[2])}</em>` : esc(t);
}
const projectsHtml = (ps) => ps.map((p, i) => {
  const im = p.live
    ? `<a class="im tilt live" data-img data-live href="${esc(p.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(p.title)} live"><iframe src="${esc(p.url)}" loading="lazy" sandbox="allow-scripts allow-same-origin allow-forms" referrerpolicy="no-referrer" tabindex="-1" title="Live preview of ${esc(p.title)}"></iframe><span class="lvb">Live preview · open ↗</span></a>`
    : p.image
    ? `<div class="im tilt fx" data-img data-c="OPEN" style="background:#111 url('${cssUrl(p.image)}') center/cover"></div>`
    : `<div class="im tilt fx" data-t="${esc(PC_T[i % 4])}" data-c="OPEN"></div>`;
  const links = [
    ...(p.tags || []).map((t) => `<span class="t">${esc(t)}</span>`),
    p.url ? `<a class="t" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Live ↗</a>` : '',
    p.repo ? `<a class="t" href="${esc(p.repo)}" target="_blank" rel="noopener noreferrer">Code ↗</a>` : '',
    p.owner ? `<a class="t by" href="/m/${esc(p.owner.username)}" data-u="${esc(p.owner.username)}">by ${esc(p.owner.name)}</a>` : '',
  ].join('');
  return `<article class="pc rv" data-s="${PC_S[i % 4]}"><span class="no">${pad(i + 1)}</span>${im}<h3>${titleHtml(p.title)}</h3><p>${esc(p.description)}</p>${links}</article>`;
}).join('\n');

const cardHtml = (m, i) =>
  `<div class="mb${m.avatar ? ' has-img' : ''}" data-u="${esc(m.username)}" data-c="VIEW" data-type="${esc(m.type)}" data-dept="${esc(m.dept)}" tabindex="0" role="button" aria-label="Open ${esc(m.name)}'s profile">${m.avatar ? `<img class="av" src="${esc(m.avatar)}" alt="" loading="lazy" decoding="async">` : ''}<small>${esc(m.role)}</small><i class="rk">${pad(i + 1)}</i><div><b>${esc(initials(m.name))}</b><small>${esc(m.name)}</small></div></div>`;
const rowsHtml = (ms, cls) => { const out = []; for (let i = 0; i < ms.length; i += 6) out.push(`<div class="mem tier ${cls}">${ms.slice(i, i + 6).map((m, j) => cardHtml(m, i + j)).join('')}</div>`); return out.join(''); };
const tierHtml = (title, cls, ms) => ms.length ? `<div class="gx-tier"><div class="gx-tl"><span>${esc(title)}</span><i></i><em>${pad(ms.length)}</em></div>${rowsHtml(ms, cls)}</div>` : '';
function membersHtml(ms) {
  const office = ROLES.OFFICE.flatMap((t) => ms.filter((m) => m.type === t));
  const heads = ROLES.DEPTS.flatMap((d) => ms.filter((m) => m.type === 'head' && m.dept === d));
  const all = '<a class="gx-all" href="/members" data-members>All members <span aria-hidden="true">\u2197</span></a>';
  if (!office.length && !heads.length) return `<div class="gx-tier">${rowsHtml(ms.slice(0, 6), 'core')}</div>${ms.length > 6 ? all : ''}`;
  return tierHtml('Office bearers', 'core', office) + tierHtml('Department heads', 'heads', heads) + all;
}

const ed = (k, on) => (on ? ` data-edit="${esc(k)}"` : '');
const secHeading = (s, editable) => `<h2 class="h2 rv"><span${ed(`sec.${s.id}.heading`, editable)}>${esc(s.heading)}</span>${s.subheading ? `<br><span class="out"${ed(`sec.${s.id}.subheading`, editable)}>${esc(s.subheading)}</span>` : ''}</h2>`;
const secHead = (s, num, editable) => `<div class="sh"><span class="n">${pad(num)}</span><span class="lab"${ed(`sec.${s.id}.label`, editable)}>${esc(s.label)}</span><i></i></div>`;

function renderBuiltin(s, d, num, editable) {
  const cls = s.theme === 'light' ? 'light' : 'dark';
  const sd = s.data || {};
  switch (s.id) {
    case 'about': {
      const st = statsHtml(d, sd.stats, editable);
      const body = esc(sd.body || 'Coders, designers and tinkerers at BVIMR, turning “we should build that” into shipped things.');
      return `<section class="${cls}" id="about">${secHead(s, num, editable)}${secHeading(s, editable)}<div class="ab"><p class="st" data-words${ed('sec.about.data.body', editable)}>${body}</p><div class="ph" data-s="-.1"><div class="tilt fx" data-t="translate(400 0) scale(-1 1)" data-c="TILT" style="aspect-ratio:3/4;height:auto"></div></div><div class="stats">${st}</div></div></section>`;
    }
    case 'events':
      return `<section class="${cls}" id="events">${secHead(s, num, editable)}${secHeading(s, editable)}<div class="gx-ev"><div class="gx-main"><div class="gx-nx" id="gxNx"></div><div class="gx-tabs" id="gxTabs" role="tablist" aria-label="Event lists"></div><div class="gx-list" id="gxList"></div></div><aside class="gx-cal" id="gxCal" aria-label="Calendar of events and important dates"></aside></div></section>`;
    case 'feed': {
      if (!d.social.length) return '';
      const handle = d.insta ? String(d.insta).replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, '') : '';
      const items = d.social.map((p, i) => {
        const cv = p.cover ? `<div class="cv" style="background-image:url('${cssUrl(p.cover)}')"></div>` : `<div class="cv fx" data-t="${esc(PC_T[i % 4])}"></div>`;
        return `<button type="button" class="gx-ig" data-i="${i}" data-code="${esc(p.code)}" data-kind="${esc(p.kind)}" aria-label="Open Instagram ${p.kind === 'reel' ? 'reel' : 'post'}${p.caption ? ': ' + esc(p.caption) : ''}">${cv}<span class="kd">${p.kind === 'reel' ? 'Reel' : 'Post'}</span>${p.kind === 'reel' ? '<span class="pl"></span>' : ''}<span class="cp">${esc(p.caption || '')}</span></button>`;
      }).join('');
      const headingInner = editable ? `<span${ed('sec.feed.heading', true)}>${esc(s.heading || 'From the feed')}</span>` : titleHtml(s.heading || 'From the feed');
      return `<section class="${cls}" id="feed">${secHead(s, num, editable)}<div class="gx-fh"><h2 class="h2 rv">${headingInner}</h2><div class="acts"><div class="gx-rn"><button type="button" data-rail="-1" aria-label="Scroll left">&lt;</button><button type="button" data-rail="1" aria-label="Scroll right">&gt;</button></div>${handle ? `<a class="gx-btn ghost sm" href="https://www.instagram.com/${handle}/" target="_blank" rel="noopener noreferrer">@${handle} ↗</a>` : ''}</div></div><div class="gx-rail" id="gxRail">${items}</div></section>`;
    }
    case 'projects':
      return `<section class="${cls}" id="projects">${secHead(s, num, editable)}${secHeading(s, editable)}<div class="pg">${projectsHtml(d.home)}</div></section>`;
    case 'learning': {
      const tracks = (sd.tracks || []).map((t, i) => `<div class="tk rv"><div class="lv"${ed(`sec.learning.data.tracks.${i}.level`, editable)}>${esc(t.level)}</div><div><div class="num">${pad(i + 1)}</div><h3${ed(`sec.learning.data.tracks.${i}.title`, editable)}>${esc(t.title)}</h3><p${ed(`sec.learning.data.tracks.${i}.body`, editable)}>${esc(t.body)}</p></div></div>`).join('');
      return `<section class="${cls}" id="learning">${secHead(s, num, editable)}${secHeading(s, editable)}<div class="tr">${tracks}</div></section>`;
    }
    case 'community': {
      const jr = esc(((d.layout.copy && d.layout.copy.joinRing) || 'JOIN THE ROOM').toUpperCase());
      return `<section class="${cls} cm" id="community">${secHead(s, num, editable)}<div class="gt" data-x=".05"><span${ed('sec.community.heading', editable)}>${esc(s.heading)}</span><br><span${ed('sec.community.subheading', editable)}>${esc(s.subheading || 'together')}</span><i>.</i></div><div class="gx-tiers">${membersHtml(d.members)}</div><div class="join"><a href="#contact" class="rnd mag" data-c="JOIN"><svg viewBox="0 0 100 100"><path id="cp" d="M50 50m-42 0a42 42 0 1 1 84 0a42 42 0 1 1-84 0" fill="none"/><text><textPath href="#cp">${jr} • ${jr} • </textPath></text></svg>↗</a></div></section>`;
    }
    case 'contact': {
      const email = esc(sd.email || 'hello@geekroom.demo');
      const ph = esc((d.layout.copy && d.layout.copy.contactPlaceholder) || 'Tell us what you want to build');
      const cb = esc((d.layout.copy && d.layout.copy.contactButton) || 'Send transmission →');
      return `<section class="${cls} ct" id="contact">${secHead(s, num, editable)}<a class="mail" href="mailto:${email}" data-c="MAIL"><span${ed('sec.contact.heading', editable)}>${esc(s.heading || 'Say hello')}</span><u>_</u><br><span class="out"${ed('sec.contact.subheading', editable)}>${esc(s.subheading || '@geekroom')}</span></a><div class="gx-ctw"><form class="fm" id="fm"><input name="n" aria-label="Your name" autocomplete="name" placeholder="Your name" required><input name="e" type="email" aria-label="Email" autocomplete="email" placeholder="Email" required><textarea id="msg" name="m" class="f" rows="3" aria-label="${ph}" placeholder="${ph}" required></textarea><div class="f"><button class="btn mag"><span${ed('copy.contactButton', editable)}>${cb}</span></button></div></form><div class="gx-game" id="gxGame"><div class="gx-gh"><span>Flap</span><span>Score <b id="gxScore">0</b></span><span>Best <b id="gxBest">0</b></span></div><canvas id="gxCv" tabindex="0" role="img" aria-label="Paper plane game. Press space or tap to fly through the gaps."></canvas><p class="gx-sr" id="gxLive2" role="status" aria-live="polite"></p></div></div></section>`;
    }
    default:
      return '';
  }
}

function renderSections(d, editable) {
  let num = 2;
  const parts = [];
  for (const s of d.layout.sections) {
    if (!s.enabled) continue;
    if (s.kind === 'builtin') {
      const out = renderBuiltin(s, d, num, editable);
      if (out) { parts.push(out); num++; }
    } else {
      parts.push(renderCustomSection(s, num, editable));
      num++;
    }
  }
  return parts.join('\n\n');
}

function navLinks(d, mobile) {
  const items = [{ href: '#home', label: 'Home' }];
  let insertedMembers = false;
  for (const s of d.layout.sections) {
    if (!s.enabled || !s.showInNav) continue;
    if (s.id === 'feed' && !d.social.length) continue;
    if (s.id === 'contact' && !insertedMembers) {
      items.push({ href: '/members', label: 'Members', members: true });
      insertedMembers = true;
    }
    items.push({ href: `#${s.id}`, label: s.label });
  }
  if (!insertedMembers) items.push({ href: '/members', label: 'Members', members: true });
  return items.map((it) => {
    const a = `<a href="${esc(it.href)}"${it.members ? ' data-members' : ''}>${esc(it.label)}</a>`;
    return mobile ? a : `<li>${a}</li>`;
  }).join('');
}

const region = (html, name, inner) => html.replace(new RegExp(`(<!--SSR:${name}-->)[\\s\\S]*?(<!--/SSR:${name}-->)`), (_, a, b) => a + inner + b);
const jsonForScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));

async function renderIndex(db, template, { open, view, admin = false, draft = false } = {}) {
  let d;
  try { d = await publicData(db); } catch (e) { console.warn('[render] database unreachable, serving default content:', e.message); return template; }
  if (draft) {
    try {
      const draftRow = await db.select('site_settings', { eq: { key: 'home_layout_draft' }, single: true });
      if (draftRow && draftRow.value) d = { ...d, layout: sanitizeLayout(draftRow.value) };
    } catch (e) {
      console.warn('[render] failed to load draft layout:', e.message);
    }
  }
  let html = template;
  const copy = d.layout.copy || {};
  const h = d.layout.hero;
  html = region(html, 'brand', admin ? `<span data-edit="copy.brand">${esc(copy.brand || 'GEEK ROOM.')}</span>` : esc(copy.brand || 'GEEK ROOM.'));
  html = region(html, 'boot', esc(copy.boot || 'Booting GEEK ROOM · BVIMR Chapter'));
  const mqWords = String(copy.marquee || 'Hackathons, Open source, Design crits, Late-night builds, Workshops, Community').split(',').map((w) => w.trim()).filter(Boolean);
  const mqInner = mqWords.map((w, i) => `<span>${i % 2 ? `<i>${esc(w)}</i>` : esc(w)}</span><u>✳</u>`).join('');
  html = region(html, 'marquee', mqInner + mqInner);
  html = region(html, 'footer', `<span${ed('copy.footerText', admin)}>${esc(copy.footerText || '© 2026 Geek Room — BVIMR Campus Chapter')}</span><a href="/member"><span${ed('copy.footerMemberLink', admin)}>${esc(copy.footerMemberLink || 'Member login ↗')}</span></a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="#home"><span${ed('copy.footerBackTop', admin)}>${esc(copy.footerBackTop || 'Back to top ↑')}</span></a>`);
  html = region(html, 'hero-title', `<span class="l1" data-split${ed('hero.line1', admin)}>${esc(h.line1)}</span><span class="l2" data-split${ed('hero.line2', admin)}>${esc(h.line2)}</span>`);
  html = region(html, 'hero-lede', admin ? `<span data-edit="hero.lede">${esc(h.lede)}</span>` : esc(h.lede));
  html = region(html, 'nav', navLinks(d, false));
  html = region(html, 'navm', navLinks(d, true));
  html = region(html, 'sections', renderSections(d, admin));
  const m = open && d.members.find((x) => x.username === open);
  if (m) html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(m.name)} — ${esc(copy.brand || 'GEEK ROOM')}</title>`);
  else if (copy.brand) html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(copy.brand)} — BVIMR Campus Chapter</title>`);
  html = region(html, 'data', `<script>window.__GR_AUTHORS__="Madhav Harjai & Vicky Sahu";window.__GR__=${jsonForScript({ members: d.members, events: d.events, dates: d.dates, news: d.news, social: d.social, insta: d.insta })};${view ? 'window.__VIEW__="members";' : ''}${m ? `window.__OPEN__=${jsonForScript(m.username)};` : open ? `history.replaceState(null,'','/');` : ''}</script>`);
  html = html.replace('<head>', '<head>\n<!-- Built by Madhav Harjai & Vicky Sahu -->\n<meta name="author" content="Madhav Harjai &amp; Vicky Sahu">');
  if (admin) {
    html = html.replace('</body>', `<script>window.__GR_ADMIN__=${jsonForScript({ previewDraft: !!draft })};</script><script src="/assets/admin-live.js" defer></script></body>`);
  }
  return html;
}

module.exports = { renderIndex, publicData, invalidate, esc };
