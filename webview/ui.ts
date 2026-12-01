/// UI setup: band selectors, the colormap ramp and its menu, control visibility.

import { state, bandNames } from "./state";
import { COLORMAP_NAMES, colormapLabel, drawColormapPreview } from "./colormaps";
import { colormapIndex, getColormapSprite, getPalette, PALETTE } from "./gpu-pipeline";
import { createListMenu, type MenuItem, type ListMenu } from "./list-menu";
import { setBands } from "./band-control";

/// A band's name from the file, or its number.
export function bandLabel(b: number): string {
  return bandNames[b] || `Band ${b + 1}`;
}

export function populateBandSelectors(count: number): void {
  for (const id of ["band-r", "band-g", "band-b"]) {
    const sel = document.getElementById(id) as HTMLSelectElement;
    if (!sel) continue;
    sel.innerHTML = "";
    for (let b = 0; b < count; b++) {
      const opt = document.createElement("option");
      opt.value = String(b);
      const name = bandNames[b];
      opt.textContent = name ? `${b + 1}: ${name}` : `Band ${b + 1}`;
      sel.appendChild(opt);
    }
  }
  // Reset the selection to the first bands, clamped to the band count so
  // the selectors always show the bands that are actually drawn (a 2-band
  // file cannot default its blue channel to band 3).
  const last = Math.max(0, count - 1);
  state.singleBand = 0;
  state.bandR = 0;
  state.bandG = Math.min(1, last);
  state.bandB = Math.min(2, last);
  const set = (id: string, v: number) => {
    const sel = document.getElementById(id) as HTMLSelectElement | null;
    if (sel) sel.value = String(v);
  };
  set("band-r", state.bandR);
  set("band-g", state.bandG);
  set("band-b", state.bandB);
  setBands(count, bandLabel, state.singleBand);
}

const FILE_PALETTE_LABEL = "File palette";

/// Draw a colormap, or the file's own palette, into a 256 x 1 canvas.
function drawSwatch(canvas: HTMLCanvasElement, id: string, reversed: boolean): void {
  const palette = getPalette();
  if (id === PALETTE) {
    if (palette) drawColormapPreview(canvas, { data: palette, width: 256 }, 0, false);
    return;
  }
  // The sprite promise is cached, so draws resolve in the order they were
  // asked for and the latest selection always paints last.
  getColormapSprite()
    .then((sprite) => drawColormapPreview(canvas, sprite, colormapIndex(id), reversed))
    .catch((err) => console.warn("[RasterEye] Colormap preview failed:", err));
}

function menuItems(): MenuItem[] {
  const items = COLORMAP_NAMES.map((id) => ({ id, label: colormapLabel(id) }));
  return getPalette() ? [{ id: PALETTE, label: FILE_PALETTE_LABEL }, ...items] : items;
}

let menu: ListMenu | null = null;

/// Wire the ramp to the colormap menu. `onChange` re-renders the layer.
export function initColormapPicker(onChange: () => void): void {
  const reverse = document.getElementById("colormap-reversed") as HTMLInputElement;
  menu = createListMenu({
    anchor: document.getElementById("ramp") as HTMLButtonElement,
    menu: document.getElementById("palette-menu")!,
    list: document.getElementById("palette-list")!,
    backdrop: document.getElementById("menu-backdrop")!,
    items: menuItems,
    selected: () => state.colormap,
    renderOption: (button, item) => {
      const swatch = document.createElement("canvas");
      swatch.className = "swatch";
      swatch.width = 256;
      swatch.height = 1;
      drawSwatch(swatch, item.id, state.colormapReversed && item.id !== PALETTE);
      const name = document.createElement("span");
      name.textContent = item.label;
      button.append(swatch, name);
    },
    onRender: () => {
      // A palette lookup has no direction.
      reverse.checked = state.colormapReversed;
      reverse.disabled = state.colormap === PALETTE;
    },
    onSelect: (id) => {
      state.colormap = id;
      updateControlVisibility();
      onChange();
    },
  });
  reverse.addEventListener("change", () => {
    state.colormapReversed = reverse.checked;
    updateRamp();
    onChange();
    // Redraw the swatches in the new direction, keeping focus on the toggle.
    menu?.render();
  });
  updateRamp();
}

/// Show the current colormap on the ramp, or the per-channel stretch in
/// 3-band mode, where there is no colormap to choose.
export function updateRamp(): void {
  const ramp = document.getElementById("ramp") as HTMLButtonElement | null;
  if (!ramp) return;
  const rgb = state.renderMode === "3band";
  const isPalette = state.colormap === PALETTE;
  const reversed = state.colormapReversed && !isPalette;
  const label = isPalette ? FILE_PALETTE_LABEL : colormapLabel(state.colormap);
  const name = rgb ? "" : reversed ? `${label}, reversed` : label;

  if (rgb) menu?.close();
  ramp.disabled = rgb;
  ramp.classList.toggle("rgb", rgb);
  document.getElementById("ramp-label")!.textContent = rgb ? "Stretch" : "Colormap";
  document.getElementById("ramp-name")!.textContent = name;
  const title = rgb
    ? "Red, green and blue are each stretched over the range below"
    : `Colormap: ${name}. Click to change`;
  ramp.title = title;
  ramp.setAttribute("aria-label", title);
  if (!rgb) {
    drawSwatch(
      document.getElementById("colormap-preview") as HTMLCanvasElement,
      state.colormap,
      reversed,
    );
  }
}

/// Select the file's own colour table, which the menu offers first.
export function enablePaletteColormap(): void {
  state.colormap = PALETTE;
  updateRamp();
}

export function updateControlVisibility(): void {
  const is3band = state.renderMode === "3band";
  const isSingleband = state.renderMode === "singleband";

  document
    .getElementById("falsecolor-group")!
    .classList.toggle("hidden", !is3band);
  document
    .getElementById("singleband-group")!
    .classList.toggle("hidden", !isSingleband);

  // A palette lookup has no stretch, so no ends.
  const paletteActive = isSingleband && state.colormap === PALETTE;
  document.getElementById("range-ends")!.classList.toggle("hidden", paletteActive);
  updateRamp();
}
