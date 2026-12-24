// The facts read from one computer. No prompt, reply, or message text ever goes in a record.
import type { Computer } from "@swarms/map";

/** A T3 Code thread. `parent` is set only when another thread started it as a subagent. */
export type Thread = {
  id: string;
  t: string;
  end: string | null;
  parent: string | null;
  title: string;
  project: string | null;
  root: string | null;
  by: string;
  provider: string | null;
  model: string | null;
  /** The folder it worked in, when it has one of its own. */
  tree: string | null;
  /** A run started, or it replied. */
  ran: boolean;
  /** The ids that Claude Code or Codex gave the sessions behind it. */
  native: string[];
};

/** T3 Code's record of a subagent it saw start. `native` is the id its own tool gave it. */
export type Task = { id: string; t: string | null; thread: string; child: string | null; native: string | null };

export type Codex = {
  id: string;
  t: string;
  end: string;
  kind: "interactive" | "exec" | "review" | "guardian" | "subagent";
  /** The app that started it, if that wasn't Codex. */
  app: string | null;
  parent: string | null;
  model: string | null;
  cwd: string | null;
  project: string | null;
  title: string | null;
  /** It did work of its own. Null when its log is gone and nothing else says. */
  worked: boolean | null;
  /** It only named something, or checked that a model answers. */
  helper: boolean;
};

export type Claude = {
  id: string;
  t: string;
  end: string;
  kind: "session" | "subagent" | "workflow";
  /** The session it belongs to; its own id for a session. */
  session: string;
  /** The subagent that started it, when that wasn't the session itself. */
  parent: string | null;
  model: string | null;
  cwd: string | null;
  project: string | null;
  title: string | null;
  /** How the session was started: cli, sdk-ts, claude-vscode, and so on. */
  entry: string | null;
  worked: boolean;
  helper: boolean;
};

/** A conversation in Google's Antigravity. */
export type Gemini = {
  id: string;
  t: string;
  end: string;
  parent: string | null;
  cwd: string | null;
  project: string | null;
  title: string | null;
  /** A person talked to it, so a command line didn't start it. */
  typed: boolean;
};

/** Who a message came from. `automatic` ones are written by a tool, not by a person or an agent. */
export type SenderKind = "person" | "agent" | "automatic";
/** Messages that one session or thread received from one sender on one day. */
export type Mail = { to: string; day: string; kind: SenderKind; from: string | null; n: number };

export type Rows = { threads: Thread[]; tasks: Task[]; codex: Codex[]; claude: Claude[]; gemini: Gemini[]; mail: Mail[] };
export const emptyRows = (): Rows => ({ threads: [], tasks: [], codex: [], claude: [], gemini: [], mail: [] });

/** One computer's records, as `swarms export` writes them. */
export type Records = {
  v: 1;
  id: string;
  computer: Computer;
  rows: Rows;
  /** Sessions that ended before this moment had been deleted. Null when there's no sign of any; older exports don't say. */
  deletedBefore?: string | null;
};
