// Additive recall policy inspired by Verdigris's focused queries and context
// presence deduplication. No provider calls, persistent state, or text rewriting.
const followUp = /^(?:那个|这个|上次|之前|后来|然后|还有|继续|它|他|她|那件|这件|还记得|记得|怎么样|怎么了)/;
const acknowledgement = /^(?:嗯+|哦+|噢+|好[的呀啊吧]?|行|知道了|收到|谢谢[你啦]?|晚安|早安)[呀啊哦呢吧啦！!。，,.\s~～]*$/;

export function planMemoryRecall({ latest, history = [], currentMessageId, proactive = false } = {}) {
  const text = String(latest ?? '').trim();
  const isFollowUp = text.length > 0 && text.length < 20 && followUp.test(text);
  if (!text || (!proactive && acknowledgement.test(text))) return { query: '', followUp: false };
  if (proactive || !isFollowUp) return { query: text.slice(0, 800), followUp: isFollowUp };
  // One preceding user topic is enough. Do not duplicate this turn or drag
  // three unrelated topics into every short request.
  const clue = [...history].reverse().find(message =>
    message?.role === 'user' && (!currentMessageId || message.id !== currentMessageId) &&
    typeof message.content === 'string' && message.content.trim() &&
    message.content.trim() !== text && !acknowledgement.test(message.content.trim()));
  return { query: [text, clue?.content.trim().slice(0, 160)].filter(Boolean).join('\n').slice(0, 800), followUp: true };
}

export function selectMemoryAdditions(memories = [], history = []) {
  // Inspect message boundaries separately: joining can invent a match spanning
  // two unrelated turns. Require the entire exact body, never a fuzzy prefix.
  const visible = history.map(message => typeof message?.content === 'string' ? message.content : '').filter(Boolean);
  const seen = new Set();
  return memories.filter(memory => {
    if (typeof memory !== 'string' || !memory.trim() || seen.has(memory)) return false;
    seen.add(memory);
    return !visible.some(content => content.includes(memory));
  });
}
