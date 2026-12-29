# AGENTS.md — TOEIC Master (`webhoctuvungtoiec`)

Instructions and reusable workflows ("skills") for AI coding agents working on this repository.

## 1. Project Overview

- **What it is**: Full-stack TOEIC vocabulary learning web app (**2,240 words**, 4 bands `500-600`, `600-700`, `700-800`, `800-900`, 3 bilingual examples per word) with Flashcard 3D + SM-2 SRS, 5 Quiz modes (MCQ, Dictation, Cloze, Matching, 60s Speed Blitz), Audio Podcast mini-player, Wrong Words notebook, Session History, Starred Words & Notes, XP/Leaderboard, Cloud Sync, Feedback Inbox, Admin Portal, and PWA/Capacitor mobile support.
- **UI language**: Vietnamese (keep all user-facing copy, toasts, errors, and labels in natural Vietnamese).
- **Stack**:
  - Frontend: Vanilla HTML, CSS, ES6 JS (**no framework, no bundler, no build step**).
  - Local server: Node.js `>=18` raw `http` server ([server/index.js](server/index.js)) — no Express.
  - Cloud API: Vercel Serverless Functions in `api/*.js` (reused directly by `server/index.js`).
  - Database: PostgreSQL (local PG16 or Neon on Vercel) via `pg` (`dotenv` for local `.env`).
  - Mobile: PWA ([manifest.json](manifest.json), [sw.js](sw.js)) + Capacitor ([capacitor.config.json](capacitor.config.json)).

## 2. Repository Map

```text
index.html                  # Main learning app (Flashcard, Quiz, Wrong Words, History, modals, tour)
login.html                  # Auth page (Login / Register / Guest link)
admin.html                  # Admin Portal (Realtime online, Users, Vocab CRUD/bulk/CSV, Feedback)
manifest.json / sw.js       # PWA metadata & network-first Service Worker (skips /api/*)
vercel.json                 # Security headers, cache headers, includeFiles for Serverless Functions
capacitor.config.json       # Native Android/iOS wrapper config
data/vocab.json             # Canonical seed data: 2,240 words (560/band), 3 bilingual examples each
database/schema.sql         # PostgreSQL schema (6 tables)
database/seed.js            # CLI seed script (`npm run db:init`)
server/index.js             # Local HTTP server + API router + static file guard
api/
  _db.js                    # pg Pool, auto-init schema/backfill, default admin helper
  _auth.js                  # scrypt password hash, HS256 JWT sign/verify, cookie/Bearer extraction
  _ratelimit.js             # In-memory IP rate limiter
  auth.js                   # GET session, POST ?action=register|login|logout
  vocab.js                  # GET/POST/PUT/PATCH/DELETE vocab (global duplicate blocking)
  sessions.js               # Per-user 40-word study session history CRUD
  sync.js                   # Cross-device learning state sync (`user_learning_state`)
  leaderboard.js            # Top 20 XP/streak/mastered ranking + XP update
  presence.js               # Realtime online heartbeat (35s window)
  admin.js                  # Admin-only overview, filtered vocab query, role/user management
  feedback.js               # Public POST feedback; Admin GET/PATCH/DELETE inbox
  tts.js                    # US/UK MP3 pronunciation proxy (Google Translate TTS)
  health.js                 # DB connectivity & total word count check
assets/
  css/style.css             # Main app styles (~7,000 lines — edit surgically, do not rewrite)
  css/pages.css             # Auth + Admin portal styles (~940 lines)
  js/app.js                 # Main app logic (~6,000 lines — edit surgically, do not rewrite)
  js/account-modal.js       # Account profile edit, password change & JSON backup/restore modal
  js/word-family.js         # Flashcard back-face Word Family derivation & display helper
  js/admin.js               # Admin portal logic (~1,380 lines)
  js/login.js               # Auth page logic
  js/native-bridge.js       # Capacitor native bridge (Haptics, StatusBar, LocalNotifications, Android Back)
  js/pwa-install.js         # PWA install prompt & iOS/Android/in-app browser guide
scripts/
  build-www.js              # Builds clean static www/ bundle for Capacitor (`npm run mobile:build`)
tests/
  verify.test.js            # Automated verification suite (`npm test` via Node test runner)
.github/workflows/
  ci.yml                    # GitHub Actions CI workflow (syntax checks, vocab audit & `npm test`)
```

## 3. Common Commands

```powershell
# Start local server (http://localhost:3000)
npm start

# Initialize local PostgreSQL DB, tables, and seed data/vocab.json
npm run db:init

# Run automated verification tests
npm test

# Build clean static www/ bundle for Capacitor Android/iOS
npm run mobile:build

# Syntax-check changed JS files
node --check assets/js/app.js
node --check api/vocab.js

# Audit data/vocab.json integrity (duplicates, missing IPA/examples, band balance)
node -e "const d=require('./data/vocab.json');const s=new Set();let dup=0,bad=0;const b={};for(const w of d){const k=(w.word||'').trim().toLowerCase();if(!k||!w.meaning||!w.ipa||!w.level||!Array.isArray(w.examples)||w.examples.length===0)bad++;if(s.has(k))dup++;s.add(k);b[w.level]=(b[w.level]||0)+1;}console.log({total:d.length,dup,bad,bands:b});"
```

