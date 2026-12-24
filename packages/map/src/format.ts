// What a map is made of. This is everything that gets uploaded when someone publishes, so it
// holds only the shape of their swarms. The one piece of free text is the name they chose.

export const MODELS = ["Claude", "Codex", "Gemini", "Other"] as const;
export type Model = (typeof MODELS)[number];
export const COMPUTERS = ["mac", "windows", "linux"] as const;
export type Computer = (typeof COMPUTERS)[number];

export type SwarmMap = {
  v: 1;
  /** Who ran the agents, as they want to be called. May be empty. */
  name: string;
  /** The Monday the first week starts on, like 2026-10-05. */
  start: string;
  /** How many weeks the map covers. */
  weeks: number;
  /** Weeks before this one are missing sessions that a tool had deleted. 0 means none are known to be. */
  partialBefore: number;
  computers: Computer[];
  /** One entry per agent in each list. An agent always comes after the one that started it. */
  agents: {
    /** The agent that started this one, or -1. */
    parent: number[];
    /** An index into `computers`. */
    computer: number[];
    /** An index into MODELS. */
    model: number[];
    /** Agents with the same number worked on the same project. Which project isn't recorded. */
    project: number[];
    /** The week it started, counted from `start`. */
    week: number[];
    /** How many messages the person sent it. */
    messages: number[];
  };
  /** Centers of swarms that are really one automation's separate runs, drawn together. */
  grouped: number[];
  /** Messages between agents in different swarms: from, to, how many. */
  links: [from: number, to: number, count: number][];
};

export const LIMITS = { name: 32, agents: 100_000, projects: 2000, links: 50_000, weeks: 520, computers: 12, messages: 1_000_000 };

/** Why a name can't go on a public page, or null if it can. */
export function nameProblem(name: string): string | null {
  if ([...name].length > LIMITS.name) return `a name can be at most ${LIMITS.name} characters`;
  if (name !== name.trim()) return "a name can't start or end with a space";
  // Letters, marks, and digits of any language, an @ in front, and what names have inside them.
  // Without slashes, colons, or a dot before a letter, a name can't be a link.
  if (!/^(@?[\p{L}\p{M}\p{N}_](?:[\p{L}\p{M}\p{N}_ '’&-]|\.(?= |$))*)?$/u.test(name)) return "a name can have letters, numbers, spaces, and . ' & - _";
  return null;
}

export const DAY = 86_400_000;
const MONDAY = /^20\d\d-\d\d-\d\d$/;

export class InvalidMap extends Error {}

/** Checks a map from an untrusted source and returns a copy holding only known fields. */
export function parseMap(input: unknown): SwarmMap {
  const fail = (why: string): never => {
    throw new InvalidMap(why);
  };
  const object = (value: unknown, what: string) =>
    value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : fail(`${what} must be an object`);
  const int = (value: unknown, min: number, max: number, what: string) =>
    typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fail(`${what} must be a whole number from ${min} to ${max}`);
  const list = (value: unknown, max: number, what: string) =>
    Array.isArray(value) && value.length <= max ? (value as unknown[]) : fail(`${what} must be a list of at most ${max}`);

  const raw = object(input, "the map");
  if (raw.v !== 1) fail("this map was made by a version of swarms this site doesn't know");
  const name = typeof raw.name === "string" ? raw.name : fail("the name must be text");
  const problem = nameProblem(name);
  if (problem) fail(problem);
  const start = typeof raw.start === "string" && MONDAY.test(raw.start) ? raw.start : fail("the start must be a date");
  const startDate = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(+startDate) || startDate.toISOString().slice(0, 10) !== start || startDate.getUTCDay() !== 1) fail("the start must be a Monday");
  const weeks = int(raw.weeks, 1, LIMITS.weeks, "weeks");
  const partialBefore = int(raw.partialBefore, 0, weeks - 1, "partialBefore");
  const computers = list(raw.computers, LIMITS.computers, "computers").map((c) => (COMPUTERS.includes(c as Computer) ? (c as Computer) : fail("a computer has an unknown kind")));
  if (computers.length === 0) fail("a map needs a computer");

  const columns = object(raw.agents, "agents");
  const total = list(columns.parent, LIMITS.agents, "agents").length;
  if (total === 0) fail("a map needs at least one agent");
  const column = (key: string, min: number, max: number) => {
    const values = list(columns[key], LIMITS.agents, key);
    if (values.length !== total) fail(`${key} must have one entry per agent`);
    return values.map((value) => int(value, min, max, key));
  };
  const agents = {
    parent: column("parent", -1, total - 1),
    computer: column("computer", 0, computers.length - 1),
    model: column("model", 0, MODELS.length - 1),
    project: column("project", 0, LIMITS.projects - 1),
    week: column("week", 0, weeks - 1),
    messages: column("messages", 0, LIMITS.messages),
  };
  agents.parent.forEach((parent, i) => {
    if (parent >= i) fail("an agent must come after the one that started it");
    if (parent >= 0 && agents.project[parent] !== agents.project[i]) fail("a swarm must be in one project");
  });
  const grouped = list(raw.grouped, total, "grouped").map((value) => int(value, 0, total - 1, "grouped"));
  if (new Set(grouped).size !== grouped.length || grouped.some((i) => agents.parent[i] !== -1)) fail("grouped must name each center once");
  const links = list(raw.links, LIMITS.links, "links").map((link): [number, number, number] => {
    const [from, to, count, ...rest] = list(link, 3, "a link");
    if (rest.length > 0) fail("a link has three numbers");
    return [int(from, 0, total - 1, "a link"), int(to, 0, total - 1, "a link"), int(count, 1, LIMITS.messages, "a link")];
  });
  return { v: 1, name, start, weeks, partialBefore, computers, agents, grouped, links };
}
