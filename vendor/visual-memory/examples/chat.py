"""Offline tour. Run after pip install -e . from the project root."""

from __future__ import annotations

import asyncio
import io
import json
import tempfile

from PIL import Image, ImageStat

from visual_memory import LinkState, Message, Plugin


def picture(color):
    out = io.BytesIO()
    Image.new("RGB", (64, 48), color).save(out, "PNG")
    return out.getvalue()


class Colors:
    """A three-color fixture for offline testing. Replace with a multimodal provider."""

    model_id = "demo-rgb-v1"

    def _mean(self, data):
        with Image.open(io.BytesIO(data)) as im:
            return ImageStat.Stat(im.convert("RGB")).mean

    async def embed_image(self, data, mime):
        return self._mean(data)

    async def caption(self, data, mime):
        rgb = self._mean(data)
        return ("红色样图", "绿色样图", "蓝色样图")[rgb.index(max(rgb))]

    async def embed_text(self, text):
        return [float(c in text) + 0.001 for c in "红绿蓝"]


class Memory:
    """This sample host owns state transitions. The plugin consumes the latest values."""

    def __init__(self):
        self.states = {}

    async def resolve(self, ids):
        return {k: self.states[k] for k in ids if k in self.states}


async def mock_slm(system, text):
    return {"appearance_subjects": ["我"]} if "我适合" in text else {"appearance_subjects": []}


async def main():
    with tempfile.TemporaryDirectory() as root:
        mem = Memory()
        plugin = Plugin(root, Colors(), memory=mem, slm=mock_slm)
        await plugin.start(background=False)
        try:
            red = await plugin.upload(picture("red"), prewarm=True)
            blue = await plugin.upload(picture("blue"), prewarm=True)
            print("选图，尚未发送", (await plugin.status())["index"]["events"])
            share = Message(
                "post", "first", "chat", text="两只不同颜色的水杯照片", attachments=(red, blue)
            )
            turn = await plugin.begin(share)
            current = await turn.content()
            print("随当前消息发送的图片", sum(b["type"] == "image_url" for b in current))
            await plugin.record(
                Message("decision", "first", "chat", text="最后选第二张", parent_id="post")
            )
            await plugin.drain()
            later = Message("ask", "next", "chat", text="上次最后选第二张的水杯照片是什么颜色？")
            print("[User name]", later.text)
            turn = await plugin.begin(later)
            context = await turn.finish()
            print("跨窗口召回", [p["text"] for p in context if p["type"] == "text"])
            assert any(b["type"] == "image_url" for b in context)
            assert "image_id=post:1" in context[0]["text"]
            result = json.loads(
                await plugin.recall_image(
                    {"action": "search", "query": "最后选第二张"}, current=later
                )
            )
            found = result["items"][0]["image_id"]
            opened = await plugin.recall_image(
                {"action": "open", "image_id": found}, current=later, wire="mcp"
            )
            assert found == "post:1" and opened[1]["type"] == "image"
            print("[AI name] 主动回看", found)
            mem.states["post"] = LinkState(("project",), ("project",))
            archived = await plugin.search(bucket_id="project")
            assert archived and archived[0]["archived"]
            print("宿主归档后仍可主动回查", len(archived))
            await plugin.retire(["post"])
            assert not await plugin.open(found)
            print("撤回后旧编号失效")
            await plugin.restore(["post"])
            assert await plugin.open(found)
            print("恢复后原图可读")
            avatar = await plugin.upload(picture("green"))
            await plugin.album.save(
                {
                    "revision": 0,
                    "people": [
                        dict(
                            id="user",
                            name="[User name]",
                            aliases=[],
                            photos=[dict(attachment_id=avatar, note="正面")],
                            primary_id=avatar,
                        )
                    ],
                }
            )
            turn = await plugin.begin(Message("style", "next", "chat", text="我适合短发吗？"))
            parts = await turn.finish(wire="responses")
            assert parts[1]["type"] == "input_image"
            print("独立外貌分类选中", parts[0]["text"])
        finally:
            await plugin.close()


if __name__ == "__main__":
    asyncio.run(main())
