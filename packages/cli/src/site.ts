// Talking to the public site: publish a map, and take one down.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { SwarmMap } from "@swarms/map";

export const SITE = (process.env.SWARMS_SITE ?? "https://swarms.attune.inc").replace(/\/$/, "");
export const FOLDER = process.env.SWARMS_HOME ?? join(homedir(), ".swarms");
/** A file for each map this computer published, so that two at once can't lose each other's key. */
const PUBLISHED = join(FOLDER, "published");

/** A map this computer published. Only the holder of its key can delete it. */
type Published = { id: string; url: string; key: string; name: string; at: string };

export class SiteError extends Error {}

const fileOf = (id: string) => join(PUBLISHED, `${id}.json`);
function published(): Published[] {
  if (!existsSync(PUBLISHED)) return [];
  return readdirSync(PUBLISHED)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(PUBLISHED, name), "utf8")) as Published)
    .sort((a, b) => (a.at < b.at ? -1 : 1));
}
function save(name: string, content: string): void {
  try {
    mkdirSync(PUBLISHED, { recursive: true, mode: 0o700 });
    writeFileSync(join(PUBLISHED, name), content, { mode: 0o600 });
  } catch (error) {
    throw new SiteError(`The key that deletes your map can't be saved in ${PUBLISHED}: ${(error as Error).message}`);
  }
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
  // Without its key a map can never be deleted, so nothing goes up unless the key can be kept.
  save("check", "");
  rmSync(join(PUBLISHED, "check"), { force: true });
  const { id, url, key } = (await call("/api/maps", {
    method: "POST",
    headers: { "content-type": "application/json", "content-encoding": "gzip" },
    body: gzipSync(JSON.stringify(map)),
  })) as { id: string; url: string; key: string };
  try {
    save(`${id}.json`, `${JSON.stringify({ id, url, key, name: map.name, at: new Date().toISOString() } satisfies Published, null, 2)}\n`);
  } catch (error) {
    await erase(id, key);
    throw new SiteError(`${(error as Error).message}\nSo the map was taken down again.`);
  }
  return url;
}

const erase = (id: string, key: string) => call(`/api/maps/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${key}` } });

export async function remove(link: string): Promise<void> {
  const id = link.replace(/[?#].*$/, "").replace(/\/$/, "").split("/").at(-1);
  const list = published();
  const map = list.find((m) => m.id === id);
  if (!map) throw new SiteError(`This computer has no key for ${link}. Only the computer that published a map can delete it.${list.length > 0 ? `\n\nPublished from here:\n${list.map((m) => `  ${m.url}`).join("\n")}` : ""}`);
  await erase(map.id, map.key);
  rmSync(fileOf(map.id));
}
