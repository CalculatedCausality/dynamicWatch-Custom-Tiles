# Test suite

Regression coverage for `dynamicwatch-custom-tiles.user.js`.

## Run

```bash
npm test                 # rebuild + offline unit/source checks + local report in Chromium
npm run test:live        # rebuild + endpoint smoke/shape + auth-gated 3D/raster checks
npm run test:all         # offline and live in one run
bash tests/run.sh --ci   # offline suite, plain CI output
bash tests/run.sh --live -c  # live suite, plain CI output
bash tests/run.sh --all --ci # both suites, plain CI output
```

CI ([`.github/workflows/tests.yml`](../.github/workflows/tests.yml)) runs
`npm run check:bundle` (the committed userscript matches a fresh build) and
`bash tests/run.sh --ci` on every push to `main` and every pull request. The
live suite runs only when started by hand with the *live* option, because
third-party endpoints can fail for reasons unrelated to the commit.

`npm test` never contacts external services, requires no credentials, and
rebuilds the userscript before checking it. `bash tests/run.sh` uses the
currently built bundle without rebuilding. The source regressions
read current source directly. The synthetic report opens a generated local
HTML file with synthetic image tiles; it is skipped only when Playwright or
its Chromium binary is unavailable (`npm install && npm run e2e:install`).
An available browser that fails the check makes the suite fail.

