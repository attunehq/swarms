import { gzipSync } from "node:zlib";
import type { APIRoute } from "astro";
import example from "../example.ts";

const body = new Uint8Array(gzipSync(JSON.stringify(example)));
export const GET: APIRoute = () =>
  new Response(body, { headers: { "content-type": "application/json", "content-encoding": "gzip", "cache-control": "public, max-age=0, must-revalidate", "vercel-cdn-cache-control": "public, max-age=31536000" } });
