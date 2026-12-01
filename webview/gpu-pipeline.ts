/// GPU render pipelines for raster tiles.
///
/// Single-band: r32float texture → nodata filter → rescale → colormap.
/// 3-band composite: rgba32float texture (R/G/B from selected bands, A=1) →
/// nodata filter (R-only) → rescale.
///
/// In both cases scale/offset are pre-baked on CPU during extraction (cheap;
/// metadata is fixed for the lifetime of a tile) and `LinearRescale` bounds
/// are vmin/vmax in display units. Both modes also use a single GPU texture
/// per tile and the same `CreateTexture` sampler — keeping each tile's load
/// path short, so deck.gl's `no-overlap` strategy can swap quadrants snappily.

import {
  Colormap,
  COLORMAP_INDEX,
  CreateTexture,
  FilterNoDataVal,
  LinearRescale,
  createColormapTexture,
  decodeColormapSprite,
} from "@developmentseed/deck.gl-raster/gpu-modules";
import colormapsPng from "@developmentseed/deck.gl-raster/gpu-modules/colormaps.png";
import {
  state, nodataValue, scalingActive, bandScales, bandOffsets,
} from "./state";
import { NODATA_SENTINEL, extractBand, extractBands, extractRgba, TilePixels } from "./extract";
import { stretchBounds } from "./range";

let colormapTexturePromise: Promise<any> | null = null;

export async function getColormapTexture(device: any): Promise<any> {
  if (!colormapTexturePromise) {
    colormapTexturePromise = (async () => {
      // colormapsPng is a Uint8Array (esbuild "binary" loader), decoded
      // in memory so no request is needed.
      const imgData = await decodeColormapSprite(colormapsPng);
      return createColormapTexture(device, imgData);
    })();
  }
  return colormapTexturePromise;
}

/// Name of the colormap entry that draws a palette file with its own colours.
export const PALETTE = "palette";

/// The open file's colour table (256 RGBA entries), when it has one.
let palette: Uint8ClampedArray | null = null;
let paletteTexture: any = null;

export function setPalette(rgba: Uint8ClampedArray | null): void {
  palette = rgba;
  paletteTexture = null;
}

export function getPalette(): Uint8ClampedArray | null {
  return palette;
}

function getPaletteTexture(device: any): any {
  if (!paletteTexture && palette) {
    paletteTexture = createColormapTexture(device, new ImageData(
      palette as Uint8ClampedArray<ArrayBuffer>, 256, 1,
    ));
  }
  return paletteTexture;
}

export function colormapIndex(name: string): number {
  const idx = (COLORMAP_INDEX as Record<string, number>)[name];
  return idx ?? COLORMAP_INDEX.viridis;
}

/// Build an r32float single-channel texture from tile data (either layout),
/// extracting the chosen band, applying GDAL scale/offset, and folding
/// NaN / nodata values into a uniform sentinel for shader-side discard.
export function buildBandTexture(
  device: any,
  px: TilePixels,
  width: number,
  height: number,
  spp: number,
  bandIdx: number,
  mask?: ArrayLike<number> | null,
): any {
  const bi = Math.min(bandIdx, spp - 1);
  const scale = scalingActive ? (bandScales[bi] ?? 1) : 1;
  const offset = scalingActive ? (bandOffsets[bi] ?? 0) : 0;
  const bandData = extractBand(
    px, width * height, spp, bandIdx, nodataValue, scale, offset, mask,
  );

  return device.createTexture({
    data: bandData,
    width,
    height,
    format: "r32float",
    // r32float linear filtering requires OES_texture_float_linear which isn't
    // universally available. Nearest also keeps the nodata sentinel intact for
    // FilterNoDataVal's exact-match discard.
    sampler: { minFilter: "nearest", magFilter: "nearest" },
  });
}

