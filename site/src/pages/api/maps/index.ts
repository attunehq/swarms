import { gunzipSync } from "node:zlib";
import type { APIRoute } from "astro";
import { InvalidMap, layOut, parseMap, type SwarmMap } from "@swarms/map";
import { problem } from "../../../lib/respond.ts";
import { hash, newId, newKey, store } from "../../../lib/store.ts";

/** More than the biggest valid map needs. */
const MOST = 8_000_000;

/** Publishes a map. Only its shape is accepted, and this side decides how it is drawn. */
export const POST: APIRoute = async ({ request, url }) => {
  let map: SwarmMap;
  try {
    const body = Buffer.from(await request.arrayBuffer());
    const zipped = body[0] === 0x1f && body[1] === 0x8b;
    if (!zipped && body.length > MOST) return problem(413, "that map is too big");
    map = parseMap(JSON.parse((zipped ? gunzipSync(body, { maxOutputLength: MOST }) : body).toString()));
  } catch (error) {
    if (error instanceof InvalidMap) return problem(400, error.message);
    if (error instanceof RangeError) return problem(413, "that map is too big");
    return problem(400, "that isn't a map");
  }
  const [id, key] = [newId(), newKey()];
  await store(id, { map, layout: layOut(map), at: new Date().toISOString(), keyHash: hash(key) });
  return Response.json({ id, url: new URL(`/${id}`, url).href, key }, { status: 201, headers: { "cache-control": "no-store" } });
};
