"""PS6 - Frontline desk multilingual assistant.

Speech-to-text runs in the browser (Web Speech API) where it works. When the
browser's recogniser returns nothing, the recorded clip is sent to
POST /assistant/transcribe (services/stt.py): Groq or Gemini when a key is set,
otherwise an offline Whisper model on this server. Text-to-speech stays in the
browser. This module does the language work
that needs a model: banking-aware translation with a glossary so product
names and jargon stay consistent, per-language process guides, and a
bilingual interaction summary for the record.

Every response carries a `source` tag; without a Groq key the endpoints
return honest fallbacks (untranslated text clearly labelled) rather than
pretending to translate.
"""
import json
import re
from functools import lru_cache
from typing import Optional

from .customer_guides import customer_guide
from .llm import complete

LANGUAGES = {
    "en-IN": "English", "hi-IN": "Hindi", "mr-IN": "Marathi", "ta-IN": "Tamil", "te-IN": "Telugu",
    "bn-IN": "Bengali", "gu-IN": "Gujarati", "kn-IN": "Kannada", "ml-IN": "Malayalam", "pa-IN": "Punjabi",
}

# Glossary keeps banking terms consistent across turns. Hindi equivalents
# are given explicitly; for other languages the model is told to use the
# standard banking term and keep English product names where customary.
GLOSSARY = {
    "savings account": "बचत खाता",
    "current account": "चालू खाता",
    "fixed deposit": "सावधि जमा (FD)",
    "recurring deposit": "आवर्ती जमा (RD)",
    "loan": "ऋण",
    "EMI": "किस्त (EMI)",
    "interest rate": "ब्याज दर",
    "balance": "शेष राशि",
    "statement": "खाता विवरण",
    "cheque book": "चेक बुक",
    "debit card": "डेबिट कार्ड",
    "credit card": "क्रेडिट कार्ड",
    "net banking": "नेट बैंकिंग",
    "UPI": "UPI",
    "KYC": "केवाईसी (KYC)",
    "Aadhaar": "आधार",
    "PAN": "पैन (PAN)",
    "branch": "शाखा",
    "complaint": "शिकायत",
    "ombudsman": "बैंकिंग लोकपाल",
    "nominee": "नामांकित व्यक्ति",
    "zero-liability": "शून्य दायित्व",
}

PROCESS_GUIDES = {
    "account_opening": {
        "title": "Savings account opening",
        "steps": [
            "Confirm the customer's full name, date of birth and mobile number.",
            "Collect KYC: Aadhaar and PAN (or Form 60 if no PAN).",
            "Capture a live photograph and signature.",
            "Explain minimum balance, debit card and net banking options.",
            "Add a nominee and confirm communication address.",
            "Submit the form; account number and welcome kit issued within 2 working days.",
        ],
    },
    "loan_enquiry": {
        "title": "Home / personal loan enquiry",
        "steps": [
            "Ask the loan purpose, amount and preferred tenure.",
            "Check eligibility: income proof, existing EMIs, credit score.",
            "Explain interest rate type (fixed / floating) and processing fee.",
            "Share the EMI estimate for the requested amount and tenure.",
            "List documents: ID, address proof, 6 months bank statement, salary slips.",
            "Book a follow-up with the loan officer and note it in the interaction summary.",
        ],
    },
    "kyc_update": {
        "title": "KYC update / re-KYC",
        "steps": [
            "Verify identity with the registered mobile OTP.",
            "Collect updated Aadhaar / PAN / address proof as applicable.",
            "Confirm name spelling matches Aadhaar exactly (spaces and initials).",
            "Submit re-KYC; account restrictions lift within 24 hours.",
        ],
    },
    "card_block": {
        "title": "Lost / stolen card",
        "steps": [
            "Block the card immediately via core banking - before anything else.",
            "Confirm the last few transactions with the customer and flag unknown ones.",
            "Explain RBI zero-liability: report within 3 working days and the customer bears no loss for unauthorized transactions.",
            "Raise a complaint for any disputed transactions and share the reference number.",
            "Order a replacement card; delivery in 5-7 working days.",
        ],
    },
    "unauthorized_txn": {
        "title": "Unauthorized transaction report",
        "steps": [
            "Note the transaction date, amount, channel (UPI / card / net banking).",
            "Block the affected instrument and reset credentials.",
            "Explain zero-liability protection and the 10-working-day shadow reversal timeline.",
            "Log a critical complaint with the transaction details.",
            "Give the customer the complaint ID and the ombudsman escalation path if unresolved in 30 days.",
        ],
    },
}


