import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { checkAntiBaguwen, createAntiBaguwenGuard, antiBaguwenVisibleText } from '../src/anti-baguwen.js';
import { editablePrompt } from '../src/editable-prompt.js';

const run = promisify(execFile);
test('all upstream files retain their original Git blobs and all upstream self-tests pass', async () => {
  const root=new URL('../vendor/anti-baguwen/',import.meta.url);
  const manifest=JSON.parse(await readFile(new URL('UPSTREAM.json',root),'utf8'));
  for(const file of manifest.files){const bytes=await readFile(new URL(file.path,root));const hash=createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');assert.equal(hash,file.sha,file.path);}
  const {stdout}=await run('python3',['-I',new URL('hooks/banned_check.py',root).pathname,'--selftest']);
  assert.match(stdout,/规则 52 条，例子 239 句，失败 0 句/);
});

test('original engine checks prose while preserving quote/code/path and technical exceptions',async()=>{
  assert.ok((await checkAntiBaguwen('这次先记一笔。')).rules.includes('记账'));
  for(const text of ['“这次先记一笔”','`我认了`','```text\n我认了\n```','预算回头算一下再说','贪心算法'])assert.equal((await checkAntiBaguwen(text)).count,0,text);
  assert.equal(antiBaguwenVisibleText('[[思考：我认了]]<thinking>确实</thinking><memory>我懂</memory>你好'),'你好');
  assert.match(antiBaguwenVisibleText('<speech>确实</speech>'),/确实/);
});

test('native reminder is independently editable and guard blocks at most twice, then allows as upstream specifies',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'lumi-tone-'));
  try {
    const saved=editablePrompt(dir,'tag-prompt-anti-baguwen-tone','');await saved.save('自定义口吻清单',saved.snapshot('').revision);
    const guard=await createAntiBaguwenGuard({directory:dir});
    assert.equal((await guard.promptHook()).hookSpecificOutput.additionalContext,'自定义口吻清单');
    for(let i=0;i<2;i++)assert.equal((await guard.stop({last_assistant_message:'这次先记一笔。',stop_hook_active:i>0})).decision,'block');
    assert.deepEqual(await guard.stop({last_assistant_message:'这次先记一笔。',stop_hook_active:true}),{});
    assert.equal(guard.diagnostic().rewrites,2);assert.equal(guard.diagnostic().allowedAfterLimit,1);
    const fresh=await createAntiBaguwenGuard({directory:dir});assert.equal(fresh.diagnostic().rewrites,0);
    assert.deepEqual(await fresh.stop({last_assistant_message:'[[思考：确实我认了]]<memory>我懂</memory>你好'}),{});
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('checker failures fail open without creating another model call',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'lumi-tone-fail-'));
  try{const guard=await createAntiBaguwenGuard({directory:dir,check:async()=>{throw Error('synthetic');}});assert.deepEqual(await guard.stop({last_assistant_message:'确实。'}),{});assert.equal(guard.diagnostic().errors,1);assert.equal(guard.rewrites,0);}
  finally{await rm(dir,{recursive:true,force:true});}
});
