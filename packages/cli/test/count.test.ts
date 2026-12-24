import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseMap } from "@swarms/map";
import { count, modelOf } from "../src/count.ts";
import { toMap, within } from "../src/graph.ts";
import { emptyRows, type Claude, type Codex, type Gemini, type Records, type Rows, type Task, type Thread } from "../src/records.ts";

// Minutes after noon on October 1.
const at = (minute: number) => new Date(+new Date(2026, 9, 1, 12) + minute * 60_000).toISOString();
const thread = (id: string, over: Partial<Thread> = {}): Thread => ({
  id, t: at(0), end: at(60), parent: null, title: `title of ${id}`, project: "proj", root: "~/projects/proj", by: "user", provider: "claudeAgent", model: "claude-opus-5-6", tree: null, ran: true, native: [], ...over,
});
const task = (id: string, over: Partial<Task> = {}): Task => ({ id, t: at(1), thread: "a", child: null, native: null, ...over });
const codex = (id: string, over: Partial<Codex> = {}): Codex => ({
  id, t: at(5), end: at(6), kind: "exec", app: null, parent: null, model: "gpt-6", cwd: "~/projects/x", project: "x", title: null, worked: true, helper: false, ...over,
});
const claude = (id: string, over: Partial<Claude> = {}): Claude => ({
  id, t: at(5), end: at(6), kind: "session", session: id, parent: null, model: "claude-opus-5-6", cwd: "~/projects/x", project: "x", title: null, entry: "cli", worked: true, helper: false, ...over,
});
const gemini = (id: string, over: Partial<Gemini> = {}): Gemini => ({ id, t: at(5), end: at(6), parent: null, cwd: null, project: null, title: null, typed: false, ...over });
const records = (over: Partial<Rows>, id = "one"): Records => ({ v: 1, id, computer: "mac", rows: { ...emptyRows(), ...over } });
/** Each counted agent with its parent. */
const tree = (over: Partial<Rows>) => Object.fromEntries([...count([records(over)]).agents.values()].map((a) => [a.id, a.parent]));

describe("an agent recorded by two tools is counted once", () => {
  test("a T3 Code thread and the session behind it, which passes its parenthood on", () => {
    assert.deepEqual(
      tree({ threads: [thread("a", { native: ["s", "x", "g"] })], claude: [claude("s"), claude("s/sub", { kind: "subagent", session: "s" })], codex: [codex("x"), codex("y", { parent: "x" })], gemini: [gemini("g")] }),
      { a: null, "0/sub": "a", y: "a" },
    );
  });
  test("a T3 Code subagent and its transcript or Codex session", () => {
    const id = "01a0b0dc-f7dd-7190-ad5d-b1688f15ea79";
    const tasks = [task("1", { child: "k1", native: "sub" }), task("2", { child: "k2", native: `thread:x:${id}` })];
    assert.deepEqual(
      tree({ threads: [thread("a", { native: ["s"] }), thread("k1", { parent: "a" }), thread("k2", { parent: "a" })], tasks, claude: [claude("s/sub", { kind: "subagent", session: "s" })], codex: [codex(id)] }),
      { a: null, k1: "a", k2: "a" },
    );
  });
  test("workflow agents: only transcripts beyond the ones T3 Code has, and never the holder", () => {
    const threads = [thread("a", { native: ["s"] }), thread("w", { parent: "a", title: "Workflow · review" }), thread("k", { parent: "w" })];
    const agents = [1, 2].map((n) => claude(`s/w${n}`, { kind: "workflow", session: "s", t: at(n) }));
    assert.deepEqual(tree({ threads, claude: agents }), { a: null, k: "a", "0/w2": "a" });
  });
  test("a subagent's transcript, copied when its session was resumed", () => {
    assert.deepEqual(Object.keys(tree({ claude: [claude("s1/z", { kind: "subagent", session: "s1" }), claude("s2/z", { kind: "subagent", session: "s2" })] })), ["0/z"]);
  });
  test("an old Codex session that T3 Code imported without its id, one to one", () => {
    const imported = [0, 0.5].map((m, i) => thread(`t${i}`, { t: at(m), by: "system", provider: "codex", model: "gpt-6" }));
    const sessions = [0, 0.5, 0.6].map((m, i) => codex(`c${i}`, { t: at(m), kind: "interactive", cwd: "~/projects/proj" }));
    assert.deepEqual(Object.keys(tree({ threads: imported, codex: sessions })), ["t0", "t1", "c2"]);
  });
  test("an extra session T3 Code started for a thread stands for that thread", () => {
    const over = { threads: [thread("a", { tree: "~/tree" })], claude: [claude("s", { entry: "t3-code", cwd: "~/tree" }), claude("s/z", { kind: "subagent", session: "s" })] };
    assert.deepEqual(tree(over), { a: null, "0/z": "a" });
  });
});

