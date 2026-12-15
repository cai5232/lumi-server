import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "examples"))
from chat import Colors, Memory

from visual_memory import Plugin


@pytest.fixture
async def vm(tmp_path):
    app = Plugin(tmp_path, Colors(), memory=Memory())
    await app.start(background=False)
    try:
        yield app
    finally:
        await app.close()
