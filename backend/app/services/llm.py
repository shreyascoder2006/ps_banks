"""Single LLM gateway. Tries the providers in LLM_ORDER (default: Groq if
GROQ_API_KEY is set, then Gemini if GEMINI_API_KEY is set; the chatbot passes
CHATBOT_LLM_ORDER, which puts the local Ollama model first), otherwise returns None so callers fall back to
their honest rule-based paths. Every caller tags responses with the
`provider` returned here, so the UI always shows which model produced text.
"""
import json
import logging
import time
from typing import Optional

import requests

from ..config import (
    CHATBOT_LLM_ORDER, GEMINI_API_KEY, GROQ_API_KEY, LLM_ORDER, OLLAMA_BASE_MODEL, OLLAMA_ENABLED,
    OLLAMA_KEEP_ALIVE, OLLAMA_MODEL, OLLAMA_TIMEOUT_SECONDS, OLLAMA_URL,
)

log = logging.getLogger("llm")

GEMINI_MODELS = ["gemini-3.6-flash", "gemini-flash-latest", "gemini-2.5-flash"]
_gemini_model: Optional[str] = None
_thinking_supported: Optional[bool] = None


# --- Ollama (local) -----------------------------------------------------------
# Reachability is checked with a short timeout and remembered briefly, so a
# machine without Ollama never waits on it more than once every few seconds.
_ollama_state = {"checked": 0.0, "models": [], "error": None}
_OLLAMA_RECHECK_SECONDS = 15.0


def ollama_status(force: bool = False) -> dict:
    """{"enabled", "reachable", "url", "model", "models", "error"} - model is the one calls will use."""
    if not OLLAMA_ENABLED:
        return {"enabled": False, "reachable": False, "url": OLLAMA_URL, "model": None, "models": [], "error": "disabled"}
    now = time.monotonic()
    if force or now - _ollama_state["checked"] > _OLLAMA_RECHECK_SECONDS:
        try:
            resp = requests.get(f"{OLLAMA_URL}/api/tags", timeout=1.5)
            resp.raise_for_status()
            _ollama_state["models"] = [m.get("name", "") for m in resp.json().get("models", []) if m.get("name")]
            _ollama_state["error"] = None
        except Exception as exc:  # not installed, not running, or another service on that port
            _ollama_state["models"] = []
            _ollama_state["error"] = f"{type(exc).__name__}: {exc}"[:200]
        _ollama_state["checked"] = now
    models = _ollama_state["models"]
    return {
        "enabled": True,
        "reachable": _ollama_state["error"] is None,
        "url": OLLAMA_URL,
        "model": _pick_ollama_model(models),
        "models": models,
        "error": _ollama_state["error"],
    }


def _pick_ollama_model(models: list) -> Optional[str]:
    def find(name):
        wanted = name if ":" in name else f"{name}:latest"
        return next((m for m in models if m == name or m == wanted), None)
    return find(OLLAMA_MODEL) or find(OLLAMA_BASE_MODEL) or (models[0] if models else None)


def _available(name: str) -> bool:
    if name == "groq":
        return bool(GROQ_API_KEY)
    if name == "gemini":
        return bool(GEMINI_API_KEY)
    if name == "ollama":
        return OLLAMA_ENABLED and ollama_status()["model"] is not None
    return False


def provider(order: Optional[list] = None) -> Optional[str]:
    for name in order or LLM_ORDER:
        if _available(name):
            return name
    return None


def chatbot_provider() -> Optional[str]:
    return provider(CHATBOT_LLM_ORDER)


def _ollama(system: str, turns: list, max_tokens: int, temperature: float, json_mode: bool) -> Optional[str]:
    model = ollama_status()["model"]
    if not model:
        raise RuntimeError("no Ollama model installed")
    messages = ([{"role": "system", "content": system}] if system else []) + turns
    body = {
        "model": model,
        "messages": messages,
        "stream": False,
        "keep_alive": OLLAMA_KEEP_ALIVE,  # one model stays warm; reloading it costs seconds on a laptop
        "options": {"temperature": temperature, "num_predict": max_tokens, "num_ctx": 4096},
    }
    if json_mode:
        body["format"] = "json"
    resp = requests.post(f"{OLLAMA_URL}/api/chat", json=body, timeout=OLLAMA_TIMEOUT_SECONDS)
    resp.raise_for_status()
    return (resp.json().get("message") or {}).get("content", "").strip()


