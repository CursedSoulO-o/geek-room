// Data layer: one SQLite file (node:sqlite, built into Node 22.5+; no native add-ons) + images on disk.
// Same tiny API the rest of the app already used with Supabase:
//   select / insert / update / remove / upsert / upload
// Everything lives in DATA_DIR (outside the project folder, so a deploy never touches it):
//   geek-room.sqlite       the database (WAL mode)
//   uploads/               profile and project images, served at /media/...
//   backups/               daily consistent copies of the database (VACUUM INTO)
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

// ---------- schema ----------
// Column kinds: t = text, i = integer, b = boolean (stored 0/1), j = JSON (stored as text)
const T = {
  members: { c: { id: 't', username: 't', display_name: 't', role: 't', member_type: 't', department: 't', bio: 't', avatar_url: 't', github: 't', linkedin: 't', links: 'j', sort_order: 'i', is_public: 'b', created_at: 't', updated_at: 't' }, touch: true },
  member_credentials: { c: { member_id: 't', password_hash: 't', must_change: 'b', updated_at: 't' }, touch: true },
  projects: { c: { id: 't', member_id: 't', title: 't', description: 't', tags: 'j', url: 't', repo_url: 't', image_url: 't', featured: 'b', sort_order: 'i', created_at: 't' } },
  events: { c: { id: 't', title: 't', type: 't', event_date: 't', sort_order: 'i', created_at: 't', description: 't', venue: 't', start_time: 't', capacity: 'i', registration_open: 'b', reg_deadline: 't', team_max: 'i' } },
  site_settings: { c: { key: 't', value: 'j' } },
  registrations: { c: { id: 't', event_id: 't', user_id: 't', member_id: 't', name: 't', email: 't', phone: 't', enrollment: 't', course: 't', team_name: 't', team_members: 'j', note: 't', status: 't', admin_note: 't', created_at: 't', updated_at: 't' }, touch: true },
  announcements: { c: { id: 't', title: 't', body: 't', link_url: 't', link_label: 't', published: 'b', created_at: 't' } },
  important_dates: { c: { id: 't', title: 't', note: 't', date_on: 't', kind: 't', created_at: 't' } },
  social_posts: { c: { id: 't', url: 't', code: 't', kind: 't', caption: 't', cover_url: 't', sort_order: 'i', created_at: 't' } },
  users: { c: { id: 't', email: 't', name: 't', password_hash: 't', created_at: 't' } },
  meta: { c: { key: 't', value: 't' } },
};
const KEYED = { member_credentials: 'member_id', site_settings: 'key', meta: 'key' }; // tables without an "id" column

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const MIGRATIONS = [
  // 1: everything the Supabase schema had, plus a local "users" table that replaces Supabase Auth
  `
  create table members (
    id text primary key, username text not null unique collate nocase check (length(username) between 3 and 24),
    display_name text not null, role text not null default 'Member',
    member_type text not null default 'member' check (member_type in ('president','vice_president','general_secretary','editor','head','member')),
    department text not null default '' check (department in ('','technical','designing','social_media')),
    bio text not null default '', avatar_url text not null default '', github text not null default '', linkedin text not null default '',
    links text not null default '[]', sort_order integer not null default 100, is_public integer not null default 1,
    created_at text not null default (${NOW}), updated_at text not null default (${NOW})
  );
  create table member_credentials (
    member_id text primary key references members(id) on delete cascade,
    password_hash text not null, must_change integer not null default 1, updated_at text not null default (${NOW})
  );
  create table projects (
    id text primary key, member_id text references members(id) on delete cascade,
    title text not null, description text not null default '', tags text not null default '[]',
    url text not null default '', repo_url text not null default '', image_url text not null default '',
    featured integer not null default 0, sort_order integer not null default 100, created_at text not null default (${NOW})
  );
  create index projects_member_idx on projects(member_id);
  create table events (
    id text primary key, title text not null, type text not null default 'Event', event_date text,
    sort_order integer not null default 100, created_at text not null default (${NOW}),
    description text not null default '', venue text not null default '', start_time text not null default '',
    capacity integer, registration_open integer not null default 0, reg_deadline text, team_max integer not null default 1
  );
  create table site_settings (key text primary key, value text not null default '{}');
  create table users (
    id text primary key, email text not null unique collate nocase, name text not null,
    password_hash text not null, created_at text not null default (${NOW})
  );
  create table registrations (
    id text primary key, event_id text not null references events(id) on delete cascade,
    user_id text references users(id) on delete set null, member_id text references members(id) on delete set null,
    name text not null, email text not null, phone text not null default '', enrollment text not null default '', course text not null default '',
    team_name text not null default '', team_members text not null default '[]', note text not null default '',
    status text not null default 'registered' check (status in ('registered','waitlist','attended','cancelled')),
    admin_note text not null default '', created_at text not null default (${NOW}), updated_at text not null default (${NOW})
  );
  create index registrations_event_idx on registrations(event_id);
  create unique index registrations_one_per_user on registrations(event_id, user_id) where user_id is not null;
  create unique index registrations_one_per_member on registrations(event_id, member_id) where member_id is not null;
  create table announcements (
    id text primary key, title text not null, body text not null default '', link_url text not null default '', link_label text not null default '',
    published integer not null default 1, created_at text not null default (${NOW})
  );
  create table important_dates (
    id text primary key, title text not null, note text not null default '', date_on text not null, kind text not null default 'Date',
    created_at text not null default (${NOW})
  );
  create table social_posts (
    id text primary key, url text not null, code text not null, kind text not null default 'post' check (kind in ('post','reel')),
    caption text not null default '', cover_url text not null default '', sort_order integer not null default 100, created_at text not null default (${NOW})
  );
  create table meta (key text primary key, value text not null);
  `,
];

