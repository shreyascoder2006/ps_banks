"""WhatsApp: the bridge posts incoming messages here; the console reads status and the log."""
import hmac
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from pydantic import BaseModel, Field

from ..config import WHATSAPP_BRIDGE_TOKEN, WHATSAPP_STAFF_NUMBERS
from ..services import chatbot, events, whatsapp

router = APIRouter(prefix="/whatsapp", tags=["whatsapp"])

_LOCAL = {"127.0.0.1", "::1", "localhost", "testclient"}


def _check_bridge(request: Request) -> None:
    """Only the bridge may post messages: shared token, or this machine when no token is set."""
    if WHATSAPP_BRIDGE_TOKEN:
        if not hmac.compare_digest(request.headers.get("x-bridge-token", ""), WHATSAPP_BRIDGE_TOKEN):
            raise HTTPException(401, "Bad or missing X-Bridge-Token.")
    elif (request.client.host if request.client else "") not in _LOCAL:
        raise HTTPException(403, "Set WHATSAPP_BRIDGE_TOKEN to accept messages from another machine.")


class Media(BaseModel):
    kind: Literal["audio", "document", "image", "video", "sticker", "other"] = "other"
    mime: str = ""
    filename: str = ""
    data: str = Field("", description="base64")


class Incoming(BaseModel):
    from_: str = Field(..., alias="from", max_length=40)
    name: str = ""
    text: str = Field("", max_length=8000)
    media: Optional[Media] = None
    messageId: Optional[str] = None


class Simulated(BaseModel):
    text: str = Field(..., max_length=4000)
    role: Literal["customer", "staff"] = "customer"
    number: str = "919800000001"


class PairRequest(BaseModel):
    phone: str = Field(..., max_length=20)


@router.post("/incoming")
def incoming(body: Incoming, request: Request, tasks: BackgroundTasks) -> dict:
    _check_bridge(request)
    if whatsapp.seen_before(body.messageId):
        return {"reply": None, "duplicate": True}
    if not body.text.strip() and not body.media:
        return {"reply": None}
    res = whatsapp.handle_incoming(body.from_, body.text, body.media.model_dump() if body.media else None, body.name)
    if res["deferred"]:
        tasks.add_task(whatsapp.finish_deferred, body.from_, res["_text"], res["_session"], res["role"])
    return {"reply": res["reply"], "deferred": res["deferred"], "kind": res["kind"]}


@router.post("/simulate")
def simulate(body: Simulated) -> dict:
    """The console's phone preview: the same pipeline and log as a real WhatsApp chat,
    answered in one response (no bridge needed)."""
    if not body.text.strip():
        raise HTTPException(400, "Type a message.")
    number = f"sim{body.role}{body.number}"
    whatsapp.record("in", number, body.text, role=body.role, simulated=True)
    events.publish("whatsapp_message", f"WhatsApp preview: {body.role} message", ref={"channel": "whatsapp", "simulated": True})
    result = chatbot.respond(body.text, f"wa-sim:{body.role}", body.role)
    reply = whatsapp.to_whatsapp(result)
    whatsapp.record("out", number, reply, kind=result["kind"], provider=result.get("provider"), simulated=True)
    return {"reply": reply, "result": result}


class SimReset(BaseModel):
    role: Literal["customer", "staff"] = "customer"


@router.post("/simulate/reset")
def simulate_reset(body: SimReset) -> dict:
    chatbot.reset_session(f"wa-sim:{body.role}")
    return {"ok": True}


@router.get("/status")
def status() -> dict:
    return {
        "bridge": whatsapp.bridge_status(),
        "staffNumbers": len(WHATSAPP_STAFF_NUMBERS),
        "tokenSet": bool(WHATSAPP_BRIDGE_TOKEN),
        "chatbot": {"provider": chatbot.status()["provider"]},
    }


@router.get("/messages")
def messages(limit: int = 60) -> dict:
    return {"messages": whatsapp.recent(min(max(limit, 1), 200))}


@router.get("/qr")
def login_qr() -> dict:
    """The login QR (SVG) while no number is linked: the fallback when a pairing code is refused."""
    return whatsapp.login_qr()


@router.post("/pair")
def pair(body: PairRequest) -> dict:
    """Ask the bridge for an 8-character pairing code (WhatsApp > Linked devices > Link with phone number)."""
    phone = whatsapp.digits(body.phone)
    if not 10 <= len(phone) <= 15:
        raise HTTPException(400, "Enter the full number with country code, e.g. 919876543210.")
    try:
        return whatsapp.request_pairing_code(phone)
    except whatsapp.BridgeError as exc:
        raise HTTPException(exc.status, exc.message)
