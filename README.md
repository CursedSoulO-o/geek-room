<p align="center">
  <img src="./docs/geek-room-3d.svg" alt="GEEK ROOM. — BVIMR Campus Chapter" width="100%" />
</p>

<p align="center">
  <b>Public site</b> (no login) · <b><code>/admin</code></b> control panel · <b><code>/member</code></b> dashboard · <b><code>/m/&lt;user-id&gt;</code></b> public profiles
</p>

---

Built with **Node.js (>= 22.13)** and the built-in **`node:sqlite`** module — **zero npm dependencies**, zero build step, and runs straight out of the box locally or on a phone server.

```text
  ██████╗ ███████╗███████╗██╗  ██╗    ██████╗  ██████╗  ██████╗ ███╗   ███╗
 ██╔════╝ ██╔════╝██╔════╝██║ ██╔╝    ██╔══██╗██╔═══██╗██╔═══██╗████╗ ████║
 ██║  ███╗█████╗  █████╗  █████╔╝     ██████╔╝██║   ██║██║   ██║██╔████╔██║
 ██║   ██║██╔══╝  ██╔══╝  ██╔═██╗     ██╔══██╗██║   ██║██║   ██║██║╚██╔╝██║
 ╚██████╔╝███████╗███████╗██║  ██╗    ██║  ██║╚██████╔╝╚██████╔╝██║ ╚═╝ ██║
  ╚═════╝ ╚══════╝╚══════╝╚═╝  ╚═╝    ╚═╝  ╚═╝ ╚═════╝  ╚═════╝ ╚═╝     ╚═╝
```

## Highlights

- **On-page Live Visual Editor** — Log into `/admin`, then visit `/` to get a movable, draggable bottom-left admin dock. Click **Edit** to edit headlines, copy, section labels, and stats right on the live page.
  - **Draft → Publish workflow** — **Save Draft** stores changes in `site_settings.home_layout_draft` without changing the live public site (`/?preview=draft` previews it for admins only). Click **Publish** when you're ready to push it live.
  - **Auto-calculating stats** — `Members`, `Events`, and `Projects` default to `auto`, counting directly from SQLite (all published projects across all active public users + chapter projects). Type any number to override, or type `auto` / clear to return to live counting.
- **No-Code Layout Builder (`/admin` → Layout)** — Drag-and-drop section reordering, light/dark theme toggle, show/hide, site-wide text & branding, Home Screen Projects picker, and 6 pre-styled safe templates (`Text + Button`, `Cards Grid`, `Two-Column Split`, `Stats Row`, `FAQ Accordion`, `Media / Embed`) with slide-out live hover previews.
- **Apple Liquid Glass Cursor** — Crisp zero-blur optical glass cursor (`public/assets/glass-cursor.js`) with magnetic pill/box morphing and hover zoom across both the public site and `/admin`.
- **AI Assistant & Knowledge Base** — Grounded chat widget answering only from approved docs (PDF, Word, text, Markdown, CSV, JSON, HTML, web pages) with citations, members-only isolation, and encrypted server-side API keys. Works without a model key by quoting best matching passages.
- **Member Portal & Project Review** — Approval workflows for new accounts and submitted projects, live HTTPS iframe preview checks, audit trail, rate limiting, and dark custom scrollbars across panels.

## Quick start (local)

### PowerShell
```powershell
$env:DATA_DIR = "$env:TEMP\geekroom-dev"
$env:ADMIN_PASSWORD = "dev-passphrase-change-me"
$env:PORT = "3210"
npm start
```

### Bash / macOS / Linux
```bash
DATA_DIR=/tmp/geekroom-dev ADMIN_PASSWORD=dev-passphrase-change-me PORT=3210 npm start
```

Open:
- Public site: `http://localhost:3210/`
- Admin panel: `http://localhost:3210/admin`
- Member portal: `http://localhost:3210/member`
- Health check: `http://localhost:3210/health`

If `ADMIN_PASSWORD` isn't set, a random password is printed **once** in the server log on first start. First start on an empty database also seeds sample members, projects, and events (set `SEED_SAMPLE=off` for an empty site).

## Where the data lives

Everything is stored **outside** the project folder so redeploys never wipe it:

| What | Location (default `~/.geek-room-data`, override with `DATA_DIR`) |
|---|---|
| SQLite database | `geek-room.sqlite` (WAL mode) |
| Uploaded images | `uploads/` (avatars, project covers, Instagram covers; 3 MB max, JPEG/PNG/WebP) |
| Daily backups | `backups/geek-room-YYYY-MM-DD.sqlite` (03:00 local time, last 7 kept; `BACKUP_DIR=off` disables) |
| Session secret | `session-secret` (auto-generated unless `SESSION_SECRET` is set) |

Run `npm run backup` anytime to trigger an immediate database snapshot.

## API overview (live editor & layout)

All non-`GET` `/api/*` requests require the CSRF header `X-Requested-With: geekroom`.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/admin/layout` | Get published layout, templates, and projects |
| `PUT` | `/api/admin/layout` | Save published layout directly |
| `GET` | `/api/admin/layout/draft` | Get `{ hasDraft, draft, published }` |
| `PUT` | `/api/admin/layout/draft` | Save unpublished draft (does **not** go live) |
| `POST` | `/api/admin/layout/publish` | Promote draft → published live layout |
| `DELETE` | `/api/admin/layout/draft` | Discard unpublished draft |
| `POST` | `/api/admin/layout/reset` | Reset layout to defaults |

## Security & limits

- Passwords hashed with `scrypt`; password resets/changes invalidate existing sessions.
- Signed `HttpOnly`, `SameSite=Lax` cookies (`8h` admin, `7d` member, `14d` public accounts; `Secure` when `NODE_ENV=production`).
- `X-Frame-Options: DENY` on `/admin` and `/member`; `admin-live.js` and `data-edit` attributes are only injected when `isAdmin(req)` is true.
- All user/admin text is escaped during SSR; uploads are checked by file signature; links are restricted to `http(s)`.
- Rate-limited logins, sign-ups, and API calls (5 failed logins → 15-minute lock).
- Single-instance process (in-process lock for final event registration seat).

## Tests

```bash
node --test tests/embed.test.js tests/assistant.test.js
```

*(Note: `tests/api.test.js` includes a POSIX `SIGTERM` check that may hang on Windows; use the two suites above on Windows.)*
