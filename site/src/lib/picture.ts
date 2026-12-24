// Turns the shared drawings into image files. JPEG, because a PNG of this many dots is larger
// than Vercel lets a function send, and than some sites accept for a link's picture.
import { card, poster, scene, type Canvas2D, type Picture } from "@swarms/map";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import latin from "@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2?inline";
import latinExt from "@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-ext-wght-normal.woff2?inline";
import type { Saved } from "./store.ts";

for (const font of [latin, latinExt]) GlobalFonts.register(Buffer.from(font.slice(font.indexOf(",") + 1), "base64"), "Hanken Grotesk");

/** The font has Latin letters only. A picture leaves out a name it would draw as empty boxes. */
const drawable = (name: string) => (/^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]*$/u.test(name) ? name : "");

export function draw(kind: "card" | "poster", { map, layout }: Pick<Saved, "map" | "layout">): Promise<Buffer> {
  const drawing: Picture = { card, poster }[kind](scene({ ...map, name: drawable(map.name) }, layout));
  const canvas = createCanvas(drawing.width, drawing.height);
  drawing.draw(canvas.getContext("2d") as unknown as Canvas2D);
  return canvas.encode("jpeg", 90);
}
