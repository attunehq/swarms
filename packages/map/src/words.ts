// Facts about a map, and the sentences that say them. The page, the link preview, and the
// terminal all describe a map with these.
import { BANDS, DAY, DOTS, MODELS, type Computer, type SwarmMap, type Whole } from "./format.ts";
import { centers } from "./layout.ts";

export const number = (n: number) => Math.round(n).toLocaleString("en-US");
export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
const possessive = (name: string) => (name ? `${name}’s` : "One person’s");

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
export type Facts = {
  agents: number;
  swarms: number;
  alone: number;
  messages: number;
  messaged: number;
  computers: number;
  byModel: number[];
  /** Agents in the biggest swarm, leaving out one automation's separate runs. */
  biggest: number;
  /** Agents started each week, for each of MODELS. */
  weekly: number[][];
  /** For each of BANDS. */
  bands: Whole["bands"];
};

export const swarmSizes = (center: number[]): Map<number, number> => {
  const sizes = new Map<number, number>();
  for (const c of center) sizes.set(c, (sizes.get(c) ?? 0) + 1);
  return sizes;
};

export function facts(map: SwarmMap): Facts {
  if (map.whole) {
    const { agents, messages, messaged, computers, biggest, weekly, bands } = map.whole;
    const [alone, ...more] = bands.map((b) => b.swarms);
    return { agents, messages, messaged, computers, biggest, weekly, bands, alone: alone!, swarms: more.reduce((a, b) => a + b, 0), byModel: MODELS.map((_, m) => weekly.reduce((n, week) => n + week[m]!, 0)) };
  }
  const { model, week } = map.agents;
  const center = centers(map);
  const sizes = swarmSizes(center);
  const none = () => MODELS.map(() => 0);
  const f: Facts = { agents: model.length, swarms: 0, alone: 0, messages: 0, messaged: 0, computers: map.computers.length, byModel: none(), biggest: 1, weekly: Array.from({ length: map.weeks }, none), bands: BANDS.map(() => ({ swarms: 0, agents: none() })) };
  const bandOf = (n: number) => f.bands[BANDS.findIndex(([, to]) => n <= to)]!;
  center.forEach((c, i) => {
    const m = model[i]!;
    f.byModel[m]!++;
    f.weekly[week[i]!]![m]!++;
    bandOf(sizes.get(c)!).agents[m]!++;
    const n = map.agents.messages[i]!;
    f.messages += n;
    if (n > 0) f.messaged++;
  });
  const grouped = new Set(map.grouped);
  for (const [c, n] of sizes) {
    bandOf(n).swarms++;
    if (n === 1) f.alone++;
    else f.swarms++;
    // One automation's separate runs are drawn together, but nothing in them started the rest.
    if (!grouped.has(c)) f.biggest = Math.max(f.biggest, n);
  }
  return f;
}

/** "591 swarms, and 2,074 agents that worked alone" */
export const makeup = (f: Facts) =>
  [f.swarms > 0 && plural(f.swarms, "swarm"), f.alone > 0 && `${plural(f.alone, "agent")} that worked alone`].filter(Boolean).join(", and ");

/** "18,100", or "1.8 million", which is easier to take in than its digits. */
export const large = (n: number) => (n < 1e6 ? number(n) : n < 1e9 ? `${short(n / 1e6)} million` : `${short(n / 1e9)} billion`);
const short = (n: number) => (n < 100 ? Math.floor(n * 10) / 10 : Math.floor(n)).toLocaleString("en-US");
const agentsOf = (n: number, kind = "agent") => `${large(n)} ${n === 1 ? kind : `${kind}s`}`;

/** "One Sam", "8 people", or "Acme: 8 people". Empty for one person without a name. */
export function who(map: SwarmMap): string {
  const team = map.whole?.team;
  if (!team) return map.name && `One ${map.name}`;
  return `${map.name ? `${map.name}: ` : ""}${plural(team.people, "person", "people")}`;
}
export const headline = (map: SwarmMap, f = facts(map), kind = "agent") => [who(map), agentsOf(f.agents, kind)].filter(Boolean).join(", ");

/** What the maker says when they post it. */
export function post(map: SwarmMap, f = facts(map)): string {
  const said = spoke(f);
  return `${map.whole?.team ? "We" : "I"}’ve run ${agentsOf(f.agents, "coding agent")}${said ? ` and ${said}` : ""}. Here ${f.agents === 1 ? "it is" : map.whole ? "they are" : "they all are"} on one map.`;
}

