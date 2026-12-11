import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFollowUpDecision, wakeIntervalMinutes } from "../src/sentinel-follow-up.js";

test("accepts an enabled message follow-up and maps call to phone", () => {
  assert.deepEqual(
    normalizeFollowUpDecision({ followUpMinutes: 5, followUpAction: "message" }, ["message", "phone"]),
    { minutes: 5, action: "message" }
  );
  assert.deepEqual(
    normalizeFollowUpDecision({ followUpMinutes: 15, followUpAction: "call" }, ["message", "phone"]),
    { minutes: 15, action: "phone" }
  );
});

test("rejects incomplete, out-of-range, and disabled follow-up decisions", () => {
  assert.equal(normalizeFollowUpDecision({ followUpMinutes: 5 }, ["message"]), null);
  assert.equal(normalizeFollowUpDecision({ followUpMinutes: 0, followUpAction: "message" }, ["message"]), null);
  assert.equal(normalizeFollowUpDecision({ followUpMinutes: 1441, followUpAction: "message" }, ["message"]), null);
  assert.equal(normalizeFollowUpDecision({ followUpMinutes: 5, followUpAction: "call" }, ["message"]), null);
  assert.equal(normalizeFollowUpDecision({ followUpMinutes: 5, followUpAction: "screen" }, ["screen"]), null);
});

test("preserves long wake intervals without a scheduling cap", () => {
  assert.equal(wakeIntervalMinutes(240), 240);
  assert.equal(wakeIntervalMinutes(undefined), 18);
  assert.equal(wakeIntervalMinutes(31), 31);
  assert.equal(wakeIntervalMinutes(7 * 24 * 60), 7 * 24 * 60);
  assert.equal(wakeIntervalMinutes(null, 25), 25);
  assert.deepEqual(normalizeFollowUpDecision({ followUpMinutes: 60, followUpAction: "message" }, ["message"]),
    { minutes: 60, action: "message" });
});

test('cadence defaults preserve fixed 18; explicit modes and intervals survive normalization', async () => {
  const { normalizeWakeSettings, parseWakeScheduleUpdate } = await import('../src/sentinel-follow-up.js');
  assert.deepEqual(normalizeWakeSettings({}), { scheduleMode:'fixed', intervalMin:18, intervalMax:18 });
  assert.deepEqual(normalizeWakeSettings({scheduleMode:'ai',intervalMin:47}), {scheduleMode:'ai',intervalMin:47,intervalMax:47});
  assert.deepEqual(parseWakeScheduleUpdate({intervalMin:12},{scheduleMode:'ai'}),{scheduleMode:'ai',intervalMin:12,intervalMax:12});
  for(const input of [{scheduleMode:'random'},{intervalMin:0},{intervalMin:1.5},{intervalMin:1441}]) assert.throws(()=>parseWakeScheduleUpdate(input),e=>e.statusCode===400);
});

test('AI time is independent from silence; malformed or absent decisions use configured fallback', async () => {
  const { wakeSchedule, wakeOutcome, wakeScheduleInstruction, SILENT_WAKE_TOKEN } = await import('../src/sentinel-follow-up.js');
  assert.deepEqual(wakeSchedule({scheduleMode:'fixed',intervalMin:12},{nextWakeMinutes:999}),{minutes:12,source:'settings'});
  assert.deepEqual(wakeSchedule({scheduleMode:'ai',intervalMin:18},{nextWakeMinutes:60}),{minutes:60,source:'ai'});
  for(const value of [undefined,null,0,-1,1.5,Infinity,Number.MAX_SAFE_INTEGER,'abc']) assert.deepEqual(wakeSchedule({scheduleMode:'ai',intervalMin:27},{nextWakeMinutes:value}),{minutes:27,source:'settings'});
  const quiet=wakeOutcome({content:SILENT_WAKE_TOKEN,sentinelDecision:{nextWakeMinutes:93}},['message','none'],{scheduleMode:'ai',intervalMin:18});
  assert.equal(quiet.nextWakeMinutes,93);assert.equal(quiet.action,'none');assert.equal(quiet.nextWakeSource,'ai');
  assert.equal(wakeScheduleInstruction({scheduleMode:'fixed'}),'');
  assert.match(wakeScheduleInstruction({scheduleMode:'ai'}),/nextWakeMinutes/);
});
