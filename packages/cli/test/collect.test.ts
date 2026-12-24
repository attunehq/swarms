import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { zstdCompressSync } from "node:zlib";
import { deletedBefore, fromPerson, fromTranscripts, isPrompt } from "../src/collect/claude.ts";
import { didWork, promptTimes } from "../src/collect/codex.ts";
import { protobufInt } from "../src/collect/gemini.ts";
import { collect, share, type Collected } from "../src/collect/index.ts";
import { isAutomatic, isHelper, path, projects } from "../src/collect/shared.ts";
import { sender } from "../src/collect/t3.ts";
import { count } from "../src/count.ts";
import { toMap } from "../src/graph.ts";

test("one folder has one spelling, however a tool wrote it", () => {
  for (const spelling of ["\\\\?\\C:\\Users\\me\\projects\\x", "C:\\Users\\me\\projects\\x", "C:\\\\Users\\\\me\\\\projects\\\\x", "C:/Users/me/projects/x/", "c:\\Users\\me\\projects\\x"]) {
    assert.equal(path(spelling, "C:\\Users\\me"), "~/projects/x");
  }
  assert.equal(path("/Users/samantha/x", "/Users/sam"), "/Users/samantha/x");
});

test("an extra checkout belongs to its project, and a temporary folder to none", () => {
  const of = projects("/nowhere");
  assert.deepEqual(["~/code/app/.claude/worktrees/fix-1", "~/.t3/worktrees/app/fix", "~/.codex/worktrees/1a2b/app", "/tmp/x", "/private/var/folders/ab/T/y", "~", null].map(of), ["app", "app", "app", null, null, null, null]);
});

describe("what counts as a message from a person", () => {
  const line = (content: unknown, over = {}) => isPrompt({ type: "user", message: { content: content as string }, ...over });
  test("in Claude Code", () => {
    assert.ok(line("please fix the tests"));
    assert.ok(line([{ type: "text", text: "look at this" }, { type: "image" }]));
    assert.ok(line([{ type: "image" }]));
    assert.ok(line("hello", { origin: { kind: "human" } }));
    assert.ok(!line("hello", { origin: { kind: "task-notification" } }));
    assert.ok(!line([{ type: "tool_result", content: "ok" }]));
    assert.ok(!line("<command-name>/clear</command-name>"));
    assert.ok(!line("[Request interrupted by user]"));
    for (const flag of ["isMeta", "isSidechain", "isCompactSummary"]) assert.ok(!line("hello", { [flag]: true }));
  });
  test("a script asks once, and a person comes back", () => {
    assert.deepEqual([fromPerson("cli", 1), fromPerson("claude-vscode", 1), fromPerson("sdk-cli", 5), fromPerson("sdk-ts", 1), fromPerson("sdk-ts", 2)], [true, true, false, false, true]);
  });
  test("a prompt copied into a resumed session counts once", () => {
    const row = (id: string, t: string) => ({ id, t, end: t, kind: "session" as const, session: id, parent: null, model: null, cwd: null, project: null, title: null, entry: "cli", worked: true, helper: false });
    const [p, q] = [{ id: "p", day: "2026-10-01" }, { id: "q", day: "2026-10-02" }];
    const { mail } = fromTranscripts([{ row: row("later", "2026-10-02"), prompts: [p, q] }, { row: row("first", "2026-10-01"), prompts: [p] }]);
    assert.deepEqual(mail.map((m) => [m.to, m.day, m.n]), [["first", "2026-10-01", 1], ["later", "2026-10-02", 1]]);
  });
  test("and never what a tool or another agent wrote", () => {
    for (const text of ["[t3threads agent] in T3 thread", "<task-notification>", "You are a reviewer. Read the diff."]) assert.ok(isAutomatic(text) && !line(text), text);
    for (const text of ["You are missing two test cases", "You are right, go ahead", "Automate the release"]) assert.ok(!isAutomatic(text) && line(text), text);
  });
  test("a ping is a tool's own, and a request that starts like one isn't", () => {
    for (const text of ["Reply with exactly OK", "Reply with exactly: PONG", "Reply with the single word ready and nothing else.", "Reply OK", "Generate a short title for this"]) assert.ok(isHelper(text), text);
    for (const text of ["Reply with the migration plan for billing", "Reply to the reviewer", "Reply with just the failing tests"]) assert.ok(!isHelper(text), text);
  });
  test("in T3 Code", () => {
    const id = "0a1b2c3d-0000-4000-8000-000000000001";
    const from = (over: object) => sender({ text: "", createdBy: "user", sender: null, linkedThread: null, ...over });
    assert.equal(from({ text: "please fix the tests" }).kind, "person");
    assert.deepEqual(from({ text: "hello", createdBy: "agent", sender: id }), { kind: "agent", id, title: null });
    assert.deepEqual(from({ text: `[t3threads agent] in T3 thread "Ship it". Sender thread: local:${id}` }), { kind: "agent", id, title: "Ship it" });
    assert.deepEqual(from({ text: "hello", linkedThread: id }), { kind: "agent", id, title: null });
    assert.equal(from({ text: "Delegated task finished", createdBy: "system" }).kind, "automatic");
  });
});

