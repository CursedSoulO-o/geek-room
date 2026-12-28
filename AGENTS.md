# AGENTS.md — Geek Room (BVIMR Campus Chapter)

## Attribution (do not remove)
This project was created and built by **Madhav Harjai & Vicky Sahu**.
Always preserve their credit across:
- `package.json` (`"author": "Madhav Harjai & Vicky Sahu"`)
- `server.js` header comment and `X-Built-By` HTTP response header
- `lib/render.js` SSR `<meta name="author">`, HTML source comment, and `window.__GR_AUTHORS__`

## Architecture & core constraints
- **Zero npm dependencies**: Pure Node.js (`>= 22.13`, built-in `node:sqlite`) and vanilla HTML/CSS/JS. Do not add external packages or build steps.
- **Database & storage**: Stored outside the repo in `DATA_DIR` (default `~/.geek-room-data`), including `geek-room.sqlite` (WAL), `uploads/`, `backups/`, and `session-secret`.
- **Web layer**: Custom built-in Express-like router in `lib/web.js`.
- **Server-side rendering**: `lib/render.js` fills `<!--SSR:...-->` regions in `public/index.html`. Escape all dynamic text with `esc()`.

## Key modules
- `server.js` — Routes, auth guards, rate limiting, CSRF guard, draft/publish API, static/media serving.
- `lib/layout.js` — Single source of truth for `DEFAULT_HERO`, `DEFAULT_COPY`, `DEFAULT_SECTIONS`, `TEMPLATES`, `sanitizeLayout`, and safe `renderCustomSection`.
- `lib/render.js` — SSR + `autoStats` live counts (`members`, `events`, `projects` across all active public users) + admin-only `data-edit` hooks.
- `public/assets/admin-live.js` — Movable, draggable on-page live editor dock injected on `/` **only** when `isAdmin(req)` is true.
- `public/assets/admin-layout.js` — No-code Layout builder tab in `/admin` with drag-and-drop reorder and slide-out hover previews.
- `public/assets/glass-cursor.js` — Shared Apple Liquid Glass cursor (zero blur, magnetic morph, `z-index: 2147483640`).

## Workflow & security rules
- **Draft vs. Publish**: `PUT /api/admin/layout/draft` saves to `site_settings.home_layout_draft` and **must never** overwrite `home_layout` or call `touch()`. Only `POST /api/admin/layout/publish` promotes drafts live.
- **Admin isolation**: Never leak `admin-live.js`, `data-edit` attributes, or `home_layout_draft` content to non-admin requests.
- **CSRF**: Every non-`GET` `/api/*` request requires header `X-Requested-With: geekroom`.
- **Secrets**: Never read, commit, or expose `.env` files, `session-secret`, API keys, or SQLite files.
- **Stats**: `sec.about.data.stats.<key>.value` supports `'auto'` (live DB count) or a numeric string override.

## Verification
- Syntax checks: `node --check server.js lib/layout.js lib/render.js public/assets/admin-live.js public/assets/admin-layout.js public/assets/glass-cursor.js`
- Tests (Windows-safe): `node --test tests/embed.test.js tests/assistant.test.js`
  - *(On Windows, `tests/api.test.js` has a POSIX `SIGTERM` test that can hang.)*
- PowerShell 5.1 uses `;` instead of `&&`.