test("sessions copied to another computer count once, and so do their messages", () => {
  const sent = (n: number) => ({ to: "s", day: "2026-10-01", n, from: null, kind: "person" as const });
  const rows = { claude: [claude("s"), claude("s/z", { kind: "subagent", session: "s" })] };
  const { agents, mail } = count([records({ ...rows, mail: [sent(2)] }), records({ ...rows, mail: [sent(3)] }, "two")]);
  assert.deepEqual([[...agents.keys()], mail.map((m) => m.n)], [["s", "0/z"], [3]]);
});

test("a session from an app built on Claude's SDK is T3 Code's only in a folder T3 Code works in", () => {
  const over = { threads: [thread("a")], claude: [claude("mine", { entry: "sdk-ts", cwd: "~/projects/proj" }), claude("app", { entry: "sdk-ts", cwd: "~/projects/other" })] };
  assert.deepEqual(tree(over), { a: null, app: null });
});

test("sessions that did no work of their own are left out", () => {
  assert.deepEqual(tree({ threads: [thread("a", { ran: false })] }), {});
  assert.deepEqual(tree({ codex: [codex("c", { helper: true }), codex("d", { worked: false }), codex("e", { worked: null })] }), {});
  assert.deepEqual(tree({ claude: [claude("s", { helper: true }), claude("r", { worked: false })] }), {});
});

describe("who started a command-line run", () => {
  test("the agent that was working in its folder, while it was open", () => {
    const threads = [thread("old", { tree: "~/tree", t: at(-600), end: at(-500) }), thread("a", { tree: "~/tree" }), thread("b", { tree: "~/other" })];
    assert.deepEqual(
      tree({
        threads, codex: [codex("c", { cwd: "~/tree" }), codex("late", { cwd: "~/tree", t: at(121) })], claude: [claude("s", { cwd: "~/other", entry: "sdk-cli" })],
        gemini: [gemini("g", { cwd: "~/tree/deep" }), gemini("h", { parent: "g" })],
      }),
      { old: null, a: null, b: null, c: "a", late: null, s: "b", "gemini/g": "a", "gemini/h": "gemini/g" },
    );
  });
  test("a thread that works in its project's own folder", () => {
    assert.deepEqual(tree({ threads: [thread("a")], codex: [codex("c", { cwd: "~/projects/proj/deep" })] }), { a: null, c: "a" });
    assert.deepEqual(tree({ threads: [thread("a", { root: "~" })], codex: [codex("c")] }), { a: null, c: null });
  });
  test("works without T3 Code, whichever tool the person was in", () => {
    const open = { cwd: "~/projects/x", t: at(0), end: at(60) };
    const runs = { codex: [codex("run")], gemini: [gemini("g", { cwd: "~/projects/x" })] };
    assert.deepEqual(tree({ ...runs, claude: [claude("s", open)] }), { run: "s", s: null, "gemini/g": "s" });
    assert.deepEqual(tree({ claude: [claude("p", { entry: "sdk-cli" })], codex: [codex("c", { ...open, kind: "interactive" })] }), { c: null, p: "c" });
    assert.deepEqual(tree({ codex: [codex("run")], gemini: [gemini("g", { ...open, typed: true })] }), { run: "gemini/g", "gemini/g": null });
  });
  test("nobody, for a session a person opened beside another", () => {
    assert.deepEqual(tree({ claude: [claude("s", { t: at(0), end: at(60) }), claude("r")], gemini: [gemini("g", { cwd: "~/projects/x", typed: true })] }), { s: null, r: null, "gemini/g": null });
  });
  test("runs that share an extra checkout with nobody in it are one swarm", () => {
    const cwd = "~/.t3/worktrees/proj/x";
    const { agents } = count([records({ codex: [codex("c1", { cwd, project: "proj" }), codex("c0", { cwd, project: "proj", t: at(1) })] })]);
    assert.deepEqual([...agents.values()].map((a) => [a.id, a.parent, a.title, a.grouped]), [["c1", "c0", "Codex run", false], ["c0", null, "Separate runs in proj", true]]);
  });
  test("the first child stands in for a parent that wasn't recorded", () => {
    assert.deepEqual(tree({ claude: [2, 1, 3].map((n) => claude(`gone/k${n}`, { kind: "subagent", session: "gone", t: at(n) })) }), { "0/k1": null, "0/k2": "0/k1", "0/k3": "0/k1" });
  });
});

