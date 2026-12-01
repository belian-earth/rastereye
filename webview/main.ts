/// <reference lib="dom" />
/// Entry point — map init, control wiring, file loading dispatch.

import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapLibreOverlay } from "@deck.gl/maplibre";
import maplibreWorkerSource from "maplibre-worker-source";

import {
  state, BASEMAP_STYLES, FALLBACK_STYLE, setMap, setOverlay, setFileUrl, map, fileUrl,
} from "./state";
import { hideError, showError, showNotice, isAbortError } from "./helpers";
import { updateControlVisibility, initColormapPicker } from "./ui";
import { rerenderLayer, rebuildLayer, bandsInstant } from "./layers";
import { loadFile } from "./load";
import { endWidth, renderRange, resetRange, setBound } from "./range";
import { computeAutoRange } from "./percentiles";
import { initBandControl } from "./band-control";
import { initInspector, refreshInspector } from "./inspect";

// maplibre-gl 6 runs its worker from a separate module. The source is inlined
// by esbuild (see esbuild.mjs) and started from a blob URL, because a worker
// script cannot be fetched from the extension's resource origin in a webview.
maplibregl.setWorkerUrl(
  URL.createObjectURL(new Blob([maplibreWorkerSource], { type: "text/javascript" })),
);

// ---------------------------------------------------------------------------
// Control event setup
// ---------------------------------------------------------------------------

let bandChange = 0;

/// Draw a new band selection or render mode: the automatic range for the new
/// bands first (cached per band list), so the new tiles never draw with the
/// old bands' stretch, then new tiles. Of several changes in quick
/// succession, as when stepping through bands, only the latest draws.
async function bandsChanged(): Promise<void> {
  const mine = ++bandChange;
  await computeAutoRange();
  if (mine !== bandChange) return;
  rebuildLayer();
  refreshInspector();
}

function setupControls(): void {
  document
    .getElementById("basemap-select")!
    .addEventListener("change", (e) => {
      state.basemap = (e.target as HTMLSelectElement).value;
      document.getElementById("notice")?.classList.add("hidden");
      map.setStyle(BASEMAP_STYLES[state.basemap]);
      map.once("styledata", () => rerenderLayer());
    });

  const opSlider = document.getElementById(
    "opacity-slider"
  ) as HTMLInputElement;
  const opLabel = document.getElementById("opacity-value")!;
  opSlider.addEventListener("input", () => {
    state.opacity = parseFloat(opSlider.value);
    const pct = Math.round(state.opacity * 100);
    opLabel.textContent = `${pct}%`;
    opSlider.style.setProperty("--pct", `${pct}%`);
    rerenderLayer();
  });

  document.getElementById("mode-select")!.addEventListener("change", (e) => {
    state.renderMode = (e.target as HTMLSelectElement).value as
      | "singleband"
      | "3band";
    updateControlVisibility();
    void bandsChanged();
  });

  for (const [id, key] of [
    ["band-r", "bandR"],
    ["band-g", "bandG"],
    ["band-b", "bandB"],
  ] as const) {
    document.getElementById(id)!.addEventListener("change", (e) => {
      state[key] = parseInt((e.target as HTMLSelectElement).value, 10);
      // 3-band textures are per-channel: changing any of bandR/G/B requires
      // re-fetching tiles, not just re-emitting the pipeline.
      void bandsChanged();
    });
  }

  initBandControl((b) => {
    if (b === state.singleBand) return;
    state.singleBand = b;
    void bandsChanged();
  }, bandsInstant);

  document.getElementById("range-scope")!.addEventListener("click", async () => {
    state.rangeScope = state.rangeScope === "all" ? "band" : "all";
    await computeAutoRange();
    rerenderLayer();
  });

  // Each end updates only its own bound. Re-parsing both would replace
  // the untouched bound with its rounded display text.
  const bindBound = (id: string, i: 0 | 1) => {
    const input = document.getElementById(id) as HTMLInputElement;
    input.addEventListener("input", () => {
      input.style.width = endWidth(input.value);
    });
    input.addEventListener("change", () => {
      if (setBound(i, input.valueAsNumber)) rerenderLayer();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") input.blur();
      if (e.key === "Escape") {
        renderRange();
        input.blur();
      }
    });
  };
  bindBound("min-value", 0);
  bindBound("max-value", 1);

  document.getElementById("range-reset")!.addEventListener("click", () => {
    resetRange();
    rerenderLayer();
  });

  document.getElementById("panel-toggle")!.addEventListener("click", () => {
    document.getElementById("panel")!.classList.toggle("collapsed");
  });

  initColormapPicker(rerenderLayer);
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

function init(): void {
  const win = window as any;

  // The error overlay blocks the whole viewer; let the user dismiss it.
  document.getElementById("error-overlay")!.addEventListener("click", hideError);

  // Backstop for failures nothing else reports: without it an unawaited
  // rejection would leave the loading spinner up forever with no message.
  window.addEventListener("unhandledrejection", (e) => {
    if (isAbortError(e.reason)) return;
    console.error("[RasterEye] Unhandled rejection:", e.reason);
    showError(
      "Failed to load GeoTIFF: " + (e.reason?.message || String(e.reason)),
    );
  });
  const paramFile: string | undefined = win.__RASTEREYE_FILE_URL__;
  if (paramFile) {
    setFileUrl(paramFile);
    const name: string = win.__RASTEREYE_FILENAME__ || "GeoTIFF";
    const el = document.getElementById("filename");
    if (el) {
      el.textContent = name;
      el.title = name;
    }
  }

  const m = new maplibregl.Map({
    container: "map",
    style: BASEMAP_STYLES[state.basemap],
    center: [0, 0],
    zoom: 2,
    attributionControl: false,
  });
  setMap(m);
  initInspector(m);

  const ov = new MapLibreOverlay({
    interleaved: true,
    layers: [],
  });
  setOverlay(ov);

  m.addControl(ov);
  m.addControl(new maplibregl.NavigationControl(), "top-left");
  m.addControl(new maplibregl.AttributionControl({ compact: true }));

  setupControls();

  m.once("load", () => {
    const attrib = document.querySelector(".maplibregl-ctrl-attrib");
    if (attrib) attrib.classList.remove("maplibregl-compact-show");
  });

  // The raster needs the map's first style before deck.gl can draw into it,
  // and MapLibre never fires "load" if that style cannot be fetched (offline,
  // proxy, tile host down). Fall back to a blank local style so a local file
  // still opens without a basemap.
  let styleReady = false;
  m.on("error", (e: any) => {
    if (styleReady) return;
    styleReady = true;
    console.warn("[RasterEye] Basemap failed to load:", e?.error ?? e);
    showNotice("Basemap unavailable. Showing the raster without one.");
    m.setStyle(FALLBACK_STYLE);
  });
  m.once("styledata", () => { styleReady = true; });

  m.once("load", () => {
    if (fileUrl) {
      hideError();
      void loadFile(fileUrl);
    }
  });
}

document.addEventListener("DOMContentLoaded", init);
