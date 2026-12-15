"""Trusted server-to-server adapter. Mount one router per isolated account."""

import asyncio
import hmac

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, UploadFile
from fastapi.responses import JSONResponse

from .album import AlbumError, RevisionConflict
from .media import MAX_BYTES, read
from .tools import TOOL_SCHEMA
from .types import Message


def router(plugin, token: str, *, admin_token: str | None = None):
    if not token or not token.strip():
        raise ValueError("A non-empty bearer token is required")
    if admin_token is not None and not admin_token.strip():
        raise ValueError("Empty album token")

    def check(request: Request):
        if not hmac.compare_digest(
            request.headers.get("authorization", "").encode(), ("Bearer " + token).encode()
        ):
            raise HTTPException(401, "Bearer token required")

    def album_check(request: Request):
        if admin_token:
            if not hmac.compare_digest(
                request.headers.get("x-portrait-token", "").encode(), admin_token.encode()
            ):
                raise HTTPException(401, "Album token required")
        else:
            check(request)

    routes = APIRouter()
    normal = [Depends(check)]
    admin = [Depends(album_check)]

    def private(obj):
        return JSONResponse(obj, headers={"Cache-Control": "no-store"})

    @routes.post("/upload", dependencies=normal)
    async def upload(file: UploadFile, x_visual_prewarm: bool = Header(False)):
        try:
            raw = await file.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                raise HTTPException(413, "Image exceeds 8 MiB")
            aid = await plugin.upload(raw, file.filename or "image", prewarm=x_visual_prewarm)
            return private({"id": aid, "kind": "image"})
        except (OSError, ValueError) as exc:
            raise HTTPException(422, "Invalid image") from exc

    @routes.get("/upload/{attachment_id}/raw", dependencies=normal)
    async def download(attachment_id: str, preview: bool = False):
        record = await plugin.media.get(attachment_id)
        if not record or record.get("kind") != "image":
            raise HTTPException(404, "Unknown image")
        try:
            raw, mime = await asyncio.to_thread(read, record, preview)
        except (OSError, ValueError) as exc:
            raise HTTPException(404, "Missing image") from exc
        return Response(
            raw,
            media_type=mime,
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )

    @routes.get("/reference-album", dependencies=admin)
    async def album():
        return private(await plugin.album.get())

    @routes.get("/reference-album/face-match", dependencies=admin)
    async def selection():
        return private(await plugin.album.get_face_selection())

    async def save(action):
        try:
            return private(await action)
        except RevisionConflict as exc:
            raise HTTPException(409, "Refresh the current album") from exc
        except AlbumError as exc:
            raise HTTPException(422, str(exc)) from exc

    @routes.put("/reference-album", dependencies=admin)
    async def put_album(body: dict):
        return await save(plugin.album.save(body))

    @routes.put("/reference-album/face-match", dependencies=admin)
    async def put_selection(body: dict):
        if set(body) != {"revision", "attachment_ids"}:
            raise HTTPException(422, "Expected revision and attachment_ids")
        return await save(plugin.album.set_face_selection(**body))

    @routes.post("/messages", dependencies=normal)
    async def commit_message(body: dict):
        try:
            await plugin.record(Message(**body))
        except (ValueError, TypeError) as exc:
            raise HTTPException(422, "Invalid message") from exc
        return {"ok": True}

    @routes.post("/context", dependencies=normal)
    async def context(body: dict):
        try:
            m = Message(**body["message"])
            t = await plugin.begin(
                m,
                rewrite=body.get("rewrite", False),
                exclude_ids=body.get("exclude_ids", ()),
                planner=body.get("planner"),
            )
            return private(
                {
                    "parts": await t.finish(
                        spent=body.get("spent", 0),
                        seen=body.get("seen", ()),
                        wire=body.get("wire", "chat"),
                    )
                }
            )
        except (KeyError, ValueError, TypeError) as exc:
            raise HTTPException(422, "Invalid context request") from exc

    @routes.get("/status", dependencies=normal)
    async def status():
        return private(await plugin.status())

    @routes.get("/recall_image", dependencies=normal)
    async def schema():
        return TOOL_SCHEMA

    @routes.post("/recall_image", dependencies=normal)
    async def tool(body: dict):
        try:
            message = await plugin.journal.get_message(body["current_id"])
            if not message:
                raise HTTPException(404, "Unknown current turn")
            result = await plugin.recall_image(
                body["arguments"], current=message, wire=body.get("wire", "chat")
            )
            return private({"content": result})
        except (KeyError, ValueError, TypeError) as exc:
            raise HTTPException(422, "Invalid tool request") from exc

    @routes.post("/visual-memory", dependencies=normal)
    async def low_level(body: dict):
        """Trusted storage protocol; final source validation belongs to the chat host."""
        if not plugin.enabled:
            raise HTTPException(503, "Plugin disabled")
        op = body.get("op")
        core = plugin.core
        try:
            if op == "prepare":
                return private(dict(ok=True, items=await core.prepare(body["images"])))
            if op == "commit":
                return private(await core.commit(body))
            if op == "followup":
                return private(core.followup(body))
            if op == "recall":
                return private(await core.recall(body))
            if op == "lookup":
                return private(await core.lookup(body))
            if op in ("retire", "restore"):
                ids = body["message_ids"]
                if not isinstance(ids, list) or not all(isinstance(x, str) for x in ids):
                    raise ValueError
                await plugin.journal.set_active(ids, op == "restore")
                return private(dict(ok=True, count=len(ids)))
            if op == "status":
                return private(core.status())
            raise ValueError
        except (KeyError, ValueError, TypeError, AttributeError) as exc:
            raise HTTPException(422, "Invalid operation") from exc

    return routes
