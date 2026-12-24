// A map of so many agents that each one can't have a dot: a team's, or one very busy person's.
// It holds groups of agents instead. A group is one swarm, or several small ones of one person's.
import { InvalidMap, LIMITS, MODELS, nameProblem, type SwarmMap } from "./format.ts";
import { centers } from "./layout.ts";
import { BANDS } from "./words.ts";

export type TeamMap = {
  v: 2;
  /** What the team is called. May be empty. */
  name: string;
  people: number;
  /** How many of them had sessions that a tool had deleted. */
  incomplete: number;
  /** The Monday the first week starts on. */
  start: string;
  /** Agents started each week, for each of MODELS. */
  weekly: number[][];
  /** For each of BANDS: how many swarms are that size, and their agents for each of MODELS. */
  bands: { swarms: number; agents: number[] }[];
  /** Agents in the biggest swarm, leaving out one automation's separate runs. */
  biggest: number;
  /** One entry per group in each list, in the order of their people. */
  groups: {
    /** People are numbered, busiest first, and never named. */
    person: number[];
    /** An index into MODELS: what most of its agents were. */
    model: number[];
    agents: number[];
    swarms: number[];
    /** How many messages its person sent it, and how many of its agents got one. */
    messages: number[];
    messaged: number[];
  };
  /** Messages between agents in different groups: from, to, how many. */
  links: [from: number, to: number, count: number][];
};

/**
 * About how many groups a map has. A swarm bigger than its share of the agents is a group of its
 * own, and a person's smaller ones are put together until they are about that big.
 */
const GROUPS = 800;
const LINKS = 3000;
const DAY = 86_400_000;

type Swarm = { model: number; agents: number; swarms: number; messages: number; messaged: number };
type Person = { agents: number; big: Swarm[]; /** For each model, every swarm that can't be a group of its own. */ small: Swarm[]; /** Between `big` by index, then `small`. */ links: Map<string, number> };

const nothing = (model: number): Swarm => ({ model, agents: 0, swarms: 0, messages: 0, messaged: 0 });
function pour(into: Swarm, from: Swarm): void {
  for (const key of ["agents", "swarms", "messages", "messaged"] as const) into[key] += from[key];
}
const most = (counts: number[]) => counts.indexOf(Math.max(...counts));

/** Takes in one person's map at a time, so that memory grows with people and not with agents. */
export class Team {
  readonly #people: Person[] = [];
  readonly #weeks = new Map<number, number[]>();
  readonly #bands = BANDS.map(() => ({ swarms: 0, agents: MODELS.map(() => 0) }));
  #incomplete = 0;
  #biggest = 1;

  add(map: SwarmMap): void {
    const { model, week, messages } = map.agents;
    const center = centers(map);
    const first = Date.parse(`${map.start}T00:00:00Z`) / DAY;
    const swarms = new Map<number, Swarm & { byModel: number[] }>();
    center.forEach((c, i) => {
      let swarm = swarms.get(c);
      if (!swarm) swarms.set(c, (swarm = { ...nothing(0), swarms: 1, byModel: MODELS.map(() => 0) }));
      swarm.agents++;
      swarm.byModel[model[i]!]!++;
      swarm.messages += messages[i]!;
      if (messages[i]! > 0) swarm.messaged++;
      const monday = first + week[i]! * 7;
      let started = this.#weeks.get(monday);
      if (!started) this.#weeks.set(monday, (started = MODELS.map(() => 0)));
      started[model[i]!]!++;
    });
    const grouped = new Set(map.grouped);
    for (const [c, swarm] of swarms) {
      swarm.model = most(swarm.byModel);
      if (!grouped.has(c)) this.#biggest = Math.max(this.#biggest, swarm.agents);
      const band = this.#bands[BANDS.findIndex(([, to]) => swarm.agents <= to)]!;
      band.swarms++;
      swarm.byModel.forEach((n, m) => (band.agents[m]! += n));
    }
    if (map.partialBefore > 0) this.#incomplete++;

    // Only a swarm with more than one in GROUPS of everyone's agents becomes a group of its own.
    // One person can't have more than GROUPS of those, so the rest can be put together already.
    const ranked = [...swarms].sort(([a, m], [b, n]) => n.agents - m.agents || a - b);
    const big = ranked.slice(0, GROUPS).filter(([, s]) => s.agents > 1);
    const small = MODELS.map((_, m) => nothing(m));
    const at = new Map(big.map(([c], i) => [c, i]));
    for (const [c, swarm] of swarms) if (!at.has(c)) pour(small[swarm.model]!, swarm);
    const place = (i: number) => at.get(center[i]!) ?? big.length + swarms.get(center[i]!)!.model;
    const links = new Map<string, number>();
    for (const [from, to, n] of map.links) {
      const [a, b] = [place(from), place(to)];
      if (a !== b) links.set(`${a}_${b}`, (links.get(`${a}_${b}`) ?? 0) + n);
    }
    const plain = ({ byModel: _, ...swarm }: Swarm & { byModel: number[] }): Swarm => swarm;
    this.#people.push({ agents: center.length, big: big.map(([, s]) => plain(s)), small, links });
  }

