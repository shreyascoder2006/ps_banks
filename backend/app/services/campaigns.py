"""Run-a-campaign hand-off to the Email Sequencing module (email_seq/).

Wherever the console shows customers grouped together (an RFM segment, a
churn-risk tier, a branch, a search result), the UI offers "Run campaign".
That calls into this module, which

  1. resolves the *same* group the user is looking at into a customer list
     (``resolve_audience``) - the filters mirror /customers and /segments,
  2. gives every customer an email address (``email_book``) - see below,
  3. creates an Import List in the sequencing module through its REST API
     (``launch``) and returns the URL of its UI, with the list attached,
     for the browser to be redirected to.

Email addresses
---------------
The bank-churn dataset has NO email column, and this project does not invent
real-looking contact data. A customer's address is, in order of preference:

  1. ``backend/data/customer_emails.csv`` (columns ``CustomerId,Email``), or
  2. an ``Email`` column in ``churn_data.csv``, or
  3. a deterministic placeholder ``customer-<id>@ps-banks.invalid``.

``.invalid`` is reserved by RFC 2606 and can never resolve, so a placeholder
can never reach a real person. Every response reports ``emailSource`` so the
UI can say plainly when addresses are placeholders (documented in
backend/LIMITATIONS.md like the other proxy fields).
"""
import re
from functools import lru_cache
from typing import Dict, List, Optional
from urllib.parse import quote
import base64
from concurrent.futures import ThreadPoolExecutor
import json

import pandas as pd
import requests

from ..config import (
    CAMPAIGN_EMAIL_DOMAIN,
    CUSTOMER_EMAILS_PATH,
    SEQ_API_URL,
    SEQ_APP_URL,
    SEQ_LOGIN_EMAIL,
    SEQ_LOGIN_PASSWORD,
    SEQ_TIMEOUT_SECONDS,
)
from ..data.loader import BRANCHES, load_customers
from .churn import score_all_customers
from .segmentation import SEGMENT_OFFERS, compute_segments

RISK_LEVELS = ("critical", "high", "medium", "low")
RFM_SEGMENTS = tuple(SEGMENT_OFFERS.keys())
# Salary-based wealth tier from data/loader.py (shown on Pulse, used by Outreach's "Retention by segment")
WEALTH_SEGMENTS = ("retail", "mass_affluent", "hni")
_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

# (CSV header shown in the sequencing UI, system field / merge-tag key, built-in?)
# Only personalisation-relevant fields are sent. Churn score/level, balance and
# the internal recommended action are deliberately NOT exported: they would
# show up as merge tags in the email editor and have no business in an email.
# The bank dataset has surnames only. The surname also fills first_name, because the sequence
# editor's templates greet with {{first_name}} ("Hello Walton,"), which would otherwise be blank.
FIELDS = [
    ("Email", "email", True),
    ("First Name", "first_name", True),
    ("Last Name", "last_name", True),
    ("Customer ID", "customer_id", False),
    ("Account No", "account_no", False),
    ("Branch", "branch", False),
    ("Segment", "segment", False),
    ("Offer Type", "offer_type", False),
    ("Offer Message", "offer_message", False),
    ("Loyalty Tokens", "loyalty_tokens", False),
    ("Source Audience", "source_audience", False),
]


