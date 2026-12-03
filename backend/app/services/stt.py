"""Server-side speech-to-text, used when the browser's own recogniser fails.

The voice buttons first try the browser's Web Speech API. That service is
missing or silently broken in many setups (Brave, Electron/IDE webviews,
privacy flags, networks that block Google's speech endpoint): it starts,
"hears" audio, then ends with no words and no error. The browser therefore
also records the microphone, and when its recogniser comes back empty it
posts that recording here.

Engines, tried in this order (an engine that errors falls through to the next):

  1. Groq Whisper (`whisper-large-v3-turbo`)  - when GROQ_API_KEY is set
  2. Gemini audio understanding               - when GEMINI_API_KEY is set
  3. local faster-whisper (offline, CPU int8) - when the package is installed;
     the model (STT_LOCAL_MODEL, default "base", ~140 MB) is downloaded once
     on first use and then kept in memory.

Nothing here ever invents text: empty or undecodable audio, silence and
"no engine available" are reported as structured errors with a `code` the
browser turns into a specific message.
"""
from __future__ import annotations

import base64
import io
import logging
import re
import threading
import time
import wave
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Optional

import requests

from .. import config

log = logging.getLogger("stt")

MAX_AUDIO_BYTES = 15 * 1024 * 1024  # ~15 minutes of Opus; far beyond one spoken turn
MIN_AUDIO_BYTES = 256  # smaller than any container header plus one audio frame
SAMPLE_RATE = 16_000
# Peak amplitude (float PCM, full scale = 1.0) below which a recording is
# treated as digital silence: a muted, disconnected or wrong input device.
# (About -70 dBFS: far below the noise floor of any working microphone, so a
# quiet voice on a low-gain microphone is still transcribed.)
SILENT_PEAK = 0.0003
# Quiet recordings are boosted to this peak before the offline model sees them.
TARGET_PEAK = 0.5
MAX_GAIN = 60.0

GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
GROQ_MODEL = "whisper-large-v3-turbo"
# Formats Gemini documents for inline audio. Anything else (e.g. the browser's
# audio/webm) is converted to 16 kHz WAV first when PyAV is available.
GEMINI_AUDIO_TYPES = {"audio/wav", "audio/x-wav", "audio/mp3", "audio/mpeg", "audio/aiff", "audio/aac", "audio/ogg", "audio/flac"}

_LANG_RE = re.compile(r"^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*$")
LANGUAGE_NAMES = {
    "en": "English", "hi": "Hindi", "mr": "Marathi", "ta": "Tamil", "te": "Telugu", "bn": "Bengali",
    "gu": "Gujarati", "kn": "Kannada", "ml": "Malayalam", "pa": "Punjabi", "ur": "Urdu", "or": "Odia",
}
# Whisper often writes Hindi in Urdu (Perso-Arabic) script. A one-word greeting in
# the expected script as the decoding prompt fixes the script without steering the
# words (a longer prompt tends to leak into the transcript).
SCRIPT_PROMPTS = {
    "hi": "नमस्ते।", "mr": "नमस्कार।", "bn": "নমস্কার।", "gu": "નમસ્તે.", "pa": "ਸਤ ਸ੍ਰੀ ਅਕਾਲ।",
    "ta": "வணக்கம்.", "te": "నమస్కారం.", "kn": "ನಮಸ್ಕಾರ.", "ml": "നമസ്കാരം.",
}


def _strip_prompt_echo(text: str, lang: Optional[str]) -> str:
    """If the engine only returned the steering greeting back, nothing was said."""
    prompt = SCRIPT_PROMPTS.get(lang or "")
    if prompt and re.sub(r"[\s.।,!?]", "", text) == re.sub(r"[\s.।,!?]", "", prompt):
        return ""
    return text