> **Note**: Never read, print, or commit `.env` or any real secret/credential.

## 4. Core Architecture & Invariants

- **Dual-mode frontend**: If PostgreSQL / `/api/vocab` is unavailable, `index.html` must still work offline using `data/vocab.json` + `localStorage`.
- **Shared API handler contract**: Every file in `api/*.js` exports `async function handler(req, res)` compatible with both Vercel and `server/index.js` (`req.query`, `res.status(code).json(obj)`). Always handle `OPTIONS` (204), check `getConnectionString()`, and return clean JSON errors in Vietnamese.
- **Database tables (`database/schema.sql`)**: `users`, `vocab`, `study_sessions`, `user_presence`, `feedback`, `user_learning_state`.
- **Vocab schema (`data/vocab.json`)**:
  ```json
  {
    "id": 1,
    "word": "schedule",
    "pos": "n/v",
    "ipa": "/ˈskedʒ.uːl/",
    "meaning": "lịch trình, lên lịch",
    "example": "English primary example sentence.",
    "level": "500-600",
    "examples": [{ "en": "...", "vi": "..." }]
  }
  ```
- **Global duplicate rule**: Vocab words must be unique case-insensitively across the **entire** dataset (not just within the same band). Keep API checks and frontend checks aligned.
- **Client `localStorage` keys** (`assets/js/app.js`):
  `toeic_progress_v1`, `toeic_theme_v1`, `toeic_sessions_v2`, `toeic_wrong_words_v1`, `toeic_custom_words_v1`, `toeic_session_history_v1`, `toeic_auth_token_v1`, `toeic_accent_v1`, `toeic_streak_v1`, `toeic_skipped_v1`, `toeic_daily_log_v1`, `toeic_xp_v1`, `toeic_starred_v1`, `toeic_notes_v1`, `toeic_blitz_best_v1`, `toeic_srs_v1`, `toeic_sync_owner_v1`, `toeic_sync_ts_v1`, `toeic_daily_goal_v1`, `toeic_haptics_v1`, `toeic_daily_reminder_v1`, `toeic_tour_done_v1`.
- **Monolith discipline**: `assets/js/app.js` and `assets/css/style.css` are large. Search for the exact symbol/line first, make minimal targeted edits, and avoid unnecessary refactors unless explicitly requested.

## 5. Security & Hygiene Rules

