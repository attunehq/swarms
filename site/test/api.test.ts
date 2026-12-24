import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import type { APIContext } from "astro";
import { alone, busy, sample } from "../../packages/map/test/sample.ts";
import { idOf, isId, newKey } from "@swarms/map/key";
import { DELETE } from "../src/pages/api/maps/[id].ts";
import { POST } from "../src/pages/api/maps/index.ts";
import { find } from "../src/lib/respond.ts";
import { hash, load, onHomePage, store } from "../src/lib/store.ts";
import { EXAMPLE_ID } from "../src/example.ts";
import { GET as example } from "../src/pages/example.json.ts";

// With no Blob store set up, maps go in a folder where the site runs.
const was = process.cwd();
const folder = mkdtempSync(join(tmpdir(), "swarms-site-"));
before(() => process.chdir(folder));
after(() => {
  process.chdir(was);
  rmSync(folder, { recursive: true, force: true });
});

const url = new URL("https://swarms.example/api/maps");
const publish = async (body: BodyInit, key: string | null = newKey(), url = new URL("https://swarms.example/api/maps")) =>
  POST({ url, request: new Request(url, { method: "POST", body, headers: key ? { authorization: `Bearer ${key}` } : {} }) } as APIContext);
const zip = (value: unknown) => new Uint8Array(gzipSync(JSON.stringify(value)));
const remove = async (id: string, key?: string) =>
  DELETE({ params: { id }, request: new Request(url, { method: "DELETE", headers: key ? { authorization: `Bearer ${key}` } : {} }) } as unknown as APIContext);

test("a published map can be found, and only its key deletes it", async () => {
  const key = newKey();
  const response = await publish(zip(sample()), key);
  assert.equal(response.status, 201);
  const id = idOf(key);
  assert.deepEqual(await response.json(), { id, url: `https://swarms.example/${id}` });

  const { saved } = (await find(id))!;
  assert.deepEqual([saved.map, saved.layout.x.length], [sample(), 6]);
  assert.ok(!JSON.stringify(saved).includes(key), "the key itself is never stored");

  for (const wrong of [undefined, "wrong", `${key}x`]) assert.equal((await remove(id, wrong)).status, 403);
  assert.ok(await find(id));
  assert.equal((await remove(id, key)).status, 200);
  assert.equal(await find(id), null);
  assert.equal((await remove(id, key)).status, 404);
});

test("the home page shows only maps whose people said it could, without their names, until they delete them", async () => {
  const home = new URL("https://swarms.example/api/maps?home");
  const [quiet, shown, small] = [newKey(), newKey(), newKey()];
  await publish(zip(busy(600, { name: "Ada" })), quiet);
  await publish(zip(busy(600, { name: "Grace" })), shown, home);
  await publish(zip(sample()), small, home);
  assert.deepEqual(await onHomePage(), [idOf(shown)]);

  const visit = async () => (await new Response(gunzipSync(await (await example({} as APIContext)).arrayBuffer())).json()) as { id: string; title: string; map: { name: string } };
  const visits = await Promise.all(Array.from({ length: 40 }, visit));
  assert.deepEqual(new Set(visits.map((v) => v.id)), new Set([EXAMPLE_ID, idOf(shown)]));
  const theirs = visits.find((v) => v.id === idOf(shown))!;
  assert.deepEqual([theirs.title, theirs.map.name], ["600 agents", ""]);
  assert.ok(!JSON.stringify(theirs).includes("Grace"));

  assert.equal((await remove(idOf(shown), shown)).status, 200);
  assert.deepEqual(await onHomePage(), []);
  assert.equal((await publish(zip(busy(600)), quiet, home)).status, 201);
  assert.deepEqual(await onHomePage(), [idOf(quiet)], "asking again can say yes later");
  await remove(idOf(quiet), quiet);
  assert.equal((await visit()).id, EXAMPLE_ID);
});

test("sending a map again lands in the same place and changes nothing", async () => {
  const key = newKey();
  await publish(zip(sample()), key);
  const { at } = (await find(idOf(key)))!.saved;
  const again = await publish(zip({ ...sample(), name: "Other" }), key);
  assert.deepEqual([again.status, ((await again.json()) as { id: string }).id], [201, idOf(key)]);
  const { saved } = (await find(idOf(key)))!;
  assert.deepEqual([saved.at, saved.map.name], [at, sample().name]);
  for (const bad of [null, "short", `${key}x`]) assert.equal((await publish(zip(sample()), bad)).status, 401);
});

test("a deletion that stopped halfway hides the map, and its key can finish it", async () => {
  const key = newKey();
  const id = idOf(key);
  await publish(zip(sample()), key);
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
  for (let i = 0; i < 500; i++) assert.ok(isId(idOf(newKey())));
});
