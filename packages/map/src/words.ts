// Facts about a map, and the sentences that say them. The page, the link preview, and the
// terminal all describe a map with these.
import { DAY, MODELS, type Computer, type SwarmMap } from "./format.ts";
import { centers } from "./layout.ts";

export const number = (n: number) => Math.round(n).toLocaleString("en-US");
export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
export const possessive = (name: string) => (name ? `${name}’s` : "One person’s");

export const weekStart = (map: SwarmMap, week: number) => new Date(Date.parse(`${map.start}T12:00:00Z`) + week * 7 * DAY);
export const date = (d: Date, style: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", year: "numeric" }) => d.toLocaleDateString("en-US", { ...style, timeZone: "UTC" });

const KIND: Record<Computer, string> = { mac: "Mac", windows: "Windows PC", linux: "Linux box" };
/** "Mac 1", "Mac 2", "Windows PC": numbered only when there is more than one of a kind. */
export function computerNames(map: SwarmMap): string[] {
  const seen = new Map<Computer, number>();
  return map.computers.map((kind) => {
    const n = (seen.get(kind) ?? 0) + 1;
    seen.set(kind, n);
    return map.computers.filter((other) => other === kind).length > 1 ? `${KIND[kind]} ${n}` : KIND[kind];
  });
}

/** A swarm is an agent and the ones it started, so an agent that started none is `alone`, not a swarm. */
export type Facts = { agents: number; swarms: number; alone: number; messages: number; messaged: number; links: number; byModel: number[]; swarmSizes: Map<number, number> };

export function facts(map: SwarmMap): Facts {
  const swarmSizes = new Map<number, number>();
  const byModel = MODELS.map(() => 0);
  let [messages, messaged] = [0, 0];
  centers(map).forEach((center, i) => {
    swarmSizes.set(center, (swarmSizes.get(center) ?? 0) + 1);
    byModel[map.agents.model[i]!]!++;
    const n = map.agents.messages[i]!;
    messages += n;
    if (n > 0) messaged++;
  });
  const alone = [...swarmSizes.values()].filter((n) => n === 1).length;
  return { agents: map.agents.parent.length, swarms: swarmSizes.size - alone, alone, messages, messaged, links: map.links.length, byModel, swarmSizes };
}

/** "591 swarms, and 2,074 agents that worked alone" */
export const makeup = (f: Facts) =>
  [f.swarms > 0 && plural(f.swarms, "swarm"), f.alone > 0 && `${plural(f.alone, "agent")} that worked alone`].filter(Boolean).join(", and ");

export const headline = (map: SwarmMap, f = facts(map)) => (map.name ? `One ${map.name}, ${plural(f.agents, "agent")}` : plural(f.agents, "agent"));

/** The surprising part, to follow "One Sam, 40 agents" or "I": "never spoke to 90% of them". Empty when it wouldn't surprise anyone. */
export function spoke(f: Facts): string {
  if (f.messaged === 0 || f.agents < 2) return "";
  if (f.messaged === f.agents) return "spoke to every one of them";
  // Not 100%, since there were some.
  const never = Math.min(99, Math.round((1 - f.messaged / f.agents) * 100));
  return never < 10 ? "" : `never spoke to ${never}% of them`;
}
export const sentence = (words: string) => (words ? `${words[0]!.toUpperCase()}${words.slice(1)}.` : "");

/** Two more things worth saying in a picture, for maps big enough to have them. */
export function highlights(map: SwarmMap, f = facts(map)): [label: string, value: string][] {
  // One automation's separate runs are drawn together, but nothing in them started the rest.
  let biggest = 1;
  for (const [center, n] of f.swarmSizes) if (n > biggest && !map.grouped.includes(center)) biggest = n;
  const weeks = Array.from({ length: map.weeks }, () => 0);
  for (const w of map.agents.week) weeks[w]!++;
  return [
    ...(biggest > 1 ? [["Biggest swarm", plural(biggest, "agent")] as [string, string]] : []),
    ...(map.weeks > 1 ? [["Busiest week", plural(Math.max(...weeks), "agent")] as [string, string]] : []),
  ];
}

export function lead(map: SwarmMap, f = facts(map)): string {
  const computers = map.computers.length;
  const words = ["", "one computer", "two computers", "three computers", "four computers", "five computers"][computers] ?? `${computers} computers`;
  const since = map.weeks === 1 ? `the week of ${date(weekStart(map, 0))}` : `${map.weeks} weeks`;
  return (
    `Every coding agent still on record from ${since} on ${words}: ${makeup(f)}.` +
    (f.swarms > 0 ? " A swarm is an agent and everything it started." : "") +
    (map.partialBefore > 0 ? ` Much of what ran before ${date(weekStart(map, map.partialBefore), { month: "long", day: "numeric" })} is missing.` : "")
  );
}

/** Whose messages the pink lines are. On your own computer, the page talks to you. */
export const whose = (name: string, mine: boolean) => (mine ? "Your" : possessive(name));

export const COUNTING: [title: string, text: string][] = [
  ["Counted once each", "Any session with its own context that did work: the ones a person opened, subagents, workflow agents, command-line runs, automatic reviewers, and permission checks."],
  ["Left out", "Sessions that only named something or answered a ping, sessions that never got a reply, and second copies of an agent that two tools recorded."],
  ["Probably missing", "Anything a tool had already deleted. Claude Code, for one, deletes sessions after 30 days unless told otherwise. Treat the total as a floor."],
  ["Inferred", "A command-line run joins the agent that was working in the same folder at the time. Runs that shared an extra checkout with nothing above them are drawn as one swarm."],
];

export const BANDS: [from: number, to: number, label: string][] = [
  [1, 1, "Working alone"],
  [2, 5, "2 to 5 agents"],
  [6, 20, "6 to 20 agents"],
  [21, 100, "21 to 100 agents"],
  [101, Infinity, "More than 100 agents"],
];
