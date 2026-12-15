"""Standalone, bounded face matching worker for the private Unix socket.

This process reads only request bytes. It never reads a portrait album, writes
features, or logs image data or scores. Inference runs in a replaceable child so
an overlong or crashed ONNX request can be killed without losing the socket.
"""

from __future__ import annotations

import hashlib
import json
import multiprocessing as mp
import os
import signal
import socket
import struct
import time
from pathlib import Path
from typing import Any

SOCKET_PATH = "score.sock"
MODEL_DETECT = "face_detection_yunet_2023mar.onnx"
MODEL_RECOGNIZE = "face_recognition_sface_2021dec.onnx"
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_HEADER_BYTES = 1024
MAX_REQUEST_BYTES = 6 * MAX_IMAGE_BYTES
MIN_REFERENCES = 3
MAX_REFERENCES = 5
WATCHDOG_SECONDS = 1.35
PRIME_WATCHDOG_SECONDS = 4.0
CACHE_SECONDS = 6 * 60 * 60.0
DETECTION_SCORE_THRESHOLD = 0.85
FACE_LIMIT = 6
SIMILARITY_THRESHOLD = 0.50
SIMILARITY_MARGIN = 0.08


class _MemoryReferenceCache:
    """One consented reference centroid with a fixed, memory-only lifetime."""

    def __init__(self) -> None:
        self.digest: str | None = None
        self.expires_at = 0.0
        self.feature = None

    def get(self, digest: str, now: float):
        self.expire(now)
        if self.digest == digest:
            return self.feature
        return None

    def store(self, digest: str, feature, now: float) -> None:
        self.digest = digest
        self.feature = feature
        self.expires_at = now + CACHE_SECONDS

    def expire(self, now: float) -> None:
        if self.feature is not None and now >= self.expires_at:
            self.clear()

    def clear(self) -> None:
        self.digest = None
        self.expires_at = 0.0
        self.feature = None


def _read_exact(conn: socket.socket, size: int, deadline: float | None = None) -> bytes:
    chunks = bytearray()
    while len(chunks) < size:
        if deadline is not None:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("request read deadline")
            conn.settimeout(remaining)
        block = conn.recv(min(65536, size - len(chunks)))
        if not block:
            raise EOFError("short request")
        chunks.extend(block)
    return bytes(chunks)


def _decode_header(raw: bytes) -> dict[str, Any]:
    try:
        value = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("invalid header") from exc
    if not isinstance(value, dict) or value.get("op") not in ("match", "prime", "clear"):
        raise ValueError("invalid operation")
    if value["op"] == "clear":
        if value.get("sizes") != [] or set(value) != {"op", "sizes"}:
            raise ValueError("invalid clear header")
        return value
    sizes = value.get("sizes")
    if set(value) != {"op", "sizes"} or not isinstance(sizes, list):
        raise ValueError("invalid match header")
    minimum, maximum = (
        (MIN_REFERENCES, MAX_REFERENCES)
        if value["op"] == "prime"
        else (MIN_REFERENCES + 1, MAX_REFERENCES + 1)
    )
    if not minimum <= len(sizes) <= maximum:
        raise ValueError("invalid image count")
    if any(type(n) is not int or not 1 <= n <= MAX_IMAGE_BYTES for n in sizes):
        raise ValueError("invalid image size")
    if sum(sizes) > MAX_REQUEST_BYTES:
        raise ValueError("request too large")
    return value


def _reply(conn: socket.socket, value: dict[str, Any]) -> None:
    conn.sendall(json.dumps(value, separators=(",", ":")).encode("ascii") + b"\n")


def _unit(vector, np):
    norm = float(np.linalg.norm(vector))
    if not norm or not __import__("math").isfinite(norm):
        raise ValueError("invalid face feature")
    return vector / norm


def _image_features(data: bytes, detector, recognizer, cv, np):
    image = cv.imdecode(np.frombuffer(data, dtype=np.uint8), cv.IMREAD_COLOR)
    if image is None or image.size == 0:
        raise ValueError("invalid image")
    height, width = image.shape[:2]
    if not height or not width:
        raise ValueError("invalid image dimensions")
    ratio = min(1.0, 768.0 / max(height, width))
    if ratio < 1.0:
        image = cv.resize(
            image, (round(width * ratio), round(height * ratio)), interpolation=cv.INTER_LINEAR
        )
    detector.setInputSize((image.shape[1], image.shape[0]))
    _, rows = detector.detect(image)
    if rows is None:
        return image, []
    if len(rows) > FACE_LIMIT:
        return image, None
    rows = sorted(rows, key=lambda row: -float(row[2]) * float(row[3]))
    found = []
    for row in rows:
        aligned = recognizer.alignCrop(image, row)
        feature = recognizer.feature(aligned).ravel().copy()
        found.append((_unit(feature, np), row))
    return image, found


