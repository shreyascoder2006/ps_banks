"""Ask Aurus chatbot (POST /chat) and the WhatsApp channel (/whatsapp/*).

Rules and the knowledge base answer without any model; the model (Ollama locally)
is only a fallback, faked here so the tests run anywhere.
"""
import base64
import itertools
import re

import pytest

from app.services import chatbot, llm, whatsapp

_ids = itertools.count()


def sid():
    return f"test-{next(_ids)}"


def ask(text, role="customer", session=None, lang=None):
    return chatbot.respond(text, session or sid(), role, lang)


@pytest.fixture
def no_model(monkeypatch, no_cloud_keys):
    monkeypatch.setattr(llm, "chatbot_provider", lambda: None)


@pytest.fixture
def fake_model(monkeypatch, no_cloud_keys):
    calls = []

    def complete(system, user, **kw):
        calls.append({"system": system, "user": user, **kw})
        if kw.get("json_mode"):
            return '{"label": "general"}', "ollama"
        if system.startswith("Translate"):
            return "अनुवाद: " + user, "ollama"
        return "Paris is the capital of France.", "ollama"

    monkeypatch.setattr(llm, "chatbot_provider", lambda: "ollama")
    monkeypatch.setattr(llm, "complete", complete)
    monkeypatch.setattr(llm, "ollama_status", lambda force=False: {"model": "aurus:latest", "reachable": True})
    return calls


# --- knowledge base: realistic phrasings, no model -------------------------------------

@pytest.mark.parametrize("question,entry", [
    ("How do I open a savings account?", "savings_account_open"),
    ("how do i close my account", "account_closure"),
    ("my account got frozen why", "account_frozen"),
    ("how to stop a cheque", "stop_payment"),
    ("what documents do I need for KYC", "kyc_documents"),
    ("my debit card is stolen", "card_block"),
    ("UPI payment failed but money deducted", "failed_transaction"),
    ("RTGS minimum amount", "neft_rtgs_imps"),
    ("is my money safe if bank fails", "dicgc"),
    ("someone called asking for my OTP", "phishing_safety"),
    ("bank is not resolving my complaint, how do I go to the RBI ombudsman", "complaint_escalation"),
    ("loan jaldi chukana hai to penalty lagega?", "loan_prepayment"),
    ("credit card ka bill time pe nahi bhara to kya hoga", "credit_card_basics"),
    ("I sent money to the wrong UPI ID", "wrong_upi_transfer"),
    ("how long is a cheque valid", "cheque_rules"),
    ("what is EMI?", "emi_info"),
])
def test_knowledge_base_answers_word_for_word(no_model, question, entry):
    res = ask(question)
    assert res["kind"] == "faq", res
    assert res["match"]["id"] == entry
    assert res["reply"] == chatbot.knowledge()["by_id"][entry]["answer"]
    assert res["citation"] and res["source"] == "Aurus knowledge base"


def test_every_entry_finds_itself(no_model):
    for entry in chatbot.knowledge()["entries"]:
        role = "staff" if entry["audience"] == "staff" else "customer"
        best = chatbot.search(entry["questions"][0], role)[0]
        assert best["entry"]["id"] == entry["id"], (entry["id"], best["entry"]["id"])


def test_staff_entries_hidden_from_customers(no_model):
    assert all(r["entry"]["audience"] != "staff" for r in chatbot.search("how is the churn risk score calculated", "customer"))


# --- rules ------------------------------------------------------------------------------

def test_greeting_thanks_and_help(no_model):
    assert ask("hi")["kind"] == "greeting"
    assert ask("नमस्ते")["lang"] == "hi-IN"
    assert ask("thank you")["kind"] == "thanks"
    assert ask("menu", role="staff")["suggestions"] == chatbot.MENU_SUGGESTIONS["staff"]


def test_customers_never_get_account_data(no_model):
    res = ask("what is my balance")
    assert res["kind"] == "privacy" and "OTP" in res["reply"]
    assert ask("Who should I call first?")["kind"] != "staff-data"


