// The map the home page starts with: Jess's, who made Swarms.
import type { Layout, SwarmMap } from "@swarms/map";
import data from "./example.json" with { type: "json" };

export default data as unknown as { map: SwarmMap; layout: Layout };
export const EXAMPLE_ID = "k6PZ8UdcC6da";
