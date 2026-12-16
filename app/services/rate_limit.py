from collections import defaultdict, deque
import math
import time

from fastapi import HTTPException, Request, status


class SlidingWindowRateLimiter:
    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self.enabled: bool = True

    def reset(self) -> None:
        self._buckets.clear()

    def _resolve_client_key(self, request: Request, scope: str) -> str:
        forwarded_for = request.headers.get("x-forwarded-for", "").strip()
        if forwarded_for:
            client_ip = forwarded_for.split(",")[0].strip() or "unknown"
        elif request.client and request.client.host:
            client_ip = request.client.host
        else:
            client_ip = "unknown"
        return f"{scope}:{client_ip}"

    def check_or_raise(
        self,
        request: Request,
        scope: str,
        max_requests: int,
        window_seconds: int,
    ) -> None:
        if not self.enabled:
            return

        now = time.monotonic()
        cutoff = now - window_seconds
        key = self._resolve_client_key(request, scope)
        bucket = self._buckets[key]

        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= max_requests:
            retry_after = max(1, math.ceil(window_seconds - (now - bucket[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many authentication attempts. Please try again shortly.",
                headers={"Retry-After": str(retry_after)},
            )

        bucket.append(now)


auth_rate_limiter = SlidingWindowRateLimiter()
