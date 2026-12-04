"""WhatsApp channel for the Ask Aurus chatbot.

The Node bridge (whatsapp_bridge/) only moves bytes: it forwards each incoming
WhatsApp message here and sends back whatever text this module returns. All
understanding happens in services/chatbot.py, the same pipeline the console
widget uses. Voice notes and PDFs are first turned into plain text.

Ack-then-defer: answers from rules and the knowledge base are instant and go
back in the HTTP response. When a message needs the local model, the bridge
gets a short acknowledgement immediately and the real answer is pushed later
through the bridge's own send API, so WhatsApp never waits on the model.
"""
from __future__ import annotations

import base64
import io
import logging
import re
import threading
import time
from collections import OrderedDict, deque
from datetime import datetime, timezone
from typing import Optional

import requests

from ..config import WHATSAPP_BRIDGE_TOKEN, WHATSAPP_BRIDGE_URL, WHATSAPP_STAFF_NUMBERS
from . import chatbot, events

log = logging.getLogger("whatsapp")

MAX_LOG = 200
_log: deque = deque(maxlen=MAX_LOG)
_seen: "OrderedDict[str, float]" = OrderedDict()
_lock = threading.Lock()

ACK = {
    "en-IN": "Got it, looking that up for you...",
    "hi-IN": "समझ गया, आपके लिए जानकारी देख रहा हूँ...",
    "mr-IN": "समजले, तुमच्यासाठी माहिती पाहत आहे...",
}
UNSUPPORTED = ("I can read text messages, voice notes and PDF documents. "
               "Please type your question or send it as a voice note.")


def digits(number: str) -> str:
    return re.sub(r"\D", "", number or "")


def masked(number: str) -> str:
    d = digits(number)
    return f"+{d[:2]} ••••• {d[-4:]}" if len(d) >= 8 else "unknown"


def role_for(number: str) -> str:
    d = digits(number)
    return "staff" if d and any(d.endswith(s) or s.endswith(d) for s in WHATSAPP_STAFF_NUMBERS) else "customer"


def seen_before(message_id: Optional[str]) -> bool:
    """WhatsApp can deliver the same message twice after a reconnect; answer it once."""
    if not message_id:
        return False
    with _lock:
        if message_id in _seen:
            return True
        _seen[message_id] = time.time()
        while len(_seen) > 2000:
            _seen.popitem(last=False)
    return False


# --- formatting --------------------------------------------------------------------


def to_whatsapp(result: dict) -> str:
    """WhatsApp shows *bold* and _italic_; strip other markdown and add the source line."""
    text = result.get("reply") or ""
    text = re.sub(r"\*\*(.+?)\*\*", r"*\1*", text)
    text = re.sub(r"^#{1,6}\s*", "", text, flags=re.M)
    footer = None
    if result.get("kind") == "ai-general":
        model = result.get("model") or result.get("provider") or "AI"
        footer = f"_AI-generated general information ({model}). Confirm rates and charges with the bank._"
    elif result.get("kind") == "calculator":
        footer = "_Calculated by Aurus with the standard formula; the bank's own figure may differ slightly._"
    elif result.get("citation"):
        footer = f"_Source: {result['citation']}_"
    if result.get("note") and result.get("kind") != "ai-general":
        footer = f"{footer}\n_{result['note']}_" if footer else f"_{result['note']}_"
    return f"{text}\n\n{footer}" if footer else text


# --- turning media into text ----------------------------------------------------------


def media_to_text(media: dict, caption: str = "", lang_hint: str = "auto") -> tuple[Optional[str], Optional[str]]:
    """Returns (text, error). Voice notes are transcribed; PDFs are read; images are declined."""
    kind = (media.get("kind") or "").lower()
    try:
        data = base64.b64decode(media.get("data") or "", validate=False)
    except Exception:
        return None, "The attachment could not be read."
    if kind == "audio":
        from . import stt

        try:
            res = stt.transcribe(data, media.get("mime") or "audio/ogg", media.get("filename") or "voice.ogg", lang_hint)
        except stt.STTError as exc:
            return None, f"I couldn't hear that voice note: {exc.message} Please try again or type it."
        except Exception as exc:
            log.warning("voice note transcription failed: %s", exc)
            return None, "I couldn't transcribe that voice note. Please type your question."
        text = (res.get("text") or "").strip()
        return (text, None) if text else (None, "That voice note was silent. Please try again.")
    if kind == "document" and ((media.get("mime") or "").endswith("pdf") or (media.get("filename") or "").lower().endswith(".pdf")):
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            text = " ".join((p.extract_text() or "") for p in reader.pages[:10])
        except Exception:
            return None, "I couldn't open that PDF. Please send a text-based PDF or type your question."
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            return None, "That PDF has no readable text (it may be a scan). Please type your question."
        question = caption.strip() or "Explain this document in simple words and tell me what I need to do."
        return f"{question}\n\nDocument text:\n{text[:2500]}", None
    return None, UNSUPPORTED


# --- the conversation log the console shows --------------------------------------------