# --- calculators: numbers are computed, never generated -----------------------------------

def test_emi_in_one_message(no_model):
    res = ask("EMI for 5 lakh at 9% for 5 years")
    assert res["kind"] == "calculator"
    assert res["card"]["emi"] == pytest.approx(10379.18, abs=0.01)
    assert "Rs 10,379 a month" in res["reply"]


def test_fd_and_rd(no_model):
    fd = ask("FD maturity 1 lakh 7% 2 years")
    assert fd["card"]["maturity"] == pytest.approx(100000 * (1 + 0.07 / 4) ** 8, abs=0.01)
    rd = ask("RD 5000 per month 7% 3 years")
    assert rd["card"]["deposited"] == 180000 and rd["card"]["maturity"] > 180000


def test_slot_filling_across_turns(no_model):
    s = sid()
    first = ask("EMI for 20 lakh", session=s)
    assert first["kind"] == "ask-slot" and first["card"]["missing"] == "rate"
    assert ask("8.5%", session=s)["card"]["missing"] == "months"
    done = ask("20 years", session=s)
    assert done["kind"] == "calculator" and "Rs 17,356 a month" in done["reply"]


def test_numbers_first_then_the_calculation(no_model):
    s = sid()
    assert "EMI" in ask("8.5% 20 lakh 15 years", session=s)["suggestions"]
    assert "Rs 19,695 a month" in ask("EMI", session=s)["reply"]


def test_cancel_clears_a_pending_calculation(no_model):
    s = sid()
    ask("EMI for 20 lakh", session=s)
    assert ask("cancel", session=s)["kind"] == "cancel"
    assert ask("15", session=s)["kind"] != "calculator"


@pytest.mark.parametrize("text,lang,expected", [
    ("मला गृहकर्जासाठी ईएमआय किती येईल 10 लाख 9% 10 वर्षे", "mr-IN", "Rs 10,00,000 कर्जावर"),
    ("FD 2 लाख 7.5% 3 साल", "hi-IN", "Rs 2,00,000 की एफडी"),
])
def test_calculator_answers_in_hindi_and_marathi_without_a_model(no_model, text, lang, expected):
    res = ask(text)
    assert res["kind"] == "calculator" and res["lang"] == lang
    assert res["reply"].startswith(expected)


def test_number_only_reply_keeps_the_conversation_language(no_model):
    s = sid()
    ask("मुझे लोन की EMI जाननी है", session=s)
    assert ask("50 लाख", session=s)["lang"] == "hi-IN"
    res = ask("8%", session=s)
    assert res["lang"] == "hi-IN" and "कितने समय" in res["reply"]


@pytest.mark.parametrize("text,amount,rate,months", [
    ("5 lakh at 9% for 5 years", 500000, 9, 60),
    ("Rs 2,50,000 for 18 months at 7.25 percent", 250000, 7.25, 18),
    ("1.5 crore 8.4% 20 yrs", 15000000, 8.4, 240),
    ("50k 12% 2 years", 50000, 12, 24),
    ("10 लाख 9% 10 वर्षे", 1000000, 9, 120),
])
def test_extract_numbers(text, amount, rate, months):
    assert chatbot.extract_numbers(text) == {"amount": amount, "rate": rate, "months": months}


def test_translation_that_changes_a_number_is_rejected():
    assert chatbot.numbers_preserved("Rs 10,00,000 at 9%", "₹10,00,000 पर ९%")
    assert not chatbot.numbers_preserved("Rs 10,00,000 at 9%", "₹1,00,000 पर 9%")


# --- staff data ------------------------------------------------------------------------------

def test_staff_questions_use_live_data(no_model):
    assert ask("Who should I call first?", role="staff")["reply"].startswith("Customers to call first:")
    pune = ask("critical customers in Pune", role="staff")
    assert pune["card"]["branch"] == "Pune FC Road" and pune["source"] == "Live Aurus data"
    assert "critical risk" in ask("how many critical customers", role="staff")["reply"]



