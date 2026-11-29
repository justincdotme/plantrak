# coverage-route

Answers one question: on a specific road-trip route, which US wireless carrier gives you the most
coverage, mile by mile?

Build a route the way you would in Google Maps (start, destination, ordered stops, alternatives,
drag the line to add a via), overlay FCC carrier coverage on the map, and get a per-carrier
scorecard for the route: percent of miles at each service tier, the longest continuous
no-coverage gap, and a ranked winner.

No API keys, no accounts, no paid services. The frontend is fully static and all route scoring
happens in your browser.

## Screenshots

![Map view with coverage overlay and route](docs/screenshot-map.png)

![Per-carrier scorecard for a scored route](docs/screenshot-scorecard.png)

## Prerequisites

- **Docker with Compose.** The pipeline runs entirely in Docker (`python:3.13-slim` with
  `tippecanoe` 2.79.0 and `go-pmtiles` 1.31.2 built in). Nothing to install on the host.
- **Node 24** for the web app. CI uses `node-version: '24'`.
- **Disk space.** Rough budget for six western states, three carriers:
  - FCC zips: about 6 GB
  - Extracted GeoPackages: about 22 GB
  - Dissolved intermediates: about 4 GB
  - PMTiles archive: high hundreds of MB, and `vite build` copies it into `web/dist`, so count
    it twice

## What it does

The FCC's Broadband Data Collection is the only free, per-carrier, nationwide coverage source. An
offline Python pipeline reads the carrier-filed GeoPackages of H3 resolution-9 hexagons, reduces
them to a best-tier-per-cell table, dissolves that into polygons, and bakes a single PMTiles
archive. The browser loads that archive over HTTP range requests, renders it with deck.gl over
MapLibre, and scores the selected route by decoding vector tiles and testing each sample point
against the coverage polygons.

### Coverage tiers

| tier | label | source layer |
|---|---|---|
| 5 | 5G-NR >=35/3 Mbps | 5G-NR 35/3 |
| 4 | 5G-NR >=7/1 Mbps | 5G-NR 7/1 |
| 3 | 4G LTE >=5/1 Mbps | 4G LTE 5/1 |
| 2 | 3G data | 3G |
| 1 | Voice/text only | Mobile Voice, no data layer |
| 0 | No coverage | none |

Each hexagon gets its best available tier for the selected environment. Pick **in-vehicle** (the
default, since this is a road-trip tool) or **outdoor stationary**; in-vehicle coverage is always a
subset of outdoor.

None of the three national carriers filed a 3G map for the currently loaded states, so tier 2 never
appears. The legend says so rather than hiding it.

### The environment toggle

In the FCC filings, in-vehicle coverage is a strict subset of outdoor stationary coverage. Carrier
consumer coverage maps (the maps on verizon.com, t-mobile.com, etc.) have no in-vehicle concept;
they correspond to the outdoor stationary data. Comparing this app's default in-vehicle view
against a carrier's own map is comparing different questions.

As a concrete example: sampling 241 points along US-95 between Las Vegas and Beatty NV, Verizon LTE
was present at 70% of points in the outdoor set but only 39% when restricted to in-vehicle. Switch
to outdoor stationary when comparing against a carrier map.

## Where things live

```
config/providers.json              provider/MVNO registry, hue assignments
scripts/
  import-bdc.sh                    sorts FCC downloads into the data tree
  build-osrm.sh                    Geofabrik download + OSRM MLD build
pipeline/
  Dockerfile                       Python 3.13 + tippecanoe + pmtiles
  docker-compose.pipeline.yml
  run.sh                           thin wrapper: docker compose run
  score_route.py                   CLI scorer
  coverage_pipeline/               stage modules: manifest, extract, reduce, dissolve, coarsen, ...
  tests/                           pytest suite
web/
  package.json                     vite, React, deck.gl, MapLibre, turf
  src/
    map/                           MapLibre map, deck.gl overlay, coverage layers, route layers
    coverage/                      PMTiles loading, tile lookup, ramp generation
    routing/                       OSRM provider, Photon geocoder
    scoring/                       sample, score, gaps, objectives, exports
    state/                         Zustand store, URL hash codec
    ui/                            sidebar, legend, scorecard, strip chart
  test/                            vitest suite
  public/data/                     sample tileset for CI (committed)
docker-compose.yml                 static Caddy container for deployment
docker-compose.osrm.yml            self-hosted OSRM
downloads/                         default drop zone for FCC zips (gitignored)
carrier-trak-data/                 sorted data tree consumed by the pipeline (gitignored)
```

## Data workflow

### Step 1: download the FCC data

The download requires a browser session and cannot be scripted. Do not automate it.

1. Go to <https://broadbandmap.fcc.gov/data-download>.
2. Open the **By Provider** tab.
3. Choose an **Availability Data As Of** date. **Use the same date for every provider.** If the
   vintages do not match, the pipeline will refuse to run.