describe("a Codex log", () => {
  const log = (...events: [number, object][]) => events.map(([s, payload]) => ({ timestamp: new Date(1e12 + s * 1000).toISOString(), payload }));
  const reply = { type: "message", role: "assistant" };
  test("shows work if a model answered, and not if it only wrapped or copied another session", () => {
    assert.ok(didWork(log([0, { type: "message", role: "user" }], [50, reply])));
    assert.ok(!didWork(log([0, { type: "message", role: "user" }], [50, { type: "task_complete" }])));
    assert.ok(!didWork(log([0, { item: { type: "EnteredReviewMode" } }], [50, reply])));
    assert.ok(!didWork(log([0, reply], [0.05, reply])));
  });
  test("has each prompt once, though Codex can log it two ways", () => {
    const old = { type: "user_message", message: "hi" };
    const item = { type: "item_completed", item: { type: "UserMessage" } };
    assert.equal(promptTimes(log([0, old], [9, old])).length, 2);
    assert.equal(promptTimes(log([0, old], [0, item], [9, item])).length, 2);
    const envelope = "[t3threads agent] in T3 thread";
    assert.equal(promptTimes(log([0, old], [9, { ...old, message: envelope }])).length, 1);
    assert.equal(promptTimes(log([0, item], [9, { type: "item_completed", item: { type: "UserMessage", content: [{ text: envelope }] } }])).length, 1);
  });
});

test("finds a nested number in a protobuf message", () => {
  // 1: "ab", 7: { 1: 1766534400, 2: 5 }
  const bytes = Uint8Array.from([0x0a, 2, 97, 98, 0x3a, 8, 0x08, 0x80, 0xa2, 0xac, 0xca, 0x06, 0x10, 5]);
  assert.deepEqual([protobufInt(bytes, [7, 1]), protobufInt(bytes, [7, 2]), protobufInt(bytes, [9, 1])], [1766527232, 5, null]);
});

test("files are shared out evenly", () => {
  const groups = share([9, 1, 1, 8, 1, 2].map((size, i) => ({ root: "", name: String(i), size })), 3);
  assert.deepEqual(groups.map((g) => g.reduce((n, f) => n + f.size, 0)).toSorted(), [5, 8, 9]);
});

test("tells sessions Claude Code deleted from ones that never were", () => {
  const home = mkdtempSync(join(tmpdir(), "swarms-"));
  const folder = join(home, ".claude");
  mkdirSync(folder);
  const now = Date.parse("2026-12-24T12:00:00.000Z");
  const session = (end: string) => ({ id: "s", t: end, end, kind: "session" as const, session: "s", parent: null, model: null, cwd: null, project: null, title: null, entry: "cli", worked: true, helper: false });
  const deleted = (first: string | null, oldest: string | null, settings: object = {}) => {
    writeFileSync(join(home, ".claude.json"), JSON.stringify(first ? { firstStartTime: first } : {}));
    writeFileSync(join(folder, "settings.json"), JSON.stringify(settings));
    return deletedBefore([join(folder, "projects")], home, oldest ? [session(oldest)] : [], now)?.slice(0, 10) ?? null;
  };
  const keep = { cleanupPeriodDays: 3650 };
  assert.equal(deleted("2026-01-23T00:00:00.000Z", "2026-11-25T00:00:00.000Z"), "2026-11-25");
  assert.equal(deleted("2026-01-23T00:00:00.000Z", null), "2026-11-24"); // All of them were.
  assert.equal(deleted("2026-01-23T00:00:00.000Z", "2026-03-01T00:00:00.000Z"), "2026-11-24"); // One old one was left.
  assert.equal(deleted("2026-01-23T00:00:00.000Z", "2026-09-09T00:00:00.000Z", keep), "2026-09-09"); // Raised too late for some.
  assert.equal(deleted("2026-01-23T00:00:00.000Z", "2026-01-24T00:00:00.000Z", keep), null);
  assert.equal(deleted("2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"), null); // A new computer.
  assert.equal(deleted(null, "2026-12-01T00:00:00.000Z"), null);
  // The list of prompts says when, in case the settings don't.
  writeFileSync(join(folder, "history.jsonl"), `${JSON.stringify({ display: "x", timestamp: Date.parse("2026-02-05T00:00:00.000Z") })}\n{"cut`);
  assert.equal(deleted(null, "2026-12-01T00:00:00.000Z"), "2026-12-01");
  rmSync(home, { recursive: true, force: true });
});

