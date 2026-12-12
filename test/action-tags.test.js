import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTagActionInstruction, parseTagActions, tagActionWhitelist } from '../src/action-tags.js';
import { visibleResponse } from '../src/visible-response.js';

const ALLOWED = ['lumi_email_mail_send', 'lumi_lock_app', 'lumi_unlock_app'];

test('tag actions are extracted and stripped from the visible reply', () => {
  const text = '好，邮件发啦。\n<lumi_action name="lumi_email_mail_send">{"subject":"晚饭","body":"记得吃"}</lumi_action>\n别想太多。';
  const { cleanText, actions } = parseTagActions(text, ALLOWED);
  assert.equal(cleanText, '好，邮件发啦。\n\n别想太多。');
  assert.deepEqual(actions, [{ name: 'lumi_email_mail_send', args: { subject: '晚饭', body: '记得吃' } }]);
});

test('single-quoted names and surrounding prose still parse', () => {
  const { actions } = parseTagActions(`<lumi_action name='lumi_lock_app'>{"app":"抖音","minutes":30}</lumi_action>`, ALLOWED);
  assert.deepEqual(actions, [{ name: 'lumi_lock_app', args: { app: '抖音', minutes: 30 } }]);
});

test('unknown actions are stripped but never executed', () => {
  const { cleanText, actions } = parseTagActions('正文<lumi_action name="delete_everything">{}</lumi_action>完', ALLOWED);
  assert.equal(cleanText, '正文完');
  assert.deepEqual(actions, []);
});

test('malformed JSON payloads are dropped without breaking the reply', () => {
  const { cleanText, actions } = parseTagActions('发好了<lumi_action name="lumi_email_mail_send">{subject: 缺引号}</lumi_action>', ALLOWED);
  assert.equal(cleanText, '发好了');
  assert.deepEqual(actions, []);
});

test('an unclosed trailing tag is still consumed', () => {
  const { cleanText, actions } = parseTagActions('锁上了。<lumi_action name="lumi_unlock_app">{"app":"抖音"}', ALLOWED);
  assert.equal(cleanText, '锁上了。');
  assert.deepEqual(actions, [{ name: 'lumi_unlock_app', args: { app: '抖音' } }]);
});

test('at most four tag actions run per reply', () => {
  const text = Array.from({ length: 6 }, () => '<lumi_action name="lumi_lock_app">{"app":"x","minutes":5}</lumi_action>').join('\n');
  assert.equal(parseTagActions(text, ALLOWED).actions.length, 4);
});

test('instruction lists every action with required params and completion tone', () => {
  const instruction = buildTagActionInstruction([
    { name: 'lumi_email_mail_send', description: '通过163邮箱立即发送邮件。', schema: { type: 'object', properties: { subject: { type: 'string', description: '邮件主题' }, body: { type: 'string' }, to: { type: 'string' } }, required: ['subject', 'body'] } },
    { name: 'lumi_lock_app', description: '限制指定 App。', schema: { type: 'object', properties: { app: { type: 'string' }, minutes: { type: 'integer', minimum: 1, maximum: 1440 } }, required: ['app', 'minutes'] } }
  ]);
  assert.match(instruction, /lumi_email_mail_send/);
  assert.match(instruction, /subject，string，必填/);
  assert.match(instruction, /to，string，可选/);
  assert.match(instruction, /minutes，integer，必填，1-1440/);
  assert.match(instruction, /已经办了/);
  assert.match(instruction, /<lumi_action name="动作名">/);
});

test('autonomous mail schema simply omits to and cc', () => {
  const instruction = buildTagActionInstruction([
    { name: 'lumi_email_mail_send', description: '发邮件。', schema: { type: 'object', properties: { subject: { type: 'string' }, body: { type: 'string' } }, required: ['subject', 'body'] } }
  ]);
  assert.ok(!instruction.includes('to，'));
  assert.ok(!instruction.includes('cc'));
});

test('whitelist defaults to mail send and app lock, and honors overrides', () => {
  assert.deepEqual(tagActionWhitelist({}), ['lumi_email_mail_send', 'lumi_lock_app', 'lumi_unlock_app']);
  assert.deepEqual(tagActionWhitelist({ LUMI_TAG_ACTIONS: 'lumi_lock_app, lumi_unlock_app' }), ['lumi_lock_app', 'lumi_unlock_app']);
  assert.deepEqual(tagActionWhitelist({ LUMI_TAG_ACTIONS: '' }), []);
});

test('visibleResponse strips lumi_action blocks even when they contain code fences', () => {
  assert.equal(visibleResponse('正文。<lumi_action name="lumi_lock_app">{"app":"x"}</lumi_action>'), '正文。');
  assert.equal(visibleResponse('正文。\n<lumi_action name="lumi_lock_app">{"app":"x"}\n'), '正文。');
  assert.equal(visibleResponse('```xml\n<lumi_action name="x">{}</lumi_action>\n```'), '```xml\n<lumi_action name="x">{}</lumi_action>\n```');
});
