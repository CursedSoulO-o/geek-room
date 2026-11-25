# Geek Room: website + admin panel + member panels

Public site (no login) · `/admin` for the admin · `/member` for each member · `/m/<user-id>` public profile pages.

Node + a local **SQLite** file. **No npm dependencies** (nothing to install, no native modules, no external database), so it
runs as it is on the phone server. Needs **Node 22.13 or newer** (uses the built-in `node:sqlite`).

## Deploy on the phone server (Phone Ops → Deploy)

<<<<<<< HEAD
<<<<<<< HEAD
1. Drop `Proto_12.zip` into the Deploy tab. It runs `npm install` (nothing to download), no build step, then `npm start`.
=======
1. Drop `Proto_11.zip` into the Deploy tab. It runs `npm install` (nothing to download), no build step, then `npm start`.
>>>>>>> origin/main
2. In **Environment** set (all optional, see `.env.example`):
=======
1. Drop `Proto_13.zip` into the Deploy tab. It runs `npm install` (nothing to download), no build step, then `npm start`.
2. In **Environment** set `PORT` to a free port (for example `3210`; Bharti AI and other apps use others). If you forget, the app picks the first free port from 3210 and prints which one in the log. Then optionally:
>>>>>>> 5616128 (ai_chat_bot)
   - `NODE_ENV=production` (Secure cookies; trusts the tunnel's client IP)
   - `ADMIN_PASSWORD` (a long passphrase). If you skip it, a random admin password is printed **once** in the deploy/app log on first start.
   - `ADMIN_USERNAME` (default `admin`)
3. The deploy goes live when `GET /health` answers 200. Open `/admin` and log in.

First start on an empty database loads the default Geek Room content (6 members, 4 projects, 5 events…) and prints
the members' **temporary passwords once** in the log. Members must change them at first login. Set `SEED_SAMPLE=off` for an empty site.

## Where the data lives

Everything is outside the project folder, so a redeploy never touches it:

| What | Where (default `~/.geek-room-data`, change with `DATA_DIR`) |
|---|---|
| Database | `geek-room.sqlite` (WAL mode; the `-wal` / `-shm` files appear while running) |
| Uploaded images | `uploads/` (profile pictures, project images, Instagram covers; 3 MB each, JPEG/PNG/WebP) |
| Daily backup | `backups/geek-room-YYYY-MM-DD.sqlite`, 03:00 phone time, last 7 kept (`BACKUP_TIME`, `BACKUP_KEEP`, `BACKUP_DIR`; `BACKUP_DIR=off` disables) |
| Session secret | `session-secret` (generated once unless `SESSION_SECRET` is set) |

The schema is created and upgraded automatically at start (versioned migrations). `npm run backup` makes a backup now.
To include the images in your full phone backup, add `~/.geek-room-data` to `DATA_DIR`s in `backup-all.sh` (it already
snapshots every `.sqlite` it finds and skips folders named `backups`). The built-in backup only covers the database file, not `uploads/`.

## What changed from the Supabase version

- Database: Supabase Postgres → SQLite (`lib/db.js`). Same tables and columns; booleans/JSON are stored as integers/text.
- Images: Supabase Storage → `DATA_DIR/uploads`, served by the app at `/media/...` (checked by file signature, not by extension).
- Public accounts (people who register for events): Supabase Auth → local accounts in the `users` table (scrypt hashes, 14-day cookie).
  - **No email is sent**, so there is no email confirmation and no "forgot password" link. An admin resets a forgotten password in
    **Admin → Accounts** and hands over the temporary password; people can change their own password from their account menu.
  - **Google sign-in is removed** (it needed Supabase). It can be added later with your own Google OAuth client.
- Demo mode (`--demo`, in-memory) is gone; use a temporary `DATA_DIR` instead.
- The web layer is a small built-in module (`lib/web.js`) instead of Express, so there is nothing to install.
- Added: `GET /health`, daily backup, clean shutdown on SIGTERM, `/privacy` and `/terms` pages, favicon.
- Old Supabase data is **not** imported automatically. If you have real data there, export the tables to CSV/JSON and ask for an import script.

<<<<<<< HEAD
=======
## Assistant, knowledge and approvals (everything is in Admin)

- **Assistant**: a chat button on the site and member panel. It answers only from approved documents, with numbered sources, and says so when it
  cannot find something. With no AI key it still works by quoting the best matching passages. Pick a provider and add keys in **Admin → Assistant**
  (keys are encrypted on the server and never sent to browsers).
- **Knowledge**: upload PDF, Word, text, Markdown, CSV, JSON or HTML, paste text, or add a web page. Mark each as Public or Members only
  (guests never get members-only material). Events, projects, members, news and the About text are indexed automatically from the site.
  Scanned PDFs without a text layer cannot be read.
- **Chats / Security / Access**: review saved questions and unanswered ones, see the audit log, switch project review and Google sign-in rules.
- **Google sign-in** (optional, see `.env.example`): an unknown Google account becomes a *request*; an admin approves it under Members.
- **Project review**: member projects wait for approval when review is on (Admin → Access).
- Upgrading from an earlier version: just start the new code; the database migrates itself (a backup is made daily; copy `DATA_DIR` first to be safe).

>>>>>>> 5616128 (ai_chat_bot)
## Limits to know

- One running instance only (the registration lock for the last spot is in-process).
- Admin sessions last 8 hours, member sessions 7 days, public accounts 14 days.
- Login, sign-up and API requests are rate-limited per IP and per account (5 failed logins, then a 15-minute lock).

## Local testing (PowerShell or any shell)

```
<<<<<<< HEAD
npm test                        # 10 end-to-end checks on a temporary data folder
=======
npm test                        # end-to-end checks on a temporary data folder
>>>>>>> 5616128 (ai_chat_bot)
$env:DATA_DIR = "$env:TEMP\geekroom-dev"; $env:ADMIN_PASSWORD = "dev-passphrase-1"; npm start
```
Then open http://localhost:3000 and http://localhost:3000/admin. (`.env` files are also read locally; real environment variables win.)

## Roles

When you create a member in the admin panel you pick a **Role**: President, Vice President, General Secretary, Editor, or a
department (Technical, Designing, Social Media) as Member or Head. The home page shows the office bearers first, then department
heads; `/members` lists everyone grouped by role.

## Security notes
- Passwords are hashed with scrypt. Resetting or changing a password logs that person out everywhere else.
- Sessions are signed HttpOnly cookies; state-changing requests need a custom header (CSRF guard); uploads are checked by signature;
  all links must be http(s); user text is always rendered as text, never HTML.
- Admin pages and APIs need the admin login. Assume the tunnel address is public.