- **Auth & RBAC**: Protect mutating routes with `getAuthUser(req, db)` and enforce `role === 'admin'` for admin actions (edit/delete/bulk-import vocab, manage users, read/update/delete feedback).
- **Parameterized SQL only**: Never concatenate user input into SQL values. If interpolating identifiers/sort/filter clauses, strictly whitelist them.
- **XSS prevention**: Render user-controlled or DB text (`word`, `meaning`, `notes`, `feedback`, `display_name`, `username`) with `textContent`, never raw `innerHTML` interpolation.
- **No hardcoded secrets**: Never commit passwords, tokens, or fallback credentials. Read secrets strictly from `process.env` (`AUTH_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `DATABASE_URL`).
- **Rate limiting**: Apply `checkRateLimit` from `api/_ratelimit.js` on public/abusive endpoints. Remember it is in-memory (resets per serverless cold start); do not claim it is globally distributed.
- **Never trust client scores**: Avoid adding new server endpoints that blindly accept client-computed XP/rank/score deltas without bounds or server validation.

## 6. Agent Skills (Reusable Workflows)

### Skill A — Add or Edit Vocabulary
1. Verify new words do not duplicate any existing word (case-insensitive, trimmed) across all 4 bands in `data/vocab.json`.
2. Ensure every entry has `id`, `word`, `pos`, `ipa`, `meaning`, `example`, `level` (`500-600|600-700|700-800|800-900`), and `examples` (3 natural `{ en, vi }` objects matching `example`).
3. Update the vocab auto-seed logic in `api/_db.js` if total count/seeding strategy changes (avoid hardcoding magic counts where possible).
4. Run the `data/vocab.json` audit command in Section 3 and confirm `dup: 0, bad: 0`.
5. Keep user-facing word-count copy consistent across `index.html`, `login.html`, `manifest.json`, and `README.md`.

### Skill B — Add or Update an API Endpoint
1. Create/edit `api/<name>.js` following the shared handler contract (CORS, `OPTIONS` -> 204, `getConnectionString()` check, `ensureDatabaseReady()`, `getAuthUser()` + role check, `checkRateLimit()` where needed, parameterized SQL, Vietnamese error messages).
2. Register the route in [server/index.js](server/index.js) so local dev matches Vercel.
3. Add `"api/<name>.js"` to `functions` in [vercel.json](vercel.json) with `includeFiles` if it touches `database/schema.sql` or `data/vocab.json`.
4. Update [database/schema.sql](database/schema.sql) and migration checks in `api/_db.js` if schema changes (idempotent `IF NOT EXISTS`).
5. Run `node --check api/<name>.js` and `node --check server/index.js`.

### Skill C — Update Frontend UI, Flashcards, Quiz, or CSS
1. Locate exact selectors/functions in `index.html`, `assets/js/app.js`, `assets/css/style.css` (or `admin.*` / `login.*` + `pages.css`).
2. Preserve existing UX invariants:
   - Mobile responsiveness from `320px` to `1280px+` (no header overlap, bottom safe-area inset for PWA/iOS).
   - Both light and dark themes (`[data-theme="dark"]`).
   - Safe `card-enter-spring` / flip state resets when changing or rating flashcards.
   - Safe audio fallback (`<audio>` via `/api/tts` -> Web Speech API).
   - `textContent` for dynamic text; keep `aria-label`/`role` attributes intact.
3. **Cache-busting (mandatory when JS/CSS changes)**:
   - Bump `CACHE_NAME` in [sw.js](sw.js) (e.g., `toeic-pwa-v27` -> `toeic-pwa-v28`).
   - Bump `?v=...` consistently on modified assets in HTML files AND the matching `ASSETS` entries in [sw.js](sw.js).
4. Run `node --check` on every touched JS file.

### Skill D — Update Auth, Sync, or Gamification Logic
1. Trace both directions: localStorage-first offline behavior AND PostgreSQL cloud sync (`/api/sync`).
2. Ensure **deletions** (unstar, remove wrong word, restore skipped word, clear note) do not resurrect on merge, and **logout** clears user-scoped local learning state so another account on the same browser never inherits/merges it.
3. Keep `users` table stats (`xp`, `streak`, `words_mastered`) consistent with `api/leaderboard.js`.
4. Test edge cases: guest mode (no token), expired/invalid token (401), admin vs. regular user (403).

### Skill E — Pre-Commit Verification & Release Checklist
1. `node --check` on all modified `.js` files.
2. Validate `data/vocab.json` if modified.
3. Confirm `sw.js` `CACHE_NAME` and HTML `?v=` query strings match if any frontend asset changed.
4. Confirm no secrets, `.env` edits, debug `console.log`, or unrelated edits leaked via `git status -s` and `git diff --stat`.
5. Keep commit messages concise using Conventional Commits style matching repo history (`feat(...)`, `fix(...)`, `chore(...)`).

## 7. Known Tech Debt & Priority Backlog

### Resolved
- **P0 — Admin password fallback (`api/_db.js`)**: Removed hardcoded default admin password fallback; requires `ADMIN_USERNAME` and `ADMIN_PASSWORD` env vars.
- **P0 — Leaderboard anti-spoof (`api/leaderboard.js`)**: Server-side bounds/validation added for XP, streak, and words mastered updates.
- **P1 — Logout state leak (`assets/js/app.js`)**: Logout now clears user-scoped local learning state so another account on the same device does not inherit it.
- **P1 — Sync deletion resurrection (`assets/js/app.js` / `api/sync.js`)**: Deletions (unstar, wrong words, skipped words, cleared notes) are respected instead of resurfacing on union merge.
- **P1 — Hardcoded `vocab_count < 2120` re-seed (`api/_db.js`)**: Removed hardcoded count threshold so Admin word deletions do not trigger unintended re-seeding on cold start.
- **P1 — CSV export truncation (`assets/js/admin.js`)**: Admin CSV export now fetches the full vocabulary bank instead of only `page=1&limit=100`.
- **P1 — Stale copy & cache-busting**: Synchronized `2,240+` word counts across `index.html`, `login.html`, `manifest.json`, `README.md`, and `AGENTS.md`, and aligned `?v=` asset versions with `sw.js`.
- **P2 — Part 5 POS coverage (`data/vocab.json`)**: Expanded dataset to 2,240 words (560/band) with dedicated adverb, preposition, and conjunction coverage for TOEIC Part 5.
- **P2 — Automated tests & CI**: Added `tests/verify.test.js` (`npm test`) and `.github/workflows/ci.yml`.

### Remaining Open Tech Debt
- **Security — Strict CORS allowlist**: Replace wide `Access-Control-Allow-Origin: *` on auth/sync endpoints with an explicit origin allowlist.
- **Reliability — Distributed rate limiter**: `api/_ratelimit.js` is in-memory and resets per serverless cold start; migrate to a shared store (e.g., Upstash Redis / Postgres) if stricter global throttling is required.
- **Architecture — Gradual modularization**: Continue splitting `assets/js/app.js` (~6k lines) and `assets/css/style.css` (~7k lines) into focused ES modules and stylesheets.
