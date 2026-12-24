# Swarms

See every coding agent you've run, on one map.

```sh
npx agent-swarms
```

[![A map of 18,100 agents: a dot for each one, in clusters around the agents that started them](docs/map.jpg)](https://swarms.attune.inc/k6PZ8UdcC6da)

Agents start other agents, and those start more. Swarms finds them all in the history your tools save
on your computer and draws each one as a dot. Each cluster is a swarm: one agent and everything it
started. The pink lines are the messages you sent, and the map tells you how many of your agents you
never spoke to.

The map is a page saved on your computer. To share it, run `npx agent-swarms publish` and you'll get a
link at [swarms.attune.inc](https://swarms.attune.inc).

Swarms needs Node 22.15 or newer, on macOS, Windows, or Linux.

## What it reads

| Tool | Agents | Messages you sent | Where |
| --- | --- | --- | --- |
| Claude Code | sessions, subagents, workflow agents, `claude -p` runs | yes | `~/.claude/projects` |
| Codex | sessions, subagents, `codex exec` runs, reviews, permission checks | yes | `~/.codex` |
| Antigravity | conversations and subagents | yes | `~/.gemini/antigravity-cli` |
| T3 Code | threads and subagents | yes, and messages between agents | `~/.t3/userdata` |

It never changes these files. An agent that two tools recorded is counted once. A command-line run is
assumed to have been started by the agent working in the same folder at the time.

Tools delete old sessions, and a map can only show what's left. Claude Code keeps 30 days unless you
raise `cleanupPeriodDays` in `~/.claude/settings.json`. If it has deleted some of yours, the map says so.

## Commands

```
npx agent-swarms                 Draw your map and open it, then offer to publish it
npx agent-swarms publish         Publish your map and get a link to share
npx agent-swarms delete <link>   Take a published map down
npx agent-swarms export <file>   Save this computer's records, to use in another computer's map
npx agent-swarms team <folder>   Draw one map of your whole team
```

| Option | |
| --- | --- |
| `--name <name>` | Your name or your team's, shown like "One Sam, 1,204 agents" |
| `--with <file>` | Add another computer's export. Repeat it for each computer |
| `--from <date>`, `--to <date>` | Only agents that started in this range |
| `--json` | Print the map's data instead of drawing it. The only name in it is one you give with `--name` |
| `--no-open` | Don't open anything in a browser |
| `--yes` | Publish without asking first |
| `--home-page` | When you publish, let the home page show your map too |

## Teams

Each person makes a file on their own computer. Nothing inside it says whose it is:

```sh
npx agent-swarms --json > sam.json
```

One person puts all the files in a folder and draws them as one map:

```sh
npx agent-swarms team ./everyone --name Acme
```

Each person is a circle of swarms. The pink bar is split between them by how many messages each person
sent. With more than 60 people, some share a circle. People are never named or ranked. Like your own
map, it stays on your computer unless you publish it.

## Very big maps

With up to 25,000 agents, each one gets a dot. With more, each dot stands for several, and the map shows a
sample of your swarms from the biggest to the smallest. The numbers and charts still count every agent.

## Privacy

Nothing leaves your computer unless you publish. The command has no telemetry.

**A published map includes**, for each agent:

- which agent started it, and in which week
- whether its model was Claude, Codex, Gemini, or something else
- a number for its project and a number for its computer
- how many messages you sent it

It also includes:

- which agents in different swarms messaged each other, and how many times
- which swarms are separate runs of one automation
- whether each computer is a Mac, a Windows PC, or Linux
- which weeks are missing sessions that had been deleted
- the name you typed, if any
- for a team, how many people there are, how many of them had sessions deleted, and how many messages
  each person sent, or each group of people if there are more than 60

A very big map has a sample of the agents plus the totals. To check your map's data before you publish
it, run `npx agent-swarms --json`. The format is
[`packages/map/src/format.ts`](packages/map/src/format.ts), and the site refuses anything else.

**It never includes** prompts, replies, code, titles, account names, email addresses, dates or times more
precise than the week, or the names of projects, folders, or computers.

Anyone with the link can see a published map. Links are random, search engines are asked not to list
them, and no page lists every map. The home page shows one map at random and links to it, but only if
the person who published it allowed that.

Only the computer that published a map can delete it. Deleting it also takes it off the home page. The
key that deletes it is saved on that computer in `~/.swarms/published`, and the site keeps only a hash of
the key.

The site records when each map was published, which isn't shown to anyone. It counts page views without
cookies.

Don't share these two files: the map page saved on your computer, which has project names and titles
in it (the **Show names** button displays them), and an `export`, which also has folder names.

## How it's built

- `packages/map` is the map itself: its format, its layout, and how it's drawn. The command and the
  site both use it, so your own page, the published page, and the link preview always match.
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

Some decisions, and why:

- **The site draws every map itself.** An upload has no pictures or positions, and no text except a
  short name, so nobody can use the site to host anything else.
- **A big map is a sample of whole swarms.** A dot for each of 200,000 agents is a smudge, and merging
  agents into bigger dots loses the shape of the swarms, which is what the map is for.
- **The home page never shows a stranger's name.** Anyone can type anything as a name, and nobody checks
  it. To take a map off the home page, delete `home/<id>` from the Blob store.
- **No accounts.** The only thing an account would be for is deleting a map, and a random key does that.
- **Maps with more than 8,000 swarms use a simpler layout.** The usual one would take minutes, and since
  anyone can publish, that would tie up the site.
- **Vercel has no access to this repository.** Its GitHub app would need administration rights, and this
  repository releases a command that people run on their own computers.
- **The site lives here** rather than with Attune's other sites, because it shares its drawing code
  with the command.

## License

[Apache-2.0](LICENSE). Made by [Attune](https://attune.inc).
