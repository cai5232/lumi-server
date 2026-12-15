"""Second offline host. Chat history and retention decisions live outside the plugin."""

import asyncio
from dataclasses import dataclass
from tempfile import TemporaryDirectory

from chat import Colors, picture

from visual_memory import LinkState, Message, Plugin


@dataclass(frozen=True)
class Association:
    scope: str
    archived: bool = False


class Host:
    def __init__(self):
        self.history = {}
        self.active = set()
        self.memberships = {}
        self.invalidated = set()

    async def get_message(self, message_id):
        return self.history.get(message_id)

    async def is_active(self, message_id):
        return message_id in self.active

    async def resolve(self, message_ids):
        # Replace the two local reads with a bulk call to the host's existing memory service.
        result = {}
        for mid in message_ids:
            rows = self.memberships.get(mid, ())
            result[mid] = LinkState(
                bucket_ids=tuple(row.scope for row in rows),
                archived=tuple(row.scope for row in rows if row.archived),
                retired=mid in self.invalidated,
            )
        return result

    def send(self, msg):
        self.history[msg.id] = msg
        self.active.add(msg.id)


async def example():
    host = Host()
    with TemporaryDirectory() as private_dir:
        plugin = Plugin(private_dir, Colors(), source=host, memory=host)
        await plugin.start(background=False)
        try:
            img = await plugin.upload(picture("blue"))
            photo = Message("cup", "chat", "channel", text="桌上的蓝色水杯", attachments=(img,))
            host.send(photo)
            await plugin.record(photo)
            await plugin.drain()
            host.memberships[photo.id] = [Association("daily", archived=True)]
            assert (await plugin.search(bucket_id="daily"))[0]["archived"]
            host.memberships[photo.id] = [Association("daily")]
            assert not (await plugin.search(bucket_id="daily"))[0]["archived"]
            query = Message("ask", "new-chat", "channel", text="蓝色水杯的照片")
            host.send(query)
            parts = await (await plugin.begin(query)).finish()
            assert parts[1]["type"] == "image_url"
            host.invalidated.add(photo.id)
            assert not await plugin.open("cup:0")
            host.invalidated.clear()
            host.active.remove(photo.id)
            assert not await plugin.open("cup:0")
            print("宿主归档、恢复、跨窗口召回、原文失效与分支切换均已生效")
        finally:
            await plugin.close()


if __name__ == "__main__":
    asyncio.run(example())
