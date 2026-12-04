"""Ask Aurus chatbot: the console widget talks to the same pipeline WhatsApp uses."""
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..services import chatbot

router = APIRouter(prefix="/chat", tags=["chat"])


class ChatRequest(BaseModel):
    message: str = Field(..., max_length=4000)
    session_id: str = Field("web", max_length=120)
    role: Literal["customer", "staff"] = "staff"
    lang: Optional[str] = None


class ResetRequest(BaseModel):
    session_id: str = Field("web", max_length=120)


@router.post("")
def chat(body: ChatRequest) -> dict:
    if not body.message.strip():
        raise HTTPException(400, "Type a question.")
    return chatbot.respond(body.message, f"web:{body.session_id}", body.role, body.lang)


@router.post("/reset")
def reset(body: ResetRequest) -> dict:
    chatbot.reset_session(f"web:{body.session_id}")
    return {"ok": True}


@router.get("/status")
def status() -> dict:
    return chatbot.status()
