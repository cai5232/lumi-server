"""Single-account loopback example. Set the bearer and album secrets before starting."""

import os
from contextlib import asynccontextmanager
from pathlib import Path

from chat import Colors, mock_slm
from fastapi import FastAPI

from visual_memory import Plugin
from visual_memory.http import router
from visual_memory.providers import ChatClassifier, VertexVision


def create_app():
    mode = os.environ.get("VM_PROVIDER", "offline")
    if mode == "offline":
        vision = Colors()
        slm = mock_slm
    elif mode == "vertex":
        vision = VertexVision(os.environ["GOOGLE_CLOUD_PROJECT"])
        slm = (
            ChatClassifier(
                os.environ["SLM_ENDPOINT"], os.environ["SLM_MODEL"], os.getenv("SLM_KEY", "")
            )
            if os.getenv("SLM_ENDPOINT")
            else None
        )
    else:
        raise ValueError("VM_PROVIDER must be offline or vertex")
    root = Path(os.environ.get("VM_DIR", ".visual-memory")) / mode
    vm = Plugin(root, vision, slm=slm, face_socket=os.getenv("VM_FACE_SOCKET"))

    @asynccontextmanager
    async def lifespan(app):
        async with vm:
            yield

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.include_router(router(vm, os.environ["VM_TOKEN"], admin_token=os.environ["VM_ALBUM_TOKEN"]))
    return app


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(create_app(), host="127.0.0.1", port=int(os.getenv("VM_PORT", "8765")))
