import test from 'node:test';
import assert from 'node:assert/strict';
import {visibleResponse} from '../src/visible-response.js';

test('response wrappers and dangling protocol endings never become visible bubbles',()=>{
 assert.equal(visibleResponse('<response>我在。\n</response>'),'我在。');
 assert.equal(visibleResponse('罚单在你手里。\n\n</response>'),'罚单在你手里。');
 assert.equal(visibleResponse('</response>'),'');
 assert.equal(visibleResponse('正常正文\n</response'),'正常正文');
 assert.equal(visibleResponse('<memory>内部记忆</memory><response>正文</response></memory>'),'正文');
 assert.equal(visibleResponse('正文\n&lT;/response&gt;'),'正文');
 assert.equal(visibleResponse('<thinking>私有思考</thinking>正文\n<speech>朗读内容</speech>'),'正文');
});
test('literal code, real widgets and normal comparisons retain their content',()=>{
 for(const s of ['```xml\n<response>示例</response>\n```','说明：`</response>` 是结束标签。','<html><body><h1>真实卡片</h1><p>正文</p></body></html>','1 < 2 && 3 > 1'])assert.equal(visibleResponse(s),s);
});
