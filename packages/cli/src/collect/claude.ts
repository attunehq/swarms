import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Claude, Mail } from "../records.ts";
import { day, isAutomatic, isHelper, iso, need, path, time } from "./shared.ts";

/** A file's lines, a piece at a time: transcripts can add up to many gigabytes. */
function* lines(file: string, chunk: Buffer): Generator<Buffer> {
  const handle = openSync(file, "r");
  try {
    let rest: Buffer[] = [];
    for (let size: number; (size = readSync(handle, chunk)) > 0; ) {
      let from = 0;
      for (let to: number; (to = chunk.indexOf(10, from)) >= 0 && to < size; from = to + 1) {
        const piece = chunk.subarray(from, to);
        yield rest.length === 0 ? piece : Buffer.concat([...rest, piece]);
        rest = [];
      }
      if (from < size) rest.push(Buffer.from(chunk.subarray(from, size)));
    }
    if (rest.length > 0) yield Buffer.concat(rest);
  } finally {
    closeSync(handle);
  }
}

type Line = {
  type?: string;
  uuid?: string;
  timestamp?: string;
  isMeta?: boolean;
  isSidechain?: boolean;
  isCompactSummary?: boolean;
  origin?: { kind?: string } | null;
  message?: { content?: string | { type?: string; text?: string }[] };
};

const textOf = (line: Line) => {
  const content = line.message?.content;
  return typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? "").join(" ");
};

/** Whether a person wrote this line, as opposed to a tool's result or a note Claude Code added. */
export function isPrompt(line: Line): boolean {
  if (line.type !== "user" || line.isMeta || line.isSidechain || line.isCompactSummary) return false;
  if (line.origin && line.origin.kind !== "human") return false;
  const content = line.message?.content;
  if (Array.isArray(content) && content.some((part) => part.type === "tool_result")) return false;
  const text = textOf(line).trim();
  const image = Array.isArray(content) && content.some((part) => part.type === "image");
  return text ? !/^(<[a-z][a-z-]*>|\[Request interrupted|Caveat: The messages below)/.test(text) && !isAutomatic(text) : image;
}

type Prompt = { id: string | null; day: string };

const USER = Buffer.from('"type":"user"');
const RESULT = Buffer.from('"tool_result"');
const USAGE = Buffer.from('"usage"');
const TITLE = Buffer.from('"aiTitle"');

function readTranscript(file: string, chunk: Buffer) {
  type Found = string | null;
  let [first, last, model, cwd]: [Found, Found, Found, Found] = [null, null, null, null];
  let [entry, session, opening, title]: [Found, Found, Found, Found] = [null, null, null, null];
  let worked = false;
  const prompts: Prompt[] = [];
  let n = -1;
  for (const bytes of lines(file, chunk)) {
    n++;
    // The fields read here sit at a line's start or end. The middle can be megabytes of tool output.
    const line = bytes.length < 8192 ? bytes.toString("utf8") : bytes.toString("utf8", 0, 4096) + "\n" + bytes.toString("utf8", bytes.length - 4096);
    const at = /"timestamp":"(20[^"]+)"/.exec(line)?.[1];
    if (at) {
      first ??= at;
      last = at;
    }
    if (n < 40) {
      cwd ??= /"cwd":("(?:[^"\\]|\\.)+")/.exec(line)?.[1] ?? null;
      entry ??= /"entrypoint":"([^"]+)"/.exec(line)?.[1] ?? null;
      session ??= /"sessionId":"([^"]+)"/.exec(line)?.[1] ?? null;
    }
    model ??= /"model":"(claude-[^"]+)"/.exec(line)?.[1] ?? null;
    if (!worked && bytes.includes(USAGE) && line.includes('"assistant"')) worked = true;
    if (bytes.includes(TITLE)) title = /"aiTitle":"((?:[^"\\]|\\.)*)"/.exec(line)?.[1] ?? title;
    if (!bytes.includes(USER) || (bytes.includes(RESULT) && bytes.length > 65536)) continue;
    let event: Line;
    try {
      event = JSON.parse(bytes.toString("utf8")) as Line;
    } catch {
      continue; // A line cut off mid-write.
    }
    if (n <= 60) opening ??= textOf(event) || null;
    if (at && isPrompt(event)) prompts.push({ id: event.uuid ?? null, day: day(at) });
  }
  return { first, last, model, cwd: cwd ? (JSON.parse(cwd) as string) : null, entry, session, opening, title, worked, prompts };
}

/**
 * How many of a session's prompts a person wrote. A script's `claude -p` has none. An app built on
 * the SDK could be either, but a script asks once, and a person in an app comes back.
 */
export function fromPerson(entry: string | null, prompts: number): boolean {
  if (entry === "sdk-cli") return false;
  if (entry?.startsWith("sdk-")) return prompts > 1;
  return true;
}

export function claudeFolders(home: string, env: NodeJS.ProcessEnv): string[] {
  const asked = env.CLAUDE_CONFIG_DIR?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  return [...new Set([...asked, join(home, ".claude"), join(home, ".config", "claude")])].map((folder) => join(folder, "projects")).filter((folder) => existsSync(folder));
}

const DAY = 86_400_000;
/** How long Claude Code keeps a session, unless its settings say otherwise. */
const KEPT_DAYS = 30;

function json<T>(file: string): Partial<T> {
  try {
    return (JSON.parse(readFileSync(file, "utf8")) as T | null) ?? {};
  } catch {
    return {}; // Missing, or damaged.
  }
}

