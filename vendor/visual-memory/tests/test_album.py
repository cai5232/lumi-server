import asyncio
import copy
import secrets
import time
from unittest.mock import AsyncMock

import pytest
from chat import Colors, picture

from visual_memory import AlbumError, Message, Plugin, RevisionConflict
from visual_memory import face_backend as fb


async def sample(p):
    ids = [await p.upload(picture(c)) for c in ["red", "blue", "green", "yellow"]]
    a, b, c = ids[:3]
    people = [
        dict(
            id="user",
            name="[User name]",
            aliases=[],
            photos=[
                dict(attachment_id=a, note="正面"),
                dict(attachment_id=b, note="侧面"),
                dict(attachment_id=c, note="微笑"),
            ],
            primary_id=c,
        ),
    ]
    meta = await p.album.save(dict(revision=0, people=people))
    return meta, ids


async def test_crud(vm):
    meta, ids = await sample(vm)
    assert (await vm.album.get())["revision"] == 1
    assert (await vm.media.get(ids[0]))["expires"] is None
    hits = await vm.search(person="我")
    assert hits[0]["primary"] and len(hits) == 3
    assert (await vm.open(hits[0]["image_id"]))[1]["type"] == "image_url"
    assert not await vm.search(person="你")
    assert not await vm.search(person="[User name]")
    assert not await vm.open(hits[0]["image_id"].replace("ref:user:", "ref:other:"))
    side = (await vm.search(person="我", query="侧"))[0]
    old = side["image_id"]
    assert (await vm.open(old))[0]["type"] == "text"
    meta["people"][0]["photos"].pop(1)
    await vm.album.save(meta)
    assert not await vm.open(old) and not await vm.search(person="我", query="侧面")
    assert await vm.media.get(ids[1])
    with pytest.raises(RevisionConflict):
        await vm.album.save(meta)
    assert await vm.album.save({"revision": 2, "people": []}) == dict(revision=3, people=[])


@pytest.mark.parametrize(
    "mutation",
    ["invalid_cover", "missing", "alias", "duplicates", "id", "limit", "extra", "foreign"],
)
async def test_invalid_album_does_not_overwrite(vm, mutation):
    data, ids = await sample(vm)
    old = copy.deepcopy(data)
    person = data["people"][0]
    if mutation == "invalid_cover":
        person["primary_id"] = {}
    if mutation == "id":
        person["id"] = "../x"
    if mutation == "missing":
        person["photos"][0]["attachment_id"] = "bad"
    if mutation == "alias":
        person["aliases"].append("extra")
    if mutation == "extra":
        data["people"].append({**person, "id": "other"})
    if mutation == "foreign":
        person["id"] = "other"
    if mutation == "duplicates":
        person["photos"].append(person["photos"][0])
    if mutation == "limit":
        person["photos"][0]["note"] = "a" * 121
    with pytest.raises(AlbumError):
        await vm.album.save(data)
    assert await vm.album.get() == old


async def test_two_writers(vm):
    d, ids = await sample(vm)
    r = await asyncio.gather(vm.album.save(d), vm.album.save(d), return_exceptions=True)
    assert sum(isinstance(v, RevisionConflict) for v in r) == 1


async def test_automatic_subjects_and_note(vm):
    data, ids = await sample(vm)

    async def slm(prompt, text):
        assert "appearance_subjects" in prompt
        return dict(appearance_subjects=["我"])

    vm.slm = AsyncMock(side_effect=slm)
    for i, (text, n, clue) in enumerate(
        [
            ("今天出门了", 0, ""),
            ("我适合戴眼镜吗", 1, "微笑"),
            ("你适合短发吗", 0, ""),
            ("我想看看我侧面的发型", 1, "侧面"),
            ("别用相册，我适合戴眼镜吗", 0, ""),
        ]
    ):
        m = Message(str(i), "c", "ch", text=text)
        parts = await (await vm.begin(m)).finish()
        assert sum(x["type"] == "image_url" for x in parts) == n and clue in str(parts)
    assert vm.slm.await_count == 2
    m = Message("distinct", "c", "ch", text="我适合短发吗")
    t = await vm.begin(m, planner={"appearance_subjects": ["我"]})
    assert not await t.finish(seen=ids)
    assert vm.slm.await_count == 2
    t = await vm.begin(Message("stale", "c", "ch", text=m.text))
    await vm.album.save(dict(revision=1, people=[]))
    assert not await t.finish()


async def test_face_selection_and_revocation(tmp_path, monkeypatch):
    p = Plugin(tmp_path, Colors(), face_socket=tmp_path / "test.sock")
    monkeypatch.setattr(fb, "_send", AsyncMock(return_value=[322, 400]))
    await p.start(background=False)
    meta, ids = await sample(p)
    assert not fb.enabled(p.album)
    for wrong in (ids[1:], ids[:2], ["a"] * 3):
        with pytest.raises(AlbumError):
            await p.album.set_face_selection(1, wrong)
    assert (await p.album.set_face_selection(1, ids[:3]))["revision"] == 2
    await p.close()
    p = Plugin(tmp_path, Colors(), face_socket=tmp_path / "test.sock")
    await p.start(background=False)
    try:
        assert (await p.album.get_face_selection())["attachment_ids"] == ids[:3]
        assert fb.enabled(p.album)
        d = await p.album.get()
        d["people"][0]["photos"][1]["note"] = "侧面近照"
        await p.album.save(d)
        assert fb.enabled(p.album)
        m = Message("1", "c", "ch", text="看看", attachments=[ids[3]])
        parts = await (await p.begin(m)).content()
        assert (
            "32%" in parts[0]["text"]
            and "[User name]" in parts[0]["text"]
            and parts[-1]["type"] == "image_url"
        )
        turn = await p.begin(m, rewrite=True)
        assert "32%" in str(await turn.finish())
        turn = await p.begin(m, rewrite=True)
        d = await p.album.get()
        d["people"][0]["photos"].pop(0)
        await p.album.save(d)
        assert not fb.enabled(p.album) and not await turn.finish()
        assert not (await p.album.get_face_selection())["attachment_ids"]
    finally:
        await p.close()


