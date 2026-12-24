// The reading that runs on other threads, so that years of transcripts take seconds.
import { availableParallelism } from "node:os";
import { parentPort, Worker, workerData } from "node:worker_threads";
import type { Codex, Gemini, Mail, Rows } from "../records.ts";
import { readTranscripts, type Read, type Transcript } from "./claude.ts";
import { collectCodex } from "./codex.ts";
import { collectGemini } from "./gemini.ts";
import { projects, reason, UnknownFormat } from "./shared.ts";
import { collectT3 } from "./t3.ts";

type Jobs = {
  t3: { in: { file: string }; out: Pick<Rows, "threads" | "tasks" | "mail"> };
  codex: { in: { file: string; t3: boolean }; out: { codex: Codex[]; mail: Mail[]; unread: number } };
  gemini: { in: { file: string }; out: { gemini: Gemini[]; mail: Mail[]; unread: number } };
  claude: { in: { files: Transcript[] }; out: { read: Read[]; unread: number } };
};
type Name = keyof Jobs;
type Request = { [N in Name]: { swarmsJob: N; home: string } & Jobs[N]["in"] }[Name];
type Reply = { read: number } | { done: unknown } | { failed: string };

/** How many threads read at once: enough to be quick, without taking over the computer. */
export const threads = () => Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)));

export function run<N extends Name>(job: N, home: string, input: Jobs[N]["in"], onRead: (bytes: number) => void = () => {}): Promise<Jobs[N]["out"]> {
  return new Promise((resolve, reject) => {
    // The bundle is one file, so a worker is this same program. bin.ts sends it to work().
    const worker = new Worker(new URL(import.meta.url), { execArgv: ["--disable-warning=ExperimentalWarning"], workerData: { swarmsJob: job, home, ...input } });
    worker.on("message", (reply: Reply) => {
      if ("read" in reply) onRead(reply.read);
      else if ("done" in reply) resolve(reply.done as Jobs[N]["out"]);
      else reject(new UnknownFormat(reply.failed));
    });
    worker.on("error", reject);
    worker.on("exit", (code) => reject(new Error(`reading stopped early (${code})`)));
  });
}

const request = workerData as Request | null;
export const isWorker = parentPort !== null && request !== null && typeof request === "object" && "swarmsJob" in request;

if (isWorker) {
  const { home } = request!;
  const projectOf = projects(home);
  const work = (r: Request) => {
    switch (r.swarmsJob) {
      case "t3": return collectT3(r.file, home, projectOf);
      case "codex": return collectCodex(r.file, home, projectOf, r.t3);
      case "gemini": return collectGemini(r.file, home, projectOf);
      case "claude": return readTranscripts(r.files, home, projectOf, (read) => parentPort!.postMessage({ read } satisfies Reply));
    }
  };
  try {
    parentPort!.postMessage({ done: work(request!) } satisfies Reply);
  } catch (error) {
    parentPort!.postMessage({ failed: reason(error) } satisfies Reply);
  }
}