def _groq(system: str, turns: list, max_tokens: int, temperature: float, json_mode: bool) -> Optional[str]:
    messages = ([{"role": "system", "content": system}] if system else []) + turns
    body = {"model": "llama-3.3-70b-versatile", "messages": messages, "max_tokens": max_tokens, "temperature": temperature}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    resp = requests.post(
        "https://api.groq.com/openai/v1/chat/completions",
        headers={"Authorization": f"Bearer {GROQ_API_KEY}", "Content-Type": "application/json"},
        json=body, timeout=25,
    )
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"].strip()


def _gemini_once(model: str, body: dict) -> requests.Response:
    # Retry transient overload / rate-limit responses with short backoff.
    for attempt in range(3):
        resp = requests.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            params={"key": GEMINI_API_KEY}, json=body, timeout=40,
        )
        if resp.status_code in (429, 500, 502, 503, 504) and attempt < 2:
            time.sleep(1.5 * (attempt + 1))
            continue
        return resp
    return resp


def _gemini(system: str, turns: list, max_tokens: int, temperature: float, json_mode: bool) -> Optional[str]:
    global _gemini_model, _thinking_supported
    contents = [{"role": "model" if t["role"] == "assistant" else "user", "parts": [{"text": t["content"]}]} for t in turns]
    # Newer Gemini models spend output budget on hidden reasoning; these are
    # short, well-specified tasks so we turn thinking off and give headroom.
    gen = {"maxOutputTokens": max(max_tokens * 4, 1024), "temperature": temperature}
    if json_mode:
        gen["responseMimeType"] = "application/json"
    body = {"contents": contents, "generationConfig": gen}
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}

    candidates = [_gemini_model] if _gemini_model else GEMINI_MODELS
    last_err = None
    for model in candidates:
        for use_thinking_cfg in ([True, False] if _thinking_supported is not False else [False]):
            b = json.loads(json.dumps(body))
            if use_thinking_cfg:
                b["generationConfig"]["thinkingConfig"] = {"thinkingBudget": 0}
            resp = _gemini_once(model, b)
            if resp.status_code == 404:
                last_err = f"{model}: not available"
                break
            if resp.status_code == 400 and use_thinking_cfg:
                _thinking_supported = False
                continue
            if resp.status_code in (401, 403):
                raise RuntimeError(f"{model}: {resp.status_code} {resp.text[:200]}")
            if not resp.ok:
                last_err = f"{model}: {resp.status_code} {resp.text[:200]}"
                break
            data = resp.json()
            cand = (data.get("candidates") or [{}])[0]
            parts = cand.get("content", {}).get("parts", [])
            text = "".join(p.get("text", "") for p in parts).strip()
            if not text:
                last_err = f"{model}: empty response (finishReason={cand.get('finishReason')})"
                break
            _gemini_model = model
            if use_thinking_cfg:
                _thinking_supported = True
            return text
    raise RuntimeError(last_err or "gemini failed")


_CALLS = {"groq": _groq, "gemini": _gemini, "ollama": _ollama}


def complete(system: str, user: str, *, max_tokens: int = 500, temperature: float = 0.2,
             history: Optional[list] = None, json_mode: bool = False,
             order: Optional[list] = None) -> tuple[Optional[str], str]:
    """Returns (text, provider_tag). provider_tag is 'groq' | 'gemini' | 'ollama' |
    'fallback-no-llm-key' | 'fallback-llm-error'. When a provider fails, the next
    available one in the order is tried before giving up."""
    turns = [*(history or []), {"role": "user", "content": user}]
    names = [n for n in (order or LLM_ORDER) if n in _CALLS and _available(n)]
    if not names:
        return None, "fallback-no-llm-key"
    for name in names:
        try:
            text = _CALLS[name](system, turns, max_tokens, temperature, json_mode)
            if text:
                return text, name
        except Exception as exc:
            log.warning("LLM call failed (%s): %s", name, exc)
    return None, "fallback-llm-error"
