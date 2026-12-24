import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { parseMap } from "@swarms/map";
import { busy, sample } from "../../map/test/sample.ts";
import { team, TeamProblem } from "../src/team.ts";

const root = mkdtempSync(join(tmpdir(), "swarms-team-"));
after(() => rmSync(root, { recursive: true, force: true }));
let made = 0;
function folder(files: Record<string, string | Buffer | object>): string {
  const path = join(root, String(made++));
  mkdirSync(path);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(path, name), typeof content === "string" || Buffer.isBuffer(content) ? content : JSON.stringify(content));
  return path;
}
const [ada, sam] = [busy(300, { seed: 2, name: "Ada" }), sample()];
const people = (path: string | string[]) => team([path].flat(), "").map.whole!.team!.people;

test("a folder of people's files makes one map, which names none of them", () => {
  const { map, notes } = team([folder({ "ada.json": ada, "sam.json": sam, "notes.txt": "hello" })], "Acme");
  assert.deepEqual([map.name, map.whole!.agents, map.whole!.team!.people, notes], ["Acme", 306, 2, []]);
  assert.ok(!/ada|sam/i.test(JSON.stringify(map)));
  assert.deepEqual(parseMap(map), map);
});

test("files can be named one by one, and more than once", () => {
  const path = folder({ "ada.json": ada, "sam.json": sam });
  assert.equal(people([join(path, "ada.json"), join(path, "sam.json"), path]), 2);
});

test("files that Windows PowerShell saved can be read", () => {
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`${JSON.stringify(ada)}\r\n`, "utf16le")]);
  assert.equal(people(folder({ "ada.json": utf16, "sam.json": `\uFEFF${JSON.stringify(sam)}` })), 2);
});

test("someone's file saved twice counts once, and an empty one not at all", () => {
  const { map, notes } = team([folder({ "ada (1).json": { ...ada, name: "A" }, "ada.json": ada, "sam.json": sam, "zed.json": "" })], "");
  assert.equal(map.whole!.team!.people, 2);
  assert.deepEqual(notes.map((s) => /empty|the same as/.exec(s)![0]), ["the same as", "empty"]);
});

test("people whose few agents look the same are still different people", () => {
  const { map, notes } = team([folder({ "a.json": sam, "b.json": { ...sam, name: "B" }, "c.json": sam })], "");
  assert.deepEqual([map.whole!.team!.people, map.whole!.agents, notes.length], [3, 18, 1]);
  assert.match(notes[0]!, /^2 small files had the same agents as another/);
});

test("a file from a computer whose clock was wrong is named", () => {
  assert.throws(() => team([folder({ "ada.json": ada, "old.json": { ...sam, start: "2010-01-04" }, "sam.json": sam })], ""), /old\.json covers 2010-01-04 to 2010-01-24/);
});

test("someone with more agents than the site takes from one person can be in a team", () => {
  const big = busy(120_000, { seed: 6, projects: 3000 });
  const { map } = team([folder({ "big.json": big, "sam.json": sam })], "");
  assert.equal(map.whole!.agents, 120_006);
  assert.deepEqual(parseMap(map), map);
});

const bad: [string, () => string, RegExp][] = [
  ["only one person", () => folder({ "ada.json": ada }), /at least two people's files, and only .*ada\.json can be used/],
  ["a folder with no files", () => folder({ "a.txt": "" }), /no \.json files/],
  ["something that isn't there", () => join(root, "nowhere"), /can't be read \(ENOENT\)/],
  ["a file that was cut short", () => folder({ "ada.json": JSON.stringify(ada).slice(0, 99), "sam.json": sam }), /ada\.json isn't one person's map, or was cut short/],
  ["a file of something else", () => folder({ "ada.json": { hello: 1 }, "sam.json": sam }), /ada\.json isn't one person's map/],
  ["an export", () => folder({ "ada.json": { v: 1, rows: {} }, "sam.json": sam }), /is an export, which has project names/],
  ["a team's map", () => folder({ "all.json": team([folder({ "ada.json": ada, "sam.json": sam })], "").map, "sam.json": sam }), /already a team's map/],
];
for (const [what, path, why] of bad) test(`${what} is refused, with what to do`, () => assert.throws(() => team([path()], ""), (e) => e instanceof TeamProblem && why.test(e.message)));
