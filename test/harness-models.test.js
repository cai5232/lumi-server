import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fallbackHarnessModels, createHarnessModelCatalog, harnessConfigForModel } from '../src/harness-models.js';
import { createHarnessRoutes } from '../src/harness-routes.js';
import { harnessEnvironment } from '../src/harness-config.js';
import { harnessContextPolicy } from '../src/harness-context.js';
const config = { enabled:true,key:'test-key',baseURL:'https://api.kimi.com/coding/',model:'k3',contextTokens:1048576,preservedTailTargetTokens:100000,effort:'max',root:'/tmp/lumi-model-test' };

test('all six official models retain exact IDs and correct context caps', async () => {
  assert.equal(fallbackHarnessModels.length,6);
  const catalog=createHarnessModelCatalog({...config,key:''});
  for(const model of fallbackHarnessModels) {
    const effective=harnessConfigForModel(config,catalog,model.id);
    assert.equal(effective.contextTokens,model.contextTokens);
    assert.equal(effective.model,model.id);
    const policy=harnessContextPolicy(effective,{triggerTokensEstimate:900000});
    assert.equal(policy.requestedTriggerTokens,900000);
    assert.ok(policy.triggerTokens<effective.contextTokens);
    const env=harnessEnvironment(effective,{});
    assert.equal(env.ANTHROPIC_MODEL,model.id);
    assert.equal(env.CLAUDE_CODE_MAX_CONTEXT_TOKENS,String(model.contextTokens));
    assert.equal(env.CLAUDE_CODE_EFFORT_LEVEL,model.adjustableEffort?'max':undefined);
  }
});

test('live catalog deduplicates concurrent refreshes, accepts new model metadata and preserves last successful response on error', async () => {
  let count=0,time=1,fail=false;
  const catalog=createHarnessModelCatalog(config,{now:()=>time,fetcher:async(url,options)=>{
    count++;
    assert.equal(String(url),'https://api.kimi.com/coding/v1/models');
    assert.equal(options.headers.Authorization,'Bearer test-key');
    if(fail) throw Error('offline');
    return Response.json({data:[{id:'k3.1-pro',display_name:'K3.1 Pro',context_length:1048576},{id:'future-model',display_name:'Future',limit:{context:262144}}, {id:'future-model'}, {id:'../bad'}]});
  }});
  const [first,second]=await Promise.all([catalog.list(),catalog.list()]);
  assert.equal(count,1);assert.deepEqual(first,second);assert.equal(first.length,2);
  assert.equal(catalog.info('future-model').contextTokens,262144);
  assert.equal(harnessConfigForModel(config,catalog,'future-model').contextTokens,262144);
  await catalog.list();assert.equal(count,1);
  time+=600001;fail=true;
  assert.deepEqual(await catalog.list(),first);assert.equal(count,2);
  await catalog.list();assert.equal(count,2);
});

test('all catalog model choices persist without changing other chats; invalid IDs leave the previous selection intact', async () => {
  const dir=await mkdtemp(join(tmpdir(),'lumi-model-routes-'));
  try {
    const routes=createHarnessRoutes(join(dir,'routes.json'),config,{});
    for(const item of fallbackHarnessModels){await routes.save('test','kimi-harness',item.id);assert.equal((await routes.route('test')).model,item.id);}
    assert.equal(await routes.model('other'),'k3');
    // Manual model IDs are accepted by design; only malformed IDs are rejected.
    await assert.rejects(routes.save('test','kimi-harness','made up model'),/invalid_sdk_model/);
    assert.equal(await routes.model('test'),'kimi-for-coding-highspeed');
    await routes.save('test','kimi-harness','made-up-model');
    assert.equal(await routes.model('test'),'made-up-model');
  } finally {await rm(dir,{recursive:true,force:true});}
});
