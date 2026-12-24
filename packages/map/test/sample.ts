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
