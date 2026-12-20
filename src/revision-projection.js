import { stat } from 'node:fs/promises';

async function revision(path) {
  try {
    const s = await stat(path);
    return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}`;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Retain only a small read-only projection, never a mutable full chat archive.
// Concurrent pollers share one cold read; atomic archive replacements invalidate it.
export function createRevisionProjection(path, read, project) {
  let cached, pending;
  return {
    async get() {
      for (;;) {
        const before = await revision(path);
        if (cached && cached.revision === before) return structuredClone(cached.value);
        if (pending) { await pending; continue; }
        const operation = (async () => {
          const value = structuredClone(project(await read()));
          const after = await revision(path);
          if (before === after) cached = { revision: after, value };
        })();
        pending = operation;
        try { await operation; }
        finally { if (pending === operation) pending = null; }
      }
    },
    async publish(source) {
      // Snapshot synchronously before I/O can allow callers to mutate source.
      const value = structuredClone(project(source));
      cached = { revision: await revision(path), value };
    }
  };
}

// Compare the promise actually stored in the map, so resolved results (including
// full thread snapshots) are released on both success and failure.
export function trackPendingOperation(map, key, operation) {
  const tracked = operation.finally(() => {
    if (map.get(key) === tracked) map.delete(key);
  });
  map.set(key, tracked);
  return tracked;
}
