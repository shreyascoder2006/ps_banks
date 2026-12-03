# Aurus

Aurus is a banking workspace for customer retention and complaints. It combines two hackathon/IPD projects:

- **Aurus-IPD** (banking-themed churn dashboard, complaint inbox, RBI policy
  assistant) — contributed the domain framing and UI concept, but had no
  real backend (client-side CSV parsing, API keys shipped to the browser).
- **Outliers-SPIT-ReDact / ChainForecast** (CRM/sales forecasting platform
  with FastAPI, RFM segmentation, blockchain audit trail) — contributed the
  real backend architecture, but was generic e-commerce/CRM, not banking.

This repo keeps Outliers' FastAPI backend as the single source of truth and
Outliers' React shell as the frontend, with the original Aurus-IPD banking features
(churn risk, complaints, RBI policy assistant) rebuilt on top of it as real
endpoints instead of client-side mocks — and fixes the security issues found
in both originals along the way (hardcoded API keys, unsigned fake "JWT",
open CORS, private keys in query strings).

## What changed from the originals

| Area | Before | Now |
|---|---|---|
| Churn risk | Hand-rolled `if` scoring in the browser (Aurus-IPD) | Real `RandomForestClassifier` trained on the same dataset, served via API |
| Segmentation | Generic e-commerce RFM on retail transactions (Outliers) | RFM adapted to banking signals (balance, activity, product depth) |
| Trend Analysis | 90 days of fabricated random-walk data (Outliers) | Real product-adoption trend from tenure cohorts |
| Competitive Index | Generic retail/stock index (Outliers) | Banking market-sentiment index (bank stocks, banking search terms) |
| Complaints | CFPB data faked as Indian names, fetched from the browser (Aurus-IPD) | Same relabeling approach, fetched server-side |
| Policy Assistant | RBI PDFs parsed in-browser with a client-side Groq key (Aurus-IPD) | Parsed server-side, Groq key never leaves the backend |
| Blockchain | Forecast-only contract, private key in a GET query string (Outliers) | Generic audit-trail contract, signer config is server-side only |
| Auth | No backend at all / unsigned base64 "token" | None - login was removed; the console and API are open (see Security notes) |

See [`backend/LIMITATIONS.md`](backend/LIMITATIONS.md) for a full
real/derived/placeholder data-provenance breakdown — nothing here silently
pretends synthetic or fallback data is live.

## Structure

```
ps_banks/
  backend/    FastAPI app (see backend/app/), real trained churn model,
              RFM segmentation, forecast, product trends, market sentiment,
              complaints, policy+CRM assistant, demo blockchain audit trail
  frontend/   React + Vite + Tailwind console, Chart.js visualizations
  email_seq/  Email Sequencing module (Express + MongoDB + Redis/BullMQ backend,
              React frontend) - vendored from shreyascoder2006/Email_Seq; the
              console's "Run campaign" buttons hand customer groups to it
```

## Running locally

