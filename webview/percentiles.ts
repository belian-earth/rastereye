/// Percentile computation for the automatic 2-98% stretch, over the bands on
/// screen or over every band.
///
/// Path-agnostic: the active render path registers a provider that returns
/// one or more pixel samples (decoded tiles, or the strip image's bands).

import { state, nodataValue, scalingActive, bandScales, bandOffsets, bandCount } from "./state";
import { isAbortError } from "./helpers";
import { setAutoRange } from "./range";
import { bandView, TilePixels } from "./extract";

export interface PixelSample {
  px: TilePixels;
  spp: number;
  pixelCount: number;
  mask?: ArrayLike<number> | null;
}

type SampleProvider = () => Promise<PixelSample[]>;

/// Upper bound on values sorted per band. Larger inputs are subsampled on a
/// regular stride, which keeps the sort near 100 ms instead of seconds.
const MAX_VALUES = 1 << 20;

let provider: SampleProvider | null = null;
let samplesPromise: Promise<PixelSample[]> | null = null;
let seq = 0;

export function setSampleProvider(p: SampleProvider | null): void {
  provider = p;
  samplesPromise = null;
  computed.clear();
}

/// 2nd and 98th percentile of one band across the samples, in display units,
/// or null when fewer than 10 valid values exist.
export function percentileRange(
  samples: PixelSample[],
  bandIdx: number,
  nodata: number | null,
  scale: number,
  offset: number,
  maxValues = MAX_VALUES,
): [number, number] | null {
  return pooledPercentileRange(samples, [bandIdx], nodata, () => [scale, offset], maxValues);
}

/// 2nd and 98th percentile of several bands pooled together, each in its own
/// display units (`scaleOffset` gives a band's scale and offset), or null
/// when fewer than 10 valid values exist.
export function pooledPercentileRange(
  samples: PixelSample[],
  bands: number[],
  nodata: number | null,
  scaleOffset: (band: number) => [number, number],
  maxValues = MAX_VALUES,
): [number, number] | null {
  const pixels = samples.reduce((n, s) => n + s.pixelCount, 0);
  const total = pixels * bands.length;
  if (total === 0) return null;
  const step = Math.max(1, Math.ceil(total / maxValues));
  const values = new Float64Array((Math.ceil(pixels / step) + samples.length) * bands.length);
  const nd = nodata ?? NaN;
  const ndf = Math.fround(nd);
  let n = 0;
  for (const band of bands) {
    const [scale, offset] = scaleOffset(band);
    for (const s of samples) {
      const { src, stride, base } = bandView(s.px, s.spp, band);
      const mask = s.mask;
      for (let i = 0; i < s.pixelCount; i += step) {
        const v = src[base + i * stride];
        if (v === nd || v === ndf || v !== v || (mask && mask[i] === 0)) continue;
        values[n++] = v * scale + offset;
      }
    }
  }
  if (n < 10) return null;
  const sorted = values.subarray(0, n).sort();
  return [sorted[Math.floor(n * 0.02)], sorted[Math.floor(n * 0.98)]];
}

/// The bands the automatic range is taken over: every band, or the bands
/// on screen (one, or the three of a composite).
export function rangeBands(): number[] {
  if (state.rangeScope === "all") return Array.from({ length: bandCount }, (_, b) => b);
  if (state.renderMode === "3band") return [...new Set([state.bandR, state.bandG, state.bandB])];
  return [state.singleBand];
}

/// Ranges already computed for this file, by band list. Stepping back to a
/// band, or through bands under "all bands", then costs no second sort.
const computed = new Map<string, [number, number] | null>();

/// Compute and apply the automatic range for the current scope and bands.
/// If the bands change while the samples are still loading, only the latest
/// request applies its result.
export async function computeAutoRange(): Promise<void> {
  if (!provider) return;
  const mine = ++seq;
  try {
    if (!samplesPromise) {
      samplesPromise = provider();
      // A failed sample must not be cached: the next band change retries.
      samplesPromise.catch(() => { samplesPromise = null; });
    }
    const samples = await samplesPromise;
    if (mine !== seq) return;
    const bands = rangeBands().map((b) => Math.min(b, bandCount - 1));
    const key = bands.join(",");
    if (!computed.has(key)) {
      computed.set(key, pooledPercentileRange(samples, bands, nodataValue, (b) => (
        scalingActive ? [bandScales[b] ?? 1, bandOffsets[b] ?? 0] : [1, 0]
      )));
    }
    const range = computed.get(key);
    if (range) setAutoRange(range[0], range[1], "percentile");
  } catch (err) {
    if (isAbortError(err)) return;
    console.warn("[RasterEye] Could not compute percentiles:", err);
  }
}
