import asyncio
import json

import pytest

from visual_memory.appearance import (
    SYSTEM_PROMPT,
    augment_prompt,
    classify,
    eligible,
    subjects,
)


@pytest.mark.parametrize(
    "text",
    [
        "我适合短发吗？",
        "你看我戴这副眼镜好看吗",
        "How would this haircut look on me?",
    ],
)
def test_current_visual_requests_are_eligible(text):
    assert eligible(text)


@pytest.mark.parametrize(
    "text",
    [
        "我喜欢短发。",
        "她适合短发吗？",
        "我觉得你适合短发吗？",
        "让我看看你的自拍",
        "我和你适合留短发吗？",
        "看看你的自拍",
        "我们适合戴眼镜吗",
        "别看参考照片，直接用文字说我适合短发吗？",
        "‘我适合短发吗？’这句话怎么翻译？",
        "短发怎么护理？",
    ],
)
def test_non_tasks_and_declines(text):
    assert not eligible(text)


def test_only_the_current_user_is_eligible():
    assert subjects({"appearance_subjects": ["我"]}, "我适合短发吗？") == ("我",)
    assert subjects({"appearance_subjects": ["我", "你"]}, "我适合短发吗？") == ()
    assert subjects({"appearance_subjects": ["陌生人"]}, "我适合短发吗？") == ()
    assert subjects({"appearance_subjects": ["我"]}, "你适合短发吗？") == ()


def test_prompt_is_opt_in_and_generic():
    assert augment_prompt("base", "普通聊天") == "base"
    prompt = augment_prompt("base", "我适合短发吗？")
    assert "appearance_subjects" in prompt
    assert prompt.startswith("base")
    assert "用户" in SYSTEM_PROMPT


@pytest.mark.asyncio
async def test_async_classifier_and_failures():
    async def good(system, text):
        return json.dumps({"appearance_subjects": ["我"]}, ensure_ascii=False)

    assert await classify("我适合短发吗？", good) == ("我",)

    async def slow(system, text):
        await asyncio.sleep(1)

    assert await classify("我适合短发吗？", slow, timeout=0.001) == ()
    assert await classify("我适合短发吗？") == ()
