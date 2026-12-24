import type { APIRoute } from "astro";
import { draw } from "../../lib/picture.ts";
import { find, kept, problem } from "../../lib/respond.ts";

export const GET: APIRoute = async ({ params }) => {
  const found = await find(params.id);
  if (!found) return problem(404, "there is no map here");
  return new Response(new Uint8Array(await draw("poster", found.saved)), { headers: { ...kept(found.id), "content-type": "image/jpeg" } });
};
