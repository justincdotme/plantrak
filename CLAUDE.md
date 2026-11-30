# CLAUDE.md

## Source of truth

`PROMPT.md` at the repo root is the specification. Read it before changing anything. This file
summarizes it and tracks progress; where the two disagree, `PROMPT.md` wins unless this file
records an explicit decision to deviate.

`PROMPT.md` is verbatim as the user wrote it. Do not edit or reformat it.

## Standing rules

- **No commits.** Never run `git commit`, `git push`, `git checkout`, `git stash`, or anything that
  rewrites history. Staging with `git add` is fine. The user commits. This overrides `PROMPT.md`
  §0/§9, which asks for per-phase commits.
- **HARD GATE: no automated fetching from government or data-provider sites.** Never script, curl,
  crawl, or otherwise programmatically hit `broadbandmap.fcc.gov`, `fcc.gov`, `census.gov`,
  Geofabrik, or any comparable site. npm, PyPI, and public GitHub clones are the only permitted
  network fetches. If an input is missing, stop and ask the user to provide it.
- `carrier-trak-data/` and `data/` are gitignored and must stay that way.

## Non-negotiables (PROMPT.md §1)

- Zero-cost, zero-account stack. No API keys anywhere. `npm install && npm run dev` works after the
  pipeline has run.
- Fully static frontend. No application server at runtime. Coverage is served as PMTiles over HTTP
  range requests. All route scoring happens in the browser.
- Google-style route steering: start, destination, ordered intermediate stops (add, remove,
  reorder), alternatives when there are no stops, and drag-the-line to insert a stop.
- Respect third-party usage policies. OSRM demo is capped at 1 request per second and is
  non-commercial. Photon autocomplete is debounced, never fired per keystroke. Both URLs are
  env-configurable.
- Honest labeling. The UI shows the data vintage and the §7 disclaimer.
- MIT license, with attribution for OpenStreetMap, OSRM, Photon, the basemap provider, MapLibre,
  deck.gl, PMTiles/Protomaps, and the FCC BDC.

## Tier and color model (PROMPT.md §3)

| tier | label | source layer |
|---|---|---|
| 5 | 5G-NR >=35/3 Mbps | 5G-NR 35/3 |
| 4 | 5G-NR >=7/1 Mbps | 5G-NR 7/1 |
| 3 | 4G LTE >=5/1 Mbps | 4G LTE 5/1 |
| 2 | 3G data | 3G |
| 1 | Voice/text only | Voice map, no data layer |
| 0 | No coverage | none |

**Tier 2 is unreachable with the current downloads.** No carrier filed a 3G file for any of the six
states, so the ladder collapses to 5/4/3/1/0. The legend says so.

Each hex gets its best available tier for the selected environment. Environment is either
in-vehicle (default, this is a road-trip tool) or outdoor stationary. Both are precomputed.

Each provider owns an OKLCH hue family; tier maps to lightness and chroma within that family, with
tier 5 darkest and most saturated. Ramps are generated from the single `hue` value in
`config/providers.json`, so adding a provider is one line. Never use carrier marketing names for
tiers.

## Verified data schema

Discovered by reading the GeoPackages directly out of the zips with stdlib `sqlite3`
(`Connection.deserialize`), no extraction and no GDAL.

Mobile broadband H3 table (`4GLTE`, `5GNR_7_1`, `5GNR_35_3`):

```sql
CREATE TABLE "<table>" (
  "fid" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "geom" POLYGON,            -- EPSG:4326, GPKG blob with envelope; redundant with h3_res9_id
  "frn" TEXT(80), "providerid" INTEGER, "brandname" TEXT(80),
  "technology" MEDIUMINT,    -- 400 = 4G LTE, 500 = 5G-NR
  "mindown" REAL|MEDIUMINT, "minup" REAL|MEDIUMINT,   -- declared type varies per file
  "minsignal" MEDIUMINT,     -- dBm bucket, -120..-50
  "environmnt" MEDIUMINT,    -- 0 or 1, see below
  "h3_res9_id" TEXT(80)      -- e.g. '8928a096007ffff'
)
```

Mobile voice H3 table (`MobileVoice`): the same minus `technology`, `mindown`, `minup`,
`minsignal`.

