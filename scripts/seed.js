// npm run seed  -> fills an EMPTY Supabase project with the default Geek Room content.
require('dotenv').config({ quiet: true });
const { createDb } = require('../lib/db');
const { seed } = require('../lib/seed');

const need = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY'].filter((k) => !process.env[k]);
if (need.length) { console.error('Missing in .env: ' + need.join(', ')); process.exit(1); }

(async () => {
  const db = createDb(process.env, { demo: false });
  const made = await seed(db);
  if (!made.length) return console.log('Tables already have members: nothing seeded. (Existing data was not touched.)');
  console.log('\nSeeded default content. Temporary logins (shown ONCE: members must change them at first login):\n');
  made.forEach((m) => console.log('  ' + m.username.padEnd(10) + m.password));
  console.log('\nTip: you can also reset any password later from the admin panel.');
})().catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
