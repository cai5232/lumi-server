import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNotificationIdentity } from '../src/notification-identity.js';

test('notification profile persists, signs avatar without exposing credentials, and resets', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'lumi-notification-'));
  const config = { dataDir, secret: () => 'test-private-key', baseURL: () => 'https://example.test' };
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
  try {
    const identity = createNotificationIdentity(config);
    assert.deepEqual(await identity.sender({}), { senderName: '沈屿' });
    assert.equal((await identity.sender({ assistantRemark: ' 老公 ' })).senderName, '老公');
    await identity.save(jpeg.toString('base64'));
    const resumed = createNotificationIdentity(config);
    const sender = await resumed.sender({ assistantRemark: '屿屿' });
    const url = new URL(sender.senderAvatarURL);
    assert.equal(sender.senderName, '屿屿');
    assert.equal(url.origin, 'https://example.test');
    assert.ok(!url.href.includes(config.secret()));
    const hash = url.pathname.split('/').at(-1);
    const expires = url.searchParams.get('expires');
    const signature = url.searchParams.get('signature');
    assert.deepEqual(await resumed.image(hash, expires, signature), jpeg);
    assert.equal(await resumed.image(hash, expires, '0'.repeat(64)), null);
    assert.equal(await resumed.image(hash, '1000000000', signature), null);
    assert.equal(await resumed.image('a'.repeat(64), expires, signature), null);
    await assert.rejects(resumed.save('not base64'), /invalid_avatar/);
    const oversized = Buffer.alloc(512001, 1); oversized.set([0xff, 0xd8, 0xff]);
    await assert.rejects(resumed.save(oversized.toString('base64')), /invalid_avatar/);
    await assert.rejects(resumed.save(Buffer.from('not jpeg').toString('base64')), /invalid_avatar/);
    assert.deepEqual(await resumed.image(hash, expires, signature), jpeg);
    await resumed.save('');
    assert.deepEqual(await resumed.sender({ assistantRemark: '屿屿' }), { senderName: '屿屿' });
    assert.equal(await resumed.image(hash, expires, signature), null);
  } finally { await rm(dataDir, { recursive: true, force: true }); }
});