1. **Read the table name from `gpkg_contents.table_name`.** It does not always match the file stem.
   T-Mobile files named `..._D25_04aug2026.gpkg` contain a table named `..._D25_04may2026`.
   Deriving the table name from the filename breaks on a third of the tree.
2. **`h3_res9_id` is unique within a file.** Verified at 131,605/131,605 and 769,146/769,146. Every
   cell appears exactly once, carrying one `environmnt` value.
3. **`environmnt` 0 = outdoor stationary, 1 = in-vehicle mobile.** Evidence: `env=1` rows sit about
   10 dB stronger on `minsignal` than `env=0` (T-Mobile NV LTE modal -90 vs -100; Verizon NV
   5G-35/3 modal -80 vs -90), which is the vehicle penetration loss margin. Because in-vehicle
   coverage is physically a subset of outdoor coverage and each cell appears once:
   - outdoor stationary cell set = every row in the file
   - in-vehicle cell set = rows where `environmnt = 1`

   The reduce stage asserts this subset relation and fails the run if a future vintage encodes it
   differently.
4. **No 3G anywhere.** Only four technology files exist per carrier per state.
5. Provider IDs: `130077` AT&T Inc. (`att/`), `130403` T-Mobile (`tmob/`), `131425` Verizon
   Communications Inc. (`vzw/`). The provider list CSV has columns `frn,provider_id,holding_company`
   with many FRNs per `provider_id`. `brandname` inside the data is the friendlier string.
6. State FIPS present: `04` AZ, `06` CA, `16` ID, `32` NV, `41` OR, `53` WA. 72 coverage zips =
   3 carriers x 6 states x 4 technologies, plus one provider list zip.
7. Volume: 6.0 GB zipped, about 22 GB extracted, roughly 288 bytes per row, about 75M source rows.

## Decisions made

| Decision | Rationale |
|---|---|
| License is MIT, replacing the AGPL-3.0 in the initial commit | User confirmed; `PROMPT.md` §1 wins |
| No commits at any point; staging is allowed | User will make one commit at the end |
| Footprint comes from a Census state boundary file the user places in `carrier-trak-data/` | User chose accuracy over a derived hull; the hard gate forbids downloading it |
| Data vintage displayed as December 31, 2025, published 2026-08-04 | User confirmed the FCC "Availability Data As Of" selection; `D25` is the filing period, `04aug2026` is the generation date |
| Pipeline runs only in Docker on `python:3.13-slim` | Host is Python 3.14 with no GDAL, tippecanoe, or pmtiles. numpy >=2.5 needs >=3.12 and h3ronpy's abi3 wheel is unvalidated on 3.14 |
| GeoPackages are read with stdlib `sqlite3`, not geopandas or pyogrio | `h3_res9_id` makes `geom` redundant, so attribute-only reads skip the whole GDAL stack over 22 GB. Deviates from `PROMPT.md` §4's library list. `shapely` is still used for the footprint |
| No `h3ronpy` | Last release Nov 2024, 2026 commits are Dependabot only. The partitioned dissolve keeps pure `h3` memory bounded |
| Dissolve is partitioned by H3 res-3 parent | About 120 partitions across the region, at most ~117k cells each. Bounds memory, parallelizes, keeps the feature count near 2,900. Sorting by uint64 cell already groups a parent's children contiguously |
| `maplibre-gl` 6.x with `@deck.gl/maplibre` | 5.x carried an XSS advisory. `@deck.gl/mapbox` cannot drive MapLibre 6, so the overlay is `MapLibreOverlay` from `@deck.gl/maplibre`. MapLibre 6 locates its worker relative to its own module, which breaks once bundled, so `MapView.tsx` calls `setWorkerUrl` with a vite `?url` import or the basemap never renders |
| npm `overrides` for `fflate` and `image-size` | `@luma.gl/gltf` and `@loaders.gl/compression` pin vulnerable versions. `image-size` only reaches the Node-only `texture-compressor` CLI, which the browser never runs. `npm audit`'s suggested fix downgrades deck.gl; do not apply it |
| `typescript` pinned to 6.0.3, not 7.0.2 | `typescript-eslint@8.74.0` peer range is `>=4.8.4 <6.1.0`. TS 7 is the Go port with no lint support yet |
| `-pn` replaces `--detect-shared-borders` | Upstream marks `--detect-shared-borders` DEPRECATED. Deviates from `PROMPT.md` §4 |
| Analysis zoom = maxzoom = 12, built with `-pS` | `-pS` leaves maxzoom geometry unsimplified, so point-in-polygon is exact to the MVT integer grid, about 2.4 m at z12 against ~174 m hex edges |
| Tile attributes are `{provider, env, tier}` | Packing both environments into one feature set would shrink the archive by roughly 30%, but `PROMPT.md` §4 is explicit |
| Defaults: in-vehicle environment, corridor on at 5 km, tier floor 0, all providers on | Road-trip tool, matches `PROMPT.md` §5 |
| `pyogrio` added for reading the Census boundary shapefile | The only alternative was a hand-rolled shapefile parser once geopandas was dropped |
| PMTiles protocol registration moved to `map/pmtilesProtocol.ts` | Keeps it out of `coverage/archive.ts` so the scorer can run under vitest in Node without importing MapLibre |
| Static deployment via Caddy in Docker | `docker-compose.yml` runs a `plantrak-static` container serving `web/dist`; the host Caddy reverse-proxies to it. `Caddyfile.static` excludes `.pmtiles` from compression so range requests stay byte-exact |

