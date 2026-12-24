// Packs the command, installs it in an empty folder the way npm would, and runs it for a person
// with one Claude Code session.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SwarmMap } from "@swarms/map";

const here = import.meta.dirname;
const folder = mkdtempSync(join(tmpdir(), "swarms-try-"));
try {
  const home = join(folder, "home");
  const session = join(home, ".claude", "projects", "-app");
  mkdirSync(session, { recursive: true });
  const line = (type: string, message: object) => JSON.stringify({ timestamp: "2026-12-01T12:00:00.000Z", type, uuid: type, entrypoint: "cli", cwd: join(home, "app"), message });
  writeFileSync(join(session, "s1.jsonl"), [line("user", { content: "hello" }), line("assistant", { model: "claude-opus-5-6", usage: {} })].join("\n"));

  const [{ filename }] = JSON.parse(execSync("npm pack --json --ignore-scripts --pack-destination " + JSON.stringify(folder), { cwd: here, encoding: "utf8" })) as [{ filename: string }];
  writeFileSync(join(folder, "package.json"), "{}");
  execSync(`npm install --no-audit --no-fund ./${filename}`, { cwd: folder, stdio: "pipe" });
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: "", CODEX_HOME: "", T3CODE_HOME: "", SWARMS_HOME: "" };
  for (const key of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "T3CODE_HOME", "SWARMS_HOME"]) delete (env as NodeJS.ProcessEnv)[key];
  const run = (args: string) => execSync(`npx --no-install agent-swarms ${args}`, { cwd: folder, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

  const map = JSON.parse(run("--json --name Sam")) as SwarmMap;
  assert.deepEqual([map.name, map.agents.parent, map.agents.messages], ["Sam", [-1], [1]]);
  run("--no-open");
  assert.match(readFileSync(join(home, ".swarms", "map.html"), "utf8"), /"messages":\[1\]/);
  assert.throws(() => run("--from 2020-01-01 --to 2020-01-02"), "there is nothing to draw in that range");
  assert.throws(() => run("publish"), "publishing asks first, and here nobody can answer");
  mkdirSync(join(folder, "our team"));
  writeFileSync(join(folder, "our team", "sam.json"), JSON.stringify(map));
  writeFileSync(join(folder, "our team", "ada.json"), JSON.stringify({ ...map, name: "Ada", agents: { ...map.agents, messages: [7] } }));
  const team = JSON.parse(run('team "our team" --json --name Acme')) as SwarmMap;
  assert.deepEqual([team.name, team.whole?.team?.people, team.whole?.messages], ["Acme", 2, 8]);
  run('team "our team" --no-open');
  assert.match(readFileSync(join(home, ".swarms", "team.html"), "utf8"), /"redo":"npx agent-swarms team \\"[^"]*our team\\""/);
  console.log("The packed command works.");
} finally {
  rmSync(folder, { recursive: true, force: true });
}
