// Turns records into agents and swarms. An agent is a session with its own context that did
// work, counted once however many tools recorded it. A swarm is an agent plus everything it
// started. Pure: the same records always give the same count.
import type { Computer, Model } from "@swarms/map";
import { CLAUDE_APP, T3_APP } from "./collect/codex.ts";
import type { Claude, Codex, Records, Rows, Task, Thread } from "./records.ts";

export type Agent = {
  id: string;
  /** An index into the records that were counted. */
  computer: number;
  /** Milliseconds since 1970. */
  t: number;
  model: Model;
  parent: string | null;
  /** The agent at the center of its swarm; its own id if it is the center. */
  center: string;
  title: string;
  project: string | null;
  /** The center of one automation's separate runs, drawn together. */
  grouped: boolean;
};
export type Delivery = { to: string; from: string | null; day: string; n: number };
export type Count = { computers: Computer[]; /** The latest moment before which some computer had deleted sessions. */ deletedBefore: number | null; agents: Map<string, Agent>; mail: Delivery[]; leftOut: Map<string, number> };

const HOUR = 3_600_000;

export function modelOf(model: string | null, provider: string | null = null): Model {
  const s = `${model ?? ""} ${provider ?? ""}`.toLowerCase();
  if (s.includes("gemini") || (s.includes("antigravity") && !s.includes("claude-"))) return "Gemini";
  if (s.includes("claude-") || (s.includes("claude") && !s.includes("gpt"))) return "Claude";
  if (/gpt|codex|\bo[34]\b/.test(s)) return "Codex";
  return "Other";
}

type Draft = Omit<Agent, "center" | "parent"> & {
  end: number;
  /** Who might have started it, best first. The first one that was counted is its parent. */
  parents: string[];
  /** The folder it ran in, for one that a command line started, whoever typed the command. */
  startedIn: string | null;
  /** The folder it worked in, for one that could have started others there. */
  hosts: string | null;
  workflow: boolean;
};

export function count(all: Records[]): Count {
  const drafts = new Map<string, Draft>();
  const leftOut = new Map<string, number>();
  const leave = (why: string) => leftOut.set(why, (leftOut.get(why) ?? 0) + 1);
  const copies = new Map<string, string>();
  all.forEach(({ rows }, computer) => countComputer(computer, rows, drafts, copies, leave));

  const agents = new Map<string, Agent>();
  // A parent that wasn't counted still tells which agents belong together.
  const missing = new Map<string, Draft[]>();
  for (const a of drafts.values()) {
    const parent = a.parents.find((id) => id !== a.id && drafts.has(id)) ?? null;
    const { end: _end, parents, startedIn: _startedIn, hosts: _hosts, workflow: _workflow, ...rest } = a;
    agents.set(a.id, { ...rest, parent, center: a.id });
    const lost = parents.at(-1);
    if (!parent && lost && lost !== a.id) missing.set(lost, [...(missing.get(lost) ?? []), a]);
  }
  joinRuns(drafts, agents);
  groupRuns(drafts, agents);
  for (const all of missing.values()) {
    const siblings = all.filter((a) => !agents.get(a.id)!.parent);
    if (siblings.length === 0) continue;
    const first = earliest(siblings);
    if (first.workflow) agents.get(first.id)!.title = first.project ? `Workflow in ${first.project}` : "Workflow";
    for (const a of siblings) agents.get(a.id)!.parent = a === first ? null : first.id;
  }
  cutLoops(agents);

  for (const a of agents.values()) {
    let at = a;
    while (at.parent) at = agents.get(at.parent)!;
    a.center = at.id;
  }
  for (const a of agents.values()) a.project = agents.get(a.center)!.project;

  const deleted = all.flatMap((r) => (r.deletedBefore ? [Date.parse(r.deletedBefore)] : []));
  return { computers: all.map((r) => r.computer), deletedBefore: deleted.length > 0 ? Math.max(...deleted) : null, agents, mail: deliveries(all, agents), leftOut };
}

