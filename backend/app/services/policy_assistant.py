"""Banking assistant: merges the original Aurus "Policy Assistant" (RAG over
RBI circular PDFs via Groq) with the original Outliers `crm/assistant.py`
intent-detection, into one assistant that can answer both "what does RBI
policy say" and "what's this customer's churn risk / segment" questions.

The RBI PDFs are parsed server-side once (cached) instead of being fetched
and parsed with pdf.js in the browser on every session.
"""
import re
from functools import lru_cache
from typing import Any, Dict, Optional, Tuple

import requests
from pypdf import PdfReader

from ..config import DOCS_DIR
from .llm import complete, provider
from .multilingual import LANGUAGES, PROCESS_GUIDES, match_guide, translate

DOC_FILES = [
    ("rbi_customer_service.pdf", "RBI Master Circular on Customer Service"),
    ("rbi_grievance_redressal.pdf", "RBI Grievance Redressal Guidelines"),
]

POLICY_SYSTEM = """You are a knowledgeable banking policy assistant for Indian bank branch staff. You have access to RBI Master Circulars and banking guidelines below.
Rules:
- Answer in the same language the user asked in.
- Keep answers concise (3-5 sentences) unless asked for more detail.
- Always end with 'Source: [document name]'.
- For unauthorized transaction queries always mention RBI zero-liability rules.
- For complaint queries always mention the 30-day resolution mandate.
- If unsure, say so - never invent policy."""

_INTENTS = {
    "lead_management": ["lead", "prospect", "qualify"],
    "churn": ["churn", "retention", "at-risk", "cancel"],
    "segment": ["segment", "rfm", "champion", "loyal"],
    "forecast": ["forecast", "growth", "projection"],
    "complaint": ["complaint", "grievance", "ticket"],
    "policy": ["rbi", "policy", "circular", "regulation", "ombudsman", "kyc", "zero-liability"],
}


@lru_cache(maxsize=1)
def load_policy_text() -> Dict[str, Any]:
    combined = ""
    sources = []
    for filename, label in DOC_FILES:
        path = DOCS_DIR / filename
        if not path.exists():
            continue
        try:
            reader = PdfReader(str(path))
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
            combined += f"\n--- START OF DOCUMENT: {label} ---\n{text}\n--- END ---\n"
            sources.append(label)
        except Exception:
            continue
    return {"text": combined[:15000], "sources": sources}


def detect_intent(query: str) -> Tuple[str, float]:
    q = query.lower()
    scores = {intent: sum(1 for kw in kws if kw in q) / len(kws) for intent, kws in _INTENTS.items()}
    scores = {k: v for k, v in scores.items() if v > 0}
    if not scores:
        return "general", 0.5
    best = max(scores.items(), key=lambda kv: kv[1])
    return best[0], min(best[1], 1.0)


def answer_query(query: str, history: Optional[list] = None) -> Dict[str, Any]:
    intent, confidence = detect_intent(query)
    docs = load_policy_text()

    if intent == "policy" or provider() is None:
        hist = [
            {"role": "user", "content": f"RBI Policy Documents:\n\n{docs['text']}\n\n---\nAnswer using these."},
            {"role": "assistant", "content": "Understood, ready to assist with policy-grounded answers."},
            *([{"role": m["role"], "content": m["content"]} for m in history] if history else []),
        ]
        answer, tag = complete(POLICY_SYSTEM, query, max_tokens=700, history=hist)
        if answer:
            return {"answer": answer, "intent": intent, "confidence": confidence, "sources": docs["sources"], "source": tag}
        return {
            "answer": (
                "AI assistant is not configured (no LLM key set on the server), so I can't generate a "
                "grounded answer right now. For unauthorized transactions, RBI's zero-liability circular applies; "
                "for complaints, the mandated resolution window is 30 days. Set GROQ_API_KEY or GEMINI_API_KEY in backend/.env."
            ),
            "intent": intent, "confidence": confidence, "sources": docs["sources"], "source": tag,
        }

    # Non-policy intents get a structured, grounded (non-hallucinated) answer.
    answer_map = {
        "churn": "I can help assess churn risk - check the Churn Pulse dashboard for model-scored risk and drivers per customer.",
        "segment": "I can help with RFM segmentation - see the Segments tab for Champions/Loyal/At-Risk groupings and recommended offers.",
        "forecast": "I can help with growth projections - see the Forecast tab for the tenure-cohort based customer growth trend.",
        "complaint": "I can help with complaint handling - open the Resolve tab to view the inbox, AI analysis, and draft responses.",
        "general": "I can answer RBI policy questions, or point you to churn risk, segmentation, forecasts, or the complaint inbox. What do you need?",
    }
    return {
        "answer": answer_map.get(intent, answer_map["general"]),
        "intent": intent, "confidence": confidence, "sources": [], "source": "rule-based",
    }


