// Server-side rendering of the public site: the HTML template has marked regions
// (<!--SSR:name-->…<!--/SSR:name-->) that are filled from the database before the page is sent,
// so all existing scroll/3D scripts bind to complete DOM. If the database is unreachable the
// built-in default content between the markers is left untouched.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (d) => { if (!d) return 'TBA'; const [y, m, day] = String(d).slice(0, 10).split('-'); return `${day} ${MONTHS[+m - 1]} ${y}`; };
const initials = (n) => String(n).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const pad = (n) => String(n).padStart(2, '0');
const cssUrl = (u) => encodeURI(u).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29');

const PC_T = ['', 'scale(1.6) translate(-100 -140)', 'translate(400 0) scale(-1.3 1.3) translate(0 -60)', 'scale(1.3) translate(-40 -60)'];
const PC_S = ['-.05', '.08', '.06', '-.04'];

const EV = require('./events');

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
<<<<<<< HEAD
    db.select('members', { client: 'pub', eq: { is_public: true }, order: [['sort_order'], ['created_at']] }),
    db.select('projects', { client: 'pub', order: [['sort_order'], ['created_at']] }),
=======
    db.select('members', { client: 'pub', eq: { is_public: true, status: 'active' }, order: [['sort_order'], ['created_at']] }), // pending / suspended accounts never appear
    db.select('projects', { client: 'pub', eq: { status: 'published' }, order: [['sort_order'], ['created_at']] }), // only reviewed projects are public
>>>>>>> 5616128 (ai_chat_bot)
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
    return { title: p.title, description: p.description, tags: p.tags || [], url: p.url, repo: p.repo_url, image: p.image_url, owner: o ? { username: o.username, name: o.display_name } : null, featured: !!p.featured };
  };
  const visible = projects.filter((p) => !p.member_id || byId.has(p.member_id));
  const stats = (settings.find((s) => s.key === 'stats') || {}).value || null;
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
  };
  cacheAt = Date.now();
  return cache;
}

const statsHtml = (s) => [['members', 'Members'], ['events', 'Events'], ['projects', 'Projects']]
  .map(([k, l]) => `<div><b class="cnt" data-n="${+s[k] || 0}">0</b>${l}</div>`).join('');

function titleHtml(t) {
  const m = String(t).match(/^(.*?)([ .][^ .]+)$/);
  return m && m[1] ? `${esc(m[1])}<em>${esc(m[2])}</em>` : esc(t);
}
const projectsHtml = (ps) => ps.map((p, i) => {
  const im = p.image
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

const ROLES = require('./roles');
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

const feedHtml = (d) => {
  if (!d.social.length) return '';
  const handle = d.insta ? String(d.insta).replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, '') : '';
  const items = d.social.map((p, i) => {
    const cv = p.cover ? `<div class="cv" style="background-image:url('${cssUrl(p.cover)}')"></div>` : `<div class="cv fx" data-t="${esc(PC_T[i % 4])}"></div>`;
    return `<button type="button" class="gx-ig" data-i="${i}" data-code="${esc(p.code)}" data-kind="${esc(p.kind)}" aria-label="Open Instagram ${p.kind === 'reel' ? 'reel' : 'post'}${p.caption ? ': ' + esc(p.caption) : ''}">${cv}<span class="kd">${p.kind === 'reel' ? 'Reel' : 'Post'}</span>${p.kind === 'reel' ? '<span class="pl"></span>' : ''}<span class="cp">${esc(p.caption || '')}</span></button>`;
  }).join('');
  return `<section class="dark" id="feed"><div class="sh"><span class="n">04</span><span class="lab">Feed</span><i></i></div>
<div class="gx-fh"><h2 class="h2 rv">From the <em>feed</em></h2><div class="acts"><div class="gx-rn"><button type="button" data-rail="-1" aria-label="Scroll left">&lt;</button><button type="button" data-rail="1" aria-label="Scroll right">&gt;</button></div>${handle ? `<a class="gx-btn ghost sm" href="https://www.instagram.com/${handle}/" target="_blank" rel="noopener noreferrer">@${handle} ↗</a>` : ''}</div></div>
<div class="gx-rail" id="gxRail">${items}</div></section>`;
};

const region = (html, name, inner) => html.replace(new RegExp(`(<!--SSR:${name}-->)[\\s\\S]*?(<!--/SSR:${name}-->)`), (_, a, b) => a + inner + b);
const jsonForScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));

async function renderIndex(db, template, { open, view } = {}) {
  let d;
  try { d = await publicData(db); } catch (e) { console.warn('[render] database unreachable, serving default content:', e.message); return template; }
  let html = template;
  if (d.stats) html = region(html, 'stats', statsHtml(d.stats));
  html = region(html, 'projects', projectsHtml(d.home));
  html = region(html, 'members', membersHtml(d.members));
  html = region(html, 'feed', feedHtml(d));
  html = region(html, 'feednav', d.social.length ? '<li><a href="#feed">Feed</a></li>' : '');
  html = region(html, 'feednavm', d.social.length ? '<a href="#feed">Feed</a>' : '');
  const m = open && d.members.find((x) => x.username === open);
  if (m) html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(m.name)} — GEEK ROOM</title>`);
  html = region(html, 'data', `<script>window.__GR__=${jsonForScript({ members: d.members, events: d.events, dates: d.dates, news: d.news, social: d.social, insta: d.insta })};${view ? 'window.__VIEW__="members";' : ''}${m ? `window.__OPEN__=${jsonForScript(m.username)};` : open ? `history.replaceState(null,'','/');` : ''}</script>`);
  return html;
}

module.exports = { renderIndex, publicData, invalidate, esc };