# Words that tie a customer's question to one of the guides above, in English,
# Hindi and Marathi (including the English loanwords speech recognition writes in
# Devanagari). English terms match as whole words; Indian-script terms match as
# substrings (their vowel signs break regex word boundaries). Several matching
# guides: most hits wins, ties go to the more urgent one (GUIDE_PRIORITY order).
GUIDE_KEYWORDS = {
    "unauthorized_txn": [
        "unauthorized", "unauthorised", "fraud", "fraudulent", "scam", "didn't make", "did not make",
        "not done by me", "deducted without", "money was deducted",
        "धोखाधड़ी", "धोखा", "फ्रॉड", "फ़्रॉड", "अनधिकृत", "पैसे कट", "बिना बताए",  # Hindi
        "फसवणूक", "पैसे कापले", "पैसे गेले",  # Marathi
    ],
    "card_block": [
        "lost card", "lost my card", "card lost", "card is lost", "stolen", "block my card", "block card",
        "block the card", "card block",
        "कार्ड खो", "कार्ड चोरी", "कार्ड ब्लॉक", "कार्ड गुम",  # Hindi
        "कार्ड हरव", "कार्ड चोरीला",  # Marathi
    ],
    "kyc_update": [
        "kyc", "re-kyc", "rekyc", "know your customer", "update aadhaar", "update my aadhaar", "update pan",
        "change address", "change my address", "address change",
        "केवाईसी", "के.वाई.सी", "के वाई सी", "केवाइसी", "पता बदल", "आधार अपडेट", "पैन अपडेट",  # Hindi
        "केवायसी", "के वाय सी", "पत्ता बदल", "पॅन अपडेट",  # Marathi
    ],
    "account_opening": [
        "open an account", "open a account", "open account", "open a savings", "opening an account", "new account",
        "savings account", "account opening",
        "खाता खोल", "नया खाता", "बचत खाता", "अकाउंट खोल", "सेविंग अकाउंट", "सेविंग्स अकाउंट",  # Hindi
        "खाते उघड", "खातं उघड", "नवीन खाते", "बचत खाते", "अकाउंट उघड", "सेव्हिंग",  # Marathi
    ],
    "loan_enquiry": [
        "loan", "loans", "emi", "home loan", "personal loan",
        "लोन", "ऋण", "कर्ज", "क़र्ज़", "ईएमआई", "किस्त",  # Hindi
        "गृहकर्ज", "हप्ता", "हप्ते",  # Marathi
    ],
}
GUIDE_PRIORITY = ["unauthorized_txn", "card_block", "kyc_update", "account_opening", "loan_enquiry"]


def _keyword_hits(text: str, keywords: list[str]) -> int:
    hits = 0
    for kw in keywords:
        if kw.isascii():
            hits += bool(re.search(rf"(?<![a-z0-9]){re.escape(kw)}(?![a-z0-9])", text))
        else:
            hits += kw in text
    return hits


def match_guide(*texts: str) -> Optional[str]:
    """The process guide a customer's question is about (any of `texts`: the words
    as spoken and their translation), or None."""
    text = " ".join(t for t in texts if t).lower()
    if not text.strip():
        return None
    scores = {gid: _keyword_hits(text, GUIDE_KEYWORDS[gid]) for gid in GUIDE_PRIORITY}
    best = max(GUIDE_PRIORITY, key=lambda gid: (scores[gid], -GUIDE_PRIORITY.index(gid)))
    return best if scores[best] else None


def _glossary_text(lang: str) -> str:
    """Hindi gets the explicit glossary; other languages get a generic
    instruction so Hindi terms never leak into Tamil/Marathi output."""
    if not lang.startswith("hi"):
        return "Keep English product names and acronyms (KYC, PAN, UPI, EMI, RBI, FD) as commonly used in Indian banking."
    return "Prefer these Hindi banking terms:\n" + "\n".join(f"- {en} -> {hi}" for en, hi in GLOSSARY.items())


