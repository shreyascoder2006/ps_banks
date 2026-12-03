# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Bank branch staff at Indian banks: relationship managers and front-desk staff. In the course of a branch day they use Aurus to see which customers are likely to leave and why, plan and record follow-ups, work through complaints, look up RBI policy, and answer walk-in customers' questions in English, Hindi or Marathi (voice or text).

Head-office analysis screens (segments, growth forecast, product adoption, market indicators) exist, but they serve the same branch staff; no separate analyst audience has been confirmed.

## Product Purpose

Aurus is a banking workspace for customer retention and complaints. It ranks every customer by churn risk with a trained model, explains each score, suggests who to contact and through which channel, and keeps an audit trail of what was done. Success is a branch keeping customers it would otherwise lose, with staff able to trust and explain every number they act on.

## Positioning

Aurus never presents made-up, derived or fallback data as real, and every risk score comes with the reasons behind it. Each signal is labelled real, derived/proxy or placeholder (see `backend/LIMITATIONS.md`), and answers say where they came from (AI provider, written branch procedure, or a fallback).

## Operating Context

- Used at a branch desk, often while a customer is present (Language Support, Policy Help).
- Workflow: Overview → Customer Retention (risk-ranked list) → Customer 360 → Follow-ups / Run campaign (hands customer groups to the Email Sequencing module in `email_seq/`) → recorded outcomes feed back into the model.
- Complaints inbox and insights; RBI policy assistant; demo blockchain audit trail.
- Runs locally: FastAPI backend (`backend/`), React + Vite + Tailwind frontend (`frontend/`). No login: the console and API are open.

## Capabilities and Constraints

- Churn risk: RandomForestClassifier trained on the public Kaggle bank-churn dataset, evaluated on a held-out split (metrics served by `/customers/model/metrics`).
- RFM-style segmentation adapted to banking signals; some recency/frequency inputs are deterministic proxies and are labelled as such.
- AI features (Policy Help, Language Support answers and translation) need a Groq or Gemini key in `backend/.env`. Without one, built-in branch procedures are still answered in English, Hindi and Marathi from written text, and anything else gets an honest note rather than an invented answer.
- Voice input via the browser (Web Speech API) with an offline server transcription fallback.
- Terminology on screen: Customer Retention, Follow-ups, Customer Segments, Growth Forecast, Product Adoption, Market Indicators, Complaints, Policy Help, Language Support, Audit Trail.

## Brand Commitments

- Product name: **Aurus** (confirmed); "Bank Pulse" was an earlier name and is no longer used. The landing page sets the wordmark and headline in capitals (AURUS).
- Voice: plain, honest, specific; say when something is a fallback or estimate.

## Evidence on Hand

- Data: `backend/data/churn_data.csv` (public Kaggle bank-churn dataset); complaint narratives from the public CFPB API, relabelled for an Indian bank context; RBI documents used by the policy assistant.
- Data-provenance breakdown: `backend/LIMITATIONS.md`.
- Absent, must not be fabricated: real bank customers, deployments at a real bank, testimonials, case studies, pricing, adoption figures.

## Product Principles

1. Never fake it: label real, derived and placeholder data, and say when an answer is a fallback.
2. Every score explains itself: show the reasons next to the number.
3. Built for the branch desk: fast to scan, usable with a customer waiting.
4. Act, then learn: every recommendation leads to an action whose outcome is recorded.

## Accessibility & Inclusion

- Staff and customers may use English, Hindi or Marathi; Devanagari text must render and wrap correctly.
- Keyboard navigation and a skip link already exist; keep them working.
