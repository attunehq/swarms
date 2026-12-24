// Reads what this computer's agent tools stored. Everything here is read-only. Message text is
// looked at in memory to tell who sent it, and is never kept.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { hostname, platform } from "node:os";
import { emptyRows, type Records } from "../records.ts";
import { claudeFolders, fromTranscripts, listTranscripts, type Transcript } from "./claude.ts";
import { codexFolder, codexStore } from "./codex.ts";
import { geminiStore } from "./gemini.ts";
import { run, threads } from "./jobs.ts";
import { t3Store } from "./t3.ts";

export type Collected = { records: Records; found: string[]; problems: string[] };

/** Splits files into groups of about the same size, so the threads finish together. */
export function share(files: Transcript[], groups: number): Transcript[][] {
  const out = Array.from({ length: Math.min(groups, files.length) }, () => ({ size: 0, files: [] as Transcript[] }));
  for (const file of files.toSorted((a, b) => b.size - a.size)) {
    const least = out.reduce((a, b) => (b.size < a.size ? b : a));
    least.files.push(file);
    least.size += file.size;
  }
  return out.map((group) => group.files);
}

/** Reads every tool on its own, so one that changed its format can't hide the others. */
export async function collect(home: string, env: NodeJS.ProcessEnv, progress: (fraction: number) => void = () => {}): Promise<Collected> {
  const rows = emptyRows();
  const found: string[] = [];
  const problems: string[] = [];
  const reading: Promise<void>[] = [];
  const read = (tool: string, there: boolean, go: () => Promise<void>) => {
    if (!there) return;
    found.push(tool);
    reading.push(go().catch((error: unknown) => void problems.push(`${tool} couldn't be read: ${error instanceof Error ? error.message : String(error)}`)));
  };

  const claude = claudeFolders(home, env);
  read("Claude Code", claude.length > 0, async () => {
    const files = listTranscripts(claude);
    const total = files.reduce((sum, f) => sum + f.size, 0);
    let done = 0;
    const parts = await Promise.all(share(files, threads()).map((group) => run("claude", home, { files: group }, (bytes) => progress((done += bytes) / total))));
    const { mail, ...rest } = fromTranscripts(parts.flat());
    rows.claude = rest.claude;
    rows.mail.push(...mail);
  });
  const t3 = t3Store(home, env);
  const codex = codexStore(codexFolder(home, env));
  read("Codex", codex !== null, async () => {
    const { mail, ...rest } = await run("codex", home, { file: codex!, t3: t3 !== null });
    rows.codex = rest.codex;
    rows.mail.push(...mail);
  });
  const gemini = geminiStore(home);
  read("Antigravity", existsSync(gemini), async () => {
    const { mail, ...rest } = await run("gemini", home, { file: gemini });
    rows.gemini = rest.gemini;
    rows.mail.push(...mail);
  });
  read("T3 Code", t3 !== null, async () => {
    const { mail, ...rest } = await run("t3", home, { file: t3! });
    Object.assign(rows, rest);
    rows.mail.push(...mail);
  });
  await Promise.all(reading);

  const os = platform();
  const id = createHash("sha256").update(`${hostname()}\n${home}`).digest("hex").slice(0, 16);
  return { records: { v: 1, id, computer: os === "darwin" ? "mac" : os === "win32" ? "windows" : "linux", rows }, found, problems };
}
