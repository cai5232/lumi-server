// Tag-driven actions: the model writes <lumi_action name="...">{...}</lumi_action>
// inline in its reply and the server executes the action after the reply is
// finalized, without a paid tool-result round trip. Only fire-and-forget
// actions (the model does not need the return value to compose its reply)
// belong here; anything whose result shapes the answer stays a native tool.

const TAG_PATTERN = /<lumi_action\s+name=["']([^"']+)["']\s*>([\s\S]*?)(?:<\/lumi_action\s*>|$)/gi;

function looseJSON(text) {
  try { return JSON.parse(String(text || "").match(/\{[\s\S]*\}/)?.[0] || text); }
  catch { return null; }
}

// Returns { cleanText, actions: [{ name, args }] }. Tags for actions outside
// allowedNames are still stripped from the text but never executed.
export function parseTagActions(text, allowedNames) {
  const allowed = new Set(allowedNames || []);
  const actions = [];
  const cleanText = String(text || "").replace(TAG_PATTERN, (block, name, payload) => {
    if (!allowed.has(name)) return "";
    const args = looseJSON(payload);
    // Cap per reply so a looping model cannot fire dozens of real actions.
    if (args && typeof args === "object" && !Array.isArray(args) && actions.length < 4) actions.push({ name, args });
    return "";
  });
  return { cleanText: cleanText.replace(/\n{3,}/g, "\n\n").trim(), actions };
}

function schemaHint(schema) {
  const properties = schema?.properties && typeof schema.properties === "object" ? schema.properties : {};
  const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
  const parts = Object.entries(properties).map(([key, spec]) => {
    const bits = [key, spec?.type === "integer" ? "integer" : spec?.type === "number" ? "number" : spec?.type === "boolean" ? "boolean" : "string"];
    bits.push(required.has(key) ? "必填" : "可选");
    if (Number.isFinite(spec?.minimum) && Number.isFinite(spec?.maximum)) bits.push(`${spec.minimum}-${spec.maximum}`);
    if (spec?.description) bits.push(String(spec.description).slice(0, 120));
    return bits.join("，");
  });
  return parts.join("；");
}

// actions: [{ name, description, schema }] — schemas must already reflect the
// current mode (e.g. autonomous mail_send with to/cc stripped).
export function buildTagActionInstruction(actions) {
  if (!Array.isArray(actions) || !actions.length) return "";
  const lines = actions.map(action =>
    `- ${action.name}：${String(action.description || "").slice(0, 300)} 参数：${schemaHint(action.schema) || "无"}`
  );
  return [
    "# 快捷动作标签",
    "以下动作不需要等待返回结果。要执行时，在回复正文里写一行标签，服务器看到就会立即执行；执行结果下一轮对话会告诉你。写了标签就把事情当作已经办了，直接用已完成的语气告诉用户（例如“邮件发啦”），不要说“我去发一下”“稍后告诉你”。",
    "格式（标签中间必须是合法 JSON）：",
    '<lumi_action name="动作名">{"参数":"值"}</lumi_action>',
    "",
    "可用动作：",
    ...lines,
    "",
    "只在用户要求或情境确实需要时使用；同一动作一轮最多写一次，参数必须齐全。",
  ].join("\n");
}

// Names eligible for tag execution by default. Everything else keeps the
// native tool-call path. LUMI_TAG_ACTIONS overrides (comma separated; empty
// string disables tag actions entirely).
export function tagActionWhitelist(env = process.env) {
  if (Object.prototype.hasOwnProperty.call(env, "LUMI_TAG_ACTIONS")) {
    return String(env.LUMI_TAG_ACTIONS || "").split(",").map(name => name.trim()).filter(Boolean);
  }
  return ["lumi_email_mail_send", "lumi_lock_app", "lumi_unlock_app"];
}
