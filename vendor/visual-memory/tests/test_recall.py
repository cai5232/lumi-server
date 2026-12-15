import asyncio
import json
import time
from dataclasses import replace
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from chat import Colors, picture

from visual_memory import LinkState, Message, Plugin, apply_api


def msg(mid="old", **kw):
    return Message(mid, "c", "ch", **kw)


async def red(vm):
    aid = await vm.upload(picture("red"))
    await vm.record(msg(text="木桌旁边", attachments=(aid,), reply="看到了"))
    await vm.drain()
    return aid


async def test_cancel_draft_and_prewarm_singleflight(vm):
    raw = picture("blue")
    vision = vm.core.vision
    vision.embed_image = AsyncMock(wraps=vision.embed_image)
    vision.caption = AsyncMock(wraps=vision.caption)
    aid = await vm.upload(raw, prewarm=True)
    await asyncio.gather(*[await vm.prewarm(aid) for _ in range(8)])
    assert vision.embed_image.await_count == 1 and not vision.caption.called
    assert vm.core.status()["images"] == vm.core.status()["events"] == 0
    await vm.record(msg("send", text="message"))
    assert not await vm.drain()
    assert vm.core.status()["events"] == 0
    await vm.record(msg("sent", attachments=(aid,)))
    await vm.drain()
    assert vision.caption.await_count == vision.embed_image.await_count == 1
    assert (await vm.media.get(aid))["expires"] is None


async def test_repost_keeps_both_sources(vm):
    await red(vm)
    second = await vm.upload(picture("red"))
    await vm.record(msg("again", text="新的经历", attachments=(second,)))
    await vm.drain()
    assert vm.core.status()["images"] == 1 and vm.core.status()["events"] == 2
    await vm.retire(["old"])
    assert not await vm.open("old:0") and await vm.open("again:0")
    await vm.restore(["old"])
    await vm.drain()
    assert await vm.open("old:0")
    assert await vm.search(similar_to="old:0") == []


async def test_multiphoto_followup_branch_and_time(vm):
    a = await vm.upload(picture("red"))
    b = await vm.upload(picture("blue"))
    await vm.record(msg(attachments=(a, b)))
    await vm.record(msg("answer", role="assistant", parent_id="old", text="ok"))
    cutoff = msg("cut", text="蓝色图片")
    await vm.record(msg("f", text="最后选第二张", parent_id="answer"))
    await vm.drain()
    assert (await vm.search(query="最后选第二张"))[0]["image_id"] == "old:1"
    out = await (await vm.begin(cutoff, rewrite=True)).finish()
    assert "最后选第二张" not in str(out)
    await vm.record(msg("other", text="new"))
    await vm.journal.set_leaf("other")
    assert not await vm.open("old:1")
    await vm.journal.set_leaf("f")
    await vm.drain()
    assert await vm.open("old:1")
    await vm.retire(["f"])
    assert "最后选第二张" not in str(await vm.open("old:1"))


async def test_archival_visibility_and_supersede(vm):
    await red(vm)
    links = vm.core.memory.states
    links["old"] = LinkState(("archive",), ("archive",))
    assert not (await vm.core.recall(dict(text="木桌旁边")))["items"]
    assert (await vm.search(bucket_id="archive"))[0]["archived"]
    assert (await vm.core.recall(dict(text="木桌旁边的图片")))["items"]
    links["old"] = LinkState(("a", "b"), ("a",))
    assert (await vm.core.recall(dict(text="木桌旁边")))["items"]
    links["old"] = LinkState(retired=True)
    assert not await vm.open("old:0")
    assert not await vm.search(query="木桌旁边")
    assert not (await vm.core.recall(dict(text="木桌旁边的图片")))["items"]


@pytest.mark.parametrize(
    "wire,kind",
    [("chat", "image_url"), ("native", "image"), ("mcp", "image"), ("responses", "input_image")],
)
async def test_both_automatic_and_tool_transport(vm, wire, kind):
    await red(vm)
    q = Message("q", "other", "chan", text="木桌旁边的图片")
    t = await vm.begin(q)
    parts = await t.finish(wire=wire)
    assert parts[1]["type"] == kind and not await t.finish()
    items = json.loads(await vm.recall_image({"action": "search", "query": "木桌旁边"}, current=q))
    opened = await vm.recall_image(
        {"action": "open", "image_id": items["items"][0]["image_id"]}, current=q, wire=wire
    )
    assert opened[1]["type"] == kind and "看到了" in str(opened[0])
    await vm.retire(["old"])
    assert isinstance(
        await vm.recall_image({"action": "open", "image_id": "old:0"}, current=q), str
    )