## Tile generation

Zoom 12 is both the max zoom and the analysis zoom. The browser scorer reads polygons at this
zoom, so geometry there must stay unsimplified and no feature may be dropped. `-pS` gives full
fidelity at max zoom while letting the overview zooms simplify freely.

The original flags included `--no-simplification-of-shared-nodes` (`-pn`),
`--no-tile-size-limit` (`-pk`), and `--no-feature-limit` (`-pf`). That combination was wrong:
coverage tiers tile the plane on a shared H3 grid and all three carriers use that same grid, so
nearly every vertex is shared between features. Protecting shared nodes therefore protected the
entire boundary network from simplification, and removing the size cap meant nothing bounded the
overview zooms. A zoom 5 tile reached 22 MB and the map painted in patches.

The replacement is `-pS -pt -S 10 -as`. Measured on an 887 feature regional subset:

| variant | z5 tile | z12 tile | archive | build | z5 provider/env/tier combos kept |
|---|---|---|---|---|---|
| original (`-pn -pk -pf`) | 10.3 MB | 2762 B | 145 MB | 986 s | not measurable |
| drop `-pn` only | 6.3 MB | 2414 B | 130 MB | 372 s | not measurable |
| drop `-pn`, restore cap (`-as`) | 366 KB | 2411 B | 95 MB | 434 s | 20 of 24 |
| keep `-pn`, restore cap | 392 KB | 2771 B | 99 MB | 837 s | 20 of 24 |
| `--grid-low-zooms` | 392 KB | 2411 B | 152 MB | 1356 s | not measurable |
| **chosen: `-S 10 -as`** | **315 KB** | **2411 B** | **95 MB** | **306 s** | **24 of 24** |

Raw tile size alone was not enough as a deciding criterion, because `--drop-densest-as-needed`
discards features and all three carriers overlap geographically, so dropping could remove an
entire carrier from the overview. Simplifying hard first (`-S 10`) means the size cap is rarely
reached, so almost nothing is dropped, and all 24 provider/environment/tier combinations
survive at zoom 5.

The `-S 10 -as` build met the byte target by destroying content. On tile z5/5/11 it kept 48 of
1,796 features and 53k of 30.2M vertices, so the regional map showed scattered specks instead of
coverage. Simplification cannot substitute for aggregation: an H3 boundary network has no
redundant vertices for Douglas-Peucker to remove, so the tolerance that finally fits the cap is
the one that deletes the polygon.

The archive is therefore a three-source zoom pyramid, merged with `tile-join` under the single
layer name `coverage`, so the frontend needs no zoom-aware switching:

| source | resolution | cell width | zooms |
|---|---|---|---|
| coarse | H3 res 6 | 6.4 km | 4 to 6 |
| middle | H3 res 7 | 1.2 km | 7 to 8 |
| detail | H3 res 9 | 174 m | 9 to 12 |