/** How many people each circle of a team stands for: "1 person", or "1 to 30 people". */
function sharing({ circles }: NonNullable<Whole["team"]>): string {
  const [least, most] = [Math.min(...circles.map((c) => c.people)), Math.max(...circles.map((c) => c.people))];
  return least === most ? plural(most, "person", "people") : `${number(least)} to ${number(most)} people`;
}

/** What a dot and a circle are, on a map where they aren't simply an agent and its swarm. */
export function legend(map: SwarmMap): [label: string, value: string][] {
  if (!map.whole) return [];
  const { each, team } = map.whole;
  return [
    ["Each dot", each === 1 ? "1 agent" : `~${large(each)} agents`],
    ...(team ? [["Each circle", sharing(team)] as [string, string]] : []),
  ];
}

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
export function highlights(f: Facts): [label: string, value: string][] {
  const busiest = Math.max(...f.weekly.map((week) => week.reduce((a, b) => a + b)));
  return [
    ...(f.biggest > 1 ? [["Biggest swarm", agentsOf(f.biggest)] as [string, string]] : []),
    ...(f.weekly.length > 1 ? [["Busiest week", agentsOf(busiest)] as [string, string]] : []),
  ];
}

export function lead(map: SwarmMap, f = facts(map)): string {
  const { whole } = map;
  const words = ["", "one computer", "two computers", "three computers", "four computers", "five computers"][f.computers] ?? `${number(f.computers)} computers`;
  const since = map.weeks === 1 ? `the week of ${date(weekStart(map, 0))}` : `${map.weeks} weeks`;
  const stand = [whole && whole.each > 1 && `ach dot stands for about ${large(whole.each)} agents`, whole?.team && `ach circle ${whole.each > 1 ? "" : "stands "}for ${sharing(whole.team)}`].filter(Boolean);
  const drawn = stand.length > 0 ? `E${stand.join(", and e")}` : "";
  const { people: everyone, incomplete } = whole?.team ?? { people: 0, incomplete: 0 };
  return (
    `Every coding agent still on record from ${since} on ${words}: ${makeup(f)}.` +
    (f.swarms > 0 ? " A swarm is an agent and everything it started." : "") +
    (drawn ? ` ${drawn}.` : "") +
    (map.partialBefore > 0 ? ` Much of what ran before ${date(weekStart(map, map.partialBefore), { month: "long", day: "numeric" })} is missing.` : "") +
    (incomplete > 0 ? ` ${incomplete === everyone ? "Everyone" : `${number(incomplete)} of the ${plural(everyone, "person", "people")}`} had older sessions that were already deleted.` : "")
  );
}

/** Whether a map suits the home page: big enough to look like something, small enough to load at once, and with lines to draw. */
export const showable = ({ agents }: SwarmMap) => agents.parent.length >= 500 && agents.parent.length <= DOTS * 1.2 && agents.messages.some((n) => n > 0);

/** Whose messages the pink lines are. On your own computer, the page talks to you. */
export const whose = (map: SwarmMap, mine: boolean) => (map.whole?.team ? "People’s" : mine ? "Your" : possessive(map.name));

const COUNTING: [title: string, text: string][] = [
  ["Counted once each", "Any session with its own context that did work: the ones a person opened, subagents, workflow agents, command-line runs, automatic reviewers, and permission checks."],
  ["Left out", "Sessions that only named something or answered a ping, sessions that never got a reply, and second copies of an agent that two tools recorded."],
  ["Probably missing", "Anything a tool had already deleted. Claude Code, for one, deletes sessions after 30 days unless told otherwise. Treat the total as a floor."],
  ["Inferred", "A command-line run joins the agent that was working in the same folder at the time. Runs that shared an extra checkout with nothing above them are drawn as one swarm."],
];
export const counting = ({ whole }: SwarmMap): typeof COUNTING => [
  ...COUNTING,
  ...(whole && whole.each > 1
    ? [["Drawn as a sample", `There are too many agents for a dot each, so of every ${large(whole.each)} swarms of about the same size, one is drawn. The numbers and charts count every agent.`] as [string, string]]
    : []),
];
