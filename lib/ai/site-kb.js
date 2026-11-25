// "Website content" knowledge: the assistant reads the club's own data (events, calendar, projects, members, news and the About text)
// straight from the database, so the admin never has to upload anything for it to know the basics. It rebuilds itself whenever
// content changes (debounced) and only re-indexes a source whose text actually changed. Each source can be switched off in Admin -> Assistant.
const crypto = require('crypto');
const EV = require('../events');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const long = (d) => { if (!d) return 'date to be announced'; const [y, m, day] = String(d).slice(0, 10).split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, day)); return `${day} ${MONTHS[m - 1]} ${y} (${DAYS[dt.getUTCDay()]})`; };

const SOURCES = {
  about: { id: 'site-about', title: 'About Geek Room', url: '/#about' },
  events: { id: 'site-events', title: 'Events and calendar', url: '/#events' },
  projects: { id: 'site-projects', title: 'Projects', url: '/#projects' },
  members: { id: 'site-members', title: 'Members and office bearers', url: '/members' },
  news: { id: 'site-news', title: 'News and announcements', url: '/#home' },
};

function createSiteKb(db, kb, getSettings, publicBase = '') {
  const metaKey = (id) => 'kbhash:' + id;

  async function build() {
    const s = await getSettings(), out = {};
    const today = EV.today();
    if (s.site_knowledge.about) out.about = ['# About Geek Room', s.about, s.contact ? `Contact: ${s.contact}` : '', 'Website sections: Home, About, Events and calendar, Feed, Projects, Learning, Community, Members, Contact.'].filter(Boolean).join('\n\n');
    if (s.site_knowledge.events) {
      const [events, regs, dates] = await Promise.all([db.select('events', { order: [['event_date'], ['sort_order']] }), db.select('registrations'), db.select('important_dates', { order: [['date_on']] })]);
      const taken = EV.takenByEvent(regs);
      const line = (e) => {
        const p = EV.publicEvent(e, taken.get(e.id) || 0);
        const reg = { open: 'Registration is OPEN' + (p.deadline ? ` until ${long(p.deadline)}` : ''), full: 'Registration is full (waitlist available)', closed: 'Registration has closed', none: 'Registration is not open yet', past: 'This event has finished' }[p.state];
        return [`Event: ${e.title} (${e.type || 'Event'})`, `Date: ${long(e.event_date)}`, e.start_time ? `Time: ${e.start_time}` : '', e.venue ? `Venue: ${e.venue}` : '', e.description ? `About: ${e.description}` : '',
          `Status: ${reg}`, p.capacity ? `Capacity: ${p.capacity} spots, ${p.spots_left} left` : '', (e.team_max || 1) > 1 ? `Teams of up to ${e.team_max} people` : '', e.recap ? `Recap: ${e.recap}` : ''].filter(Boolean).join('\n');
      };
      const up = events.filter((e) => !e.event_date || String(e.event_date).slice(0, 10) >= today), past = events.filter((e) => e.event_date && String(e.event_date).slice(0, 10) < today);
      const parts = [];
      if (up.length) parts.push('# Upcoming events', ...up.map(line));
      if (past.length) parts.push('# Past events', ...past.reverse().map(line));
      if (dates.length) parts.push('# Important dates and deadlines', ...dates.map((d) => `Date: ${long(d.date_on)}\n${d.kind}: ${d.title}${d.note ? '. ' + d.note : ''}`));
      if (events.length || dates.length) out.events = parts.join('\n\n');
    }
    if (s.site_knowledge.projects) {
      const [projects, members] = await Promise.all([db.select('projects', { eq: { status: 'published' }, order: [['sort_order'], ['created_at']] }), db.select('members')]);
      const by = new Map(members.filter((m) => m.status === 'active' && m.is_public).map((m) => [m.id, m]));
      const ps = projects.filter((p) => !p.member_id || by.has(p.member_id));
      if (ps.length) out.projects = ['# Projects built by Geek Room members', ...ps.map((p) => [`Project: ${p.title}`, p.description, (p.tags || []).length ? `Tags: ${p.tags.join(', ')}` : '', p.member_id ? `Built by: ${by.get(p.member_id).display_name}` : 'Built by: the Geek Room team', p.url ? `Live link: ${p.url}` : '', p.repo_url ? `Code: ${p.repo_url}` : ''].filter(Boolean).join('\n'))].join('\n\n');
    }
    if (s.site_knowledge.members) {
      const ms = (await db.select('members', { order: [['sort_order'], ['created_at']] })).filter((m) => m.status === 'active' && m.is_public);
      if (ms.length) {
        const roleLine = ms.filter((m) => ['president', 'vice_president', 'general_secretary', 'editor'].includes(m.member_type)).map((m) => `${m.role}: ${m.display_name}`).join('; ');
        const heads = ms.filter((m) => m.member_type === 'head').map((m) => `${m.role}: ${m.display_name}`).join('; ');
        out.members = ['# Members and office bearers', roleLine ? `Office bearers and editor: ${roleLine}.` : '', heads ? `Department heads: ${heads}.` : '', ...ms.map((m) => `Member: ${m.display_name}\nRole: ${m.role}${m.bio ? '\nAbout: ' + m.bio : ''}`)].filter(Boolean).join('\n\n');
      }
    }
    if (s.site_knowledge.news) {
      const ns = await db.select('announcements', { eq: { published: true }, order: [['created_at', false]] });
      if (ns.length) out.news = ['# News and announcements', ...ns.slice(0, 20).map((n) => `Posted ${long(String(n.created_at).slice(0, 10))}: ${n.title}${n.body ? '\n' + n.body : ''}${n.link_url ? '\nLink: ' + n.link_url : ''}`)].join('\n\n');
    }
    return out;
  }

  let running = false, again = false, timer = null;
  async function sync() {
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        const text = await build();
        for (const [key, src] of Object.entries(SOURCES)) {
          const body = text[key];
          const existing = await db.select('kb_docs', { eq: { id: src.id }, single: true });
          if (!body) { if (existing) await kb.remove(src.id); continue; }
          const hash = crypto.createHash('sha256').update(body).digest('hex');
          const prev = await db.select('meta', { eq: { key: metaKey(src.id) }, single: true });
          if (existing && prev && prev.value === hash && existing.status === 'indexed') continue;
          if (!existing) await db.insert('kb_docs', { id: src.id, title: src.title, kind: 'site', scope: 'public', source_url: publicBase + src.url, status: 'indexing' });
          try {
            const n = await kb.indexPages(src.id, [{ page: null, text: body }], { blocks: true });
            await db.update('kb_docs', { id: src.id }, { status: 'indexed', chunk_count: n, error: '', bytes: Buffer.byteLength(body) });
            await db.upsert('meta', { key: metaKey(src.id), value: hash }, 'key');
          } catch (e) { await db.update('kb_docs', { id: src.id }, { status: 'failed', error: String(e.message).slice(0, 300) }); }
        }
      } while (again);
    } catch (e) { console.error('[assistant] could not update website knowledge:', e.message); }
    finally { running = false; }
  }
  const schedule = (ms = 1500) => { clearTimeout(timer); timer = setTimeout(() => sync(), ms); timer.unref(); };
  return { sync, schedule, build };
}
module.exports = { createSiteKb, SOURCES, long };
