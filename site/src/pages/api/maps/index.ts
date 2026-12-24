import { gunzipSync } from "node:zlib";
import type { APIRoute } from "astro";
import { InvalidMap, layOut, parseMap, showable, type SwarmMap } from "@swarms/map";
import { idOf, isKey } from "@swarms/map/key";
import { keyOf, problem } from "../../../lib/respond.ts";
import { hash, load, showOnHomePage, store } from "../../../lib/store.ts";

/** More than the biggest valid map needs. */
const MOST = 8_000_000;

/**
 * Publishes a map at the address its key makes, so the same request can safely be sent twice.
 * Only its shape is accepted, and this side decides how it is drawn. With `?home`, the person has
 * also said that the home page may show it.
 */
export const POST: APIRoute = async ({ request, url }) => {
  const key = keyOf(request);
  if (!isKey(key)) return problem(401, "publishing needs a key");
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
  const id = idOf(key);
  // Sent again because the first answer was lost. A map never changes once it is up.
  const was = await load(id);
  if (!was) await store(id, { map, layout: layOut(map), at: new Date().toISOString(), keyHash: hash(key) });
  const saved = was ?? { map };
  if (url.searchParams.has("home") && "map" in saved && showable(saved.map)) await showOnHomePage(id);
  return Response.json({ id, url: new URL(`/${id}`, url).href }, { status: 201, headers: { "cache-control": "no-store" } });
};
