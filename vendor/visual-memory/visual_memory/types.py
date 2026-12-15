"""Host contracts. One plugin and one private state directory per security scope."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Mapping, Protocol, Sequence


def normalize_time(value: str | datetime | None = None) -> str:
    if value is None:
        value = datetime.now(timezone.utc)
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if not isinstance(value, datetime) or value.utcoffset() is None:
        raise ValueError("Pass an ISO timestamp with timezone")
    return value.astimezone(timezone.utc).isoformat(timespec="microseconds")


@dataclass(frozen=True)
class Message:
    id: str
    conversation_id: str
    channel_id: str
    created_at: str = field(default_factory=normalize_time)
    text: str = ""
    attachments: tuple[str, ...] = ()
    parent_id: str | None = None
    role: str = "user"
    ordinary: bool = True
    proactive: bool = False
    archived: bool = False
    listable: bool = True
    reply: str = ""

    def __post_init__(self):
        if isinstance(self.attachments, (str, bytes)):
            raise ValueError("attachments must be a list of IDs")
        for s in (self.id, self.conversation_id, self.channel_id, *self.attachments):
            if (
                not isinstance(s, str)
                or not s.strip()
                or len(s) > 180
                or any(ord(c) < 32 for c in s)
            ):
                raise ValueError("Invalid identifier")
        if self.id.startswith("ref:") or len(self.attachments) > 9:
            raise ValueError(
                "Message IDs cannot start with ref: and each turn accepts up to 9 attachments"
            )
        if not isinstance(self.role, str) or any(
            type(v) is not bool
            for v in (self.ordinary, self.listable, self.archived, self.proactive)
        ):
            raise ValueError("Invalid role or message flags")
        if self.parent_id is not None and (
            not isinstance(self.parent_id, str) or self.parent_id == self.id
        ):
            raise ValueError("Invalid parent")
        if not isinstance(self.text, str) or not isinstance(self.reply, str):
            raise ValueError("Messages must use plain text")
        object.__setattr__(self, "attachments", tuple(self.attachments))
        object.__setattr__(self, "created_at", normalize_time(self.created_at))

    @property
    def eligible(self):
        return (
            self.role == "user"
            and self.ordinary
            and not self.archived
            and not self.proactive
            and self.listable
        )


class MediaStore(Protocol):
    async def put(self, raw: bytes, filename: str) -> dict: ...
    async def get(self, attachment_id: str) -> dict | None: ...
    async def pin(self, ids: list[str]) -> None: ...


@dataclass(frozen=True)
class LinkState:
    """A message can belong to multiple memories. Archived IDs are a subset of bucket_ids."""

    bucket_ids: tuple[str, ...] = ()
    archived: tuple[str, ...] = ()
    retired: bool = False


class MemoryPort(Protocol):
    async def resolve(self, message_ids: list[str]) -> Mapping[str, LinkState]:
        """Read current visibility in one batch. Missing IDs are unlinked events."""
        ...


class Vision(Protocol):
    """Change model_id when either the embedding space or preprocessing changes."""

    model_id: str

    async def embed_image(self, data: bytes, mime: str) -> Sequence[float]: ...
    async def embed_text(self, text: str) -> Sequence[float]: ...
    async def caption(self, data: bytes, mime: str) -> str: ...


class VisualStore(Protocol):
    """Use in place of the bundled visual index. It owns lookup and retention filtering."""

    async def warm(self) -> None: ...
    async def prepare(self, items: list[dict]) -> list[dict]: ...
    async def commit(self, event: dict) -> dict: ...
    def followup(self, evidence: dict) -> dict: ...
    def retire(self, ids: list[str], retired: bool) -> dict: ...
    async def recall(self, request: dict) -> dict: ...
    async def lookup(self, request: dict) -> dict: ...
    def status(self) -> dict: ...
    async def close(self) -> None: ...
