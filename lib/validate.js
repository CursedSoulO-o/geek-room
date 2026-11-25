// Input validation + sanitising. Everything that reaches the database passes through here.
class VErr extends Error {}
let mediaBase = '/media/';
const ROLES = require('./roles');
const setMediaBase = (b) => { mediaBase = b; };

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const url = (s, label) => {
  s = clean(s, 300);
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw 0;
    return u.toString();
  } catch { throw new VErr(`${label} must be a valid web address (https://…)`); }
};
const github = (s) => {
  s = clean(s, 300);
  if (!s) return '';
  if (/^@?[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(s)) return 'https://github.com/' + s.replace(/^@/, '');
  return url(s, 'GitHub');
};
const linkedin = (s) => {
  s = clean(s, 300);
  if (!s) return '';
  if (/^(in|company)\/[A-Za-z0-9_%-]+\/?$/.test(s)) return 'https://www.linkedin.com/' + s;
  return url(s, 'LinkedIn');
};
const media = (s) => {
  s = clean(s, 400);
  if (s && !s.startsWith(mediaBase)) throw new VErr('Images must be uploaded through the panel');
  return s;
};
const int = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const bool = (v) => v === true || v === 'true' || v === 1;

const username = (s) => {
  s = clean(s, 24).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(s)) throw new VErr('User ID must be 3–24 characters: letters, numbers, dot, dash or underscore');
  return s;
};

const links = (arr) => {
  if (!Array.isArray(arr)) throw new VErr('Links must be a list');
  return arr.slice(0, 8).map((l) => {
    const u = url(l && l.url, 'Link');
    if (!u) return null;
    return { label: clean(l.label, 30) || new URL(u).hostname.replace(/^www\./, ''), url: u };
  }).filter(Boolean);
};

function member(inp, { admin }) {
  const o = {};
  if (has(inp, 'display_name')) {
    const v = clean(inp.display_name, 60);
    if (v.length < 2) throw new VErr('Name must be at least 2 characters');
    o.display_name = v;
  }
  if (has(inp, 'bio')) o.bio = clean(inp.bio, 600);
  if (has(inp, 'avatar_url')) o.avatar_url = media(inp.avatar_url);
  if (has(inp, 'github')) o.github = github(inp.github);
  if (has(inp, 'linkedin')) o.linkedin = linkedin(inp.linkedin);
  if (has(inp, 'links')) o.links = links(inp.links);
  if (admin) {
    if (has(inp, 'member_type') || has(inp, 'department')) {
      try { Object.assign(o, ROLES.resolve(inp.member_type, inp.department)); } catch (e) { throw new VErr(e.message); }
    } else if (has(inp, 'role')) o.role = clean(inp.role, 40) || 'Member';
    if (has(inp, 'sort_order')) o.sort_order = int(inp.sort_order, 0, 9999, 100);
    if (has(inp, 'is_public')) o.is_public = bool(inp.is_public);
<<<<<<< HEAD
=======
    if (has(inp, 'status')) { if (!['pending', 'active', 'suspended'].includes(inp.status)) throw new VErr('Unknown account status'); o.status = inp.status; }
    if (has(inp, 'google_email')) { const g = clean(inp.google_email, 120).toLowerCase(); if (g && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(g)) throw new VErr('Enter a valid Google email address'); o.google_email = g; }
>>>>>>> 5616128 (ai_chat_bot)
  }
  return o;
}