describe("reading a computer", () => {
  const SECRET = "SECRET-MESSAGE-TEXT";
  let home: string;
  let result: Collected;
  const started = 1_790_000_000;

  before(async () => {
    home = mkdtempSync(join(tmpdir(), "swarms-"));
    const project = join(home, "code", "x");
    mkdirSync(join(project, ".git"), { recursive: true });

    // Codex: a session someone typed in, a subagent of it, and an app that drove Codex once.
    mkdirSync(join(home, ".codex"));
    const codex = new DatabaseSync(join(home, ".codex", "state_5.sqlite"));
    codex.exec("create table thread_spawn_edges (parent_thread_id, child_thread_id)");
    codex.exec("create table threads (id, created_at, updated_at, thread_source, source, originator, model, cwd, tokens_used, rollout_path, first_user_message)");
    const add = codex.prepare("insert into threads values (?, ?, ?, 'user', ?, ?, 'gpt-6', ?, ?, ?, ?)");
    const typed = (n: number) => Array.from({ length: n }, (_, i) => JSON.stringify({ timestamp: new Date((started + i * 60) * 1000).toISOString(), payload: { type: "user_message", message: SECRET } })).join("\n");
    add.run("c1", started, started + 100, "cli", "codex_cli_rs", project, 9, join(home, "c1.jsonl"), SECRET);
    add.run("c2", started + 1, started + 100, '{"subagent":{"thread_spawn":{"parent_thread_id":"c1"}}}', null, null, 12, "", SECRET);
    add.run("c3", started + 200_000, started + 200_001, "vscode", "some-app", null, 12, join(home, "c3.jsonl"), SECRET);
    codex.close();
    // Codex compresses old logs in place, so the path it recorded no longer exists.
    writeFileSync(join(home, "c1.jsonl.zst"), zstdCompressSync(typed(2) + '\n{"timest'));
    writeFileSync(join(home, "c3.jsonl"), typed(1));

    // Claude Code: a session with a line longer than one read, and a subagent.
    const session = join(home, ".claude", "projects", "-x", "s1");
    mkdirSync(join(session, "subagents"), { recursive: true });
    const line = (type: string, content: string, id: string) =>
      JSON.stringify({ timestamp: "2026-12-01T12:00:00.500Z", type, uuid: id, cwd: project, entrypoint: "cli", message: { model: "claude-opus-5-6", content, usage: type === "assistant" ? {} : undefined } }) + "\n";
    writeFileSync(`${session}.jsonl`, line("user", SECRET + "é".repeat(1_200_000), "u1") + line("assistant", SECRET, "m1") + line("user", SECRET, "u2"));
    writeFileSync(join(session, "subagents", "agent-a1.jsonl"), line("user", SECRET, "u3") + line("assistant", SECRET, "m3"));

    // Antigravity: one conversation typed in its own prompt, one from an app, and one from a script.
    const folder = join(home, ".gemini", "antigravity-cli");
    mkdirSync(join(folder, "conversations"), { recursive: true });
    const summaries = new DatabaseSync(join(folder, "conversation_summaries.db"));
    summaries.exec("create table conversation_summaries (conversation_id, parent_conversation_id, last_modified_time, workspace_uris, title, raw_summary)");
    const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))]);
    const time = [0x08, ...varint(started)];
    const summary = Uint8Array.from([0x3a, time.length, ...time]);
    for (const [id, prompts] of [["typed", 1], ["app", 2], ["script", 1]] as const) {
      summaries.prepare("insert into conversation_summaries values (?, '', '2026-12-02 10:00:00', ?, ?, ?)").run(id, JSON.stringify([pathToFileURL(project).href]), SECRET, summary);
      const steps = new DatabaseSync(join(folder, "conversations", `${id}.db`));
      steps.exec("create table steps (idx, step_type, metadata)");
      for (let i = 0; i < prompts; i++) steps.prepare("insert into steps values (?, 14, ?), (?, 15, null)").run(i * 2, Uint8Array.from([0x0a, time.length, ...time]), i * 2 + 1);
      steps.close();
    }
    summaries.close();
    const entry = { display: SECRET, timestamp: started * 1000 };
    writeFileSync(join(folder, "history.jsonl"), [entry, { ...entry, conversationId: "typed" }, { ...entry, conversationId: "typed" }, { ...entry, timestamp: 5, conversationId: "typed", type: "slash_command" }].map((e) => JSON.stringify(e)).join("\n"));

    result = await collect(home, {});
  });
  after(() => rmSync(home, { recursive: true, force: true }));

  test("finds each tool's agents, and nothing went wrong", () => {
    assert.deepEqual([result.found, result.problems], [["Claude Code", "Codex", "Antigravity"], []]);
    const { claude, codex, gemini } = result.records.rows;
    assert.deepEqual(claude.map((c) => [c.id, c.kind, c.project, c.worked]).toSorted(), [["s1", "session", "x", true], ["s1/a1", "subagent", "x", true]]);
    assert.deepEqual(codex.map((c) => [c.id, c.kind, c.parent, c.app]), [["c1", "interactive", null, null], ["c2", "subagent", "c1", null], ["c3", "interactive", null, "some-app"]]);
    assert.deepEqual(gemini.map((g) => [g.id, g.project, g.typed]).toSorted(), [["app", "x", true], ["script", "x", false], ["typed", "x", true]]);
  });
  test("counts what a person sent to every tool, and not what a script did", () => {
    const sent: Record<string, number> = {};
    for (const m of result.records.rows.mail) sent[m.to] = (sent[m.to] ?? 0) + m.n;
    assert.deepEqual(sent, { s1: 2, c1: 2, "gemini/typed": 1, "gemini/app": 2 });
  });
  test("keeps no message, and a map of it has no names or folders", () => {
    // Antigravity makes a title from the first message, and titles stay in the records.
    const withoutTitles = JSON.stringify(result.records, (key, value: unknown) => (key === "title" ? undefined : value));
    assert.ok(!withoutTitles.includes(SECRET));
    const { map } = toMap(count([result.records]), { from: "0000-01-01", to: "9999-12-31" }, "Sam");
    const text: string[] = [];
    JSON.stringify(map, (_, value: unknown) => (typeof value === "string" && text.push(value), value));
    assert.deepEqual(text.toSorted().filter((t) => !/^\d{4}-\d\d-\d\d$/.test(t)), ["Sam", result.records.computer].toSorted());
  });
  test("a tool that changed its format is reported, and the others still count", async () => {
    writeFileSync(join(home, ".codex", "state_6.sqlite"), "");
    const { records, problems } = await collect(home, {});
    rmSync(join(home, ".codex", "state_6.sqlite"));
    assert.deepEqual(problems, ["Codex couldn't be read: threads is missing. Its agents are missing from this map"]);
    assert.equal(records.rows.claude.length, 2);
  });
  test("a database that is being changed is read once the change is over", async () => {
    const writer = new DatabaseSync(join(home, ".codex", "state_5.sqlite"));
    // Too little memory for the change, so it reaches the file before it is finished.
    writer.exec("pragma cache_size = 1; begin exclusive; delete from threads");
    const add = writer.prepare("insert into threads (id, created_at, first_user_message) values (?, 1, ?)");
    for (let i = 0; i < 500; i++) add.run(`x${i}`, "x".repeat(2000));
    setTimeout(() => (writer.exec("rollback"), writer.close()), 400);
    const { records, problems } = await collect(home, {});
    assert.deepEqual([problems, records.rows.codex.length], [[], 3]);
  });
  test("one damaged log costs only its own messages, and saying so names no folder", async () => {
    const log = join(home, "c1.jsonl.zst");
    const whole = readFileSync(log);
    writeFileSync(log, "not compressed");
    const { records, problems } = await collect(home, {});
    writeFileSync(log, whole);
    assert.deepEqual(problems, ["1 of Codex's sessions couldn't be read, so they or your messages to them may be missing"]);
    assert.equal(records.rows.codex.length, 3);
  });
});