/** Someone who copies their sessions between computers has the same messages on each, so the fullest copy counts. */
function deliveries(all: Records[], agents: Map<string, Agent>): Delivery[] {
  const most = new Map<string, Delivery>();
  for (const { rows } of all) {
    const here = new Map<string, Delivery>();
    for (const m of rows.mail) {
      if (!agents.has(m.to) || (m.kind !== "person" && (m.from === null || !agents.has(m.from)))) continue;
      const key = [m.to, m.day, m.from].join("|");
      const was = here.get(key);
      here.set(key, { to: m.to, from: m.from, day: m.day, n: m.n + (was?.n ?? 0) });
    }
    for (const [key, m] of here) if (m.n > (most.get(key)?.n ?? 0)) most.set(key, m);
  }
  return [...most.values()];
}

function countComputer(computer: number, rows: Rows, drafts: Map<string, Draft>, copies: Map<string, string>, leave: (why: string) => void): void {
  const threads = new Map(rows.threads.map((t) => [t.id, t]));
  const usesT3 = threads.size > 0;
  // T3 Code makes a thread to hold each workflow. It isn't an agent.
  const isHolder = (t: Thread) => t.title.startsWith("Workflow ·");
  const started = new Set(rows.tasks.filter((t) => t.t && t.child).map((t) => t.child));
  const parentOf = (thread: Thread): string | null => {
    let parent = thread.parent ? threads.get(thread.parent) : undefined;
    for (let up = 0; parent && isHolder(parent) && up < 100; up++) parent = parent.parent ? threads.get(parent.parent) : undefined;
    return parent?.id ?? null;
  };
  const add = (a: Pick<Draft, "id" | "t" | "end" | "model" | "title" | "project"> & Partial<Draft>) =>
    drafts.set(a.id, { computer, parents: [], startedIn: null, hosts: null, workflow: false, grouped: false, ...a });

  // T3 Code's threads, which carry the best titles and parents.
  const own: Thread[] = [];
  const workflowAgents = new Map<string | null, number>();
  for (const t of rows.threads) {
    if (isHolder(t)) continue;
    if (!t.ran && !started.has(t.id)) {
      leave("never ran");
      continue;
    }
    const parent = parentOf(t);
    const holder = t.parent ? threads.get(t.parent) : undefined;
    const workflow = holder !== undefined && isHolder(holder);
    if (workflow) workflowAgents.set(parent, (workflowAgents.get(parent) ?? 0) + 1);
    add({ id: t.id, t: Date.parse(t.t), end: t.end ? Date.parse(t.end) : Infinity, model: modelOf(t.model, t.provider), title: t.title, project: t.project, parents: parent ? [parent] : [], hosts: parent ? null : (t.tree ?? t.root), workflow });
    own.push(t);
  }

  // Which thread a tool's own session id stands for.
  const threadOf = new Map<string, string>();
  for (const t of rows.threads) for (const id of t.native) threadOf.set(id, t.id);
  const taskOf = new Map<string, string | null>();
  for (const task of rows.tasks) {
    if (!task.native) continue;
    taskOf.set(task.native, task.child);
    const codexId = /:(01[0-9a-f]{6}-[0-9a-f-]{27})$/.exec(task.native)?.[1];
    if (codexId) taskOf.set(codexId, task.child);
  }

  // T3 Code can start more than one session for a thread and record only the last. The others
  // stand for that thread too, so what they started keeps its parent.
  const same = new Set<string>();
  const alias = (id: string, thread: string | undefined) => {
    if (!thread) return;
    threadOf.set(id, thread);
    same.add(id);
  };
  const hosts = [...drafts.values()].filter((a) => a.computer === computer && a.hosts && a.hosts !== "~");
  const startedByT3 = (c: Codex) => usesT3 && c.kind === "interactive" && c.app !== null && T3_APP.test(c.app);
  // Other apps are built on the same SDK. One is T3 Code's only if it ran where T3 Code works.
  const folders = [...new Set(rows.threads.flatMap((t) => [t.tree, t.root]))].filter((f): f is string => f !== null && f !== "~");
  const isT3Session = (c: Claude) => usesT3 && c.kind === "session" && (c.entry === "t3-code" || (c.entry === "sdk-ts" && folders.some((f) => within(c.cwd, f))));
  for (const c of rows.codex) if (!threadOf.has(c.id) && startedByT3(c)) alias(c.id, hostOf(hosts, c.cwd, Date.parse(c.t))?.id);
  for (const c of rows.claude) if (!threadOf.has(c.id) && !c.helper && isT3Session(c)) alias(c.id, hostOf(hosts, c.cwd, Date.parse(c.t))?.id);
  matchImportedCodex(rows, own, threadOf, taskOf, alias);

  for (const c of rows.codex) {
    if (same.has(c.id) || threadOf.has(c.id) || taskOf.has(c.id)) continue;
    if (c.helper) leave("only named something or answered a ping");
    else if (startedByT3(c)) leave("extra session of a counted thread");
    else if (!c.worked) leave("never got a reply");
    else {
      const byCommand = c.kind !== "interactive" || c.app === CLAUDE_APP;
      add({
        id: c.id, t: Date.parse(c.t), end: Date.parse(c.end), model: "Codex", project: c.project,
        title: c.title || { guardian: "Permission check", review: "Codex review", exec: "Codex run", interactive: "Codex session", subagent: "Codex subagent" }[c.kind],
        parents: c.parent ? [threadOf.get(c.parent) ?? taskOf.get(c.parent) ?? c.parent] : [],
        startedIn: byCommand ? c.cwd : null, hosts: c.kind === "interactive" && !byCommand ? c.cwd : null,
      });
    }
  }

  for (const c of rows.claude) {
    if (!c.worked) {
      leave("never got a reply");
      continue;
    }
    const draft = { t: Date.parse(c.t), end: Date.parse(c.end), project: c.project };
    if (c.kind === "session") {
      if (same.has(c.id) || threadOf.has(c.id)) continue;
      if (c.helper) leave("only named something or answered a ping");
      else if (isT3Session(c)) leave("extra session of a counted thread");
      else {
        const byCommand = c.entry === "sdk-cli";
        add({ ...draft, id: c.id, model: "Claude", title: c.title || "Claude session", startedIn: byCommand ? c.cwd : null, hosts: byCommand ? null : c.cwd });
      }
      continue;
    }
    const agentId = c.id.slice(c.id.indexOf("/") + 1);
    if (taskOf.has(agentId)) continue;
    const copy = drafts.get(copies.get(agentId) ?? "");
    if (copy && copy.computer !== computer && copy.t === draft.t) continue;
    const session = threadOf.get(c.session) ?? c.session;
    if (c.kind === "workflow") {
      // T3 Code numbers a workflow's agents its own way, so ids never match. Count only the
      // transcripts beyond the ones it already has for the same parent.
      const already = workflowAgents.get(session) ?? 0;
      if (already > 0) {
        workflowAgents.set(session, already - 1);
        continue;
      }
    }
    const above = c.parent ? [taskOf.get(c.parent) ?? `${computer}/${c.parent}`] : [];
    // Resuming a session copies its subagents' transcripts, so the agent's own id is its identity.
    add({ ...draft, id: subagent(agentId), model: modelOf(c.model, "claude"), title: c.title || (c.kind === "workflow" ? "Workflow agent" : "Subagent"), parents: [...above, session], workflow: c.kind === "workflow" });
  }

  /** Remembers which computer had a subagent first, since a copied transcript is the same agent. */
  function subagent(agentId: string): string {
    const id = `${computer}/${agentId}`;
    if (!copies.has(agentId)) copies.set(agentId, id);
    return id;
  }

  for (const g of rows.gemini) {
    if (threadOf.has(g.id) || taskOf.has(g.id)) continue;
    add({
      id: `gemini/${g.id}`, t: Date.parse(g.t), end: Date.parse(g.end), model: "Gemini", project: g.project,
      title: g.title || (g.parent ? "Gemini subagent" : "Gemini session"), parents: g.parent ? [`gemini/${g.parent}`] : [],
      startedIn: g.parent || g.typed ? null : g.cwd, hosts: g.typed ? g.cwd : null,
    });
  }
}

