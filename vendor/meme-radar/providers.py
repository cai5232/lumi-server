"""模型与搜索服务适配器：统一返回正文、用量、来源和实际搜索状态。"""
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request

USER_AGENT = "meme-radar/1.0"


def _required_env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"缺少 {name}，请先在 .env 或环境变量中配置")
    return value


def _env_int(name, default):
    return int(os.environ.get(name, str(default)))


def _env_bool(name, default=False):
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def http_json(url, body, headers=None, timeout=120):
    """发送 JSON POST 请求；错误信息不携带请求头或密钥。"""
    request_headers = {"Content-Type": "application/json", "User-Agent": USER_AGENT}
    request_headers.update(headers or {})
    req = urllib.request.Request(
        url,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers=request_headers,
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:800]
        raise RuntimeError(f"API 返回 HTTP {exc.code}：{detail}") from None
    except urllib.error.URLError as exc:
        raise RuntimeError(f"API 连接失败：{exc.reason}") from None


def _unique_links(links):
    return list(dict.fromkeys(url for url in links if url))


def _message_text(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(
            part.get("text", "") for part in content
            if isinstance(part, dict) and part.get("type") in (None, "text", "output_text")
        )
    return ""


def parse_deepseek_response(data):
    if data.get("error"):
        raise RuntimeError(f"DeepSeek 生成失败：{data['error']}")
    try:
        message = data["choices"][0]["message"]
    except (KeyError, IndexError, TypeError):
        raise RuntimeError("DeepSeek 响应中没有可用的 message") from None

    usage = data.get("usage") or {}
    links = []
    searched = False
    for step in message.get("server_tool_calls") or []:
        for call in step.get("calls") or []:
            if (call.get("type") == "deepseek_web_search"
                    and call.get("kind") in {"search", "deep_search", "image_search", "deep_image_search"}
                    and call.get("status") in (None, "completed")):
                searched = True
            for source in call.get("sources") or []:
                links.append(source.get("url", ""))
            page = call.get("page") or {}
            links.append(page.get("url", ""))
    for annotation in message.get("annotations") or []:
        citation = annotation.get("url_citation") or {}
        links.append(citation.get("url", ""))

    tool_usage = usage.get("server_tool_use") or {}
    if any((tool_usage.get(key) or 0) > 0
           for key in ("tool_search", "tool_image_search")):
        searched = True
    return _message_text(message.get("content")), usage, _unique_links(links), searched


def deepseek_chat(prompt, web=False, timeout=120):
    """DeepSeek Chat Completions；web=True 时启用服务端原生搜索。"""
    base_url = os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
    body = {
        "model": os.environ.get("DEEPSEEK_MODEL", "deepseek-flash"),
        "messages": [{"role": "user", "content": prompt}],
        "thinking": {"type": "enabled" if _env_bool("DEEPSEEK_THINKING") else "disabled"},
        "max_tokens": _env_int("DEEPSEEK_MAX_TOKENS", 4096),
        "stream": False,
    }
    if web:
        # 联网工具只接受文本输出；是否搜索由模型决定，程序会检查响应中的搜索记录。
        body["tools"] = [{"type": "deepseek_web_search"}]
    data = http_json(
        base_url + "/chat/completions",
        body,
        {"Authorization": f"Bearer {_required_env('DEEPSEEK_API_KEY')}"},
        timeout,
    )
    return parse_deepseek_response(data)


def parse_gemini_response(data):
    feedback = data.get("promptFeedback") or {}
    if feedback.get("blockReason"):
        raise RuntimeError(f"Gemini 拦截了请求：{feedback['blockReason']}")
    try:
        candidate = data["candidates"][0]
    except (KeyError, IndexError, TypeError):
        raise RuntimeError("Gemini 响应中没有可用的 candidate") from None

    parts = (candidate.get("content") or {}).get("parts") or []
    text = "".join(part.get("text", "") for part in parts if not part.get("thought"))
    grounding = candidate.get("groundingMetadata") or {}
    links = []
    for chunk in grounding.get("groundingChunks") or []:
        web = chunk.get("web") or {}
        links.append(web.get("uri") or web.get("url") or "")
    searched = bool(grounding.get("webSearchQueries") or grounding.get("groundingChunks"))
    return text, data.get("usageMetadata") or {}, _unique_links(links), searched


def gemini_chat(prompt, web=False, timeout=120):
    """Gemini generateContent；web=True 时启用 Google Search grounding。"""
    base_url = os.environ.get(
        "GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"
    ).rstrip("/")
    model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
    url = f"{base_url}/models/{urllib.parse.quote(model, safe='')}:generateContent"
    body = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"maxOutputTokens": _env_int("GEMINI_MAX_TOKENS", 4096)},
    }
    if web:
        body["tools"] = [{"google_search": {}}]
    data = http_json(url, body, {"x-goog-api-key": _required_env("GEMINI_API_KEY")}, timeout)
    return parse_gemini_response(data)


def openai_chat(prompt, timeout=120):
    """任意 OpenAI 兼容 Chat Completions 服务，不声明供应商专有搜索参数。"""
    base_url = os.environ.get("OPENAI_BASE_URL", "https://api.deepseek.com").rstrip("/")
    body = {
        "model": os.environ.get("OPENAI_MODEL", "deepseek-flash"),
        "messages": [{"role": "user", "content": prompt}],
        "stream": False,
    }
    data = http_json(
        base_url + "/chat/completions",
        body,
        {"Authorization": f"Bearer {_required_env('OPENAI_API_KEY')}"},
        timeout,
    )
    if data.get("error"):
        raise RuntimeError(f"模型生成失败：{data['error']}")
    try:
        message = data["choices"][0]["message"]
    except (KeyError, IndexError, TypeError):
        raise RuntimeError("OpenAI 兼容接口响应中没有可用的 message") from None
    return _message_text(message.get("content")), data.get("usage") or {}, [], False


def tavily_search(query, max_results=4, timeout=30):
    """Tavily 搜索，返回整理好的上下文文本和来源 URL。"""
    body = {
        "api_key": _required_env("TAVILY_API_KEY"),
        "query": query,
        "search_depth": "basic",
        "max_results": max_results,
        "include_answer": True,
    }
    data = http_json("https://api.tavily.com/search", body, timeout=timeout)

    parts = []
    answer = (data.get("answer") or "").strip()
    if answer:
        if len(answer) > 800:
            answer = answer[:800] + "..."
        parts.append(f"综合摘要：{answer}")

    links = []
    for idx, item in enumerate(data.get("results") or [], 1):
        title = (item.get("title") or "").strip()
        content = re.sub(r"\s+", " ", (item.get("content") or "").strip())
        if len(content) > 400:
            content = content[:400] + "..."
        url = (item.get("url") or "").strip()
        if url:
            links.append(url)
        if title or content:
            parts.append(f"[{idx}] {title}\n{content}".strip())
    return "\n\n".join(parts), _unique_links(links)
