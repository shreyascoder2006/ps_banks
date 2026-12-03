"""The existing /assistant endpoints still behave after the transcription route was added.
Run with no LLM key, which is the default local setup (honest fallbacks, no network)."""


def test_languages(client):
    res = client.get("/assistant/languages")
    assert res.status_code == 200
    codes = {l["code"] for l in res.json()["languages"]}
    assert {"en-IN", "hi-IN", "mr-IN", "ta-IN"} <= codes
    assert "savings account" in res.json()["glossary"]


def test_translate_without_key_is_labelled_fallback(client, no_cloud_keys):
    res = client.post("/assistant/translate", json={"text": "I want to open an account", "source_lang": "en-IN", "target_lang": "hi-IN"})
    assert res.status_code == 200
    body = res.json()
    assert body["source"].startswith("fallback")
    assert body["translation"]


def test_translate_rejects_empty_text(client):
    res = client.post("/assistant/translate", json={"text": "   ", "source_lang": "en-IN", "target_lang": "hi-IN"})
    assert res.status_code == 400


def test_guides(client, no_cloud_keys):
    listing = client.get("/assistant/guides").json()["guides"]
    assert listing and {"id", "title", "steps"} <= set(listing[0])
    one = client.get(f"/assistant/guides/{listing[0]['id']}", params={"lang": "en-IN"})
    assert one.status_code == 200 and one.json()["steps"]
    assert client.get("/assistant/guides/does-not-exist").status_code == 404


def test_summary(client, no_cloud_keys):
    res = client.post("/assistant/summary", json={
        "turns": [{"speaker": "customer", "original": "मुझे खाता खोलना है", "translated": "I want to open an account", "lang": "hi-IN"}],
        "customer_lang": "hi-IN", "staff_lang": "en-IN",
    })
    assert res.status_code == 200
    assert {"staffSummary", "customerSummary", "source"} <= set(res.json())


def test_query(client, no_cloud_keys):
    res = client.post("/assistant/query", json={"query": "What is the RBI zero-liability rule?"})
    assert res.status_code == 200
    body = res.json()
    assert body["answer"] and body["source"] and body["intent"]
