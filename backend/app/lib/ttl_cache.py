"""Tiny TTL memoization decorator with stale-while-revalidate.

score_all_customers() re-runs RandomForest.predict_proba on all 10,000
rows plus 4 DB round trips; external calls (Gemini, pytrends, yfinance) are
similarly expensive. A short TTL keeps data feeling live while cutting
repeat-request latency to near zero.

Stale-while-revalidate: once a value is older than `seconds` the *old* value
is still returned immediately and a single background thread refreshes it, so
a page switch never waits for a recompute (only the very first call, or the
first call after an explicit cache_clear(), computes inline). Anything that
changes the underlying data calls cache_clear() right after the write, so a
write is always reflected on the very next request.
"""
import threading
import time
from functools import wraps


def ttl_cache(seconds: float, stale_while_revalidate: bool = False, max_stale: float = 600):
    def decorator(fn):
        store: dict = {}
        lock = threading.Lock()
        refreshing: set = set()

        def _refresh(key, args, kwargs):
            try:
                result = fn(*args, **kwargs)
                with lock:
                    # a cache_clear() while we were computing means the data
                    # changed under us - don't resurrect the stale result
                    if key in refreshing:
                        store[key] = (time.monotonic(), result)
            except Exception:
                pass  # keep serving the old value; the next call retries
            finally:
                with lock:
                    refreshing.discard(key)

        @wraps(fn)
        def wrapper(*args, **kwargs):
            key = (args, tuple(sorted(kwargs.items())))
            now = time.monotonic()
            hit = store.get(key)
            if hit is not None:
                age = now - hit[0]
                if age < seconds:
                    return hit[1]
                if stale_while_revalidate and age < max_stale:
                    with lock:
                        start = key not in refreshing
                        if start:
                            refreshing.add(key)
                    if start:
                        threading.Thread(target=_refresh, args=(key, args, kwargs), daemon=True).start()
                    return hit[1]
            result = fn(*args, **kwargs)
            store[key] = (time.monotonic(), result)
            return result

        def cache_clear():
            with lock:
                store.clear()
                refreshing.clear()

        wrapper.cache_clear = cache_clear
        return wrapper
    return decorator
