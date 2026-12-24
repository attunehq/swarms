import type { SwarmMap } from "../src/index.ts";

/** Two swarms in one project and a lone agent in another. */
export const sample = (): SwarmMap => ({
  v: 1,
  name: "Sam",
  start: "2026-10-05",
  weeks: 3,
  partialBefore: 1,
  computers: ["mac", "windows"],
  agents: {
    parent: [-1, 0, 0, 2, -1, -1],
    computer: [0, 0, 0, 0, 1, 0],
    model: [0, 1, 0, 1, 2, 3],
    project: [0, 0, 0, 0, 0, 1],
    week: [0, 0, 1, 1, 2, 2],
    messages: [4, 0, 0, 0, 1, 0],
  },
  grouped: [0],
  links: [[0, 4, 2]],
});

/** `n` agents that each worked alone. */
export const alone = (n: number, projects = 1): SwarmMap => {
  const fill = (of: (i: number) => number) => Array.from({ length: n }, (_, i) => of(i));
  return {
    ...sample(),
    weeks: 1,
    partialBefore: 0,
    agents: { parent: fill(() => -1), computer: fill(() => 0), model: fill((i) => i % 4), project: fill((i) => i % projects), week: fill(() => 0), messages: fill(() => 0) },
    grouped: [],
    links: [],
  };
};

/** Someone busy, made up: a few big swarms, many small ones, and agents alone, in `projects` projects. */
export function busy(n: number, { seed = 1, projects = 8, weeks = 10, name = "", start = "2026-10-05" } = {}): SwarmMap {
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  random();
  const agents: SwarmMap["agents"] = { parent: [], computer: [], model: [], project: [], week: [], messages: [] };
  const links: SwarmMap["links"] = [];
  const kinds: number[] = [];
  const mostly = Math.floor(random() * 2);
  while (agents.parent.length < n) {
    const center = agents.parent.length;
    const size = Math.min(n - center, random() < 0.25 ? 1 : Math.ceil(2 + 60 * random() ** 5 * (random() < 0.02 ? 20 : 1)));
    const [project, week] = [Math.floor(projects * random() ** 2), Math.floor(weeks * random() ** 0.6)];
    for (let k = 0; k < size; k++) {
      agents.parent.push(k === 0 ? -1 : random() < 0.85 ? center : center + Math.floor(random() * k));
      agents.computer.push(week % 2);
      agents.model.push(random() < 0.7 ? mostly : Math.floor(random() * 4));
      agents.project.push(project);
      agents.week.push(week);
      agents.messages.push(k === 0 && random() < 0.8 ? Math.ceil(40 * random() ** 4) : random() < 0.02 ? 1 : 0);
    }
    if (kinds.length > 0 && random() < 0.13) links.push([kinds[Math.floor(random() * kinds.length)]!, center, Math.ceil(30 * random() ** 4)]);
    kinds.push(center);
  }
  return { v: 1, name, start, weeks, partialBefore: 0, computers: ["mac", "linux"], agents, grouped: [], links };
}