const within = (folder: string | null, above: string | null) => folder !== null && above !== null && `${folder}/`.startsWith(`${above}/`);

/** The agent that was working in a folder at some moment. The latest to start, if there were several. */
function hostOf<T extends Pick<Draft, "hosts" | "t" | "end">>(hosts: T[], folder: string | null, t: number): T | undefined {
  const open = hosts.filter((h) => within(folder, h.hosts) && h.t <= t && t <= h.end + HOUR);
  return open.length > 0 ? open.reduce((a, b) => (b.t > a.t ? b : a)) : undefined;
}

/** A run that a command line started belongs to the agent that was working in that folder. */
function joinRuns(drafts: Map<string, Draft>, agents: Map<string, Agent>): void {
  const hosts = new Map<number, Draft[]>();
  for (const a of drafts.values()) if (a.hosts && a.hosts !== "~") hosts.set(a.computer, [...(hosts.get(a.computer) ?? []), a]);
  for (const list of hosts.values()) list.sort((a, b) => a.t - b.t);
  for (const a of drafts.values()) {
    const agent = agents.get(a.id)!;
    if (a.startedIn && !agent.parent) agent.parent = hostOf(hosts.get(a.computer) ?? [], a.startedIn, a.t)?.id ?? null;
  }
}

/** Runs that shared an extra checkout with nothing recorded above them are one automation. */
function groupRuns(drafts: Map<string, Draft>, agents: Map<string, Agent>): void {
  const groups = new Map<string, Draft[]>();
  for (const a of drafts.values()) {
    if (!a.startedIn?.includes("worktrees/") || a.model === "Gemini" || agents.get(a.id)!.parent) continue;
    const key = `${a.computer}:${a.startedIn}`;
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  for (const runs of groups.values()) {
    if (runs.length < 2) continue;
    const first = earliest(runs);
    const center = agents.get(first.id)!;
    center.title = first.project ? `Separate runs in ${first.project}` : "Separate runs";
    center.grouped = true;
    for (const a of runs) agents.get(a.id)!.parent = a === first ? null : first.id;
  }
}

/**
 * T3 Code imported some old Codex sessions as threads without keeping their ids. Pair each with
 * the closest session in the same folder that started within a minute of it.
 */
function matchImportedCodex(rows: Rows, own: Thread[], threadOf: Map<string, string>, taskOf: Map<string, Task["child"]>, alias: (id: string, thread: string) => void): void {
  const claimed = new Set(threadOf.values());
  const imported = own.filter((t) => t.by === "system" && modelOf(t.model, t.provider) === "Codex" && !claimed.has(t.id));
  const pairs: { gap: number; session: string; thread: string }[] = [];
  for (const c of rows.codex) {
    if (threadOf.has(c.id) || taskOf.has(c.id) || c.kind !== "interactive" || c.app || c.cwd === null) continue;
    for (const t of imported) {
      const gap = Math.abs(Date.parse(t.t) - Date.parse(c.t));
      if (gap < 60_000 && (c.cwd === t.tree || c.cwd === t.root)) pairs.push({ gap, session: c.id, thread: t.id });
    }
  }
  pairs.sort((a, b) => a.gap - b.gap || (a.session < b.session ? -1 : 1));
  const used = new Set<string>();
  for (const { session, thread } of pairs) {
    if (used.has(session) || used.has(thread)) continue;
    used.add(session).add(thread);
    alias(session, thread);
  }
}

/** Agents recorded as each other's parents would never end in a center, so the earliest becomes one. */
function cutLoops(agents: Map<string, Agent>): void {
  const settled = new Set<string>();
  for (const start of agents.keys()) {
    const trail = new Set<string>();
    let at: string | null = start;
    while (at && !settled.has(at) && !trail.has(at)) {
      trail.add(at);
      at = agents.get(at)!.parent;
    }
    if (at && trail.has(at)) earliest([...trail].slice([...trail].indexOf(at)).map((id) => agents.get(id)!)).parent = null;
    for (const id of trail) settled.add(id);
  }
}

const earliest = <T extends { t: number; id: string }>(list: T[]): T => list.reduce((a, b) => (b.t < a.t || (b.t === a.t && b.id < a.id) ? b : a));
