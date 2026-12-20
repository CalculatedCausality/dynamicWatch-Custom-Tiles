# End-to-end test runner

A Playwright-driven harness that loads dynamic.watch's planner in real
Chromium with the userscript injected, toggles 3D Mode, then captures a
structured snapshot of Mapbox state + Leaflet inventory + console logs.

Lets us iterate on the 3D code without manually clicking through the
browser every change.

## Setup

```bash
npm install                  # installs @playwright/test
npm run e2e:install          # downloads Chromium
npm run e2e:auth             # one-off: log in to dynamic.watch
```

`npm run e2e:auth` opens Chromium, you log in by hand, press ENTER in the
terminal, and the session cookie gets saved to `.auth/storage.json`
(gitignored). The headless runs reuse that until the session expires —
re-run when the headless run reports "redirected to sign_in".

## Running

Use the focused checks below alongside the main 3D suite and snapshot debugger.

### `verify-vexcel-report.mjs` — offline capture viewer

```bash
npm run e2e:vexcel-report
```

Uses synthetic local images and no Vexcel account. Opens the generated report
in Chromium and verifies the result modal opens automatically at native 1:1
resolution, switches compass directions, fits the viewport, closes and
reopens. Real-image downloads require your own Vexcel login or token via
`npm run vexcel:capture -- --max-zoom "34 Cottman St, Buderim QLD"`.

### `run-3d-asserts.mjs` — the test suite (use this for CI)

```bash
npm run e2e:asserts          # headless
npm run e2e:asserts:headed   # watch a Chromium window
```

Runs 8 pass/fail tests on a saved plan (`PLAN=/plan/2344645` by default).
Exits non-zero on any failure. Tests cover:

1. **3D enabled** — clicks the button, waits for Mapbox style.load.
2. **Markers reproject after rotation** — bearing 45°, verify every
   marker's screen rect matches `mb.project(latLng)`.
3. **Drag waypoint moves marker** — synthetic mouse-drag, verify
   `marker.getLatLng()` actually changed.
4. **Drag waypoint stays under cursor in 4 directions** — drag each
   direction, verify icon centre matches the intended drop point
   within tolerance.
5. **Stress: rapid 3D + layer + camera thrash** — 8 toggle cycles
   while flipping random overlays, then a camera-jump barrage. Asserts
   no CustomTiles page errors, marker latLngs stay sane, route line
   + DEM source survive.
6. **Heatmap layers persist after toggle on** — Strava/Garmin: toggle
   on, wait, assert it's still in the Mapbox style 2.5 s later.
7. **Overlay renders above active-base** — by-URL-fragment check
   that `dw-overlay-N` for Strava has higher index than `active-base`.
8. **Detached markers get pruned from cache** — manually detach an
   icon, run a sync, verify `_markerCache` shrunk by one.

Reports go to `test-results/3d-asserts-<timestamp>.json`.

### `verify-raster-security.mjs` — 2D/3D raster under normal browser security

```bash
npm run e2e:raster-security                     # headless
HEADED=1 npm run e2e:raster-security            # watch it
PLAN=/plan/2344645 npm run e2e:raster-security  # optional saved plan
```

Requires `.auth/storage.json` (`npm run e2e:auth`) and the existing
`dynamicwatch-custom-tiles.user.js` bundle. Runs Chromium without
`--disable-web-security` or site-isolation overrides. In Brisbane, selects
the public QLD Topo base, checks that its actual 2D Leaflet raster images
decode, then enables 3D and requires the matching Mapbox raster source to
load with successful tile responses and no tile-request/CORS failures.
Exits non-zero on missing auth, failed loading, or missing tiles. This
catches browser-security regressions masked by the main 3D harness; the
fetch-based GM shim still cannot emulate Tampermonkey's cross-origin GM
requests, so this check uses a direct public raster layer.

### `verify-route-pois.mjs` — POIs along the route

```bash
npm run e2e:route-pois                     # headless, rebuilds the bundle
HEADED=1 npm run e2e:route-pois            # watch it
PLAN=/plan/<id> npm run e2e:route-pois     # another saved route (default /plan/2344645)
```

