// Data layer. Two interchangeable implementations with the same tiny API:
//   supabase : real database + storage (your Supabase project)
//   memory   : in-process store for `npm run demo` (nothing is saved after you stop it)
const crypto = require('crypto');

function memoryDb() {
  const t = { members: [], member_credentials: [], projects: [], events: [], site_settings: [], registrations: [], announcements: [], important_dates: [], social_posts: [], demo_users: [] };
  // same column defaults as supabase/schema.sql
  const DEFAULTS = {
    members: { role: 'Member', member_type: 'member', department: '', bio: '', avatar_url: '', github: '', linkedin: '', links: [], sort_order: 100, is_public: true },
    projects: { member_id: null, description: '', tags: [], url: '', repo_url: '', image_url: '', featured: false, sort_order: 100 },
    events: { type: 'Event', event_date: null, sort_order: 100, description: '', venue: '', start_time: '', capacity: null, registration_open: false, reg_deadline: null, team_max: 1 },
    registrations: { user_id: null, member_id: null, phone: '', enrollment: '', course: '', team_name: '', team_members: [], note: '', status: 'registered', admin_note: '' },
    announcements: { body: '', link_url: '', link_label: '', published: true },
    important_dates: { note: '', kind: 'Date' },
    social_posts: { kind: 'post', caption: '', cover_url: '', sort_order: 100 },
  };
  const files = new Map();
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const matches = (row, eq) => Object.entries(eq || {}).every(([k, v]) => row[k] === v);
  const cmp = (a, b) => (a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : a < b ? -1 : a > b ? 1 : 0);
  return {
    mode: 'memory',
    mediaBase: '/media/',
    files,
    async select(table, { eq, order = [], single } = {}) {
      let rows = t[table].filter((r) => matches(r, eq));
      for (const [col, asc = true] of [...order].reverse()) rows = rows.slice().sort((a, b) => cmp(a[col], b[col]) * (asc ? 1 : -1));
      rows = clone(rows);
      return single ? rows[0] || null : rows;
    },
    async insert(table, row) {
      const r = { ...clone(DEFAULTS[table] || {}), ...row };
      const keyed = table === 'member_credentials' || table === 'site_settings';
      if (!keyed && !r.id) r.id = crypto.randomUUID();
      if (['members', 'projects', 'events', 'registrations', 'announcements', 'important_dates', 'social_posts', 'demo_users'].includes(table)) r.created_at = new Date().toISOString();
      t[table].push(r);
      return clone(r);
    },
    async update(table, match, patch) {
      const hit = t[table].filter((r) => matches(r, match));
      hit.forEach((r) => Object.assign(r, patch, table === 'members' || table === 'registrations' ? { updated_at: new Date().toISOString() } : {}));
      return clone(hit);
    },
    async remove(table, match) {
      t[table] = t[table].filter((r) => !matches(r, match));
    },
    async upsert(table, row, key) {
      const ex = t[table].find((r) => r[key] === row[key]);
      if (ex) Object.assign(ex, row); else t[table].push({ ...row });
    },
    async upload(path, buf, mime) {
      files.set(path, { buf, mime });
      return '/media/' + path;
    },
  };
}

function supabaseDb({ url, publishable, secret, bucket }) {
  const { createClient } = require('@supabase/supabase-js');
  const opt = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  const pub = createClient(url, publishable, opt);
  const adm = createClient(url, secret, opt);
  const base = url.replace(/\/+$/, '') + '/storage/v1/object/public/' + bucket + '/';
  const filter = (q, eq, order) => {
    for (const [k, v] of Object.entries(eq || {})) q = q.eq(k, v);
    for (const [c, asc = true] of order || []) q = q.order(c, { ascending: asc, nullsFirst: false });
    return q;
  };
  const ok = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
  return {
    mode: 'supabase',
    mediaBase: base,
    async select(table, { eq, order, single, client } = {}) {
      const c = client === 'pub' ? pub : adm;
      const data = ok(await filter(c.from(table).select('*'), eq, order));
      return single ? data[0] || null : data;
    },
    async insert(table, row) { return ok(await adm.from(table).insert(row).select().single()); },
    async update(table, match, patch) {
      let q = adm.from(table).update(patch);
      for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
      return ok(await q.select());
    },
    async remove(table, match) {
      let q = adm.from(table).delete();
      for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
      ok(await q);
    },
    async upsert(table, row, key) { ok(await adm.from(table).upsert(row, { onConflict: key })); },
    async upload(path, buf, mime) {
      const { error } = await adm.storage.from(bucket).upload(path, buf, { contentType: mime, upsert: false, cacheControl: '31536000' });
      if (error) throw new Error(error.message);
      return base + path;
    },
  };
}

function createDb(env, { demo }) {
  if (demo) return memoryDb();
  return supabaseDb({ url: env.SUPABASE_URL, publishable: env.SUPABASE_PUBLISHABLE_KEY, secret: env.SUPABASE_SECRET_KEY, bucket: env.SUPABASE_BUCKET || 'media' });
}

module.exports = { createDb };
