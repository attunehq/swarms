// Draws a map on a canvas. The browser and the server's pictures both use this, so a link's
// preview always looks like the page behind it.
import { MODELS, type SwarmMap } from "./format.ts";
import { centers, dotSizes, type Layout } from "./layout.ts";
import { who } from "./words.ts";

export type Palette = { models: [string, string, string, string]; person: string; link: string; ink: string; dim: string; line: string; bg: string };
export const LIGHT: Palette = { models: ["#f47230", "#257de0", "#00b894", "#8b8e96"], person: "#c2185b", link: "#2b3350", ink: "#17181c", dim: "#5d6068", line: "#dfe0e4", bg: "#ffffff" };
export const DARK: Palette = { models: ["#e76624", "#338ced", "#00a888", "#7d8089"], person: "#ff6fa5", link: "#c9cee0", ink: "#f0f0ee", dim: "#a3a6ad", line: "#2c2e35", bg: "#101114" };

export type Scene = {
  map: SwarmMap;
  layout: Layout;
  center: number[];
  size: number[];
  box: { x0: number; x1: number; y0: number; y1: number };
  /** The bar that messages come out of, as fractions of its width: whole for one person, and a tooth for each circle of a team. */
  teeth: [from: number, to: number][];
  /** Where on the bar each agent's messages come from. Only for agents that have some. */
  starts: number[];
};

/** A tooth is as wide as its circle's share of the messages, in the order the circles sit. */
function bite({ agents, whole }: SwarmMap, x: number[]): Pick<Scene, "teeth" | "starts"> {
  const circles = whole!.team!.circles.map(({ messages }) => ({ messages, x: 0, dots: 0, to: [] as number[] }));
  agents.project.forEach((c, i) => {
    circles[c]!.x += x[i]!;
    circles[c]!.dots++;
    if (agents.messages[i]! > 0) circles[c]!.to.push(i);
  });
  const sent = circles.filter((c) => c.messages > 0 && c.dots > 0).sort((a, b) => a.x / a.dots - b.x / b.dots);
  const total = sent.reduce((n, c) => n + c.messages, 0);
  const gap = sent.length < 20 ? 0.012 : 0.0046;
  const thinnest = 0.002;
  const room = 1 - gap * (sent.length - 1) - thinnest * sent.length;
  const teeth: Scene["teeth"] = [];
  const starts: number[] = [];
  let at = 0;
  for (const circle of sent) {
    const width = thinnest + (room * circle.messages) / total;
    const share = width / circle.to.reduce((n, i) => n + Math.sqrt(agents.messages[i]!), 0);
    let used = at;
    for (const i of circle.to.sort((a, b) => x[a]! - x[b]! || a - b)) {
      const wide = share * Math.sqrt(agents.messages[i]!);
      starts[i] = used + wide / 2;
      used += wide;
    }
    teeth.push([at, at + width]);
    at += width + gap;
  }
  return { teeth, starts };
}

export function scene(map: SwarmMap, layout: Layout): Scene {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const x of layout.x) [x0, x1] = [Math.min(x0, x), Math.max(x1, x)];
  for (const y of layout.y) [y0, y1] = [Math.min(y0, y), Math.max(y1, y)];
  // A few dots would otherwise be blown up until they fill the page.
  const [wide, tall] = [Math.max(8, (110 - (x1 - x0)) / 2), Math.max(8, (56 - (y1 - y0)) / 2)];
  const box = { x0: x0 - wide, x1: x1 + wide, y0: y0 - tall, y1: y1 + tall };
  const bar: Pick<Scene, "teeth" | "starts"> = map.whole?.team ? bite(map, layout.x) : { teeth: [[0, 1]], starts: layout.x.map((x) => (x - box.x0) / (box.x1 - box.x0)) };
  return { map, layout, center: centers(map), size: dotSizes(map), box, ...bar };
}

/** Where the map sits on a canvas: `scale` is pixels per layout unit before zooming. */
export type View = {
  width: number;
  height: number;
  scale: number;
  /** The middle of the map, in pixels from the left. */
  middle: number;
  /** Where the map's top edge goes, and where the person's bar goes above it. */
  top: number;
  bar: number;
  barWidth: number;
  /** Multiplies line widths and the bar's label, for pictures drawn larger than a screen. */
  weight: number;
  zoom: number;
  panX: number;
  panY: number;
};

/** The size and place of a whole map in a given width, on a screen or in a picture. */
export function fit(s: Scene, width: number, weight = 1): View {
  const css = width / weight;
  const small = css < 600;
  const person = s.map.agents.messages.some((n) => n > 0);
  const top = (person ? (small ? 64 : 92) : 10) * weight;
  // A team's bar is split between its people, so it needs the room.
  const [share, most] = s.map.whole?.team ? [0.88, 1040] : [0.5, 520];
  const scale = (Math.min(5, Math.min(css - 24, 1130) / (s.box.x1 - s.box.x0))) * weight;
  return {
    width, height: Math.round((s.box.y1 - s.box.y0) * scale + top + 10 * weight), scale, middle: width / 2, top,
    bar: (small ? 34 : 44) * weight, barWidth: Math.min(css * share, most, ((s.box.x1 - s.box.x0) * scale * 0.8) / weight) * weight, weight, zoom: 1, panX: 0, panY: 0,
  };
}

