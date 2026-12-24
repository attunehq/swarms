// Puts what is on GitHub's main at swarms.attune.inc. It uploads a clean copy, so nothing that is
// only on this computer can go with it, and Vercel builds it there.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const run = (command: string, args: string[], cwd = import.meta.dirname) => execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

run("git", ["fetch", "--quiet", "origin", "main"]);
const commit = run("git", ["rev-parse", "origin/main"]);
const folder = mkdtempSync(join(tmpdir(), "swarms-deploy-"));
try {
  run("git", ["archive", "--output", join(folder, "main.tar"), commit]);
  run("tar", ["-xf", "main.tar"], folder);
  rmSync(join(folder, "main.tar"));
  run("vercel", ["link", "--yes", "--scope", "attunehq", "--project", "swarms"], folder);
  console.log(`Deploying ${commit.slice(0, 7)}…`);
  console.log(run("vercel", ["deploy", "--prod", "--yes", "--scope", "attunehq", "--meta", `commit=${commit}`], folder));
} finally {
  rmSync(folder, { recursive: true, force: true });
}
