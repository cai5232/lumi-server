// Remove only Lumi control protocol. Protect literal code and HTML widgets;
// private blocks are consumed as a whole even when they contain fenced code.
const wrappers = 'response|final_response|assistant_response';
const privateTags = 'ephemeral_state|eventide_settlement|thinking|think|analysis|reasoning|companion_thought|memory|user_remark|emotion_update|speech|emoji_mood|gallery_collection|diary_entry|diary_action|promise_alarm_decision|calendar_events|call_decision|call_user_text|html_title|sentinel_decision|lumi_tool_calls|lumi_action|recorded_tool_results|request_failures?|light_interactions|interaction_message_ids';
const html = 'html|svg|script|style|pre|code';
const tokens = new RegExp('```[\\s\\S]*?(?:```|$)|`[^`\\n]+`' +
  `|<(${privateTags})\\b[^>]*>[\\s\\S]*?(?:<\\/\\1\\s*>|$)` +
  `|<(${html})\\b[^>]*>[\\s\\S]*?<\\/\\2\\s*>` +
  `|<\\/?(?:${wrappers}|${privateTags})\\b[^>\\n]*(?:>|$)` +
  `|&lt;\\/?(?:${wrappers}|${privateTags})(?:\\s[^&]*)?&gt;`, 'gi');
export function visibleResponse(value) {
  return String(value || '').replace(tokens, block => block.startsWith('`') || new RegExp(`^<(?:${html})\\b`,'i').test(block) ? block : '').trim();
}