export type Shown = { agent: (i: number) => boolean; person: boolean; links: boolean; /** The bar that stands for the person. */ bar: boolean };
export const EVERYTHING: Shown = { agent: () => true, person: true, links: true, bar: true };

export const FONT = '"Hanken Grotesk", system-ui, sans-serif';

/** The functions both the browser's canvas and the server's have. */
export type Canvas2D = Pick<
  CanvasRenderingContext2D,
  | "beginPath" | "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "arc" | "roundRect" | "stroke" | "fill" | "fillText" | "fillRect" | "measureText" | "save" | "restore" | "translate" | "rotate"
  | "lineCap" | "lineWidth" | "globalAlpha" | "font" | "textAlign"
> & { strokeStyle: unknown; fillStyle: unknown };

export function project(s: Scene, v: View) {
  const cx = (s.box.x0 + s.box.x1) / 2;
  const unit = v.scale * v.zoom;
  return {
    unit,
    x: (i: number) => (s.layout.x[i]! - cx) * unit + v.middle + v.panX,
    y: (i: number) => (s.layout.y[i]! - s.box.y0) * unit + v.top + v.panY,
  };
}

export function paint(g: Canvas2D, s: Scene, v: View, palette: Palette, shown: Shown): void {
  const { parent, model, messages } = s.map.agents;
  const at = project(s, v);
  const { zoom, weight } = v;
  const total = parent.length;
  const visible = parent.map((_, i) => shown.agent(i));
  // Lines are fainter on a phone, where the same number of them share far fewer pixels.
  const faint = v.width / weight < 600 ? 0.6 : 1;
  // A few messages would get lost at the strength that suits thousands.
  const few = Math.max(0, 1 - messages.reduce((n, m) => n + (m > 0 ? 1 : 0), 0) / 200);

  if (shown.links) {
    g.strokeStyle = palette.link;
    g.lineCap = "round";
    for (const [from, to, n] of s.map.links) {
      if (!visible[from] || !visible[to]) continue;
      const [ax, ay, bx, by] = [at.x(from), at.y(from), at.x(to), at.y(to)];
      g.globalAlpha = Math.min(0.6, 0.1 + n / 60) * faint;
      g.lineWidth = Math.min(5, 0.45 + Math.sqrt(n) * 0.28) * Math.sqrt(zoom) * weight;
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo((ax + bx) / 2 + (by - ay) * 0.12, (ay + by) / 2 - (bx - ax) * 0.12, bx, by);
      g.stroke();
    }
  }

  g.globalAlpha = 0.3;
  g.lineWidth = 0.6 * Math.sqrt(zoom) * weight;
  MODELS.forEach((_, m) => {
    g.strokeStyle = palette.models[m];
    g.beginPath();
    for (let i = 0; i < total; i++) {
      const p = parent[i]!;
      if (p < 0 || model[i] !== m || !visible[i] || !visible[p]) continue;
      g.moveTo(at.x(i), at.y(i));
      g.lineTo(at.x(p), at.y(p));
    }
    g.stroke();
  });

  const barY = (v.bar - v.top) * zoom + v.top + v.panY;
  const barX = v.middle + v.panX;
  if (shown.person) {
    g.strokeStyle = palette.person;
    for (let i = 0; i < total; i++) {
      const n = messages[i]!;
      if (n === 0 || !visible[i]) continue;
      const [x, y] = [at.x(i), at.y(i)];
      const from = barX + (s.starts[i]! - 0.5) * v.barWidth * zoom;
      const bend = barY + (y - barY) * 0.45;
      g.globalAlpha = Math.min(0.55, 0.1 + few * 0.35 + n / 70) * faint;
      g.lineWidth = Math.min(2.4, 0.4 + few + n / 30) * weight;
      g.beginPath();
      g.moveTo(from, barY);
      g.bezierCurveTo(from, bend, x, bend, x, y);
      g.stroke();
    }
  }

  MODELS.forEach((_, m) => {
    g.fillStyle = palette.models[m];
    for (const lit of [false, true]) {
      g.globalAlpha = lit ? 1 : 0.09;
      g.beginPath();
      for (let i = 0; i < total; i++) {
        if (model[i] !== m || visible[i] !== lit) continue;
        const [x, y] = [at.x(i), at.y(i)];
        const r = Math.max(s.size[i]! * at.unit, 0.55 * weight);
        if (x < -r || x > v.width + r || y < -r || y > v.height + r) continue;
        g.moveTo(x + r, y);
        g.arc(x, y, r, 0, 7);
      }
      g.fill();
    }
  });

  if (shown.bar && messages.some((n) => n > 0)) {
    g.globalAlpha = 1;
    g.fillStyle = palette.person;
    g.beginPath();
    for (const [from, to] of s.teeth) {
      const width = Math.max(weight, (to - from) * v.barWidth * zoom);
      g.roundRect(barX + (from - 0.5) * v.barWidth * zoom, barY - 9 * weight, width, 11 * weight, Math.min(3 * weight, width / 2));
    }
    g.fill();
    g.font = `700 ${17 * weight}px ${FONT}`;
    g.textAlign = "center";
    g.fillText((s.map.whole?.team && who(s.map)) || s.map.name || "One person", barX, barY - 15 * weight);
  }
  g.globalAlpha = 1;
}