def record(direction: str, number: str, text: str, **extra) -> dict:
    entry = {"at": datetime.now(timezone.utc).isoformat(), "direction": direction, "from": masked(number),
             "chat": digits(number)[-4:], "text": text[:1500], **extra}
    with _lock:
        _log.append(entry)
    return entry


def recent(limit: int = 50) -> list[dict]:
    with _lock:
        return list(_log)[-limit:]


# --- bridge calls -------------------------------------------------------------------------


def _bridge_headers() -> dict:
    return {"X-Bridge-Token": WHATSAPP_BRIDGE_TOKEN} if WHATSAPP_BRIDGE_TOKEN else {}


def send(to: str, text: str) -> bool:
    try:
        resp = requests.post(f"{WHATSAPP_BRIDGE_URL}/send", json={"to": to, "text": text}, headers=_bridge_headers(), timeout=20)
        resp.raise_for_status()
        return True
    except Exception as exc:
        log.warning("bridge send failed: %s", exc)
        return False


def bridge_status() -> dict:
    try:
        resp = requests.get(f"{WHATSAPP_BRIDGE_URL}/health", headers=_bridge_headers(), timeout=2)
        resp.raise_for_status()
        return {"reachable": True, **resp.json()}
    except Exception as exc:
        return {"reachable": False, "connected": False, "error": f"{type(exc).__name__}"}


class BridgeError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status, self.message = status, message


def request_pairing_code(phone: str) -> dict:
    """{"code": "ABCD-EFGH"} or {"linked": True}; BridgeError with a readable message otherwise."""
    try:
        resp = requests.post(f"{WHATSAPP_BRIDGE_URL}/pair", json={"phone": digits(phone)}, headers=_bridge_headers(), timeout=40)
    except requests.RequestException:
        raise BridgeError(502, "The WhatsApp bridge isn't running. Start it with: cd whatsapp_bridge && npm start")
    if resp.status_code == 409:
        return {"linked": True}
    if resp.status_code == 401:
        raise BridgeError(502, "The bridge rejected the token: WHATSAPP_BRIDGE_TOKEN in backend/.env must equal BRIDGE_TOKEN in whatsapp_bridge/.env.")
    if not resp.ok:
        try:
            detail = resp.json().get("error") or resp.text
        except ValueError:
            detail = resp.text
        raise BridgeError(502, f"The bridge could not get a code: {detail}")
    return resp.json()


def login_qr() -> dict:
    """The bridge's current login QR as SVG, for linking by scanning: {"svg": str|None}."""
    try:
        resp = requests.get(f"{WHATSAPP_BRIDGE_URL}/qr", headers=_bridge_headers(), timeout=5)
        resp.raise_for_status()
        svg = resp.json().get("svg")
    except (requests.RequestException, ValueError):
        return {"svg": None}
    return {"svg": svg if isinstance(svg, str) and svg.lstrip().startswith("<svg") else None}


# --- the one entry point -----------------------------------------------------------------


def handle_incoming(number: str, text: str = "", media: Optional[dict] = None, name: str = "",
                    defer: bool = True) -> dict:
    """Returns {"reply", "deferred", "role", "kind"}; when deferred, run `finish` afterwards."""
    role = role_for(number)
    session = f"wa:{digits(number)}"
    inbound = text or ""
    if media:
        converted, error = media_to_text(media, caption=text)
        record("in", number, inbound or f"[{media.get('kind', 'attachment')}]", name=name, role=role,
               media=media.get("kind"), transcript=converted if media.get("kind") == "audio" else None)
        if error:
            record("out", number, error, kind="media-error")
            return {"reply": error, "deferred": False, "role": role, "kind": "media-error"}
        inbound = converted
    else:
        record("in", number, inbound, name=name, role=role)
    events.publish("whatsapp_message", f"WhatsApp {role} message from {masked(number)}", ref={"channel": "whatsapp"})

    if defer and chatbot.needs_model(inbound, session, role):
        lang = chatbot.detect_lang(inbound, "en-IN")
        ack = ACK.get(lang, ACK["en-IN"])
        record("out", number, ack, kind="ack")
        return {"reply": ack, "deferred": True, "role": role, "kind": "ack", "_text": inbound, "_session": session}
    result = chatbot.respond(inbound, session, role)
    reply = to_whatsapp(result)
    record("out", number, reply, kind=result["kind"], provider=result.get("provider"))
    return {"reply": reply, "deferred": False, "role": role, "kind": result["kind"]}


def finish_deferred(number: str, text: str, session: str, role: str) -> None:
    """Background half of ack-then-defer: answer with the model, push through the bridge."""
    try:
        result = chatbot.respond(text, session, role)
        reply = to_whatsapp(result)
    except Exception as exc:  # never leave the customer hanging
        log.exception("deferred answer failed: %s", exc)
        reply, result = "Sorry, I couldn't answer that just now. Please try again in a minute.", {"kind": "error"}
    sent = send(number, reply)
    record("out", number, reply, kind=result.get("kind"), provider=result.get("provider"), delivered=sent)
