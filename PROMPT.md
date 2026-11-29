# Claude Code Prompt: `coverage-route`

Build a personal, open-sourceable web tool that answers one question: **on a specific road-trip route, which US wireless carrier gives me the most coverage, mile by mile?** It should let me build and steer routes the way Google Maps does (start, destination, ordered intermediate stops, alternatives, drag-to-reroute), then overlay FCC carrier coverage on the map with a per-carrier color family, and produce a per-carrier scorecard for the route.

Read this whole document before writing any code. Where I say "ask me," stop and ask instead of assuming.

## 0. First action: persist this into the repo

Before anything else, save this document verbatim as `PROMPT.md` in the repo root, then create a `CLAUDE.md` that (a) points at `PROMPT.md` as the source of truth, (b) summarizes the non-negotiables from §1 and the tier/color model from §3, (c) lists the repo layout and the commands to run the pipeline, dev server, tests, and lint, and (d) tracks phase status (a checklist of Phases 1–4 with what's done and what's next). Update `CLAUDE.md` at the end of every phase so a fresh session can pick up where the last one stopped. Commit both files in the first commit along with `.gitignore`.

---

## 1. Hard requirements and constraints

- **Zero-cost, zero-account stack.** No Google Maps Platform, no Mapbox tokens, no paid APIs. Anyone who clones the repo must be able to run `npm install && npm run dev` after running the data pipeline. No API keys anywhere in the codebase.
- **Fully static frontend.** No application server at runtime. Coverage data is served as static files (PMTiles) via range requests. All route scoring happens in the browser.
- **Routing must support Google-style steering:** start, destination, any number of ordered intermediate stops (add, remove, drag to reorder), route alternatives when no stops are given, and drag-the-route-line to insert a stop.
- **Respect third-party usage policies.** The default router is the public OSRM demo (`https://router.project-osrm.org`), which allows reasonable non-commercial use at ≤1 request/second with no uptime guarantee. Debounce/throttle every request path accordingly and make the router URL configurable via env var. Same for Photon geocoding (`https://photon.komoot.io`): debounce autocomplete, set a descriptive `User-Agent`/`Referer`, never fire per keystroke without a delay.
- **Honest labeling.** Coverage is carrier-submitted propagation modeling from the FCC, not measurement. The UI must show the data vintage ("as of" date) and a short disclaimer (see §7).
- **License: MIT.** Include attribution for OpenStreetMap, OSRM, Photon, the basemap provider, MapLibre, deck.gl, PMTiles/Protomaps, and the FCC BDC.

## 2. Data source: FCC Broadband Data Collection (BDC) mobile coverage

The only free, per-carrier, nationwide coverage source is the FCC National Broadband Map's BDC data.

- Download page: https://broadbandmap.fcc.gov/data-download → **"By Provider"** tab → choose an "Availability Data As Of" date → enter provider name → download **Mobile Broadband** and **Mobile Voice** availability by state and technology, as **GeoPackage** (preferred) or Shapefile.
- Data spec, for reference only: https://www.fcc.gov/sites/default/files/bdc-data-downloads-output.pdf (sections on *Provider-specific Mobile Broadband H3 Coverage Maps* and the mobile voice equivalents). Per the hard gate in §9, do **not** fetch it on your own; infer the schema from the files, and ask me if you want the spec.
- Key facts you must honor:
  - Coverage is filed per **provider × technology × minimum speed**: 3G (200/50 kbps), 4G LTE (5/1 Mbps), 5G-NR (7/1 Mbps), 5G-NR (35/3 Mbps), plus a single **Voice** map.
  - Each map distinguishes **outdoor stationary** vs **in-vehicle mobile** environments. In-vehicle coverage is always a subset of outdoor stationary.
  - Most datasets ship both an **H3 resolution-9 hexagon** representation and the raw modeled polygons. Prefer the H3 version.
  - CRS is WGS84 / EPSG:4326.
