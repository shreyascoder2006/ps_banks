import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

# There is no login: every request is served as this single actor. It is only
# used to label who performed an action in complaint history / outreach logs.
DEFAULT_ACTOR = os.getenv("DEFAULT_ACTOR", "agent")

CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")

# Server-side speech-to-text fallback for the voice buttons (services/stt.py).
# With no cloud key, an offline faster-whisper model transcribes on the CPU:
# "tiny" (~75 MB, fastest), "base" (~140 MB, much better for Indian languages), "small" (~460 MB).
STT_LOCAL_MODEL = os.getenv("STT_LOCAL_MODEL", "base")
STT_LOCAL_ENABLED = os.getenv("STT_LOCAL_ENABLED", "true").strip().lower() not in {"0", "false", "no", "off"}

GANACHE_RPC_URL = os.getenv("GANACHE_RPC_URL", "http://127.0.0.1:7545")
GANACHE_PRIVATE_KEY = os.getenv("GANACHE_PRIVATE_KEY", "")
AUDIT_CONTRACT_ADDRESS = os.getenv("AUDIT_CONTRACT_ADDRESS", "")
AUDIT_CONTRACT_ABI_PATH = os.getenv("AUDIT_CONTRACT_ABI_PATH", "blockchain/AuditTrail.abi.json")

# --- Email Sequencing module (email_seq/) -------------------------------
# "Run campaign" pushes a customer group into the sequencing module's API as
# an Import List, then sends the browser to its UI. Server-side only.
SEQ_API_URL = os.getenv("SEQ_API_URL", "http://localhost:5000/api").rstrip("/")
SEQ_APP_URL = os.getenv("SEQ_APP_URL", "http://localhost:5174").rstrip("/")
SEQ_LOGIN_EMAIL = os.getenv("SEQ_LOGIN_EMAIL", "ps_banks@localhost")
SEQ_LOGIN_PASSWORD = os.getenv("SEQ_LOGIN_PASSWORD", "")
SEQ_TIMEOUT_SECONDS = float(os.getenv("SEQ_TIMEOUT_SECONDS", "120"))
# The churn dataset has no email addresses. Customers without a real one get
# a clearly fake, undeliverable address on this reserved ".invalid" domain.
CAMPAIGN_EMAIL_DOMAIN = os.getenv("CAMPAIGN_EMAIL_DOMAIN", "ps-banks.invalid")
CUSTOMER_EMAILS_PATH = BASE_DIR / "data" / "customer_emails.csv"

DATA_DIR = BASE_DIR / "data"
CHURN_DATA_PATH = DATA_DIR / "churn_data.csv"
BANKCHURNERS_DATA_PATH = DATA_DIR / "BankChurners.csv"
DOCS_DIR = DATA_DIR / "docs"
MODEL_DIR = BASE_DIR / "app" / "_artifacts"
MODEL_DIR.mkdir(parents=True, exist_ok=True)
