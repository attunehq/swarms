// Talking to the public site: publish a map, and take one down.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { SwarmMap } from "@swarms/map";
import { idOf, isId, newKey } from "@swarms/map/key";

export const SITE = (process.env.SWARMS_SITE ?? "https://swarms.attune.inc").replace(/\/$/, "");
export const FOLDER = process.env.SWARMS_HOME ?? join(homedir(), ".swarms");

/** Writes a file that only this user can read, whole or not at all. */
export function writePrivate(file: string, content: string): void {
  const draft = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(draft, content, { mode: 0o600 });
    renameSync(draft, file);
  } catch (error) {
    rmSync(draft, { force: true });
    throw error;
  }
}

/** A file for each map this computer published, so that two at once can't lose each other's key. */
const PUBLISHED = join(FOLDER, "published");

/** A map this computer published. Only the holder of its key can delete it. */
type Published = { id: string; url: string; key: string; name: string; at: string };

export class SiteError extends Error {}
/** The site may or may not have done what it was asked. */
class NoAnswer extends SiteError {}

const fileOf = (id: string) => join(PUBLISHED, `${id}.json`);
function read(id: string): Published | null {
  try {
    const map = JSON.parse(readFileSync(fileOf(id), "utf8")) as Published;
    return typeof map.key === "string" && typeof map.url === "string" ? map : null;
  } catch {
    return null; // Missing, or damaged. The other maps' keys are in other files.
  }
}
const published = (): Published[] =>
  (existsSync(PUBLISHED) ? readdirSync(PUBLISHED) : [])
    .flatMap((name) => (name.endsWith(".json") ? (read(name.slice(0, -5)) ?? []) : []))
    .sort((a, b) => (a.at < b.at ? -1 : 1));

export const lastName = () => published().at(-1)?.name ?? "";

/** `fine` is a refusal that means the work was already done. */
async function call(path: string, init: RequestInit, fine?: number): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${SITE}${path}`, { ...init, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new NoAnswer(`Couldn't reach ${SITE}. Check your connection and try again.`);
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.ok || response.status === fine) return body;
  const why = body && typeof body === "object" && "error" in body ? String(body.error) : `the site answered ${response.status}`;
  if (response.status >= 500) throw new NoAnswer(`${SITE} had a problem (${response.status}). Try again in a few minutes.`);
  throw new SiteError(response.status === 429 ? "You've published a lot of maps just now. Try again in a few minutes." : `That didn't work: ${why}.`);
}

/** `home` lets the home page show it too. */
export async function publish(map: SwarmMap, home = false): Promise<string> {
  const key = newKey();
  const id = idOf(key);
  const url = `${SITE}/${id}`;
  try {
    mkdirSync(PUBLISHED, { recursive: true, mode: 0o700 });
    writePrivate(fileOf(id), `${JSON.stringify({ id, url, key, name: map.name, at: new Date().toISOString() } satisfies Published, null, 2)}\n`);
  } catch (error) {
    throw new SiteError(`Nothing was published, because the key for deleting your map later can't be saved in ${PUBLISHED} (${(error as NodeJS.ErrnoException).code}).`);
  }
  const body = gzipSync(JSON.stringify(map));
  const send = () => call(`/api/maps${home ? "?home" : ""}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "content-encoding": "gzip" }, body });
  try {
    // The same key always makes the same link, so when an answer is lost it is safe to ask again.
    await send().catch((error: unknown) => (error instanceof NoAnswer ? send() : Promise.reject(error)));
  } catch (error) {
    if (!(error instanceof NoAnswer)) rmSync(fileOf(id), { force: true });
    else error.message += `\nIf it was published anyway, this takes it down: npx agent-swarms delete ${url}`;
    throw error;
  }
  return url;
}

export async function remove(link: string): Promise<void> {
  const id = link.replace(/[?#].*$/, "").replace(/\/$/, "").split("/").at(-1);
  const map = isId(id) ? read(id) : null;
  if (!map) throw new SiteError(`This computer has no key for ${link}. Only the computer that published a map can delete it. This computer's keys are in ${PUBLISHED}.`);
  await call(`/api/maps/${map.id}`, { method: "DELETE", headers: { authorization: `Bearer ${map.key}` } }, 404);
  rmSync(fileOf(map.id));
}
