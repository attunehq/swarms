import { isId } from "@swarms/map/key";
import { load, type Saved } from "./store.ts";

export const tag = (id: string) => `map-${id}`;

/**
 * A map never changes, so Vercel's network keeps every answer about it for a day, or until it is
 * deleted. Browsers check back each time, so a deleted map is gone for them too.
 */
export const kept = (id: string) => ({
  "cache-control": "public, max-age=0, must-revalidate",
  "vercel-cdn-cache-control": "public, max-age=86400",
  "vercel-cache-tag": tag(id),
});

export const problem = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export const keyOf = (request: Request) => /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];

/** The map a path names, or null if there is none. */
export const find = async (id: string | undefined): Promise<{ id: string; saved: Saved } | null> => {
  const saved = isId(id) ? await load(id) : null;
  return saved && "map" in saved ? { id: id!, saved } : null;
};
