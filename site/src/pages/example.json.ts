import { gzipSync } from "node:zlib";
import type { APIRoute } from "astro";
import { headline, large } from "@swarms/map";
import example, { EXAMPLE_ID } from "../example.ts";
import { find, tag } from "../lib/respond.ts";
import { onHomePage } from "../lib/store.ts";

/**
 * A map for the home page: Jess's, or one that somebody published and said could be shown. Each
 * visit asks with one of a few numbers, and Vercel's network keeps the answer to each for an hour,
 * so a visit is quick and gets a map at random. Deleting a map clears its answers at once.
 */
export const GET: APIRoute = async () => {
  const ids = [EXAMPLE_ID, ...(await onHomePage())];
  const picked = ids[Math.floor(Math.random() * ids.length)]!;
  const found = picked === EXAMPLE_ID ? null : await find(picked);
  const { map, layout } = found ? found.saved : example;
  // Nobody has checked a stranger's name, so the home page doesn't repeat it.
  const shown = found ? { ...map, name: "" } : map;
  const each = map.whole?.each ?? 1;
  const body = { id: found?.id ?? EXAMPLE_ID, intro: found ? "Someone published this one:" : "This one is real:", title: headline(shown) + (each > 1 ? `, about ${large(each)} to a dot` : ""), map: shown, layout };
  return new Response(new Uint8Array(gzipSync(JSON.stringify(body))), {
    headers: { "content-type": "application/json", "content-encoding": "gzip", "cache-control": "public, max-age=0, must-revalidate", "vercel-cdn-cache-control": "public, max-age=3600", "vercel-cache-tag": tag(body.id) },
  });
};
