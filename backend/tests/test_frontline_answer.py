"""POST /assistant/answer: answers to a customer's question on the Language Support desk.

Without an LLM key, questions about a built-in branch procedure are answered with that
procedure; anything else gets a note, never an invented answer. With a key, the answer
is written from the procedure and RBI documents and translated for the customer.
"""
import pytest

from app.services import multilingual, policy_assistant
from app.services.multilingual import match_guide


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
])
def test_match_guide(question, guide):
    assert match_guide(question) == guide


def test_known_procedure_answered_without_key(client, no_cloud_keys):
    res = _ask(client, "what is the procedure for a KYC")
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "authored-guide"
    assert body["guide"] == {"id": "kyc_update", "title": "KYC update / re-KYC"}
    assert body["answer"].startswith("KYC update / re-KYC: 1. Verify identity")
    assert body["answerCustomer"] == body["answer"]  # same language: nothing to translate
    assert body["translationSource"] == "same-language"
    assert body["note"] is None


def test_other_language_without_key_is_not_pretend_translated(client, no_cloud_keys):
    body = _ask(client, "मुझे केवाईसी अपडेट करना है", customer_lang="hi-IN").json()
    assert body["guide"]["id"] == "kyc_update"
    assert body["answer"].startswith("KYC update")
    assert body["answerCustomer"] is None
    assert body["translationSource"].startswith("fallback")
    assert "Hindi" in body["note"]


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
    assert body["source"] == "authored-guide" and body["answer"].startswith("Lost / stolen card")
    body = _ask(client, "what are your branch hours").json()
    assert body["answer"] is None and body["source"] == "fallback-llm-error"
    assert "didn't return an answer" in body["note"]