# --- Answers for the frontline desk (Language Support) ----------------------

FRONTLINE_SYSTEM = """You help bank branch staff in India answer a customer's question at the counter.
Write the reply the staff member can say to the customer, in {lang}:
- 2-5 short, plain sentences addressed to the customer ("you"), no headings or markdown.
- Use the branch procedure and RBI documents below. Do not invent fees, interest rates, limits or timelines that are not in them; if they don't cover the question, say what the customer can do next or that the staff member will check.
- For unauthorized transactions mention RBI zero-liability rules; for complaints mention the 30-day resolution mandate.
- End with one final line: 'Source: <document or procedure name>'."""

# The closing "Source: ..." line, on its own line or after the last sentence.
_CITATION = re.compile(r"(?:^|\n|(?<=[.!?]) )\s*(?:\*\*)?Source\s*:(?:\*\*)?\s*(.+?)\s*$", re.IGNORECASE | re.DOTALL)


def _split_citation(text: str) -> Tuple[str, Optional[str]]:
    m = _CITATION.search(text)
    if not m:
        return text.strip(), None
    return text[: m.start()].strip(), m.group(1).strip().rstrip(".")


def _guide_answer(guide_id: str) -> str:
    g = PROCESS_GUIDES[guide_id]
    steps = " ".join(f"{i}. {step}" for i, step in enumerate(g["steps"], 1))
    return f"{g['title']}: {steps}"


def answer_customer(question: str, translated: Optional[str], customer_lang: str, staff_lang: str,
                    history: Optional[list] = None) -> Dict[str, Any]:
    """Answer a customer's question for the staff member: in the staff language, and
    translated into the customer's language so it can be read or spoken to them.

    With an LLM key the answer is written from the matching branch procedure and the
    RBI documents. Without one, a question about a known procedure is answered with that
    procedure's steps (source 'authored-guide'); anything else gets no answer and a note,
    never an invented one."""
    asked = (translated or question).strip()
    guide_id = match_guide(question, translated or "")
    guide_info = {"id": guide_id, "title": PROCESS_GUIDES[guide_id]["title"]} if guide_id else None
    answer, citation, tag, note = None, None, "fallback-no-llm-key", None

    if provider() is not None:
        docs = load_policy_text()
        material = f"RBI documents:\n{docs['text']}"
        if guide_id:
            g = PROCESS_GUIDES[guide_id]
            material = f"Branch procedure - {g['title']}:\n" + "\n".join(f"{i}. {s}" for i, s in enumerate(g["steps"], 1)) + f"\n\n{material}"
        hist = [
            {"role": "user", "content": material},
            {"role": "assistant", "content": "Understood. I'll answer from this material."},
            *([{"role": m["role"], "content": m["content"]} for m in history[-6:]] if history else []),
        ]
        system = FRONTLINE_SYSTEM.format(lang=LANGUAGES.get(staff_lang, staff_lang))
        out, tag = complete(system, asked, max_tokens=500, history=hist)
        if out:
            answer, citation = _split_citation(out)

    if answer is None and guide_id:
        answer, citation, tag = _guide_answer(guide_id), PROCESS_GUIDES[guide_id]["title"], "authored-guide"
    if answer is None:
        note = (
            "No answer: this question isn't covered by the built-in branch procedures (KYC, account opening, "
            "loans, lost cards, unauthorized transactions), and answering other questions needs an AI key "
            "(GROQ_API_KEY or GEMINI_API_KEY in backend/.env)."
            if tag == "fallback-no-llm-key" else
            "The AI service didn't return an answer. Try again, or use the process guide."
        )
        return {"answer": None, "answerCustomer": None, "citation": None, "guide": guide_info,
                "source": tag, "translationSource": None, "note": note}

    answer_customer_text, translation_source = answer, "same-language"
    if customer_lang != staff_lang:
        tr = translate(answer, staff_lang, customer_lang, speaker="staff")
        translation_source = tr["source"]
        if tr["source"].startswith("fallback"):
            answer_customer_text = None
            note = f"Not translated into {LANGUAGES.get(customer_lang, customer_lang)}: translation needs an AI key (GROQ_API_KEY or GEMINI_API_KEY in backend/.env)."
        else:
            answer_customer_text = tr["translation"]
    return {"answer": answer, "answerCustomer": answer_customer_text, "citation": citation, "guide": guide_info,
            "source": tag, "translationSource": translation_source, "note": note}
