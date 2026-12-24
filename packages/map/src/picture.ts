// Pictures of a map for places that can't show the page: link previews, and a poster to post.
import { MODELS } from "./format.ts";
import { DARK, EVERYTHING, FONT, paint, type Canvas2D, type Scene } from "./paint.ts";
import { facts, highlights, large, legend, sentence, spoke, who, type Facts } from "./words.ts";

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

/** From this many agents, the number is what surprises people, so it leads. */
const NUMBER_LEADS = 100_000;

/** The lines to read, biggest where they matter most, and the smaller facts that are left. */
type Line = { text: string; weight: number; size: number; /** Room above it. */ gap?: number };
type Story = { lines: Line[]; rest: [label: string, value: string][] };

/** `tall` is for the poster, which has the width for "One Sam, 40 coding agents" in one line. */
function story(g: Canvas2D, s: Scene, f: Facts, width: number, tall: boolean): Story {
  const more = highlights(f);
  const said = sentence(spoke(f)).slice(0, -1);
  const [intro, count] = [who(s.map), `${large(f.agents)} coding ${f.agents === 1 ? "agent" : "agents"}`];
  // A name too long for one line of the wide picture gets several, smaller.
  g.font = `700 54px ${FONT}`;
  const long = !tall && g.measureText(`${intro},`).width > width;
  const small = tall ? 132 : long ? 62 : 82;
  const broken = (text: string) => {
    g.font = `700 ${small}px ${FONT}`;
    return long ? wrap(g, text, width) : [text];
  };
  if (f.agents >= NUMBER_LEADS) {
    const after = tall ? 100 : 112;
    const opening = intro ? broken(intro) : [];
    g.font = `700 ${after}px ${FONT}`;
    return {
      lines: [
        ...opening.map((text) => ({ text, weight: 700, size: small })),
        { text: large(f.agents), weight: 800, size: tall ? 252 : 196, gap: 0 },
        { text: "coding agents", weight: 800, size: tall ? 160 : 124, gap: 0 },
        ...wrap(g, said, width).filter(Boolean).map((text, i) => ({ text, weight: 700, size: after, gap: i > 0 ? 0 : tall ? 42 : 56 })),
      ],
      rest: [...legend(s.map), ...more],
    };
  }
  let hook = said;
  if (!hook && more.length > 0) {
    const [label, value] = more.shift()!;
    hook = `${label}: ${value}`;
  }
  const rest = [...legend(s.map), ...more];
  if (!hook) {
    // Nothing leads, so both lines are as big as the longer one can be.
    const lines = [...(intro ? [`${intro},`] : []), count];
    const size = Math.min(...lines.map((text) => largest(g, text, 800, tall ? 252 : 196, width)));
    return { lines: lines.map((text) => ({ text, weight: 800, size })), rest };
  }
  const opening = [intro, count].filter(Boolean).join(", ");
  g.font = `700 88px ${FONT}`;
  const together = tall && g.measureText(opening).width <= width;
  const big = tall ? (together ? 252 : 220) : 196;
  const first = together ? [opening] : [...(intro ? broken(`${intro},`) : []), count];
  g.font = `800 ${big}px ${FONT}`;
  return {
    lines: [...first.map((text) => ({ text, weight: 700, size: tall && !together ? 100 : small })), ...wrap(g, hook, width).map((text) => ({ text, weight: 800, size: big }))],
    rest,
  };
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

/** Writes the lines in the block of color. */
function tell(g: Canvas2D, lines: Line[], x: number, top: number, width: number): void {
  g.fillStyle = DARK.bg;
  g.textAlign = "left";
  let y = top;
  lines.forEach(({ text, weight, size, gap }, i) => {
    // Every line has its own place whatever its length, so a long name can't push the rest out.
    y += size * 0.98 + (gap ?? (i > 0 && lines[i - 1]!.size !== size ? lines[i - 1]!.size * 0.12 : 0));
    const fitted = largest(g, text, weight, size, width);
    g.fillText(text, x - fitted * 0.03, y - (size - fitted) * 0.35);
  });
}

/**
 * The picture to post, tall so that it fills a phone. The person is the block of color at the
 * top, and their messages run down out of it.
 */
export function poster(s: Scene): Picture {
  const [width, height, margin] = [2160, 2700, 104];
  return {
    width,
    height,
    draw(g) {
      const f = facts(s.map);
      const { lines, rest } = story(g, s, f, width - margin * 2, true);
      // A team's block ends in teeth, one for each circle, and the messages run out of those.
      const teeth = s.map.whole?.team && f.messages > 0 ? 60 : 0;
      const block = teeth && f.agents < NUMBER_LEADS ? 770 : 830;
      g.fillStyle = DARK.bg;
      g.fillRect(0, 0, width, height);

      const [wide, tall] = [s.box.x1 - s.box.x0, s.box.y1 - s.box.y0];
      const [top, bottom] = [block + teeth + 130, 2470];
      const scale = Math.min((width - 80) / wide, (bottom - top) / tall);
      const down = (bottom - top - tall * scale) / 2;
      paint(g, s, { width, height, scale, middle: width / 2, top: top + down, bar: block + teeth, barWidth: teeth ? width - margin * 2 : Math.min(width * 0.8, wide * scale), weight: 2.1, zoom: 1, panX: 0, panY: 0 }, DARK, { ...EVERYTHING, bar: false });

      g.fillStyle = DARK.person;
      g.fillRect(0, 0, width, block);
      if (teeth) for (const [from, to] of s.teeth) g.fillRect(margin + from * (width - margin * 2), block - 1, (to - from) * (width - margin * 2), teeth + 1);
      tell(g, lines, margin, 84, width - margin * 2);

      rest.slice(0, 2).forEach(([label, value], i) => {
        const x = margin + i * 470;
        g.textAlign = "left";
        g.font = `500 44px ${FONT}`;
        g.fillStyle = DARK.dim;
        g.fillText(label, x, 2536);
        largest(g, value, 700, 60, 440);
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
      const { lines } = story(g, s, f, block - margin * 2, false);
      const teeth = s.map.whole?.team && f.messages > 0 ? 36 : 0;
      g.fillStyle = DARK.bg;
      g.fillRect(0, 0, width, height);

      // Turned a quarter, so what is down in the map goes right.
      const [wide, tall] = [s.box.x1 - s.box.x0, s.box.y1 - s.box.y0];
      const room = width - block;
      const [top, bottom] = [130 + teeth, room - 40];
      const scale = Math.min((height - 60) / wide, (bottom - top) / tall);
      const down = (bottom - top - tall * scale) / 2;
      g.save();
      g.translate(block, height);
      g.rotate(-Math.PI / 2);
      paint(g, s, { width: height, height: room, scale, middle: height / 2, top: top + down, bar: teeth, barWidth: teeth ? height - 80 : Math.min(height * 0.86, wide * scale), weight: 1.7, zoom: 1, panX: 0, panY: 0 }, DARK, { ...EVERYTHING, bar: false });
      g.fillStyle = DARK.person;
      if (teeth) for (const [from, to] of s.teeth) g.fillRect(40 + from * (height - 80), -1, (to - from) * (height - 80), teeth + 1);
      g.restore();

      g.fillStyle = DARK.person;
      g.fillRect(0, 0, block, height);
      tell(g, lines, margin, 62, block - margin * 2);
      g.font = `700 54px ${FONT}`;
      g.fillStyle = DARK.bg;
      g.fillText(SITE, margin, height - 76);
    },
  };
}
