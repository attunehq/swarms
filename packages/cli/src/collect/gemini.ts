import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Gemini, Mail } from "../records.ts";
import { day, iso, need, path, Store, time, UnknownFormat } from "./shared.ts";

export const geminiStore = (home: string) => join(home, ".gemini", "antigravity-cli", "conversation_summaries.db");

/** The integer at a path of field numbers inside a protobuf message. */
export function protobufInt(bytes: Uint8Array, [field, ...rest]: number[]): number | null {
  let i = 0;
  const varint = () => {
    let value = 0;
    for (let scale = 1; i < bytes.length; scale *= 128) {
      const byte = bytes[i++]!;
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
    throw new UnknownFormat("a Gemini summary ended early");
  };
  while (i < bytes.length) {
    const tag = varint();
    const [number, wire] = [Math.floor(tag / 8), tag % 8];
    if (wire === 0) {
      const value = varint();
      if (number === field && rest.length === 0) return value;
    } else if (wire === 2) {
      const length = varint();
      const body = bytes.subarray(i, (i += length));
      if (number === field && rest.length > 0) return protobufInt(body, rest);
    } else if (wire === 1) i += 8;
    else if (wire === 5) i += 4;
    else throw new UnknownFormat("a Gemini summary can't be read");
  }
  return null;
}



/** What a person typed into Antigravity's own prompt, by conversation. Scripted runs aren't in this file. */
function typedPrompts(folder: string): Map<string, Set<number>> {
  const file = join(folder, "history.jsonl");
  const out = new Map<string, Set<number>>();
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.includes('"conversationId"')) continue;
    let entry: { conversationId?: unknown; timestamp?: unknown; type?: unknown };
    try {
      entry = JSON.parse(line) as typeof entry;
    } catch {
      continue; // A line still being written.
    }
    // One prompt can be written twice, with the same time. Slash commands are a type of their own.
    if (typeof entry.conversationId !== "string" || typeof entry.timestamp !== "number" || entry.type === "slash_command") continue;
    out.set(entry.conversationId, (out.get(entry.conversationId) ?? new Set()).add(entry.timestamp));
  }
  return out;
}

const USER_INPUT = 14;
/** When each prompt reached a conversation, whoever sent it. */
function allPrompts(folder: string, id: string): number[] {
  const file = join(folder, "conversations", `${id}.db`);
  if (!/^[\w-]+$/.test(id) || !existsSync(file)) return [];
  using store = new Store(file);
  if (!store.has("steps")) return [];
  return store
    .pick<{ type: number; metadata: Uint8Array | null }>("steps", { type: "step_type", metadata: "metadata" })
    .filter((s) => s.type === USER_INPUT)
    .map((s) => need(s.metadata && protobufInt(s.metadata, [1, 1]), "the time of a Gemini prompt") * 1000);
}

const perDay = (times: Iterable<number>) => {
  const days = new Map<string, number>();
  for (const t of times) days.set(day(t), (days.get(day(t)) ?? 0) + 1);
  return [...days].map(([d, n]) => ({ day: d, n }));
};

export function collectGemini(file: string, home: string, projectOf: (cwd: string | null) => string | null): { gemini: Gemini[]; mail: Mail[]; unread: number } {
  let unread = 0;
  using store = new Store(file);
  const folder = dirname(file);
  const typed = typedPrompts(folder);
  const mail: Mail[] = [];
  type Raw = { id: string; parent: string | null; spawner: string | null; modified: string; workspaces: string | null; title: string | null; summary: Uint8Array | null };
  const gemini = store
    .pick<Raw>("conversation_summaries", {
      id: "conversation_id", parent: "parent_conversation_id", spawner: "spawner_conversation_id", modified: "last_modified_time",
      workspaces: "workspace_uris", title: "title", summary: "raw_summary",
    })
    .map((r): Gemini => {
      const t = iso(need(r.summary && protobufInt(r.summary, [7, 1]), "a Gemini conversation's start time") * 1000);
      const workspace = r.workspaces ? (JSON.parse(r.workspaces) as string[])[0] : undefined;
      const cwd = path(workspace ? decodeURIComponent(workspace).replace(/^file:\/\/(\/(?=[A-Za-z]:))?/, "") : null, home);
      const end = r.modified.startsWith("0001") ? t : (time(r.modified.replace(" ", "T")) ?? t);
      const parent = r.parent || r.spawner || null;
      let prompts = [...(typed.get(r.id) ?? [])];
      // Another app can run Antigravity for a person. A script sends one prompt; a person goes on.
      if (prompts.length === 0 && !parent) {
        try {
          const all = allPrompts(folder, r.id);
          if (all.length > 1) prompts = all;
        } catch {
          unread++;
        }
      }
      for (const { day: d, n } of perDay(prompts)) mail.push({ to: `gemini/${r.id}`, day: d, kind: "person", from: null, n });
      return { id: r.id, t, end, parent, cwd, project: projectOf(cwd), title: r.title || null, typed: prompts.length > 0 };
    });
  return { gemini, mail, unread };
}
