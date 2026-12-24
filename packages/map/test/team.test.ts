import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { facts, InvalidMap, parseTeam, Team, type SwarmMap, type TeamMap } from "../src/index.ts";
import { alone, sample } from "./sample.ts";

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const team = (...maps: SwarmMap[]) => {
  const all = new Team();
  for (const map of maps) all.add(map);
  return all.map("Team");
};
/** One person with swarms of these sizes, each sent a message. */
const swarms = (...sizes: number[]): SwarmMap => {
  const map = alone(sum(sizes));
  let at = 0;
  for (const size of sizes) {
    map.agents.messages[at] = 1;
    for (let i = 1; i < size; i++) map.agents.parent[at + i] = at;
    at += size;
  }
  return map;
};

describe("a team's map", () => {
  const maps = [sample(), swarms(3000, 40, ...Array.from({ length: 900 }, (_, i) => 1 + (i % 7))), alone(5000), { ...sample(), start: "2026-09-07" }];
  const map = team(...maps);
  test("keeps every total exactly", () => {
    const each = maps.map((m) => facts(m));
    assert.equal(sum(map.groups.agents), sum(each.map((f) => f.agents)));
    assert.equal(sum(map.groups.messages), sum(each.map((f) => f.messages)));
    assert.equal(sum(map.groups.messaged), sum(each.map((f) => f.messaged)));
    assert.equal(sum(map.groups.swarms), sum(each.map((f) => f.swarmSizes.size)));
    assert.deepEqual(map.bands[0]!.swarms, sum(each.map((f) => f.alone)));
    assert.deepEqual([0, 1, 2, 3].map((m) => sum(map.weekly.map((w) => w[m]!))), [0, 1, 2, 3].map((m) => sum(each.map((f) => f.byModel[m]!))));
  });
  test("is one the site accepts, and says nothing about who anyone is", () => {
    assert.deepEqual(parseTeam(JSON.parse(JSON.stringify(map))), map);
    assert.ok(!JSON.stringify(map).includes("Sam"));
    assert.deepEqual([map.people, map.incomplete, map.biggest], [4, 2, 3000]);
  });
  test("lines everyone's weeks up", () => {
    assert.deepEqual([map.start, map.weekly.length], ["2026-09-07", 7]);
    assert.equal(sum(map.weekly[0]!), 2);
  });
  test("gives a big swarm its own group, and puts small ones together", () => {
    const at = map.groups.agents.indexOf(3000);
    assert.equal(map.groups.swarms[at], 1);
    assert.ok(map.groups.agents.length < 2000, String(map.groups.agents.length));
    // Someone with a handful of agents is one group.
    assert.equal(map.groups.person.filter((p) => p === 3).length, 1);
  });
  test("is the same whatever order people are added in", () => {
    const [a, b] = [alone(50), swarms(30, 20, 10)];
    assert.deepEqual(team(a, b), team(b, a));
  });

  const bad: [string, Partial<TeamMap> | { groups: object }][] = [
    ["totals that don't agree", { weekly: map.weekly.slice(1) }],
    ["a person without a group", { people: 5 }],
    ["groups out of order", { groups: { ...map.groups, person: map.groups.person.toReversed() } }],
    ["more messaged than there are", { groups: { ...map.groups, messaged: map.groups.agents.map((n) => n + 1) } }],
    ["a name with a link in it", { name: "example.com/x" }],
    ["a link to nobody", { links: [[0, map.groups.agents.length, 1]] }],
  ];
  for (const [what, over] of bad) test(`is refused with ${what}`, () => assert.throws(() => parseTeam({ ...map, ...over }), InvalidMap));
});