@pytest.mark.parametrize("question", [
    "I want to open a savings account and check my balance.",
    "my account was debited twice",
    "what is the total charge for a demand draft",
])
def test_ordinary_questions_do_not_trigger_portfolio_counts(no_model, question):
    # "account" contains "count"; a staff member asking a customer question must not get risk totals.
    res = ask(question, role="staff")
    assert "across all branches" not in res["reply"].lower(), res["reply"]



def test_marathi_account_opening_is_answered_in_marathi(no_model):
    res = ask("माझे खाते कसे उघडायचे")
    assert res["lang"] == "mr-IN" and res["match"]["id"] == "savings_account_open"
    assert re.search(r"[\u0900-\u097F]", res["reply"])

def test_branch_ranking_and_unknown_branch(no_model):
    most = ask("which branch has the most critical customers", role="staff")["reply"]
    fewest = ask("which branch has the fewest critical customers", role="staff")["reply"]
    assert most.startswith("Branches, most critical-risk customers first") and most.count("\n") == 7
    name = lambda line: line.split(". ", 1)[1].split(":")[0]
    assert name(most.split("\n")[1]) == name(fewest.split("\n")[-1])  # same list, reversed
    nagpur = ask("total customers in Nagpur", role="staff")["reply"]
    assert "no branch in Nagpur" in nagpur and "Pune FC Road" in nagpur
    assert ask("how many customers", role="staff")["reply"].startswith("Across all branches, ")

def test_duplicate_account_numbers_are_listed_not_guessed(no_model):
    df = chatbot._scored()
    dup = df["account_no"].value_counts()
    acct = dup[dup > 1].index[0]
    res = ask(f"tell me about {acct}", role="staff")
    assert f"customers have account {acct}" in res["reply"]
    one = int(df[df["account_no"] == acct].iloc[0]["CustomerId"])
    detail = ask(f"customer {one}", role="staff")
    assert detail["card"]["customerId"] == one


# --- the model as fallback only --------------------------------------------------------------

def test_no_model_gives_an_honest_fallback(no_model):
    res = ask("what is the capital of France?", role="staff")
    assert res["kind"] == "fallback" and "ollama serve" in res["reply"]


def test_general_answer_is_labelled(fake_model):
    res = ask("what is the capital of France?")
    assert res["kind"] == "ai-general" and res["provider"] == "ollama" and res["model"] == "aurus:latest"
    assert "not a bank calculation" in res["note"]
    label, answer = fake_model  # the model first picked "general" from the closed list, then answered
    assert label["json_mode"] and '"general"' in label["system"] and not answer.get("json_mode")


def test_far_from_banking_skips_the_label_step(fake_model):
    assert ask("write a poem about rain")["kind"] == "ai-general"
    assert not any(c.get("json_mode") for c in fake_model)


def test_model_only_picks_a_label_from_the_closed_list(monkeypatch, no_cloud_keys):
    monkeypatch.setattr(llm, "chatbot_provider", lambda: "ollama")
    seen = {}

    def complete(system, user, **kw):
        if kw.get("json_mode"):
            seen["labels"] = system
            return '{"label": "card_block"}', "ollama"
        raise AssertionError("the answer must come from the knowledge base, not the model")

    monkeypatch.setattr(llm, "complete", complete)
    res = ask("plastic is gone, someone took my wallet with the debit card inside")
    assert res["kind"] == "faq" and res["match"] == {"id": "card_block", "score": res["match"]["score"], "how": "model-label"}
    assert '"card_block"' in seen["labels"] and '"general"' in seen["labels"]


def test_model_label_outside_the_list_is_ignored(monkeypatch, no_cloud_keys):
    monkeypatch.setattr(llm, "chatbot_provider", lambda: "ollama")
    monkeypatch.setattr(llm, "ollama_status", lambda force=False: {"model": "aurus:latest"})
    monkeypatch.setattr(llm, "complete", lambda system, user, **kw: ('{"label": "transfer_all_money"}', "ollama")
                        if kw.get("json_mode") else ("General answer.", "ollama"))
    res = ask("plastic is gone, someone took my wallet with the debit card inside")
    assert res["kind"] == "ai-general"