class STTError(Exception):
    """An expected failure, returned to the client as {code, message, attempts}."""

    def __init__(self, status_code: int, code: str, message: str, attempts: Optional[list] = None):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.attempts = attempts or []

    def detail(self) -> dict:
        return {"code": self.code, "message": self.message, "attempts": self.attempts}


class _NoSpeech(Exception):
    """The engine processed the audio fine but found no words in it."""


class _Unreadable(Exception):
    """The audio bytes could not be decoded."""


class _DecoderBroken(Exception):
    """The decoder library itself is unusable (e.g. a PyAV release faster-whisper doesn't support)."""


@dataclass
class _Audio:
    data: bytes
    mime: str
    filename: str
    _pcm: Optional[object] = field(default=None, repr=False)  # numpy float32 @16 kHz, decoded lazily

    def pcm(self):
        """Decode to mono float32 at 16 kHz (needs PyAV, which faster-whisper brings)."""
        if self._pcm is None:
            from faster_whisper.audio import decode_audio  # imported lazily: optional dependency

            try:
                self._pcm = decode_audio(io.BytesIO(self.data), sampling_rate=SAMPLE_RATE)
            except TypeError as exc:
                # Bad audio raises PyAV errors; a TypeError means an API mismatch
                # (faster-whisper 1.2 + PyAV 19: "unexpected keyword 'metadata_errors'").
                raise _DecoderBroken(f"audio decoder unusable ({exc}); install av<19") from exc
            except Exception as exc:  # PyAV raises many different error types for bad input
                raise _Unreadable(f"could not decode {self.mime or 'audio'}: {exc}") from exc
        return self._pcm

    def as_wav(self) -> bytes:
        import numpy as np

        pcm = np.clip(self.pcm(), -1.0, 1.0)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SAMPLE_RATE)
            w.writeframes((pcm * 32767).astype("<i2").tobytes())
        return buf.getvalue()


def base_language(lang: Optional[str]) -> Optional[str]:
    """'hi-IN' -> 'hi'. 'auto' or empty -> None (let the engine detect it)."""
    if not lang or lang.strip().lower() in {"auto", "detect"}:
        return None
    lang = lang.strip()
    if not _LANG_RE.match(lang):
        raise STTError(400, "bad-language", f"'{lang[:20]}' is not a language code like en-IN or hi-IN.")
    return re.split(r"[-_]", lang)[0].lower()


def _local_available() -> bool:
    if not config.STT_LOCAL_ENABLED:
        return False
    try:
        import faster_whisper  # noqa: F401
    except ImportError:
        return False
    return True


def engines() -> list[str]:
    """Engines that would be tried, in order, with the current configuration."""
    chain = []
    if config.GROQ_API_KEY:
        chain.append("groq-whisper")
    if config.GEMINI_API_KEY:
        chain.append("gemini")
    if _local_available():
        chain.append("local-whisper")
    return chain


# --- engines --------------------------------------------------------------

def _groq(audio: _Audio, lang: Optional[str]) -> str:
    data = {"model": GROQ_MODEL, "response_format": "verbose_json", "temperature": "0"}
    if lang:
        data["language"] = lang
        if lang in SCRIPT_PROMPTS:
            data["prompt"] = SCRIPT_PROMPTS[lang]
    resp = requests.post(
        GROQ_URL,
        headers={"Authorization": f"Bearer {config.GROQ_API_KEY}"},
        files={"file": (audio.filename, audio.data, audio.mime or "application/octet-stream")},
        data=data,
        timeout=60,
    )
    if not resp.ok:
        raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:200]}")
    body = resp.json()
    segments = body.get("segments")
    if segments:
        # Whisper "hears" stock phrases in silence; drop segments it is itself
        # confident contain no speech.
        text = " ".join(s.get("text", "").strip() for s in segments if s.get("no_speech_prob", 0) < 0.6)
    else:
        text = body.get("text", "")
    text = _strip_prompt_echo(text, lang)
    if not text.strip():
        raise _NoSpeech()
    return text


