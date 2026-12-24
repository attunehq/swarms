import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { centers, combine, DARK, DOTS, facts, headline, InvalidMap, layOut, lead, legend, LIMITS, parseMap, post, scene, thin, who, type SwarmMap } from "../src/index.ts";
import { alone, busy, sample } from "./sample.ts";

const together = (maps: SwarmMap[], name = "") => combine(maps.length, (i) => maps[i]!, name);
const add = (maps: SwarmMap[], of: (f: ReturnType<typeof facts>) => number) => maps.reduce((n, map) => n + of(facts(map)), 0);
/** Swarms of each size, for comparing the shape of a sample to what it was taken from. */
const spread = (f: ReturnType<typeof facts>) => {
  const [alone, few, some, ...many] = f.bands.map((b) => b.agents.reduce((a, c) => a + c) / f.agents);
  // The very biggest are drawn with fewer dots, so they can land a band lower.
  return [alone!, few!, some!, many.reduce((a, b) => a + b)];
};

describe("a small team", () => {
  const maps = [busy(400, { seed: 3, name: "Ada" }), sample(), busy(90, { seed: 5, start: "2026-09-07", weeks: 3 })];
  const map = together(maps, "Acme");

  test("shows every agent, in a circle for each person", () => {
    assert.equal(map.whole!.each, 1);
    assert.equal(map.agents.parent.length, 496);
    assert.deepEqual(map.whole!.team!.circles, [400, 90, 6].map((n) => ({ people: 1, messages: facts(maps.find((m) => m.agents.parent.length === n)!).messages })));
    assert.deepEqual([0, 1, 2].map((c) => map.agents.project.filter((p) => p === c).length), [400, 90, 6]);
  });
  test("has the same totals as its people, in the right weeks", () => {
    const f = facts(map);
    for (const key of ["agents", "swarms", "alone", "messages", "messaged", "computers"] as const) assert.equal(f[key], add(maps, (m) => m[key]), key);
    assert.deepEqual([map.start, map.weeks], ["2026-09-07", 14]);
    // One person started four weeks before the others, for three weeks.
    assert.deepEqual(facts(map).weekly.slice(0, 5).map((w) => w.some((n) => n > 0)), [true, true, true, false, true]);
    // What is drawn agrees with the totals when every agent has a dot.
    const { whole: _, ...drawn } = map;
    assert.deepEqual({ ...facts(drawn), computers: f.computers }, f);
  });
  test("names nobody but the team", () => {
    assert.ok(!JSON.stringify(map).includes("Ada") && !JSON.stringify(map).includes("Sam"));
    assert.equal(who(map), "Acme: 3 people");
    assert.equal(headline(map), "Acme: 3 people, 496 agents");
    assert.match(post(map), /^We’ve run 496 coding agents and never spoke to \d\d% of them\. Here they are on one map\.$/);
    assert.match(lead(map), / Each circle stands for 1 person\. Many sessions from before October 12 are missing\. 1 of the 3 people had older sessions that had already been deleted\.$/);
  });
  test("is one the site takes, unchanged", () => assert.deepEqual(parseMap(JSON.parse(JSON.stringify(map))), map));
  test("sends each person's messages out of their own tooth", () => {
    const { teeth, starts } = scene(map, layOut(map));
    assert.equal(teeth.length, 3);
    assert.ok(teeth[0]![0] === 0 && Math.abs(teeth[2]![1] - 1) < 1e-9);
    teeth.slice(1).forEach(([from], i) => assert.ok(from > teeth[i]![1]));
    const toothOf = new Map<number, Set<number>>();
    map.agents.messages.forEach((n, i) => {
      if (n === 0) return assert.equal(starts[i], undefined);
      const tooth = teeth.findIndex(([from, to]) => starts[i]! >= from && starts[i]! <= to);
      (toothOf.get(map.agents.project[i]!) ?? toothOf.set(map.agents.project[i]!, new Set()).get(map.agents.project[i]!)!).add(tooth);
    });
    assert.deepEqual([...toothOf.values()].map((t) => t.size), [1, 1, 1]);
    assert.equal(new Set([...toothOf.values()].flatMap((t) => [...t])).size, 3);
  });
});

describe("a company", () => {
  const maps = Array.from({ length: 300 }, (_, i) => busy(300 + ((i * 37) % 900), { seed: i + 1 }));
  const map = together(maps);
  test("has exact totals over a fair sample", () => {
    assert.equal(facts(map).agents, add(maps, (f) => f.agents));
    assert.equal(facts(map).messages, add(maps, (f) => f.messages));
    assert.ok(map.agents.parent.length > 12_000 && map.agents.parent.length <= DOTS * 1.1, `${map.agents.parent.length} dots`);
    const { whole: _, ...sampled } = map;
    const [drawn, real] = [spread(facts(sampled)), spread(facts(map))];
    drawn.forEach((share, b) => assert.ok(Math.abs(share - real[b]!) < 0.04, `band ${b}: ${share} drawn, ${real[b]} real`));
  });
  test("shares 60 circles, and says so", () => {
    assert.equal(map.whole!.team!.circles.length, 60);
    assert.deepEqual(legend(map), [["Each dot", `~${map.whole!.each} agents`], ["Each circle", "3 to 12 people"]]);
    assert.equal(who(map), "300 people");
  });
  test("is one the site takes, unchanged", () => assert.deepEqual(parseMap(JSON.parse(JSON.stringify(map))), map));
  test("is the same every time", () => assert.deepEqual(together(maps), map));
});

