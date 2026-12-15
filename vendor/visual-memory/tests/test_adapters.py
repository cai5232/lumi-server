import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from chat import Colors, picture
from host_adapter import example

from visual_memory import Message, Plugin, VisualMemory, tool_schema
from visual_memory.providers import ChatClassifier, VertexVision


async def test_host_owns_visibility():
    await example()


async def test_external_index(tmp_path):
    store = VisualMemory(tmp_path / "other-store", Colors())
    vm = Plugin(tmp_path / "chat", core=store)
    await vm.start(background=False)
    try:
        aid = await vm.upload(picture("blue"))
        await vm.record(Message("m", "c", "ch", text="蓝色水杯的实拍照片", attachments=[aid]))
        await vm.drain()
        assert (await vm.search(query="水杯"))[0]["image_id"] == "m:0"
        assert (tmp_path / "other-store" / "visual_memory.sqlite").is_file()
        assert not (tmp_path / "chat" / "visual_memory.sqlite").exists()
    finally:
        await vm.close()


def test_schema_projection_is_isolated():
    for wire, key in [
        ("chat", "parameters"),
        ("mcp", "inputSchema"),
        ("native", "input_schema"),
        ("responses", "parameters"),
    ]:
        registration = tool_schema(wire)
        spec = registration.get("function", registration)
        assert spec["name"] == "recall_image"
        spec[key]["properties"].clear()
        assert "action" in tool_schema()["inputSchema"]["properties"]


def test_vertex_request_contract_uses_stub_session():
    calls = []

    class Mock:
        def post(self, url, **kw):
            calls.append((url, kw["json"]))
            return SimpleNamespace(
                raise_for_status=lambda: None,
                json=lambda: (
                    {"candidates": [{"content": {"parts": [{"text": "可见文字"}]}}]}
                    if url.endswith("generateContent")
                    else {"embedding": {"values": [1.0] * 3072}}
                ),
            )

    vision = VertexVision("example-project")
    vision._local.session = Mock()
    assert len(vision._request("embedContent", [vision._inline(b"abc", "image/jpeg")])) == 3072
    assert calls[-1][1]["content"]["parts"][0]["inlineData"]["data"] == "YWJj"
    assert vision._request("generateContent", [{"text": "describe"}]) == "可见文字"


async def test_slm_transport(monkeypatch):
    import httpx

    async def post(self, url, **kw):
        assert kw["json"]["messages"][1]["content"] == "我适合短发吗"
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": '{"appearance_subjects":["我"]}'}}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    classifier = ChatClassifier("http://example.invalid/v1/chat/completions", "example")
    from visual_memory.appearance import classify

    assert await classify("我适合短发吗", classifier) == ("我",)


async def test_host_may_decline_clock_conflicts(tmp_path):
    host = SimpleNamespace(
        get_message=AsyncMock(return_value=None), is_active=AsyncMock(return_value=True)
    )
    vm = Plugin(tmp_path, Colors(), source=host)
    await vm.start(background=False)
    try:
        m = Message("q", "c", "ch", text="给我看参考图")
        assert isinstance(
            await vm.recall_image({"action": "search", "person": "example"}, current=m), str
        )
        assert not await (await vm.begin(m)).finish()
    finally:
        await vm.close()


async def test_background_and_restart(tmp_path):
    async with Plugin(tmp_path, Colors()) as p:
        a = await p.upload(picture("red"))
        await p.record(Message("sent", "c", "ch", text="红色水杯的实拍照片", attachments=(a,)))
        # Let the normal scheduler own this commit.
        async with asyncio.timeout(9):
            while (await p.status())["sync"]["queue"]:
                await asyncio.sleep(0.05)
        assert await p.open("sent:0")


async def test_budget_spent_without_a_second_join(vm):
    slow = asyncio.Event()

    async def pause(*args):
        await slow.wait()

    vm.core.recall = pause
    m = Message("q", "c", "ch", text="红色水杯的照片")
    ticket = await vm.begin(m)
    async with asyncio.timeout(0.05):
        assert not await ticket.finish(spent=0.6)
    assert not await ticket.finish()


def test_mixed_options_rejected(tmp_path):
    with pytest.raises(ValueError):
        Plugin(tmp_path, Colors(), core=object())