# --- HTTP -------------------------------------------------------------------------------------

def test_chat_endpoint(client, no_model):
    res = client.post("/chat", json={"message": "EMI for 5 lakh at 9% for 5 years", "session_id": "http"})
    assert res.status_code == 200 and res.json()["kind"] == "calculator"
    assert client.post("/chat", json={"message": "  "}).status_code == 400
    status = client.get("/chat/status").json()
    assert status["knowledge"]["entries"] == len(chatbot.knowledge()["entries"])


# --- WhatsApp ----------------------------------------------------------------------------------

def test_whatsapp_formatting():
    text = whatsapp.to_whatsapp({"reply": "## Steps\n**Block** the card", "kind": "faq", "citation": "RBI circular"})
    assert text == "Steps\n*Block* the card\n\n_Source: RBI circular_"
    ai = whatsapp.to_whatsapp({"reply": "Paris.", "kind": "ai-general", "model": "aurus"})
    assert "_AI-generated general information (aurus)" in ai


def test_whatsapp_rules_answer_immediately(client, no_model):
    res = client.post("/whatsapp/incoming", json={"from": "919811112222", "text": "my debit card is stolen", "messageId": "m1"})
    body = res.json()
    assert res.status_code == 200 and body["deferred"] is False
    assert body["reply"].startswith("Block the card right away") and "_Source:" in body["reply"]
    again = client.post("/whatsapp/incoming", json={"from": "919811112222", "text": "my debit card is stolen", "messageId": "m1"})
    assert again.json() == {"reply": None, "duplicate": True}


def test_whatsapp_acks_then_pushes_the_model_answer(client, fake_model, monkeypatch):
    sent = []
    monkeypatch.setattr(whatsapp, "send", lambda to, text: sent.append((to, text)) or True)
    res = client.post("/whatsapp/incoming", json={"from": "919833334444", "text": "what is the capital of France?", "messageId": "m2"})
    body = res.json()
    assert body["deferred"] is True and body["reply"] == whatsapp.ACK["en-IN"]
    assert sent and sent[0][0] == "919833334444" and sent[0][1].startswith("Paris is the capital of France.")


def test_whatsapp_staff_numbers_get_staff_answers(client, no_model, monkeypatch):
    monkeypatch.setattr(whatsapp, "WHATSAPP_STAFF_NUMBERS", ["9876543210"])
    staff = client.post("/whatsapp/incoming", json={"from": "919876543210", "text": "Who should I call first?"}).json()
    assert staff["reply"].startswith("Customers to call first:")
    other = client.post("/whatsapp/incoming", json={"from": "919800011122", "text": "Who should I call first?"}).json()
    assert not other["reply"].startswith("Customers to call first:")


def test_whatsapp_token_is_enforced(client, monkeypatch):
    from app.routers import whatsapp_routes

    monkeypatch.setattr(whatsapp_routes, "WHATSAPP_BRIDGE_TOKEN", "s3cret")
    assert client.post("/whatsapp/incoming", json={"from": "91", "text": "hi"}).status_code == 401
    ok = client.post("/whatsapp/incoming", json={"from": "919811112222", "text": "hi"}, headers={"X-Bridge-Token": "s3cret"})
    assert ok.status_code == 200


