import type { APIRoute } from "astro";
import example from "../example.ts";
import { draw } from "../lib/picture.ts";

export const GET: APIRoute = async () =>
  new Response(new Uint8Array(await draw("card", example)), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=3600", "vercel-cdn-cache-control": "public, max-age=31536000" } });
