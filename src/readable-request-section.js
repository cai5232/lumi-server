const labels={messageIndex:'消息编号',blockIndex:'内容块编号',message:'消息信息',role:'角色',content:'正文',type:'类型',text:'文本',thinking:'思考',name:'名称',description:'说明',input:'参数',content_block:'内容块',tool_use_id:'对应工具调用',cache_control:'缓存控制',usage:'用量',finishReason:'结束原因'};
// Formatting is display-only. JSON strings are decoded once; literal backslash-n
// in user text is never replaced. Every value remains in the rendered section.
export function readableRequestSection(content){
 let value;try{value=JSON.parse(content);}catch{return content;}
 if(!value||typeof value!=='object')return content;
 function render(item,depth=0){
  if(typeof item==='string')return item;
  if(item===null)return 'null';
  if(Array.isArray(item))return item.length?item.map((entry,i)=>`〔${i+1}〕\n${render(entry,depth+1)}`).join('\n\n────────\n\n'):'（空列表）';
  if(typeof item!=='object')return String(item);
  const entries=Object.entries(item);if(!entries.length)return '（空对象）';
  return entries.map(([key,entry])=>`${labels[key]||key}\n${render(entry,depth+1)}`).join('\n\n');
 }
 return render(value);
}
