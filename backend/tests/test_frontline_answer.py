"""Answers to customer questions: POST /assistant/answer (Language Support) and the
offline procedure answers of POST /assistant/query (Policy Help).

Without an LLM key, questions about a built-in branch procedure are answered with that
procedure, in English, Hindi or Marathi (written out in customer_guides.py); anything
else gets a note, never an invented answer. With a key, the answer is written from the
procedure and RBI documents and translated for the customer.
"""
import re

import pytest

from app.services import multilingual, policy_assistant
from app.services.customer_guides import CUSTOMER_GUIDES, detect_lang
from app.services.multilingual import PROCESS_GUIDES, match_guide


def _ask(client, question, customer_lang="en-IN", staff_lang="en-IN", **extra):
    return client.post("/assistant/answer", json={"question": question, "customer_lang": customer_lang, "staff_lang": staff_lang, **extra})


@pytest.mark.parametrize("question,guide", [
    ("what is the procedure for a KYC", "kyc_update"),
    ("I need to do re-KYC", "kyc_update"),
    ("मुझे केवाईसी अपडेट करना है", "kyc_update"),
    ("How do I open a savings account?", "account_opening"),
    ("मुझे बचत खाता खोलना है", "account_opening"),
    ("I want to update KYC on my savings account", "kyc_update"),  # tie: the more specific/urgent guide wins
    ("I lost my card", "card_block"),
    ("Someone did a fraud transaction on my card", "unauthorized_txn"),
    ("what is the EMI for a home loan", "loan_enquiry"),
    ("what is the premium on this policy", None),  # "emi" inside a word is not a loan question
    ("what are your branch hours", None),
    ("", None),
    # Marathi
    ("मला केवायसी अपडेट करायचे आहे", "kyc_update"),
    ("मला बचत खाते उघडायचे आहे", "account_opening"),
    ("माझे कार्ड हरवले आहे", "card_block"),
    ("गृहकर्जासाठी काय कागदपत्रे लागतात?", "loan_enquiry"),
    ("माझ्या खात्यातून फसवणूक करून पैसे काढले", "unauthorized_txn"),
    # Hindi, including English loanwords as speech recognition writes them
    ("मेरा कार्ड खो गया है", "card_block"),
    ("मुझे सेविंग अकाउंट खोलना है", "account_opening"),
    ("के वाई सी कैसे करें", "kyc_update"),
    ("मुझे लोन चाहिए", "loan_enquiry"),
    ("शाखा कब खुलती है", None),
])
def test_match_guide(question, guide):
    assert match_guide(question) == guide


@pytest.mark.parametrize("text,hint,lang", [
    ("मला केवायसी अपडेट करायचे आहे", "en-IN", "mr-IN"),
    ("मुझे केवाईसी अपडेट करना है", "mr-IN", "hi-IN"),
    ("केवायसी", "mr-IN", "mr-IN"),  # no marker words: trust the chosen language
    ("केवायसी", None, "hi-IN"),
    ("what is KYC", "hi-IN", "en-IN"),
    ("KYC", "ta-IN", "ta-IN"),
])
def test_detect_lang(text, hint, lang):
    assert detect_lang(text, hint) == lang


@pytest.mark.parametrize("guide_id", sorted(PROCESS_GUIDES))
def test_written_out_guides_match_the_staff_procedure(guide_id):
    staff = PROCESS_GUIDES[guide_id]["steps"]
    digits = sorted(re.findall(r"\d+", " ".join(staff)))
    for lang in ("en", "hi", "mr"):
        title, steps = CUSTOMER_GUIDES[guide_id][lang]
        assert title and len(steps) == len(staff), (guide_id, lang)
        assert sorted(re.findall(r"\d+", " ".join(steps))) == digits, (guide_id, lang)  # same numbers and timelines
        if lang != "en":
            assert all(re.search(r"[\u0900-\u097F]", step) for step in steps), (guide_id, lang)


