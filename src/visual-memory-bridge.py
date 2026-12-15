"""Private stdio adapter for upstream Visual-Memory_DLC. No credentials in Python.
One process, event loop and state root per Lumi account. Stdout is JSON RPC only.
"""
import asyncio
import base64
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "vendor" / "visual-memory"))
from visual_memory import Plugin, Message

pending = {}
sequence = 0
vm = None


def emit(value):
    print(json.dumps(value, ensure_ascii=False), flush=True)


async def host(method, params):
    global sequence
    sequence += 1
    key = str(sequence)
    future = asyncio.get_running_loop().create_future()
    pending[key] = future
    emit({"callback": key, "method": method, "params": params})
    try:
        return await asyncio.wait_for(future, 40)
    finally:
        pending.pop(key, None)


class Vision:
    model_id = os.environ["LUMI_VISUAL_SPACE"]

    async def embed_image(self, data, mime):
        return await host("vision", {"kind": "image_embedding", "data": base64.b64encode(data).decode(), "mime": mime})

    async def embed_text(self, text):
        return await host("vision", {"kind": "text_embedding", "text": text})

    async def caption(self, data, mime):
        return await host("vision", {"kind": "caption", "data": base64.b64encode(data).decode(), "mime": mime})


class Source:
    async def get_message(self, key):
        row = await host("source", {"id": key})
        return Message(**row["message"]) if row and row.get("message") else None

    async def direct_reply(self, key):
        row = await host("reply", {"id": key})
        return Message(**row["message"]) if row and row.get("active") and row.get("message") else None

    async def is_active(self, key):
        row = await host("source", {"id": key})
        return bool(row and row.get("active"))


async def dispatch(row):
    try:
        method, p = row["method"], row.get("params") or {}
        if method == "status":
            result = await vm.status()
        elif method == "upload":
            result = {"id": await vm.upload(base64.b64decode(p["data"], validate=True), p.get("name", "image.jpg"), prewarm=False)}
        elif method == "record":
            await vm.record(Message(**p["message"])); result = {"ok": True}
        elif method == "context":
            turn = await vm.begin(Message(**p["message"]), exclude_ids=p.get("exclude_ids", ()), planner={"appearance_subjects": []})
            try:
                result = {"parts": await turn.finish(wire="mcp", seen=p.get("seen", ()), spent=p.get("spent", 0))}
            finally:
                turn.cancel()
        elif method == "recall":
            result = {"parts": await vm.recall_image(p["arguments"], current=Message(**p["message"]), wire="mcp")}
        elif method == "album_get":
            result = await vm.album.get()
        elif method == "album_save":
            result = await vm.album.save(p)
        elif method == "media":
            from visual_memory.media import read
            item = await vm.media.get(p["id"])
            if not item: raise ValueError("Unknown image")
            data, mime = await asyncio.to_thread(read, item, bool(p.get("preview", True)))
            result = {"data": base64.b64encode(data).decode(), "mime": mime}
        elif method in ("retire", "restore"):
            await getattr(vm, method)(p["ids"]); result = {"ok": True}
        elif method == "drain":
            result = await vm.drain()
        else:
            raise ValueError("Unknown visual memory operation")
        emit({"id": row["id"], "result": result})
    except Exception as exc:
        # Never serialize provider exceptions (may contain auth or image payloads).
        emit({"id": row.get("id"), "error": type(exc).__name__})


async def main():
    global vm
    os.umask(0o077)
    vm = Plugin(os.environ["LUMI_VISUAL_ROOT"], Vision(), source=Source(), new_only=False,
                auto_inject=os.environ.get("LUMI_VISUAL_AUTO", "1") == "1", grace=.6, zone="Asia/Shanghai")
    # Host admits only new sends after enablement; no historical scan is exposed.
    await vm.start()
    reader = asyncio.StreamReader(limit=32 * 1024 * 1024)
    await asyncio.get_running_loop().connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    tasks = set()
    emit({"ready": True})
    try:
        while raw := await reader.readline():
            row = json.loads(raw)
            if "callback" in row:
                future = pending.get(str(row["callback"]))
                if future and not future.done():
                    if row.get("error"): future.set_exception(RuntimeError("Host operation failed"))
                    else: future.set_result(row.get("result"))
            else:
                task = asyncio.create_task(dispatch(row)); tasks.add(task); task.add_done_callback(tasks.discard)
    finally:
        for task in tasks: task.cancel()
        await vm.close()


if __name__ == "__main__":
    asyncio.run(main())
