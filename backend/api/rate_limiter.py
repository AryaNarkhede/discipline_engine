"""Per-user sliding-window rate limiter with Redis support and in-memory fallback."""

from collections import defaultdict, deque
import threading
import time
from typing import Callable

from fastapi import Depends, HTTPException, Request, Response, status

from backend.config import get_settings


class SlidingWindowRateLimiter:
    """Thread-safe sliding-window rate limiter (Redis sorted set or in-memory deque)."""

    def __init__(self, redis_url: str | None = None) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._redis = None
        if redis_url:
            try:
                import redis

                client = redis.Redis.from_url(redis_url, decode_responses=True)
                client.ping()
                self._redis = client
            except Exception:
                # Fall back gracefully to in-memory limiter if Redis is unreachable.
                self._redis = None

    def reset(self) -> None:
        """Clear in-memory rate-limit state (useful for test isolation)."""
        with self._lock:
            self._buckets.clear()

    def check(self, key: str, limit: int, window_sec: int = 60) -> tuple[bool, int, int]:
        """
        Check and record a request against `key`.
        Returns (allowed, remaining, retry_after_sec).
        """
        now = time.time()
        cutoff = now - window_sec

        if self._redis is not None:
            try:
                pipe = self._redis.pipeline()
                pipe.zremrangebyscore(key, 0, cutoff)
                pipe.zcard(key)
                pipe.zadd(key, {f"{now}": now})
                pipe.expire(key, window_sec + 1)
                _, current_count, _, _ = pipe.execute()
                if current_count >= limit:
                    # Remove the optimistic entry we just added when over limit.
                    self._redis.zrem(key, f"{now}")
                    return False, 0, window_sec
                return True, max(0, limit - int(current_count) - 1), 0
            except Exception:
                pass

        with self._lock:
            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= limit:
                retry_after = max(1, int(window_sec - (now - q[0])))
                return False, 0, retry_after
            q.append(now)
            remaining = max(0, limit - len(q))
            return True, remaining, 0


_rate_limiter = SlidingWindowRateLimiter(get_settings().redis_url)


def get_rate_limiter() -> SlidingWindowRateLimiter:
    return _rate_limiter


def rate_limit_dependency(
    scope: str,
    limit_fn: Callable[[], int],
    window_sec: int = 60,
):
    """Build a FastAPI dependency enforcing per-user/IP sliding-window rate limits."""

    def _checker(request: Request, response: Response) -> None:
        limit = max(1, limit_fn())
        # Prefer authenticated subject when present, otherwise client IP.
        auth_header = request.headers.get("authorization", "")
        ident = auth_header[-24:] if auth_header else (request.client.host if request.client else "unknown")
        key = f"rl:{scope}:{ident}"
        allowed, remaining, retry_after = _rate_limiter.check(key, limit=limit, window_sec=window_sec)
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Rate limit exceeded for '{scope}'. Retry in {retry_after}s.",
                headers={"Retry-After": str(retry_after)},
            )

    return Depends(_checker)
