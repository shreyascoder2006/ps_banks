import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import CORS_ORIGINS
from .db import init_db, session_scope
from .routers import (
    activity_routes,
    realtime_routes,
    assistant_routes,
    blockchain_routes,
    campaign_routes,
    chat_routes,
    complaints_routes,
    customers,
    forecast_routes,
    outreach_routes,
    segments,
    sentiment_routes,
    trends_routes,
    whatsapp_routes,
)
from .services.churn import get_model_bundle, score_all_customers
from .services.complaints import seed_complaints_if_empty

log = logging.getLogger("aurus")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Train (or load a cached) churn model once at startup instead of on
    # first request, so the first API call isn't slow.
    from .services import events
    import asyncio
    events.bind_loop(asyncio.get_running_loop())
    init_db()
    get_model_bundle()
    with session_scope() as session:
        seed_complaints_if_empty(session)
    # Warm the expensive-to-build data in the background so the first click on
    # each tab is as fast as the tenth (the server is already accepting
    # requests while this runs; whatever isn't ready yet is just computed on demand).
    threading.Thread(target=_warm_caches, name="cache-warmup", daemon=True).start()
    yield


def _warm_caches() -> None:
    from .services.complaint_insights import trends
    from .services.market_sentiment import get_market_sentiment_index
    from .services.segmentation import compute_segments
    from .services.stt import warm_local_model

    def complaint_trends():
        with session_scope() as session:
            trends(session)

    # warm_local_model only loads an already-downloaded offline speech model, and
    # only when no cloud speech-to-text key is set.
    for warm in (score_all_customers, compute_segments, complaint_trends, get_market_sentiment_index, warm_local_model):
        try:
            warm()
        except Exception:  # warming is an optimisation only
            log.exception("cache warm-up step %s failed", getattr(warm, "__name__", warm))


app = FastAPI(title="Aurus API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(customers.router)
app.include_router(segments.router)
app.include_router(forecast_routes.router)
app.include_router(trends_routes.router)
app.include_router(sentiment_routes.router)
app.include_router(complaints_routes.router)
app.include_router(outreach_routes.router)
app.include_router(activity_routes.router)
app.include_router(realtime_routes.router)
app.include_router(assistant_routes.router)
app.include_router(blockchain_routes.router)
app.include_router(campaign_routes.router)
app.include_router(chat_routes.router)
app.include_router(whatsapp_routes.router)


@app.get("/")
def root():
    return {"service": app.title, "status": "ok"}
