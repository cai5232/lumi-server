import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAskToUnlock } from '../src/ask-to-unlock.js';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'lumi-lock-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let time = Date.UTC(2026, 11, 14, 10); const pushes = [];
  const options = { now: () => time, push: async payload => pushes.push(payload) };
  const store = createAskToUnlock(dir, options);
  await store.handle('apps', 'POST', { device: 'iphone', apps: [{ id: 'iphone:0', name: '小红书' }, { id: 'iphone:2', name: '视频' }] });
  return { store, pushes, advance: ms => time += ms, restart: () => createAskToUnlock(dir, options) };
}
test('native lock persists and expires without changing slots', async t => {
  const f = await fixture(t);
  await f.store.command({ action: 'lock', app: '小红书', note: '休息一下🥺' });
  assert.equal(f.pushes.length, 1); assert.equal(f.pushes[0][0].on, true);
  assert.ok((await f.restart().get()).locks['iphone:0']);
  f.advance(7200001); await f.store.tick();
  assert.deepEqual((await f.store.get()).locks, {}); assert.equal(f.pushes.at(-1)[0].on, false);
});
test('requests deduplicate, ten minute fallback, deny keeps lock', async t => {
  const f = await fixture(t);
  await f.store.command({ action: 'lock', app: '小红书' });
  await f.store.handle('request', 'POST', { id: 'iphone:0' });
  assert.equal((await f.store.handle('request', 'POST', { id: 'iphone:0' })).again, true);
  assert.equal((await f.store.get()).notices.length, 1);
  await f.store.command({ action: 'deny', app: '小红书' });
  assert.equal(f.pushes.at(-1)[0].on, true, 'deny must not unlock device');
  f.advance(600001); assert.ok((await f.store.get()).locks['iphone:0']);
  await f.store.handle('request', 'POST', { id: 'iphone:0' }); f.advance(600001);
  assert.deepEqual((await f.store.get()).locks, {});
});
test('emergency is idempotent; roster cannot overwrite another device', async t => {
  const f = await fixture(t);
  await assert.rejects(f.store.handle('apps', 'POST', { device: 'iphone', apps: [{ id: 'ipad:0', name: 'oops' }] }), /invalid_app/);
  await f.store.handle('apps', 'POST', { device: 'ipad', apps: [{ id: 'ipad:0', name: '小红书' }] });
  await f.store.command({ action: 'lock', app: '小红书' });
  assert.equal(Object.keys((await f.store.get()).locks).length, 2);
  await f.store.handle('emergency', 'POST', { id: 'iphone:0' });
  assert.equal((await f.store.handle('emergency', 'POST', { id: 'iphone:0' })).duplicate, true);
  assert.equal((await f.store.get()).apps[0].emergencyToday, 1);
  await f.store.handle('apps', 'POST', { device: 'iphone', apps: [] });
  assert.ok((await f.store.get()).locks['ipad:0']);
});
test('push failure retains authoritative state for reconciliation', async t => {
  const f = await fixture(t);
  const broken = createAskToUnlock(await mkdtemp(join(tmpdir(), 'lumi-lock-push-')), { push: async () => { throw Error('offline'); } });
  await broken.handle('apps', 'POST', { device: 'iphone', apps: [{ id: 'iphone:0', name: '测试' }] });
  await broken.command({ action: 'lock', app: '测试' });
  assert.ok((await broken.get()).locks['iphone:0']);
  assert.equal((await f.store.handle('request', 'POST', { id: 'iphone:999' })).ok, false);
  await assert.rejects(f.store.command({ action: 'lock', app: 'missing' }), /No app/);
  await assert.rejects(f.store.command({ action: 'lock', app: '小红书', minutes: -1 }), /duration/);
});