def test_known_procedure_answered_without_key(client, no_cloud_keys):
    res = _ask(client, "what is the procedure for a KYC")
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "authored-guide"
    assert body["guide"] == {"id": "kyc_update", "title": "KYC update / re-KYC"}
    assert body["answer"].startswith("KYC update / re-KYC: 1. We will verify your identity")
    assert body["answerCustomer"] == body["answer"]  # same language: nothing to translate
    assert body["translationSource"] == "same-language"
    assert body["note"] is None


@pytest.mark.parametrize("question,lang,start", [
    ("मुझे केवाईसी अपडेट करना है", "hi-IN", "केवाईसी अपडेट / री-केवाईसी: 1. आपके पंजीकृत मोबाइल नंबर"),
    ("मला केवायसी अपडेट करायचे आहे", "mr-IN", "केवायसी अपडेट / री-केवायसी: 1. तुमच्या नोंदणीकृत मोबाइल नंबरवर"),
    ("माझे कार्ड हरवले आहे", "mr-IN", "हरवलेले / चोरीला गेलेले कार्ड: 1."),
    ("what is the procedure for a KYC", "hi-IN", "केवाईसी अपडेट"),  # customer set to Hindi, asked in English
])
def test_hindi_and_marathi_customers_answered_in_their_language_without_key(client, no_cloud_keys, question, lang, start):
    body = _ask(client, question, customer_lang=lang).json()
    assert body["source"] == "authored-guide"
    assert body["answer"].startswith(body["guide"]["title"].split(" /")[0].split(" ")[0])  # staff (English) version
    assert body["answerCustomer"].startswith(start)
    assert body["translationSource"] == "authored"
    assert body["note"] is None


def test_language_without_written_guide_is_not_pretend_translated(client, no_cloud_keys):
    body = _ask(client, "KYC update please", customer_lang="ta-IN").json()
    assert body["guide"]["id"] == "kyc_update" and body["answer"].startswith("KYC update")
    assert body["answerCustomer"] is None
    assert body["translationSource"] == "fallback-no-llm-key"
    assert "Not translated into Tamil" in body["note"] and "AI key" in body["note"]


def test_uncovered_question_without_key_gets_no_invented_answer(client, no_cloud_keys):
    body = _ask(client, "what are your branch hours").json()
    assert body["answer"] is None and body["answerCustomer"] is None
    assert body["source"] == "fallback-no-llm-key"
    assert "GROQ_API_KEY" in body["note"]


def test_empty_question_rejected(client):
    assert _ask(client, "   ").status_code == 400


@pytest.fixture
def fake_llm(monkeypatch):
    calls = []

    def answer(system, user, **kw):
        calls.append({"system": system, "user": user, "history": kw.get("history")})
        return "Please bring your Aadhaar and PAN and verify with the OTP on your registered mobile. Restrictions lift within 24 hours.\n\nSource: Branch procedure - KYC update / re-KYC", "groq"

    monkeypatch.setattr(policy_assistant, "provider", lambda: "groq")
    monkeypatch.setattr(policy_assistant, "complete", answer)
    monkeypatch.setattr(multilingual, "complete", lambda system, user, **kw: ("कृपया अपना आधार और पैन लाएँ।", "groq"))
    return calls


def test_llm_answer_uses_procedure_and_is_translated(client, no_cloud_keys, fake_llm):
    res = _ask(client, "मुझे केवाईसी अपडेट करना है", customer_lang="hi-IN", translated="I want to update my KYC",
               history=[{"role": "user", "content": "Hello"}, {"role": "assistant", "content": "Hello, how can I help?"}])
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "groq"
    assert body["answer"].startswith("Please bring your Aadhaar") and "Source" not in body["answer"]
    assert body["citation"] == "Branch procedure - KYC update / re-KYC"
    assert body["answerCustomer"] == "कृपया अपना आधार और पैन लाएँ।"
    assert body["translationSource"] == "groq"
    (call,) = fake_llm
    assert call["user"] == "I want to update my KYC"  # asked in the staff language
    assert "in English" in call["system"]
    material = call["history"][0]["content"]
    assert "Branch procedure - KYC update / re-KYC" in material and "registered mobile OTP" in material
    assert call["history"][-1]["content"] == "Hello, how can I help?"


