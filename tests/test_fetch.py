from __future__ import annotations

import json

import pytest

from noise_baseline.fetch import ATTEMPTS, Fetcher, FetchError
from noise_baseline.sources import USER_AGENT


def make(tmp_path, responses, **kwargs):
    calls, sleeps = [], []

    def transport(url, headers):
        calls.append((url, headers))
        return responses[min(len(calls), len(responses)) - 1]

    now = [0.0]
    fetcher = Fetcher(tmp_path, transport=transport, sleep=lambda s: (sleeps.append(s), now.__setitem__(0, now[0] + s)), clock=lambda: now[0], **kwargs)
    return fetcher, calls, sleeps


def test_sends_a_descriptive_user_agent_with_no_contact_details(tmp_path):
    fetcher, calls, _ = make(tmp_path, [(200, b"x")])
    fetcher.get("a.txt", "https://example.test/a")
    assert calls[0][1]["User-Agent"] == USER_AGENT
    assert "noise-baseline" in USER_AGENT and "github.com/ACHultman/noise-baseline" in USER_AGENT
    assert "@" not in USER_AGENT


def test_writes_provenance_beside_the_file(tmp_path):
    fetcher, _, _ = make(tmp_path, [(200, b"hello")])
    got = fetcher.get("a.txt", "https://example.test/a", {"select": "x,y"})
    meta = json.loads((tmp_path / "a.txt.meta.json").read_text())
    assert meta["url"] == "https://example.test/a?select=x%2Cy"
    assert meta["bytes"] == 5
    assert meta["sha256"] == "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
    assert got.sha256 == meta["sha256"] and not got.from_cache


def test_second_call_uses_the_cache_and_makes_no_request(tmp_path):
    fetcher, calls, _ = make(tmp_path, [(200, b"hello")])
    fetcher.get("a.txt", "https://example.test/a")
    again = fetcher.get("a.txt", "https://example.test/a")
    assert again.from_cache and len(calls) == 1


def test_cache_is_not_used_for_a_different_url_or_when_refreshing(tmp_path):
    fetcher, calls, _ = make(tmp_path, [(200, b"hello")])
    fetcher.get("a.txt", "https://example.test/a")
    fetcher.get("a.txt", "https://example.test/b")
    assert len(calls) == 2
    fresh, calls2, _ = make(tmp_path, [(200, b"hello")], refresh=True)
    fresh.get("a.txt", "https://example.test/b")
    assert len(calls2) == 1


def test_requests_are_spaced_out(tmp_path):
    fetcher, _, sleeps = make(tmp_path, [(200, b"x")], delay_s=1.1)
    fetcher.get("a", "https://example.test/a")
    fetcher.get("b", "https://example.test/b")
    fetcher.get("c", "https://example.test/c")
    assert sleeps == [1.1, 1.1]


def test_a_refusal_is_not_retried(tmp_path):
    fetcher, calls, _ = make(tmp_path, [(403, b"no")])
    with pytest.raises(FetchError, match="HTTP 403"):
        fetcher.get("a", "https://example.test/a")
    assert len(calls) == 1
    assert not (tmp_path / "a").exists()


def test_server_errors_are_retried_then_given_up_on(tmp_path):
    fetcher, calls, _ = make(tmp_path, [(503, b"")])
    with pytest.raises(FetchError, match="gave up"):
        fetcher.get("a", "https://example.test/a")
    assert len(calls) == ATTEMPTS
    recovering, calls2, _ = make(tmp_path, [(500, b""), (200, b"ok")])
    assert recovering.get("b", "https://example.test/b").size == 2
    assert len(calls2) == 2
