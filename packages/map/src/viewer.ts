// The interactive map and the charts under it. The page on your own computer and the public
// one both use this, so what you publish looks like what you saw.
import { BANDS, MODELS, type SwarmMap } from "./format.ts";
import { centers, type Layout } from "./layout.ts";
import { DARK, fit, FONT, LIGHT, paint, project, scene, type Canvas2D, type Palette, type Shown } from "./paint.ts";
import { computerNames, counting, date, facts, large, number, plural, swarmSizes, weekStart, whose } from "./words.ts";

/** Real names, which exist only on the computer that made the map. */
export type Names = { projects: string[]; titles: Record<number, string> };
export type Options = { mine?: boolean; names?: Names | null };

const COLORS = ["--claude", "--codex", "--gemini", "--other"].map((v) => `var(${v})`);

type Child = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string | boolean | null> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  set(node, props);
  node.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return node;
}
function svg(tag: string, props: Record<string, string | number>, ...children: (Node | string)[]): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  set(node, props);
  node.append(...children);
  return node;
}
function set(node: Element, props: Record<string, string | number | boolean | null>): void {
  for (const [key, value] of Object.entries(props)) if (value !== null && value !== false) node.setAttribute(key, String(value));
}
const press = (button: Element, on: boolean) => button.setAttribute("aria-pressed", String(on));

