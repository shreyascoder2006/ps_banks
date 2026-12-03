# ps_banks integration notes

This directory is a vendored copy of
[shreyascoder2006/Email_Seq](https://github.com/shreyascoder2006/Email_Seq) at commit
`fe4700a3c4131272eb9b6ac546ebeaa8eebf6cd0`. It is meant to stay close to upstream so
future upstream changes can be merged by hand. Everything ps_banks needs is listed here.

Not copied: `.github/` (workflows would not run from a subdirectory) and
`backend/scratch/` (upstream scratch scripts).

## How the hand-off works

1. In the ps_banks console the user clicks **Run campaign** next to a group of customers.
2. `POST /campaigns/launch` (ps_banks backend) resolves the group with the same
   filters the page uses, signs in to this module's API, and creates an **Import List**
   through the existing `POST /api/imports` endpoint (columns mapped to system fields +
   custom merge tags).
3. The backend returns `redirectUrl = <SEQ_APP_URL>/ps-banks/handoff#token=…&list=…`.
   The session token travels in the URL *fragment*, so it is never sent to a server or
   written to access logs.
4. `/ps-banks/handoff` (new page) stores the session, remembers the audience in
   `sessionStorage`, and redirects to `/sequences?audience=1`.
5. **Sequences** shows an "Audience ready from ps_banks" banner and opens the
   new-sequence form. On the **Recipients** step a list picker shows every saved Import
   List (the ps_banks one is badged and pre-selected; any other can be chosen) and
   "Enroll N contacts" calls the existing `POST /api/imports/:id/enroll/:sequenceId`.

## Changes relative to upstream

New files:

- `frontend/src/services/psBanks.ts` - pending-audience storage + ps_banks URL
- `frontend/src/pages/PsBanksHandoff.tsx` - the hand-off route
- `frontend/src/components/sequences/ImportListPicker.tsx` - saved-list picker for the Recipients step
- `frontend/.env.example`
- `scripts/dev.mjs` + root `npm run dev` - one command: creates `.env` files with generated
  secrets, checks MongoDB/Redis and says what to start, runs API + UI, stops both on Ctrl+C
- `docker-compose.yml` - MongoDB 7 + Redis 7 for local development

Edited files (frontend):

- `frontend/src/App.tsx` - public route `/ps-banks/handoff`
- `frontend/src/pages/Sequences.tsx` - audience banner; auto-opens the create modal
- `frontend/src/pages/SequenceRecipientsStep.tsx` - shows the saved-list picker above the CSV upload
- `package.json` (root) - `dev` script
- `frontend/src/layouts/Sidebar.tsx` - "Back to ps_banks" link
- `frontend/vite.config.ts` - dev/preview port **5174** (ps_banks UI owns 5173)

Edited files (backend):

- `backend/.env.example` - `CORS_ORIGIN` / `FRONTEND_URL` point at `http://localhost:5174`

No backend source code was changed: the integration only uses endpoints that already
existed (`/auth/login`, `/imports`, `/imports/:id/enroll/:sequenceId`, `/health/ping`).

## Configuration on the ps_banks side

`backend/.env` in the repository root of ps_banks: `SEQ_API_URL`, `SEQ_APP_URL`,
`SEQ_LOGIN_EMAIL`, `SEQ_LOGIN_PASSWORD`, `CAMPAIGN_EMAIL_DOMAIN`
(documented in `backend/.env.example`).

## Caveats

- Authentication in this module is a development mock: `POST /api/auth/login` accepts any
  credentials. ps_banks relies on that. Replace both sides together if real auth is added.
- ps_banks has no e-mail addresses for customers by default; placeholder
  `@ps-banks.invalid` addresses are used until `backend/data/customer_emails.csv` is supplied.
- The module needs MongoDB and Redis to run; ps_banks only needs the HTTP API.
