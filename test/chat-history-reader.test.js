import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rename, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatHistoryReader, publicChatMessage } from '../src/chat-history-reader.js';

test('read-only history index keeps exact public payload, paging, isolation, restart and external-write freshness', async () => {
  const dir = await mkdtemp(join(tmpdir(),'lumi-history-'));
  const source = join(dir,'threads.json');
  const messages = Array.from({length:6},(_,i)=>({id:String(i),role:i%2?'assistant':'user',content:`正文${i}`,createdAt:new Date(1700000000000+i*1000).toISOString(),modelContent:`<thinking>思考${i}</thinking>`,requestId:'private-id'}));
  messages.splice(2,0,{id:'hidden',contentType:'dream',content:'dream'});
  const threads = {default:{id:'default',title:'聊天',assistantRemark:'老公',messages},other:{id:'other',title:'另一个',messages:[]}};
  const save = async value => { await writeFile(source+'.tmp',JSON.stringify(value)); await rename(source+'.tmp',source); };
  try {
    await save(threads);
    const reader=createChatHistoryReader(source);
    const [first,remark] = await Promise.all([reader.page('default',{limit:2}),reader.thread('default')]);
    assert.deepEqual(first.messages,messages.filter(m=>m.contentType!=='dream').slice(-2).map(publicChatMessage));
    assert.equal(first.hasMore,true);assert.equal(remark.assistantRemark,'老公');
    const second=await reader.page('default',{limit:2,before:first.nextBefore});
    assert.deepEqual(second.messages.map(m=>m.id),['2','3']);
    assert.equal(first.messages[1].thinking,'思考5');assert.equal(first.messages[1].modelContent,undefined);
    assert.equal((await reader.page('other')).messages.length,0);
    assert.equal(await reader.page('missing'),null);
    assert.deepEqual(await createChatHistoryReader(source).page('default',{limit:2}),first);
    const original=await readFile(source,'utf8');
    assert.equal(original,JSON.stringify(threads),'reading never rewrites history');
    threads.default.assistantRemark='屿';threads.default.messages.push({id:'new',role:'user',content:'新消息',createdAt:new Date(1700000010000).toISOString()});
    await save(threads); // Another process can update the archive without publishing an index.
    assert.equal((await reader.page('default',{limit:1})).messages[0].id,'new');
    await reader.publish(threads);
    threads.default.messages.at(-1).content='unsaved mutation';
    assert.equal((await reader.page('default',{limit:1})).messages[0].content,'新消息');
    await writeFile(source+'.public-index.json','broken');
    assert.equal((await createChatHistoryReader(source).page('default',{limit:1})).messages[0].id,'new');
  } finally { await rm(dir,{recursive:true,force:true}); }
});
