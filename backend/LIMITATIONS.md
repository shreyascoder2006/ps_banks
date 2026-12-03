# Limitations & data provenance

This backend merges two hackathon/IPD projects (Aurus-IPD and
Outliers-SPIT-ReDact) into one banking platform. In the spirit of not
silently fabricating data, this file tags every non-obvious signal as
**real**, **derived/proxy**, or **placeholder**.

## Real (taken directly from source data / live computation)
- `CreditScore`, `Geography`, `Gender`, `Age`, `Tenure`, `Balance`,
  `Num Of Products`, `Has Credit Card`, `Is Active Member`,
  `Estimated Salary`, `Churn` — all straight from `data/churn_data.csv`
  (the public Kaggle bank-churn dataset, same file the original Aurus
  frontend used).
- Churn risk score/level — a real `RandomForestClassifier` trained on the
  `Churn` label in that dataset (see `app/services/churn.py`), evaluated
  on a real held-out test split (AUC/accuracy reported by `/customers/model/metrics`).
- RFM segment quantiles, offer economics, loyalty-token formula — ported
  as-is from the original Outliers `crm/rfm.py` / `crm/offers.py`.
- Product-uptake trend — computed from real product-holding data
  (tenure-cohort comparison), not synthetic.
- Complaint narratives — real CFPB (US) public consumer-complaint text,
  fetched live from the CFPB API.
- Blockchain audit trail — a genuine Solidity contract (`blockchain/AuditTrail.sol`)
  deployable to a local Ganache instance via Web3.py; SHA-256 hashing is real.

- Outreach channel selection — transparent rules over real fields
  (segment, balance, activity flag, risk level, open complaints); every
  recommendation returns the reasons it fired.
- Outcome feedback loop — recorded outreach outcomes (`retained` /
  `churned`) override the historical `Churn` label for that customer and
  are up-weighted (x3) on retrain; `complaint_count` and `outreach_count`
  from the operational DB are model features. The loop is real and
  mechanically complete, but with demo-scale outcome volume it will only
  move individual customers' scores, not the headline AUC — the API
  reports `feedback_rows_used` honestly.

## Derived / proxy (deterministic stand-ins for data the dataset lacks)
- `last_active_days_proxy`, `monthly_txn_count_proxy` — the churn dataset
  has no transaction timestamps, so "recency" and "frequency" for RFM are
  deterministically derived from `Is Active Member` / `Num Of Products` via
  a stable hash of `CustomerId` (same customer always gets the same proxy
  value; not re-randomized per request, unlike the original Aurus frontend
  which used `Math.random()` on every load).
- `joined_year` / customer-growth forecast — derived from `Tenure` (a
  coarse, yearly figure), fit with a simple linear trend. This is
  explicitly **not** the Prophet/ARIMA/XGBoost stack from the original
  Outliers project, because that required daily transaction data this
  dataset doesn't have. Labelled "illustrative" in the API response.
- Complaint customer names/account numbers — real CFPB complaint *text*,
  relabelled with generic Indian names/account numbers for the demo
  (same substitution approach the original Aurus frontend used).

## Placeholder / fallback (used only when a live signal is unavailable)
- Market Sentiment Index components (`app/services/market_sentiment.py`)
  each carry a `source: "live"` or `source: "fallback"` tag. Fallback
  values are used when `pytrends`/`yfinance`/`vaderSentiment` aren't
  installed, rate-limit, or fail — the frontend must never present a
  fallback number as if it were live.
- News-sentiment leg uses a fixed set of canned banking headlines (no news
  API key configured) — clearly not real-time news.
- AI complaint analysis / draft response / policy assistant answers
  degrade to a rule-based fallback (tagged `source: "fallback-no-groq-key"`)
  when `GROQ_API_KEY` isn't set in `backend/.env`.
- The demo blockchain audit endpoints return `status: "not_configured"`
  rather than pretending to write to chain when Ganache/the contract
  aren't set up — see `backend/blockchain/deploy.py`. When configured
  (`GANACHE_PRIVATE_KEY`/`AUDIT_CONTRACT_ADDRESS` set), writes are real
  on-chain transactions against a local Ganache instance; a reverted
  transaction (e.g. insufficient gas) is reported as `status: "failed"`
  with the tx hash, never silently reported as `"stored"`.

- Live demo mode (`POST /simulation/start`) writes real rows through the
  same services as manual actions, but every row it creates is labelled
  (`CustomerSignal.source="simulator"`, outcome notes say "simulated").
  It is off by default and must be started explicitly.
