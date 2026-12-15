"""Optional real providers. The plugin only needs the Vision and classifier contracts."""

from __future__ import annotations

import asyncio
import base64
import math
import threading
from dataclasses import dataclass, field
from urllib.parse import quote

CAPTION = "用一小段中文纯文本直接描述画面主体、颜色和便于区分这张图的细节。人物只写看得见的外貌、衣着和动作。看见清晰的关键文字时，逐字摘录为引文，接在描述后面。"


@dataclass
class VertexVision:
    project: str
    model_id: str = "gemini-embedding-2"
    caption_model: str = "gemini-3.1-flash-lite"
    _local: threading.local = field(default_factory=threading.local, init=False, repr=False)

    def _request(self, method, parts):
        if not getattr(self._local, "session", None):
            import google.auth
            from google.auth.transport.requests import AuthorizedSession

            creds, _ = google.auth.default(
                scopes=["https://www.googleapis.com/auth/cloud-platform"]
            )
            self._local.session = AuthorizedSession(creds)
        caption = method == "generateContent"
        model = self.caption_model if caption else self.model_id
        url = f"https://aiplatform.googleapis.com/v1/projects/{quote(self.project, safe='')}/locations/global/publishers/google/models/{quote(model, safe='')}:{method}"
        body = (
            {
                "contents": [{"role": "user", "parts": parts}],
                "generationConfig": {"temperature": 0, "maxOutputTokens": 512},
            }
            if caption
            else {"content": {"parts": parts}}
        )
        resp = self._local.session.post(url, json=body, timeout=(8, 30), allow_redirects=False)
        resp.raise_for_status()
        data = resp.json()
        if caption:
            return str(data["candidates"][0]["content"]["parts"][0]["text"])[:1200]
        vector = data["embedding"]["values"]
        if (
            not isinstance(vector, list)
            or not vector
            or (self.model_id == "gemini-embedding-2" and len(vector) != 3072)
            or not all(type(n) in (float, int) and math.isfinite(n) for n in vector)
            or not any(vector)
        ):
            raise ValueError("Invalid embedding")
        return vector

    def _inline(self, data, mime):
        return {"inlineData": {"mimeType": mime, "data": base64.b64encode(data).decode()}}

    async def embed_image(self, data, mime):
        return await asyncio.to_thread(self._request, "embedContent", [self._inline(data, mime)])

    async def embed_text(self, text):
        return await asyncio.to_thread(
            self._request, "embedContent", [{"text": "task: search result | query: " + text}]
        )

    async def caption(self, data, mime):
        return await asyncio.to_thread(
            self._request, "generateContent", [{"text": CAPTION}, self._inline(data, mime)]
        )


@dataclass
class ChatClassifier:
    """Async OpenAI-compatible JSON classifier. Supply the full endpoint."""

    endpoint: str
    model: str
    api_key: str = field(default="", repr=False)

    async def __call__(self, system, text):
        import httpx

        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        async with httpx.AsyncClient(timeout=5) as client:
            r = await client.post(
                self.endpoint,
                headers=headers,
                json={
                    "model": self.model,
                    "temperature": 0,
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user", "content": text},
                    ],
                    "response_format": {"type": "json_object"},
                },
            )
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"]