def translate(text: str, source_lang: str, target_lang: str, speaker: str = "customer") -> dict:
    src, tgt = LANGUAGES.get(source_lang, source_lang), LANGUAGES.get(target_lang, target_lang)
    if source_lang == target_lang:
        return {"translation": text, "source": "same-language", "sourceLang": source_lang, "targetLang": target_lang}

    system = (
        f"You are a banking interpreter at an Indian bank branch. Translate the {speaker}'s words from {src} to {tgt}. "
        "Rules: translate faithfully and naturally; keep product names, account numbers, amounts and reference IDs unchanged; "
        "use standard banking terminology in the target language. "
        f"{_glossary_text(target_lang)}\n"
        "Return ONLY the translated text, nothing else."
    )
    out, tag = complete(system, text, max_tokens=600)
    if out:
        return {"translation": out, "source": tag, "sourceLang": source_lang, "targetLang": target_lang}
    return {
        "translation": text,
        "source": tag,
        "note": "Translation unavailable - set GROQ_API_KEY or GEMINI_API_KEY. Showing original text.",
        "sourceLang": source_lang, "targetLang": target_lang,
    }


@lru_cache(maxsize=64)
def guide(guide_id: str, lang: str) -> dict:
    g = PROCESS_GUIDES[guide_id]
    authored = customer_guide(guide_id, lang) if not lang.startswith("en") else None
    if lang.startswith("en"):
        return {"id": guide_id, "title": g["title"], "steps": g["steps"], "lang": lang, "source": "authored"}
    system = (
        f"Translate this bank branch process guide into {LANGUAGES.get(lang, lang)} for a customer to read. "
        f"{_glossary_text(lang)}\n"
        'Respond with JSON only, exactly this shape: {"title": "<translated title>", "steps": ["<step 1>", "<step 2>", ...]} '
        "with the same number of steps as the input and no numbering inside the strings."
    )
    payload = json.dumps({"title": g["title"], "steps": g["steps"]}, ensure_ascii=False)
    out, tag = complete(system, payload, max_tokens=900, json_mode=True)
    if out:
        try:
            start, end = out.find("{"), out.rfind("}")
            parsed = json.loads(out[start:end + 1])
            steps = [re.sub(r"^\s*\d+[.)]\s*", "", str(st)).strip() for st in parsed.get("steps", [])]
            if steps:
                return {"id": guide_id, "title": str(parsed.get("title") or g["title"]), "steps": steps, "lang": lang, "source": tag}
        except Exception:
            pass
        tag = "fallback-parse-error"
    if authored:
        # No (working) LLM: the version written out in this language for the customer.
        return {"id": guide_id, "title": authored[0], "steps": authored[1], "lang": lang, "source": "authored"}
    return {"id": guide_id, "title": g["title"], "steps": g["steps"], "lang": lang, "source": tag}


def summarize(turns: list[dict], customer_lang: str, staff_lang: str = "en-IN") -> dict:
    transcript = "\n".join(f"[{t.get('speaker', '?')}] {t.get('original', '')}" for t in turns)
    staff_name, cust_name = LANGUAGES.get(staff_lang, staff_lang), LANGUAGES.get(customer_lang, customer_lang)
    system = (
        "You are documenting a bank branch interaction for the record. Write a concise summary (3-5 sentences) covering: "
        "the customer's request, what was explained or done, any commitments with timelines, and next steps. "
        f'Respond with JSON only: {{"staff": "<summary written in {staff_name}>", "customer": "<the same summary written in {cust_name}, in {cust_name} script, addressed to the customer>"}}. '
        f"The \"customer\" value MUST be in {cust_name}, not {staff_name}. No markdown."
    )
    out, tag = complete(system, transcript, max_tokens=900, json_mode=True)
    if out:
        try:
            start, end = out.find("{"), out.rfind("}")
            parsed = json.loads(out[start:end + 1])
            if parsed.get("staff") and parsed.get("customer"):
                return {"staffSummary": str(parsed["staff"]).strip(), "customerSummary": str(parsed["customer"]).strip(), "source": tag}
        except Exception:
            pass
        tag = "fallback-parse-error"
    bullets = "\n".join(f"- {t.get('speaker', '?')}: {t.get('original', '')}" for t in turns)
    return {
        "staffSummary": f"Interaction transcript ({len(turns)} turns):\n{bullets}",
        "customerSummary": "(Bilingual summary needs an LLM key.)",
        "source": tag,
    }
