from __future__ import annotations

import asyncio
import json
import re
import sqlite3
from contextlib import closing
from copy import deepcopy
from pathlib import Path
from typing import Any

from . import appearance, face_backend
from .media import _read_image, read

_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_DEFAULT = {"revision": 0, "people": []}


class AlbumError(ValueError):
    """Invalid album data or unavailable reference media."""


class RevisionConflict(AlbumError):
    """The album changed since the caller last read it."""


def _validate(value: Any) -> dict:
    if not isinstance(value, dict) or set(value) != {"revision", "people"}:
        raise AlbumError("album must contain revision and people")
    if type(value["revision"]) is not int or value["revision"] < 0:
        raise AlbumError("invalid revision")
    people = value["people"]
    if not isinstance(people, list) or len(people) > 1:
        raise AlbumError("Expected an empty album or one user profile")
    if not people:
        return {"revision": value["revision"], "people": []}
    profile = people[0]
    if (
        not isinstance(profile, dict)
        or set(profile) - {"id", "name", "aliases", "photos", "primary_id"}
        or profile.get("id") != "user"
        or profile.get("aliases", []) != []
    ):
        raise AlbumError("Only the account owner's profile is supported")
    name = profile.get("name", "[User name]")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 32:
        raise AlbumError("Invalid display name")
    photos = profile.get("photos")
    if not isinstance(photos, list) or len(photos) > 12:
        raise AlbumError("Expected up to 12 photos")
    seen, clean = set(), []
    for photo in photos:
        if not isinstance(photo, dict) or set(photo) != {"attachment_id", "note"}:
            raise AlbumError("Invalid photo")
        aid, note = photo["attachment_id"], photo["note"]
        if (
            not isinstance(aid, str)
            or not _ID.fullmatch(aid)
            or aid in seen
            or not isinstance(note, str)
            or len(note) > 120
        ):
            raise AlbumError("Invalid photo")
        seen.add(aid)
        clean.append({"attachment_id": aid, "note": note})
    primary = profile.get("primary_id")
    if primary is not None and (not isinstance(primary, str) or primary not in seen):
        raise AlbumError("Primary photo must be in the album")
    owner = {
        "id": "user",
        "name": name.strip(),
        "aliases": [],
        "photos": clean,
        "primary_id": primary,
    }
    return {"revision": value["revision"], "people": [owner]}