Requires `.auth/storage.json` and network access to `tiles.openfreemap.org` and
`elevation-tiles-prod.s3.amazonaws.com`.
Presses the planner-toolbar POI button on a saved route and checks that POIs
are listed in route order and pinned on the map, a category chip hides and
restores its pins, a real click on a pin opens its popup, panel and pin clicks
never add route points, **Add as waypoint** creates a named planner waypoint
that the site's Undo removes, and pressing the button again clears everything.
Climbs (each with a top), creek crossings and named track sections must be
found on the route, a climb's popup must show its gradient and where it ends,
**Update names** must refresh a waypoint's name when the name setting changes,
**Build Up Ahead** must add what's shown, be reverted by one press of the
site's Undo, and on a second build remove only its own waypoints,
the script's toolbar buttons must be spaced and labelled like the native ones,
the tick on an added row must remove that waypoint and no other (with the
site's Undo bringing it back), the list must keep room for several rows, a list click must open its popup
beside the panel, and the distance name mode must produce names such as
`4.2k Kiosk`.
It then appends a temporary stretch along the Mooloolaba esplanade and checks
the POIs update by themselves, the longest stretch without water is reported
and highlighted, and removing the stretch restores the original results. The
plan is never saved.
Part of `npm run test:live`.

### `verify-geocaches.mjs` — Geocaches layer end-to-end

```bash
npm run e2e:geocaches            # headless
npm run e2e:geocaches:headed     # watch it
# Aim at a specific area (default is deliberately-cold Gold Coast tiles):
GC_LAT=-33.87 GC_LNG=151.21 GC_ZOOM=12 node tests/e2e/verify-geocaches.mjs
```

The ONLY test that exercises the full integrated Geocaches layer in a
live map. It exists separately because Groundspeak's UTFGrid endpoint
needs the `Referer: https://www.geocaching.com/play/map` header, which
the fetch-based GM shim can't set — so this script installs a
`context.route` handler that injects Referer at the network layer
(below fetch's forbidden-header policy), faithfully reproducing what
real Tampermonkey does.

It forces the map to a cache region, enables Geocaches, waits for the
cold-tile warm cycle (info 204 → png warm → info data), then asserts
markers actually landed in `dwGeocachingPane` with a real GC code in
the tooltip. Saves a screenshot to `test-results/verify-geocaches-*.png`.

Caught two showstoppers the unit/shape/smoke tests missed: a `MAX_TILES`
cap that rendered nothing at normal zoom, and the cold-tile 204 warming
requirement. Both were invisible to isolated helper/endpoint tests.

### `verify-waze.mjs` — Waze Traffic layer (token broker + render)

```bash
npm run e2e:waze            # headless — guards broker/minting code
npm run e2e:waze:headed     # headed  — proves georss acceptance + full render
```

Two phases, because two independent things can break. **Phase 1** (no
auth) loads `https://embed.waze.com/iframe` — the one Waze surface that
allows framing (no X-Frame-Options; www.waze.com is SAMEORIGIN) and
carries the same reCAPTCHA site key. It asserts the userscript's token
broker mints a correct-origin token and publishes it to GM storage, then
validates that token against `/live-map/api/georss` via `node:https`
(which — unlike browser fetch — can set the Referer real Tampermonkey
sends). **Phase 2** (needs auth) seeds that real token as the manual
override, enables the Waze overlay on a plan, and asserts alerts (markers),
jams (polylines), and wazers (circles) render into `dwWazePane` with sane
tooltips.

IMPORTANT — reCAPTCHA scores automated browsers low, so **headless gets a
token georss 403s** (expected, not a bug). Headless therefore gates only
the broker/minting code (green when that's correct) and skips the render
phase; **headed** gets a real-scored token, so georss returns 200 and the
full render is exercised (a passing run shows ~90+ alerts, ~90+ jams,
~40 wazers). Use headed to actually prove the feature; headless as the CI
regression guard.

### `verify-stamen-3d.mjs` / `verify-heatmaps-3d.mjs` — GM blob bridge

```bash
npm run e2e:stamen-3d      # Stamen Terrain renders in 3D
npm run e2e:heatmaps-3d    # Strava + Garmin mirror when toggled on in 3D
npm run e2e:hist-3d        # QLD Historical renders in 3D + scrubber swaps captures
npm run e2e:mobile-ident   # touch-emulated: popup identify + geocache tap containment
```

(`verify-hist-3d.mjs` covers the NON-bridge path: QLD Historical uses a
direct `{bbox-epsg-3857}` exportImage getter — the QLD endpoint reflects
CORS origins — and asserts that moving the capture scrubber while in 3D
swaps the source's `lockRasterIds`.)

Verify the transformRequest blob bridge (the `addProtocol` replacement —
Mapbox v3 has no addProtocol). These layers need a GM_xmlhttpRequest
fetch (Origin spoof / CORS-exempt) that Mapbox's own fetch can't do.
`verify-stamen-3d` injects the `Origin: http://localhost` Stadia requires
via `context.route` (the fetch shim can't set Origin), then asserts the
active-base uses the `dwtile.local` sentinel and Stadia tiles fetch 200.
`verify-heatmaps-3d` toggles Strava + Garmin ON while already in 3D and
asserts each mirrors to a sentinel-backed source + fetches tiles.

### `diag-layers.mjs` — base-switch + overlay-order diagnostic

```bash
npm run e2e:diag-layers          # headless
npm run e2e:diag-layers:headed   # watch it
```

Not pass/fail — dumps Leaflet pane z-indices and the Mapbox 3D layer
stack so you can see how base layers and overlays actually stack. Built
to reproduce two 3D bugs (both fixed in v7.9.90): switching base layers
before the previous finished rendering not updating the 3D imagery, and
INTVL rendering under the base when QLD Globe is active. Exercises
fast-vs-slow 3D base switching and checks INTVL stays above `active-base`.

### `run-3d-check.mjs` — the snapshot debugger

```bash
# Default — open /plan, toggle 3D, dump snapshot
npm run e2e:check

# Watch it run in a visible window
npm run e2e:check:headed

# Open a specific saved plan
PLAN=/plan/2344645 node tests/e2e/run-3d-check.mjs

# Enable Leaflet overlay layers before toggling 3D
OVERLAYS="INTVL Global Map,Mobile Coverage" npm run e2e:check
```

For when you want to inspect Mapbox/Leaflet state, NOT run assertions.
Writes a JSON snapshot + viewport screenshot per run.

Each run writes:

- `test-results/3d-check-<timestamp>.json` — full snapshot + console
  logs + page errors
- `test-results/3d-check-<timestamp>.png` — viewport screenshot taken
  ~2.5 s after 3D enabled

`test-results/` is gitignored.

### `verify-histmap-overlay.mjs` — Historic Map Sheets + georectifier

```bash
npm run e2e:histmap
```

Enables the **Historic Map Sheets** layer over the Gympie goldfield, asserts
the footprint index `/export` tiles load, then triggers the "Overlay ▦"
action and asserts the scanned map superimposes as a distortable image —
a CSS `matrix3d` transform, four corner handles, and the floating control.
Confirms it **re-warps on zoom** and **re-warps when a corner moves** (the
corner is driven through the map API — synthetic Leaflet marker mouse-drag
is unreliable in automation). Panning deliberately does *not* change the
matrix (Leaflet translates the pane), so zoom is the map-driven signal.
It then checks the saved alignment: after a drag ends the points are stored,
**Hide points** hides the handles, and removing and re-overlaying the sheet
brings the dragged point back; **Reset points** forgets it.

### Location popup

Run `LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-location-popup.mjs`
with Leaflet 1.9.4. This offline Chromium check uses delayed postcode and
suburb responses on desktop and touch. It removes and re-adds a layer, then
reuses the popup at new and unreadable coordinates. Clipboard and Google
Maps actions are intercepted.

### Vexcel Aerial suite

For the offline planner checks, set `LEAFLET_DIR` to a local Leaflet 1.9.4 distribution containing `leaflet.js` and `leaflet.css`. Both checks use synthetic imagery in Chromium and require no account.

```sh
npm run e2e:vexcel-planner
npm run e2e:vexcel-neighbours
```

The neighbours test pans through four overlapping photos and back. It checks the route, clicks beyond the edge, motion at handover, coverage gaps and request counts. Pass `-- /path/to/screenshots` to save pictures. Real-world relief and parallax are outside this fixture.

```bash
npm run e2e:vexcel            # base renders in 2D (WMTS 200s) + 3D (direct CORS)
npm run e2e:vexcel-oblique    # oblique warp on the primary map + projected route
npm run e2e:vexcel-angles     # cycle all four cardinal obliques, screenshot each
npm run e2e:vexcel-labels     # Esri reference labels ride on the Vexcel base
npm run e2e:vexcel-autologin  # VEXCEL_USER/VEXCEL_PASS creds silently mint a JWT
npm run e2e:vexcel-reprompt   # rejected (403) token re-prompts instead of blanking
```

Live-API tests. `verify-vexcel-oblique` accepts an optional
`VEXCEL_TOKEN=<jwt-or-url>`; without one the userscript's own
stored-credential/default login mints a token in-browser. The others that
need auth take `VEXCEL_TOKEN` (or `VEXCEL_USER`/`VEXCEL_PASS` for
autologin). `diag-vexcel-flow.mjs` and `diag-vexcel-coverage.mjs` are the
matching non-pass/fail diagnostics for auth-flow and coverage triage.

### Vexcel perspective editing

```bash
npm run e2e:vexcel-editing
npm run e2e:vexcel-editing:headed
```

Uses the live dynamic.watch planner UI with deterministic mocked Vexcel
query, tile, and transform endpoints. It rapidly adds a straight-line route,
inserts and drags a route point, then rotates through N/E/S/W camera transforms
and inserts/undoes a point at every angle while checking line continuity and
paint order. It also tests the center `2D` action, standalone waypoints, route
deletion, and unrelated Leaflet overlay clicks. No production Vexcel token is
required.

## What the snapshot contains

Same shape as the manual debug snippets we've been pasting in the chat:

- `mbStyleLoaded`, `mbCenter`, `mbZoom`, `mbPitch` — Mapbox camera
- `mbSources`, `mbLayers` — what Mapbox actually has registered
- `leafletLayerCount`, `leafletPaneCounts`, `leafletLayersSample` —
  recursive walk of every Leaflet layer + its pane
- `dwRegistrySize`, `dwRegistryKeys` — userscript-side GM-fetcher
  registrations (Stamen, QLD Historical, Garmin, Strava — the layers
  served through the transformRequest blob bridge)
- `hasAddProtocol` — whether the page Mapbox exposes `addProtocol`.
  Always `false`: Mapbox GL JS v3 dropped it (a MapLibre API). Those
  layers render in 3D via the transformRequest blob bridge instead, so
  this is no longer a blocker — just a signal of which path is in use.

## What's NOT covered

- **Stamen Terrain** — needs an `Origin: http://localhost` spoof that
  `fetch` can't set (browser-forbidden header). It renders blank in this
  harness UNLESS a `context.route` injects the header at the network
  layer (see `verify-stamen-3d.mjs`). Real Tampermonkey's
  GM_xmlhttpRequest sets it natively. In 3D it flows through the
  transformRequest blob bridge (Mapbox v3 has no addProtocol).
- **Geocaches** — Groundspeak's UTFGrid endpoint requires the
  `Referer: https://www.geocaching.com/play/map` header to return
  data at z >= 12; `fetch` strips Referer so the layer renders
  blank in this harness. Real Tampermonkey GM_xmlhttpRequest sets
  it correctly. The shape test in `shape.mjs` covers the endpoint
  contract directly with `node fetch` which CAN set Referer.
- **Auth-gated Cadastre** — the harness sends the dynamic.watch
  session cookie but doesn't have third-party Cadastre logins.
- **Overlay panel automation** — `OVERLAYS=…` is best-effort; the
  layer-control DOM isn't always open by the time we look.

## Architecture

- [`lib/bootstrap.js`](lib/bootstrap.js) — Tampermonkey shim. Defines
  `GM_getValue`/`GM_setValue` (localStorage-backed), `GM_xmlhttpRequest`
  (fetch-backed), `GM_addStyle`, `unsafeWindow = window`, etc. Injected
  via `addInitScript` so it lands before the userscript runs.
- [`run-3d-check.mjs`](run-3d-check.mjs) — the debug snapshotter.
- [`run-3d-asserts.mjs`](run-3d-asserts.mjs) — the test suite.
- [`save-auth.mjs`](save-auth.mjs) — one-off interactive login →
  `.auth/storage.json`.

## Adding a new test

Edit `run-3d-asserts.mjs`, write an `async function runTestN()`, then
call it from the main flow at the bottom of the `await runTestX()`
chain. Use the existing helpers (`pass(name)`, `fail(name, detail)`,
`pageErrors`, `consoleLogs`) — the totals tracker updates automatically.

Most useful primitives:

- `page.evaluate(() => { ... access window._dwMap / window._dwMb / window._dw3D ... })`
  — `_dwMap` is the Leaflet map, `_dwMb` is the Mapbox instance,
  `_dw3D` is the Mode3DController (also see `_dwLayerCtrl` for the
  layer-control registry).
- Synthetic mouse drag — see `runTest3` for the canvas-targeted form
  and `runTest2` for the marker-icon-targeted form.
- `mb.getStyle().layers` — bottom-to-top render order; index N paints
  over index N-1.

Keep tests small + focused. The stress test exists to catch state
leaks; individual functional assertions should be their own test.