test("a lopsided team keeps a circle for everyone, and a line to everyone who opened agents", () => {
  // Everyone else only messaged agents they opened themselves, in some of their swarms.
  const some = (map: SwarmMap) => ({ ...map, agents: { ...map.agents, messages: map.agents.parent.map((p, i) => (p < 0 && i > 0 ? 2 : 0)) } });
  const maps = [busy(200_000), ...Array.from({ length: 59 }, (_, i) => some(busy(3 + (i % 9), { seed: i + 2 })))];
  const map = together(maps);
  assert.equal(map.whole!.team!.circles.length, 60);
  map.whole!.team!.circles.forEach(({ messages }, c) => {
    const dots = map.agents.project.flatMap((p, i) => (p === c ? [i] : []));
    assert.ok(dots.length > 0);
    assert.equal(dots.some((i) => map.agents.messages[i]! > 0), messages > 0, `circle ${c}`);
  });
  assert.deepEqual(parseMap(map), map);
});

test("weeks count as missing when they are for a good part of the team", () => {
  const [long, short] = [busy(200, { seed: 2, weeks: 30, start: "2026-05-04" }), { ...busy(200, { seed: 3, weeks: 5, start: "2026-10-26" }), partialBefore: 1 }];
  assert.equal(together([long, ...Array.from({ length: 7 }, () => short)]).partialBefore, 26);
  assert.equal(together([short, ...Array.from({ length: 7 }, () => long)]).partialBefore, 0);
});

test("a team's circles never touch, even when its agents worked alone", { timeout: 60_000 }, () => {
  const map = together(Array.from({ length: 8 }, (_, i) => alone(1250 + i)));
  const { x, y } = layOut(map);
  const circles = map.whole!.team!.circles.map((_, c) => {
    const dots = map.agents.project.flatMap((p, i) => (p === c ? [i] : []));
    const [cx, cy] = [x, y].map((at) => dots.reduce((n, i) => n + at[i]!, 0) / dots.length) as [number, number];
    return { cx, cy, r: Math.max(...dots.map((i) => Math.hypot(x[i]! - cx, y[i]! - cy))) };
  });
  circles.forEach((a, i) => circles.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.cx - b.cx, a.cy - b.cy) > a.r + b.r)));
});

describe("one person with too many agents", () => {
  const all = busy(200_000, { name: "Sam", projects: 40 });
  const { map, from } = thin(all);
  test("gets a sample with exact totals", () => {
    const { bands, weekly, agents, messages, messaged, biggest } = facts(all);
    assert.deepEqual([facts(map).bands, facts(map).weekly, facts(map).agents, facts(map).messages, facts(map).messaged, facts(map).biggest], [bands, weekly, agents, messages, messaged, biggest]);
    assert.equal(map.whole!.each, 10);
    assert.equal(map.whole!.team, undefined);
    assert.ok(Math.abs(map.agents.parent.length - 20_000) < 2000);
    assert.equal(headline(map), "One Sam, 200,000 agents");
  });
  test("knows which agent each dot is", () => {
    assert.equal(from.length, map.agents.parent.length);
    from.forEach((agent, dot) => {
      for (const key of ["model", "project", "week", "messages", "computer"] as const) assert.equal(map.agents[key][dot], all.agents[key][agent]);
    });
    const center = centers(all);
    centers(map).forEach((c, dot) => assert.equal(center[from[dot]!], from[c]));
  });
  test("is one the site takes, unchanged", () => assert.deepEqual(parseMap(JSON.parse(JSON.stringify(map))), map));
  test("is left alone below the limit", () => {
    const few = busy(2000);
    assert.equal(thin(few).map, few);
  });
});

test("one swarm of a million is still drawn as one swarm", () => {
  const n = 1_000_000;
  const fill = (of: (i: number) => number) => Array.from({ length: n }, (_, i) => of(i));
  const { map } = thin({ ...sample(), partialBefore: 0, agents: { parent: fill((i) => (i ? 0 : -1)), computer: fill(() => 0), model: fill(() => 0), project: fill(() => 0), week: fill(() => 0), messages: fill(() => 0) }, grouped: [], links: [] });
  assert.deepEqual([map.agents.parent.length, map.agents.parent.filter((p) => p < 0).length, facts(map).biggest], [n / map.whole!.each, 1, n]);
});

describe("a combined map from a stranger", () => {
  const good = together([busy(50), sample()]);
  const whole = (over: object) => ({ ...good, whole: { ...good.whole, ...over } });
  const team = (over: object) => whole({ team: { ...good.whole!.team, ...over } });
  const bad: [string, unknown][] = [
    ["fewer agents than dots", whole({ agents: 3 })],
    ["totals that don't agree", whole({ agents: 57 })],
    ["more messaged than there are", whole({ messaged: 57 })],
    ["a dot that passes for a billion agents", whole({ each: 1e9, agents: 56e9 })],
    ["totals that don't fit the dots", whole({ each: 10 })],
    ["more swarms than their agents could make", whole({ bands: good.whole!.bands.map((b) => ({ ...b, swarms: b.swarms * 100 })) })],
    ["no weeks", whole({ weekly: [] })],
    ["text for a total", whole({ biggest: "many" })],
    ["circles that don't add up", team({ people: 3 })],
    ["an agent in no circle", team({ people: 1, circles: [{ people: 1, messages: good.whole!.messages }] })],
    ["more circles than the limit", team({ circles: Array.from({ length: LIMITS.projects + 1 }, () => ({ people: 1, messages: 0 })) })],
  ];
  for (const [what, map] of bad) test(`is refused with ${what}`, () => assert.throws(() => parseMap(map), InvalidMap));
  test("keeps nothing extra", () => assert.deepEqual(parseMap(team({ names: ["Ada"] })), good));
});