4. Enter a provider name (for example `Verizon`, `AT&T`, `T-Mobile`).
5. Download **Mobile Broadband** and **Mobile Voice** availability, by state and technology, as
   **GeoPackage**. Choose the H3 version, not raw modeled polygons.

For each carrier and each state you want, grab all four technology files:

- `bdc_<stateFIPS>_<providerId>_4GLTE_mobile_broadband_h3_<vintage>.zip`
- `bdc_<stateFIPS>_<providerId>_5GNR_7_1_mobile_broadband_h3_<vintage>.zip`
- `bdc_<stateFIPS>_<providerId>_5GNR_35_3_mobile_broadband_h3_<vintage>.zip`
- `bdc_<stateFIPS>_<providerId>_MobileVoice_mobile_voice_h3_<vintage>.zip`

A missing technology file will not cause an error. It becomes a silent coverage hole for that
carrier, tier, and state. The import script warns about incomplete sets so you can catch this
before running the pipeline.

Also download:

- The **provider list** (`bdc_us_provider_list_<vintage>_<date>.zip`), which maps provider IDs
  to company names.
- The **Census cartographic boundary file** for states (`cb_YYYY_us_state_500k.zip`). The
  pipeline needs this to distinguish "no data loaded here" from "no coverage." Every other
  stage still runs without it; only the footprint stage stops, with instructions.

### Step 2: save everything into `downloads/`

Drop all of the downloaded zips into the `downloads/` directory at the repo root. No sorting
needed. The directory is gitignored.

```
downloads/
  bdc_04_130077_4GLTE_mobile_broadband_h3_D25_04aug2026.zip
  bdc_04_130077_5GNR_7_1_mobile_broadband_h3_D25_04aug2026.zip
  ...dozens more...
  bdc_us_provider_list_D25_04aug2026.zip
  cb_2024_us_state_500k.zip
```

### Step 3: import and build

```bash
./scripts/import-bdc.sh --run
```

That is the whole import. The script:

1. Parses each FCC filename, looks the provider ID up in `config/providers.json`, and files
   the zip into `carrier-trak-data/<dataDir>/<state>/` automatically.
2. Places the provider list zip and the Census boundary zip at the root of
   `carrier-trak-data/`.
3. Continues into `./pipeline/run.sh all`, which runs the full pipeline: ingest, reduce,
   dissolve, coarsen, tiles, footprint, summary.

Without `--run`, the script files everything and prints the pipeline command instead of
executing it.

Other flags:

| flag | effect |
|---|---|
| `--move` | Move files instead of copying them |
| `--dry-run` | Show what would happen without changing anything |
| `--help` | Print usage |

The source directory defaults to `./downloads`. Pass a different path as the first positional
argument: `./scripts/import-bdc.sh /path/to/zips --run`.

Re-running is safe. Files already present at the destination are skipped.

### Step 4: verify the output

The pipeline writes its output to `web/public/data/`:

- `coverage.pmtiles` - the vector tile archive, zoom 4 to 12
- `coverage.meta.json` - as-of date, providers, states, tier definitions, analysis zoom
- `footprint.geojson` - where coverage data is loaded

Run the dev server to see the map:

```bash
cd web && npm install && npm run dev
```

## Adding a state or region

Download that state's four technology files for every carrier you already have, drop them into
`downloads/`, and run the script:

```bash
./scripts/import-bdc.sh --run
```

The manifest discovers states from the directory tree rather than a hardcoded list, so nothing else
needs editing. The Census boundary bundle already contains every US state, so the footprint expands
automatically.

## Adding a carrier

When the import script encounters a provider ID that is not in `config/providers.json`, it stops
and tells you exactly what JSON to add. The output includes the provider ID it found and a
template for the new entry.

Add the provider to `config/providers.json` first:

```json
{ "slug": "usc", "displayName": "UScellular", "providerId": 131368, "hue": 130, "dataDir": "usc" }
```

The fields:

- **slug**: short identifier, used as internal key
- **displayName**: label shown in the UI
- **providerId**: FCC provider ID from the downloaded filename (the six-digit number after the
  state FIPS code). Also visible in the provider list zip.
- **hue**: OKLCH hue in degrees (0-360). The tier color ramp is generated from this single
  value, so the entire palette for the new carrier comes from one number. Pick a hue that
  differs from those already in use.
- **dataDir**: directory name under `carrier-trak-data/` where the script files this carrier's
  zips

Then download all four technology files for every state you want, drop them in `downloads/`, and
run the script:

```bash
./scripts/import-bdc.sh --run
```

### MVNOs

MVNOs do not file their own coverage with the FCC, so they map to a host network:

```json
{ "slug": "visible", "displayName": "Visible", "host": "vzw" }
```

They are labeled in the UI as using the host network. MVNO traffic may be deprioritized relative
to the host carrier's own subscribers, which BDC does not model.

