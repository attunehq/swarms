// Draws more agents than there can be dots. The dots are a fair sample: of every so many swarms
// of about the same size, one is drawn at its real shape, so a map of millions of agents still
// looks like the swarms in it. The totals it carries count everyone.
import { BANDS, DAY, LIMITS, MODELS, type SwarmMap, type Whole } from "./format.ts";
import { centers } from "./layout.ts";
import { facts } from "./words.ts";

/** Up to this many agents get a dot each. With more than that, swarms stop looking like swarms. */
export const DOTS = 25_000;
/** With more people than this, some share a circle. */
const CIRCLES = 60;
const LINKS = 3000;
/** The fewest dots that still look like a swarm that has more. */
const RING = 6;

/** What one person's own file can hold, which is far more than the site takes. */
export const PERSON: typeof LIMITS = { ...LIMITS, agents: 10_000_000, links: 10_000_000, projects: 1_000_000, messages: 1e9 };

/** A round number of agents for each dot to stand for. */
function share(agents: number): number {
  if (agents <= DOTS) return 1;
  const exact = agents / (DOTS * 0.8);
  const scale = 10 ** Math.floor(Math.log10(exact));
  return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * scale >= exact && Number.isInteger(n * scale))! * scale;
}

/** Puts people in circles, the busiest first, so that circles hold about as many agents each. */
function circlesOf(agents: number[]): number[][] {
  const order = agents.map((_, i) => i).sort((a, b) => agents[b]! - agents[a]! || a - b);
  if (order.length <= CIRCLES) return order.map((i) => [i]);
  const circles: number[][] = [];
  let left = agents.reduce((a, b) => a + b, 0);
  for (let at = 0; at < order.length; ) {
    const target = left / (CIRCLES - circles.length);
    const circle: number[] = [];
    let held = 0;
    const last = circles.length === CIRCLES - 1;
    while (at < order.length && (last || held === 0 || held + agents[order[at]!]! / 2 <= target)) {
      held += agents[order[at]!]!;
      circle.push(order[at++]!);
    }
    left -= held;
    circles.push(circle);
  }
  return circles;
}

type Swarm = { person: number; center: number; members: number[] };
type Drawn = { map: SwarmMap; /** For each dot, whose agent it is and which one. */ from: [person: number, agent: number][] };

/** Combines everyone's maps. Each is read twice, one at a time, so they needn't all fit in memory. */
export function combine(people: number, read: (person: number) => SwarmMap, name: string): SwarmMap {
  return draw(people, read, name, true).map;
}

/** One person's map, thinned out if it has too many agents. `from` says which agent each dot is. */
export function thin(map: SwarmMap): { map: SwarmMap; from: number[] } {
  if (map.agents.parent.length <= DOTS) return { map, from: map.agents.parent.map((_, i) => i) };
  const { map: drawn, from } = draw(1, () => map, map.name, false);
  return { map: drawn, from: from.map(([, agent]) => agent) };
}

