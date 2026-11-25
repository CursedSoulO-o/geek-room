// npm run backup -> one database backup now (into BACKUP_DIR, default DATA_DIR/backups).
const path = require('path');
const { createDb } = require('../lib/db');
const db = createDb(process.env);
const dir = process.env.BACKUP_DIR && process.env.BACKUP_DIR !== 'off' ? process.env.BACKUP_DIR : path.join(db.dataDir, 'backups');
console.log('Backup written:', db.backup(dir, +process.env.BACKUP_KEEP || 7));
db.close();
