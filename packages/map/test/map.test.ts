import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { computerNames, DARK, facts, headline, highlights, InvalidMap, layOut, lead, LIGHT, LIMITS, nameProblem, parseMap, plural, spoke, type SwarmMap } from "../src/index.ts";
import { alone, sample } from "./sample.ts";

describe("a map from a stranger", () => {
  test("passes if the command could have made it, and keeps nothing extra", () => {
    const extra = { ...sample(), note: "hello", agents: { ...sample().agents, titles: ["secret"] } };
    assert.deepEqual(parseMap(JSON.parse(JSON.stringify(extra))), sample());
  });

  const agents = (over: Partial<SwarmMap["agents"]>) => ({ ...sample(), agents: { ...sample().agents, ...over } });
  const bad: [string, unknown][] = [
    ["nothing", null],
    ["a list", []],
    ["another version", { ...sample(), v: 2 }],
    ["a name with a link in it", { ...sample(), name: "example.com/x" }],
    ["a start that isn't a Monday", { ...sample(), start: "2026-10-06" }],
    ["a start that isn't a day", { ...sample(), start: "2026-02-31" }],
    ["more weeks than the limit", { ...sample(), weeks: LIMITS.weeks + 1 }],
    ["missing weeks past the end", { ...sample(), partialBefore: 3 }],
    ["an unknown computer", { ...sample(), computers: ["mac", "my-laptop"] }],
    ["no agents", { ...sample(), agents: Object.fromEntries(Object.keys(sample().agents).map((k) => [k, []])), grouped: [], links: [] }],
    ["columns of different lengths", agents({ week: [0] })],
    ["text where a number goes", agents({ project: [0, 0, 0, 0, 0, "acme" as unknown as number] })],
    ["part of an agent", agents({ messages: [0.5, 0, 0, 0, 0, 0] })],
    ["agents that started each other", agents({ parent: [1, 0, 0, 2, -1, -1] })],
    ["an agent that started itself", agents({ parent: [0, 0, 0, 2, -1, -1] })],
    ["a swarm in two projects", agents({ project: [0, 1, 0, 0, 0, 1] })],
    ["more projects than the limit", agents({ project: [0, 0, 0, 0, 0, LIMITS.projects] })],
    ["a group around an agent that something started", { ...sample(), grouped: [1] }],
    ["a link to nobody", { ...sample(), links: [[0, 6, 1]] }],
    ["a link with more to it", { ...sample(), links: [[0, 4, 1, 9]] }],
  ];
  for (const [what, map] of bad) test(`is refused with ${what}`, () => assert.throws(() => parseMap(map), InvalidMap));
});

test("a name can be a name in any language, but not a link or a sentence of symbols", () => {
  for (const good of ["", "Sam", "Sam O’Neil", "Dr. Ada Lovelace", "@sam_dev", "Zoë", "山田太郎", "Smith & Co.", "नमिता"]) assert.equal(nameProblem(good), null, good);
  for (const bad of ["evil.com", "https://x", "a/b", "a:b", "<b>", " Sam", "Sam ", "a\nb", "\u202eSam", "x".repeat(33), "$$$"]) assert.notEqual(nameProblem(bad), null, bad);
});

describe("the layout", () => {
  const overlaps = (map: SwarmMap) => {
    const { x, y } = layOut(map);
    const near = new Map<string, number[]>();
    x.forEach((_, i) => {
      const key = `${Math.floor(x[i]! / 5)}_${Math.floor(y[i]! / 5)}`;
      near.set(key, [...(near.get(key) ?? []), i]);
    });
    let n = 0;
    for (const group of near.values()) for (const i of group) for (const j of group) if (i < j && Math.hypot(x[i]! - x[j]!, y[i]! - y[j]!) < 2) n++;
    return n;
  };
  test("is the same every time, and places every agent", () => {
    const [a, b] = [layOut(sample()), layOut(sample())];
    assert.deepEqual(a, b);
    assert.equal(a.x.length, 6);
    assert.ok([...a.x, ...a.y].every(Number.isFinite));
  });
  test("keeps an agent near the one that started it", () => {
    const { x, y } = layOut(sample());
    assert.ok(Math.hypot(x[1]! - x[0]!, y[1]! - y[0]!) < Math.hypot(x[5]! - x[0]!, y[5]! - y[0]!));
  });
  // Publishing is open to anyone, so no valid map may keep the site busy for long.
  test("stays quick for the biggest map there can be", { timeout: 60_000 }, () => {
    assert.equal(overlaps(alone(LIMITS.agents)), 0);
    assert.equal(layOut(alone(LIMITS.agents, LIMITS.projects)).x.length, LIMITS.agents);
  });
});

test("the words about a map", () => {
  const map = sample();
  assert.equal(headline(map), "One Sam, 6 agents");
  const said = (agents: number, messaged: number) => spoke({ ...facts(map), agents, messaged });
  assert.deepEqual([said(100, 10), said(1000, 1), said(3, 3), said(100, 95), said(5, 0), said(1, 1)], ["never spoke to 90% of them", "never spoke to 99% of them", "spoke to every one of them", "", "", ""]);
  // A center that only holds an automation's separate runs isn't the biggest swarm.
  const [label, biggest] = highlights({ ...map, grouped: [] })[0]!;
  assert.deepEqual([label, highlights(map).some(([l]) => l === "Busiest week"), biggest], ["Biggest swarm", true, plural(Math.max(...facts(map).swarmSizes.values()), "agent")]);
  const largest = [...facts(map).swarmSizes].sort((a, b) => b[1] - a[1])[0]![0];
  assert.ok(!highlights({ ...map, grouped: [largest] }).some(([, value]) => value === biggest));
  assert.equal(headline({ ...alone(1), name: "" }), "1 agent");
  assert.equal(lead(map), "Every coding agent still on record from 3 weeks on two computers: 1 swarm, and 2 agents that worked alone. A swarm is an agent and everything it started. Much of what ran before October 12 is missing.");
  assert.deepEqual(computerNames({ ...map, computers: ["mac", "windows", "mac"] }), ["Mac 1", "Windows PC", "Mac 2"]);
  const f = facts(map);
  assert.deepEqual([f.messages, f.messaged, f.byModel, [...f.swarmSizes]], [5, 2, [2, 2, 1, 1], [[0, 4], [4, 1], [5, 1]]]);
});

// Pictures take their colors from paint.ts, and pages from the stylesheet.
test("pages and pictures use the same colors", () => {
  const css = readFileSync(new URL("../src/viewer.css", import.meta.url), "utf8");
  const names = { bg: "bg", ink: "ink", dim: "dim", line: "line", person: "person", link: "link" } as const;
  for (const [variable, key] of Object.entries(names)) assert.ok(css.includes(`--${variable}: light-dark(${LIGHT[key]}, ${DARK[key]})`), variable);
  ["claude", "codex", "gemini", "other"].forEach((model, m) => assert.ok(css.includes(`--${model}: light-dark(${LIGHT.models[m]}, ${DARK.models[m]})`), model));
});