def _gemini(audio: _Audio, lang: Optional[str]) -> str:
    from .llm import GEMINI_MODELS, _gemini_once

    mime = (audio.mime or "").split(";")[0].strip().lower()
    payload = audio.data
    if mime not in GEMINI_AUDIO_TYPES:
        try:
            payload, mime = audio.as_wav(), "audio/wav"
        except (ImportError, _DecoderBroken):
            pass  # no usable decoder: send the original and let Gemini try
    hint = f" The speaker is most likely using {LANGUAGE_NAMES.get(lang, lang)}." if lang else ""
    prompt = (
        "Transcribe the speech in this audio exactly as spoken, in the original language and script."
        f"{hint} Output only the transcript, no quotes, labels or translation. "
        "If there is no intelligible speech, output exactly: <no-speech>"
    )
    body = {
        "contents": [{"role": "user", "parts": [
            {"text": prompt},
            {"inline_data": {"mime_type": mime or "audio/webm", "data": base64.b64encode(payload).decode("ascii")}},
        ]}],
        "generationConfig": {"temperature": 0, "maxOutputTokens": 2048},
    }
    last = "no Gemini model available"
    for model in GEMINI_MODELS:
        resp = _gemini_once(model, body)
        if resp.status_code == 404:
            last = f"{model}: not available"
            continue
        if not resp.ok:
            raise RuntimeError(f"{model}: HTTP {resp.status_code}: {resp.text[:200]}")
        cand = (resp.json().get("candidates") or [{}])[0]
        text = "".join(p.get("text", "") for p in cand.get("content", {}).get("parts", [])).strip()
        if not text or "<no-speech>" in text:
            raise _NoSpeech()
        return text
    raise RuntimeError(last)


_model_lock = threading.Lock()


@lru_cache(maxsize=1)
def _whisper_model():
    from faster_whisper import WhisperModel

    started = time.monotonic()
    model = WhisperModel(config.STT_LOCAL_MODEL, device="cpu", compute_type="int8")
    log.info("local Whisper model %r ready in %.1fs", config.STT_LOCAL_MODEL, time.monotonic() - started)
    return model


def local_model():
    # lru_cache alone would let two first requests load the model twice.
    with _model_lock:
        return _whisper_model()


def local_model_loaded() -> bool:
    return _whisper_model.cache_info().currsize > 0


def _normalised(pcm):
    """Lift a quiet recording (low-gain or distant microphone) to a normal level."""
    import numpy as np

    peak = float(np.max(np.abs(pcm))) if pcm.size else 0.0
    if 0.0 < peak < TARGET_PEAK:
        return pcm * min(TARGET_PEAK / peak, MAX_GAIN)
    return pcm


def _local(audio: _Audio, lang: Optional[str]) -> str:
    pcm = _normalised(audio.pcm())
    model = local_model()
    if lang and lang not in model.supported_languages:
        lang = None  # unknown to Whisper: auto-detect rather than fail
    segments, _info = model.transcribe(
        pcm,
        language=lang,
        beam_size=5,
        vad_filter=True,  # skip silence instead of hallucinating words into it
        condition_on_previous_text=False,
        initial_prompt=SCRIPT_PROMPTS.get(lang or ""),
    )
    text = " ".join(
        s.text.strip() for s in segments if not (s.no_speech_prob > 0.6 and s.avg_logprob < -1.0)
    )
    text = _strip_prompt_echo(text, lang)
    if not text.strip():
        raise _NoSpeech()
    return text


_ENGINES = {"groq-whisper": _groq, "gemini": _gemini, "local-whisper": _local}


# --- entry point ----------------------------------------------------------