- The FCC download requires a browser session; do **not** try to script the download. I have already downloaded the files. They live in **`carrier-trak-data/` at the project root**, which must be **.gitignored** (it is multiple GB). Its layout is:

  ```
  carrier-trak-data/
    bdc_us_provider_list_D25_04aug2026.zip      # FCC provider list: maps provider_id -> provider name
    att/  tmob/  vzw/                           # one dir per carrier (my short names)
      arizona/ california/ idaho/ nevada/ oregon/ washington/   # one dir per state
        bdc_<stateFIPS>_<provider_id>_4GLTE_mobile_broadband_h3_D25_04aug2026.zip
        bdc_<stateFIPS>_<provider_id>_5GNR_35_3_mobile_broadband_h3_D25_04aug2026.zip
        bdc_<stateFIPS>_<provider_id>_5GNR_7_1_mobile_broadband_h3_D25_04aug2026.zip
        bdc_<stateFIPS>_<provider_id>_MobileVoice_mobile_voice_h3_D25_04aug2026.zip
  ```

  Example: `att/arizona/bdc_04_130077_4GLTE_mobile_broadband_h3_D25_04aug2026.zip` (04 = Arizona FIPS, 130077 = AT&T's FCC provider_id, D25 = the data vintage). Every zip contains a GeoPackage of H3-res-9 hex coverage. The pipeline must **walk this tree, unzip each archive into a mirrored working tree** (`data/extracted/<carrier>/<state>/...`, also gitignored), and derive carrier, state, technology, and vintage from the filename **and** cross-check against the file's attributes and the provider-list zip (provider_id → name). Do not hardcode the carrier dir names; read them from the tree, and resolve `provider_id` to a display name via the provider list. Print a manifest of what was found per carrier × state × technology and flag anything missing (e.g., a carrier lacking a voice file for a state). The set of states available is **whatever is present in the tree**, not a config list.
- **MVNO mapping.** MVNOs don't file separately. Ship a `providers.json` registry that maps brands to host-network filers, and let me add entries. Seed with: Visible → Verizon; Cricket → AT&T; Mint, Metro → T-Mobile; Google Fi → T-Mobile (primary). Label MVNOs in the UI as "(uses Verizon network)" etc. and add a note that MVNO traffic may be deprioritized and BDC does not model that.
- BDC does not include roaming partners. Say so in the disclaimer.

## 3. Coverage tier model and color scheme

Define an ordinal **tier ladder** per carrier (best → worst) and give each hex its *best available* tier for a chosen environment:

| tier | label | source layer |
|---|---|---|
| 5 | 5G-NR ≥35/3 Mbps | 5G-NR 35/3 |
| 4 | 5G-NR ≥7/1 Mbps | 5G-NR 7/1 |
| 3 | 4G LTE ≥5/1 Mbps | 4G LTE 5/1 |
| 2 | 3G data | 3G |
| 1 | Voice/text only | Voice map, no data layer |
| 0 | No coverage | — |

- The user selects **environment**: *In-vehicle* (default; this is a road-trip tool) or *Outdoor stationary*. Both are precomputed.
- **Color families.** Each provider gets a hue family; tier maps to lightness/saturation within that family (tier 5 = darkest/most saturated, tier 1 = lightest/most desaturated). Defaults: Verizon reds, AT&T blues, T-Mobile magentas, others assigned from a palette. Colors are configurable in `providers.json`. Generate ramps programmatically (e.g., OKLCH interpolation) rather than hardcoding 5 hex values per carrier so adding a provider is one line.
- Do not use carrier marketing names ("5G Ultra Wideband") for tiers; use the FCC tier labels. If a data layer is missing for a provider (e.g., no 3G file), collapse the ladder gracefully and note it in the legend.

## 4. Data pipeline (Python, run once, offline)

`pipeline/` — Python 3.11+, use `geopandas`, `pyogrio`, `h3` (v4 API), `shapely`, and `tippecanoe` + `pmtiles` CLIs (document install for macOS/Linux; provide a Dockerfile as fallback so I don't have to install tippecanoe natively).

Steps:

1. **Ingest** by walking `carrier-trak-data/` as described in §2: unzip into `data/extracted/`, validate each GeoPackage against the spec, build a manifest (carrier dir, provider_id, provider name, tech, speed, environment, state FIPS + name, vintage). Fail loudly on unrecognized files. Make extraction idempotent (skip if already extracted and newer than the zip).
2. **Reduce** to one row per (provider, environment, h3_cell) with `best_tier` = max tier across technologies. Voice-only cells get tier 1. Work in H3 res 9; if the raw polygons are the only thing available for some file, polyfill them to res 9.
3. **Dissolve** contiguous same-tier hexes into polygons per (provider, environment, tier) to shrink tile size. Then run `tippecanoe` with attributes `{provider, env, tier}` into a single **PMTiles** archive (`public/data/coverage.pmtiles`), zoom range roughly 4–12, with `--detect-shared-borders`, `--coalesce-densest-as-needed`, and simplification tuned so state-level views stay under a few MB per tile. Also write `public/data/coverage.meta.json` (as-of date, providers present, states present, tier definitions, environment list, tile zoom used for analysis).
4. **Data footprint.** Write the union of state boundaries actually present in the data (fetch Census cartographic state boundaries once, or derive a hull from the hexes) into `public/data/footprint.geojson`. The app uses it to distinguish **"no data loaded here"** (route leaves the covered states) from **"no coverage"** (tier 0). Never score an out-of-footprint mile as tier 0; score it as *unknown* and show it hatched grey in the strip chart, with a note. Currently loaded: AZ, CA, ID, NV, OR, WA. Adding a state = adding files to the tree and re-running.
5. Print a summary table: km² covered per provider per tier, and total archive size.

Also produce a **CLI scorer** (`pipeline/score_route.py`) that takes a GeoJSON LineString or an OSRM route JSON plus the reduced parquet from step 2 and prints the same scorecard the UI will show (see §6). This is Phase 1 and lets me get answers before the UI exists.

## 5. Frontend

`web/` — Vite + TypeScript + React. Libraries: **MapLibre GL JS**, **deck.gl** (`MapboxOverlay` in interleaved mode works with MapLibre) with `MVTLayer` reading from PMTiles via `pmtiles` protocol, `@turf/*` for geometry, a lightweight state store (Zustand or similar).

**Basemap:** a keyless vector style. Use OpenFreeMap (`https://tiles.openfreemap.org/styles/liberty` or `positron`) by default with the style URL in env config, and document Protomaps as an alternative. Keep the basemap muted so coverage colors read.

**Layout:** left sidebar + full-bleed map, Google-Maps-like.

Sidebar, top to bottom:

1. **Route builder.** Start box, destination box, "+ Add stop" producing ordered intermediate stop rows. Each box uses Photon autocomplete (debounced ≥300 ms, min 3 chars, results biased toward the current map center). Rows are drag-reorderable and removable. A "Swap" button flips start/end.
2. **Alternatives.** When there are no intermediate stops, request `alternatives=true` and list each alternative with distance/duration; clicking selects it (highlighted on map). When stops exist, request the single through-route.
3. **Legend / provider panel.** Toggle providers on/off; each row shows the provider's tier ramp swatches; a global environment toggle (In-vehicle / Outdoor stationary); a **Corridor mode** toggle (default on) that clips coverage rendering to a buffer around the selected route (slider, default 5 km) so overlapping color families don't turn to mud; a **tier floor** selector ("show tier ≥ 3 only").
4. **Scorecard** for the selected route (see §6).
5. Footer: data as-of date, disclaimer, attributions.

Map behavior:

- Draw all alternatives faintly, selected route bold. Numbered markers for start/stops/end, draggable; dragging re-geocodes (reverse Photon) and re-routes.
- **Drag-to-reroute:** dragging the selected route line inserts a stop at the drop point (as an "via" row in the sidebar), like Google Maps.
- Coverage overlay via deck.gl `MVTLayer`, styled client-side from `providers.json`; provider/env/tier filters update instantly without refetch. Render order: lowest tier first, then higher tiers on top, providers in legend order; opacity tuned so 3–4 overlapping providers remain readable in corridor mode.
- **Hover/click** on the map shows a tooltip listing every enabled provider's tier at that point.
- URL hash encodes start/stops/end (as coordinates + labels), selected alternative index, enabled providers, env, corridor settings — so a route is shareable/bookmarkable.

Router abstraction: `RoutingProvider` interface with an `OsrmProvider` implementation (env `VITE_ROUTER_URL`, default the OSRM demo). Structure it so a Valhalla adapter could be added later; do not implement Valhalla now. Provide `docker-compose.osrm.yml` + a script that downloads a Geofabrik `us-west` extract and builds an OSRM instance for self-hosting when the demo is down or slow.

## 6. Route scoring (in-browser, static)

For the selected route:

- Sample the polyline every **500 m** (configurable). For each sample point, determine each enabled provider's tier for the chosen environment by reading the coverage tiles: fetch the vector tile at a fixed **analysis zoom** (choose one where res-9 hex boundaries are represented faithfully; likely z11–z12; record it in `coverage.meta.json`) from the same PMTiles archive, decode with `@mapbox/vector-tile`, and do a point-in-polygon test. Cache decoded tiles in memory. Show progress; a 1,500-mile route should score in a few seconds on a laptop.
- Output per provider:
  - **Strip chart**: a horizontal bar, x = distance along route (miles), colored by tier, one row per provider, aligned so I can compare carriers vertically. Hovering a position on any strip highlights that location on the map. Clicking jumps the map there.
  - **Summary table**: % of route miles at each tier; % with any data (tier ≥ 2); % with at least voice (tier ≥ 1); **longest continuous no-coverage gap** (miles, with start/end mile markers and nearest place names via reverse geocode); count of gaps > 1 mile.
  - A ranked "winner" line based on a configurable objective, default: minimize miles at tier 0, tiebreak on miles at tier ≤ 1, then maximize miles at tier ≥ 3. Let me switch the objective to "maximize 5G" or "maximize voice."
- Export buttons: scorecard as CSV, gaps as GeoJSON, route as GeoJSON.

## 7. Disclaimer text (put in the footer and README)

> Coverage shown is propagation-model data filed by carriers with the FCC (Broadband Data Collection), as of the date shown. It is not measured performance, does not include roaming partners, and does not model MVNO deprioritization or congestion. Treat gaps as "probably" gaps and verify important segments with crowdsourced maps or your own experience.

## 8. Repo, docs, and quality

- Monorepo layout: `pipeline/`, `web/`, `config/`, `carrier-trak-data/` (my downloads; **gitignored**), `data/extracted/` and `data/intermediate/` (pipeline scratch; gitignored), `web/public/data/` (gitignored except a tiny sample tileset for the demo/tests). Add `.gitignore` entries in the very first commit so the multi-GB data tree can never be committed by accident.
- README: what it does, screenshots placeholder, **exact click-path** to download BDC files (with a note about picking the same as-of date for every provider), pipeline usage, dev server, self-hosted OSRM instructions, how to add a provider/MVNO, how to change states, limitations.
- Tests: unit tests for polyline sampling, tier reduction, ramp generation, and scorecard math (including gap detection at route start/end); a fixture PMTiles built from a few synthetic hexes so scoring can run in CI without FCC data. Lint + typecheck in CI (GitHub Actions).
- Keep dependencies modest; no UI kit heavier than necessary. Prioritize legibility of the map over decoration.

## 9. Work plan, autonomy, and hard gates

**Run autonomously.** Work through the four phases below in order without stopping for review between them. Only interrupt me when you genuinely cannot determine the answer yourself after inspecting the files, the spec, and the docs; when you do, ask one precise question and wait. Do not stop to ask about defaults you can reasonably choose (corridor width, colors, layout details); choose, note it in `CLAUDE.md` under "Decisions made," and move on. Update `CLAUDE.md` at the end of each phase.

**HARD GATE — no automated fetching from government or third-party data sites.** Never script, curl, crawl, retry-loop, or otherwise programmatically hit `broadbandmap.fcc.gov`, `fcc.gov`, `census.gov`, or any other government or data-provider site to obtain data. All FCC data comes exclusively from `carrier-trak-data/`, which I downloaded manually. If the pipeline needs an input that isn't there (a missing state, a missing technology file, the state-boundary file, the provider list, the spec PDF's contents), **stop and ask me to provide it**; do not go get it. This applies even if the fetch would be small and even if it seems obviously allowed. Fetching npm/PyPI packages and cloning public GitHub repos during setup is fine; that's the only exception. For the state footprint in §4 step 4, prefer deriving it from the hexes themselves so no boundary download is needed; if you truly need boundaries, ask me. Reading the FCC spec PDF once via `WebFetch` for schema reference is acceptable **only if I confirm when you ask**; default to inferring the schema from the files.

Phases:

1. **Phase 1:** pipeline + `score_route.py`. Unzip **one** file (e.g., `vzw/nevada/...4GLTE...zip`), inspect the GeoPackage's layers, fields, and rows, and determine how environment (outdoor stationary vs in-vehicle) is encoded and where the H3 index lives. Write the schema you found into `CLAUDE.md`. If the encoding is ambiguous, that is a legitimate stop-and-ask. Then run the full ingest and record the manifest.
2. **Phase 2:** map + route builder + coverage overlay + legend, using the tiles from Phase 1.
3. **Phase 3:** in-browser scoring, strip charts, scorecard, URL state, exports.
4. **Phase 4:** README, tests, CI, self-hosted OSRM compose.

Do not invent field names — read them from the files. Do not implement the Valhalla adapter. When all four phases are done, give me a short summary of what works, what you decided on my behalf, and anything you were unsure about.
