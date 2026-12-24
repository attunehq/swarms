import { gzipSync } from "node:zlib";
import type { APIRoute } from "astro";
import { find, kept, problem } from "../../lib/respond.ts";

export const GET: APIRoute = async ({ params }) => {
  const found = await find(params.id);
  if (!found) return problem(404, "there is no map here");
  const { map, layout } = found.saved;
  // The biggest maps are over Vercel's limit on what a function can send, unless compressed here.
  return new Response(new Uint8Array(gzipSync(JSON.stringify({ map, layout }))), {
    headers: { ...kept(found.id), "content-type": "application/json", "content-encoding": "gzip" },
  });
};
