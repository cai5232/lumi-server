"""Decide whether the current question needs the user's own photo."""

from __future__ import annotations

import asyncio
import json
import re
from typing import Any, Awaitable, Callable

_SELF = re.compile(r"我(?!们)|本人|\b(?:i|me|my|myself)\b", re.I)
# Distinguish the subject of the question from the person asking it.
_OTHER_SUBJECT = re.compile(
    r"(?:你|他|她)(?:本人|自己)?(?:适不适合|适合|长得|长什么样|的(?:脸|自拍|照片|长相|外貌|发型|头发|眼镜)|剪|穿|戴|留)"
    r"|(?:我和你|你和我|我俩|咱俩|我们俩)|\b(?:your|their|his|her)\s+(?:face|hair|look|photo|selfie)\b",
    re.I,
)
_VISUAL = re.compile(
    r"长(?:得|什么样|啥样|相)|模样|样貌|样子|外貌|外表|外形|五官|脸[型形]|"
    r"眼睛|瞳色|鼻型|鼻子|唇形|肤色|身材|身形|身高|比例|气质|发型|髮型|发色|短发|长发|"
    r"刘海|染发|烫发|妆[容面]|素颜|眼镜|穿搭|穿上|穿着|上身|造型|"
    r"颜值|本人照|参考照|证件照|真人照|自拍|近照|本人相册|我的相册|"
    r"(?:穿|戴).{0,12}(?:适合|好看|合适|像什么)|适合.{0,8}(?:穿|戴|剪|裙|西装|衣服|颜色)|"
    r"look(?:s|ed)? like|appearance|haircut|hairstyle|facial features|suit me|look good on|selfie|my photo",
    re.I,
)
_NO_REFERENCE = re.compile(
    r"(?:不(?:要|用|准|必|许|想|需要|调用|看|查|翻|调|参考)|别|无需|禁止|跳过|关闭|不打开|不读取).{0,16}"
    r"(?:参考|相册|照片|图片|看图|调图|查图|附图|发图|翻图|长相|外貌|人脸|头像)|"
    r"(?:相册|图片|参考图|人脸|召回).{0,12}(?:接口|权限|验收|测试|延迟|功能|模型|代码|报错|性能|实现|上传)|"
    r"只(?:用文字|要文字|聊|说|看文字|看这张)|纯文字|不(?:带|附|要|用)图|"
    r"(?:no |do not |don't |without ).{0,20}(?:photo|album|image|reference)",
    re.I,
)
# Appearance terms alone are insufficient. Require a current visual task
# as well, excluding quotations and unrelated care/price questions.
_NEED = re.compile(
    r"长(?:什么样|啥样|得像|得怎么样|得如何)|像不像|适合|合适|搭不搭|搭配|配不配|显不显|"
    r"(?:好看|像|帅|漂亮|合身)(?:吗|么|不|嘛)|(?:选|挑|换|试|留|做).{0,12}(?:哪|什么|哪款|如何)|"
    r"(?:适不适合|剪不剪|合不合适|区别|不同|差别|差异|怎么样|什么样子|是什么样|什么模样|会是什么样|像谁|还记得|想象|参考一下|看看|看一下|想看)|"
    r"(?:对照|比较|对比|描述|推荐|建议|展示|调出|找出|给我看|打开)|"
    r"what .{0,24}look like|would .{0,24}look|show|describe|fit me|suit me|compare",
    re.I,
)
_OFF_TOPIC = re.compile(
    r"(?:洗完|怎么洗|吹干|护理|教程|保养|修复|修理|哪买|在哪买|价格|多少钱|预算|下单|运费|"
    r"文件大小|像素|分辨率|上传|下载|删除|内存|存储|开关|实现|程序|配置|什么意思|怎么翻译|翻译成|"
    r"今天穿什么|今天穿了什么|回复格式|不要参考|不需要参考)|"
    r"(?:识别模型|相册管理|测试用例|数据库|写代码|图像识别)|"
    r"(?:翻译|改写|改个标题|分析|转述|复述|解释|总结|朗读).{0,12}(?:这句话|这段话|台词|文案|引号)",
    re.I,
)
_QUOTED = re.compile(r'‘[^’]*’|『[^』]*』|「[^」]*」|“[^”]*”|《[^》]*》|["`][^"`]*["`]')


_GUIDE = """判断回答本轮问题是否需要看用户本人的照片。
用户想看看自己的近照、回顾自己的长相，或根据脸型和外貌挑选发型、眼镜、穿搭时，填 ["我"]。
“你觉得我适合短发吗”“看看我相册里的自拍”填 ["我"]。
其他情况填 []，包括查找某次出行的照片、讨论其他人、转述句子和要求跳过相册。"""

_EXTRA = "\n在原有 JSON 中增加数组字段 appearance_subjects。" + _GUIDE
SYSTEM_PROMPT = '输出一个 JSON 对象，唯一字段 appearance_subjects 取值为 ["我"] 或 []。' + _GUIDE


def declined(text):
    return bool(text and _NO_REFERENCE.search(text))


def eligible(text):
    if not isinstance(text, str) or not text.strip() or len(text) > 2400:
        return False
    if declined(text) or _OFF_TOPIC.search(text):
        return False
    current = _QUOTED.sub(" ", text)
    return bool(
        _SELF.search(current)
        and not _OTHER_SUBJECT.search(current)
        and _VISUAL.search(current)
        and _NEED.search(current)
    )


def augment_prompt(base, text):
    return base + _EXTRA if eligible(text) else base


def subjects(raw, text):
    if not eligible(text) or not isinstance(raw, dict):
        return ()
    return ("我",) if raw.get("appearance_subjects") == ["我"] else ()


async def classify(
    text: str, slm: Callable[[str, str], Awaitable[Any]] | None = None, *, timeout: float = 0.5
) -> tuple[str, ...]:
    if slm is None or not eligible(text):
        return ()
    try:
        raw = await asyncio.wait_for(slm(SYSTEM_PROMPT, text), timeout=timeout)
        if isinstance(raw, str):
            raw = json.loads(raw)
        return subjects(raw, text)
    except asyncio.CancelledError:
        raise
    except Exception:
        return ()
