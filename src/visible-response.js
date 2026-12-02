// Only Lumi's control protocol is removed. HTML widgets, ordinary angle brackets
// and literal tag examples inside code remain untouched.
const wrappers = 'response|final_response|assistant_response';
const privateTags = 'thinking|think|analysis|reasoning|companion_thought|memory|user_remark|emotion_update|speech|emoji_mood|gallery_collection|diary_entry|diary_action|promise_alarm_decision|calendar_events|call_decision|call_user_text|html_title|sentinel_decision|lumi_tool_calls|recorded_tool_results|request_failures?';
export function visibleResponse(value) {
  return String(value || '').split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/g).map((part,index)=>{
    if(index%2)return part;
    return part
      .replace(new RegExp(`<(${privateTags})\\b[^>]*>[\\s\\S]*?(?:<\\/\\1\\s*>|$)`,'gi'),'')
      .replace(new RegExp(`<\\/?(?:${wrappers}|${privateTags})\\b[^>\\n]*(?:>|$)`,'gi'),'')
      .replace(new RegExp(`&lt;\\/?(?:${wrappers}|${privateTags})(?:\\s[^&]*)?&gt;`,'gi'),'');
  }).join('').trim();
}
