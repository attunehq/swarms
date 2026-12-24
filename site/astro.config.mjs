// @ts-check
import vercel from "@astrojs/vercel";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://swarms.attune.inc",
  output: "server",
  trailingSlash: "never",
  // Laying out the biggest map a person can publish takes a while.
  adapter: vercel({ maxDuration: 120 }),
  devToolbar: { enabled: false },
  // The canvas is a native module, which can't be bundled.
  vite: { ssr: { external: ["@napi-rs/canvas"] } },
});
