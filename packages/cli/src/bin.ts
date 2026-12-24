// The command. In the package, start.js runs this once it knows that this Node can.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { facts, large, layOut, makeup, nameProblem, parseMap, plural, showable, spoke, thin, who, type SwarmMap } from "@swarms/map";
import { collect } from "./collect/index.ts";
import { isWorker } from "./collect/jobs.ts";
import { count, type Count } from "./count.ts";
import { toMap, type Names, type Range } from "./graph.ts";
import { emptyRows, type Records } from "./records.ts";
import { day } from "./collect/shared.ts";
import { FOLDER, lastName, publish, remove, SITE, SiteError, writePrivate } from "./site.ts";
import { team, TeamProblem } from "./team.ts";

declare const VERSION: string | undefined;

const HELP = `See every coding agent you've run, on one map.

  npx agent-swarms                 Draw your map and open it, then offer to publish it
  npx agent-swarms publish         Publish your map and get a link to share
  npx agent-swarms delete <link>   Take a published map down
  npx agent-swarms export <file>   Save this computer's records, to use in another computer's map
  npx agent-swarms team <folder>   Draw one map of your whole team, from a file each person
                                   makes with: npx agent-swarms --json > sam.json

Options
  --name <name>      Your name or your team's, shown like "One Sam, 1,204 agents"
  --with <file>      Add another computer's export. Repeat it for each computer
  --from <date>      Leave out agents that started before this day, like 2026-10-01
  --to <date>        Leave out agents that started after this day
  --json             Print the map's data instead of drawing it. The only name in it is
                     one you give with --name
  --no-open          Don't open anything in a browser
  --yes              Publish without asking first
  --home-page        When you publish, let the home page show your map too
  --version, --help

It reads what Claude Code, Codex, Antigravity, and T3 Code saved on this computer.
Nothing leaves your computer unless you publish. A published map has no prompts,
replies, titles, project names, or folder names: https://github.com/attunehq/swarms#privacy
`;

/** Something the person can fix, said without a stack trace. */
class Problem extends Error {}

const say = (text = "") => void process.stderr.write(`${text}\n`);
const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);

function options() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        name: { type: "string" }, with: { type: "string", multiple: true, default: [] }, from: { type: "string" }, to: { type: "string" },
        json: { type: "boolean", default: false }, "no-open": { type: "boolean", default: false }, yes: { type: "boolean", short: "y", default: false }, "home-page": { type: "boolean", default: false },
        version: { type: "boolean", short: "v", default: false }, help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    throw new Problem(`${(error as Error).message}\nRun npx agent-swarms --help to see every option.`);
  }
}
type Values = ReturnType<typeof options>["values"];

function open(target: string): void {
  const [command, args]: [string, string[]] = process.platform === "darwin" ? ["open", [target]] : process.platform === "win32" ? ["explorer.exe", [target]] : ["xdg-open", [target]];
  // Without a browser, the printed path or link is still there to use.
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

async function ask(question: string): Promise<string> {
  const input = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await input.question(question)).trim();
  } finally {
    input.close();
  }
}

async function readThisComputer(): Promise<Records> {
  let shown = "";
  const show = (text: string) => {
    if (process.stderr.isTTY && text !== shown) process.stderr.write(`\r\x1b[K${text}`);
    shown = text;
  };
  show("Reading your agents…");
  const { records, found, problems } = await collect(homedir(), process.env, (fraction) => show(`Reading your agents… ${Math.floor(fraction * 100)}%`));
  show("");
  for (const problem of problems) say(`! ${problem}.`);
  if (problems.length > 0) say("  If that keeps happening, please report it: https://github.com/attunehq/swarms/issues");
  if (found.length === 0) throw new Problem("There are no agents to draw: Claude Code, Codex, Antigravity, and T3 Code have nothing saved on this computer.");
  return records;
}

