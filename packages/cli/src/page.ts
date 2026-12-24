// Runs in the page that opens on your own computer.
import { facts, headline, lead, poster, scene, sentence, spoke, type Canvas2D, type Layout, type SwarmMap } from "@swarms/map";
import { mount, type Names } from "@swarms/map/viewer";

const { map, names, layout, redo } = JSON.parse(document.getElementById("data")!.textContent!) as { map: SwarmMap; names: Names | null; layout: Layout; redo: string | null };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

document.title = headline(map);
$("title").textContent = headline(map);
$("spoke").textContent = sentence(spoke(facts(map)));
$("lead").textContent = lead(map);
$("command").textContent = redo;
if (!redo) $("publish").textContent = "This page is only on your computer.";
mount($("map"), map, layout, { mine: true, names });

$("save").onclick = async () => {
  await document.fonts.ready;
  const picture = poster(scene(map, layout));
  const canvas = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height });
  picture.draw(canvas.getContext("2d") as Canvas2D);
  canvas.toBlob((blob) => {
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob!), download: "swarms.png" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  });
};
$("copy").onclick = async () => {
  await navigator.clipboard.writeText($("command").textContent!);
  $("copy").textContent = "Copied";
  setTimeout(() => ($("copy").textContent = "Copy"), 2000);
};
