import { join } from "node:path";
import type { Mail, Rows, SenderKind, Task, Thread } from "../records.ts";
import { day, need, newest, path, Store, time } from "./shared.ts";

export const t3Store = (home: string, env: NodeJS.ProcessEnv) => newest(join(env.T3CODE_HOME || join(home, ".t3"), "userdata"), /^statev(\d+)\.sqlite$/);

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SENDER_ID = new RegExp(`(?:target|Sender thread:|send) '?local:(${UUID})`);
// Openings of messages that arrive as the user's but that nobody typed.
const AUTOMATIC = ["## T3 ", "Automated ", "<task-notification", "Delegated task", "<heartbeat", "You are ", "Your full brief", "Implement the user-approved", "<command-name", "<local-command", "/compact"];

export type Incoming = { text: string; createdBy: string | null; sender: string | null; linkedThread: string | null };

/** Who really sent a message that T3 Code stores under the "user" role. */
export function sender(m: Incoming): { kind: SenderKind; id: string | null; title: string | null } {
  const as = (kind: SenderKind, id: string | null = null, title: string | null = null) => ({ kind, id, title });
  if (m.linkedThread) return as("agent", m.linkedThread);
  // The markers t3threads (github.com/attunehq/t3threads) puts on messages it carries.
  if (m.text.startsWith("[t3threads agent")) {
    const title = /message: "(.*?)"; not the user/.exec(m.text)?.[1] ?? /in T3 thread "(.*?)"/.exec(m.text)?.[1] ?? null;
    return as("agent", SENDER_ID.exec(m.text)?.[1] ?? null, title);
  }
  if (m.text.startsWith("[t3threads ")) return as("automatic");
  if (m.sender) return as("agent", m.sender);
  if (m.createdBy !== "user" || AUTOMATIC.some((opening) => m.text.startsWith(opening))) return as("automatic");
  return as("person");
}

export function collectT3(file: string, home: string, projectOf: (cwd: string | null) => string | null): Pick<Rows, "threads" | "tasks" | "mail"> {
  using store = new Store(file);
  const field = (key: string) => `json_extract(payload_json,'$.${key}')`;
  const projects = new Map(
    store.all<{ id: string; title: string; root: string }>("select project_id id, title, workspace_root root from projection_projects").map((p) => [p.id, p]),
  );
  const ran = new Set<string>();
  for (const r of store.all<{ id: string }>("select distinct thread_id id from orchestration_v2_projection_messages where role='assistant'")) ran.add(r.id);
  for (const r of store.all<{ id: string }>(`select distinct thread_id id from orchestration_v2_projection_runs where ${field("startedAt")} is not null`)) ran.add(r.id);
  const native = new Map<string, string[]>();
  for (const r of store.all<{ thread: string; id: string }>(
    `select distinct thread_id thread, ${field("nativeThreadRef.nativeId")} id from orchestration_v2_projection_provider_threads where thread_id is not null and id is not null`,
  )) native.set(r.thread, [...(native.get(r.thread) ?? []), r.id]);

  type Raw = {
    id: string; provider: string | null; by: string | null; title: string | null; project: string | null; parent: string | null; relation: string | null;
    lineage: string | null; model: string | null; created: string | null; updated: string | null; tree: string | null;
  };
  const threads = store
    .all<Raw>(
      `select thread_id id, default_provider provider, ${field("createdBy")} "by", title, project_id project, ${field("lineage.parentThreadId")} parent,
        ${field("lineage.relationshipToParent")} relation, json_type(payload_json,'$.lineage') lineage, ${field("modelSelection.model")} model,
        ${field("createdAt")} created, ${field("updatedAt")} updated, ${field("worktreePath")} tree
       from orchestration_v2_projection_threads`,
    )
    .map((r): Thread => {
      need(r.lineage, "a T3 Code thread's lineage");
      const project = r.project ? projects.get(r.project) : undefined;
      const root = path(project?.root, home);
      return {
        id: r.id,
        t: need(time(r.created), "a T3 Code thread's start time"),
        end: time(r.updated),
        parent: r.relation === "subagent" ? r.parent : null,
        title: r.title ?? "",
        project: projectOf(root) ?? project?.title ?? null,
        root,
        by: need(r.by, "a T3 Code thread's creator"),
        provider: r.provider,
        model: r.model,
        tree: path(r.tree, home),
        ran: ran.has(r.id),
        native: native.get(r.id) ?? [],
      };
    });

  const tasks = store
    .all<{ id: string; thread: string; child: string | null; native: string | null; started: string | null }>(
      `select subagent_id id, thread_id thread, child_thread_id child, ${field("nativeTaskRef.nativeId")} native, started_at started from orchestration_v2_projection_subagents`,
    )
    .map((r): Task => ({ id: r.id, t: time(r.started), thread: r.thread, child: r.child, native: r.native }));

  const byTitle = new Map<string, string | null>();
  for (const t of threads) byTitle.set(t.title, byTitle.has(t.title) ? null : t.id);
  const known = new Set(threads.map((t) => t.id));
  const mail = new Map<string, Mail>();
  for (const r of store.all<{ thread: string; created: string } & Incoming>(
    `select thread_id thread, created_at created, coalesce(substr(${field("text")},1,900),'') text, ${field("createdBy")} createdBy, ${field("senderThreadId")} sender, ${field("linkedSender.threadId")} linkedThread
     from orchestration_v2_projection_messages where role='user'`,
  )) {
    const from = sender(r);
    if (from.kind === "automatic") continue;
    // Older messages name their sender only by title, which counts when one thread has it.
    const id = from.title && !(from.id && known.has(from.id)) ? (byTitle.get(from.title) ?? from.id) : from.id;
    const key = [r.thread, day(r.created), from.kind, id].join("|");
    const was = mail.get(key);
    if (was) was.n++;
    else mail.set(key, { to: r.thread, day: day(r.created), kind: from.kind, from: id, n: 1 });
  }
  return { threads, tasks, mail: [...mail.values()] };
}