class CampaignError(Exception):
    """A problem the caller should see (bad filter, empty audience, ...)."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


class SeqUnavailable(CampaignError):
    def __init__(self, message: str):
        super().__init__(message, status_code=502)


# --------------------------------------------------------------------------
# Emails
# --------------------------------------------------------------------------

def _clean_email(value) -> Optional[str]:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    value = str(value).strip().lower()
    return value if _EMAIL_RE.match(value) else None


def placeholder_email(customer_id: int) -> str:
    return f"customer-{int(customer_id)}@{CAMPAIGN_EMAIL_DOMAIN}"


@lru_cache(maxsize=1)
def email_book() -> Dict[int, str]:
    """CustomerId -> real email address, for the customers that have one."""
    book: Dict[int, str] = {}
    if CUSTOMER_EMAILS_PATH.exists():
        df = pd.read_csv(CUSTOMER_EMAILS_PATH)
        cols = {c.strip().lower(): c for c in df.columns}
        if "customerid" not in cols or "email" not in cols:
            raise CampaignError(
                f"{CUSTOMER_EMAILS_PATH.name} must have the columns CustomerId and Email", 500
            )
        for cid, em in zip(df[cols["customerid"]], df[cols["email"]]):
            em = _clean_email(em)
            if em and pd.notna(cid):
                book[int(cid)] = em
    customers = load_customers()
    if "Email" in customers.columns:
        for cid, em in zip(customers["CustomerId"], customers["Email"]):
            em = _clean_email(em)
            if em:
                book.setdefault(int(cid), em)
    return book


def email_source(customer_ids) -> str:
    """'dataset' (all real), 'mixed', or 'placeholder' (none real)."""
    book = email_book()
    ids = [int(c) for c in customer_ids]
    real = sum(1 for c in ids if c in book)
    if ids and real == len(ids):
        return "dataset"
    return "mixed" if real else "placeholder"


# --------------------------------------------------------------------------
# Audience
# --------------------------------------------------------------------------

def describe(spec: dict) -> str:
    """Human label for a group, e.g. 'At-Risk segment · critical/high risk'."""
    if spec.get("label"):
        return str(spec["label"]).strip()[:120]
    parts: List[str] = []
    if spec.get("rfm_segment"):
        parts.append(f"{spec['rfm_segment']} segment")
    if spec.get("risk_levels"):
        parts.append("/".join(spec["risk_levels"]) + " risk")
    if spec.get("wealth_segment"):
        parts.append(f"{spec['wealth_segment'].replace('_', ' ')} customers")
    if spec.get("branch"):
        parts.append(spec["branch"])
    if spec.get("q"):
        parts.append(f"search “{spec['q']}”")
    return " · ".join(parts) or "All customers"


def resolve_audience(spec: dict) -> pd.DataFrame:
    """The customers matching ``spec``, highest churn risk first.

    spec keys (all optional, combined with AND): rfm_segment, risk_levels,
    wealth_segment, branch, q. They mean exactly what they mean on the Segments / Pulse pages.

    Note the two frames both carry a ``segment`` (RFM vs. wealth tier) and a
    ``branch`` column; only the RFM columns are taken from compute_segments()
    and renamed, so the merge cannot suffix-collide.
    """
    rfm = spec.get("rfm_segment")
    if rfm and rfm not in RFM_SEGMENTS:
        raise CampaignError(f"Unknown segment '{rfm}'. Expected one of: {', '.join(RFM_SEGMENTS)}")
    levels = spec.get("risk_levels") or []
    bad = [l for l in levels if l not in RISK_LEVELS]
    if bad:
        raise CampaignError(f"Unknown risk level(s) {bad}. Expected: {', '.join(RISK_LEVELS)}")
    wealth = spec.get("wealth_segment")
    if wealth and wealth not in WEALTH_SEGMENTS:
        raise CampaignError(f"Unknown wealth segment '{wealth}'. Expected one of: {', '.join(WEALTH_SEGMENTS)}")
    branch = spec.get("branch")
    if branch and branch not in BRANCHES:
        raise CampaignError(f"Unknown branch '{branch}'")

    seg = compute_segments()[["CustomerId", "segment", "offer_type", "offer_message", "loyalty_tokens"]]
    seg = seg.rename(columns={"segment": "rfm_segment"})
    df = score_all_customers().merge(seg, on="CustomerId", how="left", validate="one_to_one")

    if rfm:
        df = df[df["rfm_segment"] == rfm]
    if levels:
        df = df[df["churn_risk_level"].isin(levels)]
    if wealth:
        df = df[df["segment"] == wealth]  # scored frame's `segment` is the wealth tier
    if branch:
        df = df[df["branch"] == branch]
    q = (spec.get("q") or "").strip().lower()
    if q:
        df = df[
            df["Surname"].str.lower().str.contains(q, na=False, regex=False)
            | df["account_no"].str.lower().str.contains(q, na=False, regex=False)
            | df["CustomerId"].astype(str).str.contains(q, na=False, regex=False)
        ]
    return df.sort_values("churn_risk_score", ascending=False)


def preview(spec: dict) -> dict:
    df = resolve_audience(spec)
    book = email_book()
    sample = [
        {
            "customerId": int(r.CustomerId),
            "surname": r.Surname,
            "email": book.get(int(r.CustomerId)) or placeholder_email(r.CustomerId),
            "segment": r.rfm_segment,
            "branch": r.branch,
        }
        for r in df.head(5).itertuples()
    ]
    return {
        "label": describe(spec),
        "count": int(len(df)),
        "emailSource": email_source(df["CustomerId"]),
        "emailDomain": CAMPAIGN_EMAIL_DOMAIN,
        "sample": sample,
    }


def build_rows(df: pd.DataFrame, label: str) -> List[Dict[str, str]]:
    book = email_book()
    rows: List[Dict[str, str]] = []
    for r in df.itertuples():
        cid = int(r.CustomerId)
        values = {
            "email": book.get(cid) or placeholder_email(cid),
            "first_name": r.Surname,
            "last_name": r.Surname,
            "customer_id": cid,
            "account_no": r.account_no,
            "branch": r.branch,
            "segment": r.rfm_segment,
            "offer_type": r.offer_type,
            "offer_message": r.offer_message,
            "loyalty_tokens": int(r.loyalty_tokens),
            "source_audience": label,
        }
        rows.append({header: str(values[key]) for header, key, _ in FIELDS})
    return rows


def build_mappings() -> List[Dict[str, object]]:
    return [
        {"csv_column": header, "system_field": key, "merge_tag": "{{%s}}" % key, "is_system": builtin}
        for header, key, builtin in FIELDS
    ]


# --------------------------------------------------------------------------
# Email Sequencing API client
# --------------------------------------------------------------------------

def _error_message(resp: requests.Response) -> str:
    try:
        body = resp.json()
    except ValueError:
        return f"HTTP {resp.status_code}"
    msg = body.get("message") or (body.get("error") or {}).get("message") or f"HTTP {resp.status_code}"
    details = body.get("errors")
    if details:
        msg += " - " + "; ".join(str(d.get("message", d)) if isinstance(d, dict) else str(d) for d in details[:3])
    return msg


def _unreachable(exc: Exception) -> SeqUnavailable:
    return SeqUnavailable(
        f"Can't reach the Email Sequencing module at {SEQ_API_URL} ({type(exc).__name__}). "
        "Start it with `npm run dev` in the email_seq folder (MongoDB and Redis must be running: `docker compose up -d`)."
    )


def seq_login() -> dict:
    """Sign in to the sequencing API. Returns {'token': ..., 'user': {...}}."""
    try:
        resp = requests.post(
            f"{SEQ_API_URL}/auth/login",
            json={"email": SEQ_LOGIN_EMAIL, "password": SEQ_LOGIN_PASSWORD},
            timeout=10,
        )
    except requests.RequestException as exc:
        raise _unreachable(exc)
    if resp.status_code != 200:
        raise SeqUnavailable(f"Email Sequencing login failed: {_error_message(resp)}")
    data = resp.json().get("data") or {}
    if not data.get("token"):
        raise SeqUnavailable("Email Sequencing login returned no token")
    return {"token": data["token"], "user": data.get("user") or {}}


START_COMMANDS = [
    "cd email_seq",
    "docker compose up -d   # MongoDB + Redis",
    "npm run dev            # API :5000 + web app :5174",
]


def _probe(url: str) -> tuple[bool, str | None]:
    try:
        resp = requests.get(url, timeout=3)
        return (resp.status_code < 500), (None if resp.status_code < 500 else f"HTTP {resp.status_code}")
    except requests.RequestException as exc:
        return False, type(exc).__name__


def seq_status() -> dict:
    """Is the sequencing module running? Checks both the API (where the audience
    is created) and the web app (where the browser is sent), in parallel, so the
    UI can say exactly what is missing before the user launches."""
    with ThreadPoolExecutor(max_workers=2) as pool:
        api = pool.submit(_probe, f"{SEQ_API_URL}/health/ping")
        app = pool.submit(_probe, SEQ_APP_URL)
        (api_ok, api_detail), (app_ok, app_detail) = api.result(), app.result()
    return {
        "reachable": api_ok,
        "appReachable": app_ok,
        "ready": api_ok and app_ok,
        "detail": api_detail,
        "appDetail": app_detail,
        "apiUrl": SEQ_API_URL,
        "appUrl": SEQ_APP_URL,
        "startCommands": START_COMMANDS,
    }


def _b64url(obj: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(obj, separators=(",", ":")).encode()).decode().rstrip("=")


def launch(spec: dict) -> dict:
    """Create the import list in the sequencing module and return where to send the browser."""
    df = resolve_audience(spec)
    if df.empty:
        raise CampaignError("No customers match this group, so there is nothing to run a campaign for.")
    label = describe(spec)
    stamp = pd.Timestamp.now().strftime("%Y-%m-%d %H:%M")
    name = f"ps_banks · {label} · {stamp}"[:200]
    rows = build_rows(df, label)

    session = seq_login()
    try:
        resp = requests.post(
            f"{SEQ_API_URL}/imports",
            headers={"Authorization": f"Bearer {session['token']}"},
            json={
                "name": name,
                "filename": "ps_banks_audience.csv",
                "original_headers": [h for h, _, _ in FIELDS],
                "field_mappings": build_mappings(),
                "rows": rows,
            },
            timeout=SEQ_TIMEOUT_SECONDS,
        )
    except requests.RequestException as exc:
        raise _unreachable(exc)
    if resp.status_code not in (200, 201):
        raise CampaignError(f"Email Sequencing rejected the audience: {_error_message(resp)}", 502)

    data = (resp.json().get("data") or {})
    list_id = (data.get("import_list") or {}).get("_id")
    if not list_id:
        raise CampaignError("Email Sequencing did not return an import list id", 502)

    # The token travels in the URL *fragment*, which browsers never send to a server.
    fragment = "&".join(
        f"{k}={quote(str(v), safe='')}"
        for k, v in (
            ("token", session["token"]),
            ("user", _b64url(session["user"])),
            ("list", list_id),
            ("name", name),
            ("count", data.get("valid", len(rows))),
        )
    )
    return {
        "importListId": list_id,
        "name": name,
        "label": label,
        "count": len(rows),
        "valid": data.get("valid"),
        "duplicates": data.get("duplicates"),
        "errors": data.get("errors"),
        "emailSource": email_source(df["CustomerId"]),
        "redirectUrl": f"{SEQ_APP_URL}/ps-banks/handoff#{fragment}",
    }
