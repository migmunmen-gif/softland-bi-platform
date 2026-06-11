"""
Simple in-process TTL cache.

Usage:
    from app.utils.ttl_cache import ttl_cache, invalidate

    @ttl_cache(seconds=300)
    def expensive_query():
        return db.fetch_all()

    invalidate("expensive_query")   # force refresh
"""
from __future__ import annotations
import time
import functools
import threading
from typing import Any

_store: dict[str, tuple[float, Any]] = {}
_lock  = threading.Lock()


def ttl_cache(seconds: int = 60, key: str | None = None):
    """Decorator.  Caches return value for `seconds`.  Thread-safe."""
    def decorator(fn):
        cache_key = key or f"{fn.__module__}.{fn.__qualname__}"

        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            now = time.monotonic()
            with _lock:
                entry = _store.get(cache_key)
                if entry and (now - entry[0]) < seconds:
                    return entry[1]
            result = fn(*args, **kwargs)
            with _lock:
                _store[cache_key] = (time.monotonic(), result)
            return result

        wrapper._cache_key = cache_key  # type: ignore[attr-defined]
        return wrapper
    return decorator


def invalidate(fn_or_key):
    """Remove a cache entry so next call re-fetches."""
    key = getattr(fn_or_key, "_cache_key", fn_or_key)
    with _lock:
        _store.pop(key, None)


def invalidate_all():
    with _lock:
        _store.clear()
