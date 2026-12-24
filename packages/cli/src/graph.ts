// Turns a count into the map that gets drawn and, if you publish, uploaded. Names stay behind
// in a separate object that only the page on your own computer sees.
import { DAY, LIMITS, MODELS, type SwarmMap } from "@swarms/map";
import { day } from "./collect/shared.ts";
import type { Agent, Count } from "./count.ts";

/** First and last day, both included, like 2026-10-01. */
export type Range = { from: string; to: string };
/** What the map leaves out. Keys of `titles` are centers. */
export type Names = { projects: string[]; titles: Record<number, string> };

/** Days since 1970 of a day like 2026-10-01, and the Monday on or before it. */
const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY;
const monday = (d: string) => dayNumber(d) - ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7);

/**
 * The agents that started in a range. A swarm that began earlier keeps the part that is in
 * range: each agent hangs from its nearest ancestor that is, or from the swarm's earliest one.
 */
export function within(count: Count, range: Range): Agent[] {
  const kept = new Map([...count.agents].filter(([, a]) => day(a.t) >= range.from && day(a.t) <= range.to));
  const lead = new Map<string, Agent>();
  for (const a of kept.values()) {
    const was = lead.get(a.center);
    if (!kept.has(a.center) && (!was || a.t < was.t || (a.t === was.t && a.id < was.id))) lead.set(a.center, a);
  }
  return [...kept.values()].map((a) => {
    const middle = lead.get(a.center);
    if (!middle) {
      let parent = a.parent;
      while (parent && !kept.has(parent)) parent = count.agents.get(parent)!.parent;
      return { ...a, parent };
    }
    // The one that leads speaks for the whole swarm, so it carries the swarm's own title.
    const whole = count.agents.get(a.center)!;
    if (middle === a) return { ...a, parent: null, center: a.id, title: whole.title, grouped: whole.grouped };
    let parent = a.parent;
    while (parent && !kept.has(parent)) parent = count.agents.get(parent)!.parent;
    return { ...a, parent: parent ?? middle.id, center: middle.id };
  });
}

export function toMap(count: Count, range: Range, name: string): { map: SwarmMap; names: Names } {
  const agents = within(count, range);
  if (agents.length === 0) throw new Error(`no agents started from ${range.from} to ${range.to}`);
  const tally = <K>(keys: K[]) => {
    const n = new Map<K, number>();
    for (const key of keys) n.set(key, (n.get(key) ?? 0) + 1);
    return n;
  };

  // Projects and computers are numbered by size, and agents by swarm, so that no number says
  // anything about names or the order things happened in.
  const perProject = tally(agents.map((a) => a.project));
  const projects = [...perProject.keys()].sort((a, b) => perProject.get(b)! - perProject.get(a)! || ((a ?? "") < (b ?? "") ? -1 : 1));
  // More projects than a map can hold share the last number.
  const projectAt = new Map(projects.map((p, i) => [p, Math.min(i, LIMITS.projects - 1)]));
  const perComputer = tally(agents.map((a) => a.computer));
  const computers = [...perComputer.keys()].sort((a, b) => perComputer.get(b)! - perComputer.get(a)! || a - b);
  const computerAt = new Map(computers.map((c, i) => [c, i]));

  const start = monday(day(least(agents, (a) => a.t)));
  const week = (a: Agent) => Math.floor((dayNumber(day(a.t)) - start) / 7);
  const perSwarm = tally(agents.map((a) => a.center));
  const children = Map.groupBy(agents.filter((a) => a.parent), (a) => a.parent!);
  const order = agents
    .filter((a) => !a.parent)
    .sort((a, b) => perSwarm.get(b.id)! - perSwarm.get(a.id)! || projectAt.get(a.project)! - projectAt.get(b.project)! || MODELS.indexOf(a.model) - MODELS.indexOf(b.model) || (a.id < b.id ? -1 : 1));
  for (let i = 0; i < order.length; i++) {
    const below = children.get(order[i]!.id);
    below?.sort((a, b) => MODELS.indexOf(a.model) - MODELS.indexOf(b.model) || week(a) - week(b) || (a.id < b.id ? -1 : 1));
    for (const a of below ?? []) order.push(a);
  }
  const at = new Map(order.map((a, i) => [a.id, i]));

  const messages = order.map(() => 0);
  const links = new Map<string, [number, number, number]>();
  for (const m of count.mail) {
    const to = at.get(m.to);
    if (to === undefined || m.day < range.from || m.day > range.to) continue;
    if (m.from === null) messages[to]! += m.n;
    const from = m.from === null ? undefined : at.get(m.from);
    if (from === undefined || order[from]!.center === order[to]!.center) continue;
    const link = links.get(`${from}_${to}`);
    if (link) link[2] += m.n;
    else links.set(`${from}_${to}`, [from, to, m.n]);
  }

  const weeks = 1 - least(order, (a) => -week(a));
  const map: SwarmMap = {
    v: 1,
    name,
    start: new Date(start * DAY).toISOString().slice(0, 10),
    weeks,
    partialBefore: partialBefore(order, computers[0]!, week),
    computers: computers.map((c) => count.computers[c]!),
    agents: {
      parent: order.map((a) => (a.parent ? at.get(a.parent)! : -1)),
      computer: order.map((a) => computerAt.get(a.computer)!),
      model: order.map((a) => MODELS.indexOf(a.model)),
      project: order.map((a) => projectAt.get(a.project)!),
      week: order.map(week),
      messages,
    },
    grouped: order.flatMap((a, i) => (a.grouped && !a.parent ? [i] : [])),
    links: [...links.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
  };
  const titles = Object.fromEntries(order.flatMap((a, i) => (a.parent ? [] : [[i, a.title]])));
  return { map, names: { projects: projects.map((p) => p ?? "No project"), titles } };
}

const least = (agents: Agent[], of: (a: Agent) => number) => agents.reduce((min, a) => Math.min(min, of(a)), Infinity);

/**
 * Tools delete old sessions, so a map can seem to show someone barely starting. When the computer
 * with the most agents has records from later than another does, the weeks before are incomplete.
 */
function partialBefore(agents: Agent[], busiest: number, week: (a: Agent) => number): number {
  return least(agents.filter((a) => a.computer === busiest), week);
}