All three use `-pS -pt -as`. `-S 10` is gone, and `pipeline/tests/test_tiles.py` fails if it or
`-pk`, `-pf`, `-pn` returns on any of the three commands.

Coarsening takes the MAX tier among a parent's children. An earlier majority rule (highest tier
reached by at least half the children) was wrong: corridor-shaped coverage never wins a majority,
so a highway LTE strip filling about 30 percent of a 36 km^2 res-6 cell lost the vote to the
wider voice-only footprint and the whole cell rendered as voice only. That erased the corridor
users came to see. Max generalizes toward the best tier present, which is what carrier maps do;
the overstatement is bounded by the coarse cell width and resolves at zoom 9.

Measured on the merged archive, 374 MB:

| zoom | median | max |
|---|---|---|
| 4 | 85.6 KB | 142.0 KB |
| 5 | 11.2 KB | 147.8 KB |
| 6 | 15.1 KB | 52.7 KB |
| 7 | 42.0 KB | 85.3 KB |
| 8 | 13.9 KB | 27.5 KB |
| 9 | 130.6 KB | 354.9 KB |
| 10 | 38.5 KB | 110.0 KB |
| 11 | 12.1 KB | 33.1 KB |
| 12 | 3.7 KB | 10.2 KB |

All 24 provider/environment/tier combinations survive at z5, z7 and z8, and z12 drops nothing.
The acceptance check is that no test point is downgraded: for six points along US-95 between Las
Vegas and Beatty, in both environments, the res-7 and res-6 tiers are greater than or equal to
the res-9 tier.

Zoom 12 fidelity outranks size, since the browser scorer does point-in-polygon there. The check
is the browser versus CLI scorer comparison, which agreed on 73 of 74 fields after the flag
change against a 77 of 78 baseline, with the same single 0.1 percentage point edge-quantization
mismatch and the same winner in both environments.

## Investigations

### Zoomed-out freeze

Zooming below about z8 froze the tab. Three parallel investigations agreed on the cause.

The archive shipped with `-pn -pk -pf`, which removed every size and feature cap and, because all
three carriers tile the plane on the same H3 grid, protected nearly every vertex from
simplification. One z5 tile reached 24.9 MB compressed, 62.7 MB decompressed, 1,796 features and
27.4 million vertices. Nine such tiles cover a Southwest viewport.

The layer stack multiplied that by three. `buildCoverageLayers` created one `PMTilesMVTLayer` per
provider, and deck.gl caches tiles per layer instance, so each layer independently fetched,
decoded and tessellated the same tile, then discarded two thirds of the result through the
provider check in `getFillColor`. At z5 that meant 27 range requests, 431 MB decoded and 187
million vertices sent through earcut on the main thread. Tessellation, not fetch, was the stall:
decompression and MVT parsing are async or worker-side, earcut is not.

Tile fetching itself was never at fault. `minZoom` and `maxZoom` come from `coverage.meta.json`,
so at map zoom 5 the layer requests z5 tiles and never fans out to deeper ones.

The first fix overcorrected. Capping tile size with `-S 10 -as` cleared the freeze but cut
zoom 5 from 1,796 features to 48, leaving a map of scattered specks. Byte size alone was the
wrong acceptance criterion; the rebuilt pyramid is checked on feature and vertex counts as well.

The second fix then misrepresented tiers. Aggregating res-9 to res-6 by majority downgraded
highway corridors to voice only, so a user comparing Verizon in-vehicle against Verizon's own
map saw coverage that was not there in our rendering. Fixed by switching to a max rule and
adding a res-7 level for zooms 7 and 8. Byte size, feature count, and per-point tier are now all
acceptance criteria, because each of the first two fixes passed the previous round's checks and
still shipped a wrong map.


## Repo layout

