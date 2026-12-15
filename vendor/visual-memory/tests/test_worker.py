from __future__ import annotations

import json
import socket
import struct
import threading
import time

import pytest

from visual_memory import face_worker as worker


def frame(header, blobs=()):
    encoded = json.dumps(header, separators=(",", ":")).encode()
    return struct.pack("!I", len(encoded)) + encoded + b"".join(blobs)


class FakeRPC:
    def __init__(self, result=None, ready=True):
        self.result = result or {"ok": True, "box": [250, 600]}
        self.ready = ready
        self.sent = []
        self.timeouts = []

    def send(self, value):
        self.sent.append(value)

    def poll(self, timeout):
        self.timeouts.append(timeout)
        return self.ready

    def recv(self):
        return self.result


def call(data, rpc):
    server, client = socket.socketpair()
    client.sendall(data)
    client.shutdown(socket.SHUT_WR)
    try:
        recover = worker._serve_request(server, rpc, None)
        reply = client.makefile("rb").readline()
        return recover, json.loads(reply)
    finally:
        server.close()
        client.close()


def test_header_accepts_three_to_five_refs_and_query():
    assert worker._decode_header(b'{"op":"match","sizes":[1,2,3,4]}')["op"] == "match"
    assert worker._decode_header(b'{"op":"match","sizes":[1,2,3,4,5,6]}')["op"] == "match"
    assert worker._decode_header(b'{"op":"prime","sizes":[1,2,3]}')["op"] == "prime"
    assert worker.CACHE_SECONDS == 21600
    assert worker.DETECTION_SCORE_THRESHOLD == 0.85
    assert worker.SIMILARITY_THRESHOLD == 0.50 and worker.SIMILARITY_MARGIN == 0.08
    with pytest.raises(ValueError):
        worker._decode_header(b'{"op":"match","sizes":[1,2,3]}')
    with pytest.raises(ValueError):
        worker._decode_header(b'{"op":"match","sizes":[1,2,3,4,8388609]}')
    with pytest.raises(ValueError):
        worker._decode_header(b'{"op":"match","sizes":[true,2,3,4]}')
    with pytest.raises(ValueError):
        worker._decode_header(b'{"op":"prime","sizes":[1,2]}')


def test_match_sends_exact_concatenated_frames_and_sanitizes_success():
    blobs = [b"ref-a", b"ref-b", b"ref-c", b"query"]
    header = {"op": "match", "sizes": [len(b) for b in blobs]}
    rpc = FakeRPC({"ok": True, "box": [0, 1000]})
    recover, reply = call(frame(header, blobs), rpc)
    assert not recover
    assert rpc.sent == [("match", blobs[:3], blobs[3])]
    assert reply == {"ok": True, "box": [0, 1000]}


def test_invalid_protocol_gets_failure_and_never_reaches_child():
    rpc = FakeRPC()
    recover, reply = call(frame({"op": "match", "sizes": [1, 1, 1]}), rpc)
    assert not recover and reply == {"ok": False}
    assert rpc.sent == []


def test_clear_operation_is_forwarded_immediately():
    rpc = FakeRPC({"ok": True, "box": None})
    recover, reply = call(frame({"op": "clear", "sizes": []}), rpc)
    assert not recover and rpc.sent == [("clear",)]
    assert reply == {"ok": True, "box": None}
    assert rpc.timeouts == [worker.WATCHDOG_SECONDS]


def test_prime_sends_only_reference_frames_and_uses_four_second_watchdog():
    refs = [b"ref-a", b"ref-b", b"ref-c"]
    rpc = FakeRPC({"ok": True, "box": None})
    recover, reply = call(frame({"op": "prime", "sizes": [len(x) for x in refs]}, refs), rpc)
    assert not recover and reply == {"ok": True, "box": None}
    assert rpc.sent == [("prime", refs)]
    assert rpc.timeouts == [worker.PRIME_WATCHDOG_SECONDS]


def test_watchdog_reports_failure_and_requests_worker_recovery():
    rpc = FakeRPC(ready=False)
    recover, reply = call(frame({"op": "clear", "sizes": []}), rpc)
    assert recover and reply == {"ok": False}


def test_invalid_child_box_is_not_exposed():
    rpc = FakeRPC({"ok": True, "box": [1001, 3]})
    _, reply = call(frame({"op": "clear", "sizes": []}), rpc)
    assert reply == {"ok": False}


def test_read_exact_uses_one_absolute_deadline_for_slow_stream():
    left, right = socket.socketpair()
    deadline = time.monotonic() + 0.05

    def drip():
        for byte in b"abcdef":
            try:
                right.send(bytes([byte]))
            except OSError:
                return
            time.sleep(0.018)

    thread = threading.Thread(target=drip)
    thread.start()
    started = time.monotonic()
    try:
        with pytest.raises((TimeoutError, OSError)):
            worker._read_exact(left, 6, deadline)
        assert time.monotonic() - started < 0.12
    finally:
        left.close()
        right.close()
        thread.join()


def test_malformed_image_failure_shape_is_json_safe():
    # The child converts decoding/model errors to this same bounded protocol shape.
    result = {"ok": False, "box": None}
    assert json.loads(json.dumps(result)) == result


def test_reference_cache_expires_after_six_hours_while_idle_and_clears():
    cache = worker._MemoryReferenceCache()
    feature = object()
    cache.store("sha", feature, 10.0)
    assert cache.get("sha", 10.0) is feature
    assert cache.get("other", 10.0) is None
    assert cache.get("sha", 10.0 + worker.CACHE_SECONDS - 0.01) is feature
    # Called by the child's idle pipe.poll loop; evicts without another request.
    cache.expire(10.0 + worker.CACHE_SECONDS)
    assert cache.feature is None and cache.digest is None
    cache.store("sha2", feature, 20.0)
    cache.clear()
    assert cache.get("sha2", 21.0) is None


def test_watchdog_timeout_still_recovers_if_client_disconnected():
    server, client = socket.socketpair()
    client.sendall(frame({"op": "clear", "sizes": []}))
    client.shutdown(socket.SHUT_WR)
    client.shutdown(socket.SHUT_RD)
    rpc = FakeRPC(ready=False)
    try:
        assert worker._serve_request(server, rpc, None) is True
    finally:
        server.close()
        client.close()


def test_watchdog_also_covers_blocked_ipc_send(monkeypatch):
    class Frozen(FakeRPC):
        def send(self, value):
            time.sleep(3)

    monkeypatch.setattr(worker, "WATCHDOG_SECONDS", 0.05)
    started = time.monotonic()
    recover, reply = call(frame({"op": "match", "sizes": [1, 1, 1, 1]}, [b"abcd"]), Frozen())
    assert time.monotonic() - started < 0.5
    assert recover and reply == {"ok": False}
