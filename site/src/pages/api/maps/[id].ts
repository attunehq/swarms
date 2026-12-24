import type { APIRoute } from "astro";
import { dangerouslyDeleteByTag } from "@vercel/functions";
import { problem, tag } from "../../../lib/respond.ts";
import { isId, load, opens, remove, store } from "../../../lib/store.ts";

export const DELETE: APIRoute = async ({ params: { id }, request }) => {
  const key = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const found = isId(id) ? await load(id) : null;
  if (!isId(id) || !found) return problem(404, "there is no map here, so it may already be deleted");
  if (!key || !opens(found, key)) return problem(403, "that key doesn't open this map");
  // First nobody can load it, then every copy goes, and only then the key's hash. If any step
  // fails, the same request can be sent again.
  await store(id, { deleted: true, keyHash: found.keyHash });
  if (process.env.VERCEL) await dangerouslyDeleteByTag(tag(id));
  await remove(id);
  return Response.json({ deleted: id });
};
