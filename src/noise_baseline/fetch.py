"""A polite HTTP client: one request at a time, spaced out, cached on disk.

Each cached file sits beside a `.meta.json` that records where it came from,
when, how large it is and its SHA-256. A cached file is reused until asked
otherwise, so repeated runs do not ask the portal for the same bytes twice.
"""

from __future__ import annotations

import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from .sources import USER_AGENT

POLITE_DELAY_S = 1.1
TIMEOUT_S = 600
ATTEMPTS = 3

# (url, headers) -> (status, body). Tests pass a fake.
Transport = Callable[[str, dict[str, str]], tuple[int, bytes]]


class FetchError(RuntimeError):
    """The source could not be read. Nothing is published."""


def _urllib_transport(url: str, headers: dict[str, str]) -> tuple[int, bytes]:
    request = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()


@dataclass
class Fetched:
    path: Path
    url: str
    retrieved_at: str
    sha256: str
    size: int
    from_cache: bool

    def provenance(self) -> dict[str, object]:
        return {
            "url": self.url,
            "retrieved_at": self.retrieved_at,
            "sha256": self.sha256,
            "bytes": self.size,
        }


class Fetcher:
    def __init__(
        self,
        cache_dir: Path,
        *,
        transport: Transport | None = None,
        refresh: bool = False,
        delay_s: float = POLITE_DELAY_S,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.cache_dir = cache_dir
        self.transport = transport or _urllib_transport
        self.refresh = refresh
        self.delay_s = delay_s
        self._sleep = sleep
        self._clock = clock
        self._last_request: float | None = None
        self.requests_made = 0

    def _wait(self) -> None:
        if self._last_request is not None:
            remaining = self.delay_s - (self._clock() - self._last_request)
            if remaining > 0:
                self._sleep(remaining)

    def get(
        self,
        name: str,
        url: str,
        params: dict[str, str] | None = None,
        *,
        accept: str | None = None,
        cache: bool = True,
    ) -> Fetched:
        """Fetch `url` into the cache as `name`, or return the cached copy."""
        full_url = url + ("?" + urllib.parse.urlencode(params) if params else "")
        path = self.cache_dir / name
        meta_path = self.cache_dir / (name + ".meta.json")
        if cache and not self.refresh and path.exists() and meta_path.exists():
            meta = json.loads(meta_path.read_text())
            if meta.get("url") == full_url:
                return Fetched(path, full_url, meta["retrieved_at"], meta["sha256"], meta["bytes"], True)

        headers = {"User-Agent": USER_AGENT}
        if accept:
            headers["Accept"] = accept
        last = "no attempt made"
        for attempt in range(ATTEMPTS):
            self._wait()
            try:
                status, body = self.transport(full_url, headers)
            except OSError as error:
                status, body, last = 0, b"", f"{type(error).__name__}: {error}"
            finally:
                self._last_request = self._clock()
                self.requests_made += 1
            if status == 200:
                break
            if status:
                last = f"HTTP {status}"
            # A refusal is an answer. Only server trouble is worth a second try.
            if status and status < 500 and status != 429:
                raise FetchError(f"{full_url}: {last}")
            self._sleep(self.delay_s * (2 ** (attempt + 1)))
        else:
            raise FetchError(f"{full_url}: gave up after {ATTEMPTS} attempts ({last})")

        self.cache_dir.mkdir(parents=True, exist_ok=True)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        fetched = Fetched(
            path=path,
            url=full_url,
            retrieved_at=datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            sha256=hashlib.sha256(body).hexdigest(),
            size=len(body),
            from_cache=False,
        )
        meta_path.write_text(json.dumps(fetched.provenance(), indent=2) + "\n")
        return fetched


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()
