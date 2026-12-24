// Where everything goes. The same map always gets the same layout, on any machine.
import { forceCollide, forceLink, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import type { SwarmMap } from "./format.ts";

export type Layout = { x: number[]; y: number[] };
type Circle = SimulationNodeDatum & { center: number; r: number; project: number; n: number; x: number; y: number };

/** The center of each agent's swarm. Works in one pass because parents come first. */
export function centers(map: SwarmMap): number[] {
  const out: number[] = [];
  map.agents.parent.forEach((parent, i) => out.push(parent < 0 ? i : out[parent]!));
  return out;
}

/** How big each agent's dot is. Agents that started more agents are bigger. */
export function dotSizes(map: SwarmMap): number[] {
  const started = map.agents.parent.map(() => 0);
  for (const parent of map.agents.parent) if (parent >= 0) started[parent]!++;
  return started.map((n) => 1.5 + Math.min(9, Math.sqrt(n) * 0.95));
}

const SPACING = 4.6;
const GOLDEN_ANGLE = 2.39996;
const spiral = (inner: number, k: number) => Math.sqrt((inner + 1.6) ** 2 + ((k * SPACING ** 2) / Math.PI) * 1.45);

export function layOut(map: SwarmMap): Layout {
  const { parent, project } = map.agents;
  const center = centers(map);
  const size = dotSizes(map);

  // Each swarm is a disc: its center, then everything below it in a spiral, nearest first.
  const depth: number[] = [];
  parent.forEach((p, i) => depth.push(p < 0 ? 0 : depth[p]! + 1));
  const members = new Map<number, number[]>();
  center.forEach((c, i) => (members.get(c) ?? members.set(c, []).get(c)!).push(i));
  const dx = parent.map(() => 0);
  const dy = parent.map(() => 0);
  const swarms: Circle[] = [];
  for (const [c, list] of members) {
    list.sort((a, b) => depth[a]! - depth[b]! || parent[a]! - parent[b]! || a - b);
    list.forEach((member, k) => {
      if (k === 0) return;
      const distance = spiral(size[c]!, k);
      dx[member] = distance * Math.cos(k * GOLDEN_ANGLE);
      dy[member] = distance * Math.sin(k * GOLDEN_ANGLE);
    });
    swarms.push({ center: c, n: list.length, project: project[c]!, r: list.length > 1 ? spiral(size[c]!, list.length) + 2 : 2.1, x: 0, y: 0 });
  }

  // Projects settle first, the biggest in the middle. Then swarms settle around their project.
  const isTeam = Boolean(map.whole?.team);
  const perProject = new Map<number, { agents: number; area: number }>();
  for (const s of swarms) {
    const was = perProject.get(s.project) ?? { agents: 0, area: 0 };
    perProject.set(s.project, { agents: was.agents + s.n, area: was.area + (isTeam ? Math.max(s.r ** 2, (s.r + 0.7) ** 2 * 0.95) : s.r ** 2) });
  }
  const homes = [...perProject].sort((a, b) => b[1].agents - a[1].agents || a[0] - b[0]).map(([p, { area }], i) => {
    const out = i ? 150 + 88 * Math.sqrt(i) : 0;
    return { p, r: Math.sqrt(area * 1.42), x: Math.cos(i * 2.4) * out, y: Math.sin(i * 2.4) * out };
  });
  // A team's circles stand apart, so that each can be told from its neighbors.
  const apart = isTeam ? 13 : 3;
  forceSimulation(homes)
    .force("collide", forceCollide<(typeof homes)[number]>((h) => h.r + apart).iterations(4))
    .force("x", forceX(0).strength(0.06))
    .force("y", forceY(0).strength(0.075))
    .stop()
    .tick(500);
  const home = new Map(homes.map((h) => [h.p, h]));

  swarms.sort((a, b) => b.n - a.n || a.center - b.center);
  if (swarms.length > CROWD) pack(swarms, home);
  else settle(swarms, home, pulled(swarms, center, map.links), isTeam ? 0.14 : 0.05);

  const round = (n: number) => Math.round(n * 10) / 10;
  const swarmOf = new Map(swarms.map((s) => [s.center, s]));
  return {
    x: center.map((c, i) => round(swarmOf.get(c)!.x + dx[i]!)),
    y: center.map((c, i) => round(swarmOf.get(c)!.y + dy[i]!)),
  };
}

type Home = { r: number; x: number; y: number };
type Pull = { source: number | Circle; target: number | Circle };

/** Swarms that messaged each other sit close together, if they share a project. */
function pulled(swarms: Circle[], center: number[], links: SwarmMap["links"]): Pull[] {
  const at = new Map(swarms.map((s, i) => [s.center, i]));
  const pulls = new Map<string, Pull>();
  for (const [from, to] of links) {
    const [a, b] = [at.get(center[from]!)!, at.get(center[to]!)!].sort((m, n) => m - n) as [number, number];
    if (a !== b && swarms[a]!.project === swarms[b]!.project) pulls.set(`${a}_${b}`, { source: a, target: b });
  }
  return [...pulls.values()];
}

/** Scatters swarms around their project, then lets them push each other into place. */
function settle(swarms: Circle[], home: Map<number, Home>, pulls: Pull[], strength: number): void {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const s of swarms) {
    const h = home.get(s.project)!;
    const angle = random() * 2 * Math.PI;
    const distance = Math.sqrt(random()) * h.r * (s.n > 20 ? 0.6 : 1);
    s.x = h.x + distance * Math.cos(angle);
    s.y = h.y + distance * Math.sin(angle);
  }
  forceSimulation(swarms)
    .alphaDecay(1 - 0.001 ** (1 / 400))
    .force("collide", forceCollide<Circle>((s) => s.r + 0.7).iterations(3))
    .force("x", forceX<Circle>((s) => home.get(s.project)!.x).strength(strength))
    .force("y", forceY<Circle>((s) => home.get(s.project)!.y).strength(strength))
    .force("link", forceLink<Circle, Pull>(pulls).strength(0.02).distance((l) => (l.source as Circle).r + (l.target as Circle).r + 6))
    .stop()
    .tick(400);
}

/**
 * Above this many swarms, settling would take minutes and still leave a pile in the middle.
 * They go in a spiral instead, the biggest first, and only nudge their neighbors apart.
 */
const CROWD = 8000;
function pack(swarms: Circle[], home: Map<number, Home>): void {
  const placed = new Map<number, { k: number; area: number }>();
  for (const s of swarms) {
    const h = home.get(s.project)!;
    const p = placed.get(s.project) ?? { k: 0, area: 0 };
    placed.set(s.project, p);
    p.area += (s.r + 0.7) ** 2 * 1.25;
    const distance = Math.sqrt(p.area);
    s.x = h.x + distance * Math.cos(p.k * GOLDEN_ANGLE);
    s.y = h.y + distance * Math.sin(p.k * GOLDEN_ANGLE);
    p.k++;
  }
  forceSimulation(swarms)
    .force("collide", forceCollide<Circle>((s) => s.r + 0.7))
    .stop()
    .tick(Math.ceil((CROWD * 25) / swarms.length));
}