- Voice input (Frontline Assist, Policy Help): the browser's Web Speech API is
  tried first. It needs Google's speech service and fails silently in Brave,
  Electron/IDE webviews and on networks that block it, so the microphone is also
  recorded and, when the browser returns no words, the clip is transcribed by
  `POST /assistant/transcribe`: Groq Whisper or Gemini when a key is set (the audio
  then leaves the server), otherwise an offline Whisper model on the server CPU
  (`STT_LOCAL_MODEL`, default `base`; downloaded once, ~140 MB, on first use).
  The offline `base` model is accurate for English but noticeably weaker for
  Indian languages; set `GROQ_API_KEY` or use `STT_LOCAL_MODEL=small` for better
  Hindi/Marathi/Tamil. If the microphone delivers pure digital silence (muted,
  blocked for desktop apps in Windows privacy settings, a virtual or
  disconnected default device, or held by the browser's speech service), the
  browser releases its speech service, tries the other microphones, then reopens
  the same microphone with voice processing, in stereo and as the Windows
  "communications" device (some DSP laptop microphone arrays only work one way),
  and uses (and remembers) the first that delivers sound; the microphone can also
  be chosen by hand in the voice panel. When nothing delivers sound, the recording
  is still checked by the server before the microphone is reported silent, and the
  panel lists what to check (mute key, system input volume and test, audio
  enhancements, laptop audio apps, other apps using the microphone, privacy
  settings). A microphone the system reports as muted (Windows recording-device
  mute, usually set by the laptop's mic-mute key) cannot be unmuted from a web
  page: the panel says how to unmute it (mute key, or mmsys.cpl › Recording ›
  Levels) and waits up to 45 s, resuming by itself as soon as it is unmuted.
  Embedded Electron/IDE browsers often get no microphone audio at all: use
  Chrome or Edge.
  Silence, a muted mic, a denied permission and "no words found" are reported as
  such, never turned into invented text. Text-to-speech
  depends on the voices installed in the OS/browser. Typed input always works. Translation,
  translated process guides and the bilingual summary need `GROQ_API_KEY`;
  without it they return the original text tagged `fallback-no-groq-key`.
- Suggested answers on Language Support (`POST /assistant/answer`): a customer's
  question is matched by keyword to the built-in branch procedures (KYC, account
  opening, loans, lost card, unauthorized transaction). With an LLM key the answer
  is written from that procedure plus the RBI documents and translated into the
  customer's language; without one (or when the AI call fails), the procedure is
  answered from customer-facing versions written out in English, Hindi and
  Marathi (`app/services/customer_guides.py`, same steps and numbers as the staff
  guides, tagged "Branch procedure"). Other languages need the key to be
  translated, and any other question gets a "no answer" note instead of an
  invented reply. Policy Help answers the same procedure questions offline, in the
  language they were asked in. Answers are suggestions for staff and are not added
  to the bilingual summary. Browsers rarely ship a Marathi voice, so Marathi is
  read aloud with a Hindi voice (same script) when no Marathi voice is installed.
- Explainability bars are single-feature perturbation through the trained
  model, explicitly not SHAP values.

- Run campaign / Email Sequencing: the customer dataset contains no e-mail
  addresses. Unless `backend/data/customer_emails.csv` (or an `Email` column in
  `churn_data.csv`) is supplied, audiences are exported with placeholder
  addresses `customer-<id>@ps-banks.invalid` (reserved TLD, cannot receive mail);
  the API reports this as `emailSource: "placeholder"` and the UI warns before
  launching. No campaign can reach a real customer until real addresses exist.

## Caching and data freshness
Page switches are fast because expensive results are cached; every cache has
a bounded age and is cleared by the actions that change its data:
- Churn scores and RFM segments: scoring is cached for 30s and, once stale, the
  old result is served while one background thread refreshes it. Anything that
  changes a customer's inputs (outreach, complaints, simulated activity,
  retraining) clears it immediately, so the next request already reflects it.
  Segments depend only on the static customer file and are computed once.
- Market Indicators (Google Trends + bank stock prices): up to 5 minutes old,
  refreshed in the background; each component is still tagged live/fallback.
- Complaint "root-cause narrative": the rule-based text is returned instantly and
  replaced by the LLM text (when a key is configured) as soon as it's ready.
- The browser keeps successful GET responses for 25s and drops them all after any
  change made in the console or any live event, so a tab never shows data older
  than your own last action.

## Known simplifications vs. the two original projects
- No Prophet/ARIMA/XGBoost model selection (see above).
- No heatmap or "competitive index" stock-ticker sector breakdown beyond
  the sentiment index above.
- There is no authentication or per-user identity (login was removed); all
  actions are attributed to a single fixed actor. Not suitable for production.
