import type { APIRoute } from "astro";
import { dangerouslyDeleteByTag } from "@vercel/functions";
import { find, problem, tag } from "../../../lib/respond.ts";
import { opens, remove } from "../../../lib/store.ts";

export const DELETE: APIRoute = async ({ params, request }) => {
  const key = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const found = await find(params.id);
  if (!found) return problem(404, "there is no map here, so it may already be deleted");
  if (!key || !opens(found.saved, key)) return problem(403, "that key doesn't open this map");
  await remove(found.id);
  if (process.env.VERCEL) await dangerouslyDeleteByTag(tag(found.id));
  return Response.json({ deleted: found.id });
};
