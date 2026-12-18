import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {validHarnessModelId} from '../src/harness-model-id.js';
import {createHarnessProviderRegistry} from '../src/harness-providers.js';
import {createRouteModelCatalog} from '../src/harness-models.js';
import {createHarnessRoutes} from '../src/harness-routes.js';
import {anthropicToOpenAIRequest} from '../src/harness-openai-adapter.js';
const names=['[AIS官key/量]Gemini-4-hydrogen','[GCP 2]Gemini-4-argon','[官逆] Gemini-4-carbon','[抗截断][量/纯血高缓]Gemini-4-hydrogen','[次AWS]Claude-opus-4-6','特惠量/GPT-6.3-astra','[pg]gemini-4-hydrogen'];
test('relay model names survive registry, catalog, saved route and SDK OpenAI adapter unchanged',async t=>{
 for(const id of names)assert.equal(validHarnessModelId(id),true,id);
 const registry=createHarnessProviderRegistry({LUMI_PROVIDER_DAMIFAN_BASE_URL:'https://fixture.invalid/v1',LUMI_PROVIDER_DAMIFAN_PROTOCOL:'openai',LUMI_PROVIDER_DAMIFAN_KEY_1:'fixture-only-key',LUMI_PROVIDER_DAMIFAN_MODELS:names.join(',')});
 const route=registry.resolve('damifan:1');assert.deepEqual(route.models,names);
 const live=createRouteModelCatalog({...route,models:null},{fetcher:async()=>Response.json({data:names.map(id=>({id}))})});assert.deepEqual((await live.list()).map(m=>m.id),names);
 const dir=await mkdtemp(join(tmpdir(),'lumi-unicode-model-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const routes=createHarnessRoutes(join(dir,'routes.json'),{model:'k3',contextTokens:1048576},{},{list:async()=>[]},{registry,paramsPath:join(dir,'params.json')});
 const model=names[3];await routes.save('default','kimi-harness',model,'damifan:1');assert.equal((await routes.route('default')).model,model);
 const request=anthropicToOpenAIRequest({model,max_tokens:16,messages:[{role:'user',content:[{type:'text',text:'fixture'}]}]});assert.equal(request.model,model);
});
test('model names still reject controls, arbitrary whitespace and command syntax',()=>{
 for(const id of ['made up model','bad model!','[a]\nmodel','[a\tb]model','model\rX','model\0','[a] model\n','model;echo','$(id)','`id`','x'.repeat(161),''])assert.equal(validHarnessModelId(id),false,JSON.stringify(id));
});