/** When Claude Code first ran here. Its settings and its list of prompts both outlive the sessions. */
function firstRun(folder: string, home: string): number {
  const files = [join(folder, ".claude.json"), ...(folder === join(home, ".claude") ? [join(home, ".claude.json")] : [])];
  const times = files.map((file) => json<{ firstStartTime: string }>(file).firstStartTime);
  const history = join(folder, "history.jsonl");
  if (existsSync(history)) {
    const { value } = lines(history, Buffer.allocUnsafe(1 << 16)).next();
    try {
      times.push(iso((JSON.parse(String(value)) as { timestamp: number }).timestamp));
    } catch {} // Empty, or damaged.
  }
  return Math.min(...times.map((t) => Date.parse(t ?? "")).filter((t) => t > 0));
}

/**
 * The moment before which Claude Code has deleted sessions, or null if nothing shows that it has.
 * It has when it ran here well before the oldest session it could still have. A new computer has
 * no older sessions either, but it didn't run Claude Code before then.
 */
export function deletedBefore(roots: string[], home: string, kept: Claude[], now = Date.now()): string | null {
  const folders = roots.map((root) => dirname(root));
  const days = Math.min(...folders.map((folder) => json<{ cleanupPeriodDays: number }>(join(folder, "settings.json")).cleanupPeriodDays ?? KEPT_DAYS));
  // The setting may have been raised after sessions were deleted, so what is left counts too.
  const oldest = kept.reduce((least, c) => Math.min(least, Date.parse(c.end)), Infinity);
  const since = Math.max(now - days * DAY, oldest === Infinity ? 0 : oldest);
  return Math.min(...folders.map((folder) => firstRun(folder, home))) < since - 14 * DAY ? iso(since) : null;
}

export type Transcript = { root: string; name: string; size: number };
export type Read = { row: Claude; prompts: Prompt[] };

export function listTranscripts(roots: string[]): Transcript[] {
  return roots.flatMap((root) =>
    (readdirSync(root, { recursive: true }) as string[])
      .filter((name) => name.endsWith(".jsonl"))
      .flatMap((name) => {
        const size = statSync(join(root, name), { throwIfNoEntry: false })?.size;
        return size ? [{ root, name: name.replaceAll("\\", "/"), size }] : [];
      }),
  );
}

export function readTranscripts(files: Transcript[], home: string, projectOf: (cwd: string | null) => string | null, progress: (bytes: number) => void): { read: Read[]; unread: number } {
  const chunk = Buffer.allocUnsafe(1 << 20);
  let unread = 0;
  const read = files.flatMap(({ root, name, size }) => {
    progress(size);
    const parts = name.split("/");
    const stem = basename(name, ".jsonl");
    const agent = /^agent-(.+)$/.exec(stem)?.[1];
    if (!agent && parts.length !== 2) return []; // Not a transcript.
    let found: ReturnType<typeof readTranscript>;
    try {
      found = readTranscript(join(root, name), chunk);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") unread++; // Else it was removed while we were reading.
      return [];
    }
    if (!found.first || !found.last) return []; // Settings only; no session.
    const cwd = path(found.cwd, home);
    // Older versions kept subagents beside the sessions instead of in a folder for each.
    const session = agent ? (parts.length > 2 ? parts[1]! : (found.session ?? stem)) : stem;
    let about: { description?: string; parentAgentId?: string } = {};
    if (agent) {
      try {
        about = JSON.parse(readFileSync(join(root, name.replace(/\.jsonl$/, ".meta.json")), "utf8")) as typeof about;
      } catch {} // Older versions wrote none.
    }
    const row: Claude = {
      id: agent ? `${session}/${agent}` : stem,
      t: need(time(found.first), "a Claude Code session's start time"),
      end: need(time(found.last), "a Claude Code session's end time"),
      kind: !agent ? "session" : parts.includes("workflows") ? "workflow" : "subagent",
      session,
      parent: about.parentAgentId ? about.parentAgentId.replace(/^agent-/, "") : null,
      model: found.model,
      cwd,
      project: projectOf(cwd),
      title: (agent ? about.description : found.title) ?? null,
      entry: found.entry,
      worked: found.worked,
      helper: !agent && found.opening !== null && isHelper(found.opening),
    };
    return [{ row, prompts: agent ? [] : found.prompts }];
  });
  return { read, unread };
}

export function fromTranscripts(read: Read[]): { claude: Claude[]; mail: Mail[] } {
  // Resuming or forking a session can copy its earlier lines into a new file. The oldest file
  // keeps them.
  read.sort((a, b) => (a.row.t < b.row.t ? -1 : a.row.t > b.row.t ? 1 : a.row.id < b.row.id ? -1 : 1));
  const seen = new Set<string>();
  const mail: Mail[] = [];
  for (const { row, prompts } of read) {
    if (!fromPerson(row.entry, prompts.length)) continue;
    const perDay = new Map<string, number>();
    for (const p of prompts) {
      if (p.id && seen.has(p.id)) continue;
      if (p.id) seen.add(p.id);
      perDay.set(p.day, (perDay.get(p.day) ?? 0) + 1);
    }
    for (const [d, n] of perDay) mail.push({ to: row.id, day: d, kind: "person", from: null, n });
  }
  return { claude: read.map((r) => r.row), mail };
}
