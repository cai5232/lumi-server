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

test('photo sources reuse the small read model, preserve exact originals and recheck current exclusions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lumi-photo-source-'));
  const source = join(dir, 'threads.json');
  const user={id:'u',role:'user',content:'照片原话\n🐈',createdAt:'2026-12-21T00:00:00Z',modelImageIDs:['private-image-id']};
  const reply={id:'a',role:'assistant',content:'<response>助手原文</response>',createdAt:'2026-12-21T00:00:01Z'};
  const threads={default:{id:'default',messages:[user,reply],contextExcludedMessageIDs:[]}};
  try {
    await writeFile(source,JSON.stringify(threads));
    const reader=createChatHistoryReader(source);
    const rows=await Promise.all(Array.from({length:40},()=>reader.visualSource('u')));
    assert.equal(rows[0].message.text,user.content);
    assert.equal((await reader.visualSource('u',{reply:true})).message.text,reply.content);
    rows[0].message.text='unsaved mutation';
    assert.equal((await reader.visualSource('u')).message.text,user.content);
    assert.equal((await reader.page('default'))._visualSources,undefined);
    assert.equal((await reader.page('default')).messages[0].modelImageIDs,undefined);
    threads.default.contextExcludedMessageIDs=['u'];
    await writeFile(source+'.tmp',JSON.stringify(threads));await rename(source+'.tmp',source);
    assert.equal((await reader.visualSource('u')).active,false);
    threads.default.contextExcludedMessageIDs=[];threads.default.contextVisualsExcludedBefore='2026-12-22T00:00:00Z';
    await writeFile(source+'.tmp',JSON.stringify(threads));await rename(source+'.tmp',source);
    assert.equal((await reader.visualSource('u')).active,false);
    threads.default.messages=[];
    await writeFile(source+'.tmp',JSON.stringify(threads));await rename(source+'.tmp',source);
    assert.equal(await reader.visualSource('u'),null);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