const dataDirFrom = (env) => env.DATA_DIR || path.join(os.homedir(), '.geek-room-data');

const ser = (kind, v) => (v === undefined ? undefined : v === null ? null : kind === 'j' ? JSON.stringify(v) : kind === 'b' ? (v ? 1 : 0) : v);
function de(table, row) {
  if (!row) return row;
  const o = { ...row };
  for (const [k, kind] of Object.entries(T[table].c)) {
    if (!(k in o) || o[k] === null) continue;
    if (kind === 'b') o[k] = !!o[k];
    else if (kind === 'j') { try { o[k] = JSON.parse(o[k]); } catch { o[k] = null; } }
  }
  return o;
}
const cols = (table, names) => {
  for (const n of names) if (!(n in T[table].c)) throw new Error(`Unknown column ${table}.${n}`);
  return names;
};
const tableOf = (t) => { if (!T[t]) throw new Error('Unknown table ' + t); return T[t]; };

function createDb(env = process.env) {
  const dataDir = dataDirFrom(env);
  const uploadDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const file = path.join(dataDir, 'geek-room.sqlite');
  const sql = new DatabaseSync(file);
  sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

  // versioned migrations: a deploy never needs manual SQL
  const have = sql.prepare('PRAGMA user_version').get().user_version;
  for (let v = have; v < MIGRATIONS.length; v++) {
    sql.exec('BEGIN');
    try { sql.exec(MIGRATIONS[v]); sql.exec(`PRAGMA user_version = ${v + 1}`); sql.exec('COMMIT'); }
    catch (e) { sql.exec('ROLLBACK'); throw e; }
    console.log(`[db] migrated to schema version ${v + 1}`);
  }

  const where = (table, eq) => {
    const keys = cols(table, Object.keys(eq || {}));
    return { sql: keys.length ? ' where ' + keys.map((k) => `"${k}" = ?`).join(' and ') : '', args: keys.map((k) => ser(T[table].c[k], eq[k])) };
  };
  const orderBy = (table, order = []) => {
    if (!order.length) return '';
    const parts = order.map(([c, asc = true]) => `("${cols(table, [c])[0]}" is null), "${c}" ${asc ? 'asc' : 'desc'}`);
    const last = order[order.length - 1];
    if (!KEYED[table]) parts.push(`rowid ${last[1] === false ? 'desc' : 'asc'}`); // stable order for rows created in the same millisecond
    return ' order by ' + parts.join(', ');
  };

  const api = {
    mode: 'sqlite',
    mediaBase: '/media/',
    dataDir, uploadDir, file,
    ping() { sql.prepare('select 1').get(); return true; },

    async select(table, { eq, order, single } = {}) {
      tableOf(table);
      const w = where(table, eq);
      const rows = sql.prepare(`select * from ${table}${w.sql}${orderBy(table, order)}${single ? ' limit 1' : ''}`).all(...w.args).map((r) => de(table, r));
      return single ? rows[0] || null : rows;
    },
    async insert(table, row) {
      tableOf(table);
      const r = { ...row };
      if (!KEYED[table] && !r.id) r.id = crypto.randomUUID();
      const names = cols(table, Object.keys(r).filter((k) => r[k] !== undefined));
      const q = `insert into ${table} (${names.map((n) => `"${n}"`).join(',')}) values (${names.map(() => '?').join(',')}) returning *`;
      return de(table, sql.prepare(q).get(...names.map((n) => ser(T[table].c[n], r[n]))));
    },
    async update(table, match, patch) {
      const t = tableOf(table);
      const p = { ...patch };
      const names = cols(table, Object.keys(p).filter((k) => p[k] !== undefined));
      if (!names.length) return [];
      const sets = names.map((n) => `"${n}" = ?`);
      if (t.touch) sets.push(`updated_at = ${NOW}`);
      const w = where(table, match);
      const q = `update ${table} set ${sets.join(', ')}${w.sql} returning *`;
      return sql.prepare(q).all(...names.map((n) => ser(t.c[n], p[n])), ...w.args).map((r) => de(table, r));
    },
    async remove(table, match) {
      tableOf(table);
      const w = where(table, match);
      sql.prepare(`delete from ${table}${w.sql}`).run(...w.args);
    },
    async upsert(table, row, key) {
      tableOf(table);
      const names = cols(table, Object.keys(row).filter((k) => row[k] !== undefined));
      const rest = names.filter((n) => n !== key);
      const q = `insert into ${table} (${names.map((n) => `"${n}"`).join(',')}) values (${names.map(() => '?').join(',')}) on conflict("${key}") do ${rest.length ? 'update set ' + rest.map((n) => `"${n}" = excluded."${n}"`).join(', ') : 'nothing'}`;
      sql.prepare(q).run(...names.map((n) => ser(T[table].c[n], row[n])));
    },
    // run several statements atomically (used for registration changes)
    tx(fn) {
      sql.exec('BEGIN IMMEDIATE');
      try { const r = fn(); sql.exec('COMMIT'); return r; } catch (e) { try { sql.exec('ROLLBACK'); } catch { /* already rolled back */ } throw e; }
    },

    // ---- images on disk ----
    async upload(rel, buf) {
      if (!/^(avatars|projects)\/[A-Za-z0-9-]{1,40}\/[0-9a-f]{16}\.(jpg|png|webp)$/.test(rel)) throw new Error('Bad upload path');
      const full = path.join(uploadDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const tmp = full + '.tmp';
      fs.writeFileSync(tmp, buf, { flag: 'wx' });
      fs.renameSync(tmp, full);
      return '/media/' + rel;
    },

    // ---- backups: consistent snapshot of the database file ----
    backup(dir, keep = 7) {
      fs.mkdirSync(dir, { recursive: true });
      const d = new Date(), pad = (n) => String(n).padStart(2, '0');
      const name = `geek-room-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.sqlite`;
      const target = path.join(dir, name), tmp = target + '.partial';
      try { fs.rmSync(tmp, { force: true }); fs.rmSync(target, { force: true }); } catch { /* ignore */ }
      sql.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
      fs.renameSync(tmp, target);
      const old = fs.readdirSync(dir).filter((f) => /^geek-room-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)).sort().reverse().slice(Math.max(1, keep));
      for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
      return target;
    },
    hasBackupToday(dir) {
      const d = new Date(), pad = (n) => String(n).padStart(2, '0');
      return fs.existsSync(path.join(dir, `geek-room-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.sqlite`));
    },
    close() { try { sql.exec('PRAGMA wal_checkpoint(TRUNCATE)'); sql.close(); } catch { /* already closed */ } },
  };
  return api;
}

module.exports = { createDb, dataDirFrom };
