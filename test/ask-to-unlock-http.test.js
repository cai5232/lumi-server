import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('real host routes native lock requests ahead of Duetto, enforces auth and roundtrips state', { timeout: 45000 }, async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'lumi-lock-http-'));
  const socket = createServer(); await new Promise(r => socket.listen(0, '127.0.0.1', r));
  const port = socket.address().port; await new Promise(r => socket.close(r));
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, LUMI_DATA_DIR: tmp, LUMI_PUSH_API_TOKEN: 'fixture', PORT: String(port), LUMI_MEMORY_API_URL: 'http://127.0.0.1:1' }, stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = ''; child.stderr.on('data', x => logs += x); child.stdout.on('data', x => logs += x);
  t.after(async () => { if (child.exitCode === null) { const stopped = new Promise(r => child.once('exit', r)); child.kill(); await stopped; } await rm(tmp, { recursive: true, force: true }); });
  const root = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 300; i++) {
    assert.equal(child.exitCode, null, logs);
    try { if ((await fetch(root + '/health')).ok) break; } catch {}
    await new Promise(r => setTimeout(r, 50));
  }
  const call = (path, body, auth = true) => fetch(root + '/api/lock/' + path, { method: body ? 'POST' : 'GET', headers: { ...(auth ? { authorization: 'Bearer fixture' } : {}), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal((await call('state', null, false)).status, 401);
  const roster = await call('apps', { device: 'iphone', apps: [{ id: 'iphone:7', name: '测试应用' }] });
  assert.equal(roster.status, 200); assert.equal((await roster.json()).ok, true);
  const lock = await call('do', { action: 'lock', app: '测试应用' });
  assert.equal(lock.status, 200); assert.equal((await lock.json()).mechanism, 'screen_time');
  assert.ok((await (await call('state')).json()).locks['iphone:7']);
  assert.equal((await (await call('request', { id: 'iphone:7' })).json()).ok, true);
  await call('do', { action: 'unlock', app: '测试应用' });
  assert.deepEqual((await (await call('state')).json()).locks, {});
});
