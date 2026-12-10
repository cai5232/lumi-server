import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function listen(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
}

async function freePort() {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startBackend(port, env) {
  const child = spawn(process.execPath, ["--import", new URL('./mock-model-fetch.js', import.meta.url).pathname, "src/index.js"], { cwd: new URL("..", import.meta.url), env: { ...process.env, ...env, PORT: String(port) }, stdio: "inherit" });
  let lastHealthFailure = "no response";
  for (let i = 0; i < 600; i++) {
    if (child.exitCode !== null) throw new Error(`backend exited: ${child.exitCode}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return child;
      lastHealthFailure = `${response.status}: ${await response.text()}`;
    } catch { /* Still starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  child.kill();
  throw new Error(`backend did not start (${lastHealthFailure})`);
}

async function stopBackend(child) {
  if (!child || child.exitCode !== null) return;
  const stopped = new Promise((resolve) => child.once("exit", resolve));
  child.kill();
  await stopped;
}

test("keepalive idle cap is measured from user activity, not previous probes", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "lumi-idle-cap-"));
  const provider = createServer(async (req, res) => {
    for await (const _chunk of req) { /* drain request */ }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(req.method === "GET" ? "[]" : JSON.stringify({
      type: "message", content: [{ type: "text", text: "ack" }], stop_reason: "end_turn",
      usage: { input_tokens: 2048, cache_read_input_tokens: 2048 }
    }));
  });
  const providerPort = await listen(provider);
  const port = await freePort();
  const env = {
    LUMI_DATA_DIR: dataDir,
    LUMI_TEST_MODEL_TARGET: `http://127.0.0.1:${providerPort}`, LUMI_MODEL_API_URL: `http://127.0.0.1:${providerPort}/v1`,
    LUMI_MEMORY_API_URL: `http://127.0.0.1:${providerPort}`,
    LUMI_MODEL_API_KEY: "test",
    LUMI_MODEL_NAME: "anthropic/claude-sonnet-4.6",
    LUMI_CACHE_KEEPALIVE_ENABLED: "true",
    LUMI_CACHE_KEEPALIVE_TOKEN: "test",
    LUMI_PUSH_API_TOKEN: "test",
    LUMI_CACHE_KEEPALIVE_MAX_IDLE_MS: "3600000"
  };
  let child;
  try {
    child = await startBackend(port, env);
    const base = `http://127.0.0.1:${port}`;
    const chat = await fetch(`${base}/v1/chats/default/messages`, {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer test" },
      body: JSON.stringify({ content: "缓存测试", systemPrompt: "稳定的系统提示词".repeat(500), provider: "custom", model: "anthropic/claude-sonnet-4-6", customProvider: { apiKey: "test", baseURL: "https://model.test/v1", apiFormat: "anthropic" } })
    }).then(r => r.json());
    assert.ok(chat.assistantMessage);
    await stopBackend(child);
    child = undefined;
    const path = join(dataDir, "threads.json");
    const threads = JSON.parse(await readFile(path, "utf8"));
    threads.default.messages.find(m => m.role === "user").createdAt = new Date(Date.now() - 2 * 3600_000).toISOString();
    threads.default.cacheRequestStartedAt = Date.now() - 46 * 60_000;
    threads.default.cacheKeepaliveAt = Date.now() - 46 * 60_000;
    await writeFile(path, JSON.stringify(threads));
    child = await startBackend(port, env);
    const result = await fetch(`${base}/v1/internal/cache-keepalive`, {
      method: "POST", headers: { authorization: "Bearer test" }
    }).then(r => r.json());
    assert.equal(result.attempted, false);
    assert.equal(result.reason, "too_idle");
  } finally {
    await stopBackend(child);
    await new Promise(resolve => provider.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("keepalive reads the old prefix and the next chat reads its assistant prefix", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "lumi-cache-test-"));
  const seen = [];
  const normalSeen = [];
  const cache = new Set();
  let releaseSecondKeepalive;
  let secondKeepaliveArrived;
  const secondKeepaliveStarted = new Promise((resolve) => { secondKeepaliveArrived = resolve; });
  const provider = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (req.url?.includes("/api/integrations/")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ related: "" }));
      return;
    }
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("[]");
      return;
    }
    const body = JSON.parse(raw);
    const plain = body.messages.map((message) => ({ role: message.role, content: typeof message.content === "string" ? message.content : message.content.map((block) => block.text) }));
    const breakpoints = body.messages.flatMap((message, index) =>
      Array.isArray(message.content) && message.content.some((block) => block.cache_control) ? [index] : []);
    const cachePrefix = (messages) => messages.map((message) => ({
      ...message,
      content: Array.isArray(message.content) && message.content.length === 1 ? message.content[0] : message.content
    }));
    const keys = breakpoints.map((index) => JSON.stringify({ model: body.model, system: JSON.stringify(body.system || ""), prefix: cachePrefix(plain.slice(0, index + 1)) }));
    const hitKey = keys.filter((key) => cache.has(key)).at(-1);
    const hit = Boolean(hitKey);
    for (const key of keys) cache.add(key);
    // A completed assistant reply becomes part of the reusable prefix on the
    // following request, matching how this test models Anthropic cache reads.
    cache.add(JSON.stringify({ model: body.model, system: JSON.stringify(body.system || ""), prefix: cachePrefix([...plain, { role: "assistant", content: "AI 原始回复" }]) }));

    const observation = {
      plain, system: JSON.stringify(body.system || ""), breakpoints, keys, hit, hitKey,
      emotionEvaluation: plain.some((message) => typeof message.content === "string" && message.content.includes("情绪状态评估器"))
    };
    seen.push(observation);
    if (!observation.emotionEvaluation) normalSeen.push(observation);
    if (normalSeen.length === 3) {
      secondKeepaliveArrived();
      await new Promise((resolve) => { releaseSecondKeepalive = resolve; });
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ type: "message", content: [{ type: "text", text: "AI 原始回复" }], stop_reason: "end_turn", usage: { input_tokens: 2048, cache_read_input_tokens: hit ? 2048 : 0, cache_creation_input_tokens: hit ? 256 : 2048 } }));
  });
  const providerPort = await listen(provider);
  const port = await freePort();
  const env = {
    LUMI_DATA_DIR: dataDir,
    LUMI_TEST_MODEL_TARGET: `http://127.0.0.1:${providerPort}`, LUMI_MODEL_API_URL: `http://127.0.0.1:${providerPort}/v1`,
    LUMI_MEMORY_API_URL: `http://127.0.0.1:${providerPort}`,
    LUMI_MODEL_API_KEY: "test",
    LUMI_MODEL_NAME: "anthropic/claude-sonnet-4.6",
    LUMI_SYSTEM_PROMPT: "",
    LUMI_CACHE_KEEPALIVE_ENABLED: "true",
    LUMI_CACHE_KEEPALIVE_TOKEN: "test",
    LUMI_PUSH_API_TOKEN: "test"
  };
  let child;
  try {
    child = await startBackend(port, env);
    const base = `http://127.0.0.1:${port}`;
    const chat = (content, systemPrompt) => fetch(`${base}/v1/chats/default/messages`, {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer test" },
      body: JSON.stringify({ content, systemPrompt, provider: "custom", model: "anthropic/claude-sonnet-4-6", customProvider: { apiKey: "test", baseURL: "https://model.test/v1", apiFormat: "anthropic" } })
    }).then((response) => response.json());
    const first = await chat("第一条消息", "稳定的系统提示词".repeat(500));
    assert.ok(first.assistantMessage, JSON.stringify(first));
    assert.equal(normalSeen.length, 1);
    await stopBackend(child);
    child = undefined;
    const path = join(dataDir, "threads.json");
    const threads = JSON.parse(await readFile(path, "utf8"));
    threads.default.cacheRequestStartedAt = Date.now() - 46 * 60_000;
    await writeFile(path, JSON.stringify(threads));
    child = await startBackend(port, env);
    const keepalive = await fetch(`${base}/v1/internal/cache-keepalive`, {
      method: "POST", headers: { authorization: "Bearer test" }
    }).then((response) => response.json());
    assert.equal(keepalive.hit, true, JSON.stringify(keepalive));
    assert.equal(normalSeen[1].hit, true);
    const assistantKey = normalSeen[1].keys.at(-1);
    assert.ok(assistantKey.includes("AI 原始回复"), "the refreshed boundary must contain the assistant response");
    assert.deepEqual(normalSeen[1].plain.at(-2).content, [first.assistantMessage.content]);
    await stopBackend(child);
    child = undefined;
    const refreshedThreads = JSON.parse(await readFile(path, "utf8"));
    refreshedThreads.default.cacheKeepaliveAt = Date.now() - 46 * 60_000;
    await writeFile(path, JSON.stringify(refreshedThreads));
    child = await startBackend(port, env);
    const secondKeepaliveRequest = fetch(`${base}/v1/internal/cache-keepalive`, {
      method: "POST", headers: { authorization: "Bearer test" }
    }).then((response) => response.json());
    await secondKeepaliveStarted;
    const nextChatRequest = chat("第二条消息", "稳定的系统提示词".repeat(500));
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(normalSeen.length, 3, "a real chat must wait for the running keepalive");
    releaseSecondKeepalive();
    const secondKeepalive = await secondKeepaliveRequest;
    assert.equal(secondKeepalive.hit, true, JSON.stringify(secondKeepalive));
    assert.equal(normalSeen[2].hitKey, assistantKey, "later keepalives must read the assistant prefix");
    const next = await nextChatRequest;
    assert.ok(next.assistantMessage, JSON.stringify(next));
    assert.equal(normalSeen[3].hit, true);
    assert.equal(normalSeen[3].hitKey, assistantKey, "the next chat must read the assistant prefix");
    assert.equal(normalSeen[0].system, normalSeen[1].system, "original and keepalive system prompts must match byte for byte");
    assert.equal(normalSeen[1].system, normalSeen[3].system, "keepalive and real chat system prompts must match byte for byte");
    const health = await fetch(`${base}/health`).then((response) => response.json());
    assert.equal(health.cache.prompt.lastChatContinuity.sameSystemPrompt, true);
    assert.equal(health.cache.prompt.lastChatContinuity.sameAssistantPrefix, true);
    assert.equal(health.cache.prompt.lastChatContinuity.readTokens, 2048);
    const finalThreads = JSON.parse(await readFile(path, "utf8"));
    assert.equal(finalThreads.default.messages.at(-1).id, next.assistantMessage.id, "keepalive must not overwrite the chat");
    await stopBackend(child);
    child = undefined;
    finalThreads.default.cacheRequestStartedAt = Date.now() - 46 * 60_000;
    finalThreads.default.cacheKeepaliveAt = Date.now() - 46 * 60_000;
    await writeFile(path, JSON.stringify(finalThreads));
    child = await startBackend(port, env);
    const thirdKeepalive = await fetch(`${base}/v1/internal/cache-keepalive`, {
      method: "POST", headers: { authorization: "Bearer test" }
    }).then((response) => response.json());
    assert.equal(thirdKeepalive.hit, true);
    await stopBackend(child);
    child = undefined;
    env.LUMI_SYSTEM_PROMPT = "旧环境变量提示词".repeat(500);
    child = await startBackend(port, env);
    const changed = await chat("第三条消息", "旧客户端提示词".repeat(500));
    assert.ok(changed.assistantMessage);
    assert.equal(normalSeen[5].hit, true, "legacy environment and client prompts must not replace the backend prompt");
    assert.equal(normalSeen[5].system, normalSeen[3].system, "the backend prompt remains canonical");
    const changedHealth = await fetch(`${base}/health`).then((response) => response.json());
    assert.equal(changedHealth.cache.prompt.lastChatContinuity.sameSystemPrompt, true);
    assert.equal(changedHealth.cache.prompt.lastChatContinuity.sameAssistantPrefix, true);
    assert.equal(changedHealth.cache.prompt.lastChatContinuity.readTokens, 2048);
  } finally {
    await stopBackend(child);
    await new Promise((resolve) => provider.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  }
});