def _inference_child(pipe) -> None:
    import cv2 as cv
    import numpy as np

    cv.setNumThreads(1)
    cv.ocl.setUseOpenCL(False)
    detector = cv.FaceDetectorYN.create(
        MODEL_DETECT, "", (640, 640), DETECTION_SCORE_THRESHOLD, 0.30, 5000
    )
    recognizer = cv.FaceRecognizerSF.create(MODEL_RECOGNIZE, "")
    pipe.send({"warm": True})
    cache = _MemoryReferenceCache()
    try:
        while True:
            try:
                if not pipe.poll(1.0):
                    cache.expire(time.monotonic())
                    continue
                message = pipe.recv()
            except EOFError:
                return
            try:
                op = message[0]
                if op == "stop":
                    return
                if op == "clear":
                    cache.clear()
                    pipe.send({"ok": True, "box": None})
                    continue
                refs = message[1]
                query = message[2] if op == "match" else None
                digest = hashlib.sha256()
                for data in refs:
                    digest.update(struct.pack("!I", len(data)))
                    digest.update(data)
                request_hash = digest.hexdigest()
                now = time.monotonic()
                reference_feature = cache.get(request_hash, now)
                if reference_feature is None:
                    ref_features = []
                    for data in refs:
                        image, faces = _image_features(data, detector, recognizer, cv, np)
                        if faces is None or len(faces) != 1:
                            raise ValueError("reference must show one face")
                        ref_features.append(faces[0][0])
                        image = faces = None
                    if len(ref_features) < MIN_REFERENCES:
                        raise ValueError("not enough valid references")
                    reference_feature = _unit(np.mean(ref_features, axis=0), np)
                    cache.store(request_hash, reference_feature, time.monotonic())
                if op == "prime":
                    pipe.send({"ok": True, "box": None})
                    continue
                image, faces = _image_features(query, detector, recognizer, cv, np)
                if faces is None:
                    pipe.send({"ok": True, "box": None})
                    continue
                scored = sorted(
                    ((float(feature @ reference_feature), row) for feature, row in faces),
                    key=lambda pair: pair[0],
                    reverse=True,
                )
                if not scored or scored[0][0] < SIMILARITY_THRESHOLD:
                    pipe.send({"ok": True, "box": None})
                    continue
                if len(scored) > 1 and scored[0][0] - scored[1][0] < SIMILARITY_MARGIN:
                    pipe.send({"ok": True, "box": None})
                    continue
                row = scored[0][1]
                cx = int(round((float(row[0]) + float(row[2]) / 2.0) / image.shape[1] * 1000))
                cy = int(round((float(row[1]) + float(row[3]) / 2.0) / image.shape[0] * 1000))
                pipe.send({"ok": True, "box": [max(0, min(1000, cx)), max(0, min(1000, cy))]})
            except Exception:
                try:
                    pipe.send({"ok": False, "box": None})
                except (BrokenPipeError, EOFError, OSError):
                    return
            finally:
                reference_feature = message = refs = query = data = None
                ref_features = faces = image = scored = row = None
    finally:
        pipe.close()


def _start_child():
    context = mp.get_context("fork")
    parent, child = context.Pipe(duplex=True)
    process = context.Process(target=_inference_child, args=(child,), daemon=True)
    process.start()
    child.close()
    if not parent.poll(30.0):
        process.kill()
        process.join(timeout=1)
        parent.close()
        raise RuntimeError("face worker model warmup timed out")
    # Warmup result is sent only after ONNX models are loaded.
    try:
        if parent.recv() != {"warm": True}:
            raise RuntimeError("face worker warmup failed")
    except EOFError as exc:
        process.join(timeout=1)
        parent.close()
        raise RuntimeError("face worker exited during warmup") from exc
    return process, parent


def _alarm(*_):
    raise TimeoutError("worker deadline exceeded")


def _exchange(rpc, message, timeout):
    # A stopped child can block the parent's pipe write before poll() starts.
    # This process is a single-threaded supervisor dedicated to this socket.
    previous = signal.signal(signal.SIGALRM, _alarm)
    try:
        signal.setitimer(signal.ITIMER_REAL, timeout)
        rpc.send(message)
        if not rpc.poll(timeout):
            raise TimeoutError("worker deadline exceeded")
        return rpc.recv()
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)