<<<<<<< HEAD
=======
const PROJECT_STATUS = ['draft', 'pending', 'published', 'rejected'];
>>>>>>> 5616128 (ai_chat_bot)
function project(inp, { admin, create }) {
  const o = {};
  if (has(inp, 'title') || create) {
    const v = clean(inp.title, 80);
    if (v.length < 2) throw new VErr('Project title must be at least 2 characters');
    o.title = v;
  }
  if (has(inp, 'description')) o.description = clean(inp.description, 400);
  if (has(inp, 'tags')) {
    const arr = Array.isArray(inp.tags) ? inp.tags : String(inp.tags || '').split(',');
    o.tags = arr.map((t) => clean(t, 20)).filter(Boolean).slice(0, 6);
  }
  if (has(inp, 'url')) o.url = url(inp.url, 'Project link');
  if (has(inp, 'repo_url')) o.repo_url = url(inp.repo_url, 'Code link');
  if (has(inp, 'image_url')) o.image_url = media(inp.image_url);
  if (admin) {
    if (has(inp, 'featured')) o.featured = bool(inp.featured);
    if (has(inp, 'sort_order')) o.sort_order = int(inp.sort_order, 0, 9999, 100);
    if (has(inp, 'member_id')) o.member_id = inp.member_id || null;
<<<<<<< HEAD
=======
    if (has(inp, 'status')) { if (!PROJECT_STATUS.includes(inp.status)) throw new VErr('Unknown project status'); o.status = inp.status; }
    if (has(inp, 'review_note')) o.review_note = clean(inp.review_note, 300);
>>>>>>> 5616128 (ai_chat_bot)
  }
  return o;
}

function event(inp, { create }) {
  const o = {};
  if (has(inp, 'title') || create) {
    const v = clean(inp.title, 80);
    if (v.length < 2) throw new VErr('Event title must be at least 2 characters');
    o.title = v;
  }
  if (has(inp, 'type')) o.type = clean(inp.type, 30) || 'Event';
  if (has(inp, 'event_date')) o.event_date = dateOrNull(inp.event_date, 'Date');
  if (has(inp, 'sort_order')) o.sort_order = int(inp.sort_order, 0, 9999, 100);
  if (has(inp, 'description')) o.description = clean(inp.description, 1200);
  if (has(inp, 'venue')) o.venue = clean(inp.venue, 100);
  if (has(inp, 'start_time')) o.start_time = clean(inp.start_time, 30);
  if (has(inp, 'capacity')) {
    const c = String(inp.capacity ?? '').trim();
    o.capacity = c === '' ? null : int(c, 1, 100000, null);
  }
  if (has(inp, 'registration_open')) o.registration_open = bool(inp.registration_open);
  if (has(inp, 'reg_deadline')) o.reg_deadline = dateOrNull(inp.reg_deadline, 'Registration deadline');
  if (has(inp, 'team_max')) o.team_max = int(inp.team_max, 1, 10, 1);
<<<<<<< HEAD
=======
  if (has(inp, 'recap')) o.recap = clean(inp.recap, 1500);
>>>>>>> 5616128 (ai_chat_bot)
  return o;
}

const dateOrNull = (v, label) => {
  const d = clean(v, 10);
  if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d)))) throw new VErr(`${label} must look like 2027-04-16`);
  return d || null;
};

function announcement(inp, { create }) {
  const o = {};
  if (has(inp, 'title') || create) {
    const v = clean(inp.title, 100);
    if (v.length < 2) throw new VErr('Headline must be at least 2 characters');
    o.title = v;
  }
  if (has(inp, 'body')) o.body = clean(inp.body, 400);
  if (has(inp, 'link_url')) o.link_url = url(inp.link_url, 'Link');
  if (has(inp, 'link_label')) o.link_label = clean(inp.link_label, 30);
  if (has(inp, 'published')) o.published = bool(inp.published);
  return o;
}

function importantDate(inp, { create }) {
  const o = {};
  if (has(inp, 'title') || create) {
    const v = clean(inp.title, 80);
    if (v.length < 2) throw new VErr('Title must be at least 2 characters');
    o.title = v;
  }
  if (has(inp, 'date_on') || create) {
    const d = dateOrNull(inp.date_on, 'Date');
    if (!d) throw new VErr('Pick a date');
    o.date_on = d;
  }
  if (has(inp, 'note')) o.note = clean(inp.note, 200);
  if (has(inp, 'kind')) o.kind = clean(inp.kind, 20) || 'Date';
  return o;
}

