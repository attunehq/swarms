// Talking to the public site: publish a map, and take one down.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { SwarmMap } from "@swarms/map";

export const SITE = (process.env.SWARMS_SITE ?? "https://swarms.attune.inc").replace(/\/$/, "");
export const FOLDER = process.env.SWARMS_HOME ?? join(homedir(), ".swarms");
const PUBLISHED = join(FOLDER, "published.json");

/** A map this computer published. Only the holder of its key can delete it. */
type Published = { id: string; url: string; key: string; name: string; at: string };

export class SiteError extends Error {}

function published(): Published[] {
  try {
    return JSON.parse(readFileSync(PUBLISHED, "utf8")) as Published[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new SiteError(`${PUBLISHED} can't be read, and it holds the keys that delete your maps. Fix it or move it away first.`);
  }
}
function save(list: Published[]): void {
  mkdirSync(FOLDER, { recursive: true, mode: 0o700 });
  writeFileSync(PUBLISHED, `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 });
}

export const lastName = () => published().at(-1)?.name ?? "";

async function call(path: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${SITE}${path}`, { ...init, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new SiteError(`Couldn't reach ${SITE}. Check your connection and try again.`);
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) return body;
  const why = body && typeof body === "object" && "error" in body ? String(body.error) : `the site answered ${response.status}`;
  throw new SiteError(response.status === 429 ? "You've published a lot of maps just now. Try again in a few minutes." : `That didn't work: ${why}.`);
}

export async function publish(map: SwarmMap): Promise<string> {
  const before = published(); // Found unreadable now, not after there is a key to save.
  const made = (await call("/api/maps", {
    method: "POST",
    headers: { "content-type": "application/json", "content-encoding": "gzip" },
    body: gzipSync(JSON.stringify(map)),
  })) as { id: string; url: string; key: string };
  save([...before, { id: made.id, url: made.url, key: made.key, name: map.name, at: new Date().toISOString() }]);
  return made.url;
}

export async function remove(link: string): Promise<void> {
  const id = link.replace(/[?#].*$/, "").replace(/\/$/, "").split("/").at(-1);
  const list = published();
  const map = list.find((m) => m.id === id);
  if (!map) throw new SiteError(`This computer has no key for ${link}. Only the computer that published a map can delete it.${list.length > 0 ? `\n\nPublished from here:\n${list.map((m) => `  ${m.url}`).join("\n")}` : ""}`);
  await call(`/api/maps/${map.id}`, { method: "DELETE", headers: { authorization: `Bearer ${map.key}` } });
  save(list.filter((m) => m !== map));
}