/// Build a single rgba32float texture with the user-selected R/G/B bands
/// interleaved into the corresponding RGBA channels (alpha set to 1). Same
/// scale/offset baking and nodata-sentinel logic as `buildBandTexture`.
/// Single texture upload — same shape as single-band, just RGBA instead of R.
export function buildRgbaBandsTexture(
  device: any,
  px: TilePixels,
  width: number,
  height: number,
  spp: number,
  bandR: number,
  bandG: number,
  bandB: number,
  mask?: ArrayLike<number> | null,
): any {
  const ri = Math.min(bandR, spp - 1);
  const gi = Math.min(bandG, spp - 1);
  const bi = Math.min(bandB, spp - 1);

  const scaleOf = (b: number) => (scalingActive ? (bandScales[b] ?? 1) : 1);
  const offsetOf = (b: number) => (scalingActive ? (bandOffsets[b] ?? 0) : 0);

  const out = extractRgba(
    px, width * height, spp, bandR, bandG, bandB, nodataValue,
    [scaleOf(ri), scaleOf(gi), scaleOf(bi)],
    [offsetOf(ri), offsetOf(gi), offsetOf(bi)],
    mask,
  );

  return device.createTexture({
    data: out,
    width,
    height,
    format: "rgba32float",
    sampler: { minFilter: "nearest", magFilter: "nearest" },
  });
}

/// Largest texture array a tile may take: every band as float32. Above
/// this, a tile holds only the bands on screen and a band change re-reads
/// the tiles. At 16 MiB, 512 px tiles keep up to 16 bands and 256 px tiles
/// up to 64, and a screen of tiles stays within a few hundred MiB of GPU
/// memory.
export const BAND_ARRAY_MAX_BYTES = 16 * 1024 * 1024;

/// WebGL 2 guarantees at least this many layers in a texture array.
const MAX_ARRAY_LAYERS = 256;

/// True if a tile of this size can hold every band as a texture array.
export function fitsBandArray(width: number, height: number, bands: number): boolean {
  return bands <= MAX_ARRAY_LAYERS && width * height * bands * 4 <= BAND_ARRAY_MAX_BYTES;
}

/// Every band of a tile as one r32float texture array, layer i = band i,
/// with scale/offset baked in and nodata folded into the sentinel. The
/// render pipeline picks the band on screen with a uniform, so a band
/// change, or a switch to a composite, needs no new tile data.
export function buildBandArrayTexture(
  device: any,
  px: TilePixels,
  width: number,
  height: number,
  spp: number,
  mask?: ArrayLike<number> | null,
): any {
  const data = extractBands(px, width * height, spp, nodataValue, (b) => (
    scalingActive ? [bandScales[b] ?? 1, bandOffsets[b] ?? 0] : [1, 0]
  ), mask);
  return device.createTexture({
    dimension: "2d-array",
    format: "r32float",
    width,
    height,
    depth: spp,
    mipLevels: 1,
    data,
    // Nearest: r32float is not filterable everywhere, and the nodata
    // sentinel must reach FilterNoDataVal unblended.
    sampler: {
      minFilter: "nearest",
      magFilter: "nearest",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
    },
  });
}

/// First stage of a pipeline: samples one layer of a band array into
/// `color.r`, as CreateTexture does for a single-band texture.
const SampleArrayBand = {
  name: "sampleArrayBand",
  fs: `\
uniform sampleArrayBandUniforms {
  int band;
} sampleArrayBand;
`,
  inject: {
    "fs:#decl": `
precision highp sampler2DArray;
uniform highp sampler2DArray bandArray;
`,
    "fs:DECKGL_FILTER_COLOR": /* glsl */ `
      color = vec4(texture(bandArray, vec3(geometry.uv, float(sampleArrayBand.band))).r, 0.0, 0.0, 1.0);
    `,
  },
  uniformTypes: { band: "i32" },
  getUniforms: (props: { bandArray?: any; band?: number }) => ({
    band: props.band ?? 0,
    bandArray: props.bandArray,
  }),
} as const;

