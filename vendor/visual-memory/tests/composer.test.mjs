import assert from "node:assert/strict";
import test from "node:test";
import { createComposer } from "../examples/composer.mjs";

test("drafts respect chat mode, upload order, removal and reordering", async () => {
  const flags = [];
  const composer = createComposer(async (url, { headers, body }) => {
    assert.equal(url, "/upload");
    flags.push(headers["X-Visual-Prewarm"]);
    const id = await body.get("file").text();
    return Response.json({ id });
  });
  await Promise.all([
    composer.add(1, new Blob(["a"])),
    composer.add(2, new Blob(["b"]), { spoiler: true }),
    composer.add(3, new Blob(["c"]), { narrator: true }),
    composer.add(4, new Blob(["d"]), { ordinary: false }),
  ]);
  assert.deepEqual(flags, ["1", undefined, undefined, undefined]);
  composer.remove(2);
  assert.deepEqual(await composer.ordered([4, 1, 3]), ["d", "a", "c"]);
  await assert.rejects(composer.ordered([2]));
});
test("a removed draft never reaches the send operation", async () => {
  const composer = createComposer(async () => Response.json({ id: "x" }));
  const pending = composer.add("a", new Blob(["a"]));
  const selection = composer.ordered();
  composer.remove("a");
  await pending;
  await assert.rejects(selection);
  assert.deepEqual(await composer.ordered(), []);
});
