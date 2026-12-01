# RasterEye

[![CI](https://github.com/belian-earth/rastereye/actions/workflows/ci.yml/badge.svg)](https://github.com/belian-earth/rastereye/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![GitHub issues](https://img.shields.io/github/issues/belian-earth/rastereye)](https://github.com/belian-earth/rastereye/issues)
[![Version](https://img.shields.io/github/package-json/v/belian-earth/rastereye)](https://github.com/belian-earth/rastereye)
[![GitHub stars](https://img.shields.io/github/stars/belian-earth/rastereye)](https://github.com/belian-earth/rastereye/stargazers)

Quick GeoTIFF viewer for VS Code and Positron. Click a `.tif` file, see it on a map.

![RasterEye demo](docs/demo.gif)

> Local files only. Powered by [deck.gl-raster](https://github.com/developmentseed/deck.gl-raster), [deck.gl](https://deck.gl), and [MapLibre GL JS](https://maplibre.org).

## Features

- Single band with colormaps (Viridis, Magma, Inferno, Plasma, Turbo, Spectral, and more), chosen by clicking the colour ramp
- 3-band composites (assign any band to R, G, B)
- Auto 2nd/98th percentile stretch; type over either end of the ramp to set it by hand
- Slide or step through the bands; stretch each band on its own or all bands alike, so a stack of years keeps one colour scale (bands named by year default to the latter)
- Scale/offset and band description metadata from GDAL tags
- Base layers: Light, Dark, OpenStreetMap (OpenFreeMap vector tiles, no API key), Satellite (Esri)
- Click any cell for a popup of its values in every band (raw and scaled), with row/col and coordinates
- Opacity slider, collapsible control panel
- Auto CRS reprojection, COG + standard (tiled and stripped) GeoTIFF support
- Palette rasters drawn with their own colour table; LERC, Deflate, LZW and ZSTD compression
- Opens without a network connection for most projected CRSs (no basemap)

## Install

Download the latest `.vsix` from [Releases](https://github.com/belian-earth/rastereye/releases), then:

```bash
code --install-extension rastereye-*.vsix
# or: positron --install-extension rastereye-*.vsix
```

Or via the UI: Extensions sidebar > `...` > *Install from VSIX*.

## Build from Source

```bash
git clone https://github.com/belian-earth/rastereye.git
cd rastereye
make              # installs deps, builds, and packages
```

Without Make: `npm install && npm run build && npm run package`

Install the result: `code --install-extension rastereye-*.vsix`

<details>
<summary>All Make targets</summary>

| Command | Description |
|---------|-------------|
| `make` | Install, build, and package |
| `make build` | Build extension + webview |
| `make test` | Run tests |
| `make package` | Create `.vsix` |
| `make clean` | Remove build artifacts |
| `make rebuild` | Clean rebuild from scratch |

</details>

## Acknowledgements

Built on [deck.gl-raster](https://github.com/developmentseed/deck.gl-raster) by Development Seed, [deck.gl](https://deck.gl) by Vis.gl, [MapLibre GL JS](https://maplibre.org), and [geotiff.js](https://geotiffjs.github.io).

## License

MIT
