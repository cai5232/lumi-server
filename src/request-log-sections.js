const pretty=value=>JSON.stringify(value,null,2);
export function requestLogSections(record){
 let input;try{input=JSON.parse(record.requestJSON||'{}');}catch{input={unparsed:record.requestJSON||''};}
 const sections=[];
 const add=(id,title,subtitle,value)=>{if(value===undefined)return;const content=typeof value==='string'?value:pretty(value);if(!content)return;sections.push({id,title,subtitle,content,structured:typeof value!=='string',characters:content.length});};
 add('source','记录来源','日志的实际记录范围',input.notice||(record.provider==='kimi-harness'?'旧日志：记录的是 SDK 之前的输入，不能还原最终上游内容。':'API 请求正文'));
 const calls=input.source==='sdk_upstream_http'?input.requests:[{body:input.applicationInput||input}];
 for(const [round,call] of calls.entries()){
  const body=call.body||{},prefix=calls.length>1?`第 ${round+1} 次 · `:'',key=`r${round+1}`;
  add(key+'-system',prefix+'System Prompt','实际请求中的系统指令原文',body.system??body.messages?.filter?.(m=>['system','developer'].includes(m.role))); 
  const groups={native:[],history:[],current:[],tools:[]};
  const messages=Array.isArray(body.messages)?body.messages:[];
  const lastUser=messages.findLastIndex(m=>m.role==='user');
  for(const [index,message] of messages.entries()){
   if(!body.system&&['system','developer'].includes(message.role))continue;
   const {content,...metadata}=message;
   const blocks=Array.isArray(content)?content:[content??''];
   for(const [blockIndex,block] of blocks.entries()){
    const text=typeof block==='string'?block:block?.text||'';
    const group=['tool_use','tool_result'].includes(block?.type)||['tool','function'].includes(message.role)?'tools':/<system-reminder>|<lumi_persona\b|<user-prompt-submit-hook>/i.test(text)?'native':index===lastUser?'current':'history';
    groups[group].push({messageIndex:index,blockIndex,message:metadata,content:block});
   }
   if(!blocks.length)groups.history.push({messageIndex:index,message});
  }
  for(const [name,title,hint] of [['native','SDK 附加指令','CLAUDE.md、Rules、Output Styles、Hooks 等原生附加上下文'],['history','对话上下文','上游实际收到的历史消息、思考及其他上下文'],['current','当前消息','最后一条用户消息的完整内容'],['tools','工具调用与结果','上游实际收到的工具调用和返回']])if(groups[name].length)add(key+'-'+name,prefix+title,hint,groups[name]);
  add(key+'-definitions',prefix+'工具定义','本次实际发送的完整工具 schema',body.tools);
  const {system,messages:unusedMessages,tools,...parameters}=body;
  if(!Array.isArray(body.messages)&&body.messages!==undefined)parameters.messages=body.messages;
  add(key+'-parameters',prefix+'请求参数','模型、缓存、输出预算及其他实际字段',{...parameters,transport:{sequence:call.sequence,status:call.status,path:call.path,startedAt:call.startedAt,transportError:call.transportError}});
 }
 let response;try{response=JSON.parse(record.responseJSON||'{}');}catch{response=record.responseJSON||'';}
 add('response','模型回复','本轮回复、用量或错误的完整记录',response);
 return sections;
}
