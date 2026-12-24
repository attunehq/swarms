// Where published maps are kept: one file each, in a private Vercel Blob store. On a developer's
// computer, where there is no store, they go in a folder instead.
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Layout, SwarmMap } from "@swarms/map";
import { del, get, put } from "@vercel/blob";

export type Saved = { map: SwarmMap; layout: Layout; at: string; /** SHA-256 of the key that deletes it. */ keyHash: string };
/** What is left while a map is being deleted, so that its key still works if that has to be tried again. */
export type Leaving = { deleted: true; keyHash: string };

export const hash = (key: string) => createHash("sha256").update(key).digest("hex");
export const opens = (saved: Saved | Leaving, key: string) => timingSafeEqual(Buffer.from(saved.keyHash, "hex"), Buffer.from(hash(key), "hex"));

type Files = { read(name: string): Promise<Buffer | null>; write(name: string, body: Buffer): Promise<void>; remove(name: string): Promise<void> };

const blob: Files = {
  async read(name) {
    // A deleted map has to be gone at once, so this never answers from the store's own cache.
    const found = await get(name, { access: "private", useCache: false });
    return found?.stream ? Buffer.from(await new Response(found.stream).arrayBuffer()) : null;
  },
  async write(name, body) {
    await put(name, body, { access: "private", contentType: "application/gzip", addRandomSuffix: false, allowOverwrite: true });
  },
  remove: (name) => del(name),
};
const folder = new URL(`file://${process.cwd()}/.maps/`);
const local: Files = {
  read: (name) => readFile(new URL(name, folder)).catch(() => null),
  async write(name, body) {
    await mkdir(new URL("maps/", folder), { recursive: true });
    await writeFile(new URL(name, folder), body);
  },
  remove: (name) => rm(new URL(name, folder)),
};
const files = () => (process.env.BLOB_STORE_ID ? blob : local);
const file = (id: string) => `maps/${id}.json.gz`;

export async function load(id: string): Promise<Saved | Leaving | null> {
  const body = await files().read(file(id));
  return body && (JSON.parse(gunzipSync(body).toString()) as Saved | Leaving);
}
export const store = (id: string, saved: Saved | Leaving) => files().write(file(id), gzipSync(JSON.stringify(saved)));
export const remove = (id: string) => files().remove(file(id));