// Instagram links only: instagram.com/p/CODE, /reel/CODE, /reels/CODE, /tv/CODE
function instagram(s) {
  s = clean(s, 300);
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,30})/i);
  if (!m) throw new VErr('Paste an Instagram post or reel link, like https://www.instagram.com/reel/AbCdEfG/');
  const kind = m[1].toLowerCase() === 'p' ? 'post' : 'reel';
  return { code: m[2], kind, url: `https://www.instagram.com/${kind === 'post' ? 'p' : 'reel'}/${m[2]}/` };
}
function social(inp, { create }) {
  const o = {};
  if (has(inp, 'url') || create) Object.assign(o, instagram(inp.url));
  if (has(inp, 'caption')) o.caption = clean(inp.caption, 140);
  if (has(inp, 'cover_url')) o.cover_url = media(inp.cover_url);
  if (has(inp, 'sort_order')) o.sort_order = int(inp.sort_order, 0, 9999, 100);
  return o;
}
const handle = (s) => {
  s = clean(s, 40).replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '');
  if (s && !/^[A-Za-z0-9._]{1,30}$/.test(s)) throw new VErr('Instagram handle can only have letters, numbers, dots and underscores');
  return s;
};

const email = (s) => {
  s = clean(s, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw new VErr('Enter a valid email address');
  return s;
};
const phone = (s) => {
  s = clean(s, 20);
  if (s && !/^\+?[0-9][0-9 ()-]{6,18}$/.test(s)) throw new VErr('Phone number looks wrong. Use digits, spaces, + or -');
  return s;
};
const personName = (s, label = 'Name') => {
  const v = clean(s, 80);
  if (v.length < 2) throw new VErr(`${label} must be at least 2 characters`);
  return v;
};

// what a person fills in to register for an event
function registration(inp, ev) {
  const o = { name: personName(inp.name), email: email(inp.email), phone: phone(inp.phone), enrollment: clean(inp.enrollment, 30), course: clean(inp.course, 60), note: clean(inp.note, 300), team_name: '', team_members: [] };
  if (ev.team_max > 1) {
    o.team_name = clean(inp.team_name, 50);
    if (o.team_name.length < 2) throw new VErr('Give your team a name');
    const list = Array.isArray(inp.team_members) ? inp.team_members : [];
    o.team_members = list.slice(0, ev.team_max - 1).map((t) => ({ name: clean(t && t.name, 80), email: clean(t && t.email, 120).toLowerCase() })).filter((t) => t.name);
    for (const t of o.team_members) if (t.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t.email)) throw new VErr(`Teammate email for ${t.name} looks wrong`);
  }
  return o;
}
// admin edits to a registration
function registrationAdmin(inp) {
  const o = {};
  if (has(inp, 'status')) {
    if (!['registered', 'waitlist', 'attended', 'cancelled'].includes(inp.status)) throw new VErr('Unknown status');
    o.status = inp.status;
  }
  if (has(inp, 'team_name')) o.team_name = clean(inp.team_name, 50);
  if (has(inp, 'team_members')) {
    const list = Array.isArray(inp.team_members) ? inp.team_members : String(inp.team_members || '').split('\n').map((l) => { const [n, e] = l.split('|'); return { name: n, email: e }; });
    o.team_members = list.slice(0, 9).map((t) => ({ name: clean(t && t.name, 80), email: clean(t && t.email, 120).toLowerCase() })).filter((t) => t.name);
  }
  if (has(inp, 'admin_note')) o.admin_note = clean(inp.admin_note, 300);
  if (has(inp, 'phone')) o.phone = phone(inp.phone);
  return o;
}

// public account sign-up
const signup = (inp) => ({ name: personName(inp.name), email: email(inp.email), password: password(inp.password) });

function stats(inp) {
  const o = {};
  for (const k of ['members', 'events', 'projects']) o[k] = int(inp && inp[k], 0, 99999, 0);
  return o;
}

const password = (s) => {
  s = String(s ?? '');
  if (s.length < 8) throw new VErr('Password must be at least 8 characters');
  if (s.length > 100) throw new VErr('Password is too long');
  return s;
};

<<<<<<< HEAD
module.exports = { VErr, setMediaBase, clean, username, member, project, event, announcement, importantDate, social, handle, email, registration, registrationAdmin, signup, stats, password };
=======
module.exports = { bool, int, PROJECT_STATUS, VErr, setMediaBase, clean, username, member, project, event, announcement, importantDate, social, handle, email, registration, registrationAdmin, signup, stats, password };
>>>>>>> 5616128 (ai_chat_bot)
