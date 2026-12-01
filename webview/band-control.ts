/// The single-band selector: the band's name, which opens a list of every
/// band, steppers either side of it, and a slider beneath for moving through
/// the bands in order, as through the years of an annual stack. The same
/// control serves a stack of unrelated bands, where the list and the steppers
/// do most of the work.
///
/// The name and the slider follow the pointer at once. Where a band change
/// draws at once (`live`), the raster follows too; where it loads new tiles,
/// the raster follows once the slider comes to rest, so dragging across many
/// bands does not start a load for each one.

import { createListMenu, type ListMenu } from "./list-menu";

/// How long the slider rests before the raster follows it.
export const SETTLE_MS = 120;
/// Above this many bands the slider has no tick per band.
const MAX_TICKS = 50;

let count = 0;
let shown = 0;
let label: (b: number) => string = (b) => `Band ${b + 1}`;
let onChange: (b: number) => void = () => {};
let live: () => boolean = () => false;
let settle: ReturnType<typeof setTimeout> | undefined;
let menu: ListMenu | null = null;

const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

/// Wire the control once. `change` is called with each band chosen;
/// `isLive` says whether a band change draws at once.
export function initBandControl(change: (b: number) => void, isLive: () => boolean = () => false): void {
  onChange = change;
  live = isLive;
  const slider = el<HTMLInputElement>("band-slider");
  slider.addEventListener("input", () => {
    show(slider.valueAsNumber);
    clearTimeout(settle);
    if (live()) commit(shown);
    else settle = setTimeout(() => commit(shown), SETTLE_MS);
  });
  el("band-prev").addEventListener("click", () => choose(shown - 1));
  el("band-next").addEventListener("click", () => choose(shown + 1));

  menu = createListMenu({
    anchor: el<HTMLButtonElement>("band-name"),
    alignTo: el("singleband-group"),
    menu: el("band-menu"),
    list: el("band-list"),
    backdrop: el("menu-backdrop"),
    items: () => Array.from({ length: count }, (_, b) => ({ id: String(b), label: label(b) })),
    selected: () => String(shown),
    renderOption: (button, item) => {
      const idx = document.createElement("span");
      idx.className = "band-idx";
      idx.textContent = String(Number(item.id) + 1);
      const name = document.createElement("span");
      name.className = "band-label";
      name.textContent = item.label;
      button.append(idx, name);
    },
    onSelect: (id) => choose(Number(id)),
  });
}

/// Set up for a file's bands and show `current`.
export function setBands(n: number, names: (b: number) => string, current = 0): void {
  count = n;
  label = names;
  clearTimeout(settle);
  const slider = el<HTMLInputElement>("band-slider");
  slider.max = String(Math.max(0, n - 1));
  const many = n > 1;
  el("band-scrub").classList.toggle("hidden", !many);
  el("band-prev").classList.toggle("hidden", !many);
  el("band-next").classList.toggle("hidden", !many);
  el<HTMLButtonElement>("band-name").disabled = !many;

  const ticks = el("band-ticks");
  ticks.textContent = "";
  if (many && n <= MAX_TICKS) {
    for (let b = 0; b < n; b++) ticks.append(document.createElement("i"));
  }
  show(current);
}

/// Show band `b` on the control without choosing it.
export function show(b: number): void {
  if (count === 0) return;
  shown = Math.max(0, Math.min(count - 1, b));
  const name = label(shown);
  el("band-name-text").textContent = name;
  el("band-name").title = count > 1 ? `Band ${shown + 1} of ${count}: ${name}. Click for the list` : name;
  const slider = el<HTMLInputElement>("band-slider");
  slider.value = String(shown);
  slider.setAttribute("aria-valuetext", `${name}, band ${shown + 1} of ${count}`);
  const pct = count > 1 ? (shown / (count - 1)) * 100 : 0;
  slider.style.setProperty("--pct", `${pct}%`);
  el<HTMLButtonElement>("band-prev").disabled = shown === 0;
  el<HTMLButtonElement>("band-next").disabled = shown === count - 1;
  el("band-ticks").querySelectorAll("i").forEach((t, i) => t.classList.toggle("on", i === shown));
}

/// Show band `b` and choose it now.
function choose(b: number): void {
  if (count === 0) return;
  show(b);
  commit(shown);
}

function commit(b: number): void {
  clearTimeout(settle);
  onChange(b);
}

export function closeBandMenu(): void {
  menu?.close();
}
