/// Pure per-band pixel extraction shared by the GPU texture builders.
///
/// Tiles from @developmentseed/geotiff arrive in one of two layouts depending
/// on the file's PlanarConfiguration: pixel-interleaved (one buffer, stride =
/// samples-per-pixel) or band-separate (one buffer per band, GDAL
/// INTERLEAVE=BAND). Both are handled here.

/// Float32 sentinel for replaced NaN / nodata pixels. Far outside any plausible
/// raster value range, so it can be matched exactly by FilterNoDataVal.
export const NODATA_SENTINEL = -3.4028235e38;

export type TilePixels = {
  /** Pixel-interleaved buffer (PlanarConfiguration = 1). */
  data?: ArrayLike<number>;
  /** Per-band buffers (PlanarConfiguration = 2). */
  bands?: ArrayLike<number>[];
};

/// Strided view over one band, uniform across both tile layouts:
/// band value for pixel i is `src[base + i * stride]`.
export function bandView(
  px: TilePixels,
  spp: number,
  bandIdx: number,
): { src: ArrayLike<number>; stride: number; base: number } {
  const bi = Math.min(bandIdx, spp - 1);
  if (px.bands) {
    return { src: px.bands[bi], stride: 1, base: 0 };
  }
  return { src: px.data!, stride: spp, base: bi };
}

/// Extract one band as Float32, applying GDAL scale/offset and folding
/// NaN / nodata / masked-out pixels into NODATA_SENTINEL for shader-side
/// discard. The sentinel is preserved verbatim (not run through scale/offset)
/// so FilterNoDataVal can match it exactly.
///
/// Nodata is matched as both the double from the tag and its float32
/// rounding (see isNodata in helpers.ts). `mask` is the file's internal
/// validity mask, when it has one: 0 marks an invalid pixel.
export function extractBand(
  px: TilePixels,
  pixelCount: number,
  spp: number,
  bandIdx: number,
  nodata: number | null,
  scale: number,
  offset: number,
  mask?: ArrayLike<number> | null,
): Float32Array {
  const out = new Float32Array(pixelCount);
  fillBand(out, px, pixelCount, spp, bandIdx, nodata, scale, offset, mask);
  return out;
}

/// Every band, one after another (band 0's pixels, then band 1's, ...), the
/// layer order of a texture array, with the same scale/offset baking and
/// nodata-sentinel logic as `extractBand`.
export function extractBands(
  px: TilePixels,
  pixelCount: number,
  spp: number,
  nodata: number | null,
  scaleOffset: (band: number) => [number, number],
  mask?: ArrayLike<number> | null,
): Float32Array {
  const out = new Float32Array(pixelCount * spp);
  for (let b = 0; b < spp; b++) {
    const [scale, offset] = scaleOffset(b);
    fillBand(out.subarray(b * pixelCount, (b + 1) * pixelCount),
      px, pixelCount, spp, b, nodata, scale, offset, mask);
  }
  return out;
}

function fillBand(
  out: Float32Array,
  px: TilePixels,
  pixelCount: number,
  spp: number,
  bandIdx: number,
  nodata: number | null,
  scale: number,
  offset: number,
  mask?: ArrayLike<number> | null,
): void {
  const { src, stride, base } = bandView(px, spp, bandIdx);
  const nd = nodata ?? NaN;
  const ndf = Math.fround(nd);
  for (let i = 0; i < pixelCount; i++) {
    const v = src[base + i * stride];
    out[i] = (v === nd || v === ndf || v !== v || (mask && mask[i] === 0))
      ? NODATA_SENTINEL
      : v * scale + offset;
  }
}

/// Extract three bands into RGBA channels (alpha = 1) with the same
/// scale/offset baking and nodata-sentinel logic as `extractBand`.
export function extractRgba(
  px: TilePixels,
  pixelCount: number,
  spp: number,
  bandR: number,
  bandG: number,
  bandB: number,
  nodata: number | null,
  scales: [number, number, number],
  offsets: [number, number, number],
  mask?: ArrayLike<number> | null,
): Float32Array {
  const out = new Float32Array(pixelCount * 4);
  const r = bandView(px, spp, bandR);
  const g = bandView(px, spp, bandG);
  const b = bandView(px, spp, bandB);
  const [sR, sG, sB] = scales;
  const [oR, oG, oB] = offsets;
  const nd = nodata ?? NaN;
  const ndf = Math.fround(nd);
  const bad = (v: number) => v === nd || v === ndf || v !== v;

  for (let i = 0; i < pixelCount; i++) {
    const dnR = r.src[r.base + i * r.stride];
    const dnG = g.src[g.base + i * g.stride];
    const dnB = b.src[b.base + i * b.stride];
    const o = i * 4;
    const masked = !!mask && mask[i] === 0;
    out[o]     = (masked || bad(dnR)) ? NODATA_SENTINEL : dnR * sR + oR;
    out[o + 1] = (masked || bad(dnG)) ? NODATA_SENTINEL : dnG * sG + oG;
    out[o + 2] = (masked || bad(dnB)) ? NODATA_SENTINEL : dnB * sB + oB;
    out[o + 3] = 1;
  }
  return out;
}

/// Normalize a decoded tile array (either layout) into TilePixels plus its
/// samples-per-pixel count.
export function tilePixels(arr: {
  layout?: string;
  data?: ArrayLike<number>;
  bands?: ArrayLike<number>[];
  count?: number;
  width: number;
  height: number;
  mask?: ArrayLike<number> | null;
}): { px: TilePixels; spp: number } {
  if (arr.layout === "band-separate") {
    let bands = arr.bands!;
    const count = arr.count ?? bands.length;
    const n = arr.width * arr.height;
    // @developmentseed/geotiff's LERC decoder returns a pixel-interleaved
    // multi-band tile as one array holding every band in sequence, labelled
    // as a single band. Split it so each band is addressable.
    if (bands.length === 1 && count > 1 && bands[0].length === n * count) {
      const packed = bands[0] as any;
      bands = Array.from({ length: count }, (_, b) => packed.subarray(b * n, (b + 1) * n));
    }
    return { px: { bands }, spp: count };
  }
  const data = arr.data!;
  const spp =
    arr.count ??
    Math.max(1, Math.round(data.length / (arr.width * arr.height)));
  return { px: { data }, spp };
}