def test_whatsapp_login_qr_and_pairing_errors(client, monkeypatch):
    import requests

    class Resp:
        def __init__(self, body, status=200):
            self.body, self.status_code, self.ok = body, status, status < 400

        def json(self):
            return self.body

        def raise_for_status(self):
            if not self.ok:
                raise requests.HTTPError(str(self.status_code))

    monkeypatch.setattr(whatsapp.requests, "get", lambda *a, **k: Resp({"qr": "2@x", "svg": "<svg>qr</svg>"}))
    assert client.get("/whatsapp/qr").json() == {"svg": "<svg>qr</svg>"}
    monkeypatch.setattr(whatsapp.requests, "get", lambda *a, **k: Resp({"qr": "2@x", "svg": "<script>"}))
    assert client.get("/whatsapp/qr").json() == {"svg": None}

    def down(*a, **k):
        raise requests.ConnectionError("refused")

    monkeypatch.setattr(whatsapp.requests, "get", down)
    assert client.get("/whatsapp/qr").json() == {"svg": None}

    assert client.post("/whatsapp/pair", json={"phone": "12345"}).status_code == 400
    monkeypatch.setattr(whatsapp.requests, "post", down)
    res = client.post("/whatsapp/pair", json={"phone": "9876543210"})
    assert res.status_code == 502 and "npm start" in res.json()["detail"]
    sent = []
    monkeypatch.setattr(whatsapp.requests, "post", lambda url, json, **k: sent.append(json) or Resp({"code": "ABCD-1234", "phone": "+91 ••••• 3210"}))
    assert client.post("/whatsapp/pair", json={"phone": "+91 98765 43210"}).json()["code"] == "ABCD-1234"
    assert sent == [{"phone": "919876543210"}]


def test_whatsapp_image_is_declined_politely(client, no_model):
    media = {"kind": "image", "mime": "image/jpeg", "data": base64.b64encode(b"\xff\xd8 not really").decode()}
    body = client.post("/whatsapp/incoming", json={"from": "919811112222", "media": media}).json()
    assert body["reply"] == whatsapp.UNSUPPORTED


def test_whatsapp_pdf_becomes_a_question(no_model):
    from pypdf import PdfWriter

    import io
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    text, error = whatsapp.media_to_text({"kind": "document", "mime": "application/pdf", "data": base64.b64encode(buf.getvalue()).decode()})
    assert text is None and "no readable text" in error


def test_whatsapp_simulator_and_log(client, no_model):
    res = client.post("/whatsapp/simulate", json={"text": "How do I open a savings account?"}).json()
    assert res["result"]["kind"] == "faq"
    log = client.get("/whatsapp/messages").json()["messages"]
    assert log[-1]["direction"] == "out" and log[-2]["text"] == "How do I open a savings account?"


def test_whatsapp_status_without_bridge(client, monkeypatch):
    monkeypatch.setattr(whatsapp, "WHATSAPP_BRIDGE_URL", "http://127.0.0.1:9")
    status = client.get("/whatsapp/status").json()
    assert status["bridge"]["reachable"] is False


def test_comparisons_are_reasoned_by_the_model_from_the_notes(fake_model):
    res = ask("is a fixed deposit better than a recurring deposit for me?")
    assert res["kind"] == "ai-general"
    answer = fake_model[-1]
    assert "Fixed deposits" in answer["system"] or "fixed deposit" in answer["system"].lower()  # grounded in the notes


def test_comparison_without_a_model_still_gets_the_written_answer(no_model):
    res = ask("what is the difference between a debit card and a credit card?")
    assert res["kind"] == "faq" and res["match"]["id"] == "debit_vs_credit"


def test_pairing_errors_are_readable(client, monkeypatch):
    monkeypatch.setattr(whatsapp, "WHATSAPP_BRIDGE_URL", "http://127.0.0.1:9")
    res = client.post("/whatsapp/pair", json={"phone": "+91 98765 43210"})
    assert res.status_code == 502 and "npm start" in res.json()["detail"]
    assert client.post("/whatsapp/pair", json={"phone": "123"}).status_code == 400


def test_simulator_reset(client, no_model):
    client.post("/whatsapp/simulate", json={"text": "EMI for 20 lakh"})
    assert client.post("/whatsapp/simulate/reset", json={"role": "customer"}).json() == {"ok": True}
    res = client.post("/whatsapp/simulate", json={"text": "8.5%"}).json()
    assert res["result"]["card"] is None or res["result"]["card"].get("kind") != "emi"