def _serve_request(conn: socket.socket, rpc, process) -> bool:
    """Serve one framed request. Returns true whenever child recovery is needed."""
    deadline = time.monotonic() + 2.0
    recover = False
    raw = frames = header = result = sizes = None
    try:
        header_size = struct.unpack("!I", _read_exact(conn, 4, deadline))[0]
        if not 1 <= header_size <= MAX_HEADER_BYTES:
            raise ValueError("invalid header size")
        header = _decode_header(_read_exact(conn, header_size, deadline))
        if header["op"] == "clear":
            recover = True
            result = _exchange(rpc, ("clear",), WATCHDOG_SECONDS)
            recover = False
            _reply(conn, result if result == {"ok": True, "box": None} else {"ok": False})
            return False
        sizes = header["sizes"]
        total = sum(sizes)
        if total > MAX_REQUEST_BYTES:
            raise ValueError("request too large")
        raw = _read_exact(conn, total, deadline)
        frames = []
        offset = 0
        for size in sizes:
            frames.append(raw[offset : offset + size])
            offset += size
        recover = True
        if header["op"] == "prime":
            result = _exchange(rpc, ("prime", frames), PRIME_WATCHDOG_SECONDS)
        else:
            result = _exchange(rpc, ("match", frames[:-1], frames[-1]), WATCHDOG_SECONDS)
        recover = False
        if not isinstance(result, dict) or type(result.get("ok")) is not bool:
            _reply(conn, {"ok": False})
        elif result.get("ok") and (
            result.get("box") is None
            or (
                isinstance(result.get("box"), list)
                and len(result["box"]) == 2
                and all(type(v) is int and 0 <= v <= 1000 for v in result["box"])
            )
        ):
            _reply(conn, {"ok": True, "box": result.get("box")})
        else:
            _reply(conn, {"ok": False})
        return False
    except (OSError, EOFError, ValueError, struct.error, json.JSONDecodeError):
        try:
            _reply(conn, {"ok": False})
        except OSError:
            pass
        return recover
    finally:
        raw = frames = header = result = sizes = None


def serve() -> None:
    os.umask(0o077)
    os.nice(8)
    socket_path = Path(SOCKET_PATH)
    if not socket_path.parent.is_dir():
        raise RuntimeError("face worker socket directory missing")
    try:
        if socket_path.is_socket():
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as probe:
                probe.settimeout(0.2)
                try:
                    probe.connect(SOCKET_PATH)
                except ConnectionRefusedError:
                    socket_path.unlink()
                else:
                    raise RuntimeError("Socket already in use")
        elif socket_path.exists():
            raise RuntimeError("face worker socket path is not a socket")
    except OSError:
        raise RuntimeError("cannot prepare face worker socket") from None
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    listener.bind(SOCKET_PATH)
    os.chmod(SOCKET_PATH, 0o600)
    listener.listen(8)
    listener.settimeout(1.0)
    process = rpc = None
    try:
        process, rpc = _start_child()
        while True:
            try:
                conn, _ = listener.accept()
            except socket.timeout:
                if not process.is_alive():
                    process.join(timeout=0)
                    rpc.close()
                    process, rpc = _start_child()
                continue
            with conn:
                recover = _serve_request(conn, rpc, process)
            if recover or not process.is_alive():
                if process.is_alive():
                    process.kill()
                process.join(timeout=1)
                rpc.close()
                process, rpc = _start_child()
    finally:
        if process is not None:
            if process.is_alive():
                process.kill()
            process.join(timeout=1)
        if rpc is not None:
            rpc.close()
        listener.close()
        try:
            socket_path.unlink(missing_ok=True)
        except OSError:
            pass


def main() -> None:
    import argparse

    global SOCKET_PATH, MODEL_DETECT, MODEL_RECOGNIZE
    cli = argparse.ArgumentParser(description="Local, socket-only face matching worker")
    cli.add_argument("--socket", required=True, type=Path)
    cli.add_argument("--models", required=True, type=Path)
    args = cli.parse_args()
    SOCKET_PATH = str(args.socket.resolve())
    MODEL_DETECT = str(args.models / MODEL_DETECT)
    MODEL_RECOGNIZE = str(args.models / MODEL_RECOGNIZE)
    os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", "35000000")
    for path, expected in [
        (MODEL_DETECT, "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"),
        (MODEL_RECOGNIZE, "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79"),
    ]:
        if hashlib.sha256(Path(path).read_bytes()).hexdigest() != expected:
            cli.error("Unexpected model: " + Path(path).name)
    serve()


if __name__ == "__main__":
    main()
