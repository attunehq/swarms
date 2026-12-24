import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { SwarmMap } from "@swarms/map";

const folder = mkdtempSync(join(tmpdir(), "swarms-keys-"));
/** Stands in for the site: it knows each map's key, and nothing else. */
const maps = new Map<string, string>();
const server = createServer((request, response) => {
  request.resume().on("end", () => {
    const answer = (status: number, body: object) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (request.method === "POST") {
      const id = `map${maps.size}`;
      maps.set(id, `key-of-${id}`);
      return answer(201, { id, url: `http://site/${id}`, key: maps.get(id) });
    }
    const id = request.url!.split("/").at(-1)!;
    if (request.headers.authorization !== `Bearer ${maps.get(id)}`) return answer(403, { error: "that key doesn't open this map" });
    maps.delete(id);
    answer(200, {});
  });
});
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
  assert.deepEqual([maps.size, readdirSync(join(folder, "published"))], [0, []]);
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