class Album:
    """One personal photo album for the signed-in account."""

    def __init__(self, root: Path, media, *, face_socket=None):
        self.root = Path(root)
        self.media = media
        self.face_socket = face_socket
        self._lock = asyncio.Lock()
        self.root.mkdir(parents=True, exist_ok=True)
        self.db = self.root / "personal-album.sqlite3"
        self._value = deepcopy(_DEFAULT)
        self._ids = []
        self._closed = True
        self.face_name = "用户"

    def _connect(self):
        return closing(sqlite3.connect(self.db, timeout=2))

    def _initialize(self):
        with self._connect() as db, db:
            db.execute(
                """CREATE TABLE IF NOT EXISTS album (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER, payload TEXT, selected TEXT)"""
            )
            db.execute("INSERT OR IGNORE INTO album VALUES (1,0,?,'[]')", (json.dumps(_DEFAULT),))
            raw, ids = db.execute("SELECT payload,selected FROM album WHERE id=1").fetchone()
        return _validate(json.loads(raw)), json.loads(ids)

    def _persist(self, data, ids):
        with self._connect() as db, db:
            if not db.execute(
                "UPDATE album SET revision=?, payload=?, selected=? WHERE revision=? AND id=1",
                (
                    data["revision"],
                    json.dumps(data, ensure_ascii=False),
                    json.dumps(ids),
                    data["revision"] - 1,
                ),
            ).rowcount:
                raise RevisionConflict("Reload the current album")

    @staticmethod
    def _owner(data):
        return data["people"][0] if data["people"] else {}

    def _allowed(self, data):
        return {ph["attachment_id"] for ph in self._owner(data).get("photos", [])}

    def _activate(self):
        self.face_name = self._owner(self._value).get("name", "用户")
        face_backend.activate(self, self._ids)

    async def start(self):
        self._value, self._ids = await asyncio.to_thread(self._initialize)
        if not set(self._ids) <= self._allowed(self._value) or len(self._ids) not in (0, 3, 4, 5):
            self._ids = []
        self._closed = False
        if self._ids:
            self._activate()
        return self

    @property
    def revision(self):
        return self._value["revision"]

    async def get(self):
        return deepcopy(self._value)

    async def get_face_selection(self):
        return dict(revision=self.revision, attachment_ids=list(self._ids))

    async def _save(self, value=None, *, revision=None, ids=None):
        async with self._lock:
            if self._closed:
                raise RuntimeError("Album is closed")
            if type(revision) is not int or self.revision != revision:
                raise RevisionConflict("Reload the current album")
            updated = value or deepcopy(self._value)
            if ids is not None:
                if (
                    not isinstance(ids, list)
                    or len(ids) not in (0, 3, 4, 5)
                    or not all(isinstance(x, str) for x in ids)
                    or len(set(ids)) != len(ids)
                    or not set(ids) <= self._allowed(updated)
                ):
                    raise AlbumError("Select 3–5 of the user’s own photos or []")
                if ids and not self.face_socket:
                    raise AlbumError("Configure the optional face worker first")
            else:
                ids = list(self._ids) if set(self._ids) <= self._allowed(updated) else []
            to_pin = (
                [ph["attachment_id"] for p in updated["people"] for ph in p["photos"]]
                if value
                else list(ids)
            )
            for aid in set(to_pin):
                rec = await self.media.get(aid)
                if not rec or rec.get("kind") != "image":
                    raise AlbumError("Missing image")
                try:
                    await asyncio.to_thread(lambda: _read_image(read(rec)[0])[0])
                except Exception as exc:
                    raise AlbumError("Invalid image") from exc
            if to_pin:
                await self.media.pin(to_pin)
            updated["revision"] = revision + 1
            # Short local transaction, publish the exact committed selection before yielding.
            self._persist(updated, ids)
            face_backend.invalidate(self)
            self._value, self._ids = updated, list(ids)
            self._activate()
            return await (self.get() if value else self.get_face_selection())

    async def save(self, payload):
        value = _validate(payload)
        return await self._save(value, revision=value["revision"])

    async def set_face_selection(self, revision, attachment_ids):
        if not isinstance(attachment_ids, list):
            raise AlbumError("Expected an array")
        return await self._save(revision=revision, ids=attachment_ids.copy())

    async def _photo(self, aid):
        r = await self.media.get(aid)
        if (
            r
            and r.get("kind") == "image"
            and await asyncio.to_thread(Path(r["storage_path"]).is_file)
        ):
            return r

    async def select(self, text, subjects, seen):
        if not appearance.subjects({"appearance_subjects": list(subjects)}, text):
            return []
        owner = self._owner(self._value)
        if not owner:
            return []
        version = self.revision

        def order(photo):
            note = photo["note"].strip().casefold()
            return not (len(note) >= 2 and note in text.casefold()), photo[
                "attachment_id"
            ] != owner["primary_id"]

        for photo in sorted(owner["photos"], key=order):
            aid = photo["attachment_id"]
            if aid in seen:
                return []
            record = await self._photo(aid)
            if version != self.revision:
                return []
            if record:
                return [(owner["name"], photo["note"], record)]
        return []

    def _item(self, owner, photo):
        aid = photo["attachment_id"]
        return dict(
            image_id=f"ref:user:{aid}:{self.revision}",
            person=owner["name"],
            caption=photo["note"],
            primary=aid == owner["primary_id"],
        )

    async def search(self, person, query="", limit=4):
        owner = self._owner(self._value)
        if person != "我" or not owner:
            return []
        version = self.revision
        rows = []
        for photo in sorted(
            owner["photos"], key=lambda ph: ph["attachment_id"] != owner["primary_id"]
        ):
            if query.strip().casefold() in photo["note"].casefold() and await self._photo(
                photo["attachment_id"]
            ):
                rows.append(self._item(owner, photo))
                if len(rows) >= max(1, min(limit, 6)):
                    break
        return rows if version == self.revision else []

    async def open(self, image_id):
        parts = image_id.split(":")
        if len(parts) != 4 or parts[:2] != ["ref", "user"] or parts[3] != str(self.revision):
            return None
        owner = self._owner(self._value)
        for photo in owner.get("photos", []):
            if photo["attachment_id"] == parts[2]:
                record = await self._photo(parts[2])
                if record and parts[3] == str(self.revision):
                    return self._item(owner, photo), record
        return None

    async def close(self):
        if self._closed:
            return
        self._closed = True
        face_backend.invalidate(self)
        if self.face_socket and self._ids:
            try:
                async with asyncio.timeout(2):
                    await face_backend._send(self, "clear", [])
            except Exception:
                pass
