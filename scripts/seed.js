// npm run seed -> loads the default Geek Room content into EMPTY tables of the local database.
// (This also happens automatically on the very first start. Use this if you started with SEED_SAMPLE=off.)
const { createDb } = require('../lib/db');
const { seed } = require('../lib/seed');
(async () => {
  const db = createDb(process.env);
  const made = await seed(db);
  if (!made.length) console.log('Tables already have members: nothing seeded. (Existing data was not touched.)');
  else {
    console.log('\nSeeded default content. Temporary logins (shown ONCE: members must change them at first login):\n');
    made.forEach((m) => console.log('  ' + m.username.padEnd(10) + m.password));
  }
  db.close();
})().catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
