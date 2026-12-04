import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

FIXTURES = Path(__file__).resolve().parent / "fixtures"


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    # No `with`: the app's startup (model training, cache warm-up, network calls)
    # is not needed by the endpoints under test.
    return TestClient(app)


@pytest.fixture
def no_cloud_keys(monkeypatch):
    """Behave like the default local setup: no Groq/Gemini key, offline engine on."""
    from app import config
    from app.services import llm

    for mod in (config, llm):
        monkeypatch.setattr(mod, "GROQ_API_KEY", "")
        monkeypatch.setattr(mod, "GEMINI_API_KEY", "")
        monkeypatch.setattr(mod, "OLLAMA_ENABLED", False)  # a local Ollama must not change offline answers
    monkeypatch.setattr(config, "STT_LOCAL_ENABLED", True)


def fixture_bytes(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()