```
PROMPT.md                   specification, verbatim, do not edit
CLAUDE.md                   this file
LICENSE                     MIT
config/providers.json       provider and MVNO registry, hues, palette
Caddyfile.static            Caddy config for the static container (excludes .pmtiles from compression)
docker-compose.yml          plantrak-static container serving web/dist on port 8090
docker-compose.osrm.yml     self-hosted OSRM: prepare profile + routed service
scripts/build-osrm.sh       downloads Geofabrik us-west extract (user-confirmed) and runs OSRM MLD pipeline
.github/workflows/ci.yml    pipeline: ruff + pytest; web: tsc + eslint + vitest + vite build
carrier-trak-data/          user's FCC downloads (gitignored, ~6 GB)
data/                       pipeline scratch: extracted/ and intermediate/ (gitignored, ~22 GB)
docs/superpowers/plans/     implementation plan

pipeline/
  Dockerfile                python:3.13-slim + tippecanoe 2.79.0 + go-pmtiles 1.31.2
  docker-compose.pipeline.yml
  pyproject.toml            h3, pyarrow, shapely, numpy, pyogrio; dev: pytest, ruff
  run.sh                    thin wrapper for docker compose run
  score_route.py            CLI scorer: GeoJSON or OSRM JSON + reduced parquet -> scorecard
  coverage_pipeline/
    __main__.py             CLI: ingest | reduce | dissolve | tiles | footprint | summary | all
    manifest.py             walk carrier-trak-data/, parse filenames, cross-check provider list
    extract.py              idempotent unzip into data/extracted/
    gpkg.py                 read GeoPackage tables via sqlite3, resolve table via gpkg_contents
    tiers.py                technology/speed -> tier ladder, tier labels, env constants
    reduce.py               per-provider best-tier reduction -> parquet
    dissolve.py             res-3-partitioned h3 dissolve -> newline-delimited GeoJSON
    coarsen.py              res-9 to res-6 and res-7 max-tier aggregation for the overview zooms
    tiles.py                tippecanoe invocation -> coverage.pmtiles + coverage.meta.json
    footprint.py            Census state boundaries -> footprint.geojson
    summary.py              km^2 per provider per tier, archive size
    scoring.py              shared scorecard math (sampling, tier series, gaps, objectives)
    config.py               paths and constants
    paths.py                directory path helpers
  tests/
    test_manifest.py  test_tiers.py  test_reduce.py  test_scoring.py  test_dissolve.py
    test_tiles.py           guards the tippecanoe flags against the uncapping regression
    test_coarsen.py         max-tier aggregation
    fixtures/
      gpkg_factory.py       synthetic GeoPackage builder for tests
      make_sample_tileset.py  builds the committed sample-coverage.pmtiles
      us95-lv-reno.geojson  hand-traced route fixture for CLI scorer acceptance

web/
  package.json  vite.config.ts  tsconfig.json  eslint.config.js  .env.example  index.html
  src/
    main.tsx  App.tsx  styles.css  vite-env.d.ts
    config/env.ts             VITE_ROUTER_URL, VITE_GEOCODER_URL, VITE_BASEMAP_STYLE, VITE_PMTILES_URL
    config/providers.ts       loads config/providers.json, types, MVNO resolution
    coverage/meta.ts          fetch coverage.meta.json + footprint.geojson
    coverage/ramps.ts         OKLCH tier ramp generation per provider hue
    coverage/rampCache.ts     memoized ramp lookup
    coverage/archive.ts       single shared PMTiles instance
    coverage/useCoverage.ts   React hook for coverage data loading
    coverage/PMTilesMVTLayer.ts  MVTLayer subclass reading from PMTiles archive
    coverage/tileLookup.ts    tile fetch/cache, MVT decode, tile-local point-in-polygon
    map/pmtilesProtocol.ts    PMTiles protocol registration (isolated from MapLibre for testability)
    map/MapView.tsx           MapLibre map + MapLibreOverlay lifecycle
    map/coverageLayers.ts     coverage layer factory with corridor MaskExtension
    map/routeLayers.ts        route lines, markers, drag-to-reroute
    map/useDragToReroute.ts   drag interaction hook
    map/HoverTooltip.tsx      per-provider tier at cursor
    routing/types.ts          RoutingProvider interface, Waypoint, RouteResult
    routing/osrm.ts           OsrmProvider with 1 req/s queue
    routing/geocoder.ts       Photon forward/reverse + debounce + abort
    routing/useRouting.ts     routing orchestration hook
    scoring/sample.ts         sample a LineString every N meters
    scoring/score.ts          sample points -> per-provider tier series
    scoring/gaps.ts           gap runs, longest gap, gaps > 1 mile
    scoring/objectives.ts     winner ranking objectives
    scoring/exports.ts        CSV / GeoJSON blob downloads
    scoring/types.ts          scoring data types
    scoring/useScoring.ts     scoring orchestration hook
    state/store.ts            Zustand store
    state/urlHash.ts          encode/decode shareable URL hash
    ui/Sidebar.tsx  RouteBuilder.tsx  WaypointRow.tsx  AlternativesList.tsx
    ui/LegendPanel.tsx  Scorecard.tsx  StripChart.tsx  SummaryTable.tsx  Footer.tsx
  test/
    ramps.test.ts  sample.test.ts  gaps.test.ts  objectives.test.ts
    tileLookup.test.ts  urlHash.test.ts  geocoder.test.ts  osrm.test.ts  stripChart.test.ts
  public/data/
    sample-coverage.pmtiles       committed synthetic tileset for CI tests
    sample-coverage.meta.json     metadata for the synthetic tileset
    sample-footprint.geojson      footprint for the synthetic tileset
```

