// ChatGPT 的导出（conversations.json 读进来的那个数组）→ 统一格式的一句句话。这里不碰文件，浏览器里也能用。
// · 导出里的钟点是世界时，没记用的人当时在哪儿，所以要告诉它一个时区（tz，写「洲/城市」那种名字）。出远门的那几天钟点会差出几个小时，这种导出里补不回来。
// · 一个窗口里重新生成过的回答、改过再发的话，导出里都留着（一棵树）；这里只收现在窗口里看得见的那一条线。
// · 系统提示、工具调用、思考过程不收；图只数张数。
// ⚠ 这是照导出文件的样子写的，只拿 sample/ 里编的那份假导出跑过，还没拿真的导出验过。
export function fromChatGPT(convs, tz) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const localAt = (secs) => {      // 世界时的秒数 → 那个时区墙上的钟 + 它跟世界时差多少
    const ms = Math.round(secs * 1000), p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value])), wall = `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
    const off = Math.round((Date.parse(wall + 'Z') - Math.floor(ms / 1000) * 1000) / 6e4), a = Math.abs(off);
    return `${wall}${off < 0 ? '-' : '+'}${String(a / 60 | 0).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
  };
    const list = [];
    for (const conv of convs) {
    const map = conv.mapping || {}, line = [];
    for (let id = conv.current_node; id && map[id]; id = map[id].parent) line.unshift(map[id]);      // 从现在停着的那一句往回走到头：就是窗口里看得见的那条线
    for (const node of line.length ? line : Object.values(map)) {
      const m = node.message; if (!m || !m.create_time || m.metadata?.is_visually_hidden_from_conversation) continue;
      const role = m.author?.role; if (role !== 'user' && role !== 'assistant') continue;
      const c = m.content || {}; if (c.content_type !== 'text' && c.content_type !== 'multimodal_text') continue;
      const parts = c.parts || [], text = parts.map((p) => (typeof p === 'string' ? p : p?.content_type === 'audio_transcription' ? p.text || '' : '')).join('\n').trim();
      const imgs = parts.filter((p) => p?.content_type === 'image_asset_pointer').length, voice = parts.some((p) => p?.content_type === 'audio_transcription');
      if (!text && !imgs) continue;
      const out = { at: localAt(m.create_time), who: role === 'user' ? 'user' : 'ai', text };
      if (imgs) { out.kind = 'image'; out.n = imgs; } else if (voice) out.kind = 'voice';
      if (role === 'assistant' && m.metadata?.model_slug) out.model = m.metadata.model_slug;
      if (conv.title) out.chat = conv.title;
      list.push(out);
    }
  }
  return list;
}