export function mount(root: HTMLElement, map: SwarmMap, layout: Layout, { mine: owned = false, names = null }: Options = {}): void {
  // A team's map belongs to several people, so it never says "you".
  const mine = owned && !map.whole?.team;
  const { parent, computer, model, week, messages } = map.agents;
  const projectOf = map.agents.project;
  const total = parent.length;
  const center = centers(map);
  const f = facts(map);
  const s = scene(map, layout);
  const kinds = computerNames(map);
  const all = parent.map((_, i) => i);
  const usedModels = MODELS.flatMap((_, m) => (f.byModel[m]! > 0 ? [m] : []));
  const their = whose(map, mine);
  // Then the dots are a sample, so they can't be counted or listed as if they were everyone.
  const each = map.whole?.each ?? 1;
  const sizeOf = swarmSizes(center);
  const day = (w: number) => date(weekStart(map, w), { month: "long", day: "numeric" });

  const on = { computer: -1, week: -1, person: true, links: true, names: false };
  const visible = (i: number) => (on.computer < 0 || computer[i] === on.computer) && (on.week < 0 || week[i] === on.week);
  const count = (of: number[]) => MODELS.map((_, m) => of.reduce((n, i) => n + (model[i] === m ? 1 : 0), 0));

  // The map
  const canvas = el("canvas", { role: "img", tabindex: "0", "aria-label": `A map of ${plural(f.agents, "agent")}, grouped by ${map.whole?.team ? "person" : "project"}. Plus and minus zoom, and arrow keys move it.` });
  const tip = el("div", { class: "tip", hidden: true });
  const status = el("p", { class: "small", "aria-live": "polite" });
  const key = el("div", { class: "key" });
  const hint = el("p", { class: "hint", hidden: true }, `${/Mac|iP/.test(navigator.platform) ? "⌘" : "Ctrl"} + scroll to zoom, drag to move`);
  const g = canvas.getContext("2d")!;
  const dark = matchMedia("(prefers-color-scheme: dark)");
  let view = fit(s, 1000);
  let queued = 0;
  /** Whether the person knows how to zoom, so the hint can stop. */
  let hinted = false;
  const redraw = () => {
    cancelAnimationFrame(queued);
    queued = requestAnimationFrame(draw);
  };
  function resize(): void {
    view = fit(s, root.querySelector(".map")!.clientWidth);
    const density = Math.min(devicePixelRatio || 1, 2);
    canvas.width = view.width * density;
    canvas.height = view.height * density;
    canvas.style.height = `${view.height}px`;
    g.setTransform(density, 0, 0, density, 0, 0);
    canvas.style.touchAction = "pan-y";
  }
  function draw(): void {
    const palette = dark.matches ? DARK : LIGHT;
    const shown: Shown = { agent: visible, person: on.person, links: on.links, bar: true };
    g.clearRect(0, 0, view.width, view.height);
    paint(g as Canvas2D, s, view, palette, shown);
    if (names && on.names) label(palette, names);
  }

  /** Writes project names over the map, the biggest first, wherever there's room. */
  function label(palette: Palette, { projects }: Names): void {
    const at = project(s, view);
    const groups = new Map<number, { n: number; x: number; y: number }>();
    for (const i of all) {
      if (!visible(i)) continue;
      const was = groups.get(projectOf[i]!) ?? { n: 0, x: 0, y: 0 };
      groups.set(projectOf[i]!, { n: was.n + 1, x: was.x + at.x(i), y: was.y + at.y(i) });
    }
    const small = view.width < 600;
    const least = view.zoom > 1.5 ? 8 : Math.min(30, total / 60);
    const most = (small ? 7 : 20) * view.zoom;
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    g.lineJoin = "round";
    g.lineWidth = 5;
    g.textAlign = "center";
    g.strokeStyle = palette.bg;
    g.fillStyle = palette.ink;
    for (const [p, { n, x: sx, y: sy }] of [...groups].sort((a, b) => b[1].n - a[1].n)) {
      if (placed.length >= most || n < least) break;
      const text = projects[p] ?? "";
      const h = Math.max(12, Math.min(small ? 17 : 24, 9 + Math.sqrt(n) * 0.24));
      g.font = `700 ${h}px ${FONT}`;
      const [x, y, w] = [sx / n, sy / n, g.measureText(text).width / 2 + 4];
      if (x < w || x > view.width - w || y < 60 || placed.some((o) => Math.abs(o.x - x) < o.w + w && Math.abs(o.y - y) < (o.h + h) * 0.62)) continue;
      placed.push({ x, y, w, h });
      g.strokeText(text, x, y + h * 0.35);
      g.fillText(text, x, y + h * 0.35);
    }
  }

  function zoom(by: number, x = view.width / 2, y = view.height / 2): void {
    const next = Math.max(1, Math.min(14, view.zoom * by));
    const q = next / view.zoom;
    view.panX = (view.panX + view.middle - x) * q - view.middle + x;
    view.panY = (view.panY + view.top - y) * q - view.top + y;
    view.zoom = next;
    clamp();
    reset.hidden = next === 1;
    if (next > 1) hinted = true;
    hint.hidden = true;
    // One finger scrolls the page until there is something to pan.
    canvas.style.touchAction = next > 1 ? "none" : "pan-y";
    tip.hidden = true;
    redraw();
  }
  /** Keeps some of the map in view, however far it is dragged. */
  function clamp(): void {
    const half = (view.width * view.zoom) / 2;
    const sideways = Math.max(0, half - view.width / 2);
    const [above, below] = [-view.top, (view.height - view.top) * view.zoom - (view.height - view.top)];
    view.panX = Math.max(-sideways, Math.min(sideways, view.panX));
    view.panY = Math.max(-below, Math.min(view.zoom > 1 ? above * (1 - view.zoom) : 0, view.panY));
  }
  function move(x: number, y: number): void {
    view.panX += x;
    view.panY += y;
    clamp();
    tip.hidden = true;
    redraw();
  }
  const zoomButton = (label: string, sign: string, by: number) => {
    const button = el("button", { type: "button", "aria-label": label }, sign);
    button.onclick = () => zoom(by);
    return button;
  };
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) {
        if (!hinted) hint.hidden = false;
        return;
      }
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.008), e.offsetX, e.offsetY);
    },
    { passive: false },
  );
  canvas.ondblclick = (e) => zoom(2, e.offsetX, e.offsetY);
  canvas.onkeydown = (e) => {
    const step = 60;
    const keys: Record<string, () => void> = {
      "+": () => zoom(1.6), "=": () => zoom(1.6), "-": () => zoom(1 / 1.6), "0": () => zoom(1 / view.zoom),
      ...(view.zoom > 1 && { ArrowLeft: () => move(step, 0), ArrowRight: () => move(-step, 0), ArrowUp: () => move(0, step), ArrowDown: () => move(0, -step) }),
    };
    if (e.ctrlKey || e.metaKey || !keys[e.key]) return;
    e.preventDefault();
    keys[e.key]!();
  };
  const fingers = new Map<number, [number, number]>();
  let apart = 0;
  canvas.onpointerdown = (e) => {
    fingers.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (view.zoom > 1) canvas.setPointerCapture(e.pointerId);
    point(e);
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    fingers.delete(e.pointerId);
    apart = 0;
  };
  canvas.onpointerleave = (e) => {
    if (e.pointerType === "mouse") tip.hidden = hint.hidden = true;
  };
  canvas.onpointerenter = (e) => {
    if (e.pointerType === "mouse" && !hinted) hint.hidden = false;
  };
  canvas.onpointermove = (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return point(e);
    const now: [number, number] = [e.offsetX, e.offsetY];
    fingers.set(e.pointerId, now);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()] as [[number, number], [number, number]];
      const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (apart) zoom(distance / apart, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      apart = distance;
    } else if (view.zoom > 1) {
      move(now[0] - was[0], now[1] - was[1]);
    }
  };

  /** Describes the agent nearest to the pointer. */
  function point({ offsetX: x, offsetY: y }: PointerEvent): void {
    const at = project(s, view);
    let [nearest, distance] = [-1, 14];
    for (const i of all) {
      if (!visible(i)) continue;
      const d = Math.hypot(at.x(i) - x, at.y(i) - y) - s.size[i]! * at.unit;
      if (d < distance) [nearest, distance] = [i, d];
    }
    tip.hidden = nearest < 0;
    if (nearest < 0) return;
    const i = nearest;
    const swarm = sizeOf.get(center[i]!)!;
    const named = on.names ? names : null;
    const n = messages[i]!;
    const kind = model[i] === 3 ? "Agent (other model)" : `${MODELS[model[i]!]} agent`;
    tip.replaceChildren(
      ...(named?.titles[center[i]!] ? [el("b", {}, named.titles[center[i]!]!)] : []),
      `${kind}${named ? ` in ${named.projects[projectOf[i]!]}` : ""}${kinds.length > 1 && !map.whole?.team ? ` on ${kinds[computer[i]!]}` : ""}, week of ${date(weekStart(map, week[i]!), { month: "short", day: "numeric" })}`,
      el("br"),
      [
        swarm === 1 ? "Worked alone" : each > 1 ? "Part of a swarm" : `One of ${number(swarm)} in this swarm`,
        n > 0 && (map.whole?.team ? `It was sent ${plural(n, "message")}` : `${mine ? "You" : map.name || "They"} sent it ${plural(n, "message")}`),
        each > 1 && `This dot stands for about ${large(each)} agents`,
      ].filter(Boolean).join(". "),
    );
    tip.style.left = `${Math.max(8, Math.min(x + 14, view.width - tip.offsetWidth - 8))}px`;
    tip.style.top = `${y + 18 + tip.offsetHeight > view.height ? y - tip.offsetHeight - 12 : y + 18}px`;
  }

  // The controls
  const machines = el("div", { class: "group", role: "group", "aria-label": "Computer" });
  ["All", ...kinds].forEach((name, i) => {
    const button = el("button", { type: "button", "aria-pressed": String(i === 0) }, name);
    button.onclick = () => {
      on.computer = i - 1;
      for (const other of machines.children) press(other, other === button);
      refresh();
    };
    machines.append(button);
  });
  const namesButton = el("button", { type: "button", class: "toggle", "aria-pressed": "false" }, "Show names");
  namesButton.onclick = () => {
    on.names = !on.names;
    press(namesButton, on.names);
    biggest.replaceChildren(...topTen());
    tip.hidden = true;
    redraw();
  };
  /** Says which week is lit up, where the map is, and turns it off. */
  const chip = el("button", { type: "button", class: "toggle chip", hidden: true });
  chip.onclick = () => {
    on.week = -1;
    refresh();
  };
  /** A line in the key that can be turned off. */
  const lines = (what: "person" | "links", color: string) => {
    const box = el("input", { type: "checkbox", checked: true });
    box.onchange = () => {
      on[what] = box.checked;
      redraw();
    };
    const text = el("span");
    return { label: el("label", {}, box, el("i", { class: "line", style: `background:${color}` }), text), text };
  };
  const person = lines("person", "var(--person)");
  const links = lines("links", "var(--link)");

  function describe(): void {
    const now = all.filter(visible);
    const byModel = !map.whole ? count(now) : on.week < 0 ? f.byModel : f.weekly[on.week]!;
    // How many messages a sample's agents got in one week isn't known.
    const sent = !map.whole ? now.reduce((n, i) => n + messages[i]!, 0) : on.week < 0 ? f.messages : null;
    const dot = (color: string, text: string) => el("span", {}, el("i", { style: `background:${color}` }), text);
    person.text.textContent = `${their} messages${sent === null ? "" : ` (${number(sent)})`}`;
    links.text.textContent = "Messages between swarms";
    chip.hidden = on.week < 0;
    chip.replaceChildren(`Week of ${on.week < 0 ? "" : day(on.week)}`, el("span", { "aria-label": "Clear" }, "×"));
    key.replaceChildren(
      ...usedModels.map((m) => dot(COLORS[m]!, `${MODELS[m]} (${number(byModel[m]!)})`)),
      ...(f.messages > 0 ? [person.label] : []),
      ...(map.links.length > 0 ? [links.label] : []),
      ...(f.swarms > 0 ? [el("span", {}, "Bigger dots started more agents")] : []),
    );
    const messaged = !map.whole ? now.filter((i) => messages[i]! > 0).length : on.week < 0 ? f.messaged : null;
    const someone = map.whole?.team ? "People" : mine ? "You" : map.name || "One person";
    status.textContent =
      `Showing ${plural(byModel.reduce((a, b) => a + b), "agent")}${on.computer < 0 ? "" : ` on ${mine ? "your " : ""}${kinds[on.computer]}`}${on.week < 0 ? "" : ` started the week of ${day(on.week)}`}${each > 1 ? `, about ${large(each)} to a dot` : ""}.` +
      (f.messages > 0 && messaged !== null ? ` ${someone} messaged ${number(messaged)} of them directly.` : "");
  }

  // The charts
  const mix = (byModel: number[], width: number) =>
    el("div", { class: "mix", style: `width:${Math.max(0.4, width * 100)}%` }, ...byModel.map((n, m) => n > 0 && el("span", { style: `flex:${n};background:${COLORS[m]}` })));

  function sizes(): HTMLElement {
    const rows = f.bands.map(({ swarms, agents }, b) => ({ from: BANDS[b]![0], label: BANDS[b]![2], agents: agents.reduce((x, y) => x + y), byModel: agents, swarms })).filter((r) => r.agents > 0);
    const most = Math.max(...rows.map((r) => r.agents));
    const big = rows.filter((r) => r.from > 20);
    const [bigSwarms, bigAgents] = [big.reduce((n, r) => n + r.swarms, 0), big.reduce((n, r) => n + r.agents, 0)];
    const depth: number[] = [];
    parent.forEach((p, i) => depth.push(p < 0 ? 1 : depth[p]! + 1));
    const deep = map.whole ? 0 : new Set(all.filter((i) => depth[i]! > 2).map((i) => center[i])).size;
    return el(
      "section", {},
      el("h2", {}, `How big ${mine ? "your" : "the"} swarms are`),
      el(
        "p", { class: "dim" },
        "Agents in swarms of each size, colored by model.",
        bigSwarms > 1 && ` The ${number(bigSwarms)} swarms with more than 20 agents hold ${Math.round((bigAgents / f.agents) * 100)}% of all the agents.`,
        deep > 0 && ` ${number(deep)} ${deep === 1 ? "swarm goes" : "swarms go"} more than two layers deep, meaning a helper started helpers of its own.`,
      ),
      el("ol", { class: "rank" }, ...rows.map((r) => el("li", {}, el("b", {}, r.label), el("em", {}, number(r.agents)), mix(r.byModel, r.agents / most), el("small", {}, r.from === 1 ? "No helpers" : plural(r.swarms, "swarm"))))),
    );
  }

  const biggestSwarms = map.whole ? [] : [...sizeOf].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 10);
  const biggest = el("ol", { class: "rank" });
  function topTen(): HTMLElement[] {
    const most = biggestSwarms[0]![1];
    const named = on.names ? names : null;
    return biggestSwarms.map(([c, n], rank) => {
      const details = [named?.projects[projectOf[c]!], kinds.length > 1 && kinds[computer[c]!], `week of ${day(week[c]!)}`, map.grouped.includes(c) && "separate runs"].filter(Boolean).join(", ");
      return el("li", {}, el("b", {}, named?.titles[c] ?? `Swarm ${rank + 1}`), el("em", {}, number(n)), mix(count(all.filter((i) => center[i] === c)), n / most), el("small", {}, details[0]!.toUpperCase() + details.slice(1)));
    });
  }

  const chart = el("div", { class: "weeks" });
  const tick = (n: number) => n.toLocaleString("en-US", n >= 1e4 ? { notation: "compact" } : {});
  const missing = el("span", {}, " The hatched weeks are missing a lot of data, because tools delete old sessions. Low bars there don’t mean little work.");
  function weeks(): void {
    const [width, height, below, left] = [chart.clientWidth, 270, 28, 44];
    if (width === 0) return;
    const perWeek = on.computer < 0 ? f.weekly : f.weekly.map((_, w) => count(all.filter((i) => week[i] === w && computer[i] === on.computer)));
    const most = Math.max(5, ...perWeek.map((v) => v.reduce((a, b) => a + b)));
    const wide = (width - left) / map.weeks;
    const partial = on.computer < 0 ? map.partialBefore * wide : 0;
    missing.hidden = partial === 0;
    const y = (v: number) => (height - below) * (1 - (v / most) * (partial ? 0.86 : 0.96));
    const ten = 10 ** Math.floor(Math.log10(most / 5));
    const step = [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= 1 && most / n <= 5)!;
    const parts: Node[] = [];
    if (partial) {
      parts.push(
        svg("defs", {}, svg("pattern", { id: "hatch", width: 8, height: 8, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, svg("rect", { width: 8, height: 8, fill: "var(--field)" }), svg("line", { x1: 0, x2: 0, y1: 0, y2: 8, stroke: "var(--line)", "stroke-width": 3 }))),
        svg("rect", { x: left, width: partial, y: 0, height: height - below, fill: "url(#hatch)" }),
      );
      if (partial > 210) parts.push(svg("text", { class: "note", x: left + partial / 2, y: 21, "text-anchor": "middle", stroke: "var(--bg)", "stroke-width": 5, "paint-order": "stroke" }, "Significant data missing"));
    }
    for (let v = step; v < most; v += step) parts.push(svg("line", { x1: left, x2: width, y1: y(v), y2: y(v), stroke: "var(--line)" }), svg("text", { x: left - 6, y: y(v) + 5, "text-anchor": "end" }, tick(v)));
    // One stop for the Tab key; arrow keys go from week to week.
    const stop = Math.max(0, on.week);
    let [lastMonth, lastLabel] = [-1, -Infinity];
    perWeek.forEach((byModel, w) => {
      const x = left + w * wide;
      const sum = byModel.reduce((a, b) => a + b);
      const name = `Week of ${day(w)}: ${plural(sum, "agent")}`;
      const bar = svg("g", { class: "week", "data-week": w, tabindex: w === stop ? 0 : -1, role: "button", "aria-pressed": String(on.week === w), "aria-label": name }, svg("title", {}, name), svg("rect", { class: "hit", x, width: wide, y: 0, height: height - below, fill: "transparent" }));
      let under = 0;
      byModel.forEach((n, m) => {
        if (n === 0) return;
        const [bottom, top] = [y(under), y((under += n))];
        const thick = Math.min(wide * 0.76, 64);
        bar.append(svg("rect", { x: x + (wide - thick) / 2, width: Math.max(1.5, thick), y: top, height: Math.max(0.8, bottom - top - (under < sum ? 1.5 : 0)), fill: COLORS[m]! }));
      });
      parts.push(bar);
      const start = weekStart(map, w);
      if (start.getUTCMonth() !== lastMonth && x - lastLabel > 44 && width - x > 30) {
        // A year's worth of weeks needs the year, once, where it changes.
        const newYear = lastMonth > start.getUTCMonth();
        parts.push(svg("text", { x, y: height - 6 }, date(start, newYear ? { month: "short", year: "numeric" } : { month: "short" })));
        lastLabel = x + (newYear ? 36 : 0);
      }
      lastMonth = start.getUTCMonth();
    });
    chart.replaceChildren(svg("svg", { height, role: "group", "aria-label": "Agents started each week" }, ...parts));
  }
  const pick = (e: Event) => {
    const bar = (e.target as Element).closest<SVGElement>(".week");
    if (!bar) return;
    const w = Number(bar.dataset.week);
    on.week = on.week === w ? -1 : w;
    refresh();
    chart.querySelector<SVGElement>(`[data-week="${w}"]`)!.focus({ preventScroll: true });
  };
  chart.onclick = pick;
  chart.onkeydown = (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by) {
      e.preventDefault();
      const to = chart.querySelector<SVGElement>(`[data-week="${Number((e.target as Element).closest<SVGElement>(".week")!.dataset.week) + by}"]`);
      return to?.focus();
    }
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    pick(e);
  };

  function refresh(): void {
    describe();
    if (map.weeks > 1) weeks();
    tip.hidden = true;
    redraw();
  }

  const controls = [kinds.length > 1 && !map.whole && machines, names && namesButton, map.weeks > 1 && chip].filter((c) => c !== false && c !== null);
  const reset = el("button", { type: "button", hidden: true, class: "reset" }, "Reset");
  reset.onclick = () => zoom(1 / view.zoom);
  const zoomable = total > 20;
  if (biggestSwarms.length > 0) biggest.append(...topTen());
  root.classList.add("swarms");
  root.replaceChildren(
    ...(controls.length > 0 ? [el("div", { class: "controls" }, ...controls)] : []),
    el("div", { class: "map" }, canvas, tip, hint, zoomable && el("div", { class: "group zoom" }, reset, zoomButton("Zoom out", "−", 1 / 1.6), zoomButton("Zoom in", "+", 1.6))),
    key,
    status,
    ...(map.weeks > 1
      ? [el("section", {}, el("h2", {}, "When they ran"), el("p", { class: "dim" }, "Agents started each week, Monday to Sunday. The first and last weeks can be partial. Pick a week to light it up in the map.", missing), chart)]
      : []),
    ...(f.swarms > 0 && f.agents > 5 ? [sizes()] : []),
    ...(biggestSwarms.length > 2
      ? [el("section", {}, el("h2", {}, mine ? "Your biggest swarms" : "The biggest swarms"), ...(map.grouped.length > 0 ? [el("p", { class: "dim" }, "Rows marked “separate runs” are one automation’s runs, grouped.")] : []), biggest)]
      : []),
    el("section", {}, el("h2", {}, "What counts as an agent"), el("div", { class: "two" }, ...counting(map).map(([title, text]) => el("div", {}, el("h3", {}, title), el("p", {}, text))))),
  );

  resize();
  refresh();
  draw();
  let width = innerWidth;
  new ResizeObserver(() => {
    // Phones change the window's height while scrolling. Only a new width needs a new layout.
    if (innerWidth === width) return;
    width = innerWidth;
    resize();
    refresh();
  }).observe(document.body);
  void document.fonts?.ready.then(redraw);
  dark.addEventListener("change", redraw);
}