## Commands

```bash
# pipeline (always in Docker)
./pipeline/run.sh all              # ingest, reduce, dissolve, coarsen, tiles, footprint, summary
./pipeline/run.sh ingest           # individual stages also work
docker compose -f pipeline/docker-compose.pipeline.yml run --rm pipeline pytest pipeline/tests -v
docker compose -f pipeline/docker-compose.pipeline.yml run --rm pipeline ruff check pipeline

# CLI scorer
docker compose -f pipeline/docker-compose.pipeline.yml run --rm pipeline \
  python pipeline/score_route.py --route route.geojson --env vehicle

# web
cd web && npm install
npm run dev          # vite dev server
npm run build        # vite build (static output to web/dist)
npm run preview      # vite preview
npm run test         # vitest run
npm run typecheck    # tsc --noEmit
npm run lint         # eslint .
```

## Phase status

- [x] **Phase 0 - scaffold.** `.gitignore`, MIT license, `config/providers.json`, `CLAUDE.md`,
      README skeleton, plan copied to `docs/`.
- [x] **Phase 1 - pipeline and CLI scorer.** Complete except the footprint stage, which is blocked
      on the user supplying a Census state boundary file (`cb_*_us_state_500k.zip`) in
      `carrier-trak-data/`. All other stages run: `manifest.py` walks the tree and cross-checks
      provider IDs, `extract.py` unpacks idempotently, `reduce.py` produces hive-partitioned
      parquet, `dissolve.py` emits newline-delimited GeoJSON, `tiles.py` bakes the PMTiles archive,
      `summary.py` prints the manifest and coverage statistics, and `score_route.py` scores a route
      from the command line.
- [x] **Phase 2 - map.** `web/src/map/MapView.tsx` renders the MapLibre map with a deck.gl
      `MapLibreOverlay` in interleaved mode. `PMTilesMVTLayer.ts` reads tiles from the PMTiles
      archive. `coverageLayers.ts` builds per-provider coverage layers with corridor masking.
      `RouteBuilder.tsx` and `WaypointRow.tsx` handle waypoint entry with Photon geocoding.
      `osrm.ts` routes against OSRM with a 1 req/s throttle and supports alternatives for
      point-to-point routes. `routeLayers.ts` draws route lines, numbered markers, and
      drag-to-reroute. `HoverTooltip.tsx` shows per-provider tiers at the cursor. `LegendPanel.tsx`
      controls provider visibility, environment, tier floor, and corridor settings.
- [x] **Phase 3 - scoring.** `tileLookup.ts` fetches and decodes vector tiles at z12, does
      point-in-polygon in tile-local coordinates, and distinguishes "no data loaded" from "no
      coverage" via the footprint. `sample.ts` walks the route polyline at 500 m intervals.
      `score.ts` orchestrates the per-provider tier series. `gaps.ts` finds gap runs. `StripChart.tsx`
      renders aligned horizontal bars colored by tier. `SummaryTable.tsx` shows percentages and the
      longest gap. `objectives.ts` ranks providers by configurable criteria. `urlHash.ts` encodes
      the full app state into a shareable URL. `exports.ts` produces CSV and GeoJSON downloads.
