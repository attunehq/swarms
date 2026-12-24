import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { SwarmMap } from "@swarms/map";
import { idOf } from "@swarms/map/key";

const folder = mkdtempSync(join(tmpdir(), "swarms-keys-"));
/** Stands in for the site: it knows each map's key, and nothing else. */
const maps = new Map<string, string>();
/** How many of the next answers are lost after the site has done what it was asked. */
let lost = 0;
const server = createServer((request, response) => {
  request.resume().on("end", () => {
    const answer = (status: number, body: object) => (lost-- > 0 ? response.destroy() : response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)));
    lost = Math.max(0, lost);
    const key = request.headers.authorization!.replace("Bearer ", "");
    if (request.method === "POST") {
      maps.set(idOf(key), key);
      return answer(201, {});
    }
    const id = request.url!.split("/").at(-1)!;
    if (!maps.has(id)) return answer(404, { error: "there is no map here" });
    if (key !== maps.get(id)) return answer(403, { error: "that key doesn't open this map" });
    maps.delete(id);
    answer(200, {});
  });
});
const keys = () => readdirSync(join(folder, "published"));
let site: typeof import("../src/site.ts");
before(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.SWARMS_SITE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.SWARMS_HOME = folder;
  site = await import("../src/site.ts");
});
after(() => {
  server.close();
  rmSync(folder, { recursive: true, force: true });
});

const map = { name: "Sam" } as SwarmMap;
test("maps published at the same time each keep their key", async () => {
  const links = await Promise.all([1, 2, 3].map(() => site.publish(map)));
  assert.equal(new Set(links).size, 3);
  assert.equal(site.lastName(), "Sam");
  for (const link of links) await site.remove(`${link}/?from=x#mine`);
  assert.deepEqual([maps.size, keys()], [0, []]);
});

test("an answer that never came can't leave a map without its key", async () => {
  lost = 1;
  const link = await site.publish(map);
  assert.equal(maps.size, 1, "asking again made no second map");
  lost = 1;
  await assert.rejects(site.remove(link), /Couldn't reach/);
  await site.remove(link);
  assert.deepEqual([maps.size, keys()], [0, []]);

  lost = 2;
  let message = "";
  await site.publish(map).catch((error: Error) => (message = error.message));
  const [hidden] = [.../agent-swarms delete (\S+)/.exec(message)!].slice(1);
  await site.remove(hidden!);
  assert.deepEqual([maps.size, keys()], [0, []]);
});

test("a damaged key file gets in no other map's way, and nothing repeats what is in it", async () => {
  const link = await site.publish(map);
  writeFileSync(join(folder, "published", "AAAAAAAAAAAA.json"), "PRIVATE {");
  assert.equal(site.lastName(), "Sam");
  await assert.rejects(site.remove("http://site/AAAAAAAAAAAA"), (error: Error) => !error.message.includes("PRIVATE") && !error.message.includes(link));
  await site.remove(link);
  rmSync(join(folder, "published", "AAAAAAAAAAAA.json"));
  assert.equal(maps.size, 0);
});

test("a private file is private even where one that wasn't stood", { skip: process.platform === "win32" }, () => {
  const file = join(folder, "export.json");
  writeFileSync(file, "old", { mode: 0o644 });
  site.writePrivate(file, "new");
  assert.deepEqual([readFileSync(file, "utf8"), statSync(file).mode & 0o777, readdirSync(folder).filter((name) => name.endsWith(".tmp"))], ["new", 0o600, []]);
});

test("a link this computer didn't publish can't be deleted from it", async () => {
  await assert.rejects(site.remove("http://site/other"), site.SiteError);
});

test("nothing goes up when its key couldn't be kept", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async () => {
  chmodSync(join(folder, "published"), 0o500);
  await assert.rejects(site.publish(map), /can't be saved/);
  chmodSync(join(folder, "published"), 0o700);
  assert.equal(maps.size, 0);
});