async def test_face_deadline_and_timeout_discard(vm, monkeypatch):
    await sample(vm)
    vm.album._face_ids = ("x", "y", "z")

    async def stall(*args):
        await asyncio.sleep(5)

    monkeypatch.setattr(fb, "classify", stall)
    ids = [await vm.upload(picture("blue")) for i in range(9)]
    m = Message("1", "c", "ch", text="看看", attachments=ids)
    t = await vm.begin(m)
    await asyncio.sleep(0.12)
    start = time.monotonic()
    parts = await t.finish()
    assert not parts and time.monotonic() - start < 0.18
    await asyncio.sleep(0.02)
    assert not vm.album._broker.jobs and not vm.album._broker.cache


async def test_tool_respects_decline(vm):
    await sample(vm)
    m = Message("m", "c", "ch", text="别用参考图，看看我适合短发吗")
    await vm.record(m)
    result = await vm.recall_image(dict(action="search", person="我"), current=m)
    assert "跳过" in result


async def test_api(vm):
    import httpx
    from fastapi import FastAPI

    from visual_memory.http import router

    app = FastAPI()
    token, admin = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
    app.include_router(router(vm, token, admin_token=admin))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as c:
        assert (await c.get("/reference-album")).status_code == 401
        assert (await c.post("/visual-memory", json={"op": "status"})).status_code == 401
        c.headers["Authorization"] = f"Bearer {token}"
        assert (await c.get("/reference-album")).status_code == 401
        c.headers["x-portrait-token"] = admin
        assert (await c.get("/reference-album")).json()["revision"] == 0
        assert (
            await c.put("/reference-album", json={"revision": 1, "people": []})
        ).status_code == 409
        assert (
            await c.put("/reference-album", json={"revision": 0, "people": []})
        ).status_code == 200
        assert (await c.get("/reference-album/face-match")).json() == {
            "revision": 1,
            "attachment_ids": [],
        }
        for who in ("other", "guest"):
            profile = dict(id=who, name="example", photos=[], aliases=[])
            bad = await c.put("/reference-album", json=dict(revision=1, people=[profile]))
            assert bad.status_code == 422
        assert (await c.get("/reference-album")).json() == {"revision": 1, "people": []}
        r = await c.post(
            "/upload",
            files={"file": ("example.png", picture("red"), "image/png")},
            headers={"x-visual-prewarm": "1"},
        )
        aid = r.json()["id"]
        assert (
            await c.post(
                "/messages",
                json=dict(
                    id="send", channel_id="t", conversation_id="c", attachments=[aid], text="雨伞"
                ),
            )
        ).status_code == 200
        await vm.drain()
        resp = await c.post(
            "/context",
            json={"message": dict(id="q", channel_id="t", conversation_id="c", text="雨伞的图片")},
        )
        assert resp.json()["parts"][1]["type"] == "image_url"
        assert (await c.get("/recall_image")).json()["name"] == "recall_image"
        result = await c.post(
            "/recall_image",
            json={
                "current_id": "q",
                "arguments": {"action": "open", "image_id": "send:0"},
                "wire": "mcp",
            },
        )
        assert result.json()["content"][1]["type"] == "image"


async def test_classifier_uses_shared_budget(vm):
    await sample(vm)

    async def slm(prompt, text):
        await asyncio.sleep(0.16)
        return {"appearance_subjects": ["我"]}

    vm.slm = slm
    t = await vm.begin(Message("m", "c", "ch", text="我适合短发吗"))
    assert (await t.finish())[1]["type"] == "image_url"
    t = await vm.begin(Message("m2", "c", "ch", text="我适合短发吗"))
    at = time.monotonic()
    assert not await t.finish(spent=0.56)
    assert time.monotonic() - at < 0.14


async def test_raw_and_upload_headers(vm):
    import httpx
    from fastapi import FastAPI

    from visual_memory.http import router

    app = FastAPI()
    token = secrets.token_urlsafe(24)
    app.include_router(router(vm, token))
    image = picture("green")
    aid = await vm.upload(image)
    url = "/upload/" + aid + "/raw"
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as c:
        assert (await c.get(url)).status_code == 401
        c.headers["Authorization"] = f"Bearer {token}"
        assert (await c.get(url)).content == image
        assert (await c.get(url + "?preview=1")).headers["content-type"] == "image/jpeg"
        assert (await c.get("/status")).json()["index"]["events"] == 0


async def test_account_only_through_tool_and_planner(vm):
    import json

    from visual_memory import tool_schema

    await sample(vm)
    assert tool_schema()["inputSchema"]["properties"]["person"]["enum"] == ["我"]
    m = Message("q", "c", "channel", text="我适合短发吗？")
    await vm.record(m)
    for who in (["你"], ["我", "你"], ["其他人"]):
        t = await vm.begin(m, planner={"appearance_subjects": who})
        assert not await t.finish()
    good = await vm.recall_image({"action": "search", "person": "我"}, current=m)
    hit = json.loads(good)["items"][0]
    assert hit["image_id"].startswith("ref:user:")
    bad = await vm.recall_image({"action": "search", "person": "其他人"}, current=m)
    assert "image_id" not in bad
    assert not await vm.open(hit["image_id"].replace("ref:user:", "ref:guest:"))
