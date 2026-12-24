// The map on the landing page: Jess's, who made Swarms.
import type { Layout, SwarmMap } from "@swarms/map";
import data from "./example.json" with { type: "json" };

export default data as unknown as { map: SwarmMap; layout: Layout };