function readExport(file: string): Records {
  let records: Records;
  try {
    records = JSON.parse(readFileSync(file, "utf8")) as Records;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new Problem(code ? `${file} can't be read (${code}).` : `${file} isn't an export from agent-swarms.`);
  }
  if (records?.v !== 1 || !records.rows || Object.keys(emptyRows()).some((key) => !Array.isArray(records.rows[key as keyof Records["rows"]]))) {
    throw new Problem(`${file} isn't an export from this version of agent-swarms.`);
  }
  return records;
}

function range(values: Values): Range {
  for (const key of ["from", "to"] as const) {
    const value = values[key];
    if (value !== undefined && (!/^\d{4}-\d\d-\d\d$/.test(value) || Number.isNaN(Date.parse(value)))) throw new Problem(`--${key} needs a day like 2026-10-01, not ${value}.`);
  }
  return { from: values.from ?? "0000-01-01", to: values.to ?? "9999-12-31" };
}

/** Claude Code deletes old sessions, so a map made later would be smaller than it could be. */
function keepingTip(): string | null {
  const file = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "settings.json");
  if (!existsSync(join(homedir(), ".claude", "projects"))) return null;
  try {
    if (existsSync(file) && (JSON.parse(readFileSync(file, "utf8")) as { cleanupPeriodDays?: number }).cleanupPeriodDays !== undefined) return null;
  } catch {
    return null;
  }
  return `Claude Code deletes sessions after 30 days. To keep them longer, add "cleanupPeriodDays": 3650 to ${file}`;
}

function summary(map: SwarmMap, counted: Count): string {
  const f = facts(map);
  const messages = f.messages > 0 ? `You sent them ${plural(f.messages, "message")}.${spoke(f) ? ` You ${spoke(f)}.` : ""}` : "";
  const out = [...counted.leftOut.values()].reduce((a, b) => a + b, 0);
  return `${plural(f.agents, "agent")}: ${makeup(f)}. ${messages}${out > 0 ? ` Left out ${plural(out, "session")} that did no work of their own.` : ""}`;
}

function teamSummary(map: SwarmMap): string {
  const f = facts(map);
  const messages = f.messages > 0 ? ` The team sent them ${plural(f.messages, "message")}.${spoke(f) ? ` It ${spoke(f)}.` : ""}` : "";
  return `${who(map)}, ${plural(f.agents, "agent")}: ${makeup(f)}.${messages}`;
}

/** Says how many agents a dot stands for, when it is more than one. */
const sampled = (map: SwarmMap) => (map.whole && map.whole.each > 1 ? ` Each dot stands for about ${large(map.whole.each)} agents.` : "");

