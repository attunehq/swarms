import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import type { Codex, Mail } from "../records.ts";
import { day, isAutomatic, isHelper, iso, need, newest, path, Store } from "./shared.ts";

type Event = { timestamp?: string; type?: string; payload?: { type?: string; role?: string; message?: string; item?: { type?: string; content?: { text?: string }[] } } };

/** Null if Codex deleted it. */
function readLog(file: string): Event[] | null {
  let text: string;
  if (existsSync(file)) text = readFileSync(file, "utf8");
  // Codex compresses old logs in place.
  else if (existsSync(`${file}.zst`)) text = zstdDecompressSync(readFileSync(`${file}.zst`)).toString("utf8");
  else return null;
  return text.split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line) as Event];
    } catch {
      return []; // A session that was cut off can end in half a line.
    }
  });
}

/**
 * Whether a session with no token count did work: Codex saves none for one that was cut off.
 * It did if there is model output that isn't a wrapper around a review or a copy of its parent.
 */
export function didWork(log: Event[]): boolean {
  let output = false;
  let [first, last]: [number | null, number | null] = [null, null];
  for (const { timestamp, payload } of log) {
    const at = Date.parse(timestamp ?? "");
    if (at) {
      first ??= at;
      last = at;
    }
    if (payload?.item?.type === "EnteredReviewMode") return false;
    if ((payload?.type === "message" && payload.role === "assistant") || payload?.type === "reasoning" || payload?.type?.endsWith("_call")) output = true;
  }
  return output && first !== null && last! - first > 1000;
}

/** When the person sent each message. Codex has logged these two ways; a session uses one. */
export function promptTimes(log: Event[]): string[] {
  const times = (is: (p: NonNullable<Event["payload"]>) => boolean) => log.flatMap((e) => (e.payload && e.timestamp && is(e.payload) ? [e.timestamp] : []));
  const isItem = (p: NonNullable<Event["payload"]>) => p.type === "item_completed" && p.item?.type === "UserMessage";
  if (times(isItem).length > 0) return times((p) => isItem(p) && !isAutomatic((p.item!.content ?? []).map((part) => part.text ?? "").join(" ")));
  return times((p) => p.type === "user_message" && !isAutomatic(p.message ?? ""));
}

/** Codex's own apps. Another name here is an app that drives Codex. */
const OWN = /^codex/i;
export const T3_APP = /^t3.?code/i;
/** What Codex sessions say when Claude Code started them. */
export const CLAUDE_APP = "Claude Code";

export const codexFolder = (home: string, env: NodeJS.ProcessEnv) => env.CODEX_HOME || join(home, ".codex");
export const codexStore = (folder: string) => newest(folder, /^state_(\d+)\.sqlite$/) ?? newest(join(folder, "sqlite"), /^state_(\d+)\.sqlite$/);

export function collectCodex(file: string, home: string, projectOf: (cwd: string | null) => string | null, t3: boolean): { codex: Codex[]; mail: Mail[]; unread: number } {
  let unread = 0;
  using store = new Store(file);
  const parents = new Map(
    store.has("thread_spawn_edges") ? store.all<{ parent: string; child: string }>("select parent_thread_id parent, child_thread_id child from thread_spawn_edges").map((e) => [e.child, e.parent]) : [],
  );
  type Raw = { id: string; created: number; updated: number | null; by: string | null; source: string; originator: string | null; model: string | null; cwd: string | null; tokens: number | null; log: string | null; first: string | null; title: string | null };
  const raw = store.pick<Raw>("threads", {
    id: "id", created: "created_at", updated: "updated_at", by: "thread_source", source: "source", originator: "originator", model: "model", cwd: "cwd", tokens: "tokens_used", log: "rollout_path", first: "first_user_message", title: "name",
  });
  const mail: Mail[] = [];
  const codex = raw.map((r): Codex => {
    const json = r.source.startsWith("{") ? (JSON.parse(r.source) as { subagent?: { thread_spawn?: { parent_thread_id?: string } } | string; custom?: string }) : null;
    const spawnedBy = typeof json?.subagent === "object" ? json.subagent.thread_spawn?.parent_thread_id : undefined;
    const cwd = path(r.cwd, home);
    const kind =
      r.source.includes("guardian") || r.by === "guardian_review" ? "guardian"
      : r.source.includes('"review"') ? "review"
      : json?.subagent !== undefined || r.by === "subagent" ? "subagent"
      : r.source === "exec" ? "exec"
      : "interactive";
    const app = r.originator && !OWN.test(r.originator) ? r.originator : null;
    const helper = isHelper(r.first ?? "");
    // T3 Code keeps its own record of who sent what, so its sessions' logs needn't be read.
    const mine = kind === "interactive" && !helper && !(t3 && app && T3_APP.test(app)) && app !== CLAUDE_APP;
    let log: Event[] | null = null;
    try {
      if (r.log && (!r.tokens || mine)) log = readLog(r.log);
    } catch {
      unread++;
    }
    if (mine && log) {
      const prompts = promptTimes(log);
      const perDay = new Map<string, number>();
      // A script that drives Codex asks once. A person in an app comes back.
      for (const at of app && prompts.length < 2 ? [] : prompts) perDay.set(day(at), (perDay.get(day(at)) ?? 0) + 1);
      for (const [d, n] of perDay) mail.push({ to: r.id, day: d, kind: "person", from: null, n });
    }
    return {
      id: r.id,
      t: iso(need(r.created, "a Codex session's start time") * 1000),
      end: iso((r.updated ?? r.created) * 1000),
      kind,
      app,
      parent: parents.get(r.id) ?? spawnedBy ?? null,
      model: r.model,
      cwd,
      project: projectOf(cwd),
      title: r.title,
      worked: r.tokens ? true : log ? didWork(log) : null,
      helper,
    };
  });
  return { codex, mail, unread };
}
