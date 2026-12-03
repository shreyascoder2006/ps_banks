"""POST /assistant/transcribe: real end-to-end transcription with the offline engine,
input validation, language handling and the Groq -> Gemini -> local engine chain.

The fixtures are real speech (espeak-ng), not tones:
  speech_en.wav / speech_en.webm  "I want to open a savings account and check my balance."
  speech_hi.wav                   "मुझे अपना बचत खाता खोलना है" (Hindi)
speech_en.webm is Opus in WebM, which is what Chrome/Edge MediaRecorder uploads.
"""
import io
from pathlib import Path
import re
import wave

import numpy as np
import pytest

from app import config
from app.services import llm, stt

from .conftest import fixture_bytes

faster_whisper = pytest.importorskip("faster_whisper", reason="offline engine not installed")

DEVANAGARI = re.compile(r"[ऀ-ॿ]")


def _wav(samples: np.ndarray, rate: int = 16_000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
    return buf.getvalue()


def _post(client, data: bytes, mime="audio/wav", name="clip.wav", lang="en-IN"):
    form = {} if lang is None else {"lang": lang}
    return client.post("/assistant/transcribe", files={"file": (name, data, mime)}, data=form)


# --- real speech through the real offline engine ----------------------------

def test_english_wav_end_to_end(client, no_cloud_keys):
    res = _post(client, fixture_bytes("speech_en.wav"))
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["source"] == "local-whisper"
    assert body["lang"] == "en-IN" and body["engineLang"] == "en"
    text = body["text"].lower()
    assert "savings account" in text and "balance" in text, body["text"]


def test_browser_webm_opus_end_to_end(client, no_cloud_keys):
    res = _post(client, fixture_bytes("speech_en.webm"), mime="audio/webm;codecs=opus", name="speech.webm")
    assert res.status_code == 200, res.text
    assert "savings account" in res.json()["text"].lower()


def test_hindi_is_transcribed_in_devanagari(client, no_cloud_keys):
    res = _post(client, fixture_bytes("speech_hi.wav"), lang="hi-IN")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["engineLang"] == "hi"
    # Whisper's small models default to Urdu script for Hindi; the script prompt fixes that.
    assert DEVANAGARI.search(body["text"]), body["text"]
    assert not re.search(r"[؀-ۿ]", body["text"]), "came back in Perso-Arabic script"


def test_language_auto_detect(client, no_cloud_keys):
    res = _post(client, fixture_bytes("speech_en.webm"), mime="audio/webm", lang="auto")
    assert res.status_code == 200, res.text
    assert res.json()["engineLang"] is None
    assert "savings" in res.json()["text"].lower()


def test_lang_defaults_to_en_in(client, no_cloud_keys):
    res = _post(client, fixture_bytes("speech_en.wav"), lang=None)
    assert res.status_code == 200, res.text
    assert res.json()["lang"] == "en-IN"


def test_noise_without_speech_is_not_given_invented_words(client, no_cloud_keys):
    rng = np.random.default_rng(7)
    hiss = rng.normal(0, 0.01, 16_000 * 3)  # 3 s of quiet room noise, clearly not silence
    res = _post(client, _wav(hiss))
    assert res.status_code == 422, res.text
    assert res.json()["detail"]["code"] == "no-speech"


# --- input validation -------------------------------------------------------

def test_empty_file_rejected(client, no_cloud_keys):
    res = _post(client, b"")
    assert res.status_code == 400
    assert res.json()["detail"]["code"] == "empty-audio"


def test_tiny_file_rejected(client, no_cloud_keys):
    res = _post(client, b"RIFF" + b"\0" * 60)
    assert res.status_code == 400
    assert res.json()["detail"]["code"] == "empty-audio"


def test_digital_silence_reports_muted_mic(client, no_cloud_keys):
    res = _post(client, _wav(np.zeros(16_000 * 2)))
    assert res.status_code == 422
    detail = res.json()["detail"]
    assert detail["code"] == "silent-audio"
    assert "muted" in detail["message"]


def test_garbage_bytes_are_unreadable(client, no_cloud_keys):
    res = _post(client, np.random.default_rng(1).bytes(4096), mime="audio/webm", name="x.webm")
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "unreadable-audio"


def test_oversized_upload_rejected(client, no_cloud_keys):
    res = _post(client, b"\0" * (stt.MAX_AUDIO_BYTES + 1))
    assert res.status_code == 413
    assert res.json()["detail"]["code"] == "audio-too-large"


@pytest.mark.parametrize("lang", ["english please", "../../etc", "hi IN", "1234"])
def test_malformed_language_rejected(client, no_cloud_keys, lang):
    res = _post(client, fixture_bytes("speech_en.wav"), lang=lang)
    assert res.status_code == 400
    assert res.json()["detail"]["code"] == "bad-language"


def test_missing_file_field_is_a_validation_error(client):
    res = client.post("/assistant/transcribe", data={"lang": "en-IN"})
    assert res.status_code == 422


@pytest.mark.parametrize("lang,iso", [("hi-IN", "hi"), ("en-IN", "en"), ("mr-IN", "mr"), ("ta_IN", "ta"), ("TE", "te"), ("auto", None), ("", None)])
def test_base_language(lang, iso):
    assert stt.base_language(lang) == iso


# --- engine selection -------------------------------------------------------

class _Resp:
    def __init__(self, status, payload=None, text=""):
        self.status_code, self._payload, self.text = status, payload or {}, text

    @property
    def ok(self):
        return 200 <= self.status_code < 300

    def json(self):
        return self._payload


def test_status_lists_offline_engine_by_default(client, no_cloud_keys):
    res = client.get("/assistant/transcribe/status")
    assert res.status_code == 200
    assert res.json()["engines"] == ["local-whisper"]
    assert res.json()["localModel"] == config.STT_LOCAL_MODEL


def test_groq_is_preferred_and_gets_the_base_language(client, no_cloud_keys, monkeypatch):
    monkeypatch.setattr(config, "GROQ_API_KEY", "test-groq")
    calls = []

    def fake_post(url, headers=None, files=None, data=None, timeout=None):
        calls.append({"url": url, "auth": headers["Authorization"], "data": data, "file": files["file"]})
        return _Resp(200, {"text": "x", "segments": [
            {"text": " मुझे खाता खोलना है", "no_speech_prob": 0.01},
            {"text": " Thank you.", "no_speech_prob": 0.97},  # Whisper's stock phrase in silence
        ]})

    monkeypatch.setattr(stt.requests, "post", fake_post)
    res = _post(client, fixture_bytes("speech_hi.wav"), lang="hi-IN")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["source"] == "groq-whisper"
    assert body["text"] == "मुझे खाता खोलना है"
    (call,) = calls
    assert call["url"] == stt.GROQ_URL
    assert call["auth"] == "Bearer test-groq"
    assert call["data"]["model"] == "whisper-large-v3-turbo"
    assert call["data"]["language"] == "hi"
    assert call["file"][2] == "audio/wav"


def test_failed_cloud_engine_falls_back_to_offline(client, no_cloud_keys, monkeypatch):
    monkeypatch.setattr(config, "GROQ_API_KEY", "test-groq")
    monkeypatch.setattr(stt.requests, "post", lambda *a, **k: _Resp(503, text="over capacity"))
    res = _post(client, fixture_bytes("speech_en.wav"))
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["source"] == "local-whisper"
    assert "savings account" in body["text"].lower()
    assert body["attempts"][0]["engine"] == "groq-whisper" and "503" in body["attempts"][0]["error"]


def test_gemini_used_when_only_gemini_key_and_webm_converted_to_wav(client, no_cloud_keys, monkeypatch):
    monkeypatch.setattr(config, "GEMINI_API_KEY", "test-gemini")
    seen = []

    def fake_once(model, body):
        seen.append((model, body))
        return _Resp(200, {"candidates": [{"content": {"parts": [{"text": "I want to open a savings account."}]}}]})

    monkeypatch.setattr(llm, "_gemini_once", fake_once)
    res = _post(client, fixture_bytes("speech_en.webm"), mime="audio/webm;codecs=opus", name="s.webm")
    assert res.status_code == 200, res.text
    assert res.json()["source"] == "gemini"
    model, body = seen[0]
    inline = body["contents"][0]["parts"][1]["inline_data"]
    assert inline["mime_type"] == "audio/wav"  # Gemini does not document WebM input
    assert "English" in body["contents"][0]["parts"][0]["text"]


def test_engine_reporting_no_speech_is_trusted(client, no_cloud_keys, monkeypatch):
    monkeypatch.setattr(config, "GEMINI_API_KEY", "test-gemini")
    monkeypatch.setattr(llm, "_gemini_once", lambda m, b: _Resp(200, {"candidates": [{"content": {"parts": [{"text": "<no-speech>"}]}}]}))
    called = []
    monkeypatch.setitem(stt._ENGINES, "local-whisper", lambda a, l: called.append(1) or "invented")
    res = _post(client, fixture_bytes("speech_en.wav"))
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "no-speech"
    assert not called, "must not ask another engine to second-guess 'no speech'"


def test_every_engine_failing_is_reported(client, no_cloud_keys, monkeypatch):
    def boom(audio, lang):
        raise RuntimeError("model download blocked")

    monkeypatch.setitem(stt._ENGINES, "local-whisper", boom)
    res = _post(client, fixture_bytes("speech_en.wav"))
    assert res.status_code == 502
    detail = res.json()["detail"]
    assert detail["code"] == "stt-failed"
    assert detail["attempts"] == [{"engine": "local-whisper", "error": "model download blocked", "ms": detail["attempts"][0]["ms"]}]


def test_no_engine_configured(client, no_cloud_keys, monkeypatch):
    monkeypatch.setattr(config, "STT_LOCAL_ENABLED", False)
    res = _post(client, fixture_bytes("speech_en.wav"))
    assert res.status_code == 503
    assert res.json()["detail"]["code"] == "stt-unavailable"


def test_incompatible_decoder_is_reported_not_blamed_on_the_audio(client, no_cloud_keys, monkeypatch):
    import faster_whisper.audio as fwa

    def mismatched(*a, **k):  # what faster-whisper 1.2 + PyAV 19 does
        raise TypeError("open() got an unexpected keyword argument 'metadata_errors'")

    monkeypatch.setattr(fwa, "decode_audio", mismatched)
    res = _post(client, fixture_bytes("speech_en.wav"))
    assert res.status_code == 502
    detail = res.json()["detail"]
    assert detail["code"] == "stt-failed"
    assert "av<19" in detail["attempts"][0]["error"]


def test_quiet_microphone_speech_is_still_transcribed(client, no_cloud_keys):
    """A low-gain microphone (speech peaking around -40 dBFS) is not 'silent'."""
    from faster_whisper.audio import decode_audio

    speech = decode_audio(str(Path(__file__).parent / "fixtures" / "speech_en.wav"), sampling_rate=16_000)
    quiet = speech / np.max(np.abs(speech)) * 0.01
    res = _post(client, _wav(quiet))
    assert res.status_code == 200, res.text
    assert "savings account" in res.json()["text"].lower()