function draw(people: number, read: (person: number) => SwarmMap, name: string, isTeam: boolean): Drawn {
  // First the totals, which say how many agents a dot has to stand for.
  const none = () => MODELS.map(() => 0);
  const pour = (into: number[], from: number[]) => from.forEach((n, m) => (into[m]! += n));
  const whole: Whole = { each: 1, agents: 0, messages: 0, messaged: 0, computers: 0, biggest: 1, weekly: [], bands: BANDS.map(() => ({ swarms: 0, agents: none() })) };
  const each: { agents: number; messages: number }[] = [];
  const weekly = new Map<number, number[]>();
  const monday = (map: SwarmMap) => Date.parse(`${map.start}T00:00:00Z`) / DAY;
  /** Before this day, some of that person's sessions are missing. Only for people who have one. */
  const cutoffs: number[] = [];
  let linked = 0;
  for (let person = 0; person < people; person++) {
    const map = read(person);
    const f = facts(map);
    each.push({ agents: f.agents, messages: f.messages });
    for (const key of ["agents", "messages", "messaged", "computers"] as const) whole[key] += f[key];
    whole.biggest = Math.max(whole.biggest, f.biggest);
    f.bands.forEach((band, b) => {
      whole.bands[b]!.swarms += band.swarms;
      pour(whole.bands[b]!.agents, band.agents);
    });
    f.weekly.forEach((week, w) => {
      const at = monday(map) + w * 7;
      if (!weekly.has(at)) weekly.set(at, none());
      pour(weekly.get(at)!, week);
    });
    if (map.partialBefore > 0) cutoffs.push(monday(map) + map.partialBefore * 7);
    linked += map.links.length;
  }
  const mondays = [...weekly.keys()].sort((a, b) => a - b);
  const first = mondays[0]!;
  const weeks = (mondays.at(-1)! - first) / 7 + 1;
  whole.weekly = Array.from({ length: weeks }, (_, w) => weekly.get(first + w * 7) ?? none());
  whole.each = share(whole.agents);
  // A week is missing a lot when it is for a fifth of the people.
  const cutoff = cutoffs.sort((a, b) => b - a)[Math.ceil(people / 5) - 1];
  const partialBefore = cutoff === undefined ? 0 : Math.min(weeks - 1, (cutoff - first) / 7);
  const circles = circlesOf(each.map((e) => e.agents));
  if (isTeam) whole.team = { people, incomplete: cutoffs.length, circles: circles.map((c) => ({ people: c.length, messages: c.reduce((n, i) => n + each[i]!.messages, 0) })) };

  // Then the swarms, a circle at a time.
  const agents: SwarmMap["agents"] = { parent: [], computer: [], model: [], project: [], week: [], messages: [] };
  const [from, grouped, kinds]: [Drawn["from"], number[], SwarmMap["computers"]] = [[], [], []];
  const links = new Map<string, [number, number, number]>();
  circles.forEach((circle, c) => {
    const maps = new Map(circle.map((person) => [person, read(person)]));
    /** For each person's swarms, by center: the center that is drawn for it. */
    const stand = new Map(circle.map((person) => [person, new Map<number, number>()]));
    const add = ({ person, members }: Swarm, dots: number): number => {
      const map = maps.get(person)!;
      const { parent, computer, model, project, week, messages } = map.agents;
      const at = new Map<number, number>();
      members.forEach((i, k) => {
        // The center always, and an even pick of the rest.
        if (k > 0 && Math.floor((k * (dots - 1)) / (members.length - 1)) === Math.floor(((k - 1) * (dots - 1)) / (members.length - 1))) return;
        let above = parent[i]!;
        while (above >= 0 && !at.has(above)) above = parent[above]!;
        at.set(i, from.length);
        from.push([person, i]);
        const kind = map.computers[computer[i]!]!;
        if (isTeam && !kinds.includes(kind)) kinds.push(kind);
        agents.parent.push(above < 0 ? -1 : at.get(above)!);
        agents.computer.push(isTeam ? kinds.indexOf(kind) : computer[i]!);
        agents.model.push(model[i]!);
        agents.project.push(isTeam ? c : project[i]!);
        agents.week.push(week[i]! + (monday(map) - first) / 7);
        agents.messages.push(Math.min(messages[i]!, LIMITS.messages));
      });
      const center = at.get(members[0]!)!;
      if (map.grouped.includes(members[0]!)) grouped.push(center);
      return center;
    };

    const picks = [...sample(swarmsOf(maps), whole.each)];
    // Someone who sent messages has a tooth, so at least one of their dots should have a line to it.
    const sent = ({ person, members }: Swarm, k: number) => maps.get(person)!.agents.messages[members[k]!]! > 0;
    if (!picks.some(({ pick, dots }) => sent(pick, 0) || (dots === pick.members.length && pick.members.some((_, k) => sent(pick, k))))) {
      const swap = picks.findLast(({ swarms }) => swarms.some((s) => sent(s, 0)));
      if (swap) {
        swap.pick = swap.swarms.find((s) => sent(s, 0))!;
        swap.dots = Math.min(swap.dots, swap.pick.members.length);
      }
    }
    for (const { swarms, pick, dots } of picks) {
      const center = add(pick, dots);
      for (const swarm of swarms) stand.get(swarm.person)!.set(swarm.center, center);
    }
    for (const [person, map] of maps) {
      const center = centers(map);
      for (const [a, b, n] of map.links) {
        const [x, y] = [stand.get(person)!.get(center[a]!), stand.get(person)!.get(center[b]!)];
        if (x === undefined || y === undefined || x === y) continue;
        const link = links.get(`${x}_${y}`);
        if (link) link[2] += n;
        else links.set(`${x}_${y}`, [x, y, n]);
      }
    }
  });

  const strongest = [...links.values()].sort((a, b) => b[2] - a[2] || a[0] - b[0] || a[1] - b[1]).slice(0, Math.min(LINKS, Math.ceil(linked / whole.each)));
  return {
    from,
    map: {
      v: 1,
      name,
      start: new Date(first * DAY).toISOString().slice(0, 10),
      weeks,
      partialBefore,
      computers: isTeam ? kinds : read(0).computers,
      agents,
      grouped,
      links: strongest.map(([a, b, n]) => [a, b, Math.min(LIMITS.messages, Math.max(1, Math.round(n / whole.each)))]),
      whole,
    },
  };
}

/** The biggest first. Ones of a size are in order of whose, which project, and which model. */
function swarmsOf(maps: Map<number, SwarmMap>): Swarm[] {
  const all: Swarm[] = [];
  for (const [person, map] of maps) {
    const members = new Map<number, number[]>();
    centers(map).forEach((c, i) => (members.get(c) ?? members.set(c, []).get(c)!).push(i));
    for (const [center, list] of members) all.push({ person, center, members: list });
  }
  const rank = new Map([...maps.keys()].map((person, i) => [person, i]));
  const of = (s: Swarm, key: "project" | "model" | "messages") => maps.get(s.person)!.agents[key][s.center]!;
  return all.sort(
    (a, b) =>
      b.members.length - a.members.length || rank.get(a.person)! - rank.get(b.person)! || of(a, "project") - of(b, "project") || of(a, "model") - of(b, "model") || of(a, "messages") - of(b, "messages") || a.center - b.center,
  );
}

type Pick = { /** The ones it stands for. */ swarms: Swarm[]; pick: Swarm; dots: number };
/**
 * Goes down the sizes, drawing one swarm for every `each` of about its size. Where there are
 * fewer than that, as with the very biggest, one is drawn with fewer dots than it has agents.
 */
function* sample(swarms: Swarm[], each: number): Generator<Pick> {
  let [waiting, owed, drew]: [Swarm[], number, boolean] = [[], 0, false];
  for (let at = 0; at < swarms.length; ) {
    const size = swarms[at]!.members.length;
    const start = at;
    while (at < swarms.length && at - start < each && swarms[at]!.members.length * 2 >= size) owed += swarms[at++]!.members.length;
    waiting.push(...swarms.slice(start, at));
    const enough = at - start === each;
    const pick = swarms[enough ? (start + at - 1) >> 1 : start]!;
    const dots = Math.min(pick.members.length, Math.round(owed / each));
    if (dots < Math.min(RING, pick.members.length) && (at < swarms.length || drew)) continue;
    yield { swarms: waiting, pick, dots: Math.max(1, dots) };
    drew = true;
    owed -= Math.max(1, dots) * each;
    waiting = [];
  }
}
