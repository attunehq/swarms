// Builds what npm gets: the program, the file that starts it, and the page it opens.
import { build } from "esbuild";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { version } = JSON.parse(readFileSync(here("package.json"), "utf8")) as { version: string };
mkdirSync(here("dist"), { recursive: true });

await build({
  entryPoints: [here("src/bin.ts")], outfile: here("dist/swarms.js"), bundle: true,
  platform: "node", format: "esm", target: "node22", define: { VERSION: JSON.stringify(version) },
});
copyFileSync(here("src/start.js"), here("dist/start.js"));
chmodSync(here("dist/start.js"), 0o755);

const page = await build({ entryPoints: [here("src/page.ts")], bundle: true, write: false, minify: true, format: "iife", target: "es2022" });
const font = readFileSync(createRequire(import.meta.url).resolve("@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2")).toString("base64");
const face = `@font-face { font-family: "Hanken Grotesk"; font-weight: 100 900; src: url(data:font/woff2;base64,${font}) format("woff2"); }\n`;
const css = readFileSync(createRequire(import.meta.url).resolve("@swarms/map/viewer.css"), "utf8");
writeFileSync(
  here("dist/page.html"),
  readFileSync(here("src/page.html"), "utf8")
    .replace("/*STYLE*/", () => face + css)
    .replace("/*SCRIPT*/", () => page.outputFiles[0]!.text.replaceAll("</script", "<\\/script")),
);

// npm shows the repository's own README, whose links are relative to the repository.
const repository = "https://github.com/attunehq/swarms";
const readme = readFileSync(here("../../README.md"), "utf8")
  .replaceAll("](docs/", "](https://raw.githubusercontent.com/attunehq/swarms/main/docs/")
  .replace(/\]\((?!https?:|#)/g, `](${repository}/blob/main/`);
writeFileSync(here("README.md"), readme);
copyFileSync(here("../../LICENSE"), here("LICENSE"));