### Backend

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate      # or source .venv/bin/activate on macOS/Linux
pip install -r requirements.txt
cp .env.example .env        # fill in GROQ_API_KEY etc. to enable full AI features
uvicorn app.main:app --reload --port 8000
```

There is no login: the console opens straight to the Overview.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173.

### Demo blockchain (optional)

```bash
npm install -g ganache
ganache
# in another terminal:
cd backend
pip install py-solc-x
export GANACHE_PRIVATE_KEY="0x..."   # a Ganache dev account's private key
python blockchain/deploy.py
# copy the printed AUDIT_CONTRACT_ADDRESS / AUDIT_CONTRACT_ABI_PATH into backend/.env
```

Without Ganache configured, the audit-trail endpoints respond with
`status: "not_configured"` rather than pretending to write to chain.

## Email Sequencing module ("Run campaign")

Anywhere the console shows a group of customers - a segment, a risk tier, a
filtered Pulse list, a wealth tier - there is a **Run campaign** button. It
shows the exact size of the group, a sample and whether the e-mail addresses
are real, then sends the group to the Email Sequencing module as an Import
List and redirects the browser there. The module opens on **Sequences** with the
audience ready: "Create campaign" opens the new-sequence form, and on the
Recipients step one click ("Enroll N customers") enrolls the whole group.

| Where | Group sent |
|---|---|
| Segments - "highest-risk members" | the selected RFM segment (e.g. At-Risk) |
| Segments - Campaign estimate | the selected segment's critical/high-risk customers |
| Overview - Customers to review | every critical-risk customer (not just the 5 shown) |
| Overview - Risk distribution | one button per risk tier |
| Pulse (list and Retention Analytics) | whatever the risk-level / branch / search filters match, or one risk tier |
| Outreach - Retention by segment | the wealth tier of that row (retail / mass affluent / HNI) |

Merge tags available in the sequence editor for these contacts:
`{{last_name}} {{customer_id}} {{account_no}} {{branch}} {{segment}}
{{offer_type}} {{offer_message}} {{loyalty_tokens}} {{source_audience}}`.
Churn score/level, balances and the recommended action are deliberately **not**
exported - nothing the customer should not see in an e-mail leaves the console.

### Running it

The module is a separate app with its own services. It needs **MongoDB** and
**Redis**, plus your SMTP credentials to actually send.

```bash
# 1. MongoDB + Redis (any way you like), e.g.
docker run -d -p 27017:27017 mongo
docker run -d -p 6379:6379 redis

# 2. the module's API (port 5000) and UI (port 5174)
cd email_seq
npm install
cp backend/.env.example backend/.env     # set JWT_SECRET, ENCRYPTION_KEY, SMTP_* ...
cp frontend/.env.example frontend/.env
npm run dev:backend                      # terminal A
npm run dev:frontend                     # terminal B

# 3. ps_banks as usual (ports 8000 and 5173)
```

| Service | Port | Env |
|---|---|---|
| ps_banks API | 8000 | `backend/.env` |
| ps_banks UI | 5173 | `frontend/.env` |
| Email Sequencing API | 5000 | `email_seq/backend/.env` |
| Email Sequencing UI | 5174 | `email_seq/frontend/.env` |

The ps_banks backend finds the module through `SEQ_API_URL` / `SEQ_APP_URL`
(see `backend/.env.example`). If the module is down, the Run-campaign dialog says
so and disables the button instead of failing silently.

**E-mail addresses.** The customer dataset has no e-mail column. To send real
mail, provide `backend/data/customer_emails.csv` (`CustomerId,Email`) or add an
`Email` column to `churn_data.csv`. Without either, customers get placeholder
addresses `customer-<id>@ps-banks.invalid` (a reserved, undeliverable domain), the
dialog warns about it, and nothing can be delivered. See
[`email_seq/PS_BANKS_INTEGRATION.md`](email_seq/PS_BANKS_INTEGRATION.md) for what
was changed in the vendored module.

## Security notes

- **There is no authentication.** Every API endpoint and the `/ws/events`
  WebSocket accept unauthenticated requests, and the former admin-only
  actions (storing audit records, retraining the model) are open to anyone
  who can reach the server. Run it only on localhost or behind your own
  access control (VPN, reverse proxy with auth, etc.) - never expose it to
  the public internet as-is.
- Actions that used to be attributed to the logged-in user (complaint
  status changes, outreach triggers, regulatory exports) are now recorded
  against a single fixed actor, `DEFAULT_ACTOR` (default `agent`).
- `POST /campaigns/launch` signs in to the Email Sequencing module on the
  caller's behalf and returns a session for it. The module's login is itself a
  development mock (any credentials are accepted), so treat both services as
  localhost-only until real authentication is added to them.
- `GROQ_API_KEY` / `GEMINI_API_KEY` are read only by the backend process;
  the frontend never sees them.
- CORS is restricted to `CORS_ORIGINS` in `backend/.env` (defaults to the
  local dev frontend only).
- Blockchain RPC URL / private key / contract address are backend
  configuration only — never accepted as request parameters.