## Running the pipeline manually

The import script's `--run` flag calls the pipeline automatically. If you need to run stages
individually, the pipeline runs in Docker:

```bash
./pipeline/run.sh all                    # ingest, reduce, dissolve, coarsen, tiles, footprint, summary
./pipeline/run.sh ingest                 # stages can be run individually
./pipeline/run.sh dissolve coarsen tiles # or in any combination
```

Budget roughly **22 GB of free disk** for the extracted GeoPackages and another few GB for the
dissolved intermediate. Extraction is idempotent, so re-running skips files already unpacked.

### Scoring a route from the command line

Useful before the UI is running, and as a cross-check against the browser scorer.

```bash
docker compose -f pipeline/docker-compose.pipeline.yml run --rm pipeline \
  python pipeline/score_route.py \
    --route pipeline/tests/fixtures/us95-lv-reno.geojson \
    --env vehicle --objective min_no_coverage
```

It accepts a GeoJSON `LineString`, a `Feature` or `FeatureCollection` wrapping one, or an OSRM
route response saved as JSON (request `geometries=geojson`).

## Running the app

```bash
cd web
npm install
npm run dev
```

Copy `web/.env.example` to `web/.env.local` to point at a different router, geocoder, basemap, or
tile archive. Every value has a working keyless default.

| variable | default |
|---|---|
| `VITE_ROUTER_URL` | `https://router.project-osrm.org` |
| `VITE_GEOCODER_URL` | `https://photon.komoot.io` |
| `VITE_BASEMAP_STYLE` | `https://tiles.openfreemap.org/styles/positron` |
| `VITE_PMTILES_URL` | `/data/coverage.pmtiles` |
| `VITE_META_URL` | `/data/coverage.meta.json` |
| `VITE_FOOTPRINT_URL` | `/data/footprint.geojson` |

Other commands: `npm run build`, `npm run test`, `npm run typecheck`, `npm run lint`.

The public OSRM demo server allows reasonable non-commercial use at no more than one request per
second and offers no uptime guarantee. The app queues every routing request to respect that.
Photon autocomplete is debounced and never fires per keystroke. If you are going to hammer either,
self-host.

## Deployment

`docker-compose.yml` runs a `plantrak-static` container (Caddy) that serves `web/dist` on port
8090. Put your own reverse proxy in front of it.

`Caddyfile.static` excludes `.pmtiles` from compression so HTTP range requests stay byte-exact.
This matters because the browser fetches tile data as byte-range reads against the archive.

`web/dist` is bind-mounted into the container, so a rebuild redeploys without restarting:

```bash
cd web && npm run build
```

## Self-hosting OSRM

`docker-compose.osrm.yml` builds and serves a local router. The Geofabrik extract is a large
third-party download, so `scripts/build-osrm.sh` prints the URL and requires you to confirm before
fetching anything.

```bash
./scripts/build-osrm.sh --confirm            # downloads us-west and runs extract/partition/customize
docker compose -f docker-compose.osrm.yml up osrm
echo 'VITE_ROUTER_URL=http://localhost:5000' >> web/.env.local
```

Budget roughly 8 GB of RAM and 40 GB of disk for a `us-west` extract. MLD is required because
OSRM only computes route alternatives under that algorithm.

## Limitations

> Coverage shown is propagation-model data filed by carriers with the FCC (Broadband Data
> Collection), as of the date shown. It is not measured performance, does not include roaming
> partners, and does not model MVNO deprioritization or congestion. Treat gaps as "probably" gaps
> and verify important segments with crowdsourced maps or your own experience.

Beyond that:

- Coverage exists only for the states whose files you downloaded. Outside that footprint the
  scorecard reports **unknown**, never "no coverage".
- The browser scorer reads simplification-free geometry at the analysis zoom, so its answers agree
  with the command-line scorer to within about one sample at hexagon boundaries.
- Sampling defaults to every 500 m. A dead spot shorter than that can be missed.
- A route that leaves the loaded states is scored as unknown rather than as a gap.
- Route alternatives come from OSRM, which only offers them for point-to-point routes. Adding a
  stop collapses the list to a single through-route.
- Geocoding uses Photon, which draws from OpenStreetMap only. US residential address coverage in
  OSM is patchy. A house number that is not mapped falls back to the street centerline, so the
  pin lands on the street rather than the building. This does not affect scoring: coverage cells
  are about 174 m across, and a street sits within one or two of them.
- Overview zoom levels (below zoom 9) use coarsened geometry. Zooms 4-6 show H3 res-6 cells,
  zooms 7-8 show res-7, and zooms 9-12 show the full res-9 dissolve. Each coarse cell displays
  the best tier present among its children, so low zooms can look more optimistic than zoom 12,
  which is what the scorecard reads.

## License

MIT. See `LICENSE`.
