// Ombre Brain (official P0luz/Ombre-Brain) memory backend.
// Talks to the streamable-http MCP endpoint `/mcp` with a static Bearer token
// (OMBRE_MCP_AUTH_MODE=token on the server side). Stateless JSON-RPC: Ombre
// answers plain JSON without an Mcp-Session-Id handshake.
//
// Tool mapping (lumi-server needs only these four):
//   search  -> breath_search(query, max_results)
//   write   -> hold(content)            (LLM tagging optional; verbatim fallback)
//   get     -> breath_search(query=<full bucket_id>)  (direct raw content read)
//   update  -> trace(bucket_id, content=<full replacement>)

export function createOmbreMemory({ baseUrl, token, timeoutMs = 8000 } = {}) {
  const root = String(baseUrl || "").replace(/\/+$/, "");
  let nextId = 0;

  async function callTool(name, args) {
    if (!root || !token) throw new Error("memory_not_configured");
    const response = await fetch(`${root}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: `lumi-${Date.now()}-${++nextId}`,
        method: "tools/call",
        params: { name, arguments: args },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`memory_http_${response.status}`);
    const data = await response.json().catch(() => null);
    if (!data) throw new Error(`记忆库返回 ${response.status}`);
    if (data.error) throw new Error(String(data.error.data || data.error.message || `记忆库 RPC 错误 ${data.error.code}`).slice(0, 300));
    const result = data.result;
    if (!result || typeof result !== "object") throw new Error("memory_missing_tool_result");
    if (result?.isError) {
      const message = result.structuredContent?.result || result.content?.map((part) => part.text || "").join("\n") || "memory_tool_error";
      throw new Error(String(message).slice(0, 300));
    }
    return String(result?.structuredContent?.result ?? result?.content?.map((part) => part.text || "").join("\n") ?? "");
  }

  // Native search may prefix IDs with exact-id, date, pin, or semantic markers.
  // These are transport headers; the stored Markdown is never rewritten.
  function parseBuckets(text) {
    const source = String(text);
    const headers = [...source.matchAll(/^(?:(?:🛡️|📌|⚓)\s*)?(?:\[(?!bucket_id:)[^\]\r\n]*\]\s*)*\[bucket_id:([^\]\r\n]+)\][^\r\n]*(?:\r?\n|$)/gm)];
    if (!headers.length && source.includes('[bucket_id:')) throw new Error('memory_result_format_mismatch');
    return headers.map((header, index) => {
      const end = headers[index + 1]?.index ?? source.length;
      const content = source.slice(header.index + header[0].length, end)
        .replace(/\n\n=== ombre:result-ids ===\n```json\n[\s\S]*?```\s*$/, '')
        .replace(/\n?👣 Footprint：[^\n]*\s*$/, '').trim();
      return { id: header[1].trim(), content };
    }).filter(bucket => bucket.id && bucket.content);
  }

  return {
    async search(query, limit = 8) {
      const text = await callTool("breath_search", { query: String(query).slice(0, 800), max_results: limit });
      return parseBuckets(text);
    },
    async write(content) {
      const acknowledgement = await callTool("hold", { content: String(content) });
      if (!acknowledgement.trim()) throw new Error("memory_empty_acknowledgement");
      return true;
    },
    async get(id) {
      const text = await callTool("breath_search", { query: String(id), max_results: 1 });
      const [bucket] = parseBuckets(text);
      return bucket || { id: String(id), content: text.trim() };
    },
    async update(id, content) {
      await callTool("trace", { bucket_id: String(id), content: String(content) });
      return { saved: true };
    },
  };
}