async def test_never_replace_current_image(vm):
    await red(vm)
    fresh = await vm.upload(picture("blue"))
    t = await vm.begin(msg("q", text="木桌旁边的图片", attachments=(fresh,)))
    parts = await t.finish()
    messages = [{"role": "user", "content": "fresh"}]
    req = {"input": [{"role": "user", "content": "fresh"}]}
    out = apply_api(parts, messages, req)
    assert (
        out["input"][-1]["content"][-1]["text"] == "fresh" and req["input"][0]["content"] == "fresh"
    )
    assert messages[-1]["content"][-1]["text"] == "fresh" and parts[1]["type"] == "image_url"
    new = await (await vm.begin(msg("pure", attachments=(fresh,)))).content()
    assert new[-1]["type"] == "image_url"


async def test_date_timezone_and_exact_id(vm):
    await red(vm)
    hit = await vm.journal.get_message("old")
    from datetime import datetime

    day = datetime.fromisoformat(hit.created_at).astimezone(vm.zone).date().isoformat()
    assert (await vm.search(date_from=day, date_to=day))[0]["image_id"] == "old:0"
    assert not await vm.search(date_to="1999-01-01")
    assert not await vm.open("old:1")
    with pytest.raises(ValueError):
        await vm.search(date_from="2001-01-02", date_to="2001-01-01")


@pytest.mark.parametrize(
    "kwargs",
    [
        dict(ordinary=False),
        dict(archived=True),
        dict(proactive=True),
        dict(listable=False),
        dict(role="assistant"),
    ],
)
async def test_ineligible_message(vm, kwargs):
    aid = await vm.upload(picture("blue"))
    t = await vm.begin(msg(attachments=(aid,), **kwargs))
    assert await t.finish() == [] and vm.core.status()["events"] == 0
    assert not (await vm.journal.status())["queue"]


async def test_rewrite_scoped(vm):
    aid = await red(vm)
    fresh = await vm.upload(picture("red"))
    for i, (c, ch, ok) in enumerate(
        [("c", "ch", True), ("c", "alt", False), ("second", "ch", False)]
    ):
        q = Message(f"q{i}", c, ch, text="木桌旁边的图片", attachments=(fresh,))
        await vm.record(q)
        t = await vm.begin(q, rewrite=True)
        assert bool(await t.finish()) == ok
    assert not await (
        await vm.begin(msg("retry", text="木桌旁边的图片"), exclude_ids=["old"])
    ).finish()
    t = await vm.begin(msg("seen", text="木桌旁边的图片"))
    assert not any(b["type"] == "image_url" for b in await t.finish(seen=[aid]))


async def test_shared_deadline_and_slow_task(vm):
    async def later(*a):
        await asyncio.sleep(5)

    vm.core.recall = later
    aid = await vm.upload(picture("red"))
    t = await vm.begin(msg("q", attachments=(aid,)))
    st = time.monotonic()
    assert await t.finish(spent=0.57) == []
    assert time.monotonic() - st < 0.16
    await asyncio.sleep(0)
    assert t.lookup.cancelled()
    t = await vm.begin(msg("quick", text="你好"))
    assert not await t.finish()
    await asyncio.sleep(0)
    assert t.lookup.cancelled()


async def test_worker_retries_and_reopen(tmp_path):
    vision = Colors()
    v = Plugin(tmp_path, vision)
    await v.start(background=False)
    aid = await v.upload(picture("red"))
    await v.record(msg(attachments=(aid,)))
    await v.close()
    v = Plugin(tmp_path, vision)
    await v.start(background=False)
    try:
        original = vision.embed_image
        vision.embed_image = AsyncMock(side_effect=OSError("down"))
        await v.drain()
        assert (await v.journal.status())["retries"] == 1
        vision.embed_image = original
        v.journal.db.execute("UPDATE jobs SET due=0")
        await v.drain()
        assert (await v.journal.status())["queue"] == 0 and await v.open("old:0")
    finally:
        await v.close()
    v = Plugin(tmp_path, vision)
    await v.start(background=False)
    assert await v.open("old:0")
    await v.close()


async def test_no_backfill(vm):
    aid = await vm.upload(picture("red"))
    await vm.record(msg(created_at="2000-01-01T00:00:00Z", attachments=(aid,)))
    assert not (await vm.journal.status())["queue"]


