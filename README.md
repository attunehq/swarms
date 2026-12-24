# Swarms

See every coding agent you've run, on one map.

```sh
npx agent-swarms
```

[![A map of 18,100 agents: a dot for each one, in clusters around the agents that started them](docs/map.jpg)](https://swarms.attune.inc/k6PZ8UdcC6da)

An agent starts other agents, and those start more. Swarms finds them all in what your tools already
saved on your computer, and draws a dot for each one. Every cluster is a swarm: one agent and
everything it started. The pink lines are the messages you sent,
and the map tells you how many of your agents you never spoke to.

The map opens as a page on your own computer. If you want to show someone, `npx agent-swarms publish`
gives you a link at [swarms.attune.inc](https://swarms.attune.inc).

It needs Node 22.15 or newer, on macOS, Windows, or Linux.

## What it reads

| Tool | Agents | Messages you sent | Where |
| --- | --- | --- | --- |
| Claude Code | sessions, subagents, workflow agents, `claude -p` runs | yes | `~/.claude/projects` |
| Codex | sessions, subagents, `codex exec` runs, reviews, permission checks | yes | `~/.codex` |
| Antigravity | conversations and subagents | yes | `~/.gemini/antigravity-cli` |
| T3 Code | threads and subagents | yes, and messages between agents | `~/.t3/userdata` |

It never changes these files. An agent that two tools recorded is counted once. A command-line run
joins the agent that was working in the same folder at the time.

Tools delete old sessions, so a map can only show what is left. Claude Code keeps 30 days unless you
raise `cleanupPeriodDays` in `~/.claude/settings.json`. When it has deleted some of yours, the map says so.

## Commands

```
npx agent-swarms                 Draw your map and open it, then offer to publish it
npx agent-swarms publish         Publish your map and get a link to share
npx agent-swarms delete <link>   Take a published map down
npx agent-swarms export <file>   Save this computer's records, to combine on another
```

| Option | |
| --- | --- |
| `--name <name>` | What to call you on the map, like "One Sam, 1,204 agents" |
| `--with <file>` | Add another computer's export. Use it once for each computer |
| `--from <date>`, `--to <date>` | Only agents that started in this range |
| `--json` | Print exactly what publishing would upload, and stop |
| `--no-open` | Don't open anything in a browser |
| `--yes` | Publish without asking first |

## Privacy

Nothing leaves your computer until you publish. There is no telemetry in the command.

**A published map holds** a list of agents. For each one: which agent started it, which kind of model
it was (Claude, Codex, Gemini, or other), the week it started, a number for its project, a number for
its computer, and how many messages you sent it. It also holds which agents in different swarms sent
each other messages and how many, which swarms are one automation's separate runs, whether each
computer is a Mac, a Windows PC, or Linux, and the name you typed, if any. To read yours before you
publish it, run `npx agent-swarms --json`. The format is
[`packages/map/src/format.ts`](packages/map/src/format.ts), and the site refuses anything else.

**It never holds** prompts, replies, code, titles, exact times, or the names of projects, folders, or
computers.

Anyone with the link can see a published map. Links are long and random, search engines are asked not
to list them, and there is no page that lists maps. The key that deletes a map is made on your computer and saved in
`~/.swarms/published` on the computer that published it, and the site keeps only a hash of it.
The site counts page views without cookies.

Two files are private, so don't share them: the map page on your own computer, which has project names
and titles behind its **Names** button, and an `export`, which also has folder names.

## How it's built

- `packages/map` is the map itself: its format, its layout, and how it's drawn. The command and the
  site both use it, so your own page, the published one, and a link's preview always match.
- `packages/cli` is the `agent-swarms` command: a reader for each tool, and the rules for what counts.
- `site` is swarms.attune.inc, on Vercel. `npm run deploy` uploads `main`, and Vercel builds it.

```sh
npm install
npm run check                                    # types, tests, and builds
npm run dev -w @swarms/site                      # the site, which keeps maps in site/.maps
SWARMS_SITE=http://localhost:4321 npm run dev -w agent-swarms -- publish
```

To release the command, set the version in `packages/cli/package.json`, merge, and push a tag like
`v0.2.0`.

A few decisions, and why:

- **The site draws every map itself.** An upload has no pictures, positions, or text besides a short
  name, so a stranger can't use the site to host anything else.
- **No accounts.** A random key does the one thing an account would be for, which is deleting a map.
- **Maps with more than 8,000 swarms use a simpler layout.** Letting that many settle would take
  minutes, and anyone may publish.
- **Vercel has no access to this repository.** Its GitHub app would need administration rights, on a
  repository that releases a command people run on their own computers.
- **The site lives here** rather than with Attune's other sites, because it shares its drawing code
  with the command.

## License

[Apache-2.0](LICENSE). Made by [Attune](https://attune.inc).