- [x] **Phase 4 - polish.** `README.md` documents the full workflow. `Footer.tsx` shows the as-of
      date and the §7 disclaimer. 94 Python tests and 125 web tests, all green. CI
      (`.github/workflows/ci.yml`) runs `ruff check`, `ruff format --check`, `pytest`, `tsc
      --noEmit`, `eslint`, `vitest run`, and `vite build`. `docker-compose.osrm.yml` and
      `scripts/build-osrm.sh` provide self-hosted OSRM. `docker-compose.yml` and `Caddyfile.static`
      serve the static build.

## Verified evidence

### Manifest

72 coverage archives, 3 carriers (att 130077, tmob 130403, vzw 131425), 6 states (04 AZ, 06 CA,
16 ID, 32 NV, 41 OR, 53 WA), 4 technologies each, vintage D25, zero gaps.

### Reduce output

Cell counts and tier histograms per provider per environment:

| provider | env | total cells | t5 | t4 | t3 | t1 |
|---|---|---|---|---|---|---|
| att | outdoor | 11,056,137 | 3,184,476 | 1,356,385 | 3,860,177 | 2,655,099 |
| att | vehicle | 7,915,835 | 1,359,755 | 575,284 | 2,930,871 | 3,049,925 |
| tmob | outdoor | 8,539,081 | 4,189,427 | 1,439,869 | 873,390 | 2,036,395 |
| tmob | vehicle | 5,035,995 | 1,126,489 | 1,117,708 | 811,109 | 1,980,689 |
| vzw | outdoor | 11,667,249 | 1,862,510 | 886,323 | 6,195,574 | 2,722,842 |
| vzw | vehicle | 6,723,228 | 293,859 | 354,867 | 3,057,515 | 3,016,987 |

The in-vehicle-is-a-subset-of-outdoor assertion passed for all three providers. This is the check
that validates the `environmnt` column reading.

### Dissolve

3,861 features, 4.2 GB of newline-delimited GeoJSON, 771 s.

### Tests

94 Python tests, 125 web tests, all green. `ruff check`, `ruff format --check`, `tsc --noEmit`,
`eslint`, and `vite build` all clean. CI's `pip install -e './pipeline[dev]'` path was verified in
a clean `python:3.13-slim` container.

### Cross-implementation verification

The Python CLI scorer (`score_route.py`) and the browser scorer are independent implementations
of the same math. A Playwright run drove the live site from a URL hash, intercepted the exact
OSRM response the browser scored, and fed that same JSON to `score_route.py`. Over a 431.4 mile
Las Vegas to Reno route with 1,390 samples, across 3 providers, 2 environments, and 11 fields
each, 77 of 78 field comparisons matched exactly. The single 0.1 percentage point difference
was two samples landing on opposite sides of a polygon edge, which is the expected MVT
quantization tolerance: the browser reads geometry on a 4096 unit tile grid, about 2.4 m at
zoom 12, against 174 m hexagon edges. Both implementations chose the same winner in both
environments.

### Phase 1 acceptance: CLI scorer on US-95

`score_route.py` on the hand-traced US-95 Las Vegas to Reno fixture (400.6 mi, 1,291 samples,
in-vehicle):

| provider | dead miles (%) | any data (%) | longest gap (mi) |
|---|---|---|---|
| AT&T | 24.6 | 59.2 | 10.9 |
| Verizon | 25.9 | 57.3 | 19.3 |
| T-Mobile | 35.4 | 44.2 | 14.0 |

T-Mobile led on 5G at 23.1% of miles at tier 5.

These percentages are pessimistic because the fixture line cuts straight across terrain instead of
following the road.

## Bugs found and fixed during the build

- Tile lookup reported "no data loaded" instead of "no coverage" for a point inside the footprint
  whose z12 tile the archive omits. The spec distinguishes these two cases. The fixture footprint
  was widened and a dedicated test case pins it.
