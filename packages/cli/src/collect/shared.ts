import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

/** A tool's files are there, but not in a shape this version knows. */
export class UnknownFormat extends Error {}

export function need<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined || value === "") throw new UnknownFormat(`${what} is missing`);
  return value;
}

export const iso = (ms: number) => new Date(ms).toISOString();
export const time = (value: string | null | undefined) => {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? null : iso(ms);
};

const pad = (n: number) => String(n).padStart(2, "0");
/** The day of a moment where this computer is, like 2026-10-01. */
export function day(at: string | number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** One spelling for a path, whichever tool and system wrote it. */
export function path(value: string | null | undefined, home: string): string | null {
  if (!value) return null;
  const flat = (s: string) => s.replaceAll("\\\\?\\", "").replaceAll("\\", "/").replace(/\/{2,}/g, "/").replace(/^[a-z]:/, (drive) => drive.toUpperCase()).replace(/(.)\/$/, "$1");
  const [p, h] = [flat(value), flat(home)];
  return p === h || p.startsWith(h + "/") ? "~" + p.slice(h.length) : p;
}

/** The newest `<stem>_<number>.sqlite` in a folder. These tools number their databases. */
export function newest(folder: string, stem: RegExp): string | null {
  if (!existsSync(folder)) return null;
  const found = readdirSync(folder).flatMap((name) => {
    const version = stem.exec(name)?.[1];
    return version ? [{ name, version: Number(version) }] : [];
  });
  return found.length > 0 ? join(folder, found.reduce((a, b) => (b.version > a.version ? b : a)).name) : null;
}

export class Store {
  readonly #db: DatabaseSync;
  constructor(file: string) {
    // Reading a write-ahead database needs its side files. An app that closed cleanly removed
    // them, and read-only access can't recreate them; with no writer, the file can't change.
    const target = existsSync(`${file}-wal`) ? file : new URL(`${pathToFileURL(file)}?immutable=1`);
    this.#db = new DatabaseSync(target, { readOnly: true });
  }
  has(table: string): boolean {
    return this.#db.prepare("select 1 from sqlite_master where name = ?").get(table) !== undefined;
  }
  all<T>(sql: string): T[] {
    return this.#db.prepare(sql).all() as T[];
  }
  /** Selects columns by name, giving null for any that this version of the tool doesn't have. */
  pick<T>(table: string, columns: Record<keyof T & string, string>): T[] {
    const have = new Set(this.all<{ name: string }>(`pragma table_info(${table})`).map((c) => c.name));
    if (have.size === 0) throw new UnknownFormat(`${table} is missing`);
    const list = (Object.entries(columns) as [string, string][]).map(([as, column]) => `${have.has(column) ? column : "null"} as "${as}"`);
    return this.all<T>(`select ${list.join(", ")} from ${table}`);
  }
  [Symbol.dispose](): void {
    this.#db.close();
  }
}

/** Sessions a tool or app starts for itself, to name something or check that a model answers. */
export const isHelper = (first: string) => /^(You generate concise|Generate a (short )?title|Reply (with )?(exactly|just|ok|the)|reply with just|Reply OK)/i.test(first.trim());

const TEMPORARY = /^(\/private)?(\/tmp|\/var\/folders|\/var\/tmp)(\/|$)|\/AppData\/Local\/Temp(\/|$)/;
// Where tools keep the extra checkouts they make. The folder in brackets is the project's.
const CHECKOUTS = [
  /\/([^/]+)\/\.claude\/worktrees\//,
  /\/\.t3\/worktrees\/([^/]+)/,
  /\/\.codex\/worktrees\/[^/]+\/([^/]+)/,
  /\/\.cursor\/worktrees\/([^/]+)/,
  /\/conductor\/workspaces\/([^/]+)/,
  /\/worktrees\/([^/]+)\/[^/]+/,
];

/** Finds the name of the project a folder belongs to: its repository's folder name. */
export function projects(home: string): (cwd: string | null) => string | null {
  const known = new Map<string, string | null>();
  const repository = (folder: string): string | null => {
    for (let at = folder; at !== home && at !== dirname(at); at = dirname(at)) {
      const git = join(at, ".git");
      if (!existsSync(git)) continue;
      if (statSync(git).isDirectory()) return basename(at);
      // A worktree's .git is a file that names the repository it came from.
      const main = /^gitdir: (.+?)[\\/]\.git[\\/]/.exec(readFileSync(git, "utf8"))?.[1];
      return basename(main ?? at);
    }
    return null;
  };
  return (cwd) => {
    if (!cwd || cwd === "~") return null;
    const was = known.get(cwd);
    if (was !== undefined) return was;
    let name: string | null = null;
    for (const pattern of CHECKOUTS) name ??= pattern.exec(cwd + "/")?.[1] ?? null;
    if (!name && !TEMPORARY.test(cwd)) {
      try {
        name = repository(cwd.replace(/^~/, home));
      } catch {} // A folder this user can't read.
      name ??= basename(cwd);
    }
    known.set(cwd, name);
    return name;
  };
}