`test:live` needs network access. Its 3D/raster browser checks also need
`.auth/storage.json` from `npm run e2e:auth`; absent auth skips those checks
while still running smoke/shape. Live endpoint probes may be affected by
remote outages. Each runner exits with the sum of component exit codes
(subject to the shell's 0–255 exit-code limit). Run individual checks:

```bash
node tests/unit.mjs
node --test tests/polling-data-layer.mjs tests/viewport-layers.mjs tests/overlay-toggles.mjs tests/heatmaps.mjs tests/vexcel-capture.mjs tests/vexcel-control.mjs tests/vexcel-tile-batch.mjs tests/vexcel-http.mjs tests/vexcel-protocol-report.mjs tests/vexcel-cache.mjs tests/vexcel-csv.mjs tests/lightpoll-token.mjs tests/lidar-panel.mjs tests/history-bars.mjs tests/route-pois.mjs tests/route-profile.mjs tests/route-features.mjs tests/planner-toolbar.mjs tests/mode-3d-sync.mjs tests/aussie-bushwalking.mjs tests/hover-stack.mjs tests/pmtiles.mjs tests/userscript-menu.mjs tests/release-scripts.mjs
node tests/check-secrets.mjs
node tests/e2e/verify-vexcel-report.mjs
LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-map-controls.mjs  # offline: retry, pinning and keyboard focus
LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-live-shapes.mjs  # offline: marker updates and multipart lines
bash tests/smoke.sh        # live endpoint liveness
node tests/shape.mjs       # live structural validation
```

`verify-live-shapes.mjs` checks the GeoJSON passed to the 3D renderer with real Leaflet events,
hit-tests hidden icons, exercises popups while the pointer stays still and checks toilet colours,
details and links. `verify-map-controls.mjs` also checks that switching units refreshes an open
route popup without losing keyboard focus and switching maps reapplies saved visibility.
Set `MAPLIBRE_GL_JS` to a local MapLibre GL JS 5.6.2 file to also check the INTVL pin
colours over a white background at 45° pitch. This offline check uses synthetic GeoJSON
and omits Mapbox-specific lighting. Set `SHOTS` to a directory to save screenshots.

## Layers of increasing depth

### `unit.mjs` — pure helpers (no network)

Loads the bundled userscript via `_loader.mjs` in a `vm.createContext`
sandbox (Leaflet + GM + browser globals stubbed; boot disabled by test
flags). Asserts the
pure code paths the script relies on every frame:

- `tileToBBox4326` / `tileToBBox3857` — world coverage, four-quadrant
  split, round-trip over Brisbane, half-per-zoom width invariant
- `zig`, `readVarint` — protobuf primitives
- `decodeGeometry` — triangle MoveTo+LineTo+ClosePath, two-ring sequence
- `mvtDecode` — empty PBF returns []; hand-built minimal PBF round-trips
- `hexAlpha` — `#rrggbb` → `rgba()`; non-hex passes through
- `pointInRing` — inside/outside on the unit square
- `intvlActivityTime` — cuid v1 prefix decode, garbage rejection
- `intvlAgo` — today / yesterday / N days ago
- `intvlArea` — m² under 0.1 km², km² with magnitude-aware precision
- layer-provider factories and overlay group registration

### Source-level regressions (no network)

`polling-data-layer.mjs` tests mocked live-data responses across panning,
zooming, slow polls, failed vessel updates and layer removal. Waze checks
distinguish an empty view from a failed update, then verify recovery and
expiry. `tests/e2e/verify-live-shapes.mjs` checks the traffic line and
stationary 3D hover through these changes. `overlay-toggles.mjs`
checks Old Railways, Geocaching and INTVL during quick view changes, plus hover and click order
for overlapping 3D pins. `hover-stack.mjs` checks exact polygon queries and stale replies
after pointer moves. `viewport-layers.mjs` checks ArcGIS retries, Public Toilets pagination
and cancellation, vector-tile caps and panning with a full cache. `vexcel-capture.mjs`, `vexcel-control.mjs`, `vexcel-tile-batch.mjs`,
`vexcel-http.mjs`, `vexcel-protocol-report.mjs`, `vexcel-cache.mjs` and
`vexcel-csv.mjs` cover Vexcel capture, tile batching, HTTP handling, pruning,
batch input and report/protocol behavior against synthetic
responses. `check-secrets.mjs` checks the repository for accidentally included
credentials; `lightpoll-token.mjs` checks public WMS URL construction.
`lidar-panel.mjs` covers the Compare photo-lookup wording when photos are absent or the pinned photo is not at the current centre. `lidar-route-heights.mjs` separates partial climb profiles from strict coverage and GPX downloads. `history-bars.mjs` covers Wayback and Queensland catalog states, out-of-order replies and 3D refreshes. `vexcel-control.mjs` checks capture selection and retirement of 3D tiles after date and band changes. `heatmaps.mjs` checks Garmin retries and cached misses. `route-pois.mjs` covers route-corridor geometry (distance along the route,
out-and-back passes, tile coverage, slicing a stretch), vector-tile POI
decoding, filtering, tile retries/caching, water and resupply gaps, following
route edits, and adding POIs as planner waypoints and removing them again. `route-profile.mjs` covers
resampling the route, smoothing elevations, Terrarium elevation decoding and
fetching with stubbed requests, and the waypoint name modes.
`route-features.mjs` covers course points: creek crossings (tile duplicates,
creeks the route wanders along, repeat passes), named track sections (junction
side roads, unmapped gaps, returning names), ClimbPro-style climb detection
(minimum gain and gradient, route ends, dips, level stretches, missing elevations), name
shortening, a full search with a synthetic tile and elevation profile, and
keeping one waypoint per 100 m on each pass when adding in bulk, recognising names the
script wrote, and Build Up Ahead (which waypoints it adds, keeps and removes,
and that a build is one Undo step). It also checks rebuilding after Undo with
recreated markers, manually replaced stops, shared locations and changes of route.
Consecutive Undo tests replay the planner's partial waypoint snapshots and
check that earlier edits and unrelated history remain intact.
`planner-toolbar.mjs` covers how the script's toolbar buttons are inserted so
they are spaced like dynamic.watch's own, and how they get the site's hover
label (with a plain title where that isn't available). `mode-3d-sync.mjs` covers how 3D Mode
decides which mirrored layers to keep, add or remove, the stacking order, and
error reporting without tokens. `aussie-bushwalking.mjs` covers the Aussie
Bushwalking overlay: tile features to lines and pins, links limited to the
site's own walk pages, and pop-up text escaped. `userscript-menu.mjs` covers the
userscript-manager menu: redaction, diagnostics, Vexcel sign-out and
change-login feedback, and preference reset.
`release-scripts.mjs` runs the version-bump and release-notes scripts against
temporary Git repositories. These checks are part of the default `npm test`
run.

### Synthetic report browser check (local only)

`verify-vexcel-report.mjs` opens a generated report with synthetic local tiles
and checks modal navigation, native resolution, fit and reopen in Chromium.
No dynamic.watch session or Vexcel token is needed.

### `smoke.sh` — endpoint liveness (34 tests, 7 skips)

Each test fetches one representative request over Brisbane CBD
(`-27.4698, 153.0251`) and verifies:

1. HTTP 200 (or 401/500 where the test is "is this endpoint alive?")
2. Content-Type substring matches
3. Body size ≥ minimum (catches empty-error-page-disguised-as-tile)

Coverage by group:

| Group | Tests |
| --- | --- |
| Raster XYZ | Google Hybrid, OpenSeaMap, Strava, Garmin (all 5 activities), QLD Topo + Relief + Labels, Stamen via Stadia (localhost spoof), Mapbox GL JS CDN |
| Vector tiles | INTVL global, OpenInfraMap power + telecoms + water |
| ArcGIS exportImage | ACCC Mobile Coverage, QLD QPWS Estate, QLD Cadastre |
| WMS | Light Pollution (grid-aligned z=10 bbox) |
| JSON APIs | OpenSky, QPWS national-park query, Wayback catalog, Cadastre `/identify` + attribute query, QLD AerialOrtho query, OnTheHouse locations + property + events |
| Auth liveness | Apple DDG JWT (200 + JWT shape), QLD token endpoint (500 + structured error), Geocaching UTFGrid (200, cell-coded list), Geocaching map.details (success JSON) |
| Auth-gated / tokened (skipped) | Mapbox Terrain-DEM TileJSON unless `MAPBOX_TOKEN` is set, QLD Globe + Roads + Historical photos (QLD token bootstrap), Apple tiles (DDG → Apple), Wayback tile, MarineTraffic (Cloudflare-blocked anon) |

### `shape.mjs` — structural validation (42 tests, 2 skips)

The same endpoints but with deep assertions on response structure. This
catches the case where an upstream silently renames a field or changes a
type — smoke would still pass, shape would fail. Uses the userscript's
own `mvtDecode` (loaded via `_loader.mjs`) so PBF decoding is exercised
end-to-end with the same code the script runs in the browser.

Mapbox Terrain-DEM structural probes are opt-in so no Mapbox token is
committed to the repository. Run with `MAPBOX_TOKEN=pk...` to include
the TileJSON and terrain-raster checks.

What gets validated per type:

- **Image tiles** — magic-byte sniff (`89 50 4E 47` for PNG, `FF D8 FF`
  for JPEG); catches error pages masquerading as `image/png`
- **Strava** — PNG IHDR dimensions = 512 at anonymous z11 (confirms the
  highest-resolution logged-out tile, not a basic 256px fallback); a z12
  ceiling sentinel fails if Strava opens a higher anonymous level
- **INTVL PBF** — decodes via `mvtDecode`, expects layer named
  `"territories"` with extent 4096, ≥1 polygon feature, and properties
  `colour` + `currentArea` + `startTime` + (`runId` or `activityId`)
- **OpenInfraMap power PBF** — decodes, expects ≥1 layer from
  `{power_line, power_substation, power_substation_point, power_plant,
  power_plant_point, power_generator_area, power_generator, power_tower}`
- **OpenInfraMap telecoms PBF** — decodes, expects ≥1 of
  `{telecoms_data_center, telecoms_data_center_point, telecoms_mast,
  telecoms_antenna}`
- **OpenInfraMap water PBF** — decodes, expects ≥1 of
  `{water_pipeline, water_treatment_plant_polygon/point,
  wastewater_plant_polygon/point, water_reservoir, water_reservoir_point,
  pumping_station_polygon/point, water_tower, water_well}`
- **OpenSky** — `{time, states}`; if non-empty, each state is an array
  with len ≥ 17; lon (`s[5]`) + lat (`s[6]`) are numbers
- **QPWS national parks** — GeoJSON FeatureCollection; every feature has
  `properties.estatename` and `properties.esttype` ∈ `{NP, NS, NY, NA}`
- **Wayback catalog** — top-level object with >100 release keys; each
  entry has `itemTitle` matching `/Wayback /`
- **Cadastre `/identify`** — `results[].attributes` is an object
- **Cadastre attr query** — `features[].attributes.lotplan` is a string
- **QLD AerialOrtho query** — `features[].attributes` has `objectid`
  (number) + `capturestart` (epoch ms)
- **OnTheHouse locations** — `content[]` rows have `propertyId`,
  `streetNumber`, `streetName`, `streetType`, `suburb`, `postCode`
- **OnTheHouse property** — `address.formattedAddress` + `streetNumber`
  + `streetName` + `suburb` + `postCode` + top-level `type`
- **OnTheHouse events** — `content[]` has ≥1 known type
  (`SoldEvent`/`ForRentEvent`/`ListedEvent`/`WithdrawnEvent`)
- **Apple DDG JWT** — body matches `/^[\w-]+\.[\w-]+\.[\w-]+$/`
- **QLD token endpoint** — `POST {}` returns HTTP 500 + `{error}`
- **Geocaching UTFGrid** — anon → HTTP 200, `keys[]` of `(cx, cy)` strings, `data[k]` = array of `{i: GC<code>, n: <name>}`
- **Geocaching map.details** — anon → `{status: "success", data: [{gc, name, difficulty, terrain, container, type, owner, available}]}`

## Adding tests

### A new public layer

1. In `smoke.sh`, copy the closest `probe` (raster) or `probe_json` line
   and edit the URL. Use the Brisbane tile-coord lookup:

   | Zoom | x | y |
   | ---: | ---: | ---: |
   |  8 |  236 |  148 |
   | 10 |  947 |  593 |
   | 12 | 3789 | 2373 |

   Compute others with:
   ```js
   const lon = 153.0251, lat = -27.4698;
   const n = 2 ** z;
   const x = Math.floor((lon + 180) / 360 * n);
   const rad = lat * Math.PI / 180;
   const y = Math.floor(
     (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n);
   ```

   For WMS, the bbox must be exactly grid-aligned to the cache or
   GeoServer returns `400: No SRS specified` (misleading error). Use
   `tileToBBox3857(z, x, y)` from the userscript.

2. In `shape.mjs`, add a `test(name, async () => {...})` block. For
   images use `sniffImage(r.body)`; for JSON use `assertHasKeys` /
   `assertType`; for PBF use `dw.mvtDecode(r.body.buffer)`.

### A new pure helper

In `unit.mjs`, add the function name to `HELPERS` in `_loader.mjs` so
it's exported from the sandbox. Then write a `t(name, fn)` assertion.

### An auth-gated layer

The `SKIP` entries in `smoke.sh` are placeholders for layers that need
real credentials or an explicit local token. To wire one up, implement its bootstrap (the
`QldTokenManager` / `AppleTokenManager` flows can be lifted from the
userscript), acquire the token, and probe the tile URL. Worth doing
only if you actively need that coverage — the credential dance is
brittle and ties tests to upstream auth flow changes.