test("agents recorded as each other's parents still end in one swarm", () => {
  assert.deepEqual(tree({ threads: [thread("a", { parent: "b" }), thread("b", { parent: "a", t: at(1) }), thread("c", { parent: "b" })] }), { a: null, b: "a", c: "b" });
});

test("a nested subagent hangs from the one that started it", () => {
  const sub = (id: string, parent: string | null) => claude(`s/${id}`, { kind: "subagent", session: "s", parent });
  assert.deepEqual(tree({ claude: [claude("s"), sub("a", null), sub("b", "a")] }), { s: null, "0/a": "s", "0/b": "0/a" });
});

test("models are told apart by name, then by the tool that ran them", () => {
  const cases: [string | null, string | null, string][] = [["claude-opus-5-6", null, "Claude"], ["gpt-6", null, "Codex"], ["o3", null, "Codex"], ["gemini-4", "antigravity", "Gemini"], ["claude-sonnet-5-6", "antigravity", "Claude"], [null, "codex", "Codex"], ["grok-5", "opencode", "Other"]];
  for (const [model, provider, family] of cases) assert.equal(modelOf(model, provider), family);
});

describe("the map made from a count", () => {
  const mail = (to: string, from: string | null, day: string, n: number) => ({ to, day, n, from, kind: from ? ("agent" as const) : ("person" as const) });
  const counted = count([
    records({
      threads: [thread("a", { project: "SECRET-project", title: "SECRET-title" }), thread("k", { parent: "a", t: at(1440) }), thread("z", { project: "other", t: at(20_160) })],
      mail: [mail("a", null, "2026-10-01", 5), mail("z", "a", "2026-10-15", 3), mail("k", "a", "2026-10-02", 1), mail("gone", null, "2026-10-01", 9)],
    }),
    { ...records({ claude: [claude("w")] }, "two"), computer: "windows" },
  ]);
  const everything = { from: "0000-01-01", to: "9999-12-31" };

  test("is one the site accepts, with no names in it", () => {
    const { map, names } = toMap(counted, everything, "Sam");
    assert.deepEqual(parseMap(JSON.parse(JSON.stringify(map))), map);
    assert.doesNotMatch(JSON.stringify(map), /SECRET|title|proj"|~/);
    assert.deepEqual(names.projects.toSorted(), ["SECRET-project", "other", "x"]);
    assert.deepEqual([map.start, map.weeks, map.computers], ["2026-09-28", 3, ["mac", "windows"]]);
    assert.deepEqual([map.agents.parent.filter((p) => p < 0).length, map.agents.messages.reduce((a, b) => a + b), map.links.map((l) => l[2])], [3, 5, [3]]);
  });
  test("says which weeks are missing deleted sessions, and nothing when none were", () => {
    const partial = (deletedBefore: string | null, from = "0000-01-01") => toMap({ ...counted, deletedBefore: deletedBefore && Date.parse(`${deletedBefore}T12:00:00`) } as typeof counted, { from, to: "9999-12-31" }, "").map.partialBefore;
    // The map's weeks start on September 28, October 5, and October 12.
    assert.deepEqual([null, "2026-09-01", "2026-09-29", "2026-10-05", "2026-10-06", "2026-12-01"].map((d) => partial(d)), [0, 1, 1, 1, 2, 2]);
    assert.equal(partial("2026-10-01", "2026-10-02"), 0);
  });
  test("a computer that is new doesn't make the others' weeks look incomplete", () => {
    const old = records({ claude: [claude("a", { t: at(0) })] });
    const fresh = { ...records({ claude: [1, 2, 3].map((n) => claude(`n${n}`, { t: at(40_000 + n) })) }, "two"), deletedBefore: null };
    assert.equal(toMap(count([old, fresh]), everything, "").map.partialBefore, 0);
    assert.equal(toMap(count([{ ...old, deletedBefore: at(20_160) }, fresh]), everything, "").map.partialBefore, 3);
  });
  test("keeps the part of a swarm that is in range", () => {
    const later = within(counted, { from: "2026-10-02", to: "9999-12-31" });
    assert.deepEqual(later.map((a) => [a.id, a.parent, a.title]), [["k", null, "SECRET-title"], ["z", null, "title of z"]]);
    assert.equal(toMap(counted, { from: "2026-10-02", to: "2026-10-02" }, "").map.agents.messages[0], 0);
  });
});
