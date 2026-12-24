// Combines the files that people on a team made with --json.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { combine, DAY, InvalidMap, LIMITS, parseMap, PERSON, plural, type SwarmMap } from "@swarms/map";

/** A file or folder that can't be used, with what to do about it. */
export class TeamProblem extends Error {}

export type Team = { map: SwarmMap; /** Files that were left out or look odd, and why. */ notes: string[] };

/** With fewer agents than this, two people's files can be the same by chance. */
const TELLING = 20;

const cause = (error: unknown) => (error as NodeJS.ErrnoException).code ?? (error as Error).message;

/** Every file named, and every .json file in each folder named. */
function filesIn(paths: string[]): string[] {
  const files = paths.flatMap((path) => {
    try {
      if (!statSync(path).isDirectory()) return [path];
      const inside = readdirSync(path).filter((name) => /\.json$/i.test(name) && !name.startsWith("."));
      if (inside.length === 0) throw new TeamProblem(`${path} has no .json files in it. Each person makes theirs with: npx agent-swarms --json > sam.json`);
      return inside.sort().map((name) => join(path, name));
    } catch (error) {
      throw error instanceof TeamProblem ? error : new TeamProblem(`${path} can't be read (${cause(error)}).`);
    }
  });
  return [...new Set(files)];
}

/** Windows PowerShell saves what a command prints as UTF-16. */
function decode(bytes: Buffer): string {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  return bytes.toString(utf16 ? "utf16le" : "utf8").replace(/^\uFEFF/, "").trim();
}

function person(file: string): SwarmMap | null {
  let text: string;
  try {
    text = decode(readFileSync(file));
  } catch (error) {
    throw new TeamProblem(`${file} can't be read (${cause(error)}).`);
  }
  if (!text) return null;
  let raw: { v?: unknown; rows?: unknown; whole?: unknown } | null;
  try {
    raw = JSON.parse(text) as typeof raw;
  } catch {
    throw new TeamProblem(`${file} isn't one person's map, or was cut short. Make it again with: npx agent-swarms --json > ${basename(file)}`);
  }
  if (raw?.rows) throw new TeamProblem(`${file} is an export, which has project names and titles in it. Make one without them: npx agent-swarms --json > ${basename(file)}`);
  if (raw?.whole) throw new TeamProblem(`${file} is already a team's map. Combine each person's own file instead.`);
  try {
    return parseMap(raw, PERSON);
  } catch (error) {
    if (error instanceof InvalidMap) throw new TeamProblem(`${file} isn't one person's map: ${error.message}.`);
    throw error;
  }
}

export function team(paths: string[], name: string, progress: (fraction: number) => void = () => {}): Team {
  const notes: string[] = [];
  let alike = 0;
  const spans: { file: string; from: number; to: number }[] = [];
  const seen = new Map<string, string>();
  const files: string[] = [];
  const all = filesIn(paths);
  // Each file is read once here and twice to combine it, so that they never all have to be in memory.
  let reads = 0;
  const read = (file: string) => {
    progress(reads++ / (all.length * 3));
    return person(file);
  };
  for (const file of all) {
    const map = read(file);
    if (!map) {
      notes.push(`${file} is empty, so it was left out.`);
      continue;
    }
    // The same agents under two names, such as "sam.json" and "sam (1).json".
    const hash = createHash("sha256").update(JSON.stringify({ ...map, name: "" })).digest("hex");
    const twin = seen.get(hash);
    if (twin && map.agents.parent.length < TELLING) alike++;
    else if (twin) {
      notes.push(`${file} is the same as ${twin}, so it was counted once.`);
      continue;
    }
    seen.set(hash, file);
    const from = Date.parse(map.start) / DAY;
    spans.push({ file, from, to: from + map.weeks * 7 });
    files.push(file);
  }
  if (files.length < 2) throw new TeamProblem(`A team's map needs at least two people's files, and ${files.length === 0 ? "none of these has any agents" : `only ${files[0]} can be used`}.`);
  if (alike > 0) notes.push(`${plural(alike, "small file")} had the same agents as another. Each was counted as a separate person, so check that nobody is in there twice.`);
  apart(spans);
  const map = combine(files.length, (i) => read(files[i]!)!, name);
  progress(1);
  return { map, notes };
}

/** One computer with its clock wrong would stretch the map over decades. */
function apart(spans: { file: string; from: number; to: number }[]): void {
  const [first, last] = [spans.reduce((a, b) => (b.from < a.from ? b : a)), spans.reduce((a, b) => (b.to > a.to ? b : a))];
  if ((last.to - first.from) / 7 <= LIMITS.weeks) return;
  const middle = spans.map((s) => s.from).sort((a, b) => a - b)[Math.floor(spans.length / 2)]!;
  const odd = middle - first.from > last.to - middle ? first : last;
  const day = (at: number) => new Date(at * DAY).toISOString().slice(0, 10);
  throw new TeamProblem(`${odd.file} covers ${day(odd.from)} to ${day(odd.to - 1)}, which is ${LIMITS.weeks / 52} years or more from someone else's. If a computer's clock was wrong, make that file again with --from or --to.`);
}
