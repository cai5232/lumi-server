// Exact host text and visibility; no model prompts or photo bytes in this view.
export function visualSourceMessage(thread, message, attachments = [], parentID = undefined) {
  if (parentID === undefined) {
    const index = thread.messages?.findIndex(m => m.id === message.id) ?? -1;
    parentID = index > 0 ? thread.messages[index - 1].id : null;
  }
  const active = !(thread.contextExcludedMessageIDs || []).includes(message.id) && !message.contextExcluded &&
    !(message.role === 'user' && message.modelImageIDs?.length && thread.contextVisualsExcludedBefore &&
      Date.parse(message.createdAt) <= Date.parse(thread.contextVisualsExcludedBefore));
  return { active, message: { id: message.id, conversation_id: thread.id, channel_id: 'main',
    created_at: message.createdAt, text: message.content || '', attachments, parent_id: parentID,
    role: message.role, ordinary: !message.proactive, proactive: message.proactive === true,
    archived: false, listable: active } };
}

export function visualSourceIndex(thread, publicMessages) {
  const publicByID = new Map(publicMessages.map(m => [m.id, m]));
  const rows = {}, messages = thread.messages || [];
  let nextReply = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    const row = visualSourceMessage(thread, message, [], i > 0 ? messages[i - 1].id : null);
    row.replyID = nextReply?.role === 'assistant' ? nextReply.id : null;
    const text = row.message.text;
    delete row.message.text;
    // Most original text already lives in the public read model. Preserve any
    // difference privately instead of reconstructing or rewriting original text.
    if (publicByID.get(message.id)?.content !== text) row.originalText = text;
    rows[message.id] = row;
    if (['user', 'assistant'].includes(message.role)) nextReply = message;
  }
  return rows;
}