- The OSRM request throttle stalled after the second queued request, so a third route request never
  settled and the UI hung on "Finding a route." Fixed by draining the queue after each run; a
  fake-timer test pins three concurrent requests all resolving.
- `RouteBuilder` seeded its two waypoint boxes during render, which React rejects as a
  cross-component setState and which fired a routing request from coordinates 0,0 on first load
  (HTTP 400). Empty boxes now carry `Number.NaN` coordinates, routing waits until every waypoint is
  located, and the seeding moved into an effect.
- The strip chart ended each run at its own last sample, giving any single-sample run zero width, so
  short dead zones were invisible. Runs now end where the next begins.
- `.map-canvas` had no height rule, so MapLibre initialized into a zero-height container and the map
  area was blank.

### Second round: adversarial audit

Five independent reviewers examined the codebase across distinct dimensions. Every finding was
then evaluated by two independent verifiers: one trying to refute it, one tracing the failure
end to end. Only findings that survived both were fixed. 17 confirmed, 12 refuted.

- Every per-provider coverage layer painted every carrier's polygons, because `getFillColor`
  filtered on environment and tier but never on provider. The last provider in legend order won,
  so the map showed a single color.
- Drag-to-reroute bound its release handler on the map, so a release outside the canvas left
  `dragPan` disabled for the session and deferred a via insert, at a stale index, onto the next
  unrelated click. Now bound on `window` with an out-of-bounds cancel and a blur cancel.
- Gaps were measured between dead samples, so every gap was one sample interval short and a
  single-sample dead zone reported 0.0 miles and was then silently dropped from the gaps GeoJSON
  export. A gap now runs from its first dead sample to where coverage resumes, or to the route
  end. Both the Python and TypeScript implementations changed together, and the tests that had
  pinned the wrong behavior were rewritten.
- The corridor mask ran `@turf/buffer` over the full resolution route synchronously during
  render, keyed on unrelated state, so toggling a provider checkbox cost seconds on a long
  route. Now its own memo, keyed only on the route and corridor width, over a downsampled line.
- `report_gaps` derived the carrier and state pairs to check from the files present, so a
  carrier missing an entire state produced no warning and then scored as flat no coverage
  across it.
- `.gitignore`'s `data/` rule also matched `web/public/data`, and git cannot re-include a file
  inside an excluded directory, so the committed sample tileset could never actually be committed
  and the web CI job would fail on a fresh clone. The rule is now anchored to the repo root.
- The hover tooltip fired an unthrottled tile range request per provider on every mousemove. Now
  throttled to animation frames and deduped by tile.
- A reverse-geocoded label update changed waypoint identity, which aborted the in-flight OSRM
  request and forced a second round trip through the 1 request per second throttle. Routing now
  keys on coordinates and order, not the display label.
- Scoring failures were swallowed, leaving the previous route's scorecard on screen. Failures
  now clear stale results and surface the reason.
- The summary table had no tier 0 column, so the percentage of route with no coverage was never
  shown.
- The longest gap's nearest place names were specified in PROMPT.md section 6 but never
  computed. Now reverse-geocoded for each provider's longest gap, best effort.
- Numbered map markers were not draggable, so dragging a stop never re-geocoded or re-routed,
  which PROMPT.md section 5 requires.
- `encodeHash` omitted the provider list when zero providers were enabled, so a shared link
  silently re-enabled every provider.
- Concurrent lookups of the same tile issued duplicate range requests, the tile cache grew
  without bound, and no abort signal was threaded through, so a superseded scoring pass kept
  fetching.

## Deployment

`docker-compose.yml` runs a `plantrak-static` container (Caddy) serving `web/dist` on port 8090.
Put your own reverse proxy in front of that port and terminate TLS there. `Caddyfile.static`
excludes `.pmtiles` from compression so range requests stay byte-exact.

The deployed hostname and the reverse proxy config live outside this repo, so nothing here needs
to know either.

Redeploy: `cd web && npm run build`. The `web/dist` directory is bind-mounted into the container,
so no container restart is needed.

`web/public/data/` is copied into `web/dist/` at build time, so the coverage archive is duplicated
on disk. Budget for that when checking free space.
