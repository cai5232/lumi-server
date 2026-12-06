import {openHarnessRequestCapture} from '../src/harness-request-capture.js';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {query} from '@anthropic-ai/claude-agent-sdk';
const dir=await mkdtemp(join(tmpdir(),'lumi-native-prompts-'));const requests=[];
for(const p of ['.claude/output-styles','.claude/rules','.claude/skills/lumi-probe','config'])await mkdir(join(dir,p),{recursive:true});
await writeFile(join(dir,'CLAUDE.md'),'CLAUDE_FILE_NATIVE_MARKER');
await writeFile(join(dir,'.claude/rules/probe.md'),'RULE_FILE_NATIVE_MARKER');
await writeFile(join(dir,'.claude/output-styles/lumi-probe.md'),'---\nname: lumi-probe\ndescription: Probe output style\n---\nOUTPUT_STYLE_NATIVE_MARKER');
await writeFile(join(dir,'.claude/skills/lumi-probe/SKILL.md'),'---\nname: lumi-probe\ndescription: Use for the prompt probe\n---\nSKILL_BODY_NATIVE_MARKER');
function frame(res,event,data){res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);}
const server=createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;const body=raw?JSON.parse(raw):{};
 if(!req.url.startsWith('/v1/messages')||req.url.includes('count_tokens')){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({input_tokens:100}));return;}
 requests.push(body);const first=requests.length===1;const id='msg_'+requests.length;
 res.writeHead(200,{'content-type':'text/event-stream'});
 frame(res,'message_start',{type:'message_start',message:{id,type:'message',role:'assistant',model:body.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:100,output_tokens:1}}});
 if(first){frame(res,'content_block_start',{type:'content_block_start',index:0,content_block:{type:'tool_use',id:'skill_probe',name:'Skill',input:{}}});frame(res,'content_block_delta',{type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:'{"skill":"lumi-probe"}'}});}
 else{frame(res,'content_block_start',{type:'content_block_start',index:0,content_block:{type:'text',text:''}});frame(res,'content_block_delta',{type:'content_block_delta',index:0,delta:{type:'text_delta',text:'probe complete'}});}
 frame(res,'content_block_stop',{type:'content_block_stop',index:0});frame(res,'message_delta',{type:'message_delta',delta:{stop_reason:first?'tool_use':'end_turn',stop_sequence:null},usage:{output_tokens:5}});frame(res,'message_stop',{type:'message_stop'});res.end();
});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const capture=await openHarnessRequestCapture({baseURL:`http://127.0.0.1:${server.address().port}/`,key:'local-probe-only'});
const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),60000);let q;let sessionId;
try{
 const options={cwd:dir,env:{PATH:process.env.PATH,HOME:dir,CLAUDE_CONFIG_DIR:join(dir,'config'),ANTHROPIC_API_KEY:'local-probe-only',ANTHROPIC_BASE_URL:capture.baseURL,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1',CLAUDE_CODE_MAX_RETRIES:'0'}};
 q=query({prompt:'Probe the lumi-probe skill once.',options:{cwd:dir,env:{PATH:process.env.PATH,HOME:dir,CLAUDE_CONFIG_DIR:join(dir,'config'),ANTHROPIC_API_KEY:'local-probe-only',ANTHROPIC_BASE_URL:capture.baseURL,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1',CLAUDE_CODE_MAX_RETRIES:'0'},model:'kimi-for-coding',systemPrompt:{type:'custom',prompt:'SYSTEM_NATIVE_MARKER',snapshot:false},settingSources:['project'],settings:{autoCompactEnabled:false,outputStyle:'lumi-probe'},tools:['Skill'],skills:['lumi-probe'],permissionMode:'dontAsk',persistSession:true,maxTurns:3,abortController:controller,hooks:{UserPromptSubmit:[{hooks:[async()=>({hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:'HOOK_NATIVE_MARKER'}})]}]}}});
 for await(const m of q){if(m.type==='system'&&m.subtype==='init')sessionId=m.session_id;if(m.type==='result'&&m.is_error)throw Error(m.subtype);}
 const first=JSON.stringify(requests[0]||{}),all=JSON.stringify(requests);
 const checks={system:first.includes('SYSTEM_NATIVE_MARKER'),claude:first.includes('CLAUDE_FILE_NATIVE_MARKER'),rules:first.includes('RULE_FILE_NATIVE_MARKER'),outputStyle:first.includes('OUTPUT_STYLE_NATIVE_MARKER'),hook:first.includes('HOOK_NATIVE_MARKER'),skillListed:(requests[0]?.tools||[]).some(t=>t.name==='Skill'),skillBodyLoaded:all.includes('SKILL_BODY_NATIVE_MARKER')};
 for(const [name,passed] of Object.entries(checks))assert.ok(passed,name);
 const locations=Object.fromEntries(['SYSTEM_NATIVE_MARKER','CLAUDE_FILE_NATIVE_MARKER','RULE_FILE_NATIVE_MARKER','OUTPUT_STYLE_NATIVE_MARKER','HOOK_NATIVE_MARKER'].map(marker=>[marker,JSON.stringify(requests[0].system).includes(marker)?'system':'messages']));
 q.close();await writeFile(join(dir,'.claude/rules/probe.md'),'RULE_UPDATED_NATIVE_MARKER');
 let resumed;
 q=query({prompt:'Continue the same session.',options:{...options,model:'kimi-for-coding',resume:sessionId,systemPrompt:{type:'custom',prompt:'SYSTEM_NATIVE_MARKER',snapshot:false},settingSources:['project'],settings:{autoCompactEnabled:false,outputStyle:'lumi-probe'},tools:[],skills:[],permissionMode:'dontAsk',abortController:controller}});
 for await(const m of q){if(m.type==='system'&&m.subtype==='init')resumed=m.session_id;if(m.type==='result'&&m.is_error)throw Error(m.subtype);}
 assert.equal(resumed,sessionId);assert.ok(JSON.stringify(requests.at(-1)).includes('RULE_UPDATED_NATIVE_MARKER'));
 assert.equal(capture.requests.length,requests.length);for(let i=0;i<requests.length;i++)assert.deepEqual(capture.requests[i].body,requests[i]);
 console.log(JSON.stringify({capturedFinalBodiesMatchUpstream:true,sdk:'0.3.330',requests:requests.length,...checks,locations,resumedSameSession:true,updatedRuleLoaded:true}));
}catch(e){console.log(JSON.stringify({probeError:String(e.message).slice(0,200),requests:requests.length}));process.exitCode=1;}
finally{clearTimeout(timer);q?.close();await capture.close();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
