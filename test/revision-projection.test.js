import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rename, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRevisionProjection, trackPendingOperation } from '../src/revision-projection.js';

test('poll bursts read once, isolate consumers, invalidate on atomic replacement and publish without reparse', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lumi-health-'));
  try {
    const path = join(dir, 'threads.json');
    await writeFile(path, JSON.stringify({ count: 1, messages: ['private archive'] }));
    let reads = 0;
    const cache = createRevisionProjection(path, async () => {
      reads++;
      return JSON.parse(await readFile(path, 'utf8'));
    }, value => ({ count: value.count }));
    const results = await Promise.all(Array.from({ length: 50 }, () => cache.get()));
    assert.equal(reads, 1);
    assert.deepEqual(results[0], { count: 1 });
    results[0].count = 9;
    assert.equal((await cache.get()).count, 1);
    await writeFile(path + '.tmp', '{"count":2}');
    await rename(path + '.tmp', path);
    assert.equal((await cache.get()).count, 2);
    assert.equal(reads, 2);
    await writeFile(path + '.tmp', '{"count":3}');
    await rename(path + '.tmp', path);
    await cache.publish({ count: 3 });
    assert.equal((await cache.get()).count, 3);
    assert.equal(reads, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('source replaced during cold read cannot cache stale data under the new revision', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lumi-health-race-'));
  try {
    const path = join(dir, 'threads.json');
    await writeFile(path, '1');
    let reads = 0;
    const cache = createRevisionProjection(path, async () => {
      const value = Number(await readFile(path, 'utf8'));
      if (++reads === 1) {
        await writeFile(path + '.tmp', '2');
        await rename(path + '.tmp', path);
      }
      return value;
    }, value => ({ value }));
    assert.deepEqual(await cache.get(), { value: 2 });
    assert.equal(reads, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('persistence queues release results on success/failure and preserve newer pending work', async () => {
  const map = new Map();
  await trackPendingOperation(map, 'default', Promise.resolve({ largeThread: [] }));
  assert.equal(map.size, 0);
  await assert.rejects(trackPendingOperation(map, 'default', Promise.reject(new Error('disk error'))), /disk error/);
  assert.equal(map.size, 0);
  let complete;
  const first = trackPendingOperation(map, 'default', new Promise(resolve => { complete = resolve; }));
  let finish;
  const second = trackPendingOperation(map, 'default', new Promise(resolve => { finish = resolve; }));
  complete(); await first;
  assert.equal(map.get('default'), second);
  finish(); await second;
  assert.equal(map.size, 0);
});