  map(name: string): TeamMap {
    const people = this.#people.toSorted((a, b) => b.agents - a.agents);
    const total = people.reduce((n, p) => n + p.agents, 0);
    const share = Math.max(1, total / GROUPS);
    const groups: TeamMap["groups"] = { person: [], model: [], agents: [], swarms: [], messages: [], messaged: [] };
    const links: TeamMap["links"] = [];
    people.forEach((p, person) => {
      const push = (group: Swarm) => {
        groups.person.push(person);
        for (const key of ["model", "agents", "swarms", "messages", "messaged"] as const) groups[key].push(group[key]);
        return groups.person.length - 1;
      };
      const small = p.small.map((s) => ({ ...s }));
      const at = p.big.map((swarm) => {
        if (swarm.agents > share) return push(swarm);
        pour(small[swarm.model]!, swarm);
        return -1 - swarm.model;
      });
      // Someone with few agents is one group, of whichever model they used most.
      const left = small.reduce((n, s) => n + s.agents, 0);
      const main = most(small.map((s) => s.agents));
      const together = left <= share;
      if (together) small.forEach((s, m) => m !== main && (pour(small[main]!, s), (small[m] = nothing(m))));
      const pools = small.map((s) => (s.agents > 0 ? split(s, Math.ceil(s.agents / share)).map(push) : []));
      const place = (i: number, other: number): number => {
        const found = i < at.length ? at[i]! : -1 - (i - at.length);
        const pool = found >= 0 ? null : pools[together ? main : -1 - found]!;
        return pool ? pool[other % pool.length]! : found;
      };
      for (const [key, n] of p.links) {
        const [a, b] = key.split("_").map(Number) as [number, number];
        const [from, to] = [place(a, b), place(b, a)];
        if (from !== to) links.push([from, to, n]);
      }
    });

    const mondays = [...this.#weeks.keys()];
    const first = mondays.reduce((a, b) => Math.min(a, b), Infinity);
    const weeks = Math.round((mondays.reduce((a, b) => Math.max(a, b), -Infinity) - first) / 7) + 1;
    return {
      v: 2,
      name,
      people: people.length,
      incomplete: this.#incomplete,
      start: new Date(first * DAY).toISOString().slice(0, 10),
      weekly: Array.from({ length: weeks }, (_, w) => [...(this.#weeks.get(first + w * 7) ?? MODELS.map(() => 0))]),
      bands: this.#bands.map((b) => ({ swarms: b.swarms, agents: [...b.agents] })),
      biggest: this.#biggest,
      groups,
      links: merged(links).sort((a, b) => b[2] - a[2] || a[0] - b[0] || a[1] - b[1]).slice(0, LINKS),
    };
  }
}

/** Shares a pool out so that every part gets a whole number of everything and nothing is lost. */
function split(pool: Swarm, parts: number): Swarm[] {
  const share = (n: number, i: number) => Math.floor((n * (i + 1)) / parts) - Math.floor((n * i) / parts);
  return Array.from({ length: parts }, (_, i) => ({
    model: pool.model,
    agents: share(pool.agents, i),
    swarms: share(pool.swarms, i),
    messages: share(pool.messages, i),
    messaged: share(pool.messaged, i),
  }));
}

function merged(links: TeamMap["links"]): TeamMap["links"] {
  const found = new Map<string, [number, number, number]>();
  for (const [from, to, n] of links) {
    const link = found.get(`${from}_${to}`);
    if (link) link[2] += n;
    else found.set(`${from}_${to}`, [from, to, n]);
  }
  return [...found.values()];
}

export const TEAM_LIMITS = { people: 100_000, groups: 120_000, links: LINKS, count: 1e12 };

/** Checks a team's map from an untrusted source and returns a copy holding only known fields. */
export function parseTeam(input: unknown): TeamMap {
  const fail = (why: string): never => {
    throw new InvalidMap(why);
  };
  const object = (value: unknown, what: string) =>
    value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : fail(`${what} must be an object`);
  const int = (value: unknown, min: number, max: number, what: string) =>
    typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fail(`${what} must be a whole number from ${min} to ${max}`);
  const list = (value: unknown, max: number, what: string) => (Array.isArray(value) && value.length <= max ? (value as unknown[]) : fail(`${what} must be a list of at most ${max}`));
  const counts = (value: unknown, what: string) => {
    const each = list(value, MODELS.length, what);
    if (each.length !== MODELS.length) fail(`${what} must have one number per model`);
    return each.map((n) => int(n, 0, TEAM_LIMITS.count, what));
  };

  const raw = object(input, "the map");
  if (raw.v !== 2) fail("this isn't a team's map");
  const name = typeof raw.name === "string" ? raw.name : fail("the name must be text");
  const problem = nameProblem(name);
  if (problem) fail(problem);
  const people = int(raw.people, 1, TEAM_LIMITS.people, "people");
  const incomplete = int(raw.incomplete, 0, people, "incomplete");
  const start = typeof raw.start === "string" && /^20\d\d-\d\d-\d\d$/.test(raw.start) ? raw.start : fail("the start must be a date");
  const day = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(+day) || day.toISOString().slice(0, 10) !== start || day.getUTCDay() !== 1) fail("the start must be a Monday");
  const weekly = list(raw.weekly, LIMITS.weeks, "weekly").map((week) => counts(week, "a week"));
  if (weekly.length === 0) fail("a map needs a week");
  const bands = list(raw.bands, BANDS.length, "bands").map((value) => {
    const band = object(value, "a band");
    return { swarms: int(band.swarms, 0, TEAM_LIMITS.count, "swarms"), agents: counts(band.agents, "a band") };
  });
  if (bands.length !== BANDS.length) fail("bands must have one entry per size");

  const columns = object(raw.groups, "groups");
  const size = list(columns.person, TEAM_LIMITS.groups, "groups").length;
  if (size === 0) fail("a map needs at least one group");
  const column = (key: string, min: number, max: number) => {
    const values = list(columns[key], TEAM_LIMITS.groups, key);
    if (values.length !== size) fail(`${key} must have one entry per group`);
    return values.map((value) => int(value, min, max, key));
  };
  const groups = {
    person: column("person", 0, people - 1),
    model: column("model", 0, MODELS.length - 1),
    agents: column("agents", 1, TEAM_LIMITS.count),
    swarms: column("swarms", 0, TEAM_LIMITS.count),
    messages: column("messages", 0, TEAM_LIMITS.count),
    messaged: column("messaged", 0, TEAM_LIMITS.count),
  };
  // Everyone has a group, and groups are in the order of their people.
  groups.person.forEach((p, i) => p - (i === 0 ? -1 : groups.person[i - 1]!) > 1 && fail("everyone needs a group"));
  if (groups.person.some((p, i) => i > 0 && p < groups.person[i - 1]!) || groups.person.at(-1) !== people - 1) fail("groups must be in the order of their people");
  if (groups.messaged.some((n, i) => n > groups.agents[i]! || n > groups.messages[i]!)) fail("more agents were messaged than there are");
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const total = sum(groups.agents);
  if (sum(weekly.map(sum)) !== total || sum(bands.map((b) => sum(b.agents))) !== total || sum(bands.map((b) => b.swarms)) !== sum(groups.swarms)) fail("the totals don't agree");
  const links = list(raw.links, TEAM_LIMITS.links, "links").map((link): [number, number, number] => {
    const [from, to, n, ...rest] = list(link, 3, "a link");
    if (rest.length > 0) fail("a link has three numbers");
    return [int(from, 0, size - 1, "a link"), int(to, 0, size - 1, "a link"), int(n, 1, TEAM_LIMITS.count, "a link")];
  });
  return { v: 2, name, people, incomplete, start, weekly, bands, biggest: int(raw.biggest, 1, total, "biggest"), groups, links };
}
