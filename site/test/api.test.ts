import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import type { APIContext } from "astro";
import { alone, sample } from "../../packages/map/test/sample.ts";
import { DELETE } from "../src/pages/api/maps/[id].ts";
import { POST } from "../src/pages/api/maps/index.ts";
import { find } from "../src/lib/respond.ts";
import { hash, isId, load, newId, store } from "../src/lib/store.ts";

// With no Blob store set up, maps go in a folder where the site runs.
const was = process.cwd();
const folder = mkdtempSync(join(tmpdir(), "swarms-site-"));
before(() => process.chdir(folder));
after(() => {
  process.chdir(was);
  rmSync(folder, { recursive: true, force: true });
});

const url = new URL("https://swarms.example/api/maps");
const publish = async (body: BodyInit) => POST({ url, request: new Request(url, { method: "POST", body }) } as APIContext);
const zip = (value: unknown) => new Uint8Array(gzipSync(JSON.stringify(value)));
const remove = async (id: string, key?: string) =>
  DELETE({ params: { id }, request: new Request(url, { method: "DELETE", headers: key ? { authorization: `Bearer ${key}` } : {} }) } as unknown as APIContext);

test("a published map can be found, and only its key deletes it", async () => {
  const response = await publish(zip(sample()));
  assert.equal(response.status, 201);
  const { id, url: link, key } = (await response.json()) as { id: string; url: string; key: string };
  assert.equal(link, `https://swarms.example/${id}`);

  const { saved } = (await find(id))!;
  assert.deepEqual([saved.map, saved.layout.x.length], [sample(), 6]);
  assert.ok(!JSON.stringify(saved).includes(key), "the key itself is never stored");

  for (const wrong of [undefined, "wrong", `${key}x`]) assert.equal((await remove(id, wrong)).status, 403);
  assert.ok(await find(id));
  assert.equal((await remove(id, key)).status, 200);
  assert.equal(await find(id), null);
  assert.equal((await remove(id, key)).status, 404);
});

test("a deletion that stopped halfway hides the map, and its key can finish it", async () => {
  const { id, key } = (await (await publish(zip(sample()))).json()) as { id: string; key: string };
  await store(id, { deleted: true, keyHash: hash(key) });
  assert.equal(await find(id), null);
  assert.equal((await remove(id, "wrong")).status, 403);
  assert.equal((await remove(id, key)).status, 200);
  assert.equal(await load(id), null);
});

test("what isn't a map is refused, with a reason", async () => {
  const cases: [BodyInit, number, RegExp][] = [
    ["", 400, /isn't a map/],
    ["<html>", 400, /isn't a map/],
    [JSON.stringify({ ...sample(), name: "https://example.com" }), 400, /name/],
    // A small upload that unpacks into a huge one.
    [new Uint8Array(gzipSync(Buffer.alloc(50_000_000, 32))), 413, /too big/],
    [new Uint8Array(9_000_000).fill(32), 413, /too big/],
    [zip(alone(100_001)), 400, /at most 100000/],
  ];
  for (const [body, status, why] of cases) {
    const response = await publish(body);
    assert.equal(response.status, status);
    assert.match(((await response.json()) as { error: string }).error, why);
  }
});

test("an id can't reach outside the store, and new ones are always valid", async () => {
  for (const id of ["../../etc/passwd", "a", "", undefined, "abcdefghijk/"]) assert.equal(isId(id), false);
  for (let i = 0; i < 500; i++) assert.ok(isId(newId()));
});
