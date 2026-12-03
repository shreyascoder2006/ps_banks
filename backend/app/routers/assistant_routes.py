from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from ..services import stt
from ..services.multilingual import GLOSSARY, LANGUAGES, PROCESS_GUIDES, guide, summarize, translate
from ..services.policy_assistant import answer_customer, answer_query

router = APIRouter(prefix="/assistant", tags=["assistant"])


class Turn(BaseModel):
    role: str
    content: str


class QueryRequest(BaseModel):
    query: str
    history: list[Turn] | None = None
    lang: Optional[str] = None  # language the question was asked in (hint; the script decides first)


class TranslateRequest(BaseModel):
    text: str
    source_lang: str
    target_lang: str
    speaker: str = "customer"


class AnswerRequest(BaseModel):
    question: str
    translated: Optional[str] = None  # the question in the staff language, when already translated
    customer_lang: str = "en-IN"
    staff_lang: str = "en-IN"
    history: list[Turn] | None = None


class SummaryTurn(BaseModel):
    speaker: str
    original: str
    translated: Optional[str] = None
    lang: Optional[str] = None


class SummaryRequest(BaseModel):
    turns: list[SummaryTurn]
    customer_lang: str
    staff_lang: str = "en-IN"


@router.post("/query")
def query(body: QueryRequest):
    history = [t.model_dump() for t in body.history] if body.history else None
    return answer_query(body.query, history, body.lang)


@router.post("/answer")
def post_answer(body: AnswerRequest):
    """Answer a customer's question at the frontline desk, in the staff and customer languages."""
    if not body.question.strip():
        raise HTTPException(status_code=400, detail="Empty question")
    history = [t.model_dump() for t in body.history] if body.history else None
    return answer_customer(body.question.strip(), body.translated, body.customer_lang, body.staff_lang, history)


@router.get("/languages")
def languages():
    return {"languages": [{"code": k, "label": v} for k, v in LANGUAGES.items()], "glossary": GLOSSARY}


@router.post("/translate")
def post_translate(body: TranslateRequest):
    if not body.text.strip():
        raise HTTPException(status_code=400, detail="Empty text")
    return translate(body.text.strip(), body.source_lang, body.target_lang, body.speaker)


@router.get("/guides")
def list_guides():
    return {"guides": [{"id": k, "title": v["title"], "steps": len(v["steps"])} for k, v in PROCESS_GUIDES.items()]}


@router.get("/guides/{guide_id}")
def get_guide(guide_id: str, lang: str = "en-IN"):
    if guide_id not in PROCESS_GUIDES:
        raise HTTPException(status_code=404, detail="Guide not found")
    return guide(guide_id, lang)


@router.post("/summary")
def post_summary(body: SummaryRequest):
    return summarize([t.model_dump() for t in body.turns], body.customer_lang, body.staff_lang)


@router.post("/transcribe")
def post_transcribe(file: UploadFile = File(...), lang: str = Form("en-IN")):
    """Speech-to-text fallback for the voice buttons, used when the browser's own
    recogniser returns nothing. Body: multipart/form-data with `file` (one recorded
    utterance, e.g. audio/webm) and `lang` (BCP-47 such as hi-IN, or "auto").
    Errors carry {code, message, attempts} in `detail`."""
    # A sync endpoint runs in the threadpool, so the slow CPU transcription
    # never blocks the event loop (and the WebSocket feed with it).
    data = file.file.read(stt.MAX_AUDIO_BYTES + 1)
    try:
        return stt.transcribe(data, file.content_type or "", file.filename or "speech.webm", lang)
    except stt.STTError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail()) from None


@router.get("/transcribe/status")
def transcribe_status():
    """Which speech-to-text engines the server would use, in order."""
    return stt.status()