/// First stage of a composite: samples three layers of a band array into
/// `color.rgb`, as CreateTexture does for an RGBA composite texture.
const SampleArrayRgb = {
  name: "sampleArrayRgb",
  fs: `\
uniform sampleArrayRgbUniforms {
  int r;
  int g;
  int b;
} sampleArrayRgb;
`,
  inject: {
    "fs:#decl": `
precision highp sampler2DArray;
uniform highp sampler2DArray rgbArray;
`,
    "fs:DECKGL_FILTER_COLOR": /* glsl */ `
      color = vec4(
        texture(rgbArray, vec3(geometry.uv, float(sampleArrayRgb.r))).r,
        texture(rgbArray, vec3(geometry.uv, float(sampleArrayRgb.g))).r,
        texture(rgbArray, vec3(geometry.uv, float(sampleArrayRgb.b))).r,
        1.0
      );
    `,
  },
  uniformTypes: { r: "i32", g: "i32", b: "i32" },
  getUniforms: (props: { rgbArray?: any; r?: number; g?: number; b?: number }) => ({
    r: props.r ?? 0,
    g: props.g ?? 1,
    b: props.b ?? 2,
    rgbArray: props.rgbArray,
  }),
} as const;

/// The first stage of a render pipeline: what puts the pixel into `color`.
export type SampleStage = { module: any; props: Record<string, unknown> };

/// Sample a single-band or composite texture as it is.
export function sampleTexture(texture: any): SampleStage {
  return { module: CreateTexture, props: { textureName: texture } };
}

/// Sample the bands on screen (state) from a band array: one band, or the
/// composite's three.
export function sampleBandArray(array: any): SampleStage {
  const last = Math.max(0, (array.depth ?? 1) - 1);
  const clamp = (b: number) => Math.min(b, last);
  return state.renderMode === "3band"
    ? {
        module: SampleArrayRgb,
        props: { rgbArray: array, r: clamp(state.bandR), g: clamp(state.bandG), b: clamp(state.bandB) },
      }
    : { module: SampleArrayBand, props: { bandArray: array, band: clamp(state.singleBand) } };
}

/// Render-time pipeline (single-band). Reads `state` for rescale/colormap;
/// callers must list those state fields in `updateTriggers.renderTile` so
/// deck.gl re-emits the pipeline when they change.
export function buildSinglebandPipeline(
  sample: SampleStage,
  colormapTexture: any,
  device: any,
): any[] {
  if (state.colormap === PALETTE && palette) {
    // Pixel values are indices into the file's colour table. Rescaling
    // [-0.5, 255.5] to [0, 1] lands index i on the centre of texel i, so the
    // lookup is exact and the value range controls do not apply.
    return [
      sample,
      { module: FilterNoDataVal, props: { value: NODATA_SENTINEL } },
      { module: LinearRescale, props: { rescaleMin: -0.5, rescaleMax: 255.5 } },
      {
        module: Colormap,
        props: { colormapTexture: getPaletteTexture(device), colormapIndex: 0 },
      },
    ];
  }
  const [rescaleMin, rescaleMax] = stretchBounds();
  return [
    sample,
    { module: FilterNoDataVal, props: { value: NODATA_SENTINEL } },
    { module: LinearRescale, props: { rescaleMin, rescaleMax } },
    {
      module: Colormap,
      props: {
        colormapTexture,
        colormapIndex: colormapIndex(state.colormap),
        reversed: state.colormapReversed,
      },
    },
  ];
}

/// Render-time pipeline (3-band composite). The first stage puts (R-band,
/// G-band, B-band, 1) into `color`, from an RGBA texture or a band array; the
/// nodata filter discards R-channel sentinel pixels and `LinearRescale`
/// applies the same vmin/vmax to all three channels (shared rescale, R-only
/// nodata).
export function build3bandPipeline(sample: SampleStage): any[] {
  const [rescaleMin, rescaleMax] = stretchBounds();
  return [
    sample,
    { module: FilterNoDataVal, props: { value: NODATA_SENTINEL } },
    { module: LinearRescale, props: { rescaleMin, rescaleMax } },
  ];
}

/// Decoded colormap sprite (256 px wide, one row per colormap) for the
/// control-panel preview, so the preview shows exactly what the GPU samples.
let spritePromise: Promise<ImageData> | null = null;
export function getColormapSprite(): Promise<ImageData> {
  if (!spritePromise) spritePromise = decodeColormapSprite(colormapsPng);
  return spritePromise;
}