def test_llm_failure_falls_back_to_procedure(client, no_cloud_keys, monkeypatch):
    monkeypatch.setattr(policy_assistant, "provider", lambda: "groq")
    monkeypatch.setattr(policy_assistant, "complete", lambda *a, **k: (None, "fallback-llm-error"))
    body = _ask(client, "I lost my card").json()
    assert body["source"] == "authored-guide" and body["answer"].startswith("Lost or stolen card")
    body = _ask(client, "what are your branch hours").json()
    assert body["answer"] is None and body["source"] == "fallback-llm-error"
    assert "didn't return an answer" in body["note"]


def test_failed_ai_translation_uses_written_out_guide(client, no_cloud_keys, monkeypatch):
    monkeypatch.setattr(policy_assistant, "provider", lambda: "groq")
    monkeypatch.setattr(policy_assistant, "complete", lambda *a, **k: ("Bring your Aadhaar.\nSource: KYC", "groq"))
    monkeypatch.setattr(multilingual, "complete", lambda *a, **k: (None, "fallback-llm-error"))
    body = _ask(client, "मला केवायसी अपडेट करायचे आहे", customer_lang="mr-IN").json()
    assert body["source"] == "groq" and body["answer"] == "Bring your Aadhaar."
    assert body["answerCustomer"].startswith("केवायसी अपडेट") and body["translationSource"] == "authored"
    body = _ask(client, "KYC update please", customer_lang="ta-IN").json()
    assert body["answerCustomer"] is None and "returned an error" in body["note"]


# --- Policy Help (/assistant/query) without a key ----------------------------

@pytest.mark.parametrize("query,lang,start,answer_lang", [
    ("मला केवायसी अपडेट करायचे आहे", "mr-IN", "केवायसी अपडेट / री-केवायसी: 1.", "mr-IN"),
    ("मला केवायसी अपडेट करायचे आहे", "en-IN", "केवायसी अपडेट / री-केवायसी: 1.", "mr-IN"),  # script decides
    ("मुझे लोन चाहिए", "hi-IN", "गृह / व्यक्तिगत ऋण की जानकारी: 1.", "hi-IN"),
    ("what is the procedure for a KYC", "en-IN", "KYC update / re-KYC: 1. Verify identity", "en-IN"),  # staff steps
])
def test_policy_help_answers_procedures_in_the_asked_language(client, no_cloud_keys, query, lang, start, answer_lang):
    res = client.post("/assistant/query", json={"query": query, "lang": lang})
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "authored-guide" and body["intent"] == "procedure"
    assert body["answer"].startswith(start)
    assert body["lang"] == answer_lang


@pytest.mark.parametrize("query,lang,start", [
    ("शाखा कब खुलती है?", "hi-IN", "इस प्रश्न का उत्तर अभी नहीं दिया जा सकता"),
    ("शाखा कधी उघडते?", "mr-IN", "या प्रश्नाचे उत्तर आत्ता देता येत नाही"),
    ("When does the branch open?", "mr-IN", "AI assistant is not configured"),
])
def test_policy_help_no_key_message_in_the_asked_language(client, no_cloud_keys, query, lang, start):
    body = client.post("/assistant/query", json={"query": query, "lang": lang}).json()
    assert body["source"] == "fallback-no-llm-key"
    assert body["answer"].startswith(start)


def test_process_guide_in_marathi_without_key(client, no_cloud_keys):
    multilingual.guide.cache_clear()
    body = client.get("/assistant/guides/kyc_update", params={"lang": "mr-IN"}).json()
    assert body["source"] == "authored"
    assert body["title"] == "केवायसी अपडेट / री-केवायसी" and len(body["steps"]) == 4
