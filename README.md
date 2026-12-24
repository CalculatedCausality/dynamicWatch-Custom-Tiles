# dynamicWatch Custom Tiles

[![Tests](https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/actions/workflows/tests.yml/badge.svg)](https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/actions/workflows/tests.yml)

A Tampermonkey userscript that improves the [dynamicWatch](https://dynamic.watch) trip planner with better map layers and a few quality-of-life tweaks.

### Install

[<img src="https://www.tampermonkey.net/images/icon128.png" width="48" alt="Tampermonkey" align="left">](https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/raw/main/dynamicwatch-custom-tiles.user.js)

Already have Tampermonkey? **[Click here to install](https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/raw/main/dynamicwatch-custom-tiles.user.js)** — the link opens Tampermonkey's install dialog directly. No need to copy-paste anything.

Don't have Tampermonkey yet? [Get it for your browser](https://www.tampermonkey.net/) (Chrome, Firefox, Edge, Safari, Opera), then come back and click the install link.

### Garmin Connect course editor on Firefox for Android

1. In Firefox for Android, add [Tampermonkey](https://addons.mozilla.org/android/addon/tampermonkey/).
2. Open [Garmin Connect Course Map Layers](https://raw.githubusercontent.com/CalculatedCausality/dynamicWatch-Custom-Tiles/main/garmin-connect-custom-tiles.user.js) in Firefox and tap **Install**. If you have a local copy, paste the complete `garmin-connect-custom-tiles.user.js` into a new script in Tampermonkey and save it. You can keep both scripts installed.
3. Open a course for editing in the **Garmin Connect website** (`https://connect.garmin.com/app/course/edit/…`). If you arrived from another Connect page, reload the editor. If Garmin opens the app or hides the editor, paste the address into Firefox and turn on **Desktop site**.
4. Tap **Layers** above the map. Choose satellite imagery, world topo, Queensland topo, relief or LiDAR. Add boundaries, parks, tracks, roads or labels. **Close layers** leaves your choices visible. **Restore Garmin map** clears them. Reloading also starts with Garmin’s map.

Use Garmin’s Google map if the script can’t recognise the tile grid. Garmin still handles course points, dragging, routing, elevation and saving. The script draws underneath the course. It doesn’t read or rewrite the route, generate GPX files or add dynamic.watch’s 3D, POI or Vexcel tools.

For **QLD LiDAR**, zoom to level 12 or closer. **Find surveys at map centre** lets you pin a named survey. Gaps show the map underneath. The default **Latest available terrain** can include coarser data. At level 17 or closer, **Lost Tracks** highlights possible benches in pink. Check access and conditions independently. Terrain: State of Queensland, CC BY-NC.

Only selected layers request tiles. Esri and Queensland services receive the location of the displayed tiles; finding surveys sends the map centre to Queensland. Requests are anonymous and exclude Garmin account details. Disable the Garmin script in Tampermonkey and reload to remove it.

### Google Maps on Firefox for Android (experimental)

Runs the same layers as the dynamic.watch script on the [Google Maps website](https://www.google.com/maps/). If the Android app opens, paste the web address into Firefox and turn on **Desktop site**.

- **Tampermonkey:** Open [Google Maps Custom Tiles](https://raw.githubusercontent.com/CalculatedCausality/dynamicWatch-Custom-Tiles/main/google-maps-custom-tiles.user.js), tap **Install** and reload Google Maps. It updates itself.
- **Firefox extension:** `npm run build:google` also packs an add-on in `test-results/google-maps-extension`. The ZIP is for development. [Mozilla signing](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/) is required to install it in regular Firefox. Use one version at a time.

Point at Google's **Layers** button and choose **More**. On a touch screen, just tap **Layers**. The base maps are under **Map type** and the overlays are below, in groups. **Manage layers** hides the ones you don't use. Pick Google's **Default** or **Satellite** to go back to Google's map. A base map covers Google's labels, pins and directions, so lower **Image opacity** to see them. Right-click the map (or press and hold) and choose **Layer details here** for parcels, tracks, mining, geology and the rest. Your choices return when you reload.

The layers show on flat, north-up maps. They hide in Street View and on tilted or rotated views. The dynamic.watch 3D view, route POIs and Vexcel's angled views aren't included. Google Hybrid is left out because Google's Satellite is the same imagery.

Nothing is requested until you open the Layers panel or have a layer saved. After that, each selected layer's provider receives the area in view. Google account details, searches and directions aren't sent.

---

## Features

### Base layers

The stock dynamicWatch map only ships with OpenStreetMap/topo. This script adds several base layer options, organised into two groups in the switcher:

**Global**

| Layer | Native zoom | Notes |
|---|---|---|
| **Google Hybrid** | 21 | Satellite with road labels baked in; reliable global coverage |
| **Apple Maps** | 19 | Apple's vector-styled dark map; uses an auto-refreshing access key sourced via DuckDuckGo |
| **Stamen Terrain** | 18 | Colour-shaded relief with optional labels; sourced via Stadia Maps with a localhost-spoofed Origin |
| **Esri Wayback** | 19 | Esri's archive of every World Imagery release; a date scrubber appears in the top-centre when active |
| **Vexcel Aerial** | 21 | Vexcel's dated high-res aerial mosaic (ANZ program) with a capture-date scrubber, near-infrared toggle, and an oblique compass — see [Vexcel obliques](#vexcel-obliques) below. Needs a free Vexcel viewer login |

**Queensland**

| Layer | Native zoom | Notes |
|---|---|---|
| **QLD Globe** | 21 | High-res Queensland Government aerial imagery; clearest option for most of QLD |
| **QLD Historical** | 21 | Decades of aerial captures (1930s onward in parts); the date scrubber steps through every capture at the current view |
| **QLD Topo** | 16 | Queensland Government topographic basemap with contours and labels |

**QLD Labels** and **QLD Roads** are injected automatically whenever any QLD base layer is active and removed when it isn't — they don't clutter the switcher.

### Overlays

Overlays toggle on top of whichever base layer is active. They're grouped by what you're trying to see:

**Property**

| Layer | Notes |
|---|---|
| **Australia Cadastre** | Property/parcel boundaries for **every state & territory** (QLD, NSW, VIC, SA, WA, TAS, ACT, NT). Click a parcel for lot/plan, area, locality, and — where a street address resolves — recent sale history from OnTheHouse. Rich lot/plan+address for QLD/NSW/VIC/SA/TAS/ACT; WA/NT show locality from the national dataset |
| **Postcodes** | Every postcode area in Australia as an outline with the postcode written inside, from the Australian Bureau of Statistics' 2021 Postal Areas. Hover for the postcode and its area. These are the ABS's close approximation of Australia Post postcodes, published for statistics; Australia Post's official boundaries are a paid product. Appears from zoom 9 |
| **Suburbs** | Every suburb and locality in Australia as a teal outline with its name, from the ABS's 2021 Suburbs and Localities (its close approximation of gazetted localities). Hover for the name, state and area. Shows alongside Postcodes, which are grey and dashed. Appears from zoom 11 |
| **Easements (QLD)** | The strips of land reserved for power lines, pipes, drainage or access, from Queensland's property boundary records. Hover for the lot, plan, area and suburb; the records do not say what each easement is for. Appears from zoom 14 |
| **Pastoral Districts (QLD)** | Queensland's 15 historic pastoral districts (Moreton, Darling Downs, Mitchell, Burke…) as named outlines |
| **State Land** | Queensland land the State owns, from the cadastre's tenure records, each kind in its own colour: **national park** (green), **state forest, forest reserve and timber reserve** (brown), **reserves** set aside for a community purpose (teal), **unallocated State land** (orange) and State land **held under lease** (yellow). Hover for the name, kind, lot/plan, area and locality. Appears from zoom 11. A lease is occupied by its holder, so yellow does not mean open to the public |
| **Land Use** | What each piece of Queensland is used for, from the Queensland Land Use Mapping Program, in the program's own colours (residential red, nature conservation beige, grazing pale, forestry green, water blue…). Hover for the class, its national land-use code and the year it was mapped (2011–2017 depending on the region, so recent subdivisions are missing) |
| **SCC Applications** | Sunshine Coast Council development/building/plumbing applications as colour-coded markers; an on-map submenu picks current vs decided sets; popups carry the full record, property history, documents, and a deep link into Development.i |
| **QPWS Estate** | Protected areas, walking tracks, great walks, MTB/horse/trail-bike trails; hover for name + type |
| **QLD Relief** | Hillshade overlay at ~45% opacity for terrain context |
| **QLD LiDAR** | Stream Queensland ground heights as you move. Adjustable shading, survey years, 3D terrain and experimental Lost Tracks. |

**Infrastructure**

| Layer | Notes |
|---|---|
| **Power Infrastructure** | Transmission/distribution lines (voltage-coloured), substations, plants, solar farms; sourced from OpenInfraMap vector tiles |
| **Telecoms** | Telephone exchanges, data centres, masts, antennas from OpenInfraMap |
| **Pipelines** | Oil and gas pipelines across Australia from Geoscience Australia (updated June 2026): green oil, red gas, dashed where proposed. Hover for the name, length, status and operator. CC BY 4.0 |
| **Water Infrastructure** | Treatment plants, wastewater plants, reservoirs, towers, wells, pumping stations, trunk pipelines (OpenInfraMap, global) |
| **Mobile Coverage** | Australian Government ACCC 4G outdoor coverage grid |

**Environment**

| Layer | Notes |
|---|---|
| **National Parks** | Queensland's NP estate types (NP/NS/NY/NA) from the authoritative QPWS reference |
| **Park Fire History** | Queensland Parks and Wildlife's record of planned burns and wildfires on park and forest land over the last ten years, coloured by age: red within about a year, orange 2 to 4 years ago, yellow 5 to 10. Wildfires are solid, planned burns hatched. Hover for the kind, month, park, area and how much burnt |
| **Fire Scars** | Burns detected by satellite (Sentinel-2) on all land, not only parks: red this year, orange last year. Hover for the month and area. The current year is filled in as the government updates it |
| **Geology (Australia)** | Geoscience Australia's national surface geology (1:2.5 million zoomed out, 1:1 million closer in), coloured by rock type. Hover or right-click for the rock unit, the kind of rock, its age with a rough figure in years, and a description. CC BY 4.0 |
| **Geology (QLD detailed)** | Queensland's 1:100,000 detailed surface geology with faults, in the Geological Survey of Queensland's map colours and unit codes. Hover or right-click for the unit, dominant rock, age and summary (for example the Mapleton basalt: Tertiary, about 66–3 million years old). Appears from zoom 9 |
| **Natural Radiation (Australia)** | Natural gamma radiation from the ground across the whole continent, from Geoscience Australia's 2019 Radiometric Grid of Australia (merged from over 600 airborne surveys, about 100 m detail; CC BY 4.0). Drawn in GA's colour stretch: purple low, through cyan and yellow, to red high. The colours rank places against the rest of Australia; they are not danger levels, so check the reading. Hover or right-click for the reading in nGy/h, compared with the world average outdoors (59 nGy/h). Gaps are areas never surveyed. This is the official source of the Australia layer on Safecast's map, newer than Safecast's 2010 copy |
| **Radiation (Safecast)** | Background radiation measured by Safecast's volunteers worldwide, as coloured dots along the routes they drove or walked, in Safecast's own scale: dark blue through cyan is normal background (up to about 0.25 µSv/h), purple and pink are raised (about 0.3–0.6), and red, orange and yellow are high (about 1 µSv/h and above). Readings are sparse outside Japan and the US; in Australia they are mostly along main roads. Close in, where Safecast has no detailed tile, the nearest coarser one is stretched. Data CC0 |
| **Light Pollution** | Sky brightness from `lightpollutionmap.info`; WMS-served at 65% opacity |
| **OpenSeaMap** | Nautical seamarks (buoys, lights, lanes, harbour features) |

**Live data**

| Layer | Notes |
|---|---|
| **Live Flights** | Checks OpenSky Network every 10 seconds, waiting for slow replies. A failed update fades the aircraft until the next successful check. Positions disappear after a minute without an update. |
| **Marine Vessels** | Checks MarineTraffic every 20 seconds, waiting for slow replies. Faded ships show the last position received when an update failed. Hover for the time of the last successful update. |
| **Waze Traffic** | Police, crashes, hazards, closures, traffic jams and drivers. Checks every 30 seconds. Faded markers and grey traffic lines mean the last update failed or is overdue. |
| **INTVL Global Map** | The INTVL run-territory game's public global map. Hover (or long-press on a phone) a territory to see **who holds it**, their level and city, its size, the run that claimed it (distance, time, pace) and when. Everyone else's territory dims while you hover, so that runner's holdings stand out, with a count and total for the part of the map on screen. Runners who chose to be anonymous show as "Anonymous runner". A **leaderboard panel** (top right) ranks the runners holding the most territory on screen; click a runner to **pin** their territory lit (it stays pinned between visits), click again to unpin |
| **Geocaches** | Geocaches from geocaching.com via the public tile API (no login required); shows Groundspeak's real per-type icons (traditional/mystery/earthcache/…), clickable through to each cache's page; click also fetches difficulty/terrain/owner/favourites |

**Walks**

| Layer | Notes |
|---|---|
| **Aussie Bushwalking** | The walks in view from [aussiebushwalking.com](https://www.aussiebushwalking.com/)'s own walk map: a line per recorded track and a pin per walk, coloured by difficulty. Hover for distance, difficulty and duration; click for the description and a link to the walk's page. Appears from zoom 10. Walks are contributed by the site's members; the site's terms allow personal use only. |
| **AllTrails Trail Map** | The trail network AllTrails' own map draws: named, waymarked routes (green for walking, brown for mountain biking, blue for cycling), and every path and track as a thin dashed line (red where it is private, closed or needs a permit). Trails only: no parking or other place pins. Hover for the name, surface, difficulty and access; click a trail for a link that opens AllTrails on that spot. Routes appear from zoom 10, paths from 12. This is AllTrails' base map, drawn from OpenStreetMap data; AllTrails' own trail listings (ratings, reviews, photos) are not shown. The first time, the script reads AllTrails' site from your browser to find the map key it needs; if AllTrails asks for a human check, open alltrails.com once and switch the layer off and on |
| **QLD Tracks** | The tracks and walkways in Queensland's state road network: fire trails, forestry breaks, 4WD tracks and walking tracks, many missing from street maps. Roads are left out. Green = walking, horse or shared track; brown = 4WD or vehicle track; grey = track of unknown use; red dashed = private or restricted access; red dotted = closed. Hover for the name, use, access, whether it is fair-weather only, and who owns it. Appears from zoom 12 |
| **Public Toilets** | About 23,600 public toilets across Australia from the National Public Toilet Map, as blue WC pins (grey when listed as closed). Hover for opening hours and whether there is an accessible toilet, drinking water, a shower, baby change or parking; click for a link to the toilet's page. Appears from zoom 11. CC BY 3.0 AU |

**Mining**

| Layer | Notes |
|---|---|
| **Mine Shafts** | Queensland's abandoned-mine physical features from the GSQ Abandoned Mine Lands program: ~10,400 mapped **mine openings** (shafts/adits), the mapped extent of **underground workings** (~8,300 points plus outlines), vents, shallow workings, pits, tailings and remediated openings. Hover a feature for what it is (e.g. "Vertical shaft", "Underground workings — Shaft"), mine name, commodity, remediation status and year of works. Best layer for pinpointing actual shafts |
| **Historic Mines** | Queensland's historical mine sites — ~15,000 "historical workings" plus historical coal workings, from the Geological Survey of Queensland (GeoResGlobe). Hover a site for its name, commodity, mine status, other commodities recorded, depth of workings, locality, and how accurately the dot is placed (many were taken from old maps and can be 200 m out) |
| **Historic Mining Leases** | Historical mining-title footprints (mining leases, claims, mineral development licences) from QLD's MinesPermitsHistoric. An old lease boundary flags mining activity even where no individual shaft was catalogued. Hover for permit number, type, status, the years it ran, minerals, and holder |
| **Old Lease Points** | The ~18,000 older leases that have no surveyed outline, most from the 1870s–1930s, as points (Gympie has over 900 of these and only a handful of outlines). Hover for the lease number, the number it had at the time, its years and mineral. Appears from zoom 13; the server labels every point, so it is busy on a goldfield |

**Reference**

| Layer | Notes |
|---|---|
| **Unexploded Ordnance (Defence)** | The Department of Defence's record of land and sea that may hold unexploded ordnance from past military use (substantial, slight or remote potential; former training areas; WWII depth charge operations; sea dumping sites), plus Defence controlled areas, as shaded areas. Hover for the site name, category and Defence's note. The categories are Defence's own, not risk ratings. Appears from zoom 11 |
| **Old Railways** | Abandoned, disused and removed railway and tramway lines from OpenStreetMap (old branch lines, sugar-cane and timber tramways such as the Mapleton Tramway), as dashed brown lines. Hover for the name, and whether the old alignment is now a road, path or cycle path. Appears from zoom 11. OpenStreetMap's free query service is slow (often a minute) and sometimes busy, so the layer loads about 40 km at a time, retries when busy, and keeps what it has loaded for a month |
| **Historic Map Sheets** | Footprint index of QLD's scanned historical maps — parish, town, topographic (incl. 1:4,752 goldfield sheets that plot individual shafts), and exploration series, 1860s–2012, filtered to local scales. **Right-click** (or long-press) a spot and the location menu lists the sheets covering it, each with a link to the scan and an **"Overlay ▦"** action that superimposes that scan on the live map. It warps through a **3×3 grid of draggable control points** (corners *plus* edge-midpoints and centre) so you can rubber-sheet out local paper/scan distortion and line old shaft/mine symbols up with real-world positions Your alignment is remembered per sheet in the browser (the 25 most recent), and **Hide points** clears the handles away so a route can be drawn over the sheet |
| **Survey Marks** | Queensland's ~124,000 survey control marks (brass plaques, star pickets, bolts in concrete, trig stations), coloured by condition: green good, orange not found, yellow disturbed, damaged or unstable; destroyed marks are left out. Hover for the mark number and name, type, street, surveyed height above sea level, condition and last visit; right-click (or long-press) a spot for the same with a link to the mark's PDF survey report, where there is one. Appears from zoom 13 (street level) |
| **Old Survey Marks (destroyed)** | The 15,718 survey marks Queensland records as destroyed, as grey crosses, with the same details as Survey Marks (when installed, by whom, last visit). Appears from zoom 13 |

**Heatmaps**

| Layer | Native zoom | Notes |
|---|---|---|
| **Strava Heatmap** | 11 | Anonymous global aggregate heatmap; 512 px native tiles |
| **Garmin Heatmap** | 17 | Composited from 5 activity feeds (running, hiking, trail running, road cycling, mountain biking) with additive canvas blending |

| QLD Globe + Strava Heatmap | QLD Historical (1972) | INTVL Territories + Geocaches |
|---|---|---|
| ![QLD Globe aerial imagery with Strava heatmap overlay showing trail activity](images/screenshot-strava.png) | ![QLD Historical layer showing a 1972 aerial capture with the date navigator control](images/screenshot-historical.png) | ![INTVL Global Map running-territory polygons rendered alongside Geocaching.com cache markers, with a hover tooltip showing the territory's area and capture time](images/screenshot-INTVL-Geocaching.png) |

### Historical & Wayback scrubbers

When **QLD Historical** is active, a horizontal scrubber bar appears at the top of the map with prev/next arrows, a range slider, and the current capture date. Slide or click the arrows to step through every capture available at the current view. Panning to a new area refreshes the catalog automatically. **Esri Wayback** uses the same scrubber to step through every World Imagery release going back to 2014, and **Vexcel Aerial** uses it to step through Vexcel's dated captures.

If dates fail to load, choose **Retry** on the date bar. Vexcel keeps your selected photo while it checks for dates. **No imagery here** means the lookup returned no dates for this location.

### Vexcel obliques

When **Vexcel Aerial** is the active base, a compass control docks on the map. Its centre button shows the flat vertical mosaic; the four cardinal buttons swap in the matching **oblique** (45°) aerial photo, warped in perspective directly on the primary map — panning, zooming, and the planner all keep working, and your route is re-projected onto the photo's own pixels so it hugs the terrain in the oblique view. The shared date scrubber steps through captures for whichever view is active, and an **IR** toggle switches the mosaic to near-infrared.

Pan towards the edge of a photo to load an overlapping shot in the same direction, capture collection and band. The route continues onto the neighbouring photo. When you finish dragging across the join, the view settles into the next camera angle. Trees, buildings and steep slopes can shift at the seam. Where the photos cannot be aligned, the map can still switch photos; at the end of coverage it slides back. Choose **2D** to see a wider area.

#### Save four oblique photos for an address

With Node.js 20+ and Vexcel ANZ viewer access, set **either** `VEXCEL_TOKEN` (a JWT or viewer URL containing `token=`) **or** both `VEXCEL_EMAIL` and `VEXCEL_PASSWORD` in your environment. Alternatively, save `{"email":"you@example.com","password":"your-password"}` in `~/.config/dynamicwatch-custom-tiles/vexcel-cli.json` on your device (outside the repository); the CLI will log in and mint its own token each run. Environment credentials take precedence. For example:

```bash
VEXCEL_TOKEN='your-viewer-jwt' npm run vexcel:capture -- "123 Example St, Brisbane QLD"
# For the sharpest house view, open a native-resolution crop at the matched address:
npm run vexcel:capture -- --max-zoom "34 Cottman St, Buderim QLD 4556"
# Inspect the geocoded point first, or supply a corrected point without geocoding:
npm run vexcel:capture -- --preview-location --max-zoom "34 Cottman St, Buderim QLD 4556"
npm run vexcel:capture -- --lat -26.688606 --lon 153.040973 --max-zoom "34 Cottman St, Buderim QLD 4556"
# or, with credentials already exported in your shell:
npm run vexcel:capture -- --output ./my-capture.html --no-open "123 Example St, Brisbane QLD"
```

Omit the address to enter it at the interactive prompt. The CLI checks OpenStreetMap Nominatim first; if a numbered address has no matching house number, it tries ArcGIS address geocoding and accepts only a high-confidence match with the same number. If neither can verify the number, it stops instead of using a street centre. The report shows the matched address and geocoder. It finds the newest RGB collection with all four directions (or the newest available photo per direction), downloads each full frame at a bounded pyramid resolution (up to 1600 pixels along its longest edge), and writes a self-contained HTML report with capture dates and an optional location marker. The report opens in your browser when an opener is available; otherwise its path is printed. Default output is under the ignored `captures/` directory. Imagery is embedded as JPEG data; no Vexcel token or session URL is saved in the report. Coverage and access depend on your account and address.

The report opens directly into a photo viewer. Select **N/E/S/W**, and **Top** where Vexcel has a straight-down frame; use **Fit** or **1:1 pixels** to inspect it, or **Save image** to download a self-contained SVG with the embedded JPEG tiles. With `--max-zoom`, the CLI uses Vexcel's camera projection to crop a 1536×1536 region centred on the address at native image resolution; if that projection is unavailable, it stops rather than capture the wrong area. This can require many more tile requests than the full-frame preview.

If the address match is off, use `--preview-location` to inspect the mapped point before downloading imagery, or give both `--lat` and `--lon` to use a corrected WGS84 point. Completed image tiles are cached under `.vexcel-tile-cache/` beside the report, so rerunning an interrupted capture downloads only missing tiles. The CLI prunes cache entries older than 30 days and caps remaining tiles at 512 MiB. Both the report and cache are ignored when the default `captures/` output is used.

To process several addresses, create a UTF-8 CSV with an `address` header and optional `lat,lon` columns (both values per row or neither). Run `npm run vexcel:capture -- --csv addresses.csv --max-zoom --output captures/my-batch`. Each address gets a separate HTML report, and `index.html` lists successes and failures. The batch respects Nominatim's one-request-per-second limit; manually specified coordinates skip geocoding.

### Hover identify

A few layers show inline tooltips on hover:

- **Australia Cadastre** — lot/plan, name, address, tenure, area, locality (any state/territory), plus OnTheHouse property history (last sale, estimate, sales timeline) auto-loaded inline where a street address resolves
- **QPWS Estate** — protected-area name and management type
- **Mine Shafts** — what the feature is (e.g. "Vertical shaft"), mine name, commodity, remediation status, and year of works
- **Historic Mines** — mine site name, commodity, mine status, other commodities, depth of workings, locality, and position accuracy
- **Historic Mining Leases** and **Old Lease Points** — permit number, type, status, years, minerals, former number, and holder
- **State Land** — name, kind of tenure, lot/plan, area, and locality
- **Land Use** — land-use class, national code, and year mapped

With any mining overlay, State Land, Land Use, Survey Marks, QLD Tracks, a fire overlay, Postcodes or Suburbs on, **right-click** (or long-press on a phone) a spot and the location menu lists everything recorded there, not only the one under the pointer.
- **INTVL Global Map** — the runner's name, level and city, territory size, the claiming run's distance, time and pace, when it was captured, and how much that runner holds on screen

### POIs along your route

The **signpost** button in the planner toolbar (beside 3D) finds useful stops along the route you've drawn and pins them on the map: drinking water, toilets, cafés and food, shops and fuel, viewpoints and peaks, shelters and campsites, car parks and picnic areas, pharmacies and hospitals, and bike shops or repair stands. A panel lists them in route order with their distance along the route (both passes on an out-and-back), and category chips show or hide each type. Choose a 50–500 m corridor; your choice and hidden categories are remembered.

It also finds **course points** on the route itself, so your watch's Up Ahead list shows what's coming:

- **Climbs** and **climb tops**: rises of at least 40 m averaging 3% or more, from [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) elevation data (about 35 m resolution). When **QLD LiDAR** is on, they use the selected survey’s ground heights instead; the panel names the survey, and changing it or switching LiDAR off updates the climbs. A climb ends where the route levels out, drops more than about 12 m, or leaves the survey’s data. A climb is named like `Climb 171m 3.7k` and its top `Top 171m climb`. The popup gives the average and steepest gradient. On watches without ClimbPro, such as the Instinct 3, this gives you a climb list in Up Ahead.
- **Creek crossings**, named where the map names the creek
- **Track sections**: where the route moves onto a differently named track or road, such as `Turpentine Track`

In Queensland it also lists **named survey marks** near the route (the hilltop and landmark stations, such as Baroon or Big Pineapple, not the numbered plaques in footpaths), each with its surveyed height. Their chip starts switched off; tap it to show them.

Each kind has its own chip, so you can hide the ones you don't want before adding waypoints.

**Build Up Ahead** makes the plan's waypoints match what's shown, in one step:

- It adds one item per 100 m stretch of the route: the most useful one. The order is water, toilets, food and shops, medical, climbs, creek crossings, track sections, then picnic areas and car parks. The panel says how many it left out; add any of those with its **+** button.
- Press it again after editing the route or hiding a kind, and it replaces only the waypoints the script added before: ones no longer wanted are removed, missing ones are added, and names are refreshed.
- Waypoints you added yourself are never removed, and neither is one of the script's that you have renamed or moved. A stretch that has one of yours gets nothing more.
- The whole build is a single Undo step. If you undo a build and press **Build Up Ahead** again, it can still update the stops it added before.

The script remembers which waypoints it added for each saved route in your userscript manager's storage, on this browser only.

Above the list, the panel shows the **longest stretch without drinking water**, measured along the route from the start to the finish (or "No drinking water within 100 m of the route"). If cafés and shops shorten it noticeably, a second line gives that figure too. Click either line to highlight that stretch on the map.

**Waypoint names** sets what POI waypoints are called: the name alone (the default) or distance and name (`4.2k Kiosk`). dynamic.watch sends only a waypoint's position and name to the watch, within its name limit (16 characters on most accounts). If the route changes before a waypoint, or you change this setting, names the script wrote go out of date; the panel then offers **Update names**, which renames them in one Undo step. Names you typed yourself are left alone. When a name wouldn't otherwise fit, common words are shortened (Creek → Ck, Track → Trk, Road → Rd), and climbs drop to `Climb 171m` or `+171m`.

While the POIs are shown, they follow your edits: add, drag or delete route points and the list and pins update a couple of seconds after the route settles. **Search again** re-runs it at any time.

Click a pin or list entry for details, then **Add as waypoint** (or **Build Up Ahead**) to add it to the plan as a named waypoint — dynamic.watch sends waypoints to your watch once you **save** the route, and Undo removes them. A row you've added shows a tick; click the tick to take that waypoint off the plan again. Press the button again to clear the POIs. Pins work in 3D Mode too.

POI data comes from OpenStreetMap via [OpenFreeMap](https://openfreemap.org/)'s keyless vector tiles, so coverage is only as good as local OSM mapping; very long routes (roughly 300 km or more) need splitting.

### Google Maps from any click

Right-clicking the map (or placing a waypoint) shows a popup with the usual dynamicWatch actions. The script adds a **Google Maps** button to the same row; it opens a pin at that coordinate in a new tab. From there, use Google Maps' pegman to enter Street View where available.

The coordinate at the top of the popup is also click-to-copy — one tap puts `lat,lng` on your clipboard.

The same popup has an **AllTrails** button. It opens AllTrails' own Explore page on the area you are looking at (or about 10 km around the spot if the map is zoomed far in or out). It is a plain link, separate from the AllTrails Trail Map overlay.

### Layer memory

Your last active base layer and every active overlay are saved per-browser and restored when you reload. Layer-manager preferences (which layers are hidden from the switcher) and collapsed-group state also persist.

### Layer manager

The ⚙ **Manage layers** link at the bottom of the layer switcher lets you hide layers you never use. Hidden layers stay in storage and reappear once you re-enable them.

### 3D Mode

Toggle the **3D** button next to the planner controls to flip into a tilted Mapbox GL JS view with Mapbox's Terrain-DEM elevation under your active basemap. Your route, waypoints, and active overlays mirror automatically; pan, rotate, pitch, and zoom all work. Toggle off to return to flat 2D.

GM-fetcher-backed layers such as Stamen Terrain, QLD Historical, and Garmin Heatmap render in 3D through the script's tile-blob bridge on Mapbox builds that do not expose `addProtocol`, so tiles may appear progressively as the bridge warms.

### Userscript menu

On dynamic.watch pages, open your userscript manager's menu (the Tampermonkey icon) to:

- change your Vexcel login
- sign out of Vexcel on this device
- reset CustomTiles layer and panel preferences
- report a problem

**Diagnostics / report a problem** opens a copyable, redacted report with version details, active layers, whether each login is working (yes/no only) and recent CustomTiles warnings and errors. Resetting preferences keeps saved logins and your dynamic.watch data, and offers to reload the page.

---

### Explore Queensland terrain

Turn on **Property → QLD LiDAR** and zoom to level 12 or closer. The top bar controls surface and opacity. Select **LiDAR ▾** for **Lighting**, **Compare** or **Lost Tracks**. Press Escape or tap the map to tuck the settings away.

Under **Compare**, **Years here** checks the centre of the current view. The **Service mosaic** may use coarser elevation data outside LiDAR coverage. Pick a survey to keep that survey as you pan. Shading stops at the survey edge. In 3D the ground can extend into gaps using nearby heights, especially when zoomed out. Check again after moving, or switch back to the mosaic.

**Export GPX** in the expanded LiDAR bar prepares the current route, including unsaved edits and sections off screen. Choose **Download GPX** to save the file. The export keeps bends and separate track segments, adding points at intervals of up to 5 m. It samples the selected survey's unexaggerated ground heights in metres at zoom 17, regardless of display zoom. This is the ground, not the deck of a bridge. Missing elevations stay blank and the panel shows how many are missing. If there are no heights, choose another survey. The planner's **Save** works as before.

**Check coverage** in the same bar compares the current route with the selected survey's ground heights, using the same terrain data as the export. It reports the covered percentage and any missing stretches by distance along the route, such as “96.5% covered · 56 m missing at 1.56–1.61 km”. It uses the planner's metric or imperial units, and **Cancel** stops a check. Changing the survey clears the result; choose a named survey when the mosaic reaches its coverage boundary.

Use **Local relief** to bring out subtle banks and hollows, **Slope** to see changes in steepness, or move the light across a hill from opposite sides. Reduce opacity to compare with the underlying map. Use the planner’s usual **3D** cube to switch views. Drag to pan, right-drag to rotate or tilt, and scroll or pinch to zoom. Switch off QLD LiDAR to return to standard terrain without leaving 3D.

**Compare** works in both views. Move **Blend** back and forth to check the same ground without shifting the camera.

- **Height difference:** use **Years here**, select a named elevation survey, then a different survey under **Against**. Orange means the selected surface is higher, blue lower. Tint starts at 25 cm and saturates at 2 m. Height exaggeration changes the view, not this measurement. Survey offsets, processing and vegetation can mimic earthworks. Areas without reference data retain their ordinary shading.
- **Aerial photo:** choose a dated orthophoto. **Find photos** refreshes the list at the current centre. The photo stays pinned as you explore. Where a photo is missing the underlying terrain shows through.
- **Aligned map sheet:** place a scan using **Historic Map Sheets** on the flat map. Adjust its nine points against known landmarks, then choose the sheet in **Compare**. The initial sheet corners are approximate. The 3D view uses the same adjustments. Each sheet needs its own alignment.

At zoom 17 or closer, **Lost Tracks** highlights possible hillside benches in magenta. It looks for a strip of flatter ground between steeper banks, independent of your route. **Hide near mapped QLD roads** suppresses marks within about six metres of state-mapped roads and tracks. If that lookup fails the affected tiles withhold marks until you retry or switch off the filter. Road data can omit tracks or be misaligned.

Natural ledges and modern earthworks can match. Narrow paths, flat terrain and sparse ground returns under trees can hide tracks. Grid spacing is not measurement accuracy. Check other survey years, historical maps and imagery before interpreting a mark. A mark establishes neither a historical track nor a right of access.

Derived from the State of Queensland DEM Time Series (CC BY-NC, non-commercial use, no warranty). See the layer panel for attribution and terms.

## Manual install (if the one-click link above doesn't work)

If Tampermonkey doesn't pop the install dialog for some reason — for example, because the GitHub raw URL hits a download instead of an `installable` redirect:

1. Install [Tampermonkey](https://www.tampermonkey.net/) for your browser.
2. Open Tampermonkey → **Create a new script**.
3. Replace everything in the editor with the contents of [`dynamicwatch-custom-tiles.user.js`](dynamicwatch-custom-tiles.user.js) and save.
4. Open [dynamic.watch/plan](https://dynamic.watch/plan); the new layers appear in the switcher straight away.

---

## How auth-gated layers work

Quick-reference table — what you need to log in to for each layer to render.

| Layer | Login required? | Source of credentials | Notes |
|---|---|---|---|
| QLD Globe | No | Script-bootstrapped QLD Gov bearer token | First-load CSRF + token POST, cached + auto-refreshed |
| QLD Historical | No | Same QLD bearer token | Some captures are restricted (HTTP 403); falls back automatically |
| QLD Roads / Labels | No | Same QLD bearer token | Auto-injected with QLD bases |
| QLD Topo | No | None | Public open WMTS |
| QLD Relief | No | None | Public QLD basemap tile cache |
| QLD LiDAR | No | None | Public Queensland DEM Time Series, floating-point GeoTIFF |
| Australia Cadastre | No | None | Per-state public ArcGIS services + national Geoscape fallback (WA/ACT/NT) |
| QPWS Estate / National Parks | No | None | Public ArcGIS MapServer |
| Historic Mines | No | None | GSQ MiningResources public ArcGIS MapServer (same host as cadastre) |
| Google Hybrid | No | None | Public tile URL |
| Apple Maps | No | DuckDuckGo MapKit JWT → Apple accessKey | 30-min token, auto-refreshed |
| Stamen Terrain | No | Stadia Maps keyless endpoint | `localhost` Origin spoof via GM_xmlhttpRequest |
| Esri Wayback | No | None | Public catalog + tiles |
| Vexcel Aerial | Yes | Vexcel viewer account | Paste `email:password` once (stored on-device, daily JWT auto-refreshed) or a one-off token/URL from the Vexcel viewer |
| SCC Applications | No | None | Public ArcGIS Feature Layers + Development.i endpoints |
| OpenSeaMap | No | None | Public tiles |
| Strava Heatmap | No | Anonymous Strava endpoint | Capped at URL zoom 11 (512 px tiles; higher zoom requires signed cookies) |
| Garmin Heatmap | No | Anonymous Garmin Connect tile feeds | 5 sub-feeds blended additively on canvas |
| Power / Telecoms / Water | No | OpenInfraMap MVT CDN | Public vector tiles |
| Mobile Coverage | No | ACCC public endpoint | |
| Light Pollution | No | lightpollutionmap.info WMS | |
| Live Flights | No | OpenSky Network anonymous API | Rate-limited; can return 429 |
| Marine Vessels | No | MarineTraffic anonymous endpoint | Cloudflare-protected; can drop out |
| Waze Traffic | No | Waze live-map georss (reCAPTCHA-gated) | Token minted in a hidden `embed.waze.com` iframe; activates at z≥9. Manual override: `GM_setValue("dw_waze_token_manual", "<token>")` |
| INTVL Global Map | No | Public Mapbox Vector Tile CDN | |
| State Land, Land Use | No | Queensland Government ArcGIS (cadastre tenure; QLUMP land use) | Same host as the cadastre |
| AllTrails Trail Map | No (reads AllTrails' site from your browser once) | AllTrails' map tiles, hosted on Mapbox | The map key is looked up in your browser and kept there; it is not in the script |
| Postcodes, Suburbs | No | ABS 2021 Postal Areas and Suburbs and Localities (geo.abs.gov.au) | CC BY 4.0 |
| Aussie Bushwalking | No | aussiebushwalking.com's walk-map vector tiles | Read only while the overlay is on |
| Geocaches | No | Groundspeak's public tile-info + map.details endpoints | No login. UTFGrid drives placement; lazy map.details fetch enriches on click. |

**Auto-token implementation details:**

- **Vexcel Aerial** — requires your own [ANZ viewer](https://anz-viewer.vexcelgroup.com) login or a one-off token; no account is included in the script. The prompt accepts `email:password` for on-device GM storage and automatic token refresh, or a token/URL for use until it expires. Rejected credentials remain stored, but automatic login stops until you enter credentials again; an existing token is retained.
- **QLD Globe / QLD Roads / QLD Historical** — uses QLD Government's public bearer-token endpoint. The script bootstraps a CSRF cookie + POSTs for a token on first load, caches it via Tampermonkey storage, and refreshes a few minutes before expiry. No QLD account needed.
- **Apple Maps** — uses a short-lived JWT from DuckDuckGo's MapKit proxy, then exchanges it at Apple's bootstrap endpoint for an `accessKey` (30 min TTL). Refreshes are auto-scheduled.
- **Stamen Terrain** — Stadia Maps' keyless endpoint accepts requests from a `localhost` Origin; the script spoofs that header via Tampermonkey's privileged XHR.
- **Geocaches** — uses Groundspeak's pre-2018 public tile API (`tiles{01..04}.geocaching.com`). The visible cache icons are Groundspeak's own `map.png` raster tiles (real per-type symbology) drawn via a Leaflet tile layer; the `map.info` UTFGrid (a 64×64 grid per tile encoding code + name per occupied cell) drives transparent click/hover hit-areas and the 3D dots. Cell coordinates reverse to lat/lng at tile_size/64 precision (~150 m at z=12). Difficulty/terrain/container/owner/favourites are pulled lazily from `map.details?i=GC<code>` on click. Two quirks handled transparently: `map.info` requires a `geocaching.com` Referer (real Tampermonkey sets it; the tile-layer `<img>` requests don't need it), and "cold" tiles return HTTP 204 until a `map.png` GET warms them (the tile layer does this automatically). No login, no API key.

## Known limitations

- **Strava Heatmap is capped at URL zoom 11.** The anonymous endpoint supplies 512 px tiles at that level (roughly the sampling of a conventional 256 px z12 tile), which the layer overzooms when the map is closer. Actual higher-detail tiles require short-lived CloudFront signed cookies from a logged-in Strava session, so the script does not request or proxy them.
- **Garmin Heatmap fires 5 requests per tile** (running, hiking, trail running, road cycling, mountain biking) and blends them additively on canvas. Other Garmin activity types don't have public tile endpoints. Each visible tile is therefore 5× the bandwidth — fast networks won't notice, mobile/cellular might.
- **QLD Historical coverage is location-dependent.** Some areas have many captures going back decades; others have few or none. The scrubber shows "Loading…" while querying the catalog.
- **QImagery (1930s–1990s aerial photos)** is part of QLD Historical but access can be restricted. If one source fails, you can still browse the dates from the other source. Select **Retry** on the date bar to look for the missing dates without changing the photo you’re viewing.
- **MarineTraffic is Cloudflare-protected** — vessel coverage may drop out if their bot challenge gets stricter; toggle the layer off and on to retry.

---

## Development

`npm run build` produces all three userscripts and their `.meta.js` update headers. `npm run build:garmin` builds only the Garmin pair from `src/garmin/`. The version and GitHub release checks below apply to dynamic.watch. Garmin has its own `@version` and raw update URLs. The Google Maps script packages the files in `src/app`, `src/providers` and `src/layers` unchanged. `src/google/` only holds its map follower, panel and packaging, so a layer added to dynamic.watch appears there too. Check it offline with `node tests/e2e/verify-google.mjs`, or on the live site with `node tests/e2e/open-google.mjs`. To check the Garmin editor offline, install Playwright Firefox and run `LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-garmin.mjs`.

Editable source is split under [`src/`](src/): providers, shared layer factories, the 3D runtime, UI modules, and a small boot wrapper. Rebuild the userscript after source changes:

```bash
npm run build
```

To work on it locally:

1. Install once via the link above so Tampermonkey is wired up.
2. Edit the files under `src/`, run `npm run build`, then refresh dynamic.watch. If editing through Tampermonkey's dashboard, paste from the rebuilt `dynamicwatch-custom-tiles.user.js`.

The build also writes `dynamicwatch-custom-tiles.meta.js`, the header on its own. Installed copies poll it through `@updateURL` and download the full script from `@downloadURL` (both on `main`) when `@version` goes up, so **bump `@version` in `src/userscript-header.txt` for every release**. Turn off Tampermonkey's update check for your copy while testing local edits, or it may replace them with the published version.

Commit the rebuilt files with your source changes. `npm run check:bundle` fails if they're out of date, and CI runs it on every push and pull request.

`npm run check:version` compares the committed userscript against `origin/main` (choose another base with `-- --base <ref>`). Whenever the bundle changes, it requires a higher `@version` and a matching `### Release notes — <version>` section with at least one bullet in this README. If the base can't be resolved, it skips with a notice. CI runs it on pushes and pull requests. Once the offline checks pass on `main`, CI publishes a GitHub release `v<version>` with the userscript attached and these release notes, unless that tag already exists.

### Test suite

A multi-layer regression suite lives under [`tests/`](tests/) — see [tests/README.md](tests/README.md) for the full coverage manifest. Run from the repo root:

```bash
npm test                 # rebuild + offline checks (no network)
npm run test:live        # rebuild + network and authenticated browser checks
npm run test:all         # rebuild + both suites
bash tests/run.sh        # offline checks against current bundle
bash tests/run.sh --ci   # plain text output
```

[GitHub Actions](.github/workflows/tests.yml) runs the bundle check and the offline suite on every push to `main` and every pull request. The live endpoint checks can be started by hand from the Actions tab (**Run workflow** → tick *live*); browser checks that need a dynamic.watch login skip there.

- **`unit.mjs`** (no network) — pure helpers: tile geometry, MVT/protobuf decode, Cadastre formatters, historical-map URLs, OnTheHouse URL builders, INTVL date utilities, layer-provider factories, and layer-group registration. Loaded into a sandboxed `vm.createContext` via [`_loader.mjs`](tests/_loader.mjs) so the production code itself is what gets exercised.
- **Source-level regressions** (`polling-data-layer.mjs`, `viewport-layers.mjs`, `route-pois.mjs`, `route-profile.mjs`, `route-features.mjs`, `planner-toolbar.mjs`, `mode-3d-sync.mjs`, `aussie-bushwalking.mjs`, `hover-stack.mjs`, `pmtiles.mjs`, `userscript-menu.mjs`, `release-scripts.mjs`, `vexcel-*.mjs`, `lightpoll-token.mjs`; no network) — async overlay freshness/retries, route-POI geometry and waypoints, course points (creek crossings, track sections and climb detection), the elevation profile (Terrarium decoding and fetching with stubbed requests), the userscript menu and its redaction, the version-bump and release-notes scripts, and the Vexcel capture CLI with mocked services. `check-secrets.mjs` checks shipped source and bundle for embedded credentials.
- **`smoke.sh`** (34 tests + 7 skips, ~15 s) — HTTP probe every public layer endpoint over Brisbane CBD: HTTP 200 + content-type + minimum body size. Mapbox Terrain-DEM is skipped unless `MAPBOX_TOKEN` is set.
- **`shape.mjs`** (42 tests + 2 skips, ~15 s) — deep structural validation: PNG/JPEG magic-byte sniff, PBF decoded via the userscript's own `mvtDecode`, JSON field walks asserting every field the script reads. Also runs the full QLD CSRF token bootstrap, Apple DuckDuckGo → bootstrap chain, and the Esri Wayback catalog → release → tile pipeline end-to-end. Mapbox terrain probes are opt-in via `MAPBOX_TOKEN`.
- **`e2e/run-3d-asserts.mjs`** (12 tests, ~2 min) — Playwright-driven assertions on a real Chromium against a saved plan. Covers 3D enable, marker reprojection under rotation, waypoint drag, the rapid-toggle stress path, heatmap persistence, overlay-above-base layer order, the 3D → 2D → 3D cycle, overlay toggles leaving the base map alone, hover pop-ups on layers added after 3D, no error flood when 3D is switched off mid-load, and recovery when 3D cannot start. Needs `npm install` + `npm run e2e:install` + `npm run e2e:auth` once; see [`tests/e2e/README.md`](tests/e2e/README.md).
- **`e2e/verify-raster-security.mjs`** — verifies public QLD Topo raster tiles in 2D and 3D under normal Chromium CORS and site-isolation rules.
- **`e2e/verify-route-pois.mjs`** — presses the POI button on a saved route and checks route-ordered pins, category filtering, popups, adding a POI as a waypoint (including distance names), climbs, creek crossings and track sections on the route, removing a waypoint with a row's tick, refreshing names, Build Up Ahead (adding, one-step Undo, replacing only its own waypoints), list clicks opening popups beside the panel, the script's toolbar buttons being spaced and labelled like the native ones, and that no click leaks through to the planner. Run with `npm run e2e:route-pois`; also part of `npm run test:live`.
- **`e2e/verify-vexcel-report.mjs`** — checks that offline Vexcel reports decode embedded JPEGs in all four directions, auto-open the result modal, switch photos, and support native 1:1 and fit controls (synthetic local imagery; no Vexcel login required). Run with `npm run e2e:vexcel-report`.

- **`LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-lidar.mjs`** — offline Leaflet check with synthetic GeoTIFFs and the standard 3D controller against a simulated Mapbox map. `tests/e2e/verify-lidar-planner.mjs` checks real 3D elevations against independent survey readings in the planner.

### Release notes — 7.42.16

- **SCC Applications** shows applications open for submissions again. The council changed how its service takes the map area.
- **QLD Relief** shows again when you zoom in past level 14. The state stopped serving closer tiles, so the script now enlarges the level 14 ones.

### Release notes — 7.42.15

- **Route POIs** treats missing AWS terrain heights as gaps. They could otherwise create false climbs.
- **LiDAR comparisons** now flag partial coverage even when only part of a tile is missing a photo or survey. Terrain alone in a gap doesn't mean the ground stayed the same.
- **Vector overlays** retry temporary tile failures up to three times without waiting for you to move the map.
- **Marine Vessels** shows ships on both sides of the international date line when the map crosses it.

### Release notes — 7.42.14

- **Waze Traffic** fades old reports, drivers and traffic lines when an update fails or a minute passes without fresh data. Hover over a marker to see when the map last updated. After 90 seconds without an update, the old traffic disappears.

### Release notes — 7.42.13

- **Marine Vessels** now checks the bottom of wide maps as well as the top. On large screens it uses less detailed tiles to cover the whole view. Zoom in for more detail.
- **QLD Historical** checks again after a short pan if the previous spot had no imagery, even if you moved while the dates were loading.
- **Location popups** drop details when you switch a layer off. If the new coordinates can't be read, the popup clears the old details and map links.
- **LiDAR route coverage** shows “<0.1% covered” when a short covered stretch would otherwise round to zero.

### Release notes — 7.42.12

- **Undo** now rolls back consecutive Route POI edits one at a time. After you undid a build, a second press could drop the last restored waypoint instead of undoing the previous edit.

### Release notes — 7.42.11

- **Build Up Ahead** recognises its own waypoints when Undo brings them back. Previously, hiding a category and rebuilding could leave those stops behind.
- If you undo a waypoint addition and put your own stop in the same place with the same name, **Build Up Ahead** leaves it alone. Typing an earlier name yourself no longer counts as Undo.

### Release notes — 7.42.10

- **Postcodes, suburbs and geology** now look up the point you choose. Near a boundary, you could get details for the area next door.
- **Hover details** clear when you move to a new spot, even if the next lookup is slow or fails.
- **Build Up Ahead** checks the spacing between stops on every lap and on the return leg. Rebuilding the same set of stops no longer adds an empty Undo step for a repeated climb.
- **Trail and infrastructure layers** keep features in view when you pan after a long session. Loading new tiles could make part of the map go blank.

### Release notes — 7.42.9

- **3D Mode** now shows details only for the top pin when markers overlap. Clicking it no longer opens a listing hidden underneath, even after you switch a layer off and back on.

### Release notes — 7.42.8

- **Public Toilets** loads the rest of the pins when a busy view has more than 2,000 results. Zooming out below level 11 clears the pins.
- **Public Toilets in 3D** uses blue dots, or grey for toilets listed as closed. Hover for hours and facilities, or click to open the National Public Toilet Map listing.
- **3D Mode** no longer adds a route point when you click a marker to open a listing.
- **Route POIs** keeps the height gain at the start and end of a route. Previously, smoothing could cut enough metres off a climb to leave it off the list.
- **Map Type** now respects changes made in another tab. If you hide the map you’re using, it stays on the list until you switch maps.

### Release notes — 7.42.7

- **3D Mode** lets you hover over aircraft even when a hidden 2D icon sits directly above the dot. If an aircraft moves away, its popup closes. If the update fails, the open popup shows when the position was last updated. Switching off the layer closes its popup too.
- **Build Up Ahead** keeps useful stops on separate sections of a route when they’re far apart on the map but close together in the distance list.
- **Route POIs** updates an open popup when you switch between kilometres and miles, keeping keyboard focus on the selected action.
- **QLD LiDAR** shows short gaps in survey coverage more precisely so you can tell where they start and end.
- **Old Railways** retries incomplete OpenStreetMap results instead of saving a partial or empty map for a month.

### Release notes — 7.42.6

- **Route POIs** counts a stop beside a sharp bend once when both legs share the same closest point. Passing the stop again on the way back still counts twice.
- **Live Flights and Waze** now move existing markers in 3D. A failed flight update fades the aircraft and shows when the map last received its position. After a minute without an update, the aircraft disappears.
- **3D overlays** draw each marker once and leave gaps between separate sections of a path.
- **INTVL** shows a pinned runner’s actual rank among the runners in view, even below the top ten. Pins now highlight territories in 3D, where the popup also checks the capture date the same way as in 2D.
- **Vexcel and Esri Wayback** offer Retry when dates fail to load. Vexcel keeps your chosen year through a failed lookup and checks for it again when dates return.

### Release notes — 7.42.5

- **Route POIs** counts repeat visits to a water stop on short laps. A gentle rise between two climbs no longer duplicates them or hides them both, and a side road no longer joins sections separated by a long gap. Searching long straight legs uses less memory.
- **QLD Historical** lets you retry missing dates while keeping your selected photo. If the lookup fails, the bar says “Dates unavailable” rather than “No imagery here”.
- **Old Railways** resumes after you switch it off and on during a retry. Panning skips queued areas you’ve left. **Geocaches** keeps pins visible after a quick zoom out and back in.
- **Live Flights, Marine Vessels and Waze** wait for slow replies before polling again. When a vessel update fails, the map marks the previous positions as out of date and drops them on the first completed check after ten minutes.
- **INTVL** lets you clear a pin even when the runner is off screen. The leaderboard keeps keyboard focus as tiles arrive and stays clear of the Vexcel compass. Resetting layer preferences also clears the saved pin.
- **Map Type** keeps the active map accessible if another tab hid it. After resetting preferences, switching one overlay or closing a group no longer saves the old choices again.

### Release notes — 7.42.4

- **Route POIs** checks the route again before changing waypoints. If you edit the route and immediately click a button in the list or a popup, the list refreshes first. **Build Up Ahead** no longer claims a waypoint just because your new name looks automatic. It leaves indistinguishable duplicates alone and keeps a climb’s name when a track starts in the same spot.
- **LiDAR climbs** shows progress while reading heights and warns about gaps in the selected survey. An isolated tile failure no longer discards climbs on other measured sections. If the route exceeds the LiDAR limit, the panel suggests splitting it.
- **Historical imagery** follows the selected Wayback date and Vexcel date or infrared setting in 3D. Queensland imagery ignores late replies from an earlier location, refreshes when you switch back after moving, and repaints blank tiles when a lookup succeeds. Empty results no longer trigger repeated 3D lookups.
- **Garmin heatmaps** retry temporary failures when you revisit an area instead of treating them as permanent gaps.

### Release notes — 7.42.3

- Route POI improvements: **Build Up Ahead** spaces bulk waypoints against the items actually kept and user waypoints, and a partially failed build keeps its error message instead of showing a stale summary. Open POI popup buttons update after waypoint add, remove or Undo, and planner Undo of a name refresh keeps script ownership. While a search is loading, waypoint controls are disabled; keyboard focus stays on **Search again** (via `aria-disabled`) and returns to a stable control after actions that remove their own button. Added-waypoint controls show a red remove cross on touch and keyboard focus.
- A pending **Find photos** lookup can no longer overwrite the Compare note after switching away from Aerial; leaving Aerial cancels the lookup. Route tile caches now refresh recency on hits, and the elevation cache matches the maximum route tile limit.
- Historical date bars now show **No imagery here** after an empty or failed catalog instead of staying on Loading. Vexcel capture changes keep the same collection, else the same year, else fall back to newest; changing date or IR clears a stale oblique loading request. Vexcel controls expose `aria-pressed` and a group label.
- The historical map sheet list notes when it truncates to 30 results. Overlay control points have a larger touch hit area, keyboard arrow-key nudging (Shift for larger steps) and accessible labels.

### Release notes — 7.42.2

- Route POI climb names, waypoint update prompts and the search summary now switch between metric and imperial when the planner units change, without reloading map tiles or elevation data. POI rows are keyboard buttons and focus returns to the open, add or filter control after the panel re-renders.
- **Find photos** now explains when no photos are found at the current centre or when the pinned aerial capture isn't in the refreshed list, instead of quietly keeping it.
- Cancelling a Lost Tracks analysis settles immediately instead of waiting for the worker, and a queued analysis with no remaining caller never starts. Shared analyses still finish for other callers.

### Release notes — 7.42.1

- Fixed route math: out-and-back passes near a turnaround stay separate, nearby matching path segments keep their first vertex, route slices stop producing empty boundary pieces, tracks and creeks no longer merge across real gaps or separate lines, and repeated climbs or tracks get distinct IDs. Climbs still bridge a single missing sample but stop at larger elevation holes.
- **Check coverage** now updates when the route or planner units change and handles long routes with many short sections safely. Route searches warn when some elevation tiles failed instead of silently dropping climbs.
- History arrows are real disabled buttons and pending slider scrubs are cancelled when the bar is removed. Manage Layers returns keyboard focus to its trigger, diagnostics traps Tab and closes with Escape from anywhere, historical-sheet controls keep key events to themselves and ignore late scans after removal, and coordinate copy works from the keyboard.
- Map panels now clear one another on narrow screens, stay above the bottom toolbar and hide overlapping Vexcel or historical-sheet controls while another panel is open.

### Release notes — 7.42.0

- Added **Check coverage** beside **Export GPX** in the LiDAR bar. It reports how much of the current route the selected survey covers and lists missing stretches by distance. It respects metric or imperial planner units, can be cancelled, and resets when the survey changes.

### Release notes — 7.41.4

- On phones, opening **QLD LiDAR** settings tucks the **Route POIs** panel and historical-sheet controls; opening Route POIs or a historical sheet folds LiDAR, and closing LiDAR restores the other panel.
- Tidied the historical-sheet control to match the compact map bars, with screen-reader labels, a horizontal opacity slider and larger phone buttons. History-bar arrows and POI popup buttons also get phone-sized targets.
- Added regression checks for Manage Layers alignment, touch targets and opening scroll; Route POI labels; and LiDAR panel coordination.

### Release notes — 7.41.3

- Tightened **Manage Layers** spacing: rows, list side padding, hint and footer are compact again while checkboxes and names stay aligned and touch controls remain comfortable.

### Release notes — 7.41.2

- Tidied **Manage Layers**: clearer hint and **Active** label, styled **Back** button, checkboxes and names centred together, larger phone tap targets and checkboxes, removed the bottom scroll-shadow strip, and opening the manager now shows its top instead of the old list scroll position.

### Release notes — 7.41.1

- Tidied the Route POIs panel: clearer summary wording (for example “2 course points within 100 m of the 1.6 km route”), buttons and selects matching the LiDAR panel, larger touch targets on phones, and labelled controls for keyboard and screen-reader use.

### Release notes — 7.41.0

- With **QLD LiDAR** on, **Find POIs along the route** now calculates climbs from the selected elevation survey instead of the coarser AWS terrain tiles. Changing the survey or turning LiDAR off updates the climbs, and the panel names the elevation source.

### Release notes — 7.40.0

- Download a GPX track with ground elevations from the selected Queensland survey. Open **LiDAR → Export GPX**, check for any gaps, then choose **Download GPX**.

### Release notes — 7.39.6

- You can drag the mobile map as soon as you switch on LiDAR. While terrain is loading, the map stops when you lift your finger. New terrain draws between drags. Once loaded, a swipe glides at most 96 pixels.

### Release notes — 7.39.5

- On phones, the Map Type menu keeps a larger close button in view as you scroll. The list fits above the toolbar, even after you turn the phone.

### Release notes — 7.39.4

- Fix flat ground in the 3D view at zooms 12 and 13, where LiDAR shading could appear without any hills beneath it.
- Keep more of both surveys in memory on larger maps during a 3D height comparison. Changing the light or blend needs fewer repeat downloads.
- Skip comparisons and Lost Tracks checks on empty survey tiles. Overlapping requests for the same aerial photo tile now share one download.
- Drop queued photo and road requests as you leave a view, before they start downloading.
- Free up space in the 3D tile cache when you change a LiDAR setting or remove the layer.

### Release notes — 7.39.3

- QLD LiDAR shares the historical imagery toolbar area. Change surface and opacity directly, and open just the controls you need.
- In close-up 3D views, distant LiDAR shading uses fewer tiles while nearby shading keeps full detail. This does not change the elevation model.

### Release notes — 7.39.2

- Lost Tracks can analyse two different tiles at once when the browser reports at least four logical processors. Both map views share the results and skip queued tiles that have left the view.
- Reduce startup work when Lost Tracks checks the first few tiles for hillside benches.
- Prepare LiDAR tiles for the standard 3D map without sending the pixels to the graphics card just to read them back for PNG encoding.

### Release notes — 7.39.1

- Skip redundant flat-map updates while rotating in 3D. Reuse LiDAR downloads when tiles briefly leave the view, and avoid copying complete height tiles.
- Calculate Lost Tracks candidates in the background in both map views. On the flat map, terrain appears first and marks follow as each tile finishes.

### Release notes — 7.39.0

- Use the planner’s standard 3D button for QLD LiDAR. Terrain, route lines and overlays now share the same map, camera and gestures.
- Use Mapbox’s default smoothing for faster 3D drawing and keep wheel zoom from also moving the hidden flat map.

### Release notes — 7.38.4

- QLD LiDAR 3D returns to full detail sooner by skipping off-screen parts of terrain tiles. On responsive displays, the final redraw also starts sooner after movement stops.

### Release notes — 7.38.3

- QLD LiDAR 3D: when dragging, tilting or zooming slows down, temporarily draw a lighter preview. The view returns to full resolution when you stop.

### Release notes — 7.38.2

- Fix QLD LiDAR being hidden behind the basemap in 2D. Terrain now stays above the basemap and below route lines, including when switching maps or returning from 3D.
- Match the LiDAR panel to the planner controls, align the fields and keep the header and status visible while scrolling.

### Release notes — 7.38.1

- QLD LiDAR: draw the centre of the 3D view first and use a lighter terrain mesh while adjusting the view or lighting. Full detail returns when the controls settle.
- Changing the light or blending a comparison reuses terrain calculations, including Lost Tracks bench detection.
- Reuse recently viewed historical aerial tiles when panning back or switching between 2D and 3D.

### Release notes — 7.38.0

- Explore Queensland ground heights while panning and zooming in 2D or 3D. Select local survey years, adjust lighting and height, and switch between hillshade, local relief and slope.
- Blend dated aerial photos or an aligned historical sheet over the terrain, compare heights between two surveys, and filter out marks near known roads.
- Lost Tracks highlights possible hillside benches without needing a planned route. These experimental marks are not verified tracks or access information.

### Release notes — 7.37.5

- Drag a route pin across a Vexcel photo edge to place it on the neighbouring photo. The pin fades over uncovered ground; releasing there cancels the move.
- On touchscreens, dragging a pin no longer pans the photograph underneath it.
- QPWS Estate hover and point details now recognise the park name and type returned by the current Queensland service.

### Release notes — 7.37.4

- Vexcel oblique views load overlapping photos and route sections alongside the current photo as you pan. Crossing an aligned edge keeps the ground under the centre of the map in place.
- Fixed a disabled zoom-out button after crossing a join and a lingering loading message.

### Release notes — 7.37.3

- Vexcel prioritises the route near the centre of the map, projects up to four batches at once and shows progress. Edits and return visits reuse exact projections from the last four photos in memory.

### Release notes — 7.37.2

- Vexcel keeps the oblique photo and route together during zooms. Zooming out stops at the photo boundary; choose 2D for a wider view. Panning and zooming no longer count as route edits.
- Oblique routes request ground heights to reduce spikes over trees and roofs. If the service rejects that option, the script falls back to its standard projection.
- Vexcel pauses new overhead tile requests while the oblique photo hides them. Flights, marine traffic and Waze pause background refreshes while the browser tab is hidden.
- Panning keeps downloads already underway for vector tiles that remain on screen, including trails and infrastructure.
- Moving the pointer over the same features now moves the shared details box without rebuilding it. ArcGIS hover lookups pause during map movement and cancel when you leave the map or turn the layer off.

### Release notes — 7.37.1

- Fix: **Vexcel Aerial** signs in again. Vexcel moved its sign-in to a new address; the script now uses it. A login refused by the old address is tried once more.

### Release notes — 7.37.0

- New **Public Toilets** overlay (in Walks, off by default): public toilets across Australia with opening hours, drinking water and accessibility on hover. Tampermonkey will ask to allow `portal.data.nsw.gov.au` (where the National Public Toilet Map is published).

### Release notes — 7.36.0

- New **Unexploded Ordnance (Defence)** overlay (in Reference, off by default): Defence's mapped areas of possible unexploded ordnance and Defence controlled areas, with the site name and Defence's note on hover. Tampermonkey will ask to allow `tiles-indigo.apps.veris.net.au` (the host behind Defence's UXO map).

### Release notes — 7.35.0

- New **Old Railways** overlay (in Reference, off by default): abandoned and disused railway and tramway lines from OpenStreetMap, noting where the old line is now a road or path. Slow to load the first time; kept for a month. Tampermonkey will ask to allow `overpass-api.de`.

### Release notes — 7.34.0

- New overlays, all off by default: **Pipelines** (Australia), **Easements (QLD)**, **Pastoral Districts (QLD)** and **Old Survey Marks (destroyed)**.

### Release notes — 7.33.0

- New **Geology (Australia)** and **Geology (QLD detailed)** overlays (in Environment, off by default): what rock is under the map, with its age in years on hover.

### Release notes — 7.32.1

- Fixed: clicking a runner in the INTVL leaderboard also added a point to the route.

### Release notes — 7.32.0

- **One hover box.** With several overlays on, their hover details now show together in one box (INTVL runner first), instead of separate boxes covering each other.

### Release notes — 7.31.0

- New **Natural Radiation (Australia)** overlay (in Environment, off by default): Geoscience Australia's 2019 map of natural radiation across the continent, with the reading on hover. Tampermonkey will ask to allow `services.ga.gov.au`.
- New **Radiation (Safecast)** overlay (in Environment, off by default): Safecast's crowd-sourced background radiation readings.
- Fixed: the Suburbs overlay did not stack in its place among the other layers (its order value was not a whole number, which browsers ignore).

### Release notes — 7.30.0

- New **Suburbs** overlay (in Property, off by default): every suburb and locality in Australia, outlined and named, from the ABS.

### Release notes — 7.29.0

- New **Postcodes** overlay (in Property, off by default): every postcode area in Australia, outlined and labelled, from the ABS. Tampermonkey will ask to allow `geo.abs.gov.au` when it updates.

### Release notes — 7.28.0

- The POI finder lists **named survey marks** near the route in Queensland, with their surveyed heights. Their chip starts switched off.

### Release notes — 7.27.0

- New **Park Fire History** overlay: planned burns and wildfires on Queensland park and forest land over ten years, coloured by age.
- New **Fire Scars** overlay: satellite-detected burns on all land, this year and last.

### Release notes — 7.26.0

- **INTVL leaderboard:** with INTVL Global Map on, a panel ranks the runners holding the most territory on screen. Click a runner to pin their territory lit; it stays pinned between visits.

### Release notes — 7.25.0

- New **QLD Tracks** overlay (in Walks, off by default): Queensland's fire trails, forestry breaks, 4WD and walking tracks, coloured by use, with private, restricted and closed tracks in red.

### Release notes — 7.24.0

- New **Survey Marks** overlay (in Reference, off by default): Queensland's survey control marks coloured by condition, with height, last visit and a link to each mark's survey report.

### Release notes — 7.23.2

- Fixed: **QLD Globe** imagery stayed blank. The QLD Globe site changed how its page carries the security code the script needs to get an access token, so no token was issued.

### Release notes — 7.23.1

- **AllTrails Trail Map shows trails only.** The parking, toilet and other place pins are gone.
- **Click a trail** for a pop-up with a link that opens AllTrails on that spot. Trails are also easier to hover and click.

### Release notes — 7.23.0

- New **AllTrails Trail Map** overlay (in Walks, off by default): the routes, paths, tracks and trail facilities AllTrails' own map draws, with private and closed paths in red.
- New **AllTrails** button in the right-click / long-press popup: opens AllTrails on the area you are looking at.
- Tampermonkey will ask to allow `www.alltrails.com` and `cloudfront.net` when it updates; the overlay needs both.

### Release notes — 7.22.0

- **INTVL Global Map shows who holds each territory.** INTVL's public map now sends the runner's name, so the hover shows it with their level, city and the run that claimed the territory. Hovering dims everyone else's territory and totals what that runner holds on screen. Anonymous runners stay anonymous.
- Fixed: some territories showed a made-up "recorded" time; the time is now only shown when it agrees with the capture day.

### Release notes — 7.21.0

- New **State Land** overlay: national parks, state forests, reserves, unallocated State land and State leases across Queensland, each in its own colour.
- New **Land Use** overlay: what each piece of Queensland is used for, from the Queensland Land Use Mapping Program.
- Both are in the Property group, off by default, and list what is at a spot on right-click or long-press.

### Release notes — 7.20.0

- **Mining overlays say more.** Historic Mines adds the other commodities recorded, the depth of workings, the year recorded, and how far out the dot may be. Leases show the years they ran and the number they had at the time. Mine Shafts names features that had no type of their own.
- **Mine Shafts draws more**: the mapped extent of underground workings, vents, tailings, remediated openings and the pit and shallow-workings areas.
- New **Old Lease Points** overlay: the ~18,000 older leases with no surveyed outline.
- **Right-click (or long-press) lists everything at a spot** for whichever mining overlays are on. This is the only way to read them on a phone.
- **Historic Map Sheets remembers your alignment.** After you drag a sheet's points into place it is saved in the browser, and the sheet comes back aligned next time. "Reset points" forgets it. **Hide points** leaves the sheet as a plain backdrop so you can draw a route over it.

### Release notes — 7.19.0

- **Build Up Ahead** replaces "Add shown as waypoints". It adds what's shown, and pressing it again after a route edit replaces only the waypoints it added before; yours are never removed. Each build is a single Undo step.
- New **Aussie Bushwalking** overlay: the walks and recorded tracks in view, coloured by difficulty, each linking to its page on aussiebushwalking.com.
- **Update names**: when a route edit or the name setting leaves distance names such as `4.2k Kiosk` out of date, the panel offers to rename them.

### Release notes — 7.18.1

- 3D Mode: switching an overlay on or off no longer blanks the base map and reloads every tile; only the layer you changed loads.
- 3D Mode: if 3D can't start (the 3D library didn't download, or the browser has no WebGL), the 2D map comes back and the button un-presses; pressing it again retries. Before, the map could be left blank and 3D stayed broken until a page reload.
- 3D Mode: hover pop-ups now work for layers switched on after 3D (geocaches, INTVL, flights, vessels, Waze).
- 3D Mode: shapes and the route update in place instead of being rebuilt on every mouse movement over the map, and lines from overlays are no longer drawn twice.
- 3D Mode: switching 3D off while it is loading no longer fills the console with errors.

### Release notes — 7.18.0

- In the POI list, the tick on a row you've added now removes that waypoint again. The planner's Undo brings it back.
- The 3D and POI toolbar buttons show the same hover label as dynamic.watch's own buttons.

### Release notes — 7.17.1

- The 3D and POI buttons in the planner toolbar are now spaced like dynamic.watch's own buttons. They used to sit flush against each other and the distance readout.

### Release notes — 7.17.0

- Removed **Timing & conditions** from the POI panel (start time, pace, finish estimate, daylight and forecast), along with arrival times in the list and the distance-and-time waypoint names. None of it reached the watch except as fixed text in names, and a watch's Virtual Partner can pace you live instead. Waypoint names keep the distance option.
- The script no longer contacts Open-Meteo.

### Release notes — 7.16.0

- POIs along your route now include **course points** for your watch's Up Ahead list: climbs and their tops, creek crossings, and named track and road sections. Car parks and picnic areas are found too.
- Climbs are named like `Climb 171m 3.7k`, giving watches without ClimbPro a climb list in Up Ahead. Each climb's popup shows its average and steepest gradient and the time to the top.
- **Add shown as waypoints** adds only the most useful item where several fall within 100 m (toilets rather than the car park beside them), so they don't crowd Up Ahead.
- Waypoint names shorten common words (Creek → Ck, Road → Rd) when they wouldn't otherwise fit.
- The POI panel gives its list more room, and clicking a list entry opens its popup beside the panel instead of under it.

### Release notes — 7.15.0

- **Timing & conditions** in the POI panel: set a start time and pace to get arrival times for every POI and the finish. Estimates account for climbing using elevation data, and the panel shows stretches in the dark and the forecast along the route at your arrival times.
- The water line shows how long the stretch without water takes, with a rough drinking guide.
- POI waypoint names can include the distance and arrival time, so they reach your watch.
- New userscript-manager menu: change or sign out of your Vexcel login, reset layer and panel preferences, and copy a redacted diagnostics report for bug reports.
- Each new version is now published as a GitHub release.

### Release notes — 7.14.0

- POIs along your route now show the longest stretch without drinking water (and with cafés and shops counted), with a click to highlight it on the map.
- The POI list and pins update by themselves when you edit the route, and keep their scroll position while you add waypoints.
- Installed copies update from `main` through `@updateURL`/`@downloadURL`; tests run on GitHub Actions.

### Release notes — 7.13.0

- New **POIs along your route** button in the planner toolbar: finds water, toilets, food, shops, views, shelter, medical and bike stops near the route, lists them by distance along it, and adds any of them to the plan as named waypoints.

### Release notes — 7.12.0

- Vexcel now prompts for each user's own viewer account (or token) instead of using a bundled account. Existing on-device logins continue to refresh automatically.
- Live overlays discard obsolete responses; ArcGIS and vector-tile overlays recover from failed or oversized queries. Historical scan links are validated.
- Strava uses its working external heatmap CDN; Light Pollution follows the current public tokenized WMS endpoint.
- The local capture CLI accepts address or exact coordinates, supports batch CSV, native house crops, cache resume/pruning, and five-view reports with image downloads. Offline and live tests can be run separately.

The suite exits with the sum of failures so it can drop into any pre-push hook.
