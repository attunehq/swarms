// Pictures of a map for places that can't show the page: link previews, and a poster to post.
import { MODELS } from "./format.ts";
import { DARK, EVERYTHING, fit, FONT, paint, type Canvas2D, type Scene } from "./paint.ts";
import { facts, headline, lead, number, plural, whose } from "./words.ts";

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

/** What the colors and lines mean, and how many there are of each. */
function key(s: Scene, mine = false): { color: string; text: string; line: boolean }[] {
  const f = facts(s.map);
  return [
    ...MODELS.flatMap((name, m) => (f.byModel[m]! > 0 ? [{ color: DARK.models[m]!, text: `${name} (${number(f.byModel[m]!)})`, line: false }] : [])),
    ...(f.messages > 0 ? [{ color: DARK.person, text: `${whose(s.map.name, mine)} messages (${number(f.messages)})`, line: true }] : []),
    ...(f.links > 0 ? [{ color: DARK.link, text: "Messages between swarms", line: true }] : []),
  ];
}

/** Draws the key on as many lines as it needs, and says where the last one is. */
function drawKey(g: Canvas2D, s: Scene, x: number, y: number, width: number, size: number): number {
  g.font = `500 ${size}px ${FONT}`;
  g.textAlign = "left";
  let [at, row] = [x, y];
  for (const { color, text, line } of key(s)) {
    const mark = line ? size * 1.45 : size * 0.8;
    const wide = mark + size * 0.45 + g.measureText(text).width;
    if (at > x && at + wide > x + width) [at, row] = [x, row + size * 1.7];
    g.fillStyle = color;
    g.beginPath();
    if (line) g.roundRect(at, row - size * 0.45, mark, size * 0.2, size * 0.1);
    else g.arc(at + mark / 2, row - size * 0.35, mark / 2, 0, 7);
    g.fill();
    g.fillStyle = DARK.dim;
    g.fillText(text, at + mark + size * 0.45, row);
    at += wide + size * 1.3;
  }
  return row;
}

/** The whole map with its title and key, tall like the page. */
export function poster(s: Scene): Picture {
  const [width, k] = [2400, 2];
  const view = fit(s, width, k);
  const [margin, top] = [40 * k, 236 * k];
  return {
    width,
    height: top + view.height + 84 * k,
    draw(g) {
      g.fillStyle = DARK.bg;
      g.fillRect(0, 0, width, top + view.height + 84 * k);
      g.textAlign = "left";
      g.fillStyle = DARK.ink;
      const title = headline(s.map);
      largest(g, title, 700, 60 * k, width - margin * 2);
      g.fillText(title, margin, 112 * k);
      g.font = `400 ${21 * k}px ${FONT}`;
      wrap(g, lead(s.map), 760 * k).forEach((line, i) => g.fillText(line, margin, (156 + i * 30) * k));
      g.save();
      g.translate(0, top);
      paint(g, s, view, DARK, EVERYTHING);
      g.restore();
      const last = drawKey(g, s, margin, top + view.height + 44 * k, width - margin * 2 - 260 * k, 16 * k);
      g.font = `600 ${18 * k}px ${FONT}`;
      g.textAlign = "right";
      g.fillStyle = DARK.ink;
      g.fillText(SITE, width - margin, last);
    },
  };
}

/** The picture that X, Bluesky, LinkedIn, Slack, and the rest show for a link. */
export function card(s: Scene): Picture {
  const [width, height] = [2400, 1260];
  return {
    width,
    height,
    draw(g) {
      g.fillStyle = DARK.bg;
      g.fillRect(0, 0, width, height);
      const f = facts(s.map);
      const [left, column, mapWidth] = [88, 880, 1400];
      const [wide, tall] = [s.box.x1 - s.box.x0, s.box.y1 - s.box.y0];
      const top = f.messages > 0 ? 132 : 40;
      const scale = Math.min((mapWidth - 40) / wide, (height - top - 32) / tall, 14);
      const down = Math.max(0, (height - tall * scale - top - 32) / 2);
      g.save();
      g.translate(width - mapWidth, down);
      const barWidth = Math.min(mapWidth * 0.46, wide * scale * 0.7);
      paint(g, s, { width: mapWidth, height, scale, middle: mapWidth / 2, top, bar: 62, barWidth, weight: 1.7, zoom: 1, panX: 0, panY: 0 }, DARK, EVERYTHING);
      g.restore();

      g.textAlign = "left";
      g.fillStyle = DARK.ink;
      const lines = [...(s.map.name ? [`One ${s.map.name},`] : []), number(f.agents), f.agents === 1 ? "agent" : "agents"];
      // A long name shrinks its own line, not the number.
      const sizes = lines.map((line) => largest(g, line, 700, 190, column));
      let y = (height - sizes.reduce((a, b) => a + b)) / 2 - 30;
      lines.forEach((line, i) => {
        g.font = `700 ${sizes[i]}px ${FONT}`;
        g.fillText(line, left - sizes[i]! * 0.03, (y += sizes[i]!) - sizes[i]! * 0.2);
      });
      g.font = `500 46px ${FONT}`;
      g.fillStyle = DARK.dim;
      if (f.swarms > 0) g.fillText([plural(f.swarms, "swarm"), f.alone > 0 && `${number(f.alone)} working alone`].filter(Boolean).join(", "), left, y + 62);
      g.font = `600 42px ${FONT}`;
      g.fillStyle = DARK.ink;
      g.fillText(SITE, left, height - 84);
    },
  };
}
