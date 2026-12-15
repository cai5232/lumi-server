/**
 * Browser-side upload hook. "request" is the host's authenticated proxy.
 * The proxy selects the account and supplies server credentials.
 */
export function createComposer(request) {
  const drafts = new Map();
  return {
    add(key, file, { ordinary = true, spoiler = false, narrator = false } = {}) {
      if (drafts.has(key)) throw new Error("Duplicate attachment key");
      if (drafts.size === 9) throw new RangeError("At most nine attachments");
      const ctrl = new AbortController();
      const form = new FormData();
      form.set("file", file, file.name || "upload");
      const headers = ordinary && !spoiler && !narrator
        ? { "X-Visual-Prewarm": "1" } : {};
      const entry = { ctrl };
      drafts.set(key, entry);
      entry.ready = (async () => {
        const response = await request("/upload", {
          method: "POST", headers, body: form, signal: ctrl.signal
        });
        if (!response.ok) throw new Error("Image upload failed");
        const { id } = await response.json();
        if (typeof id !== "string" || !id) throw new Error("Missing image ID");
        return id;
      })();
      return entry.ready;
    },
    remove(key) {
      drafts.get(key)?.ctrl.abort();
      drafts.delete(key);
    },
    async ordered(keys = [...drafts.keys()]) {
      const selected = keys.map(key => drafts.get(key));
      if (new Set(keys).size !== keys.length || selected.some(x => !x)) {
        throw new Error("Check the current selection");
      }
      const ids = await Promise.all(selected.map(item => item.ready));
      if (keys.some((key, i) => drafts.get(key) !== selected[i])) {
        throw new Error("Selection changed while sending");
      }
      // Hand the IDs to the ordinary chat send operation exactly once.
      return ids;
    }
  };
}