def transcribe(data: bytes, mime: str = "", filename: str = "speech.webm", lang: str = "en-IN") -> dict:
    """Transcribe one recorded utterance. Returns {text, source, lang, engineLang, attempts, ms}
    or raises STTError."""
    started = time.monotonic()
    iso = base_language(lang)
    if not data:
        raise STTError(400, "empty-audio", "The recording is empty: no audio reached the server.")
    if len(data) < MIN_AUDIO_BYTES:
        raise STTError(400, "empty-audio", f"The recording is only {len(data)} bytes, too short to contain speech.")
    if len(data) > MAX_AUDIO_BYTES:
        raise STTError(413, "audio-too-large", "The recording is larger than 15 MB. Keep voice turns under a few minutes.")

    audio = _Audio(data=data, mime=mime or "", filename=filename or "speech.webm")

    # When a decoder is installed, reject undecodable or digitally silent audio up
    # front: no engine can transcribe it, and cloud engines tend to "hear" words in it.
    try:
        import numpy as np

        pcm = audio.pcm()
        if pcm.size == 0:
            raise STTError(422, "unreadable-audio", "The recording contains no audio samples.")
        if float(np.max(np.abs(pcm))) < SILENT_PEAK:
            raise STTError(
                422, "silent-audio",
                "The recording is silent. The microphone is probably muted, or the wrong input device is selected.",
            )
    except (ImportError, _DecoderBroken) as exc:
        # No usable local decoder: leave format checks to the engines (the local
        # engine then reports the decoder problem in `attempts`).
        if isinstance(exc, _DecoderBroken):
            log.error("speech-to-text: %s", exc)
    except _Unreadable as exc:
        raise STTError(422, "unreadable-audio", "The recording could not be decoded as audio.", [{"engine": "decoder", "error": str(exc)[:200]}])

    chain = engines()
    if not chain:
        raise STTError(
            503, "stt-unavailable",
            "No speech-to-text engine is configured on the server. Set GROQ_API_KEY or GEMINI_API_KEY, "
            "or install faster-whisper (pip install -r requirements.txt).",
        )

    attempts = []
    heard_nothing = False
    for name in chain:
        t0 = time.monotonic()
        try:
            text = _ENGINES[name](audio, iso)
        except _NoSpeech:
            # A working engine found no words: trust it rather than asking another
            # engine, which might hallucinate some.
            attempts.append({"engine": name, "error": "no speech found", "ms": round((time.monotonic() - t0) * 1000)})
            heard_nothing = True
            break
        except _Unreadable as exc:
            raise STTError(422, "unreadable-audio", "The recording could not be decoded as audio.",
                           [*attempts, {"engine": name, "error": str(exc)[:200]}])
        except Exception as exc:
            log.warning("speech-to-text engine %s failed: %s", name, exc)
            attempts.append({"engine": name, "error": str(exc)[:200], "ms": round((time.monotonic() - t0) * 1000)})
            continue
        attempts.append({"engine": name, "ok": True, "ms": round((time.monotonic() - t0) * 1000)})
        return {
            "text": re.sub(r"\s+", " ", text).strip(),
            "source": name,
            "lang": lang,
            "engineLang": iso,
            "attempts": attempts,
            "ms": round((time.monotonic() - started) * 1000),
        }

    if heard_nothing:
        raise STTError(422, "no-speech", "No words could be made out in the recording.", attempts)
    raise STTError(502, "stt-failed", "Every speech-to-text engine failed. See attempts for details.", attempts)


def status() -> dict:
    return {
        "engines": engines(),
        "localModel": config.STT_LOCAL_MODEL if _local_available() else None,
        "localModelLoaded": local_model_loaded(),
    }


def warm_local_model() -> None:
    """Load the offline model in the background, but only if it is the engine that
    would be used and it is already downloaded (never start a download at boot)."""
    if engines()[:1] != ["local-whisper"]:
        return
    try:
        from faster_whisper.utils import download_model

        download_model(config.STT_LOCAL_MODEL, local_files_only=True)
    except Exception:
        return  # not downloaded yet: it is fetched on the first fallback request
    local_model()
