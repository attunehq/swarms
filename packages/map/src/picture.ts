// Pictures of a map for places that can't show the page: link previews, and a poster to post.
import { MODELS } from "./format.ts";
import { DARK, EVERYTHING, FONT, paint, type Canvas2D, type Scene } from "./paint.ts";
import { facts, headline, highlights, number, plural, sentence, spoke } from "./words.ts";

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
      g.fillStyle = DARK.bg;
      g.fillRect(0, 0, width, height);

      const [wide, tall] = [s.box.x1 - s.box.x0, s.box.y1 - s.box.y0];
      const [top, bottom] = [block + 130, 2484];
      const scale = Math.min((width - 80) / wide, (bottom - top) / tall, 17);
      const down = (bottom - top - tall * scale) / 2;
      const barWidth = Math.min(width * 0.8, wide * scale);
      paint(g, s, { width, height, scale, middle: width / 2, top: top + down, bar: block, barWidth, weight: 2.1, zoom: 1, panX: 0, panY: 0 }, DARK, { ...EVERYTHING, bar: false });

      g.fillStyle = DARK.person;
      g.fillRect(0, 0, width, block);
      g.fillStyle = DARK.bg;
      g.textAlign = "left";
      const said = sentence(spoke(f)).slice(0, -1);
      const room = width - margin * 2;
      if (said) {
        largest(g, headline(s.map, f), 700, 150, room);
        g.fillText(headline(s.map, f), margin, 238);
        g.font = `800 252px ${FONT}`;
        wrap(g, said, room).forEach((line, i) => g.fillText(line, margin - 8, 480 + i * 246));
      } else {
        const lines = [...(s.map.name ? [`One ${s.map.name},`] : []), plural(f.agents, "agent")];
        lines.forEach((line, i) => {
          largest(g, line, 800, 290, room);
          g.fillText(line, margin - 8, block / 2 + 100 + (i - (lines.length - 1) / 2) * 290);
        });
      }

      highlights(s.map, f).forEach(([label, value], i) => {
        g.textAlign = "left";
        g.font = `500 44px ${FONT}`;
        g.fillStyle = DARK.dim;
        g.fillText(label, margin + i * 540, 2542);
        g.font = `700 66px ${FONT}`;
        g.fillStyle = DARK.ink;
        g.fillText(value, margin + i * 540, 2616);
      });
      g.textAlign = "right";
      g.font = `700 52px ${FONT}`;
      g.fillStyle = DARK.ink;
      g.fillText(SITE, width - margin, 2616);
      g.font = `500 44px ${FONT}`;
      let x = width - margin;
      for (const [m, name] of [...MODELS.entries()].reverse()) {
        if (f.byModel[m] === 0) continue;
        g.fillStyle = DARK.dim;
        g.fillText(name, x, 2542);
        x -= g.measureText(name).width + 28;
        g.fillStyle = DARK.models[m];
        g.beginPath();
        g.arc(x, 2527, 15, 0, 7);
        g.fill();
        x -= 46;
      }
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
      const said = sentence(spoke(f)).slice(0, -1);
      g.font = `${said ? 600 : 500} ${said ? 62 : 46}px ${FONT}`;
      g.fillStyle = said ? DARK.person : DARK.dim;
      if (said || f.swarms > 0) g.fillText(said || [plural(f.swarms, "swarm"), f.alone > 0 && `${number(f.alone)} working alone`].filter(Boolean).join(", "), left, y + 74);
      g.font = `600 42px ${FONT}`;
      g.fillStyle = DARK.ink;
      g.fillText(SITE, left, height - 84);
    },
  };
}
