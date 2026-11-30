import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';

// Presentation metadata only: never enters model context or session state.
export function createNotificationIdentity({ dataDir, secret, baseURL }) {
  const path = join(dataDir, 'notification-avatar.json');
  const digest = data => createHash('sha256').update(data).digest('hex');
  const sign = (hash, expires) => createHmac('sha256', secret()).update(`notification-avatar:${hash}:${expires}`).digest('hex');
  async function read() {
    try { return JSON.parse(await readFile(path, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  return {
    async save(value) {
      if (typeof value !== 'string' || value.length > 700000 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('invalid_avatar');
      const data = Buffer.from(value, 'base64');
      if (data.toString('base64') !== value) throw new Error('invalid_avatar');
      if (data.length && (data.length > 512000 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff)) throw new Error('invalid_avatar');
      const profile = data.length ? { hash: digest(data), jpeg: value } : null;
      // Serialize through a unique temporary file; readers always see a whole profile.
      const temporary = `${path}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(profile), { mode: 0o600 });
      await rename(temporary, path);
    },
    async sender(thread) {
      const name = String(thread?.assistantRemark || '').trim() || '沈屿';
      const profile = await read().catch(() => null);
      const expires = String(Math.floor(Date.now() / 1000) + 7 * 86400);
      const avatarURL = profile && secret() ? new URL(`/v1/push/avatar/${profile.hash}?expires=${expires}&signature=${sign(profile.hash, expires)}`, baseURL()).href : undefined;
      return { senderName: name, ...(avatarURL ? { senderAvatarURL: avatarURL } : {}) };
    },
    async image(hash, expires, signature) {
      const now = Math.floor(Date.now() / 1000);
      if (!secret() || !/^\d{10}$/.test(expires || '') || Number(expires) < now || Number(expires) > now + 7 * 86400 + 60 || !/^[a-f0-9]{64}$/.test(signature || '')) return null;
      const expected = sign(hash, expires);
      if (!timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return null;
      const profile = await read();
      if (!profile || profile.hash !== hash) return null;
      return Buffer.from(profile.jpeg, 'base64');
    }
  };
}
