// A UI receipt of what was actually composed into THIS model input. Never use
// a longer source window, summarize stored memories, or manufacture a recall.
export function memoryHighlightsForInput({ requestContent = '', memories = [], assocBlock = '', assocItem, photoText = '' } = {}) {
  const input = String(requestContent);
  const highlights = [];
  const core = input.match(/<core_memories\b[^>]*>([\s\S]*?)<\/core_memories>/)?.[1] || '';
  for (const memory of memories) {
    const text = String(memory);
    if (text && core.includes(text)) highlights.push({ source: 'recall', text });
  }
  if (assocItem?.use === 'mention' && assocBlock && input.includes(assocBlock)) {
    highlights.push({ source: 'assoc', date: String(assocItem.date || '').slice(0, 10), text: assocBlock });
  }
  // This is the exact JSON-quoted external-evidence text used on the wire,
  // including its escaping, rather than additional source material from disk.
  const encodedPhoto = JSON.stringify(photoText).replaceAll('<', '\\u003c');
  if (photoText && input.includes('<visual_memory>') && input.includes(encodedPhoto)) {
    highlights.push({ source: 'photo', text: encodedPhoto });
  }
  return highlights;
}
