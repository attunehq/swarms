// Pictures of a map for places that can't show the page: link previews, and a poster to post.
import { MODELS } from "./format.ts";
import { DARK, EVERYTHING, FONT, paint, type Canvas2D, type Scene } from "./paint.ts";
import { facts, highlights, plural, sentence, spoke, type Facts } from "./words.ts";

export type Picture = { width: number; height: number; draw: (g: Canvas2D) => void };
export const SITE = "swarms.attune.inc";

function wrap(g: Canvas2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const longer = lines.length > 0 ? `${lines.at(-1)} ${word}` : word;
    if (lines.length > 0 && g.measureText(longer).width <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** Sets the biggest font that fits a line in a width. */
function largest(g: Canvas2D, text: string, weight: number, size: number, width: number): number {
  g.font = `${weight} ${size}px ${FONT}`;
  const fitted = Math.min(size, Math.floor((size * width) / g.measureText(text).width));
  g.font = `${weight} ${fitted}px ${FONT}`;
  return fitted;
}

/** "One Sam," and "40 coding agents", for people who have never heard of any of this. */
const who = (s: Scene, f: Facts) => [...(s.map.name ? [`One ${s.map.name},`] : []), plural(f.agents, "coding agent")];

/** The one thing to read, and the smaller facts that are left. */
function story(s: Scene, f: Facts): { hook: string; rest: [label: string, value: string][] } {
  const rest = highlights(s.map, f);
  const said = sentence(spoke(f)).slice(0, -1);
  if (said || rest.length === 0) return { hook: said, rest };
  const [label, value] = rest[0]!;
  return { hook: `${label}: ${value}`, rest: rest.slice(1) };
}

/** Which color is which model, ending at a point on the right. */
function models(g: Canvas2D, f: Facts, right: number, y: number, size: number): void {
  g.textAlign = "right";
  g.font = `500 ${size}px ${FONT}`;
  let x = right;
  for (const [m, name] of [...MODELS.entries()].reverse()) {
    if (f.byModel[m] === 0) continue;
    g.fillStyle = DARK.dim;
    g.fillText(name, x, y);
    x -= g.measureText(name).width + size * 0.64;
    g.fillStyle = DARK.models[m];
    g.beginPath();
    g.arc(x, y - size * 0.34, size * 0.34, 0, 7);
    g.fill();
    x -= size;
  }
}

type Block = { x: number; y: number; width: number; small: number; big: number };
/** Writes in the block of color: who, then the hook as big as it goes. Without a hook, who is the big part. */
function tell(g: Canvas2D, who: string[], hook: string, { x, y, width, small, big }: Block): void {
  g.fillStyle = DARK.bg;
  g.textAlign = "left";
  // Every line has its own place whatever its length, so a long name can't push the rest out.
  const put = (line: string, weight: number, size: number) => {
    y += size * 0.98;
    const fitted = largest(g, line, weight, size, width);
    g.fillText(line, x - fitted * 0.03, y - (size - fitted) * 0.35);
  };
  for (const line of who) put(line, hook ? 700 : 800, hook ? small : big);
  if (!hook) return;
  y += small * 0.12;
  g.font = `800 ${big}px ${FONT}`;
  for (const line of wrap(g, hook, width)) put(line, 800, big);
}

/**
 * The picture to post, tall so that it fills a phone. The person is the block of color at the
 * top, and their messages run down out of it.
 */
export function poster(s: Scene): Picture {
  const [width, height, margin, block] = [2160, 2700, 104, 830];
  return {
    width,
    height,
    draw(g) {
      const f = facts(s.map);
      const { hook, rest } = story(s, f);
      g.fillStyle = DARK.bg;
      g.fillRect(0, 0, width, height);

      const [wide, tall] = [s.box.x1 - s.box.x0, s.box.y1 - s.box.y0];
      const [top, bottom] = [block + 130, 2470];
      const scale = Math.min((width - 80) / wide, (bottom - top) / tall);
      const down = (bottom - top - tall * scale) / 2;
      paint(g, s, { width, height, scale, middle: width / 2, top: top + down, bar: block, barWidth: Math.min(width * 0.8, wide * scale), weight: 2.1, zoom: 1, panX: 0, panY: 0 }, DARK, { ...EVERYTHING, bar: false });

      g.fillStyle = DARK.person;
      g.fillRect(0, 0, width, block);
      tell(g, hook ? [who(s, f).join(" ")] : who(s, f), hook, { x: margin, y: hook ? 84 : 120, width: width - margin * 2, small: 132, big: 252 });

      rest.forEach(([label, value], i) => {
        const x = margin + i * 470;
        g.textAlign = "left";
        g.font = `500 44px ${FONT}`;
        g.fillStyle = DARK.dim;
        g.fillText(label, x, 2536);
        g.font = `700 60px ${FONT}`;
        g.fillStyle = DARK.ink;
        g.fillText(value, x, 2614);
      });
      models(g, f, width - margin, 2536, 44);
      g.textAlign = "right";
      g.font = `700 60px ${FONT}`;
      g.fillStyle = DARK.person;
      g.fillText(`Make yours: ${SITE}`, width - margin, 2614);
    },
  };
}

/**
 * The picture that X, Bluesky, LinkedIn, Slack, and the rest show for a link: the tall one on
 * its side, so the messages run out of the person to the right.
 */
export function card(s: Scene): Picture {
  const [width, height, margin, block] = [2400, 1260, 84, 1000];
  return {
    width,
    height,
    draw(g) {
      const f = facts(s.map);
      const { hook } = story(s, f);
      g.fillStyle = DARK.bg;
      g.fillRect(0, 0, width, height);

      // Turned a quarter, so what is down in the map goes right.
      const [wide, tall] = [s.box.x1 - s.box.x0, s.box.y1 - s.box.y0];
      const room = width - block;
      const [top, bottom] = [130, room - 40];
      const scale = Math.min((height - 60) / wide, (bottom - top) / tall);
      const down = (bottom - top - tall * scale) / 2;
      g.save();
      g.translate(block, height);
      g.rotate(-Math.PI / 2);
      paint(g, s, { width: height, height: room, scale, middle: height / 2, top: top + down, bar: 0, barWidth: Math.min(height * 0.86, wide * scale), weight: 1.7, zoom: 1, panX: 0, panY: 0 }, DARK, { ...EVERYTHING, bar: false });
      g.restore();

      g.fillStyle = DARK.person;
      g.fillRect(0, 0, block, height);
      tell(g, who(s, f), hook, { x: margin, y: 62, width: block - margin * 2, small: 82, big: 196 });
      g.font = `700 54px ${FONT}`;
      g.fillStyle = DARK.bg;
      g.fillText(SITE, margin, height - 76);
    },
  };
}