async def test_external_source_and_scan(tmp_path):
    class Host:
        seen = None
        active = True

        async def get_message(self, mid):
            return self.m if mid == self.m.id else None

        async def is_active(self, mid):
            return self.active

        async def scan(self, cursor, limit):
            self.seen = cursor
            return "end", [] if cursor else [self.m]

    h = Host()
    plugin = Plugin(tmp_path, Colors(), source=h)
    await plugin.start(background=False)
    try:
        aid = await plugin.upload(picture("blue"))
        h.m = msg(attachments=(aid,))
        assert await plugin.journal.sync() == 1
        assert await plugin.journal.sync() == 0 and h.seen == "end"
        await plugin.drain()
        assert await plugin.open("old:0")
        h.active = False
        assert not await plugin.open("old:0")
        h.active = True
        h.m = replace(h.m, attachments=("changed",))
        assert not await plugin.open("old:0")
    finally:
        await plugin.close()


async def test_broken_provider_does_not_block_current(vm):
    vm.core.vision.embed_image = AsyncMock(side_effect=OSError())
    aid = await vm.upload(picture("green"))
    content = await (await vm.begin(msg(attachments=[aid]))).content()
    assert content[0]["type"] == "image_url"


async def test_invalid_attachment(vm):
    with pytest.raises(Exception):
        await vm.upload(b"missing")
    aid = await red(vm)
    Path((await vm.media.get(aid))["storage_path"]).unlink()
    assert not await vm.open("old:0")


async def test_delayed_followup_and_active_reply(vm):
    first, second = [await vm.upload(picture(c)) for c in ["red", "blue"]]
    await vm.record(msg(attachments=(first, second)))
    await vm.record(msg("reply", parent_id="old", role="assistant", text="两只不同颜色的水杯照片"))
    await vm.record(msg("side", parent_id="old", role="assistant", text="失效的回答"))
    await vm.record(msg("wrong", parent_id="old", role="tool", text="internal-result"))
    await vm.retire(["side"])
    await vm.record(msg("more", parent_id="reply", text="稍等一下"))
    await vm.record(msg("f", parent_id="more", text="我最后选了第二张水杯照片"))
    await vm.drain()
    opened = str((await vm.open("old:1"))[0])
    assert "两只不同颜色的水杯照片" in opened and "最后选了第二张水杯照片" in opened
    assert "失效的回答" not in opened and "internal-result" not in opened
    assert "选了第二张" not in str(await vm.open("old:0"))
    await vm.retire(["reply"])
    assert "两只不同颜色的水杯照片" not in str(await vm.open("old:1"))


async def test_per_event_results_for_same_id(vm):
    aid = await red(vm)
    await vm.record(msg("again", text="木桌旁边重发", attachments=(aid,)))
    await vm.drain()
    assert {x["image_id"] for x in await vm.search(query="木桌旁边")} == {"old:0", "again:0"}


async def test_visibility_while_waiting(vm):
    await red(vm)
    first = await vm.begin(msg("q", text="木桌旁边的图片"))
    await first.lookup
    vm.core.memory.states["old"] = LinkState(retired=True)
    assert not await first.finish()
    vm.core.memory.states.clear()
    second = await vm.begin(msg("q2", text="木桌旁边的图片"))
    await second.lookup
    await vm.retire(["q2"])
    assert not await second.finish()


async def test_auto_off_tool_on(vm):
    vm.auto_inject = False
    await red(vm)
    m = msg("manual", text="木桌旁边的图片")
    assert not await (await vm.begin(m)).finish()
    assert (await vm.recall_image({"action": "open", "image_id": "old:0"}, current=m))[1][
        "type"
    ] == "image_url"


async def test_unavailable_attachment_and_unauthorized_deletion(vm):
    aid = await red(vm)
    p = Path((await vm.media.get(aid))["storage_path"])
    p.write_bytes(picture("blue"))
    assert not await vm.open("old:0")
    p.unlink()
    p.symlink_to(vm.root / "journal.sqlite3")
    assert not await vm.media.get(aid)


async def test_nonchat_skips_local_journal(vm):
    await vm.record(msg(ordinary=False, text="ignored"))
    assert await vm.journal.get_message("old") is None
    with pytest.raises(ValueError):
        msg("ref:user:something")
    with pytest.raises(ValueError):
        msg(attachments=["image"] * 10)