/** The command that publishes this map, for the page to show, or null if there's no short one that works from any folder. */
function again(paths: string[], name: string): string | null {
  const quote = (text: string) => (/^[\w./:@+-]+$/.test(text) ? text : `"${text}"`);
  let full = [...new Set(paths.map((path) => resolve(path)))];
  // A shell turns *.json into every file's name.
  const folder = dirname(full[0]!);
  if (full.length > 3 && full.every((path) => dirname(path) === folder) && readdirSync(folder).filter((file) => /\.json$/i.test(file)).length === full.length) full = [folder];
  if (full.length > 3 || full.some((path) => /["$`!%\n]/.test(path))) return null;
  return ["npx agent-swarms team", ...full.map(quote), ...(name ? ["--name", quote(name)] : [])].join(" ");
}

async function pickName(given: string | undefined, askFor: boolean, whose: "you" | "team" = "you"): Promise<string> {
  if (given !== undefined) {
    const problem = nameProblem(given);
    if (problem) throw new Problem(`--name won't work: ${problem}.`);
    return given;
  }
  if (!askFor) return "";
  const last = whose === "you" ? lastName() : "";
  const what = whose === "you" ? "Name to show on your map" : "Your team's name, to show on the map";
  for (;;) {
    const answer = await ask(last ? `${what} [${last}], or - for none: ` : `${what}, or Enter for none: `);
    const name = answer === "-" ? "" : answer || last;
    const problem = nameProblem(name);
    if (!problem) return name;
    say(`That won't work: ${problem}.`);
  }
}

async function send(map: SwarmMap, values: Values): Promise<void> {
  parseMap(map); // The site makes the same check, so failing it here is a bug to report.
  let home = values["home-page"];
  if (showable(map)) {
    if (!home && !values.yes) home = /^y(es)?$/i.test(await ask(`Can the home page of ${SITE.replace("https://", "")} show it too? Each visitor sees one map, picked at random. [y/N] `));
  } else if (home) {
    say("The home page only shows maps with at least 500 agents and some messages, so it won't show this one.");
    home = false;
  }
  if (process.stderr.isTTY) process.stderr.write("Publishing…");
  const url = await publish(map, home).finally(() => process.stderr.isTTY && process.stderr.write("\r\x1b[K"));
  say(home ? "Published. It can appear on the home page within the hour, and anyone with this link can see it now:" : "Published. Anyone with this link can see it:");
  process.stdout.write(`${url}\n`);
  say(`To take it down: npx agent-swarms delete ${url}`);
  // The page greets the person who made it. The link above is the one to share.
  if (!values["no-open"]) open(`${url}#mine`);
}

/** Saves the map as a page on this computer and opens it. `redo` is the command that publishes it. */
function show(map: SwarmMap, names: Names | null, redo: string | null, values: Values): void {
  mkdirSync(FOLDER, { recursive: true, mode: 0o700 });
  const file = join(FOLDER, map.whole?.team ? "team.html" : "map.html");
  // In the source folder the built page is next door; in the package it is beside this file.
  const template = readFileSync(new URL(import.meta.url.endsWith(".ts") ? "../dist/page.html" : "./page.html", import.meta.url), "utf8");
  const data = JSON.stringify({ map, names, layout: layOut(map), redo }).replaceAll("<", "\\u003c");
  writePrivate(file, template.replace("/*DATA*/", () => data));
  say(`Saved ${map.whole?.team ? "the" : "your"} map to ${file}`);
  if (!values["no-open"]) open(file);
}

async function offer(map: SwarmMap, values: Values): Promise<void> {
  if (!values.yes) {
    say(`\nPublishing uploads the map to ${SITE.replace("https://", "")}, where anyone with the link can see it.`);
    say(map.whole?.team ? "It shows how many people there are and how many agents and messages each one had, without anyone's name." : "No prompts, titles, project names, or folder names are uploaded.");
    if (!/^y(es)?$/i.test(await ask("Publish it? [y/N] "))) return say("Not published.");
  }
  await send(map, values);
}

async function drawTeam(paths: string[], values: Values): Promise<void> {
  if (paths.length === 0) throw new Problem("Which files? Put everyone's in a folder and run npx agent-swarms team <folder>.\nEach person makes theirs with: npx agent-swarms --json > sam.json");
  for (const key of ["from", "to"] as const) if (values[key] !== undefined) throw new Problem(`--${key} doesn't work here. Each person can use it when they make their file.`);
  if (values.with.length > 0) throw new Problem("--with adds your own computers. For more people, add their files to the folder.");
  await pickName(values.name, false);
  let shown = -1;
  const progress = (fraction: number) => {
    const percent = Math.floor(fraction * 100);
    if (process.stderr.isTTY && percent !== shown) process.stderr.write(`\r\x1b[K${percent < 100 ? `Reading everyone's files… ${percent}%` : ""}`);
    shown = percent;
  };
  const { map: unnamed, notes } = team(paths, "", progress);
  for (const note of notes) say(`! ${note}`);
  const name = await pickName(values.name, interactive && !values.yes && !values.json, "team");
  const map = { ...unnamed, name };
  if (values.json) return void process.stdout.write(`${JSON.stringify(map)}\n`);
  say(teamSummary(map) + sampled(map));
  show(map, null, again(paths, name), values);
  if (!interactive && !values.yes) return say("\nTo get a link you can share, run this again with --yes.");
  await offer(map, values);
}

async function main(): Promise<void> {
  const { values, positionals } = options();
  if (values.help) return void process.stdout.write(HELP);
  if (values.version) return void process.stdout.write(`${typeof VERSION === "undefined" ? "dev" : VERSION}\n`);
  const [command, target, ...extra] = positionals;
  if (command === "team") return drawTeam(positionals.slice(1), values);
  const takesTarget = command === "delete" || command === "export";
  if ((command && !takesTarget && command !== "publish") || extra.length > 0 || (target && !takesTarget)) throw new Problem(`There's no "${positionals.join(" ")}" command. Run npx agent-swarms --help to see them all.`);

  if (command === "delete") {
    if (!target) throw new Problem("Which map? Run npx agent-swarms delete <link>.");
    await remove(target);
    return say("Deleted. The link no longer works.");
  }
  if (command === "export") {
    if (!target) throw new Problem("Where to? Run npx agent-swarms export <file>.");
    const records = JSON.stringify(await readThisComputer());
    try {
      writePrivate(target, records);
    } catch (error) {
      throw new Problem(`${target} can't be written (${(error as NodeJS.ErrnoException).code}).`);
    }
    say(`Saved to ${target}. Copy it to your other computer and run: npx agent-swarms --with ${target}`);
    return say("Keep it private: unlike a published map, it has project names, folder names, and titles in it.");
  }

  const days = range(values);
  const others = values.with.map(readExport);
  await pickName(values.name, false); // Says what is wrong with a name before the slow part.
  if (command === "publish" && !values.yes && !values.json && !interactive) throw new Problem("Publishing uploads the map, and anyone with the link can see it. If the person who ran these agents agrees to that, run this again with --yes.");
  const mine = await readThisComputer();
  const records = [mine, ...others.filter((r) => r.id !== mine.id)];
  if (new Set(records.map((r) => r.id)).size < records.length) throw new Problem("Two of those exports are from the same computer. Use only its newest one.");
  const counted = count(records);
  if (counted.agents.size === 0) throw new Problem("There are no agents to draw yet. Run a few and come back.");

  const ran = [...counted.agents.values()].map((a) => day(a.t)).sort();
  if (!ran.some((d) => d >= days.from && d <= days.to)) throw new Problem(`No agents started in that range. Yours started between ${ran[0]} and ${ran.at(-1)}.`);

  // Asked before drawing, so the page and its picture have the name whether or not it's published.
  const { map: all, names: every } = toMap(counted, days, await pickName(values.name, interactive && !values.yes && !values.json));
  if (values.json) return void process.stdout.write(`${JSON.stringify(all)}\n`);
  const { map, from } = thin(all);
  // Titles go by agent, and each dot is now some agent's.
  const names = { ...every, titles: Object.fromEntries(from.flatMap((agent, dot) => (agent in every.titles ? [[dot, every.titles[agent]!]] : []))) };
  say(summary(map, counted) + sampled(map));

  if (command !== "publish") {
    show(map, names, "npx agent-swarms publish", values);
    const tip = keepingTip();
    if (tip) say(`\n${tip}`);
    if (!interactive && !map.name) say('\nTo put a name on it, add --name "Sam".');
    if (!interactive && !values.yes) return say("\nTo get a link you can share: npx agent-swarms publish");
  }
  await offer(map, values);
}

if (!isWorker) {
  main().catch((error: unknown) => {
    const expected = error instanceof Problem || error instanceof SiteError || error instanceof TeamProblem;
    say(expected ? error.message : `Something went wrong. Please report it at https://github.com/attunehq/swarms/issues\n\n${(error instanceof Error ? error.stack! : String(error)).replaceAll(homedir(), "~")}`);
    process.exitCode = 1;
  });
}
