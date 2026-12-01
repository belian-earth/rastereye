/// Value range management: the stretch's two ends, shown as editable numbers
/// under each end of the ramp.
///
/// The automatic range comes first from the data type (fallbackRange), then
/// from the 2nd and 98th percentiles once they are sampled, over the bands on
/// screen or over every band (state.rangeScope). Ends typed by hand override
/// it until Reset.

import { state, scalingActive, bandCount } from "./state";
import { formatNum } from "./helpers";

/// Where the automatic range came from.
export type RangeSource = "type" | "percentile";

let auto: [number, number] = [state.valueMin, state.valueMax];
let autoSource: RangeSource = "type";

/// Set the automatic range. It shows unless ends were typed by hand: those
/// stay, through band changes too, until Reset.
export function setAutoRange(min: number, max: number, source: RangeSource): void {
  const keep = rangeEdited();
  auto = [min, max];
  autoSource = source;
  if (!keep) {
    state.valueMin = min;
    state.valueMax = max;
  }
  renderRange();
}

/// True if `v` can be end `i` (0 = min, 1 = max) of `range`: a finite number
/// that stays short of the other end. Equal ends would leave nothing to
/// stretch, and crossed ends would invert the ramp, which Reverse does.
export function acceptBound(i: 0 | 1, v: number, range: [number, number]): boolean {
  if (!Number.isFinite(v)) return false;
  return i === 0 ? v < range[1] : v > range[0];
}

/// Set one end by hand. Returns false, and shows the current end again, when
/// the value is not accepted.
export function setBound(i: 0 | 1, v: number): boolean {
  const ok = acceptBound(i, v, [state.valueMin, state.valueMax]);
  if (ok) {
    if (i === 0) state.valueMin = v;
    else state.valueMax = v;
  }
  renderRange();
  return ok;
}

/// Return to the automatic range.
export function resetRange(): void {
  state.valueMin = auto[0];
  state.valueMax = auto[1];
  renderRange();
}

export function rangeEdited(): boolean {
  return state.valueMin !== auto[0] || state.valueMax !== auto[1];
}

/// The ends as shown: at most two decimal places, trailing zeros dropped.
/// More places only where two would misread the range: a nonzero end that
/// would read 0, or two ends that would read the same. The state keeps the
/// full values, so rounding the text never moves the stretch.
export function formatEnds(min: number, max: number): [string, string] {
  const big = (v: number) => !Number.isFinite(v) || Math.abs(v) >= 1e7;
  if (big(min) || big(max)) return [formatNum(min), formatNum(max)];
  const fixed = (v: number, d: number) => String(Number(v.toFixed(d)));
  const lost = (v: number, s: string) => v !== 0 && Number(s) === 0;
  for (let d = 2; d <= 8; d++) {
    const a = fixed(min, d);
    const b = fixed(max, d);
    if ((a !== b || min === max) && !lost(min, a) && !lost(max, b)) return [a, b];
  }
  return [formatNum(min), formatNum(max)];
}

/// Width of an end's input for its text: a little over one digit per
/// character (tabular figures), within limits, plus the input's horizontal
/// padding and border, which its border-box width includes.
export function endWidth(text: string): string {
  return `calc(${Math.min(12, Math.max(3, text.length)) + 0.5}ch + 8px)`;
}

/// Show the current ends, their step, and the note or Reset between them.
export function renderRange(): void {
  const minEl = document.getElementById("min-value") as HTMLInputElement | null;
  const maxEl = document.getElementById("max-value") as HTMLInputElement | null;
  if (!minEl || !maxEl) return;
  const { valueMin: min, valueMax: max } = state;
  const step = Math.abs(max - min) / 20 || 0.01;
  const stepStr = step < 1 ? step.toPrecision(2) : String(Math.round(step));
  const text = formatEnds(min, max);
  for (const [el, v] of [[minEl, text[0]], [maxEl, text[1]]] as const) {
    el.value = v;
    el.step = stepStr;
    el.style.width = endWidth(el.value);
  }

  const edited = rangeEdited();
  document.getElementById("range-reset")?.classList.toggle("hidden", !edited);
  const scope = document.getElementById("range-scope") as HTMLButtonElement | null;
  if (scope) {
    scope.classList.toggle("hidden", edited || autoSource !== "percentile");
    const toggles = bandCount > 1;
    scope.disabled = !toggles;
    scope.textContent = toggles ? `2–98% · ${scopeLabel()}` : "2–98%";
    scope.title = !toggles ? "" : state.rangeScope === "all"
      ? "Stretched over every band, so a colour means the same value in each. Click to stretch the bands on screen alone."
      : "Stretched over the bands on screen alone. Click to stretch over every band, so a colour means the same value in each.";
  }

  const units = scalingActive ? ", after the file's scale and offset" : "";
  const ends = document.getElementById("range-ends");
  if (ends) {
    ends.title = edited
      ? `Set by hand${units}. Reset returns to ${describeAuto()}.`
      : `${capitalise(describeAuto())}${units}. Type a value to change an end.`;
  }
}

/// What the automatic range is taken over, in a few words.
function scopeLabel(): string {
  if (state.rangeScope === "all") return "all bands";
  return state.renderMode === "3band" ? "R, G, B" : "this band";
}

function describeAuto(): string {
  if (autoSource !== "percentile") return "a default for the data type";
  if (bandCount > 1 && state.rangeScope === "all") return "the 2nd to 98th percentile of all bands";
  if (state.renderMode === "3band") return "the 2nd to 98th percentile of the R, G and B bands";
  return "the band's 2nd to 98th percentile";
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/// Rescale bounds for the shader. Equal bounds (a constant band, a binary
/// mask whose 2nd and 98th percentiles coincide) would divide by zero, so
/// widen them to a unit interval.
export function stretchBounds(): [number, number] {
  const { valueMin: min, valueMax: max } = state;
  return max === min ? [min, min + 1] : [min, max];
}
