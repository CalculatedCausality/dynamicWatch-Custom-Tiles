// ==UserScript==
// @name         dynamicWatch – Map Layers & Overlays
// @namespace    https://dynamic.watch
// @version      7.42.16
// @description  Multi-source basemaps and overlays for dynamicWatch, including QLD imagery, cadastre, traffic, geocaches, heatmaps, infrastructure, POIs along your route, and 3D terrain.
// @author       Matthew Aucott
// @homepageURL  https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles
// @supportURL   https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/issues
// @updateURL    https://raw.githubusercontent.com/CalculatedCausality/dynamicWatch-Custom-Tiles/main/dynamicwatch-custom-tiles.meta.js
// @downloadURL  https://raw.githubusercontent.com/CalculatedCausality/dynamicWatch-Custom-Tiles/main/dynamicwatch-custom-tiles.user.js
// @match        https://dynamic.watch/plan*
// @match        https://embed.waze.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      qldglobe.information.qld.gov.au
// @connect      spatial-img.information.qld.gov.au
// @connect      spatial-gis.information.qld.gov.au
// @connect      apps.information.qld.gov.au
// @connect      maps.six.nsw.gov.au
// @connect      portal.spatial.nsw.gov.au
// @connect      plan-gis.mapshare.vic.gov.au
// @connect      services.thelist.tas.gov.au
// @connect      lsa4.geohub.sa.gov.au
// @connect      services1.arcgis.com
// @connect      gis.environment.gov.au
// @connect      geopublic.scc.qld.gov.au
// @connect      developmenti.sunshinecoast.qld.gov.au
// @connect      publicdocs.scc.qld.gov.au
// @connect      api.vexcelgroup.com
// @connect      admin.vexcelgroup.com
// @connect      connecttile.garmin.com
// @connect      strava.com
// @connect      heatmap-external-a.strava.com
// @connect      cdn.apple-mapkit.com
// @connect      duckduckgo.com
// @connect      tiles.stadiamaps.com
// @connect      s3-us-west-2.amazonaws.com
// @connect      wayback.maptiles.arcgis.com
// @connect      opensky-network.org
// @connect      www.marinetraffic.com
// @connect      www.waze.com
// @connect      openinframap.org
// @connect      spatial.infrastructure.gov.au
// @connect      tiles.openseamap.org
// @connect      www.lightpollutionmap.info
// @connect      tiles.openfreemap.org
// @connect      www.onthehouse.com.au
// @connect      d1yalngj9nsyl4.cloudfront.net
// @connect      www.geocaching.com
// @connect      tiles01.geocaching.com
// @connect      tiles02.geocaching.com
// @connect      tiles03.geocaching.com
// @connect      tiles04.geocaching.com
// @connect      www.aussiebushwalking.com
// @connect      www.alltrails.com
// @connect      geo.abs.gov.au
// @connect      services.ga.gov.au
// @connect      overpass-api.de
// @connect      tiles-indigo.apps.veris.net.au
// @connect      portal.data.nsw.gov.au
// @connect      cloudfront.net
// @connect      api.mapbox.com
// @connect      s3.amazonaws.com
// @connect      elevation-tiles-prod.s3.amazonaws.com
// @run-at       document-start
// ==/UserScript==
(() => {
  // src/config.js
  var CFG = {
    LAYER_QLD: "QLD Globe",
    LAYER_GOOGLE: "Google Hybrid",
    LAYER_APPLE: "Apple Maps",
    LAYER_STAMEN_TERRAIN: "Stamen Terrain",
    LAYER_WAYBACK: "Esri Wayback",
    WAYBACK_CONFIG_URL: "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json",
    // Apple MapKit raster tile endpoint (ti/tile). The vector endpoint
    // (md/v1/vtile) returns protobuf and won't render in plain Leaflet.
    // style=0 = road map; tint=dark gives the dark colour scheme.
    // accessKey and `v` build number are injected at runtime by
    // AppleTokenManager (acquired via DuckDuckGo's bootstrap flow).
    APPLE_TILE_BASE: "https://cdn.apple-mapkit.com/ti/tile?x={x}&y={y}&z={z}&style=0&size=1&scale=2&lang=en&poi=1&labels=1&tint=dark&emphasis=standard",
    APPLE_DDG_TOKEN_URL: "https://duckduckgo.com/local.js?get_mk_token=1",
    APPLE_BOOTSTRAP_URL: "https://cdn.apple-mapkit.com/ma/bootstrap?apiVersion=2&mkjsVersion=5.79.95&poi=1",
    APPLE_DDG_ORIGIN: "https://duckduckgo.com",
    APPLE_TOKEN_TTL: 30 * 60 * 1e3,
    APPLE_DEFAULT_V: "2605231",
    // Stadia Maps (Stamen Toner host) allows keyless tile requests from
    // localhost. We proxy tiles through GM_xmlhttpRequest with spoofed
    // Origin/Referer headers — browser CORS blocks setting these from
    // regular XHR, but the userscript-manager API bypasses that.
    STADIA_SPOOF_ORIGIN: "http://localhost",
    LAYER_LABELS: "QLD Labels",
    LAYER_ROADS: "QLD Roads",
    // Vexcel high-res aerial (ANZ program, "urban" ortho mosaic) via
    // their WMTS. Needs a user-supplied viewer login or JWT (~daily);
    // both can be entered via prompt and stored in GM. Imagery requests
    // use GM fetches with the viewer Origin, including in 2D and 3D.
    LAYER_VEXCEL: "Vexcel Aerial",
    VEXCEL_API_BASE: "https://api.vexcelgroup.com",
    VEXCEL_WMTS_BASE: "https://api.vexcelgroup.com/v2/ortho/wmts",
    VEXCEL_TOKEN_KEY: "dw_vexcel_token",
    VEXCEL_VIEWER_URL: "https://anz-viewer.vexcelgroup.com",
    // Auto-login with user-provided credentials: the viewer mints its
    // ~24 h JWT via
    // POST admin.vexcelgroup.com/api/auth/signin {username,password}
    // → the user record with its token (at the top level, or under data).
    // Vexcel moved sign-in there by Dec 2026; /api/auth/authenticate now
    // takes a key in the query instead. Credentials live in GM storage on the
    // user's own machine (same trust model as the token); none are
    // embedded in the current source. The daily token refreshes silently;
    // rejected credentials remain stored but are not retried automatically.
    VEXCEL_ADMIN_BASE: "https://admin.vexcelgroup.com",
    VEXCEL_USER_KEY: "dw_vexcel_user",
    VEXCEL_PASS_KEY: "dw_vexcel_pass",
    // v2: rejections recorded against the old sign-in address are ignored.
    VEXCEL_REJECTED_KEY: "dw_vexcel_creds_rejected_v2",
    VEXCEL_APP_KEY: "anz",
    VEXCEL_APP_HDR: "viewer-app",
    // The viewer's proper tile credential is the `session` minted by
    // POST admin.vexcelgroup.com/api/viewer/configuration/init, gated by a
    // hash = sha256(`${APP_NAME}_${timestamp}`) (no secret salt). Accounts
    // that don't issue a session (session:null) fall back to the JWT.
    VEXCEL_SESSION_KEY: "dw_vexcel_session",
    VEXCEL_INIT_URL: "https://admin.vexcelgroup.com/api/viewer/configuration/init",
    VEXCEL_APP_NAME: "viewer",
    // The imagery services (and configuration/init's session mint) gate on
    // an Origin of the ANZ viewer — verified: Origin present → 200 / real
    // session; absent → 401 / session:null. <img> tiles can't send a
    // spoofed Origin, so the basemap GM-fetches + blob-bridges like Stamen.
    VEXCEL_SPOOF_ORIGIN: "https://anz-viewer.vexcelgroup.com",
    // Esri's reference overlays — the label/road tile pair designed to
    // sit on World Imagery. Auto-synced onto the Wayback base the same
    // way QLD Labels/Roads pair with the QLD bases. Keyless XYZ.
    LAYER_ESRI_REF: "Esri Labels & Roads",
    ESRI_PLACES_TILE: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
    ESRI_TRANSPORT_TILE: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
    LAYER_STRAVA: "Strava Heatmap",
    LAYER_GARMIN: "Garmin Heatmap",
    QLD_ORIGIN: "https://qldglobe.information.qld.gov.au",
    QLD_TOKEN_EP: "https://qldglobe.information.qld.gov.au/api/qldglobe/public/token",
    QLD_SERVICE: "https://spatial-img.information.qld.gov.au/arcgis/rest/services/Basemaps/LatestStateProgram_QGovSISPUsers/ImageServer",
    QLD_TILE_TPL: "https://spatial-img.information.qld.gov.au/arcgis/rest/services/Basemaps/LatestStateProgram_QGovSISPUsers/ImageServer/tile/{z}/{y}/{x}",
    QLD_LABELS_TILE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldImageryLabel/MapServer/tile/{z}/{y}/{x}",
    QLD_ROADS_EXPORT: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Transportation/RoadsAndTracks/MapServer/export",
    MAPTYPE_COOKIE: "leafletgl_maptype",
    ARCHIVE_KEY: "dw_archived_layers",
    REFRESH_MARGIN: 5 * 60 * 1e3,
    DEFAULT_TTL: 60 * 60 * 1e3,
    RETRY_DELAY: 2 * 60 * 1e3,
    RETRY_MAX_DELAY: 30 * 60 * 1e3,
    LAYER_HIST: "QLD Historical",
    QLD_HIST_SERVICE: "https://spatial-img.information.qld.gov.au/arcgis/rest/services/TimeSeries/AerialOrtho_AllUsers/ImageServer",
    QLD_HIST_PHOTOS_SERVICE: "https://spatial-img.information.qld.gov.au/arcgis/rest/services/QImagery/HistoricalAerialPhoto_AllUsers/ImageServer",
    LAYER_WATER: "Water Infrastructure",
    LAYER_FLIGHTS: "Live Flights",
    LAYER_MARINE: "Marine Vessels",
    LAYER_WAZE: "Waze Traffic",
    LAYER_MOBILE: "Mobile Coverage",
    LAYER_SEAMARKS: "OpenSeaMap",
    LAYER_SAFECAST: "Radiation (Safecast)",
    LAYER_GA_RADIATION: "Natural Radiation (Australia)",
    LAYER_GEOLOGY_AU: "Geology (Australia)",
    LAYER_PIPELINES: "Pipelines",
    LAYER_EASEMENTS: "Easements (QLD)",
    LAYER_PASTORAL: "Pastoral Districts (QLD)",
    LAYER_OLD_MARKS: "Old Survey Marks (destroyed)",
    LAYER_OLD_RAIL: "Old Railways",
    LAYER_UXO: "Unexploded Ordnance (Defence)",
    LAYER_TOILETS: "Public Toilets",
    TOILETS_SERVICE: "https://portal.data.nsw.gov.au/arcgis/rest/services/Hosted/National_Public_Toilet_Map/FeatureServer/0",
    TOILETS_MIN_ZOOM: 11,
    // The PMTiles file behind Defence's UXO Mapping Application.
    UXO_PMTILES: "https://tiles-indigo.apps.veris.net.au/uxo/uxo-area.pmtiles",
    UXO_MIN_ZOOM: 11,
    OVERPASS_URL: "https://overpass-api.de/api/interpreter",
    OLD_RAIL_MIN_ZOOM: 11,
    OLD_RAIL_CACHE_KEY: "dw_old_rail_cache",
    GA_PIPELINES_SERVICE: "https://services.ga.gov.au/gis/rest/services/Oil_Gas_Pipelines/MapServer",
    QLD_PASTORAL_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Biota/PastoralDistricts/MapServer",
    LAYER_GEOLOGY_QLD: "Geology (QLD detailed)",
    GA_GEOLOGY_SERVICE: "https://services.ga.gov.au/gis/rest/services/GA_Surface_Geology/MapServer",
    QLD_GEOLOGY_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/GeologyDetailed/MapServer",
    // Geoscience Australia National Geophysical Grids WMS (CORS-open).
    GA_GEOPHYS_WMS: "https://services.ga.gov.au/gis/geophysical-grids/ows",
    SAFECAST_TILES: "https://s3-ap-northeast-1.amazonaws.com/te512jp.safecast.org/{z}/{x}/{y}.png",
    LAYER_INFRA: "Power Infrastructure",
    LAYER_TELECOM: "Telecoms",
    LAYER_LIGHTPOL: "Light Pollution",
    LAYER_CADASTRE: "Australia Cadastre",
    LAYER_QPWS: "QPWS Estate",
    LAYER_RELIEF: "QLD Relief",
    LAYER_LIDAR: "QLD LiDAR",
    LAYER_NATIONAL_PARKS: "National Parks",
    LAYER_HIST_MINES: "Historic Mines",
    LAYER_MINE_SHAFTS: "Mine Shafts",
    LAYER_MINE_LEASES: "Historic Mining Leases",
    LAYER_LEASE_POINTS: "Old Lease Points",
    LAYER_HIST_MAPS: "Historic Map Sheets",
    LAYER_LAND_USE: "Land Use",
    LAYER_STATE_LAND: "State Land",
    LAYER_SURVEY_MARKS: "Survey Marks",
    LAYER_QLD_TRACKS: "QLD Tracks",
    LAYER_PARK_FIRES: "Park Fire History",
    LAYER_FIRE_SCARS: "Fire Scars",
    LAYER_POSTCODES: "Postcodes",
    LAYER_SUBURBS: "Suburbs",
    LAYER_TOPO: "QLD Topo",
    LAYER_INTVL_GLOBAL: "INTVL Global Map",
    LAYER_GEOCACHING: "Geocaches",
    LAYER_ABW: "Aussie Bushwalking",
    LAYER_ALLTRAILS: "AllTrails Trail Map",
    // Single layer-panel entry; which Development.i sublayers show
    // (dev/building/plumbing × current/decided) is picked in the on-map
    // submenu that appears while the overlay is active. Selection is
    // persisted under SCC_APPS_STATE_KEY.
    LAYER_SCC_APPS: "SCC Applications",
    SCC_APPS_STATE_KEY: "dw_scc_apps_filters",
    MODE_3D_STATE_KEY: "dw_mode_3d_on",
    OVERLAY_STATE_KEY: "dw_active_overlays",
    // Mapbox GL JS — loaded dynamically when 3D Mode is first toggled
    // on, not at script init. The borrowed token only satisfies the
    // library's init check; all our tile sources are keyless. Tiles
    // are AWS-hosted Mapzen Terrarium DEM (free, no auth, world
    // coverage to z14) decoded via Mapbox GL's built-in `terrarium`
    // encoding. Mapbox telemetry is silenced after script load.
    MAPBOX_GL_VERSION: "3.7.0",
    // No embedded Mapbox token — dynamic.watch already serves its own
    // public pk.eyJ... in the page payload (mapOptions.k[0] for /me,
    // route-thumbnail URLs everywhere); pickMapboxToken() scrapes it.
    // Geocaching.com's PUBLIC tile-based map API — same endpoints the
    // pre-2018 geocaching.com world map browsed with. No login, no
    // session cookie, no API key. `map.info` returns a UTFGrid where
    // each non-empty cell encodes a cache's code + name; `map.details
    // ?i=GC<code>` returns difficulty/terrain/container/type/owner.
    // Server filters to active + available caches only. Subdomain
    // rotation across tiles01..tiles04 distributes load across edges.
    GEOCACHING_PUBLIC_INFO: "https://tiles{s}.geocaching.com/map.info?x={x}&y={y}&z={z}",
    // The PNG tile is the legacy map's VISUAL render. We don't draw it
    // (custom markers instead), but requesting it triggers the server
    // to generate the tile, which is what populates the map.info
    // UTFGrid. Cold tiles (never recently rendered) return HTTP 204 on
    // map.info until a map.png request warms them. The warming is
    // shared across the tiles01..04 edges and persists server-side, so
    // we only pay it once per tile per cache-eviction cycle. Verified
    // empirically: map.png works with any Referer; map.info needs the
    // geocaching.com Referer; HEAD does NOT warm (must be a full GET).
    GEOCACHING_PUBLIC_PNG: "https://tiles{s}.geocaching.com/map.png?x={x}&y={y}&z={z}",
    GEOCACHING_PUBLIC_DETAILS: "https://tiles01.geocaching.com/map.details?i=",
    GEOCACHING_TILE_SUBDOMAINS: ["01", "02", "03", "04"],
    // INTVL global Mapbox Vector Tile (MVT) CDN. Each tile is a PBF
    // containing a 'territories' layer of POLYGON features with
    // properties: runId, activityId, colour, currentArea, startTime.
    // The path `/single-player/run/{z}/{x}/{y}.pbf` is the PUBLIC
    // "every runner claims their own territory" mode — the same data
    // the INTVL app shows on its main map. (The other mode at this
    // CDN is `/clubs-mode/run/...` — only for club members.)
    //
    // Native max zoom is 11. Empirically verified by probing 2x2
    // quads at each zoom: z=8..11 each return 4 distinct files per
    // quad, z=12+ return 4 identical files (server-side overzoom of
    // the z=11 parent with no scaling). If we let Leaflet request z
    // > 11 directly, the lambda returns the parent's z=11 content
    // verbatim — so the same 4096-extent polygons render in 4
    // different z=12 canvases each positioned at a different
    // geographic location, which looks like the polygons are 1/4 the
    // size they should be and produces hard seams at every z=12
    // tile boundary. Capping maxNativeZoom at 11 makes Leaflet
    // fetch one z=11 tile and CSS-scale 2x for z=12 viewing,
    // rendering each polygon once at its true location.
    INTVL_TILES_BASE: "https://d1yalngj9nsyl4.cloudfront.net/single-player/run",
    INTVL_TILES_MAX_NATIVE_Z: 11,
    // The runner pinned in the INTVL leaderboard (their userHash).
    INTVL_PIN_KEY: "dw_intvl_pinned",
    // `startTime` in the territories layer is an integer DAY count, but
    // NOT days since the Unix epoch — it counts days since a custom app
    // epoch ~1977-09-03, i.e. it runs 2802 days behind the Unix day
    // number. Pinned from ground truth: a territory captured 2026-05-31
    // carries startTime 17802 (20604 − 2802). Decoding it as days since
    // 1970 (the original guess) rendered every hover date ~7.67 years
    // early (that capture showed as 2018-09-28). Verified against the
    // cuid creation timestamps embedded in activityId: the offset stays
    // in a tight ±a-few-days band across the whole data range, so the
    // unit is days (slope 1) and only the epoch was wrong. Add this back
    // before treating startTime as a Unix day number.
    INTVL_START_TIME_EPOCH_OFFSET_DAYS: 2802,
    // QLD Topo and Relief tile caches — public, no token required.
    QLD_TOPO_TILE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldMap_Topo/MapServer/tile/{z}/{y}/{x}",
    QLD_RELIEF_TILE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldMap_Relief/MapServer/tile/{z}/{y}/{x}",
    // Minimum zoom for QPWS hover-identify (below this, polygons too small).
    QLD_QPWS_HOVER_MIN_ZOOM: 11,
    OIM_WATER_TILES: "https://openinframap.org/map/water",
    // QLD Digital Cadastral Database via Planning Cadastre MapServer.
    // Layer 1 is the parent "Land Parcels" group — service handles
    // scale-dependent sub-layer selection (full parcels close-in,
    // generalised >10ha groupings further out).
    QLD_CADASTRE_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandParcelPropertyFramework/MapServer",
    QLD_CADASTRE_LAYER_ID: 1,
    // Identify against this specific sublayer (Base Parcels Only) — gives
    // real lot/plan/tenure attributes rather than road-segment metadata.
    QLD_CADASTRE_IDENTIFY_LAYER: 8,
    // National fallback overlay (Geoscape-derived, via DCCEEW). Covers
    // every jurisdiction but only renders parcels at ~1:5000 (zoom >=17)
    // and carries no lot/plan or street address — so it's used to fill
    // WA/ACT/NT tiles where the per-state /export services can't. Rich
    // lot/plan+address come from each state's identify service instead
    // (see src/providers/cadastre-au.js). CORS-open; attribute Geoscape.
    NATIONAL_CADASTRE_SERVICE: "https://gis.environment.gov.au/gispub/rest/services/national_basemap_v2/national_base_map_V2/MapServer",
    NATIONAL_CADASTRE_LAYER: 12,
    // Parcels are meaningless zoomed right out — don't draw/identify above this.
    CADASTRE_MIN_ZOOM: 13,
    // OnTheHouse (Cotality) base URL — used by fetchOthSales for the
    // optional "Sales" lookup on the cadastre tooltip.
    OTH_BASE: "https://www.onthehouse.com.au",
    // Sunshine Coast Council development/building/plumbing applications
    // (the data behind Development.i). Point sublayers, queried as
    // GeoJSON per viewport rather than rendered via /export — the
    // server-side icons carry no attributes, the vector features do.
    //   0/1 = Development apps (in progress / decided)
    //   2/3 = Building apps    (in progress / decided)
    //   4/5 = Plumbing apps    (in progress / decided)
    SCC_APPS_SERVICE: "https://geopublic.scc.qld.gov.au/arcgis/rest/services/PlanningCadastre/Applications_SCRC/MapServer",
    // Development.i site — FilterDirect renders the map-search page and
    // applies the querystring `filters` client-side (DANumber= /
    // BANumber= / PlumbNumber= inside the encoded value).
    SCC_DEVI_BASE: "https://developmenti.sunshinecoast.qld.gov.au",
    // SCC public document repository (HPE Content Manager WebDrawer) —
    // the actual lodged application documents (forms, plans, reports,
    // decision notices). Anonymous JSON search by application number;
    // Record/{uri}/file/document serves the file directly.
    SCC_DOCS_BASE: "https://publicdocs.scc.qld.gov.au",
    // "Make a submission" landing page linked from notifying apps.
    SCC_SUBMISSION_URL: "https://haveyoursay.sunshinecoast.qld.gov.au/submissions-and-comments-development-applications",
    // QPWS estate: protected-area polygons + tracks/trails of all kinds.
    // Layer IDs in the source service:
    //   10 = Protected areas and forests   5 = Walking track
    //    6 = Great walk                    7 = Horse trail
    //    8 = Mountain bike trail           9 = Trail bike trail
    // Rendered server-side so we inherit official QPWS symbology.
    QLD_QPWS_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/ParksTerrestrialProtectedAreas/MapServer",
    QLD_QPWS_LAYER_IDS: "10,5,6,7,8,9",
    // GSQ MiningResources (GeoResGlobe). Public, CORS-open, token-free —
    // same host as the cadastre, so already in @connect. Layer 16 =
    // "Historical workings" (~15k named old mine sites), 102 = "Historical
    // coal workings". Point features with commodity/status/size attributes.
    QLD_MINING_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/MiningResources/MapServer",
    QLD_MINING_LAYER_IDS: "16,102",
    QLD_MINING_HOVER_MIN_ZOOM: 10,
    // GSQ Abandoned Mine Lands — the shaft-precise dataset. Note the
    // public service is plain "AbandonedMines"; the "_GeoResGlobePublic"
    // sibling is token-gated (499). Layer 45 = "Mine openings" (~10.4k
    // shafts/adits with feature_type "Vertical shaft" + remediation
    // status), 75 = "Shallow working (point)", 65 = "Pit (point)".
    QLD_SHAFTS_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/GeoscientificInformation/AbandonedMines/MapServer",
    // Also drawn: the mapped extent of underground workings (62 outline,
    // 63 points, ~8.3k), vents (44), remediated openings (60), mineral
    // material (70, 95), and the pit (85), tailings (90), shallow-workings
    // (105) and mine-openings (110) areas.
    QLD_SHAFTS_LAYER_IDS: "45,75,65,44,70,63,60,62,85,90,95,105,110",
    QLD_SHAFTS_HOVER_MIN_ZOOM: 11,
    // Historic mining title footprints (MinesPermitsHistoric). Catches
    // small/old sites the shaft inventory misses — an old lease boundary
    // says "mining happened here". Layer 170 = Historical ML extent
    // (mining leases), 155 = Historical MC extent (mining claims), 135 =
    // Historical MDL extent (mineral development licences). Polygons.
    QLD_LEASES_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Economy/MinesPermitsHistoric/MapServer",
    QLD_LEASES_LAYER_IDS: "170,155,135",
    // 195 = Historical ML granted and 210 = Historical MFS granted: points
    // for ~18k older leases with no surveyed outline (927 around Gympie,
    // where only 6 outlines exist). The server labels every point, which
    // swamps a goldfield, so they are their own overlay.
    QLD_LEASE_POINTS_LAYER_IDS: "195,210",
    QLD_LEASE_POINTS_MIN_ZOOM: 13,
    QLD_LEASES_HOVER_MIN_ZOOM: 11,
    // Queensland Land Use Mapping Program: the latest land use of every
    // polygon in the state (mapped 2011–2017 depending on region), layer 0.
    QLD_LAND_USE_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandUse/MapServer",
    QLD_LAND_USE_HOVER_MIN_ZOOM: 11,
    // State-owned land = the cadastre's Tenure layer (13), filtered to the
    // State's tenures. The server only draws it below 1:500,000.
    QLD_STATE_LAND_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandParcelPropertyFramework/MapServer",
    QLD_STATE_LAND_LAYER_ID: 13,
    QLD_STATE_LAND_MIN_ZOOM: 11,
    // Survey control marks (plaques, pickets, trig stations). The server
    // draws them below 1:144,400, i.e. from zoom 13.
    QLD_SURVEY_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Location/SurveyControl/MapServer",
    QLD_SURVEY_MIN_ZOOM: 13,
    // Tracks and walkways from the state road network (layer 10).
    QLD_TRACKS_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Transportation/RoadsAndTracks/MapServer",
    QLD_TRACKS_LAYER_ID: 10,
    QLD_TRACKS_MIN_ZOOM: 12,
    // Fire: QPWS planned burns and wildfires; statewide satellite fire scars.
    QLD_PARK_FIRE_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/ParksFireHistory/MapServer",
    QLD_FIRE_SCAR_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Environment/FireScarMapping/MapServer",
    QLD_FIRE_HOVER_MIN_ZOOM: 11,
    // ABS 2021 Postal Areas, all of Australia (CORS-open, no key).
    ABS_POA_SERVICE: "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/POA/MapServer",
    ABS_POA_MIN_ZOOM: 9,
    ABS_SAL_SERVICE: "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/SAL/MapServer",
    ABS_SAL_MIN_ZOOM: 11,
    // Historical printed map sheets index (parish/town/topographic/
    // exploration/… scans, 1860s-2012). Footprint overlay + click lists
    // the sheets covering a point, each with a scan link; a scan can be
    // superimposed and rubber-sheeted onto the live map. All ~50 series.
    QLD_HIST_MAPS_SERVICE: "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Imagery/HistoricalPrintedMapExtents/MapServer",
    QLD_HIST_MAPS_LAYER_IDS: "100,101,102,103,104,105,106,107,108,200,201,202,300,301,302,303,304,400,401,402,500,501,502,503,504,505,506,507,508,600,601,602,603,604,605,700,701,702,703,704,705,800,801,802,803,804,900,901,902,903,904,905,906",
    QLD_HIST_MAPS_MIN_ZOOM: 9,
    // OpenInfraMap public power vector-tile pyramid (MVT/pbf). Global,
    // CDN-served, derived from OSM — far more reliable than hitting raw
    // Overpass. Layers per tile: power_line, power_substation(_point),
    // power_plant(_point), power_generator(_area), power_tower. Voltages
    // are in kV and generator/plant output in MW (converted on read).
    OIM_POWER_TILES: "https://openinframap.org/map/power",
    OIM_TELECOM_TILES: "https://openinframap.org/map/telecoms",
    OIM_MAX_NATIVE_Z: 16,
    // External basemap / overlay tile URLs centralised so endpoint
    // changes happen in one place.
    GOOGLE_HYBRID_TILE: "https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}",
    // Strava's logged-out map currently serves 512px tiles through URL z11.
    // (content-a.strava.com/anon returned CloudFront 502s from Sept 2026.)
    STRAVA_HEATMAP_TILE: "https://heatmap-external-a.strava.com/tiles/all/blue/{z}/{x}/{y}.png",
    STRAVA_HEATMAP_MAX_NATIVE_Z: 11,
    OPENSEAMAP_TILE: "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png",
    ACCC_MOBILE_COVERAGE_SERVICE: "https://spatial.infrastructure.gov.au/server/rest/services/ACCC_Mobile_Sites_and_Coverages/MapServer",
    // lightpollutionmap.info public tokenized WMS proxy (GeoServer direct is 403).
    // LAYERS=PostGIS:SB_2025 = sky brightness, latest published edition.
    // STYLES=WA = "World Atlas" colour ramp matching the official site.
    LIGHTPOL_WMS_BASE: "https://www.lightpollutionmap.info/tiles/wms",
    LIGHTPOL_WMS_LAYER: "PostGIS:SB_2025",
    LIGHTPOL_WMS_STYLE: "WA",
    // "POIs along route" reads OpenFreeMap's keyless OpenMapTiles vector
    // tiles. The TileJSON names the current planet build; z14 carries every
    // POI. The tile cap bounds one search (~300 km of route at 100 m).
    OPENFREEMAP_TILEJSON: "https://tiles.openfreemap.org/planet",
    ROUTE_POI_TILE_ZOOM: 14,
    ROUTE_POI_MAX_TILES: 400,
    // Aussie Bushwalking's walk map tiles (MVT, keyless): the walks in view.
    ABW_ORIGIN: "https://www.aussiebushwalking.com",
    ABW_TILES: "https://www.aussiebushwalking.com/tiles/abw",
    ABW_MIN_ZOOM: 10,
    // AllTrails' own map tiles, hosted on Mapbox. The page is where the
    // public Mapbox token they need is looked up; it is never stored here.
    ALLTRAILS_PAGE: "https://www.alltrails.com/explore",
    ALLTRAILS_TILES: "https://api.mapbox.com/v4/alltrails.at_ways_production",
    ALLTRAILS_MIN_ZOOM: 10,
    ALLTRAILS_MAX_NATIVE_Z: 14,
    ALLTRAILS_TOKEN_KEY: "dw_alltrails_token",
    ABW_MAX_NATIVE_Z: 15,
    ROUTE_POI_PREFS_KEY: "dw_route_poi_prefs",
    // Which waypoints the script itself added, per saved route.
    ROUTE_POI_ADDED_KEY: "dw_route_poi_added",
    // Historic map sheets: the control points the user dragged, per scan.
    HIST_MAP_ALIGN_KEY: "dw_histmap_align",
    // Route elevation profile (climbs): AWS Terrain Tiles, Terrarium PNG, keyless.
    ROUTE_ELEVATION_TILE: "https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png",
    ROUTE_ELEVATION_ZOOM: 12,
    ROUTE_ELEVATION_MAX_TILES: 80
  };
  var BLANK_TILE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  var DW_LAYER_GROUPS = [
    {
      header: "Global",
      names: [
        CFG.LAYER_GOOGLE,
        CFG.LAYER_APPLE,
        CFG.LAYER_STAMEN_TERRAIN,
        CFG.LAYER_WAYBACK,
        CFG.LAYER_VEXCEL
      ]
    },
    {
      header: "Queensland",
      names: [CFG.LAYER_QLD, CFG.LAYER_HIST, CFG.LAYER_TOPO],
      shortLabels: {
        [CFG.LAYER_QLD]: "Current Imagery",
        [CFG.LAYER_HIST]: "Historical",
        [CFG.LAYER_TOPO]: "Topographic"
      }
    }
  ];
  var DW_OVERLAY_GROUPS = [
    {
      header: "Property",
      names: [
        CFG.LAYER_CADASTRE,
        CFG.LAYER_POSTCODES,
        CFG.LAYER_SUBURBS,
        CFG.LAYER_EASEMENTS,
        CFG.LAYER_PASTORAL,
        CFG.LAYER_STATE_LAND,
        CFG.LAYER_LAND_USE,
        CFG.LAYER_SCC_APPS,
        CFG.LAYER_QPWS,
        CFG.LAYER_RELIEF,
        CFG.LAYER_LIDAR
      ]
    },
    {
      header: "Infrastructure",
      names: [CFG.LAYER_INFRA, CFG.LAYER_PIPELINES, CFG.LAYER_TELECOM, CFG.LAYER_WATER, CFG.LAYER_MOBILE]
    },
    {
      header: "Environment",
      names: [CFG.LAYER_NATIONAL_PARKS, CFG.LAYER_PARK_FIRES, CFG.LAYER_FIRE_SCARS, CFG.LAYER_GA_RADIATION, CFG.LAYER_GEOLOGY_AU, CFG.LAYER_GEOLOGY_QLD, CFG.LAYER_SAFECAST, CFG.LAYER_LIGHTPOL, CFG.LAYER_SEAMARKS]
    },
    {
      header: "Walks",
      names: [CFG.LAYER_ABW, CFG.LAYER_ALLTRAILS, CFG.LAYER_QLD_TRACKS, CFG.LAYER_TOILETS]
    },
    {
      header: "Mining",
      names: [CFG.LAYER_MINE_SHAFTS, CFG.LAYER_HIST_MINES, CFG.LAYER_MINE_LEASES, CFG.LAYER_LEASE_POINTS]
    },
    {
      header: "Reference",
      names: [CFG.LAYER_HIST_MAPS, CFG.LAYER_UXO, CFG.LAYER_OLD_RAIL, CFG.LAYER_SURVEY_MARKS, CFG.LAYER_OLD_MARKS]
    },
    {
      header: "Live data",
      names: [
        CFG.LAYER_FLIGHTS,
        CFG.LAYER_MARINE,
        CFG.LAYER_WAZE,
        CFG.LAYER_INTVL_GLOBAL,
        CFG.LAYER_GEOCACHING
      ]
    },
    {
      header: "Heatmaps",
      names: [CFG.LAYER_STRAVA, CFG.LAYER_GARMIN]
    }
  ];

  // src/ui/hover-stack.js
  var stacks = /* @__PURE__ */ new WeakMap();
  function stackFor(map) {
    let s = stacks.get(map);
    if (!s) {
      s = { slots: /* @__PURE__ */ new Set(), latlng: null, tip: null };
      stacks.set(map, s);
    }
    return s;
  }
  function hoverStackHtml(slots2) {
    return [...slots2].filter((s) => s._html).sort((a, b) => a.order - b.order || a.id - b.id).map((s) => `<div class="dw-hover-part${s.className ? " " + s.className : ""}">${s._html}</div>`).join(`<div class="dw-hover-sep"></div>`);
  }
  function render(map) {
    const s = stackFor(map);
    const html = hoverStackHtml(s.slots);
    if (!html) {
      if (s.tip && s.tip._map) s.tip.remove();
      return;
    }
    if (!s.tip) {
      s.tip = L.tooltip({ sticky: true, opacity: 0.95, className: "dw-qpws-tip dw-hover-stack", direction: "right", offset: [12, 0] });
    }
    s.tip.setLatLng(s.latlng).setContent(html);
    if (!s.tip._map) s.tip.addTo(map);
  }
  var nextId = 0;
  function hoverSlot(opts = {}) {
    const slot = {
      id: ++nextId,
      order: opts.order ?? 50,
      className: opts.className || "",
      _map: null,
      _html: "",
      _latlng: null,
      setLatLng(latlng) {
        this._latlng = latlng;
        if (this._map) {
          const s = stackFor(this._map);
          if (s.latlng !== latlng && s.tip?._map) s.tip.setLatLng(latlng);
          s.latlng = latlng;
        }
        return this;
      },
      setContent(html) {
        if (this._html === (html || "")) return this;
        this._html = html || "";
        if (this._map) render(this._map);
        return this;
      },
      getLatLng() {
        return this._latlng;
      },
      addTo(map) {
        this._map = map;
        const s = stackFor(map);
        s.slots.add(this);
        if (this._latlng) s.latlng = this._latlng;
        render(map);
        return this;
      },
      remove() {
        const map = this._map;
        if (!map) return this;
        this._map = null;
        stackFor(map).slots.delete(this);
        render(map);
        return this;
      }
    };
    return slot;
  }

  // src/utils/http.js
  function gmGet(url, opts, cb) {
    if (typeof opts === "function") {
      cb = opts;
      opts = {};
    }
    opts = opts || {};
    const handle = { aborted: false, _xhr: null };
    const req = GM_xmlhttpRequest({
      method: opts.method || "GET",
      url,
      headers: opts.headers || {},
      data: opts.data,
      responseType: opts.responseType,
      timeout: opts.timeout || 25e3,
      anonymous: opts.anonymous === false ? false : true,
      onload: (r) => {
        if (handle.aborted) return;
        cb(null, r);
      },
      onerror: () => {
        if (handle.aborted) return;
        cb(new Error("network"), null);
      },
      ontimeout: () => {
        if (handle.aborted) return;
        cb(new Error("timeout"), null);
      }
    });
    handle._xhr = req;
    return handle;
  }
  function gmJsonGet(url, opts, cb) {
    if (typeof opts === "function") {
      cb = opts;
      opts = {};
    }
    opts = opts || {};
    const headers = Object.assign(
      { Accept: "application/json" },
      opts.headers || {}
    );
    return gmGet(url, Object.assign({}, opts, { headers }), (err, r) => {
      if (err) {
        cb(err, null, r);
        return;
      }
      if (r.status < 200 || r.status >= 300) {
        cb(new Error("http " + r.status), null, r);
        return;
      }
      try {
        cb(null, JSON.parse(r.responseText), r);
      } catch (e) {
        cb(new Error("parse: " + e.message), null, r);
      }
    });
  }
  function gmCancel(handle) {
    if (!handle || handle.aborted) return;
    handle.aborted = true;
    if (handle._xhr && typeof handle._xhr.abort === "function") {
      try {
        handle._xhr.abort();
      } catch (_) {
      }
    }
  }
  function wireTileAbort(gridLayer) {
    gridLayer.on("tileunload", (e) => {
      const t = e.tile;
      if (!t) return;
      if (t._dwHandle) {
        gmCancel(t._dwHandle);
        t._dwHandle = null;
      }
      if (t._dwHandles) {
        for (const h of t._dwHandles) gmCancel(h);
        t._dwHandles = null;
      }
    });
  }
  var _gmInflight = /* @__PURE__ */ new Map();
  function gmCoalesce(key, fn, cb) {
    const existing = _gmInflight.get(key);
    if (existing) {
      existing.push(cb);
      return;
    }
    const waiters = [cb];
    _gmInflight.set(key, waiters);
    fn((err, value) => {
      _gmInflight.delete(key);
      for (const w of waiters) {
        try {
          w(err, value);
        } catch (e) {
          console.error("[CustomTiles] cb error", e);
        }
      }
    });
  }
  function cachedFetch(key, ttlMs, fetcher, cb) {
    const storageKey = "dw_cache_" + key;
    try {
      const raw = GM_getValue(storageKey, null);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.e === 0 || parsed.e > Date.now())) {
          cb(null, parsed.v);
          return;
        }
      }
    } catch (_) {
    }
    gmCoalesce(storageKey, fetcher, (err, value) => {
      if (!err && value !== void 0) {
        try {
          const expires = ttlMs > 0 ? Date.now() + ttlMs : 0;
          GM_setValue(storageKey, JSON.stringify({ v: value, e: expires }));
        } catch (_) {
        }
      }
      cb(err, value);
    });
  }
  var _CACHE_TTL = {
    CAD_ADDRESS: 30 * 24 * 3600 * 1e3,
    OTH_LOCATIONS: 7 * 24 * 3600 * 1e3,
    OTH_PROPERTY: 6 * 3600 * 1e3,
    OTH_EVENTS: 24 * 3600 * 1e3,
    SCC_DETAIL: 6 * 3600 * 1e3
  };

  // src/layers/hover-identify.js
  function arcgisIdentify(map, latlng, opts, cb) {
    const size = map.getSize();
    const b = map.getBounds();
    const mapExtent = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(",");
    const imageDisplay = `${size.x},${size.y},96`;
    const geometry = encodeURIComponent(JSON.stringify({
      x: latlng.lng,
      y: latlng.lat,
      spatialReference: { wkid: 4326 }
    }));
    const url = `${opts.baseUrl}/identify?geometry=${geometry}&geometryType=esriGeometryPoint&sr=4326&layers=${opts.layers}` + // Limits a sublayer to the features an overlay actually draws.
    (opts.layerDefs ? `&layerDefs=${encodeURIComponent(JSON.stringify(opts.layerDefs))}` : "") + `&tolerance=${opts.tolerance ?? 3}&mapExtent=${mapExtent}&imageDisplay=${imageDisplay}` + // Dates as epoch ms, not text: the text form follows the request's
    // language (11/5 in en-US is 5/11 in en-AU).
    (opts.unformatted ? `&returnUnformattedValues=true` : "") + `&returnGeometry=false&f=json`;
    return gmJsonGet(url, (err, data) => {
      if (err) {
        cb(err, null);
        return;
      }
      cb(null, (data.results || [])[0] || null, data);
    });
  }
  function arcgisEnvelopeQuery(layerUrl, latlng, opts, cb) {
    opts = opts || {};
    const d = opts.halfDeg || 2e-5;
    const geometry = encodeURIComponent(JSON.stringify({
      xmin: latlng.lng - d,
      ymin: latlng.lat - d,
      xmax: latlng.lng + d,
      ymax: latlng.lat + d,
      spatialReference: { wkid: 4326 }
    }));
    const url = `${layerUrl}/query?geometry=${geometry}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=${encodeURIComponent(opts.outFields || "*")}&returnGeometry=false&outSR=4326&f=json`;
    gmJsonGet(url, (err, data) => {
      if (err) {
        cb(err, null);
        return;
      }
      cb(null, (data.features || [])[0]?.attributes || null);
    });
  }
  function makeHoverIdentify(opts) {
    const debounceMs = opts.debounceMs || 200;
    return function install(layer, map) {
      const tooltip = hoverSlot({ className: opts.tipClass, order: opts.hoverOrder });
      let point = null;
      let debounce = null;
      let request = null;
      let moving = false;
      let gen = 0;
      const identify = (latlng) => {
        const myGen = gen;
        request = arcgisIdentify(map, latlng, opts, (err, feat) => {
          if (myGen !== gen) return;
          request = null;
          if (err || !feat) {
            point = null;
            return;
          }
          const attrs = feat.attributes || {};
          tooltip.setLatLng(latlng).setContent(opts.formatTooltip(attrs, feat)).addTo(map);
          if (opts.afterRender) {
            opts.afterRender(attrs, {
              isCurrent: () => myGen === gen && !!tooltip._map,
              setContent: (html) => tooltip.setContent(html)
            });
          }
        });
      };
      const onLeave = () => {
        clearTimeout(debounce);
        gen++;
        gmCancel(request);
        request = null;
        point = null;
        tooltip.remove();
      };
      const onMove = ({ latlng }) => {
        if (moving) return;
        if (!latlng || map.getZoom() < opts.minZoom) {
          onLeave();
          return;
        }
        if (point && point.lat === latlng.lat && point.lng === latlng.lng) return;
        onLeave();
        point = latlng;
        debounce = setTimeout(() => identify(latlng), debounceMs);
      };
      const onMoveStart = () => {
        moving = true;
        onLeave();
      };
      const onMoveEnd = () => {
        moving = false;
      };
      map.on("movestart", onMoveStart);
      map.on("moveend", onMoveEnd);
      map.on("mousemove", onMove);
      map.on("mouseout", onLeave);
      layer._dwHoverOff = () => {
        onLeave();
        map.off("movestart", onMoveStart);
        map.off("moveend", onMoveEnd);
        map.off("mousemove", onMove);
        map.off("mouseout", onLeave);
      };
    };
  }

  // src/bridge/mapbox-tile-bridge.js
  var _dwMbLayers = /* @__PURE__ */ new Map();
  var _dwMbNextId = 1;
  var _dwMbHasProtocol = false;
  function hasDwMbProtocol() {
    return _dwMbHasProtocol;
  }
  function setDwMbHasProtocol(value) {
    _dwMbHasProtocol = !!value;
  }
  function dwRegisterMbLayer(lyr, fetchTile2) {
    const key = "lyr" + _dwMbNextId++;
    _dwMbLayers.set(key, fetchTile2);
    lyr._dwMbKey = key;
    return key;
  }
  function dwUnregisterMbLayer(lyr) {
    if (lyr && lyr._dwMbKey) {
      const prefix = lyr._dwMbKey + "/";
      _dwMbLayers.delete(lyr._dwMbKey);
      lyr._dwMbKey = null;
      for (const id of _dwTileBlobs.keys()) if (id.startsWith(prefix)) _dwTileRetire(id);
      for (const id of _dwTileInflight) if (id.startsWith(prefix)) _dwTileInflight.delete(id);
      for (const id of _dwTileFailed.keys()) if (id.startsWith(prefix)) _dwTileFailed.delete(id);
    }
  }
  function dwMbProtocolHandler(params) {
    const m = (params.url || "").match(/^dw:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)\b/);
    if (!m) return Promise.reject(new Error("dw://: bad url " + params.url));
    const [, key, z, x, y] = m;
    const fetchTile2 = _dwMbLayers.get(key);
    if (!fetchTile2) return Promise.reject(new Error("dw://: no layer " + key));
    return Promise.resolve().then(() => fetchTile2(+z, +x, +y)).then((data) => ({ data }));
  }
  function dwMbFetchAB(url) {
    return fetch(url, { credentials: "omit" }).then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
      return r.arrayBuffer();
    });
  }
  function dwMbGmFetchAB(url, opts) {
    return new Promise((resolve, reject) => {
      gmGet(url, { responseType: "arraybuffer", ...opts || {} }, (err, r) => {
        if (err) return reject(err);
        if (!r || r.status >= 400) return reject(new Error("HTTP " + (r?.status || "?") + " " + url));
        resolve(r.response);
      });
    });
  }
  var DW_TILE_PREFIX = "https://dwtile.local/";
  var DW_TRANSPARENT_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  function dwTileSentinel(key) {
    return `${DW_TILE_PREFIX}${key}/{z}/{x}/{y}.png`;
  }
  function prepareTerrainTiles(source, key) {
    if (!source?.loadTile) return;
    source._dwPrepared = true;
    const load = source.loadTile, remove = source.onRemove;
    const pending = /* @__PURE__ */ new Set();
    source.onRemove = function(...args) {
      for (const controller of pending) controller.abort();
      return remove?.apply(this, args);
    };
    source.loadTile = function(tile, done) {
      const { z, x, y } = tile.tileID.canonical;
      const id = `${key}/${z}/${x}/${y}`;
      if (_dwTileBlobs.has(id)) return load.call(this, tile, done);
      const controller = new AbortController();
      pending.add(controller);
      tile.request = { cancel: () => controller.abort() };
      const fetchTile2 = _dwMbLayers.get(key);
      Promise.resolve().then(() => fetchTile2(z, x, y, controller.signal)).then((bytes) => {
        if (controller.signal.aborted || tile.aborted) return;
        if (!bytes) throw new Error("No terrain here");
        if (!_dwMbLayers.has(key)) throw new Error("Layer removed");
        cacheTileBlob(id, bytes);
        load.call(this, tile, done);
      }).catch((err) => {
        if (controller.signal.aborted || tile.aborted) return;
        tile.state = "errored";
        done(Object.assign(new Error(err.message), { status: 404 }));
      }).finally(() => pending.delete(controller));
    };
  }
  function cacheTileBlob(key, bytes) {
    if (_dwTileBlobs.has(key) || !_dwMbLayers.has(key.split("/")[0])) return;
    _dwTileBlobs.set(key, URL.createObjectURL(new Blob([bytes], { type: "image/png" })));
    _dwTileEvict();
  }
  var _dwTileBlobs = /* @__PURE__ */ new Map();
  var _dwTileInflight = /* @__PURE__ */ new Set();
  var _dwTileFailed = /* @__PURE__ */ new Map();
  var DW_TILE_FAIL_RETRY_MS = 60 * 1e3;
  var DW_TILE_BLOB_MAX = 600;
  function _dwTileFailedRecently(cacheKey) {
    const at = _dwTileFailed.get(cacheKey);
    return at != null && Date.now() - at < DW_TILE_FAIL_RETRY_MS;
  }
  function _dwTileRetire(id) {
    const url = _dwTileBlobs.get(id);
    _dwTileBlobs.delete(id);
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch (_) {
      }
    }, 30 * 1e3);
  }
  function _dwTileEvict() {
    while (_dwTileBlobs.size > DW_TILE_BLOB_MAX) _dwTileRetire(_dwTileBlobs.keys().next().value);
  }

  // src/ui/planner-toolbar.js
  var isGap = (node) => !!node && node.nodeType === 3 && !/\S/.test(node.nodeValue || "");
  function insertPlannerButton(row, btn) {
    btn.classList.add("dw-planner-btn");
    const spaced = Array.from(row.childNodes).some(isGap);
    row.insertBefore(btn, row.querySelector(".distance"));
    if (!spaced) return;
    const gap = () => row.ownerDocument.createTextNode("\n");
    if (btn.previousSibling && !isGap(btn.previousSibling)) row.insertBefore(gap(), btn);
    if (btn.nextSibling && !isGap(btn.nextSibling)) row.insertBefore(gap(), btn.nextSibling);
  }
  function pageWindow() {
    if (typeof unsafeWindow !== "undefined") return unsafeWindow;
    return typeof window !== "undefined" ? window : {};
  }
  var TIP_FLAG = "data-dw-tip";
  function setPlannerButtonLabel(btn, text, win = pageWindow()) {
    btn.setAttribute("aria-label", text);
    if (btn.getAttribute(TIP_FLAG)) {
      btn.setAttribute("data-original-title", text);
      return;
    }
    btn.title = text;
    try {
      const $ = win.jQuery;
      if (win.is_mobile || typeof $ !== "function" || !$.fn || typeof $.fn.tooltip !== "function") return;
      btn.setAttribute("data-toggle", "tooltip");
      btn.setAttribute("data-placement", "top");
      $(btn).tooltip();
      btn.setAttribute(TIP_FLAG, "1");
    } catch (_) {
      btn.title = text;
    }
  }
  function hidePlannerButtonLabel(btn, win = pageWindow()) {
    if (!btn.getAttribute(TIP_FLAG)) return;
    try {
      win.jQuery(btn).tooltip("hide");
    } catch (_) {
    }
  }
  function mountPlannerButton({ id, className, title, iconClass, onClick, onMount }) {
    const tryMount = () => {
      const row = document.querySelector(".leaflet-planner-controls");
      if (!row) return false;
      if (row.querySelector("#" + id)) return true;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-default fixed-width " + className;
      btn.id = id;
      btn.setAttribute("aria-pressed", "false");
      const icon = document.createElement("i");
      icon.className = "fa " + iconClass;
      btn.appendChild(icon);
      insertPlannerButton(row, btn);
      setPlannerButtonLabel(btn, title);
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        hidePlannerButtonLabel(btn);
        onClick(btn, e);
      });
      if (onMount) onMount(btn);
      return true;
    };
    if (tryMount()) return;
    const obs = new MutationObserver(() => {
      if (!tryMount()) return;
      obs.disconnect();
      clearTimeout(timeoutId);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    const timeoutId = setTimeout(() => {
      obs.disconnect();
      if (document.getElementById(id)) return;
      console.warn(`[CustomTiles] "${title}" button not injected after 15s — couldn't find \`.leaflet-planner-controls\`; dynamic.watch may have changed its planner toolbar.`);
    }, 15e3);
  }

  // src/utils/html.js
  function _escHtml(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function esc(strings, ...values) {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) {
      out += _escHtml(values[i]) + strings[i + 1];
    }
    return out;
  }
  function _safeColor(c, fallback) {
    fallback = fallback || "#888";
    if (typeof c !== "string") return fallback;
    const s = c.trim();
    return /^#[0-9a-f]{3,8}$/i.test(s) || /^(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\)$/i.test(s) || /^[a-z]{3,20}$/i.test(s) ? s : fallback;
  }
  function _fmtPrice(n) {
    if (!isFinite(n) || n <= 0) return "";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(n % 1e6 ? 2 : 1) + "M";
    if (n >= 1e3) return "$" + Math.round(n / 1e3) + "k";
    return "$" + n;
  }
  function _fmtDate(s) {
    if (!s) return "";
    const m = /^(\d{4})-(\d{2})/.exec(String(s));
    if (!m) return String(s);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return months[parseInt(m[2], 10) - 1] + " " + m[1];
  }

  // src/runtime/mode-3d-sync.js
  function rasterKey(spec) {
    return spec ? `${spec.url}|${spec.maxzoom}|${spec.displaySize || 256}` : "";
  }
  function planRasterOverlays(existing, specs, force = false) {
    const wanted = /* @__PURE__ */ new Map();
    for (const spec of specs || []) {
      const key = rasterKey(spec);
      if (!wanted.has(key)) wanted.set(key, spec);
    }
    const remove = [], keep = [], add = [];
    for (const [key, entry] of existing || []) {
      if (!force && wanted.has(key)) keep.push({ key, entry, spec: wanted.get(key) });
      else remove.push({ key, entry });
    }
    const kept = new Set(keep.map((k) => k.key));
    for (const [key, spec] of wanted) if (!kept.has(key)) add.push({ key, spec });
    return { remove, keep, add, order: [...wanted.keys()] };
  }
  function layerMoves(want, exists) {
    const present = (want || []).filter((id, i, all) => exists(id) && all.indexOf(id) === i);
    if (!present.length) return [];
    const moves = [[present[present.length - 1], void 0]];
    for (let i = present.length - 2; i >= 0; i--) moves.push([present[i], present[i + 1]]);
    return moves;
  }
  function describeMapError(event) {
    const raw = String(event?.error?.message || event?.message || "unknown error");
    const message = raw.replace(/\?[^\s"')]*/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
    const source = event?.sourceId ? String(event.sourceId) : "";
    return { key: source + "|" + message.slice(0, 80), text: (source ? source + ": " : "") + message };
  }

  // src/utils/intvl.js
  function hexAlpha(hex, a) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const v2 = parseInt(m[1], 16);
    return `rgba(${v2 >> 16 & 255},${v2 >> 8 & 255},${v2 & 255},${a})`;
  }
  function pointInRing(px, py, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = yi > py !== yj > py && px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }
  function intvlActivityTime(activityId) {
    if (typeof activityId !== "string" || activityId.length < 9 || activityId[0] !== "c") return null;
    const ms = parseInt(activityId.slice(1, 9), 36);
    if (!Number.isFinite(ms) || ms < Date.UTC(2018, 0, 1) || ms > Date.now() + 864e5) return null;
    return new Date(ms);
  }
  function intvlTrustedActivityTime(activityId, dayDate) {
    const t = intvlActivityTime(activityId);
    if (!t) return null;
    if (!(dayDate instanceof Date) || isNaN(dayDate)) return t;
    return Math.abs(t.getTime() - dayDate.getTime()) <= 4 * 864e5 ? t : null;
  }
  function intvlAgo(date) {
    if (!(date instanceof Date) || isNaN(date)) return "";
    const days = Math.floor((Date.now() - date.getTime()) / 864e5);
    if (days < 0) return "";
    if (days === 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 30) return days + " days ago";
    const months = Math.floor(days / 30);
    if (months < 12) return months + (months === 1 ? " month" : " months") + " ago";
    const years = Math.floor(days / 365);
    const rem = Math.floor((days - years * 365) / 30);
    return years + "y" + (rem ? " " + rem + "mo" : "") + " ago";
  }
  function intvlArea(m2) {
    const v2 = Number(m2) || 0;
    if (v2 < 1e5) return Math.round(v2).toLocaleString() + " m²";
    const km2 = v2 / 1e6;
    return (km2 < 10 ? km2.toFixed(2) : km2.toFixed(1)) + " km²";
  }
  function intvlOwnerKey(props) {
    const h = props && props.userHash;
    return typeof h === "string" && h ? h : "";
  }
  function intvlRunLine(props) {
    const km = Number(props && props.distance), min = Number(props && props.duration);
    if (!(km > 0) || !(min > 0) || km > 1e3 || min > 6e3) return "";
    const whole = Math.round(min);
    const time = whole >= 60 ? `${Math.floor(whole / 60)} h ${whole % 60} min` : `${whole} min`;
    const paceSec = Math.round(min * 60 / km);
    const pace = paceSec >= 120 && paceSec <= 1800 ? ` · ${Math.floor(paceSec / 60)}:${String(paceSec % 60).padStart(2, "0")} /km` : "";
    return `${km < 10 ? km.toFixed(1) : Math.round(km)} km in ${time}${pace}`;
  }
  function intvlOwnerStats(tiles, ownerKey) {
    const seen = /* @__PURE__ */ new Set();
    let area = 0;
    if (ownerKey) for (const prepared of tiles) for (const layer of prepared) for (const f of layer.features) {
      if (intvlOwnerKey(f.props) !== ownerKey || seen.has(f.props.runId)) continue;
      seen.add(f.props.runId);
      area += Number(f.props.currentArea) || 0;
    }
    return { count: seen.size, area };
  }
  function intvlSharedNames(value) {
    if (typeof value !== "string" || !value) return [];
    let pairs;
    try {
      pairs = JSON.parse(value);
    } catch (_) {
      return [];
    }
    if (!Array.isArray(pairs)) return [];
    return pairs.map((p) => Array.isArray(p) && typeof p[1] === "string" ? p[1].trim() : "").filter(Boolean).slice(0, 5);
  }
  function captureLine(props) {
    const day = Number.isFinite(props.startTime) ? new Date((props.startTime + CFG.INTVL_START_TIME_EPOCH_OFFSET_DAYS) * 864e5) : null;
    const recorded = intvlTrustedActivityTime(props.activityId, day);
    const date = recorded || day;
    if (!date || isNaN(date)) return "Capture date unknown";
    const format = { day: "numeric", month: "short", year: "numeric" };
    const label = recorded ? "Recorded " + date.toLocaleString(void 0, { ...format, hour: "numeric", minute: "2-digit" }) : "Captured " + date.toLocaleDateString(void 0, format);
    const ago = intvlAgo(date);
    return ago ? `${label} <span class="dw-cad-sub">(${ago})</span>` : label;
  }
  function intvlTooltipHtml(props, opts) {
    const p = props || {}, o = opts || {};
    const swatch = `<span style="display:inline-block;width:10px;height:10px;background:${_safeColor(p.colour, "#3b82f6")};border:1px solid #444;vertical-align:middle"></span>`;
    const name = typeof p.username === "string" && p.username.trim() ? p.username.trim() : "";
    const who = name || (p.anonymous ? "Anonymous runner" : "Unnamed runner");
    const level = Number.isFinite(p.level) && p.level > 0 ? `Level ${p.level}` : "";
    const city = typeof p.city === "string" && p.city.trim() ? p.city.trim() : "";
    const lines = [`${swatch} <b>${_escHtml(who)}</b>`];
    const about = [level, city].filter(Boolean).join(" · ");
    if (about) lines.push(`<span class="dw-cad-sub">${_escHtml(about)}</span>`);
    lines.push(`${_escHtml(intvlArea(p.currentArea))} territory`);
    const shared = intvlSharedNames(p.sharedUserHashes);
    if (shared.length) lines.push(`Shared with ${_escHtml(shared.join(", "))}`);
    const run = intvlRunLine(p);
    if (run) lines.push(_escHtml(run));
    lines.push(o.when || captureLine(p));
    const st = o.stats;
    if (st && st.count > 1) {
      lines.push(`<span class="dw-cad-sub">Holds ${st.count} territories on this part of the map, ${_escHtml(intvlArea(st.area))} in all</span>`);
    }
    return lines.join("<br>");
  }
  function intvlLeaderboard(tiles, bounds, limit) {
    const b = bounds || {};
    const seen = /* @__PURE__ */ new Set();
    const byOwner = /* @__PURE__ */ new Map();
    for (const prepared of tiles || []) for (const layer of prepared) for (const f of layer.features) {
      const p = f.props || {};
      if (seen.has(p.runId)) continue;
      if ([p.minLng, p.minLat, p.maxLng, p.maxLat].every(Number.isFinite) && (p.maxLng < b.west || p.minLng > b.east || p.maxLat < b.south || p.minLat > b.north)) continue;
      seen.add(p.runId);
      const key = intvlOwnerKey(p);
      if (!key) continue;
      let o = byOwner.get(key);
      if (!o) {
        const name = typeof p.username === "string" && p.username.trim() ? p.username.trim() : "";
        o = { key, name, anonymous: !name, colour: f.colour || p.colour, count: 0, area: 0, latest: 0 };
        byOwner.set(key, o);
      }
      o.count++;
      o.area += Number(p.currentArea) || 0;
      if (typeof p.startTime === "number" && p.startTime > o.latest) o.latest = p.startTime;
    }
    const rows = [...byOwner.values()].sort((a, b2) => b2.area - a.area || b2.count - a.count || (a.key < b2.key ? -1 : 1));
    rows.forEach((r, i) => {
      const above = rows[i - 1];
      r.rank = above && above.area === r.area && above.count === r.count ? above.rank : i + 1;
    });
    return rows.slice(0, limit || 10);
  }
  function intvlLeaderboardHtml(rows, pinned) {
    const clear = pinned && !rows.some((r) => r.key === pinned) ? `<button type="button" class="dw-intvl-lb-row dw-intvl-lb-row--pinned" data-key="${_escHtml(pinned)}">Clear pinned runner</button>` : "";
    if (!rows.length) return clear + `<div class="dw-intvl-lb-empty">No territories loaded here yet.</div>`;
    return clear + rows.map((r, i) => `<button type="button" class="dw-intvl-lb-row${r.key === pinned ? " dw-intvl-lb-row--pinned" : ""}" aria-pressed="${r.key === pinned}" data-key="${_escHtml(r.key)}" title="${r.key === pinned ? "Unpin" : "Pin this runner's territory"}"><span class="dw-intvl-lb-n">${r.rank || i + 1}</span><span class="dw-intvl-lb-sw" style="background:${_safeColor(r.colour, "#3b82f6")}"></span><span class="dw-intvl-lb-name">${_escHtml(r.name || "Anonymous runner")}</span><span class="dw-intvl-lb-fig">${_escHtml(intvlArea(r.area))} · ${r.count}</span></button>`).join("");
  }

  // src/runtime/mode-3d.js
  var pageWin = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
  function pickMapboxToken() {
    if (pageWin.mapboxgl?.accessToken && /^pk\./.test(pageWin.mapboxgl.accessToken)) {
      return pageWin.mapboxgl.accessToken;
    }
    try {
      const html = document.documentElement.outerHTML;
      const m = html.match(/pk\.eyJ[A-Za-z0-9._-]{30,}/);
      if (m) return m[0];
    } catch (_) {
    }
    return "pk.no-mapbox-tiles-needed";
  }
  function ensureMapboxLoaded() {
    const win = pageWin;
    if (win.mapboxgl) return Promise.resolve(win.mapboxgl);
    if (!ensureMapboxLoaded._p) {
      ensureMapboxLoaded._p = new Promise((resolve, reject) => {
        if (!document.getElementById("dw-mb-css")) {
          const link = document.createElement("link");
          link.id = "dw-mb-css";
          link.rel = "stylesheet";
          link.href = `https://api.mapbox.com/mapbox-gl-js/v${CFG.MAPBOX_GL_VERSION}/mapbox-gl.css`;
          document.head.appendChild(link);
        }
        const script = document.createElement("script");
        script.src = `https://api.mapbox.com/mapbox-gl-js/v${CFG.MAPBOX_GL_VERSION}/mapbox-gl.js`;
        const fail2 = (message) => {
          ensureMapboxLoaded._p = null;
          try {
            script.remove();
          } catch (_) {
          }
          reject(new Error(message));
        };
        script.onload = () => {
          if (win.mapboxgl) {
            try {
              if (win.mapboxgl.config) win.mapboxgl.config.EVENTS_URL = null;
              if (typeof win.mapboxgl.setTelemetryEnabled === "function") win.mapboxgl.setTelemetryEnabled(false);
            } catch (e) {
            }
            try {
              if (typeof win.mapboxgl.addProtocol === "function") {
                const handler = typeof exportFunction === "function" ? exportFunction(dwMbProtocolHandler, win, { allowCrossOriginArguments: true }) : dwMbProtocolHandler;
                win.mapboxgl.addProtocol("dw", handler);
                setDwMbHasProtocol(true);
              } else {
                console.info(
                  "[CustomTiles] mapboxgl.addProtocol unavailable in this build (v" + (win.mapboxgl.version || "?") + " — Mapbox v3 dropped it); Stamen / QLD Historical / Garmin Heatmap render in 3D via the transformRequest blob bridge instead."
                );
              }
            } catch (e) {
              console.warn("[CustomTiles] addProtocol failed:", e.message);
            }
            resolve(win.mapboxgl);
          } else fail2("mapboxgl global missing after load");
        };
        script.onerror = () => fail2("script tag load failed");
        document.head.appendChild(script);
      });
    }
    return ensureMapboxLoaded._p;
  }
  var Mode3DController = class {
    constructor(app) {
      this._app = app;
      this._active = false;
      this._loading = false;
      this._mbMap = null;
      this._mbContainer = null;
      this._handler3DMove = null;
      this._baseTracker = null;
    }
    isActive() {
      return this._active || this._loading;
    }
    enable(map) {
      if (this._active || this._loading) return;
      const stale = document.getElementById("dw-mb-container");
      if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
      this._loading = true;
      this._gen = (this._gen || 0) + 1;
      const myGen = this._gen;
      ensureMapboxLoaded().then((mapboxgl) => {
        if (myGen !== this._gen) return;
        this._loading = false;
        try {
          this._mount(map);
          this._initMbMap(map, mapboxgl);
          this._wireMarkerCache(map);
          this._wireSync(map);
          this._wireBasemapTracker(map);
        } catch (e) {
          this._teardown(map);
          this._enableFailed(e, "couldn't start the 3D map");
          return;
        }
        this._active = true;
        console.info("[CustomTiles] 3D Mode enabled");
      }).catch((e) => {
        if (myGen !== this._gen) return;
        this._loading = false;
        this._enableFailed(e, "failed to load mapbox-gl-js");
      });
    }
    // `onEnableFailed` lets the toolbar button un-press itself.
    _enableFailed(e, what) {
      console.error(`[CustomTiles] 3D Mode: ${what}:`, e && e.message);
      try {
        if (typeof this.onEnableFailed === "function") this.onEnableFailed(e);
      } catch (_) {
      }
    }
    disable(map) {
      if (this._loading) {
        this._gen = (this._gen || 0) + 1;
        this._loading = false;
        const stale = document.getElementById("dw-mb-container");
        if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
        return;
      }
      if (!this._active) return;
      this._teardown(map);
      this._active = false;
      console.info("[CustomTiles] 3D Mode disabled");
    }
    // Undo everything `enable` set up. Safe on a half-built session.
    _teardown(map) {
      this._terrainKey = null;
      this._terrainLift = null;
      clearTimeout(this._dwReloadTimer);
      this._unwireBasemapTracker(map);
      this._unwireSync(map);
      this._unwireMarkerObserver();
      this._unwireMarkerCache(map);
      this._unpatchLeafletProjection();
      if (this._mbMap) {
        const mb = this._mbMap;
        this._mbMap = null;
        try {
          const quiet = () => {
          };
          if (mb.style && typeof mb.style.on === "function") mb.style.on("error", quiet);
          for (const id of Object.keys(mb.getStyle?.()?.sources || {})) {
            const src = mb.getSource(id);
            if (src && typeof src.on === "function") src.on("error", quiet);
          }
        } catch (_) {
        }
        try {
          mb.remove();
        } catch (_) {
        }
      }
      this._popup = null;
      this._hover = null;
      if (this._pendingRetry) {
        clearTimeout(this._pendingRetry);
        this._pendingRetry = null;
      }
      this._pendingRetryCount = 0;
      this._unmount(map);
    }
    _mount(map) {
      this._hiddenPanes = [];
      this._hideHiddenable(map);
      if (!document.getElementById("dw-mb-container")) {
        const root = map.getContainer();
        const div = document.createElement("div");
        div.id = "dw-mb-container";
        div.addEventListener("wheel", (event) => event.stopPropagation());
        div.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;z-index:200;pointer-events:auto;";
        if (root.firstChild) root.insertBefore(div, root.firstChild);
        else root.appendChild(div);
        this._mbContainer = div;
      } else {
        this._mbContainer = document.getElementById("dw-mb-container");
      }
    }
    // Walk all panes and hide the ones we shouldn't render in 3D.
    // Idempotent — call from `_mount` AND from every resync so
    // panes created AFTER 3D was enabled (user toggles INTVL or
    // flips a custom-canvas layer mid-session) get hidden too.
    _hideHiddenable(map) {
      if (!document.getElementById("dw-3d-hide-styles")) {
        const css = document.createElement("style");
        css.id = "dw-3d-hide-styles";
        css.textContent = `
				.dw-3d-active .leaflet-tile-pane,
				.dw-3d-active .leaflet-overlay-pane,
				.dw-3d-active .leaflet-shadow-pane,
				.dw-3d-active .leaflet-tooltip-pane,
				.dw-3d-active [class*="leaflet-pane"][class*="dw"] {
					opacity: 0 !important;
				}
				/* A transparent 2D icon can still intercept the pointer
				   directly over its projected 3D dot. */
				.dw-3d-active [class*="leaflet-pane"][class*="dw"] {
					visibility: hidden !important;
				}
			`;
        document.head.appendChild(css);
      }
      map.getContainer().classList.add("dw-3d-active");
      this._hiddenPanes ?? (this._hiddenPanes = []);
      const tracked = new Set(this._hiddenPanes.map((p) => p.name));
      const hide = (name) => {
        if (tracked.has(name)) return;
        const pane = map.getPane(name);
        if (!pane) return;
        this._hiddenPanes.push({ name, prev: pane.style.opacity });
        pane.style.opacity = "0";
        tracked.add(name);
      };
      hide("tilePane");
      hide("overlayPane");
      hide("shadowPane");
      hide("tooltipPane");
      for (const key of Object.keys(map._panes || {})) {
        if (key.startsWith("dw")) hide(key);
      }
    }
    _unmount(map) {
      for (const el of document.querySelectorAll("#dw-mb-container")) {
        el.parentNode?.removeChild(el);
      }
      this._mbContainer = null;
      map.getContainer().classList.remove("dw-3d-active");
      for (const entry of this._hiddenPanes || []) {
        const pane = map.getPane(entry.name);
        if (pane) pane.style.opacity = entry.prev || "";
      }
      this._hiddenPanes = null;
      map.eachLayer((lyr) => {
        if (!(lyr instanceof L.Marker)) return;
        const el = lyr._icon || lyr.getElement?.();
        if (el) el.style.removeProperty("transform");
      });
      try {
        map.fire("viewreset");
      } catch (_) {
      }
    }
    _initMbMap(map, mapboxgl) {
      const sources = {
        "mapbox-dem": {
          type: "raster-dem",
          url: "mapbox://mapbox.mapbox-terrain-dem-v1",
          tileSize: 512,
          maxzoom: 14
        }
      };
      const layers = [
        { id: "bg", type: "background", paint: { "background-color": "#c8c4b8" } }
      ];
      const base = this._activeBaseTiles(map);
      if (base) {
        sources["active-base"] = {
          type: "raster",
          tiles: base.tiles,
          tileSize: 256,
          maxzoom: base.maxzoom
        };
        layers.push({
          id: "active-base",
          type: "raster",
          source: "active-base",
          paint: { "raster-fade-duration": 0 }
        });
      } else {
        console.info(
          "[CustomTiles] 3D Mode: no URL-template basemap on map; showing bare terrain. Switch to Google Hybrid / QLD Globe / MapTiler for draped imagery."
        );
      }
      layers.push({
        id: "sky",
        type: "sky",
        paint: { "sky-type": "atmosphere" }
      });
      const c = map.getCenter();
      const z = map.getZoom();
      const mbMap = new mapboxgl.Map({
        container: this._mbContainer,
        accessToken: pickMapboxToken(),
        style: {
          version: 8,
          sources,
          layers,
          // Mapbox's default font CDN — required so any symbol
          // layer we later add (distance labels, geocache code
          // pins, plane callsigns) can render text. The borrowed
          // token has access; if it ever rotates to a fonts-
          // restricted scope, the text layers silently 404 and
          // glyphs stay empty, but other layers still render.
          glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf"
        },
        center: [c.lng, c.lat],
        zoom: Math.max(0, z - 1),
        // Mapbox zoom is offset 1 below Leaflet
        pitch: 60,
        // Tilt for the actual 3D effect
        bearing: 0,
        attributionControl: false,
        // Mapbox owns gestures while 3D is on: drag pans, scroll
        // zooms, right-drag (or ctrl+drag) rotates/pitches.
        // Leaflet's edit controls are hidden anyway (overlay +
        // marker panes opacity 0), so there's no conflict.
        interactive: true,
        dragRotate: true,
        touchPitch: true,
        // Bridge for GM-fetcher-backed raster sources (Stamen,
        // QLD Historical, Garmin) — intercepts our sentinel tile
        // URLs and serves blobs fetched via GM_xmlhttpRequest.
        // Replaces the dead dw:// addProtocol path on Mapbox v3.
        transformRequest: (url, resourceType) => this._dwTransformRequest(url, resourceType)
      });
      const reported = /* @__PURE__ */ new Set();
      mbMap.on("error", (e) => {
        if (this._mbMap !== mbMap) return;
        const { key, text } = describeMapError(e);
        if (reported.has(key) || reported.size >= 12) return;
        reported.add(key);
        console.warn("[CustomTiles] 3D map: " + text);
      });
      mbMap.on("style.load", () => {
        try {
          mbMap.resize();
        } catch (_) {
        }
        this._syncOverlays(map, mbMap);
        this._renderLeafletShapes(map, mbMap);
        this._renderRoute(map, mbMap);
        this._wireHoverPopups(mapboxgl, mbMap);
        this._syncMarkersToMapbox(map, mbMap);
        this._wireMarkerObserver(map, mbMap);
        this._wireRoutePathObserver(map, mbMap);
      });
      this._mbMap = mbMap;
      this._lastRouteSig = null;
      this._baseKey = base ? rasterKey({ url: base.tiles[0], maxzoom: base.maxzoom }) : "";
      this._overlayRasters = /* @__PURE__ */ new Map();
      this._overlayCustoms = [];
      this._overlaySeq = 0;
      this._overlayIds = [];
      this._shapeIds = [];
      this._shapeSources = /* @__PURE__ */ new Map();
      this._shapesRetryPending = false;
      this._isMoving = false;
      this._markerPanePrevVis = null;
      this._syncRequested = false;
      this._patchLeafletProjection(map);
      try {
        pageWin._dwMb = mbMap;
        pageWin._dwMbBase = base;
        pageWin._dwMap = map;
        pageWin._dw3D = this;
        pageWin._dwRegistry = _dwMbLayers;
      } catch (_) {
      }
    }
    // Extract dynamic.watch's route polyline(s) + waypoint markers
    // from Leaflet, return as GeoJSON. Walks every layer on the map
    // — picks up the SVG path Leaflet uses for the route line plus
    // every L.Marker (start/end/insert points + distance labels) by
    // reading their `_latlngs` / `getLatLng()` directly. Marker
    // colour is sniffed from the icon's CSS class (`circle red` →
    // red, `circle lightgreen` → start, `dist-marker` → numbered).
    _extractRouteGeojson(map) {
      const lineFeatures = [];
      const pointFeatures = [];
      map.eachLayer((lyr) => {
        if (lyr instanceof L.Polyline && !(lyr instanceof L.Polygon)) {
          if ((lyr.options?.pane || "overlayPane") !== "overlayPane") return;
          const latlngs = lyr.getLatLngs?.();
          if (!latlngs) return;
          const flat = (Array.isArray(latlngs[0]) ? latlngs.flat(Infinity) : latlngs).filter((p) => p && typeof p.lat === "number");
          if (flat.length < 2) return;
          lineFeatures.push({
            type: "Feature",
            geometry: { type: "LineString", coordinates: flat.map((p) => [p.lng, p.lat]) },
            properties: {
              color: lyr.options?.color || "#9400D3",
              weight: Math.min(lyr.options?.weight || 5, 8)
            }
          });
        } else if (lyr instanceof L.Marker) {
          const p = lyr.getLatLng?.();
          if (!p) return;
          const el = lyr.getElement?.() || lyr._icon;
          const cls = el?.className || "";
          let color = null, radius = 9, label = "";
          if (cls.includes("dist-marker")) {
            color = "#9400D3";
            radius = 7;
            label = (el.textContent || el.title || "").trim();
          } else if (cls.includes("lightgreen")) color = "#7fd14b";
          else if (cls.includes(" red")) color = "#ff3030";
          else if (cls.includes(" blue")) color = "#3b82f6";
          else if (cls.includes(" white")) color = "#ffffff";
          else if (cls.includes("transparent")) return;
          else return;
          pointFeatures.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: [p.lng, p.lat] },
            properties: { color, radius, label }
          });
        }
      });
      return {
        line: { type: "FeatureCollection", features: lineFeatures },
        points: { type: "FeatureCollection", features: pointFeatures }
      };
    }
    // Run `fn` as soon as the Mapbox style is ready, guarded so a
    // callback scheduled while 3D was active never fires after
    // disable(). Mapbox flips `isStyleLoaded()` to false transiently
    // whenever a source/layer is added (base swap, overlay mirror),
    // and several of our sync entry points run right after such a
    // mutation. The OLD code guarded those entry points with an
    // early `return` on `!isStyleLoaded` — which silently DROPPED the
    // work with no retry. That was the root cause of both:
    //   • shape overlays enabled before 3D never mirroring, and
    //   • base-layer switches not updating the 3D imagery when made
    //     before the previous layer finished rendering.
    // Deferring to the next `idle` (with a timeout fallback in case
    // idle never fires) makes the work happen instead of vanish.
    _runWhenStyleReady(mb, fn) {
      const go = () => {
        if (this._active && this._mbMap === mb && mb.getStyle?.()) fn();
      };
      if (mb.isStyleLoaded && mb.isStyleLoaded()) {
        go();
        return;
      }
      let fired = false;
      const once = () => {
        if (fired) return;
        fired = true;
        go();
      };
      try {
        mb.once("idle", once);
      } catch (_) {
      }
      setTimeout(once, 1200);
    }
    // Walk every L.Path / L.Marker on the map, group by pane, and
    // render each group as one or more Mapbox GeoJSON layers. This
    // is how Geocaches, Live Flights, Marine Vessels, National
    // Parks, OIM Power / Telecoms / Water all get into 3D —
    // they're all Leaflet shapes underneath. Providers that move existing
    // markers without adding/removing layers also fire dw:shapeschange.
    _renderLeafletShapes(map, mbMap) {
      if (!mbMap.isStyleLoaded || !mbMap.isStyleLoaded()) {
        if (!this._shapesRetryPending) {
          this._shapesRetryPending = true;
          this._runWhenStyleReady(mbMap, () => {
            this._shapesRetryPending = false;
            this._renderLeafletShapes(map, mbMap);
          });
        }
        return;
      }
      const byPane = /* @__PURE__ */ new Map();
      const bucket = (pane) => {
        let b = byPane.get(pane);
        if (!b) {
          b = { lines: [], polygons: [], points: [] };
          byPane.set(pane, b);
        }
        return b;
      };
      const seen = /* @__PURE__ */ new Set();
      const visit = (lyr) => {
        if (seen.has(lyr)) return;
        seen.add(lyr);
        if (lyr instanceof L.LayerGroup) {
          lyr.eachLayer(visit);
          return;
        }
        handle(lyr);
      };
      const handle = (lyr) => {
        const opts = lyr.options || {};
        const pane = opts.pane;
        if (!pane) return;
        if (pane === "tilePane" || pane === "overlayPane" || pane === "markerPane" || pane === "mapPane" || pane === "tooltipPane" || pane === "popupPane" || pane === "shadowPane") return;
        if (lyr instanceof L.Polygon) {
          const ll = lyr.getLatLngs();
          if (!ll || !ll.length) return;
          const isLatLng = (x) => x && typeof x.lat === "number";
          let coordinates, type;
          if (isLatLng(ll[0])) {
            coordinates = [ll.map((p) => [p.lng, p.lat])];
            coordinates[0].push(coordinates[0][0]);
            type = "Polygon";
          } else if (isLatLng(ll[0]?.[0])) {
            coordinates = ll.map((ring) => {
              const c = ring.map((p) => [p.lng, p.lat]);
              c.push(c[0]);
              return c;
            });
            type = "Polygon";
          } else {
            coordinates = ll.map((poly) => poly.map((ring) => {
              const c = ring.map((p) => [p.lng, p.lat]);
              c.push(c[0]);
              return c;
            }));
            type = "MultiPolygon";
          }
          bucket(pane).polygons.push({
            type: "Feature",
            geometry: { type, coordinates },
            properties: {
              color: opts.color || "#888",
              fillColor: opts.fillColor || opts.color || "#888",
              fillOpacity: opts.fillOpacity != null ? opts.fillOpacity : 0.25,
              opacity: opts.opacity != null ? opts.opacity : 0.9,
              weight: opts.weight || 1
            }
          });
        } else if (lyr instanceof L.Polyline) {
          const ll = lyr.getLatLngs();
          if (!ll || !ll.length) return;
          const addPart = (part) => {
            if (Array.isArray(part[0])) return part.forEach(addPart);
            if (part.length < 2) return;
            bucket(pane).lines.push({
              type: "Feature",
              geometry: { type: "LineString", coordinates: part.map((p) => [p.lng, p.lat]) },
              properties: {
                color: opts.color || "#888",
                opacity: opts.opacity != null ? opts.opacity : 1,
                weight: opts.weight || 2
              }
            });
          };
          addPart(ll);
        } else if (lyr instanceof L.CircleMarker || lyr instanceof L.Circle) {
          const p = lyr.getLatLng?.();
          if (!p) return;
          bucket(pane).points.push({
            type: "Feature",
            id: L.stamp(lyr),
            geometry: { type: "Point", coordinates: [p.lng, p.lat] },
            properties: {
              color: opts.fillColor || opts.color || "#888",
              radius: opts.radius || 5
            }
          });
        } else if (lyr instanceof L.Marker) {
          const p = lyr.getLatLng?.();
          if (!p) return;
          const el = lyr.getElement?.() || lyr._icon;
          const cls = el?.className || "";
          const dwData = lyr._dwData || null;
          const paneColor = {
            dwGeocachingPane: "#2da44e",
            dwFlightsPane: "#0066ff",
            dwMarinePane: "#00a3c9",
            dwWazePane: "#33ccff",
            dwInfraPane: "#F0A500",
            dwTelecomPane: "#7C3AED",
            dwWaterPane: "#0EA5E9"
          }[pane] || "#888";
          bucket(pane).points.push({
            type: "Feature",
            id: L.stamp(lyr),
            geometry: { type: "Point", coordinates: [p.lng, p.lat] },
            properties: {
              color: dwData?.color || paneColor,
              radius: dwData?.radius || 5,
              label: dwData?.label || "",
              url: dwData?.url || "",
              kind: dwData?.kind || "",
              // Full data for hover popups. Mapbox JSON-
              // serialises feature properties, so primitives
              // only — booleans + strings + numbers.
              name: dwData?.name || "",
              code: dwData?.code || "",
              diff: dwData?.diff,
              terr: dwData?.terr,
              favs: dwData?.favs,
              size: dwData?.size || "",
              owner: dwData?.owner || "",
              found: !!dwData?.found,
              dnf: !!dwData?.dnf,
              className: cls
            }
          });
        }
      };
      map.eachLayer(visit);
      const beforeId = mbMap.getLayer("dw-route-line") ? "dw-route-line" : mbMap.getLayer("sky") ? "sky" : void 0;
      const sources = this._shapeSources || (this._shapeSources = /* @__PURE__ */ new Map());
      const liveSources = /* @__PURE__ */ new Set(), layerIds = [];
      const setSource = (id, features) => {
        const sig = JSON.stringify(features);
        const data = { type: "FeatureCollection", features };
        const src = mbMap.getSource(id);
        if (!src) mbMap.addSource(id, { type: "geojson", data });
        else if (sources.get(id) !== sig && src.setData) {
          src.setData(data);
          if (this._hover?.layerId === id) this._refreshPointHover(mbMap, features);
        }
        sources.set(id, sig);
        liveSources.add(id);
      };
      const setLayer = (spec) => {
        if (!mbMap.getLayer(spec.id)) mbMap.addLayer(spec, beforeId);
        layerIds.push(spec.id);
      };
      for (const [pane, b] of byPane) {
        if (b.polygons.length) {
          const id = `dw-shapes-poly-${pane}`;
          setSource(id, b.polygons);
          setLayer({
            id,
            type: "fill",
            source: id,
            paint: {
              "fill-color": ["coalesce", ["get", "fillColor"], "#888"],
              "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.25]
            }
          });
          setLayer({
            id: id + "-outline",
            type: "line",
            source: id,
            paint: {
              "line-color": ["coalesce", ["get", "color"], "#888"],
              "line-width": ["coalesce", ["get", "weight"], 1],
              "line-opacity": ["coalesce", ["get", "opacity"], 0.9],
              "line-emissive-strength": 1
            }
          });
        }
        if (b.lines.length) {
          const id = `dw-shapes-line-${pane}`;
          setSource(id, b.lines);
          setLayer({
            id,
            type: "line",
            source: id,
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["coalesce", ["get", "color"], "#888"],
              "line-width": ["coalesce", ["get", "weight"], 2],
              "line-opacity": ["coalesce", ["get", "opacity"], 1],
              "line-emissive-strength": 1
            }
          });
        }
        if (b.points.length) {
          const id = `dw-shapes-point-${pane}`;
          setSource(id, b.points);
          setLayer({
            id,
            type: "circle",
            source: id,
            paint: {
              "circle-radius": ["coalesce", ["get", "radius"], 5],
              "circle-color": ["coalesce", ["get", "color"], "#888"],
              "circle-stroke-width": 1,
              "circle-stroke-color": "#ffffff",
              "circle-emissive-strength": 1
            }
          });
          setLayer({
            id: id + "-label",
            type: "symbol",
            source: id,
            filter: ["all", ["has", "label"], ["!=", ["get", "label"], ""]],
            layout: {
              "text-field": ["get", "label"],
              "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
              "text-size": 9,
              "text-allow-overlap": true,
              "text-ignore-placement": true
            },
            paint: {
              "text-color": "#ffffff",
              "text-halo-color": "#000",
              "text-halo-width": 1,
              "text-emissive-strength": 1
            }
          });
        }
      }
      const keepLayers = new Set(layerIds);
      for (const id of this._shapeIds || []) {
        if (keepLayers.has(id)) continue;
        this._clearHover(mbMap, id);
        try {
          if (mbMap.getLayer(id)) mbMap.removeLayer(id);
        } catch (_) {
        }
      }
      for (const id of [...sources.keys()]) {
        if (liveSources.has(id)) continue;
        try {
          if (mbMap.getSource(id)) mbMap.removeSource(id);
        } catch (_) {
        }
        sources.delete(id);
      }
      this._shapeIds = layerIds;
    }
    _clearHover(mbMap, layerId) {
      if (!this._hover || this._hover.layerId !== layerId) return;
      this._hover = null;
      this._popup.remove();
      mbMap.getCanvas().style.cursor = "";
    }
    // Mapbox emits no mouseleave when a live marker moves under a still
    // pointer. Keep its details current only while that dot is still there.
    _refreshPointHover(mbMap, features) {
      const { layerId, id, point, fmt } = this._hover;
      const feature = features.find((f) => f.id === id);
      if (feature && point) {
        const p = mbMap.project(feature.geometry.coordinates);
        const radius = feature.properties.radius + 1;
        if (Math.hypot(point.x - p.x, point.y - p.y) <= radius) {
          const html = fmt(feature);
          if (html) {
            this._popup.setHTML(html);
            return;
          }
        }
      }
      this._clearHover(mbMap, layerId);
    }
    // A separate listener per layer would open every overlapping listing
    // and show whichever tooltip happened to be registered last.
    _wireHoverPopups(mapboxgl, mbMap) {
      if (this._popup) return;
      const popup = this._popup = new mapboxgl.Popup({
        closeButton: false,
        closeOnClick: false,
        className: "dw-mb-popup",
        offset: 12
      });
      const formats = /* @__PURE__ */ new Map();
      formats.set("dw-cust-0-fill", (f) => intvlTooltipHtml(f.properties));
      formats.set("dw-shapes-point-dwGeocachingPane", (f) => {
        const p = f.properties || {};
        if (!p.name && !p.code) return "";
        const lines = [`<b>${_escHtml(p.name || p.code)}</b>` + (p.found ? " ✓" : p.dnf ? " ✗" : "")];
        const meta = [];
        if (p.code) meta.push(_escHtml(p.code));
        if (p.diff != null && p.terr != null) meta.push(esc`D ${p.diff} / T ${p.terr}`);
        if (p.size) meta.push(_escHtml(String(p.size)));
        if (p.favs) meta.push(`♥ ${p.favs}`);
        if (meta.length) lines.push(
          `<span style="font-size:11px;color:#666">${meta.join(" · ")}</span>`
        );
        if (p.owner) lines.push(
          `<span style="font-size:11px;color:#666">by ${_escHtml(p.owner)}</span>`
        );
        return lines.join("<br>");
      });
      formats.set("dw-shapes-point-dwFlightsPane", (f) => {
        const p = f.properties || {};
        return _escHtml(p.label || p.name || "Aircraft");
      });
      formats.set("dw-shapes-point-dwMarinePane", (f) => {
        const p = f.properties || {};
        return _escHtml(p.label || p.name || "Vessel");
      });
      formats.set("dw-shapes-point-dwAbwPane", (f) => {
        const p = f.properties || {};
        return _escHtml(p.name || "Walk");
      });
      formats.set("dw-shapes-point-dwToiletPane", (f) => _escHtml(f.properties?.name || "Public toilet"));
      formats.set("dw-shapes-point-dwWazePane", (f) => {
        const p = f.properties || {};
        return _escHtml(p.name || p.label || "Waze report");
      });
      const hit = (point) => {
        const layers = [];
        for (const id of this._shapeSources?.keys() || []) {
          if (id.startsWith("dw-shapes-point-") && mbMap.getLayer(id)) layers.push(id);
        }
        if (mbMap.getLayer("dw-cust-0-fill")) layers.push("dw-cust-0-fill");
        return layers.length ? mbMap.queryRenderedFeatures(point, { layers })[0] : null;
      };
      const leave = () => this._clearHover(mbMap, this._hover?.layerId);
      const show = (feature, point, lngLat) => {
        const layerId = feature?.layer.id, fmt = formats.get(layerId);
        const html = fmt?.(feature);
        if (!html) return leave();
        this._hover = { layerId, id: feature.id, point, fmt };
        popup.setLngLat(lngLat).setHTML(html).addTo(mbMap);
        mbMap.getCanvas().style.cursor = "pointer";
      };
      mbMap.on("mouseout", leave);
      mbMap.on("mousemove", (e) => show(hit(e.point), e.point, e.lngLat));
      mbMap.on("idle", () => {
        const hover = this._hover;
        if (!hover) return;
        const feature = hit(hover.point);
        if (feature?.layer.id === hover.layerId && feature.id === hover.id) return;
        show(feature, hover.point, mbMap.unproject(hover.point));
      });
      mbMap.on("click", (e) => {
        const feature = hit(e.point);
        if (!feature?.layer.id.startsWith("dw-shapes-point-")) return;
        const url = feature.properties?.url;
        if (!url || !/^https:\/\//i.test(url)) return;
        e.originalEvent?.stopPropagation();
        window.open(url, "_blank", "noopener,noreferrer");
      });
    }
    _renderRoute(map, mbMap) {
      if (!mbMap.getStyle?.()) {
        requestAnimationFrame(() => this._renderRoute(map, mbMap));
        return;
      }
      const { line } = this._extractRouteGeojson(map);
      const sig = line.features.map((f) => {
        const c = f.geometry.coordinates;
        const n = c.length;
        if (!n) return "0";
        const fst = c[0], lst = c[n - 1], mid = c[n >> 1];
        return `${n}:${fst[0]},${fst[1]}|${mid[0]},${mid[1]}|${lst[0]},${lst[1]}`;
      }).join(";");
      if (sig === this._lastRouteSig) return;
      this._lastRouteSig = sig;
      const existing = mbMap.getSource("dw-route-line");
      if (existing && existing.setData && mbMap.getLayer("dw-route-line")) {
        existing.setData(line);
        return;
      }
      try {
        if (mbMap.getLayer("dw-route-line")) mbMap.removeLayer("dw-route-line");
      } catch (_) {
      }
      try {
        if (existing) mbMap.removeSource("dw-route-line");
      } catch (_) {
      }
      const beforeId = mbMap.getLayer("sky") ? "sky" : void 0;
      mbMap.addSource("dw-route-line", { type: "geojson", data: line });
      mbMap.addLayer({
        id: "dw-route-line",
        type: "line",
        source: "dw-route-line",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["coalesce", ["get", "color"], "#9400D3"],
          "line-width": ["coalesce", ["get", "weight"], 6],
          "line-opacity": 0.9,
          "line-emissive-strength": 1
        }
      }, beforeId);
    }
    // Hook layer-internal events that should trigger a re-sync.
    // Used by QLD Historical's `capturechange` (scrubber moved) so
    // the 3D mirror swaps to the new mosaicRule URL. Idempotent —
    // listeners are tracked per (layer, event) pair so we don't
    // double-hook on repeat syncs.
    _wireReloadEvents(map, mbMap) {
      if (!this._reloadHooks) this._reloadHooks = /* @__PURE__ */ new WeakSet();
      map.eachLayer((lyr) => {
        const events = lyr._dwMb3DReloadOn;
        if (!events || !events.length) return;
        if (this._reloadHooks.has(lyr)) return;
        this._reloadHooks.add(lyr);
        const handler = (event) => {
          if (!this._mbMap) return;
          if (event.type === "dw:paintchange") {
            const i = this._overlayCustoms?.findIndex((entry) => entry.lyr === lyr);
            const id = `dw-cust-${i}-${event.id}`;
            if (i >= 0 && this._mbMap.getLayer(id))
              this._mbMap.setPaintProperty(id, event.property, event.value);
            return;
          }
          if (lyr._dwMbTerrain) return this._syncOverlays(map, this._mbMap);
          if (["dw:tileschange", "histchange", "capturechange"].includes(event.type))
            return this._fullResync(map, this._mbMap);
          this._fullResync(map, this._mbMap, true);
        };
        for (const evt of events) {
          try {
            lyr.on(evt, handler);
          } catch (_) {
          }
        }
      });
    }
    // Inspect a single L.TileLayer and return a Mapbox-ready
    // raster-source spec, or null if it can't be mirrored. Handles
    // subdomain substitution per the layer's own options.subdomains
    // (Google uses "0123", OSM uses "abc", etc.) and the {r} retina
    // flag MapTiler-style templates expose.
    _layerToMbSpec(lyr) {
      if (!lyr) return null;
      const opts = lyr.options || {};
      const paneEl = opts.pane ? lyr._map?.getPane(opts.pane) : null;
      const zIndex = parseInt(paneEl?.style.zIndex || "200", 10) || 200;
      let isBase = !opts.pane || opts.pane === "tilePane";
      const ctrl = this._app?._ctrl;
      if (ctrl?._layers) {
        const entry = ctrl._layers.find((l) => l.layer === lyr);
        if (entry) isBase = !entry.overlay;
      }
      const base = {
        maxzoom: opts.maxNativeZoom || opts.maxZoom || 22,
        opacity: typeof opts.opacity === "number" ? opts.opacity : 1,
        zIndex,
        isBase
      };
      if (lyr._dwMb3DStyle) return null;
      if (typeof lyr._dwMb3DGetUrl === "function") {
        const url2 = lyr._dwMb3DGetUrl();
        if (url2) return { ...base, url: url2 };
        if (!lyr.getCaptureState) this._hadPendingGetter = true;
        return null;
      }
      if (lyr._dwMb3DUrl) {
        return { ...base, url: lyr._dwMb3DUrl };
      }
      if (lyr._dwMbKey) {
        if (lyr._dwMbTerrain) return {
          ...base,
          url: dwTileSentinel(lyr._dwMbKey),
          terrain: lyr._dwMbTerrain,
          key: lyr._dwMbKey
        };
        const url2 = hasDwMbProtocol() ? `dw://${lyr._dwMbKey}/{z}/{x}/{y}.png` : dwTileSentinel(lyr._dwMbKey);
        return { ...base, url: url2 };
      }
      if (!(lyr instanceof L.TileLayer)) return null;
      const url = lyr._url;
      if (typeof url !== "string" || url.length < 5) return null;
      if (!/\{z\}/.test(url)) return null;
      if (!/\{[xy]\}/.test(url)) return null;
      const subs = opts.subdomains;
      const sub = Array.isArray(subs) ? subs[0] : typeof subs === "string" && subs.length ? subs[0] : "a";
      let cleaned = url.replace(/\{s\}/g, sub).replace(/\{r\}/g, "@2x");
      if (/\{[^}]+\}/.test(cleaned.replace(/\{[xyz]\}/g, ""))) return null;
      return { ...base, url: cleaned };
    }
    // --- transformRequest bridge (see DW_TILE_PREFIX block) ----------
    // Called by Mapbox for every resource request. Non-sentinel URLs
    // pass through untouched; sentinel tile URLs are served from the
    // GM-fetched blob cache (or a transparent placeholder while the
    // fetch is in flight).
    _dwTransformRequest(url, resourceType) {
      if (!url || url.lastIndexOf(DW_TILE_PREFIX, 0) !== 0) {
        return { url };
      }
      const path = url.slice(DW_TILE_PREFIX.length).split("?")[0];
      const m = path.match(/^([^/]+)\/(\d+)\/(\d+)\/(\d+)/);
      if (!m) return { url: DW_TRANSPARENT_PNG };
      const key = m[1], z = +m[2], x = +m[3], y = +m[4];
      const cacheKey = `${key}/${z}/${x}/${y}`;
      const blob = _dwTileBlobs.get(cacheKey);
      if (blob) return { url: blob };
      if (!_dwTileFailedRecently(cacheKey)) this._dwWarmTile(key, z, x, y, cacheKey);
      return { url: DW_TRANSPARENT_PNG };
    }
    // Fire the registered GM fetcher for a sentinel tile, cache the
    // resulting blob, and debounce a source reload so Mapbox
    // re-requests it (now served from cache). Failures are remembered
    // so a permanently-404 tile doesn't loop.
    _dwWarmTile(key, z, x, y, cacheKey) {
      if (_dwTileInflight.has(cacheKey) || _dwTileBlobs.has(cacheKey)) return;
      const fetcher = _dwMbLayers.get(key);
      if (!fetcher) return;
      _dwTileInflight.add(cacheKey);
      Promise.resolve().then(() => fetcher(z, x, y)).then((ab) => {
        if (!_dwTileInflight.delete(cacheKey)) return;
        if (!ab) {
          _dwTileFailed.set(cacheKey, Date.now());
          return;
        }
        _dwTileFailed.delete(cacheKey);
        cacheTileBlob(cacheKey, ab);
        this._dwTilesDirty = true;
        this._scheduleTileReload();
      }).catch(() => {
        if (!_dwTileInflight.delete(cacheKey)) return;
        _dwTileFailed.set(cacheKey, Date.now());
        if (this._dwTilesDirty) this._scheduleTileReload();
      });
    }
    // Draw newly-warmed blobs by re-requesting each sentinel-backed
    // raster source's tiles (a cache-busting `?r=N` forces Mapbox to
    // treat them as new; transformRequest strips the query when
    // matching, so the blob cacheKey is stable).
    //
    // CRITICAL: a `setTiles` puts the source back into "loading", which
    // flips `isStyleLoaded()` false until the (fast, local) blobs load.
    // Other 3D sync paths gate on isStyleLoaded, so reloading on every
    // tile completion would keep the style perpetually unloaded during
    // a warm storm. So we DEFER the reload until the warm storm drains
    // (no fetches in flight), then reload once. New tiles requested
    // after that (edge pans, the reload re-requesting) warm + schedule
    // the next drain-reload, so it stays progressive across views while
    // each individual view settles cleanly.
    _scheduleTileReload() {
      clearTimeout(this._dwReloadTimer);
      this._dwReloadTimer = setTimeout(() => {
        const mb = this._mbMap;
        if (!this._active || !mb || !mb.getStyle?.()) return;
        if (_dwTileInflight.size > 0) {
          this._scheduleTileReload();
          return;
        }
        if (!this._dwTilesDirty) return;
        this._dwTilesDirty = false;
        const sources = mb.getStyle().sources || {};
        const r = this._dwReloadCounter = (this._dwReloadCounter || 0) + 1;
        for (const [id, src] of Object.entries(sources)) {
          const t = src && src.tiles && src.tiles[0];
          if (src.type !== "raster" || !t || t.lastIndexOf(DW_TILE_PREFIX, 0) !== 0) continue;
          const base = t.split("?")[0];
          const s = mb.getSource(id);
          if (s?._dwPrepared) continue;
          if (s && s.setTiles) {
            try {
              s.setTiles([`${base}?r=${r}`]);
            } catch (_) {
            }
          }
        }
      }, 300);
    }
    // Find the active base layer (lowest-z TileLayer in default
    // tilePane). Used by the basemap-tracker swap path.
    _activeBaseTiles(map) {
      let found = null;
      map.eachLayer((lyr) => {
        if (found) return;
        const spec = this._layerToMbSpec(lyr);
        if (!spec || !spec.isBase) return;
        found = { tiles: [spec.url], maxzoom: spec.maxzoom };
      });
      return found;
    }
    // Walk every active TileLayer and return all that can be
    // mirrored, sorted by pane z-index (ascending = bottom-up draw
    // order in Mapbox).
    _extractOverlayLayers(map) {
      const overlays = [];
      map.eachLayer((lyr) => {
        const spec = this._layerToMbSpec(lyr);
        if (!spec || spec.isBase) return;
        overlays.push(spec);
      });
      overlays.sort((a, b) => a.zIndex - b.zIndex);
      return overlays;
    }
    // Let the active overlay supply elevations to the same camera, route
    // and controls. Switching the tint alone must not reload the DEM.
    _syncTerrain(mb, terrain) {
      const key = terrain?._dwMbKey || null;
      const exaggeration = terrain?.exaggeration ?? 1.5;
      const id = "dw-terrain-dem";
      if (this._terrainKey === key && this._terrainLift === exaggeration) return;
      const camera = this._terrainKey !== key && mb.getTerrain?.() ? { center: mb.getCenter(), zoom: mb.getZoom() } : null;
      if (camera) mb.setTerrain(null);
      if (this._terrainKey && this._terrainKey !== key && mb.getSource(id)) mb.removeSource(id);
      if (key && this._terrainKey !== key) {
        const { minzoom, maxzoom, bounds } = terrain;
        mb.addSource(id, {
          type: "raster-dem",
          tiles: [dwTileSentinel(key)],
          tileSize: 256,
          minzoom: Math.max(0, minzoom - 3),
          maxzoom,
          bounds,
          encoding: "mapbox"
        });
        prepareTerrainTiles(mb.getSource(id), key);
      }
      mb.setTerrain({ source: key ? id : "mapbox-dem", exaggeration });
      this._terrainKey = key;
      this._terrainLift = exaggeration;
      if (camera && Math.abs(mb.getZoom() - camera.zoom) > 1e-3) mb.jumpTo(camera);
    }
    // Drop every previously-mirrored overlay, then re-add the
    // currently active ones. Called on layeradd/layerremove so
    // toggling a Leaflet layer mirrors live into the 3D scene.
    _syncOverlays(map, mbMap, force = false) {
      if (!this._inFullResync) this._hadPendingGetter = false;
      return this._syncOverlaysImpl(map, mbMap, force);
    }
    // Enforce the stacking order so neither a late addLayer nor a
    // kept-in-place source can leave the base painted ON TOP of the
    // overlays (the "Strava heatmap not rendering above the base"
    // symptom). Bottom-to-top:
    //   bg → active-base → overlays → shapes → route → sky
    _orderLayers(mb) {
      try {
        const want = [
          "bg",
          "active-base",
          ...this._overlayIds || [],
          ...this._shapeIds || [],
          "dw-route-line",
          "sky"
        ];
        for (const [id, before] of layerMoves(want, (id2) => !!mb.getLayer(id2))) {
          mb.moveLayer(id, before);
        }
      } catch (_) {
      }
    }
    _syncOverlaysImpl(map, mbMap, force = false) {
      if (!mbMap) return;
      if (!mbMap.getStyle?.()) {
        requestAnimationFrame(() => {
          if (this._mbMap === mbMap) this._syncOverlaysImpl(map, mbMap, force);
        });
        return;
      }
      this._hideHiddenable(map);
      this._wireReloadEvents(map, mbMap);
      const beforeId = mbMap.getLayer("dw-route-line") ? "dw-route-line" : mbMap.getLayer("sky") ? "sky" : void 0;
      const drop = (layerIds, sourceIds) => {
        for (const id of layerIds) {
          this._clearHover(mbMap, id);
          try {
            if (mbMap.getLayer(id)) mbMap.removeLayer(id);
          } catch (_) {
          }
        }
        for (const id of sourceIds) {
          try {
            if (mbMap.getSource(id)) mbMap.removeSource(id);
          } catch (_) {
          }
        }
      };
      const rasters = this._overlayRasters || (this._overlayRasters = /* @__PURE__ */ new Map());
      const specs = this._extractOverlayLayers(map);
      this._syncTerrain(mbMap, specs.find((s) => s.terrain?.enabled)?.terrain);
      const plan = planRasterOverlays(rasters, specs.flatMap((spec) => spec.terrain ? [
        { ...spec, zoomRange: { maxzoom: spec.maxzoom } },
        { ...spec, zoomRange: { minzoom: spec.maxzoom }, displaySize: 512 }
      ] : spec), force);
      for (const { key, entry } of plan.remove) {
        drop([entry.id], [entry.id]);
        rasters.delete(key);
      }
      for (const { entry, spec } of plan.keep) {
        if (entry.opacity === spec.opacity) continue;
        try {
          mbMap.setPaintProperty(entry.id, "raster-opacity", spec.opacity);
          entry.opacity = spec.opacity;
        } catch (_) {
        }
      }
      for (const { key, spec } of plan.add) {
        const id = `dw-overlay-${this._overlaySeq = (this._overlaySeq || 0) + 1}`;
        try {
          mbMap.addSource(id, {
            type: "raster",
            tiles: [spec.url],
            tileSize: spec.displaySize || 256,
            maxzoom: spec.maxzoom,
            ...spec.terrain && { minzoom: spec.terrain.minzoom, bounds: spec.terrain.bounds }
          });
          if (spec.terrain) prepareTerrainTiles(mbMap.getSource(id), spec.key);
          mbMap.addLayer({
            id,
            type: "raster",
            source: id,
            ...spec.zoomRange,
            paint: {
              "raster-opacity": spec.opacity,
              "raster-fade-duration": 0,
              // Make the raster emit at full strength so
              // Mapbox's terrain-lighting model doesn't
              // dim it. Without this, an overlay with
              // the same opacity as the 2D version (0.8
              // for Strava) looks ~40% darker in 3D
              // because the terrain shader treats it
              // like an unlit surface. emissive=1 makes
              // the raster behave like a self-lit decal
              // — colors come through as designed.
              "raster-emissive-strength": 1
            }
          }, beforeId);
          rasters.set(key, { id, opacity: spec.opacity });
        } catch (e) {
          drop([id], [id]);
          console.warn("[CustomTiles] 3D overlay mirror failed:", id, e.message);
        }
      }
      const rasterIds2 = plan.order.map((key) => rasters.get(key)?.id).filter(Boolean);
      const wanted = [];
      map.eachLayer((lyr) => {
        if (lyr?._dwMb3DStyle) wanted.push(lyr);
      });
      const previous = this._overlayCustoms || [];
      let same = 0;
      if (!force) {
        while (same < previous.length && same < wanted.length && previous[same].lyr === wanted[same] && previous[same].style === wanted[same]._dwMb3DStyle) same++;
      }
      for (const old of previous.slice(same)) drop(old.layerIds, old.sourceIds);
      const customs = previous.slice(0, same);
      for (let i = same; i < wanted.length; i++) {
        const style = wanted[i]._dwMb3DStyle;
        const prefix = `dw-cust-${i}`;
        const entry = { lyr: wanted[i], style, layerIds: [], sourceIds: [] };
        const srcMap = {};
        for (const [k, src] of Object.entries(style.sources || {})) {
          const id = `${prefix}-${k}`;
          srcMap[k] = id;
          try {
            mbMap.addSource(id, src);
            entry.sourceIds.push(id);
          } catch (e) {
            console.warn("[CustomTiles] 3D custom source:", id, e.message);
          }
        }
        for (const layer of style.layers || []) {
          const layerId = `${prefix}-${layer.id}`;
          const layerSpec = { ...layer, id: layerId };
          if (layer.source && srcMap[layer.source]) {
            layerSpec.source = srcMap[layer.source];
          }
          try {
            mbMap.addLayer(layerSpec, beforeId);
            entry.layerIds.push(layerId);
          } catch (e) {
            console.warn("[CustomTiles] 3D custom layer:", layerId, e.message);
          }
        }
        customs.push(entry);
      }
      this._overlayCustoms = customs;
      this._overlayIds = [...rasterIds2, ...customs.flatMap((c) => c.layerIds)];
      this._orderLayers(mbMap);
      if (!this._hadPendingGetter) {
        this._pendingRetryCount = 0;
      } else if (!this._pendingRetry) {
        this._pendingRetryCount = (this._pendingRetryCount || 0) + 1;
        if (this._pendingRetryCount <= 5) {
          this._pendingRetry = setTimeout(() => {
            this._pendingRetry = null;
            if (this._active && this._mbMap) {
              const mb = this._mbMap;
              this._runWhenStyleReady(mb, () => this._fullResync(map, mb));
            }
          }, 3e3);
        }
      }
    }
    // Bi-directional viewport sync. The `_syncing` flag prevents the
    // ping-pong: when our handler programmatically moves one map, the
    // other map's resulting `moveend` is ignored.
    // While 3D is on, the camera can be tilted + rotated but
    // Leaflet's marker positioning is flat (north-up Mercator).
    // Without this sync, waypoints + distance labels drift away
    // from where they should land on the tilted terrain as the
    // user pitches or orbits. Override each marker's CSS
    // `transform` to whatever Mapbox would project it to, taking
    // the parent mapPane's translate into account so the position
    // is expressed in mapPane's local coordinate frame.
    //
    // Performance: this runs on every Mapbox `move` frame plus
    // MutationObserver and body-class triggers — easily 60Hz×N
    // during a zoom animation. Two optimisations:
    //   1. `_markerCache` is a Set populated on layeradd /
    //      layerremove so we don't walk `map.eachLayer` (which
    //      iterates EVERY layer, including 100s of OIM polylines)
    //      on every sync.
    //   2. `_requestMarkerSync` rAF-batches multiple triggers
    //      down to one sync per browser paint.
    _syncMarkersToMapbox(map, mbMap) {
      const mapPane = map.getPane("mapPane");
      if (!mapPane) return;
      const mapPanePos = map._getMapPanePos?.() || L.point(0, 0);
      const tx = mapPanePos.x, ty = mapPanePos.y;
      const cache = this._markerCache;
      if (!cache) return;
      const toPrune = [];
      for (const lyr of cache) {
        if (!lyr._map) {
          toPrune.push(lyr);
          continue;
        }
        const el = lyr._icon || lyr.getElement?.();
        if (!el || !el.parentNode) {
          toPrune.push(lyr);
          continue;
        }
      }
      for (const lyr of toPrune) cache.delete(lyr);
      const elevProj = (lng, lat) => mbMap.project([lng, lat]);
      this._elevProj = elevProj;
      for (const lyr of cache) {
        const el = lyr._icon || lyr.getElement?.();
        if (!el) continue;
        const latlng = lyr.getLatLng?.();
        if (!latlng) continue;
        const point = elevProj(latlng.lng, latlng.lat);
        const px = Math.round(point.x - tx);
        const py = Math.round(point.y - ty);
        el.style.transform = `translate3d(${px}px, ${py}px, 0)`;
        el._leaflet_pos = L.point(px, py);
      }
    }
    // Coalesces multiple sync triggers per frame down to one.
    // Triggered by Mapbox `move`, MutationObserver, body-class
    // observer — all can fire several times per frame during a
    // drag or zoom animation. Without batching, every trigger
    // re-walks the marker cache + Mapbox-projects each one.
    _requestMarkerSync(map, mbMap) {
      if (this._syncRequested) return;
      this._syncRequested = true;
      requestAnimationFrame(() => {
        this._syncRequested = false;
        if (this._active && this._mbMap === mbMap) {
          this._syncMarkersToMapbox(map, mbMap);
        }
      });
    }
    // Populate / maintain the marker cache. On enable: one walk
    // of `map.eachLayer` to seed. After that, layeradd / layerremove
    // listeners keep it in sync — far cheaper than re-walking the
    // whole map per Mapbox frame.
    //
    // Every add/remove also schedules a marker sync so a newly-
    // added marker gets Mapbox-projected immediately rather than
    // sitting at Leaflet's flat position until the next Mapbox
    // move event fires. This is the fix for the
    // "open an existing route, 3D auto-enables, waypoints stuck at
    // the 2D ground positions until you rotate" symptom.
    _wireMarkerCache(map) {
      this._markerCache = /* @__PURE__ */ new Set();
      map.eachLayer((lyr) => {
        if (lyr instanceof L.Marker) this._markerCache.add(lyr);
      });
      this._onMarkerAdd = (e) => {
        if (!(e.layer instanceof L.Marker)) return;
        this._markerCache.add(e.layer);
        if (this._active && this._mbMap) {
          this._requestMarkerSync(map, this._mbMap);
        }
      };
      this._onMarkerRemove = (e) => {
        if (!(e.layer instanceof L.Marker)) return;
        this._markerCache.delete(e.layer);
        if (this._active && this._mbMap) {
          this._requestMarkerSync(map, this._mbMap);
        }
      };
      map.on("layeradd", this._onMarkerAdd);
      map.on("layerremove", this._onMarkerRemove);
    }
    _unwireMarkerCache(map) {
      if (this._onMarkerAdd) map.off("layeradd", this._onMarkerAdd);
      if (this._onMarkerRemove) map.off("layerremove", this._onMarkerRemove);
      this._onMarkerAdd = this._onMarkerRemove = null;
      this._markerCache = null;
    }
    // Override Leaflet's flat (2D Mercator) `layerPointToLatLng`
    // and `containerPointToLatLng` to use Mapbox's terrain-aware
    // `unproject` while 3D is active. This is the inverse of
    // `_syncMarkersToMapbox` (which projects latLng → screen
    // pixels via Mapbox). Without it:
    //   • Tapping at the top of the 3D view places a waypoint
    //     wherever Leaflet's flat unproject lands (much closer
    //     than the terrain pixel the user actually tapped).
    //   • Dragging a marker stores `marker._latlng` via Leaflet's
    //     flat layerPointToLatLng — so the moment the drag ends
    //     and the marker re-syncs through Mapbox.project, it
    //     jumps to a different terrain position than where it
    //     was released.
    // Both fix transparently: dynamic.watch's planner reads
    // `e.latlng` from `map.click`, which chains through the
    // patched methods.
    _patchLeafletProjection(map) {
      if (this._unpatchProj) return;
      const controller = this;
      const origCPtoLL = map.containerPointToLatLng.bind(map);
      const origLPtoLL = map.layerPointToLatLng.bind(map);
      const project2 = (sx, sy) => {
        const mb = controller._mbMap;
        const canvas = mb.getCanvas?.();
        const w = canvas?.clientWidth || 0;
        const h = canvas?.clientHeight || 0;
        if (sx < 0 || sy < 0 || w && sx > w || h && sy > h) return null;
        const ll = mb.unproject([sx, sy]);
        if (!ll || !isFinite(ll.lat) || !isFinite(ll.lng)) return null;
        if (Math.abs(ll.lat) > 85 || Math.abs(ll.lng) > 180) return null;
        return L.latLng(ll.lat, ll.lng);
      };
      map.containerPointToLatLng = function(point) {
        if (controller._active && controller._mbMap) {
          try {
            const ll = project2(point.x, point.y);
            if (ll) return ll;
          } catch (_) {
          }
        }
        return origCPtoLL(point);
      };
      map.layerPointToLatLng = function(point) {
        if (controller._active && controller._mbMap) {
          try {
            const pp = map._getMapPanePos?.() || L.point(0, 0);
            const ll = project2(point.x + pp.x, point.y + pp.y);
            if (ll) return ll;
          } catch (_) {
          }
        }
        return origLPtoLL(point);
      };
      const ownPanBy = Object.prototype.hasOwnProperty.call(map, "panBy") ? map.panBy : null;
      const panBy = map.panBy;
      map.panBy = function(offset, options) {
        if (controller._active && controller._mbMap && !controller._syncingView) return this;
        const p = L.point(offset);
        if (!p || !isFinite(p.x) || !isFinite(p.y)) return this;
        return panBy.call(this, offset, options);
      };
      this._unpatchProj = () => {
        map.containerPointToLatLng = origCPtoLL;
        map.layerPointToLatLng = origLPtoLL;
        if (ownPanBy) map.panBy = ownPanBy;
        else delete map.panBy;
        this._unpatchProj = null;
      };
    }
    _unpatchLeafletProjection() {
      if (this._unpatchProj) this._unpatchProj();
    }
    // MutationObserver on markerPane re-applies the Mapbox sync
    // every time Leaflet mutates a marker's `style` attribute —
    // drag, zoom, or programmatic setLatLng all trigger it.
    // Without this hook, dragging a waypoint leaves it visually
    // stranded at Leaflet's flat-projection position. The
    // `syncing` flag prevents our own override from triggering
    // the observer in an infinite loop.
    //
    // IMPORTANT exception: while Leaflet is mid-drag (`document
    // .body.leaflet-dragging` class is set), we DO NOT sync.
    // Letting our Mapbox projection win during drag makes the
    // marker follow a curved path instead of the cursor — the
    // mouse moves linearly through Leaflet's flat coordinate
    // space, but Mapbox-projecting each frame's flat-derived
    // latLng pushes the icon onto a non-linear trajectory. A
    // second observer on `document.body` re-syncs the moment
    // the drag class clears, so the marker lands in the right
    // 3D spot once the user releases.
    _wireMarkerObserver(map, mbMap) {
      if (this._markerObserver) return;
      const markerPane = map.getPane("markerPane");
      if (!markerPane) return;
      let syncing = false;
      const isDragging = () => document.body.classList.contains("leaflet-dragging");
      this._markerObserver = new MutationObserver(() => {
        if (syncing || !this._mbMap) return;
        if (isDragging()) return;
        syncing = true;
        try {
          this._requestMarkerSync(map, mbMap);
        } finally {
          requestAnimationFrame(() => {
            syncing = false;
          });
        }
      });
      this._markerObserver.observe(markerPane, {
        attributes: true,
        subtree: true,
        attributeFilter: ["style"]
      });
      this._bodyObserver = new MutationObserver((muts) => {
        if (!this._mbMap) return;
        for (const m of muts) {
          const wasDragging = m.oldValue?.includes("leaflet-dragging");
          const nowDragging = isDragging();
          if (wasDragging && !nowDragging) {
            this._requestMarkerSync(map, mbMap);
            return;
          }
        }
      });
      this._bodyObserver.observe(document.body, {
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ["class"]
      });
    }
    _unwireMarkerObserver() {
      if (this._markerObserver) {
        this._markerObserver.disconnect();
        this._markerObserver = null;
      }
      if (this._bodyObserver) {
        this._bodyObserver.disconnect();
        this._bodyObserver = null;
      }
      if (this._routePathObserver) {
        this._routePathObserver.disconnect();
        this._routePathObserver = null;
      }
      if (this._routePathDebounce) {
        clearTimeout(this._routePathDebounce);
        this._routePathDebounce = null;
      }
    }
    // Watch for route SVG path mutations. Leaflet's L.Polyline
    // `setLatLngs(...)` updates the SVG path's `d` attribute in
    // place — no `layeradd` / `layerremove` event fires, so our
    // existing tracker never knows the route changed (a removed
    // waypoint leaves the Mapbox-rendered line drawn through the
    // deleted point). Observing the `d` attribute on every path
    // in overlayPane catches every in-place edit and triggers a
    // debounced re-render.
    _wireRoutePathObserver(map, mbMap) {
      if (this._routePathObserver) return;
      const overlayPane = map.getPane("overlayPane");
      if (!overlayPane) return;
      this._routePathObserver = new MutationObserver(() => {
        if (!this._mbMap || !this._active) return;
        clearTimeout(this._routePathDebounce);
        this._routePathDebounce = setTimeout(() => {
          this._routePathDebounce = null;
          if (this._active && this._mbMap === mbMap) {
            this._renderRoute(map, mbMap);
          }
        }, 80);
      });
      this._routePathObserver.observe(overlayPane, {
        attributes: true,
        subtree: true,
        attributeFilter: ["d"]
      });
    }
    _wireSync(map) {
      this._handler3DMoveStart = () => {
        this._isMoving = true;
        const p = map.getPane("markerPane");
        if (p && this._markerPanePrevVis == null) {
          this._markerPanePrevVis = p.style.visibility || "";
          p.style.visibility = "hidden";
        }
      };
      this._handler3DMove = () => {
        try {
          const c = this._mbMap.getCenter();
          const z = this._mbMap.getZoom();
          if (!isFinite(c.lat) || !isFinite(c.lng) || !isFinite(z)) return;
          const zoom = Math.round(z + 1);
          if (map.getZoom() !== zoom || !map.getCenter().equals([c.lat, c.lng])) {
            this._syncingView = true;
            try {
              map.setView([c.lat, c.lng], zoom, { animate: false });
            } finally {
              this._syncingView = false;
            }
          }
          if (!this._isMoving) {
            this._syncMarkersToMapbox(map, this._mbMap);
          }
        } catch (_) {
        }
      };
      this._handler3DMoveEnd = () => {
        this._isMoving = false;
        const p = map.getPane("markerPane");
        if (p && this._markerPanePrevVis != null) {
          p.style.visibility = this._markerPanePrevVis;
          this._markerPanePrevVis = null;
        }
        try {
          this._syncMarkersToMapbox(map, this._mbMap);
        } catch (_) {
        }
      };
      this._handlerResize = () => {
        if (!this._mbMap) return;
        try {
          this._mbMap.resize();
        } catch (_) {
        }
      };
      this._mbMap.on("movestart", this._handler3DMoveStart);
      this._mbMap.on("move", this._handler3DMove);
      this._mbMap.on("moveend", this._handler3DMoveEnd);
      map.on("resize", this._handlerResize);
    }
    _unwireSync(map) {
      if (this._mbMap) {
        try {
          if (this._handler3DMoveStart) this._mbMap.off("movestart", this._handler3DMoveStart);
        } catch (_) {
        }
        try {
          if (this._handler3DMove) this._mbMap.off("move", this._handler3DMove);
        } catch (_) {
        }
        try {
          if (this._handler3DMoveEnd) this._mbMap.off("moveend", this._handler3DMoveEnd);
        } catch (_) {
        }
      }
      if (this._handlerResize) {
        map.off("resize", this._handlerResize);
      }
      const p = map.getPane?.("markerPane");
      if (p && this._markerPanePrevVis != null) {
        p.style.visibility = this._markerPanePrevVis;
        this._markerPanePrevVis = null;
      }
      this._isMoving = false;
      this._handler3DMoveStart = this._handler3DMove = null;
      this._handler3DMoveEnd = this._handlerResize = null;
    }
    // Track Leaflet layer toggles. Split into two re-sync paths:
    //
    //   1. Tile/base/vector layer changes → `_fullResync` (heavy:
    //      wipes overlay raster sources and re-adds, which makes
    //      Mapbox refetch every tile). Trigger only when the
    //      changed layer is something we actually mirror as a
    //      Mapbox source — never for transient hover markers,
    //      route SVG vertex pings, or popup pane churn.
    //   2. Shape/marker layer changes (route edits, live-data
    //      poll, vector decode arriving) → lightweight
    //      `_renderLeafletShapes` + `_renderRoute` re-run. These
    //      just rebuild the GeoJSON sources; no raster reload.
    //
    // Without this split, dynamic.watch's mouseover hover-indicator
    // layer toggling on every mouse-enter/leave was triggering a
    // full overlay reload — the user-reported "tileset keeps
    // reloading whenever the mouse leaves the window" bug.
    _wireBasemapTracker(map) {
      let heavyDebounce = null, lightDebounce = null;
      const needsFullResync = (lyr) => {
        if (!lyr) return false;
        if (lyr instanceof L.TileLayer) return true;
        if (lyr._dwMb3DStyle) return true;
        if (lyr._dwMbKey || lyr._dwMbTerrain) return true;
        return false;
      };
      const aliveCheck = (mb) => this._active && this._mbMap === mb && mb.getStyle?.();
      this._baseTracker = (e) => {
        const mb = this._mbMap;
        if (!mb) return;
        this._hideHiddenable(map);
        const isBase = e?.type === "baselayerchange";
        const wantsFull = isBase || needsFullResync(e?.layer);
        if (wantsFull) {
          clearTimeout(heavyDebounce);
          heavyDebounce = setTimeout(() => {
            if (!aliveCheck(mb)) return;
            this._runWhenStyleReady(mb, () => this._fullResync(map, mb));
          }, 80);
        } else {
          clearTimeout(lightDebounce);
          lightDebounce = setTimeout(() => {
            if (!aliveCheck(mb)) return;
            this._runWhenStyleReady(mb, () => {
              this._renderLeafletShapes(map, mb);
              this._renderRoute(map, mb);
            });
          }, 80);
        }
      };
      this._baseTrackerTimers = () => {
        clearTimeout(heavyDebounce);
        clearTimeout(lightDebounce);
      };
      map.on("baselayerchange layeradd layerremove dw:shapeschange", this._baseTracker);
    }
    // Swap the active base + re-mirror all overlays + redraw the
    // route. The base goes via setTiles() if available, otherwise a
    // remove-and-re-add. All wrapped in try/catch because Mapbox v3
    // throws on a stale-source mutation if the user is toggling
    // rapidly.
    _fullResync(map, mb, force = false) {
      this._hadPendingGetter = false;
      this._inFullResync = true;
      try {
        const t = this._activeBaseTiles(map);
        const key = t ? rasterKey({ url: t.tiles[0], maxzoom: t.maxzoom }) : "";
        const have = !!mb.getSource("active-base");
        if (force || key !== this._baseKey || have !== !!t) {
          if (mb.getLayer("active-base")) mb.removeLayer("active-base");
          if (have) mb.removeSource("active-base");
          this._baseKey = "";
          if (t) {
            mb.addSource("active-base", {
              type: "raster",
              tiles: t.tiles,
              tileSize: 256,
              maxzoom: t.maxzoom
            });
            const allLayers = mb.getStyle().layers;
            const bgIdx = allLayers.findIndex((l) => l.id === "bg");
            const afterBgId = allLayers[bgIdx + 1]?.id;
            mb.addLayer({
              id: "active-base",
              type: "raster",
              source: "active-base",
              paint: { "raster-fade-duration": 0 }
            }, afterBgId);
          }
          this._baseKey = key;
        }
      } catch (e) {
        console.warn("[CustomTiles] 3D basemap swap failed:", e.message);
      }
      this._syncOverlays(map, mb, force);
      this._renderLeafletShapes(map, mb);
      this._renderRoute(map, mb);
      this._orderLayers(mb);
      this._inFullResync = false;
    }
    _unwireBasemapTracker(map) {
      if (this._baseTracker) {
        map.off("baselayerchange layeradd layerremove dw:shapeschange", this._baseTracker);
        this._baseTracker = null;
      }
      if (this._baseTrackerTimers) {
        this._baseTrackerTimers();
        this._baseTrackerTimers = null;
      }
    }
  };
  var Mode3DButton = class {
    static attach(map, controller) {
      const tryMount = () => {
        const row = document.querySelector(".leaflet-planner-controls");
        if (!row || row.querySelector(".dw-3d-btn")) return false;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-default fixed-width dw-3d-btn";
        btn.id = "dw-3d-btn";
        btn.setAttribute("aria-pressed", "false");
        btn.innerHTML = '<i class="fa fa-cube"></i>';
        insertPlannerButton(row, btn);
        setPlannerButtonLabel(btn, "Toggle 3D terrain");
        controller.onEnableFailed = () => {
          btn.classList.remove("active");
          btn.setAttribute("aria-pressed", "false");
          setPlannerButtonLabel(btn, "3D couldn't start — click to try again");
        };
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          hidePlannerButtonLabel(btn);
          setPlannerButtonLabel(btn, "Toggle 3D terrain");
          const turningOn = !controller.isActive();
          if (turningOn) {
            controller.enable(map);
            btn.classList.add("active");
            btn.setAttribute("aria-pressed", "true");
          } else {
            controller.disable(map);
            btn.classList.remove("active");
            btn.setAttribute("aria-pressed", "false");
          }
          GM_setValue(CFG.MODE_3D_STATE_KEY, turningOn);
        });
        if (GM_getValue(CFG.MODE_3D_STATE_KEY, false)) {
          setTimeout(() => {
            if (controller.isActive()) return;
            controller.enable(map);
            btn.classList.add("active");
            btn.setAttribute("aria-pressed", "true");
          }, 300);
        }
        return true;
      };
      if (tryMount()) return;
      const obs = new MutationObserver(() => {
        if (tryMount()) {
          obs.disconnect();
          clearTimeout(timeoutId);
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      const timeoutId = setTimeout(() => {
        if (document.querySelector(".dw-3d-btn")) return;
        obs.disconnect();
        console.warn(
          "[CustomTiles] 3D button not injected after 15s — couldn't find `.leaflet-planner-controls` in dynamic.watch's DOM. The site likely renamed or restructured its planner toolbar. Please file an issue at https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/issues with a screenshot + browser version. The userscript will continue running, only the 3D toggle is affected."
        );
      }, 15e3);
    }
  };

  // src/lidar/request.js
  function requestQueue({ name, limit, timeout, abortError: abortError4 }) {
    const waiting2 = [], running = /* @__PURE__ */ new Map();
    const pump = () => {
      while (running.size < limit && waiting2.length) waiting2.shift()();
    };
    return {
      /** Resolves to read(response). `signal` cancels it queued or in flight. */
      get: (url, query, read, signal, responseType) => new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(abortError4());
          return;
        }
        let handle, settled = false;
        const settle = (fn, value) => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener("abort", onAbort);
          const freed = running.delete(start);
          fn(value);
          if (!freed) return;
          if (signal?.aborted) queueMicrotask(pump);
          else pump();
        };
        const onAbort = () => {
          const at = waiting2.indexOf(start);
          if (at >= 0) waiting2.splice(at, 1);
          gmCancel(handle);
          settle(reject, abortError4());
        };
        const start = () => {
          running.set(start, signal);
          try {
            handle = gmGet(url + "?" + new URLSearchParams(query), { responseType, timeout }, (err, r) => {
              try {
                if (err) throw new Error(name + ": " + err.message);
                if (!r) throw new Error(name + ": empty response");
                if (r.status !== 200) throw new Error(name + ": HTTP " + r.status);
                settle(resolve, read(r));
              } catch (error) {
                settle(reject, error);
              }
            });
          } catch (error) {
            settle(reject, error);
          }
        };
        signal?.addEventListener("abort", onAbort);
        waiting2.push(start);
        pump();
      }),
      /** Whether a request with this signal has been sent and not finished. */
      sent: (signal) => [...running.values()].includes(signal)
    };
  }

  // src/lidar/share.js
  function share(jobs, key, run, signal, abortError4, grace2) {
    if (signal?.aborted) return Promise.reject(abortError4());
    let job = jobs.get(key);
    if (!job) {
      const controller = new AbortController();
      job = { waiters: 0, controller };
      jobs.set(key, job);
      const forget = () => {
        clearTimeout(job.cancel);
        if (jobs.get(key) === job) jobs.delete(key);
      };
      controller.signal.addEventListener("abort", forget);
      job.promise = run(controller.signal);
      job.promise.then(forget, forget);
    }
    clearTimeout(job.cancel);
    job.waiters++;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, value) => {
        if (done) return;
        done = true;
        job.waiters--;
        signal?.removeEventListener("abort", onAbort);
        fn(value);
      };
      const onAbort = () => {
        finish(reject, abortError4());
        if (job.waiters) return;
        const wait = grace2?.(job.controller.signal);
        if (wait) job.cancel = setTimeout(() => job.controller.abort(), wait);
        else job.controller.abort();
      };
      signal?.addEventListener("abort", onAbort);
      job.promise.then((value) => finish(resolve, value), (error) => finish(reject, error));
    });
  }

  // src/lidar/tiff.js
  var TYPE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  var MAX_CELLS = 4096 * 4096;
  function decodeFloatTiff(buffer) {
    const view = new DataView(buffer);
    const bytes = view.byteLength;
    const bad = (why) => new Error("TIFF: " + why);
    const order = bytes >= 8 ? view.getUint16(0) : 0;
    if (order !== 18761 && order !== 19789) throw bad("not a TIFF image");
    const le = order === 18761;
    if (view.getUint16(2, le) !== 42) throw bad("unsupported TIFF version");
    const tags = /* @__PURE__ */ new Map();
    const dir = view.getUint32(4, le);
    if (dir + 2 > bytes) throw bad("truncated directory");
    const entries = view.getUint16(dir, le);
    if (dir + 2 + entries * 12 > bytes) throw bad("truncated directory");
    for (let i = 0; i < entries; i++) {
      const at = dir + 2 + i * 12;
      const type = view.getUint16(at + 2, le), count = view.getUint32(at + 4, le);
      const size = (TYPE_BYTES[type] || 0) * count;
      const from = size > 4 ? view.getUint32(at + 8, le) : at + 8;
      if (from + size > bytes) throw bad("truncated tag");
      tags.set(view.getUint16(at, le), { type, count, from });
    }
    const numbers = (id) => {
      const tag = tags.get(id);
      if (!tag) return [];
      const read = { 1: "getUint8", 3: "getUint16", 4: "getUint32", 12: "getFloat64" }[tag.type];
      if (!read) throw bad("unexpected type for tag " + id);
      return Array.from({ length: tag.count }, (_, i) => view[read](tag.from + i * TYPE_BYTES[tag.type], le));
    };
    const number = (id, fallback) => {
      const [value] = numbers(id);
      return value === void 0 ? fallback : value;
    };
    const text = (id) => {
      const tag = tags.get(id);
      if (!tag) return "";
      let out = "";
      for (let i = 0; i < tag.count; i++) {
        const code = view.getUint8(tag.from + i);
        if (code) out += String.fromCharCode(code);
      }
      return out.trim();
    };
    const width = number(256, 0), height = number(257, 0);
    if (!width || !height || width * height > MAX_CELLS) throw bad("invalid image size");
    if (number(258, 1) !== 32 || number(339, 1) !== 3 || number(277, 1) !== 1) throw bad("expected one 32-bit float band");
    if (number(259, 1) !== 1) throw bad("unsupported compression " + number(259, 1));
    const tiled = tags.has(324);
    const blockWidth = tiled ? number(322, 0) : width;
    const blockHeight = tiled ? number(323, 0) : Math.min(number(278, height), height);
    if (!blockWidth || !blockHeight) throw bad("invalid block size");
    const offsets = numbers(tiled ? 324 : 273), counts = numbers(tiled ? 325 : 279);
    const across = Math.ceil(width / blockWidth), down = Math.ceil(height / blockHeight);
    if (offsets.length !== across * down || counts.length !== offsets.length) throw bad("missing image blocks");
    const declared = text(42113);
    const noData = declared === "" ? NaN : Number(declared);
    const heights = new Float32Array(width * height).fill(NaN);
    for (let block = 0; block < offsets.length; block++) {
      if (offsets[block] === 0 && counts[block] === 0) continue;
      const left = block % across * blockWidth, top = Math.floor(block / across) * blockHeight;
      const rows = Math.min(blockHeight, height - top), cols = Math.min(blockWidth, width - left);
      const needed = ((rows - 1) * blockWidth + cols) * 4;
      if (counts[block] < needed || offsets[block] + needed > bytes) throw bad("truncated image block");
      for (let y = 0; y < rows; y++) {
        let from = offsets[block] + y * blockWidth * 4;
        let to = (top + y) * width + left;
        for (let x = 0; x < cols; x++, from += 4, to++) {
          const value = view.getFloat32(from, le);
          if (value !== noData && Number.isFinite(value)) heights[to] = value;
        }
      }
    }
    const scale = numbers(33550), tie = numbers(33922);
    const origin = scale.length >= 2 && tie.length >= 6 ? { west: tie[3] - tie[0] * scale[0], north: tie[4] + tie[1] * scale[1], cellX: scale[0], cellY: scale[1] } : null;
    return { width, height, heights, origin };
  }

  // src/lidar/source.js
  var SERVICE = "https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/DEM_TimeSeries_AllUsers/ImageServer";
  var WORLD = 20037508342789244e-9;
  var TILE = 256;
  var TERRAIN_BOUNDS = [137.8, -29.25, 154, -9];
  var TERRAIN_ZOOM = 17;
  var TERRAIN_PAD = 16;
  var TERRAIN_WIDTH = TILE + 2 * TERRAIN_PAD;
  var CACHE_MAX = 80;
  var COMPARISON_MAX = 288;
  function comparisonLimit(size) {
    const cells = size ? Math.ceil(size.x / TILE) * Math.ceil(size.y / TILE) : 0;
    return Math.min(COMPARISON_MAX, 2 * Math.max(CACHE_MAX, 4 * cells) + 32);
  }
  var abortError = () => {
    const error = new Error("Terrain request cancelled");
    error.name = "AbortError";
    return error;
  };
  var queue = requestQueue({ name: "Queensland terrain", limit: 4, timeout: 3e4, abortError });
  function parseJson(text) {
    const data = JSON.parse(text);
    if (data.error) throw new Error("Queensland terrain: " + (data.error.message || "service error"));
    return data;
  }
  var readJson = (r) => parseJson(r.responseText);
  function imageBytes({ response: buffer }) {
    if (!buffer || !buffer.byteLength) throw new Error("Queensland terrain: empty response");
    if (new Uint8Array(buffer)[0] === 123) {
      parseJson(new TextDecoder().decode(buffer));
      throw new Error("Queensland terrain: no image returned");
    }
    return buffer;
  }
  var grace = (jobSignal) => queue.sent(jobSignal) ? 300 : 0;
  var _rasterIds = /* @__PURE__ */ new Map();
  var _idJobs = /* @__PURE__ */ new Map();
  async function rasterIds(survey, signal) {
    if (!_rasterIds.has(survey)) {
      await share(_idJobs, survey, async (jobSignal) => {
        const data = await queue.get(SERVICE + "/query", {
          where: "name='" + survey.replace(/'/g, "''") + "'",
          returnIdsOnly: "true",
          f: "json"
        }, readJson, jobSignal);
        const ids = data.objectIds || [];
        if (!ids.length) throw new Error("Queensland terrain: survey not available: " + survey);
        _rasterIds.set(survey, ids);
      }, signal, abortError);
    }
    return _rasterIds.get(survey);
  }
  function terrainTileFrame({ x, y, z }) {
    const tiles = 2 ** z;
    if (![x, y, z].every(Number.isInteger) || z < 0 || z > 24 || x < 0 || y < 0 || x >= tiles || y >= tiles) {
      throw new RangeError("Invalid terrain tile " + [z, x, y].join("/"));
    }
    const cell = 2 * WORLD / tiles / TILE;
    const west = -WORLD + (x * TILE - TERRAIN_PAD - 0.5) * cell;
    const north = WORLD - (y * TILE - TERRAIN_PAD - 0.5) * cell;
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / tiles)));
    return {
      west,
      north,
      cell,
      step: cell * Math.cos(latitude),
      bbox: [west, north - TERRAIN_WIDTH * cell, west + TERRAIN_WIDTH * cell, north]
    };
  }
  async function fetchTile(tile, survey, signal) {
    const frame = terrainTileFrame(tile);
    const query = {
      bbox: frame.bbox.join(","),
      bboxSR: "3857",
      imageSR: "3857",
      size: TERRAIN_WIDTH + "," + TERRAIN_WIDTH,
      format: "tiff",
      pixelType: "F32",
      noData: "-9999",
      interpolation: "RSP_BilinearInterpolation",
      f: "image"
    };
    if (survey !== "latest") {
      query.mosaicRule = JSON.stringify({
        mosaicMethod: "esriMosaicLockRaster",
        lockRasterIds: await rasterIds(survey, signal)
      });
    }
    const image = decodeFloatTiff(await queue.get(SERVICE + "/exportImage", query, imageBytes, signal, "arraybuffer"));
    const { origin } = image, tolerance = frame.cell * 0.01;
    if (image.width !== TERRAIN_WIDTH || image.height !== TERRAIN_WIDTH || !origin || Math.abs(origin.west - frame.west) > tolerance || Math.abs(origin.north - frame.north) > tolerance || Math.abs(origin.cellX - frame.cell) * TERRAIN_WIDTH > tolerance || Math.abs(origin.cellY - frame.cell) * TERRAIN_WIDTH > tolerance) {
      throw new Error("Queensland terrain: image does not match the requested tile");
    }
    return { heights: image.heights, width: TERRAIN_WIDTH, step: frame.step };
  }
  function createTerrainSource() {
    const cache = /* @__PURE__ */ new Map(), jobs = /* @__PURE__ */ new Map();
    let limit = CACHE_MAX;
    function trim() {
      while (cache.size > limit) cache.delete(cache.keys().next().value);
    }
    return {
      // size: the map's Leaflet getSize() in CSS pixels.
      set3dComparison(survey, reference, size) {
        limit = reference ? comparisonLimit(size) : CACHE_MAX;
        if (!reference) {
          for (const [key, entry] of cache)
            if (entry.survey !== survey) cache.delete(key);
        }
        trim();
      },
      async load({ x, y, z }, survey = "latest", signal) {
        if (signal && signal.aborted) throw abortError();
        const key = z + "/" + x + "/" + y + "/" + survey;
        const hit = cache.get(key);
        if (hit) {
          cache.delete(key);
          cache.set(key, hit);
          return hit.tile;
        }
        return share(jobs, key, async (jobSignal) => {
          const tile = await fetchTile({ x, y, z }, survey, jobSignal);
          if (jobSignal.aborted) throw abortError();
          cache.set(key, { tile, survey });
          trim();
          return tile;
        }, signal, abortError, grace);
      },
      clear() {
        cache.clear();
        limit = CACHE_MAX;
        for (const job of jobs.values()) job.controller.abort();
      }
    };
  }
  async function surveysAt(lat, lng, signal) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new RangeError("Invalid survey position");
    const data = await queue.get(SERVICE + "/query", {
      where: "product_type=8 AND res_value<=1",
      geometry: JSON.stringify({ x: lng, y: lat }),
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      groupByFieldsForStatistics: "name,year,zorder",
      outStatistics: JSON.stringify([{ statisticType: "count", onStatisticField: "objectid", outStatisticFieldName: "rasters" }]),
      f: "json"
    }, readJson, signal);
    if (!Array.isArray(data.features)) throw new Error("Queensland terrain: unexpected survey list");
    const surveys = /* @__PURE__ */ new Map();
    for (const { attributes: a } of data.features) if (a.name && !surveys.has(a.name)) surveys.set(a.name, a);
    return [...surveys.values()].sort((a, b) => (b.year || 0) - (a.year || 0) || (a.zorder || 0) - (b.zorder || 0)).map((a) => ({ id: a.name, label: surveyLabel(a.name, a.year) }));
  }
  function surveyLabel(name, year) {
    const label = name.replace(/_(LGA|Prj|Twn|Rgn|Ctl|GA|ComGov)(?=_|$)/gi, "").replace(/_/g, " ").trim();
    return year && !label.includes(String(year)) ? label + " " + year : label;
  }

  // src/lidar/analysis.js
  var TRACK_STEP = Object.freeze({ min: 0.45, max: 1.6 });
  var TRACK_LIMITS = Object.freeze({
    minSlope: Math.tan(12 * Math.PI / 180),
    // hillside, else untestable
    maxSlope: Math.tan(50 * Math.PI / 180),
    maxBedRatio: 0.5,
    // bed cross slope / gentler bank
    minBreak: 0.16,
    // bank slope minus bed slope
    maxGrade: 0.25,
    // climb along the line
    maxDish: 0.3,
    // rise of both ends above the middle: a gully
    lineHalf: 6,
    // sideways support, each way
    lineShare: 0.7,
    // share of that line which must be bench
    minLength: 25,
    minEdgeLength: 10,
    // piece running off the analysed area
    maxMeanWidth: 5
  });
  var ANGLES = [-30, -20, -10, 0, 10, 20, 30].map((a) => [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)]);
  function planeGradient(h, n, r) {
    const size = n * n;
    const sum = new Float32Array(size), ramp = new Float32Array(size);
    const gx = new Float32Array(size).fill(NaN), gy = new Float32Array(size).fill(NaN);
    let norm = 0;
    for (let k = -r; k <= r; k++) norm += k * k;
    norm *= 2 * r + 1;
    for (let y = 0; y < n; y++) {
      for (let x = r; x < n - r; x++) {
        const i = y * n + x;
        let a = 0, b = 0;
        for (let k = -r; k <= r; k++) {
          const v2 = h[i + k];
          a += v2;
          b += k * v2;
        }
        sum[i] = a;
        ramp[i] = b;
      }
    }
    for (let y = r; y < n - r; y++) {
      for (let x = r; x < n - r; x++) {
        const i = y * n + x;
        let a = 0, b = 0;
        for (let k = -r; k <= r; k++) {
          a += ramp[i + k * n];
          b += k * sum[i + k * n];
        }
        gx[i] = a / norm;
        gy[i] = b / norm;
      }
    }
    return { gx, gy };
  }
  function findBenches(h, n, step) {
    if (!(step >= TRACK_STEP.min && step <= TRACK_STEP.max)) return new Uint8Array(n * n);
    return detect(h, n, step, TRACK_LIMITS, ANGLES);
  }
  function detectorScript() {
    return `${[planeGradient, heightAt, isBed, detect].join("\n")}
		const limits = ${JSON.stringify(TRACK_LIMITS)}, angles = ${JSON.stringify(ANGLES)};
		self.onmessage = ({data}) => {
			const mask = ${detect.name}(data.h, data.n, data.step, limits, angles);
			self.postMessage(mask, [mask.buffer]);
		};`;
  }
  function heightAt(h, n, x, y) {
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * n + x0;
    return (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + n] * (1 - fx) + h[i + n + 1] * fx) * fy;
  }
  function isBed(h, n, x, y, gx, gy, step, L2) {
    const slope = Math.hypot(gx, gy) / step;
    if (!(slope >= L2.minSlope && slope <= L2.maxSlope)) return false;
    const dx = -gx / (slope * step), dy = -gy / (slope * step);
    const halfBed = 0.95;
    const inner = halfBed / step, near = 1.8 / step, far = 4.5 / step;
    const across = (heightAt(h, n, x - dx * inner, y - dy * inner) - heightAt(h, n, x + dx * inner, y + dy * inner)) / (2 * halfBed);
    if (Math.abs(across) > slope * L2.maxBedRatio) return false;
    const bank = (far - near) * step;
    const up = (heightAt(h, n, x - dx * far, y - dy * far) - heightAt(h, n, x - dx * near, y - dy * near)) / bank;
    const down = (heightAt(h, n, x + dx * near, y + dy * near) - heightAt(h, n, x + dx * far, y + dy * far)) / bank;
    const side = Math.min(up, down);
    if (!(Math.abs(across) <= side * L2.maxBedRatio && side - Math.abs(across) >= L2.minBreak)) return false;
    const outer = Math.min(11 / step, 14);
    if (x < outer || y < outer || x + outer >= n - 1 || y + outer >= n - 1) return false;
    const background = (heightAt(h, n, x - dx * outer, y - dy * outer) - heightAt(h, n, x + dx * outer, y + dy * outer)) / (2 * outer * step);
    return (up + down) / 2 > background + 0.07;
  }
  function detect(h, n, step, L2, angles) {
    const out = new Uint8Array(n * n);
    const r = Math.min(Math.round(7 / step), 12);
    const { gx, gy } = planeGradient(h, n, r);
    const bed = new Uint8Array(n * n);
    for (let y = r; y < n - r; y++) {
      for (let x = r; x < n - r; x++) {
        const i = y * n + x;
        if (isBed(h, n, x, y, gx[i], gy[i], step, L2)) bed[i] = 1;
      }
    }
    const steps = Math.max(3, Math.round(L2.lineHalf / step));
    const reach = Math.min(steps, Math.round(5 / step));
    const line = new Uint8Array(n * n);
    for (let y = r; y < n - r; y++) {
      for (let x = r; x < n - r; x++) {
        const i = y * n + x;
        if (!bed[i]) continue;
        const g = Math.hypot(gx[i], gy[i]);
        const cx = -gy[i] / g, cy = gx[i] / g;
        for (const [c, s] of angles) {
          const tx = cx * c - cy * s, ty = cx * s + cy * c;
          let hit = 1, seen = 1, left = 0, right = 0;
          for (let k = 1; k <= steps; k++) {
            for (const way of [-k, k]) {
              const px = Math.round(x + tx * way), py = Math.round(y + ty * way);
              if (px < r || py < r || px >= n - r || py >= n - r) continue;
              seen++;
              if (bed[py * n + px]) {
                hit++;
                if (way < 0) left++;
                else right++;
              }
            }
          }
          if (hit < seen * L2.lineShare || seen < steps || left < 2 && right < 2) continue;
          const ax = x - tx * reach, ay = y - ty * reach, bx = x + tx * reach, by = y + ty * reach;
          if (Math.min(ax, ay, bx, by) < 0 || Math.max(ax, ay, bx, by) >= n - 1) continue;
          const a = heightAt(h, n, ax, ay), b = heightAt(h, n, bx, by);
          if (!Number.isFinite(a + b)) continue;
          if (Math.abs(b - a) > L2.maxGrade * 2 * reach * step) continue;
          if ((a + b) / 2 - h[i] > L2.maxDish) continue;
          line[i] = 1;
          break;
        }
      }
    }
    const stack = new Int32Array(n * n), done = new Uint8Array(n * n);
    for (let start = 0; start < line.length; start++) {
      if (!line[start] || done[start]) continue;
      let count = 1, read = 0, edge = false, sx = 0, sy = 0;
      stack[0] = start;
      done[start] = 1;
      while (read < count) {
        const i = stack[read++], x = i % n, y = (i - x) / n;
        sx += x;
        sy += y;
        if (x <= r + 1 || y <= r + 1 || x >= n - r - 2 || y >= n - r - 2) edge = true;
        for (let v2 = -2; v2 <= 2; v2++) for (let u = -2; u <= 2; u++) {
          const j = i + v2 * n + u;
          if (line[j] && !done[j]) {
            done[j] = 1;
            stack[count++] = j;
          }
        }
      }
      const farthest = (x0, y0) => {
        let best = -1, pick = 0;
        for (let k = 0; k < count; k++) {
          const x = stack[k] % n, y = (stack[k] - x) / n, d = (x - x0) ** 2 + (y - y0) ** 2;
          if (d > best) {
            best = d;
            pick = k;
          }
        }
        return [stack[pick] % n, Math.floor(stack[pick] / n), Math.sqrt(best)];
      };
      const end = farthest(sx / count, sy / count);
      const length = (farthest(end[0], end[1])[2] + 1) * step;
      if (length < (edge ? L2.minEdgeLength : L2.minLength) || count * step * step > length * L2.maxMeanWidth) continue;
      for (let k = 0; k < count; k++) out[stack[k]] = 1;
    }
    return out;
  }

  // src/lidar/relief.js
  var SIZE = 256;
  var PAD = 16;
  var VERTS = SIZE + 1;
  var RAD = Math.PI / 180;
  var TRACK_COLOUR = Object.freeze([255, 0, 200]);
  function hasGround({ heights, width }) {
    for (let y = PAD; y < PAD + SIZE; y++) {
      for (let x = PAD; x < PAD + SIZE; x++) if (Number.isFinite(heights[y * width + x])) return true;
    }
    return false;
  }
  function soften(h, n, passes) {
    let src = h;
    for (let p = 0; p < passes; p++) {
      const dst = new Float32Array(src);
      for (let y = 1; y < n - 1; y++) {
        for (let x = 1, i = y * n + 1; x < n - 1; x++, i++) {
          const v2 = (4 * src[i] + 2 * (src[i - 1] + src[i + 1] + src[i - n] + src[i + n]) + src[i - n - 1] + src[i - n + 1] + src[i + n - 1] + src[i + n + 1]) / 16;
          if (v2 === v2) dst[i] = v2;
        }
      }
      src = dst;
    }
    return src;
  }
  function boxSum(src, n, r) {
    const rows = new Float64Array(n * n), out = new Float64Array(n * n), totals = new Float64Array(n);
    for (let o = 0; o < rows.length; o += n) {
      let total = 0;
      for (let k = 0; k < r; k++) total += src[o + k];
      for (let k = 0; k < n; k++) {
        if (k + r < n) total += src[o + k + r];
        if (k - r - 1 >= 0) total -= src[o + k - r - 1];
        rows[o + k] = total;
      }
    }
    for (let y = 0; y < r; y++) for (let x = 0, i = y * n; x < n; x++, i++) totals[x] += rows[i];
    for (let y = 0; y < n; y++) {
      const o = y * n, add = y + r < n ? o + r * n : -1, drop = y - r - 1 >= 0 ? o - (r + 1) * n : -1;
      for (let x = 0; x < n; x++) {
        let total = totals[x];
        if (add >= 0) total += rows[add + x];
        if (drop >= 0) total -= rows[drop + x];
        out[o + x] = totals[x] = total;
      }
    }
    return out;
  }
  function localRelief(h, n, radius) {
    let sum = new Float64Array(n * n), weight = null, base = 0;
    for (let i = 0; i < h.length; i++) if (h[i] === h[i]) {
      base = h[i];
      break;
    }
    for (let i = 0; i < h.length; i++) {
      if (h[i] === h[i]) sum[i] = h[i] - base;
      else weight ?? (weight = new Float64Array(n * n));
    }
    if (weight) {
      for (let i = 0; i < h.length; i++) if (h[i] === h[i]) weight[i] = 1;
    }
    const a = Math.ceil(radius / 2), b = radius - a;
    for (const r of [a, b]) {
      sum = boxSum(sum, n, r);
      if (weight) weight = boxSum(weight, n, r);
    }
    const full = ((2 * a + 1) * (2 * b + 1)) ** 2;
    const out = new Float32Array(VERTS * VERTS);
    for (let y = 0, v2 = 0; y < VERTS; y++) {
      for (let x = 0, i = (y + PAD) * n + PAD; x < VERTS; x++, i++, v2++) {
        out[v2] = h[i] - base - sum[i] / (weight ? weight[i] : full);
      }
    }
    return out;
  }
  function benchMarks(benches, n) {
    const out = new Uint8Array(VERTS * VERTS);
    let any = 0;
    for (let y = 0, v2 = 0; y < VERTS; y++) {
      for (let x = 0, i = (y + PAD) * n + PAD; x < VERTS; x++, i++, v2++) {
        any |= out[v2] = benches[i] | benches[i - 1] | benches[i + 1] | benches[i - n] | benches[i + n];
      }
    }
    return any ? out : null;
  }
  var grounds = /* @__PURE__ */ new WeakMap();
  var slots = Array.from({ length: globalThis.navigator?.hardwareConcurrency >= 4 ? 2 : 1 }, () => ({}));
  var waiting = [];
  var unavailable = false;
  function stopWorker(slot) {
    slot.worker?.terminate();
    slot.worker = null;
  }
  async function analyse(slot, ground, n, step) {
    clearTimeout(slot.idle);
    let timeout;
    try {
      if (!slot.worker) {
        const url = URL.createObjectURL(new Blob([detectorScript()], { type: "text/javascript" }));
        try {
          slot.worker = new Worker(url, { name: "Lost Tracks" });
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      const { worker } = slot;
      const mask = await new Promise((resolve, reject) => {
        timeout = setTimeout(reject, 1e4);
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = worker.onmessageerror = reject;
        worker.postMessage({ h: ground.h, n, step });
      });
      ground.marks = benchMarks(mask, n);
      slot.idle = setTimeout(stopWorker, 15e3, slot);
    } catch {
      stopWorker(slot);
      unavailable = true;
    } finally {
      clearTimeout(timeout);
    }
  }
  async function drain(slot) {
    slot.busy = true;
    while (waiting.length) {
      const job = waiting.shift();
      const { ground, width, step } = job;
      if (!unavailable && job.waiters.some((w) => !w.signal.aborted) && ground.marks === void 0)
        await analyse(slot, ground, width, step);
      ground.job = null;
      for (const waiter of job.waiters.slice()) waiter.settle();
    }
    slot.busy = false;
  }
  function canAnalyse(step) {
    return step >= TRACK_STEP.min && step <= TRACK_STEP.max;
  }
  function showTracks(settings, resources, step) {
    return settings.tracks && canAnalyse(step) && (!settings.hideRoads || resources?.roads?.data);
  }
  function waitForJob(job, signal) {
    return new Promise((resolve) => {
      const waiter = { signal, settle: null, done: false };
      waiter.settle = () => {
        if (waiter.done) return;
        waiter.done = true;
        signal.removeEventListener("abort", waiter.settle);
        const at = job.waiters.indexOf(waiter);
        if (at >= 0) job.waiters.splice(at, 1);
        resolve();
      };
      job.waiters.push(waiter);
      if (signal.aborted) waiter.settle();
      else signal.addEventListener("abort", waiter.settle, { once: true });
    });
  }
  function prepareTracks({ heights, width, step }, signal) {
    if (unavailable || signal.aborted || !canAnalyse(step)) return;
    const ground = groundOf(heights, width, step);
    if (ground.marks !== void 0) return;
    if (ground.job) return waitForJob(ground.job, signal);
    const job = ground.job = { ground, width, step, waiters: [] };
    const promise = waitForJob(job, signal);
    waiting.push(job);
    queueMicrotask(() => {
      const slot = slots.find((s) => !s.busy);
      if (slot && waiting.length) drain(slot);
    });
    return promise;
  }
  function groundOf(heights, n, step) {
    let ground = grounds.get(heights);
    if (ground?.step !== step) {
      ground = {
        step,
        h: soften(heights, n, step < 0.2 ? 6 : step < 0.35 ? 3 : step < 0.75 ? 1 : 0),
        relief: void 0,
        marks: void 0,
        slopes: void 0
        // made when first drawn
      };
      grounds.set(heights, ground);
    }
    return ground;
  }
  var SLOPE_STOPS = [[0, 255, 255, 255], [10, 255, 243, 178], [20, 254, 196, 79], [32, 204, 92, 20], [50, 92, 36, 8], [90, 40, 14, 4]];
  var SLOPE_LUT = (() => {
    const lut = new Uint8Array(91 * 3);
    for (let d = 0; d <= 90; d++) {
      let k = 1;
      while (SLOPE_STOPS[k][0] < d) k++;
      const a = SLOPE_STOPS[k - 1], b = SLOPE_STOPS[k], t = (d - a[0]) / (b[0] - a[0]);
      for (let c = 0; c < 3; c++) lut[d * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
    }
    return lut;
  })();
  function slopeDegrees(gx, gy) {
    const s = Math.atan(Math.sqrt(gx * gx + gy * gy)) / RAD;
    return Math.abs(s - Math.floor(s) - 0.5) > 1e-9 ? Math.round(s) : Math.round(Math.atan(Math.hypot(gx, gy)) / RAD);
  }
  function gapRise(p, e, q) {
    return p === p ? q === q ? q - p : 2 * (e - p) : q === q ? 2 * (q - e) : 0;
  }
  var finite = (v2, fallback) => v2 != null && Number.isFinite(+v2) ? +v2 : fallback;
  function renderTerrain({ heights, width, step }, settings = {}, mesh = false, resources = {}) {
    if (width !== SIZE + 2 * PAD || heights?.length !== width * width || !(step > 0)) {
      throw new RangeError("renderTerrain needs 288x288 heights and a positive step");
    }
    const size = mesh ? VERTS : SIZE;
    const n = width, out = new Uint8ClampedArray(size * size * 4);
    const { mode = "shade" } = settings;
    const azimuth = finite(settings.azimuth, 315) * RAD;
    const altitude = Math.min(90, Math.max(0, finite(settings.altitude, 35))) * RAD;
    const lift = Math.max(0, finite(settings.exaggeration, 1));
    const ground = groundOf(heights, n, step), { h } = ground;
    const relief = mode === "relief" ? ground.relief ?? (ground.relief = localRelief(h, n, Math.min(PAD - 1, Math.max(2, Math.round(10 / step))))) : null;
    const reliefScale = lift / Math.max(1, step / 2);
    const roads = resources?.roads?.data;
    const photo = resources?.photo?.data;
    const reference = resources?.reference?.data?.heights;
    const mix = (settings.blend ?? 65) / 100;
    let marks = null;
    if (showTracks(settings, resources, step)) {
      if (ground.marks === void 0) ground.marks = benchMarks(findBenches(h, n, step), n);
      marks = ground.marks;
    }
    const slopes = mode === "slope" ? ground.slopes ?? (ground.slopes = new Uint8Array(VERTS * VERTS)) : null;
    const [[lx, ly, lz], [mx, my, mz], [nx, ny, nz]] = [[0, relief ? 0.5 : 1], [-60, 0.25], [60, 0.25]].map(([turn, share2]) => [
      Math.sin(azimuth + turn * RAD) * Math.cos(altitude) * share2,
      -Math.cos(azimuth + turn * RAD) * Math.cos(altitude) * share2,
      // y runs south
      Math.sin(altitude) * share2
    ]);
    const div = 1 / (8 * step);
    for (let y = 0, o = 0; y < size; y++) {
      for (let x = 0, i = (y + PAD) * n + PAD, vertex = y * VERTS; x < size; x++, i++, vertex++, o += 4) {
        const e = h[i];
        if (e !== e) continue;
        if (marks && marks[vertex] && !roads?.[vertex]) {
          out[o] = TRACK_COLOUR[0];
          out[o + 1] = TRACK_COLOUR[1];
          out[o + 2] = TRACK_COLOUR[2];
          out[o + 3] = 255;
          continue;
        }
        const a = h[i - n - 1], b = h[i - n], c = h[i - n + 1], d = h[i - 1], f = h[i + 1];
        const g = h[i + n - 1], k = h[i + n], l = h[i + n + 1];
        let gx = c + 2 * f + l - a - 2 * d - g, gy = g + 2 * k + l - a - 2 * b - c;
        if (gx !== gx || gy !== gy) {
          gx = 4 * gapRise(d, e, f);
          gy = 4 * gapRise(b, e, k);
        }
        gx *= div;
        gy *= div;
        let red, green, blue;
        if (slopes) {
          const s = ((slopes[vertex] || (slopes[vertex] = slopeDegrees(gx, gy) + 1)) - 1) * 3;
          red = SLOPE_LUT[s];
          green = SLOPE_LUT[s + 1];
          blue = SLOPE_LUT[s + 2];
        } else {
          const ex = gx * lift, ey = gy * lift, len = 1 / Math.sqrt(1 + ex * ex + ey * ey);
          let light = Math.max(0, lz - ex * lx - ey * ly);
          if (relief) light = light + Math.max(0, mz - ex * mx - ey * my) + Math.max(0, nz - ex * nx - ey * ny);
          light = Math.min(1, light * len);
          if (relief) {
            const t = Math.max(-1, Math.min(1, relief[vertex] * reliefScale)), s = Math.sqrt(Math.abs(t));
            const tone = 70 + 185 * Math.min(1, light * 1.25);
            red = tone * (t < 0 ? 1 - 0.75 * s : 1);
            green = tone * (1 - (t < 0 ? 0.4 : 0.45) * s);
            blue = tone * (t < 0 ? 1 : 1 - 0.85 * s);
          } else red = green = blue = 255 * light;
        }
        if (photo) {
          const j = vertex * 4, alpha = mix * photo[j + 3] / 255;
          red += (photo[j] - red) * alpha;
          green += (photo[j + 1] - green) * alpha;
          blue += (photo[j + 2] - blue) * alpha;
        } else if (reference && Number.isFinite(reference[i])) {
          const difference = heights[i] - reference[i];
          const strength = mix * Math.min(1, Math.max(0, Math.abs(difference) - 0.25) / 1.75);
          red += ((difference > 0 ? 245 : 15) - red) * strength;
          green += (125 - green) * strength;
          blue += ((difference > 0 ? 20 : 240) - blue) * strength;
        }
        out[o] = red;
        out[o + 1] = green;
        out[o + 2] = blue;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  // src/lidar/aerial.js
  var SIZE2 = 257;
  var CACHE_MAX2 = 80;
  var abortError2 = () => Object.assign(new Error("Aerial request cancelled"), { name: "AbortError" });
  var queue2 = requestQueue({ name: "Queensland aerials", limit: 4, timeout: 45e3, abortError: abortError2 });
  function parseJson2(text) {
    const data = JSON.parse(text);
    if (data.error) throw new Error("Queensland aerials: " + (data.error.message || "service error"));
    return data;
  }
  function aerialLabel(name, year) {
    const label = name.replace(/_(SISP|LGA|Urban|PeriUrban|Historical|RHAP)(?=_|$)/g, "").replace(/(cm)_\d{4}$/, "$1").replace(/(\d)p(\d+cm)/, "$1.$2").replace(/(\d)cm(?=_|$)/, "$1 cm").replace(/_/g, " ").trim();
    return year && !label.includes(String(year)) ? label + " " + year : label;
  }
  async function aerialsAt(lat, lng, signal) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new RangeError("Invalid aerial position");
    const data = await queue2.get(CFG.QLD_HIST_SERVICE + "/query", {
      where: "category=1",
      geometry: JSON.stringify({ x: lng, y: lat }),
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      // without it the service ignores the point
      outFields: "name,year,capturestart,zorder",
      returnGeometry: "false",
      f: "json"
    }, (r) => parseJson2(r.responseText), signal);
    if (!Array.isArray(data.features)) throw new Error("Queensland aerials: unexpected project list");
    const projects = /* @__PURE__ */ new Map();
    for (const { attributes: a } of data.features) if (a.name && !projects.has(a.name)) projects.set(a.name, a);
    const taken = (a) => a.capturestart ?? Date.UTC(a.year || 0, 0);
    return [...projects.values()].sort((a, b) => taken(b) - taken(a) || (a.zorder || 0) - (b.zorder || 0)).map((a) => ({ id: a.name, label: aerialLabel(a.name, a.year) }));
  }
  async function decode(buffer) {
    const bytes = new Uint8Array(buffer || 0);
    if (bytes[0] === 123) parseJson2(new TextDecoder().decode(bytes));
    if (bytes[0] !== 137 || bytes[1] !== 80) throw new Error("Queensland aerials: no image returned");
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    try {
      if (bitmap.width !== SIZE2 || bitmap.height !== SIZE2) throw new Error("Queensland aerials: wrong image size");
      const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(SIZE2, SIZE2) : Object.assign(document.createElement("canvas"), { width: SIZE2, height: SIZE2 });
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, SIZE2, SIZE2).data;
    } finally {
      bitmap.close();
    }
  }
  async function fetchAerial(frame, id, signal) {
    const west = frame.west + TERRAIN_PAD * frame.cell, north = frame.north - TERRAIN_PAD * frame.cell;
    const buffer = await queue2.get(CFG.QLD_HIST_SERVICE + "/exportImage", {
      bbox: [west, north - SIZE2 * frame.cell, west + SIZE2 * frame.cell, north].join(","),
      bboxSR: "3857",
      imageSR: "3857",
      size: SIZE2 + "," + SIZE2,
      // Lossless: separately compressed JPEGs would differ along shared edges.
      format: "png32",
      interpolation: "RSP_BilinearInterpolation",
      mosaicRule: JSON.stringify({
        mosaicMethod: "esriMosaicAttribute",
        sortField: "ZOrder",
        sortValue: 0,
        ascending: true,
        where: "name='" + id.replace(/'/g, "''") + "'"
      }),
      f: "image"
    }, (r) => r.response, signal, "arraybuffer");
    return decode(buffer);
  }
  var _tiles = /* @__PURE__ */ new Map();
  var _jobs = /* @__PURE__ */ new Map();
  async function loadAerial(tile, id, signal) {
    if (!id || typeof id !== "string") throw new RangeError("Invalid aerial project");
    const frame = terrainTileFrame(tile);
    if (signal?.aborted) throw abortError2();
    const key = [tile.z, tile.x, tile.y, id].join("/");
    const hit = _tiles.get(key);
    if (hit) {
      _tiles.delete(key);
      _tiles.set(key, hit);
      return hit;
    }
    return share(_jobs, key, async (jobSignal) => {
      const rgba = await fetchAerial(frame, id, jobSignal);
      if (jobSignal.aborted) throw abortError2();
      _tiles.set(key, rgba);
      if (_tiles.size > CACHE_MAX2) _tiles.delete(_tiles.keys().next().value);
      return rgba;
    }, signal, abortError2);
  }

  // src/lidar/roads.js
  var URL_BASE = CFG.QLD_TRACKS_SERVICE + "/" + CFG.QLD_TRACKS_LAYER_ID + "/query";
  var WHERE = "(class IS NULL OR class <> 'Ferry') AND (op_status_ind IS NULL OR op_status_ind <> 'Proposed')";
  var WORLD2 = 20037508342789244e-9;
  var SIZE3 = 257;
  var REACH = 6;
  var BLOCK_ZOOM = 15;
  var PAGE = 2e3;
  var MAX_PAGES = 5;
  var CACHE_MAX3 = 64;
  var abortError3 = () => {
    const error = new Error("Road request cancelled");
    error.name = "AbortError";
    return error;
  };
  var fail = (reason) => new Error("Queensland roads: " + reason);
  var queue3 = requestQueue({ name: "Queensland roads", limit: 2, timeout: 3e4, abortError: abortError3 });
  function parsePage({ responseText }) {
    let data;
    try {
      data = JSON.parse(responseText);
    } catch (_) {
      throw fail("unreadable response");
    }
    if (data?.error) throw fail(data.error.message || "service error");
    if (!Array.isArray(data?.features)) throw fail("unexpected response");
    const sr = data.spatialReference;
    if (data.features.length && sr?.latestWkid !== 3857 && sr?.wkid !== 3857 && sr?.wkid !== 102100) {
      throw fail("unexpected projection");
    }
    return data;
  }
  var latitudeAt = (y) => Math.atan(Math.sinh(y / WORLD2 * Math.PI));
  async function fetchBlock({ x, y, z }, signal) {
    const span = 2 * WORLD2 / 2 ** z;
    const west = -WORLD2 + x * span, north = WORLD2 - y * span;
    const stretch = 1 / Math.cos(Math.max(Math.abs(latitudeAt(north)), Math.abs(latitudeAt(north - span))));
    const pad = REACH * stretch + 1;
    const box = [west - pad, north - span - pad, west + span + pad, north + pad];
    const segments = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const data = await queue3.get(URL_BASE, {
        where: WHERE,
        geometry: box.join(","),
        geometryType: "esriGeometryEnvelope",
        inSR: "3857",
        outSR: "3857",
        spatialRel: "esriSpatialRelIntersects",
        outFields: "objectid",
        orderByFields: "objectid",
        returnGeometry: "true",
        geometryPrecision: "2",
        resultOffset: String(page * PAGE),
        resultRecordCount: String(PAGE),
        f: "json"
      }, parsePage, signal);
      for (const feature of data.features) {
        const paths = feature?.geometry?.paths;
        if (!Array.isArray(paths)) throw fail("road without a line");
        for (const path of paths) {
          if (!Array.isArray(path) || !path.every((p) => Number.isFinite(p?.[0]) && Number.isFinite(p[1]))) {
            throw fail("damaged road line");
          }
          for (let i = 1; i < path.length; i++) {
            const [ax, ay] = path[i - 1], [bx, by] = path[i];
            if (Math.max(ax, bx) >= box[0] && Math.min(ax, bx) <= box[2] && Math.max(ay, by) >= box[1] && Math.min(ay, by) <= box[3]) segments.push(ax, ay, bx, by);
          }
        }
      }
      if (!data.exceededTransferLimit) return new Float64Array(segments);
      if (data.features.length !== PAGE) throw fail("incomplete response");
    }
    throw fail("too many roads for one tile");
  }
  var _blocks = /* @__PURE__ */ new Map();
  var _jobs2 = /* @__PURE__ */ new Map();
  function loadBlock(block, signal) {
    const key = block.z + "/" + block.x + "/" + block.y;
    const hit = _blocks.get(key);
    if (hit) {
      _blocks.delete(key);
      _blocks.set(key, hit);
      return Promise.resolve(hit);
    }
    return share(_jobs2, key, async (jobSignal) => {
      const segments = await fetchBlock(block, jobSignal);
      if (jobSignal.aborted) throw abortError3();
      _blocks.set(key, segments);
      if (_blocks.size > CACHE_MAX3) _blocks.delete(_blocks.keys().next().value);
      return segments;
    }, signal, abortError3);
  }
  function drawMask({ x, y, z }, segments) {
    const mask = new Uint8Array(SIZE3 * SIZE3);
    const cell = 2 * WORLD2 / 2 ** z / 256;
    const reach = new Float64Array(SIZE3);
    for (let row = 0; row < SIZE3; row++) {
      reach[row] = REACH / Math.cos(latitudeAt(WORLD2 - (y * 256 + row) * cell)) / cell;
    }
    const widest = Math.max(reach[0], reach[SIZE3 - 1]);
    const left = x * 256, top = y * 256;
    for (let s = 0; s < segments.length; s += 4) {
      const ax = (segments[s] + WORLD2) / cell - left, ay = (WORLD2 - segments[s + 1]) / cell - top;
      const dx = (segments[s + 2] + WORLD2) / cell - left - ax, dy = (WORLD2 - segments[s + 3]) / cell - top - ay;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, ax + dx) - widest));
      const x1 = Math.min(SIZE3 - 1, Math.floor(Math.max(ax, ax + dx) + widest));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, ay + dy) - widest));
      const y1 = Math.min(SIZE3 - 1, Math.floor(Math.max(ay, ay + dy) + widest));
      const length2 = dx * dx + dy * dy;
      for (let row = y0; row <= y1; row++) {
        const limit = reach[row] ** 2;
        for (let col = x0; col <= x1; col++) {
          const px = col - ax, py = row - ay;
          const t = length2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2)) : 0;
          if ((px - t * dx) ** 2 + (py - t * dy) ** 2 <= limit) mask[row * SIZE3 + col] = 1;
        }
      }
    }
    return mask;
  }
  async function loadRoadMask({ x, y, z }, signal) {
    if (signal?.aborted) throw abortError3();
    if (![x, y, z].every(Number.isInteger) || z < 0 || z > 24 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) {
      throw new RangeError("Invalid road tile " + [z, x, y].join("/"));
    }
    const up = 2 ** Math.max(0, z - BLOCK_ZOOM);
    const block = { x: Math.floor(x / up), y: Math.floor(y / up), z: Math.min(z, BLOCK_ZOOM) };
    const segments = await loadBlock(block, signal);
    if (signal?.aborted) throw abortError3();
    return drawMask({ x, y, z }, segments);
  }

  // src/utils/tile-geometry.js
  function tileToBBox4326(z, x, y) {
    const n = Math.pow(2, z);
    const lon1 = x / n * 360 - 180;
    const lon2 = (x + 1) / n * 360 - 180;
    const lat1 = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
    const lat2 = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 1) / n))) * 180 / Math.PI;
    return { minLon: lon1, minLat: lat2, maxLon: lon2, maxLat: lat1 };
  }
  function utfGridCellToLatLng(z, tx, ty, cx, cy) {
    const px = (cx + 0.5) / 64;
    const py = (cy + 0.5) / 64;
    const n = Math.pow(2, z);
    const lon = (tx + px) / n * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + py) / n))) * 180 / Math.PI;
    return [lat, lon];
  }
  var _MERC_ORIGIN = 200375083428e-4;
  var _MERC_FULL = 2 * _MERC_ORIGIN;
  function tileToBBox3857(z, x, y) {
    const n = Math.pow(2, z);
    const tw = _MERC_FULL / n;
    const west = -_MERC_ORIGIN + x * tw;
    const east = west + tw;
    const north = _MERC_ORIGIN - y * tw;
    const south = north - tw;
    return { west, south, east, north };
  }

  // src/layers/provider-factories.js
  var LayerProvider = class {
    /** @returns {L.Layer} */
    create() {
      throw new Error(`${this.constructor.name}.create() not implemented`);
    }
  };
  function _overzoomPlacement(x, y, depth, size) {
    const scale = Math.pow(2, depth);
    const qx = (x % scale + scale) % scale;
    const qy = (y % scale + scale) % scale;
    return {
      scale,
      imgSize: size * scale,
      offsetX: -(qx * size),
      offsetY: -(qy * size)
    };
  }
  function _overzoomUrl(layer, x, y, z) {
    const o = layer.options;
    let ty = y;
    if (o.tms) ty = (1 << z) - 1 - y;
    const data = L.Util.extend({
      r: o.detectRetina && L.Browser.retina && o.maxZoom > 0 ? "@2x" : "",
      s: layer._getSubdomain({ x, y, z }),
      x,
      y: ty,
      z
    }, o);
    return L.Util.template(layer._url, data);
  }
  function wireOverzoomFallback(layer, fallbackOpts) {
    fallbackOpts = fallbackOpts || {};
    const minLevel = fallbackOpts.minLevel != null ? fallbackOpts.minLevel : 0;
    layer.createTile = function(coords, done) {
      const size = this.getTileSize();
      const cell = document.createElement("div");
      cell.style.width = size.x + "px";
      cell.style.height = size.y + "px";
      cell.style.overflow = "hidden";
      const img = document.createElement("img");
      img.setAttribute("role", "presentation");
      img.alt = "";
      if (this.options.crossOrigin || this.options.crossOrigin === "") {
        img.crossOrigin = this.options.crossOrigin === true ? "" : this.options.crossOrigin;
      }
      cell.appendChild(img);
      let depth = 0;
      const place = () => {
        const p = _overzoomPlacement(coords.x, coords.y, depth, size.x);
        img.style.width = p.imgSize + "px";
        img.style.height = size.y * p.scale + "px";
        img.style.marginLeft = p.offsetX + "px";
        img.style.marginTop = p.offsetY + "px";
        img.src = _overzoomUrl(
          this,
          coords.x >> depth,
          coords.y >> depth,
          coords.z - depth
        );
      };
      L.DomEvent.on(img, "load", () => {
        done(null, cell);
      });
      L.DomEvent.on(img, "error", () => {
        if (coords.z - depth <= minLevel) {
          done(null, cell);
          return;
        }
        depth += 1;
        place();
      });
      place();
      return cell;
    };
    return layer;
  }
  function tileProvider(url, opts = {}) {
    return class extends LayerProvider {
      create() {
        const { overzoom, ...rest } = opts;
        const layer = L.tileLayer(url, {
          tileSize: 256,
          maxNativeZoom: 18,
          maxZoom: 25,
          crossOrigin: true,
          ...rest
        });
        if (overzoom) wireOverzoomFallback(layer);
        return layer;
      }
    };
  }
  function arcgisExportProvider(opts) {
    return class extends LayerProvider {
      create() {
        return makeArcgisExportTileLayer(opts);
      }
    };
  }
  function tokenTileProvider(buildUrl, opts = {}) {
    return class extends LayerProvider {
      constructor(tokenMgr) {
        super();
        this._token = tokenMgr;
      }
      create() {
        const tok = this._token;
        const { overzoom, ...rest } = opts;
        const layer = L.tileLayer(
          tok.isValid() ? buildUrl(tok) : BLANK_TILE,
          {
            tileSize: 256,
            maxNativeZoom: 21,
            maxZoom: 25,
            crossOrigin: true,
            ...rest
          }
        );
        if (overzoom) wireOverzoomFallback(layer);
        if (!tok.isValid()) {
          tok.get(() => {
            if (tok.isValid()) layer.setUrl(buildUrl(tok));
          });
        }
        return layer;
      }
    };
  }
  function exportTileBBox(tileSize, z, x, y) {
    return tileToBBox4326(z - Math.log2((tileSize || 256) / 256), x, y);
  }
  function makeArcgisExportTileLayer(opts) {
    const tileSize = opts.tileSize || 256;
    const clickThrough = opts.clickThrough !== false;
    const Layer = L.TileLayer.extend({
      onAdd(map) {
        if (!map.getPane(opts.pane)) {
          map.createPane(opts.pane);
          const el = map.getPane(opts.pane);
          el.style.zIndex = String(opts.paneZIndex);
          if (clickThrough) el.style.pointerEvents = "none";
        }
        L.TileLayer.prototype.onAdd.call(this, map);
        if (opts.onAdd) opts.onAdd(this, map);
      },
      onRemove(map) {
        if (opts.onRemove) opts.onRemove(this, map);
        L.TileLayer.prototype.onRemove.call(this, map);
      },
      getTileUrl(coords) {
        const bb = exportTileBBox(tileSize, coords.z, coords.x, coords.y);
        return `${opts.baseUrl}/export?bbox=${bb.minLon},${bb.minLat},${bb.maxLon},${bb.maxLat}&bboxSR=4326&imageSR=4326` + (opts.showLayers != null ? `&layers=show:${opts.showLayers}` : "") + `&size=${tileSize},${tileSize}&format=png32&transparent=true&f=image${opts.extraParams || ""}`;
      }
    });
    const inst = new Layer("", {
      opacity: opts.opacity,
      attribution: opts.attribution,
      minZoom: opts.minZoom,
      maxZoom: opts.maxZoom,
      maxNativeZoom: opts.maxNativeZoom,
      tileSize,
      pane: opts.pane
    });
    const showParam = opts.showLayers != null ? `&layers=show:${opts.showLayers}` : "";
    inst._dwMb3DUrl = `${opts.baseUrl}/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=${tileSize},${tileSize}&format=png32&transparent=true&f=image${showParam}${opts.extraParams || ""}`;
    return inst;
  }

  // src/providers/qld-historical-maps.js
  function _adj(m) {
    return [
      m[4] * m[8] - m[5] * m[7],
      m[2] * m[7] - m[1] * m[8],
      m[1] * m[5] - m[2] * m[4],
      m[5] * m[6] - m[3] * m[8],
      m[0] * m[8] - m[2] * m[6],
      m[2] * m[3] - m[0] * m[5],
      m[3] * m[7] - m[4] * m[6],
      m[1] * m[6] - m[0] * m[7],
      m[0] * m[4] - m[1] * m[3]
    ];
  }
  function _multmm(a, b) {
    const r = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[3 * i + k] * b[3 * k + j];
      r[3 * i + j] = s;
    }
    return r;
  }
  function _multmv(m, v2) {
    return [
      m[0] * v2[0] + m[1] * v2[1] + m[2] * v2[2],
      m[3] * v2[0] + m[4] * v2[1] + m[5] * v2[2],
      m[6] * v2[0] + m[7] * v2[1] + m[8] * v2[2]
    ];
  }
  function _basisToPoints(p) {
    const m = [p[0][0], p[1][0], p[2][0], p[0][1], p[1][1], p[2][1], 1, 1, 1];
    const v2 = _multmv(_adj(m), [p[3][0], p[3][1], 1]);
    return _multmm(m, [v2[0], 0, 0, 0, v2[1], 0, 0, 0, v2[2]]);
  }
  function _general2DProjection(src, dst) {
    return _multmm(_basisToPoints(dst), _adj(_basisToPoints(src)));
  }
  function _quadToMatrix3d(w, h, dst) {
    const src = [[0, 0], [w, 0], [w, h], [0, h]];
    const t = _general2DProjection(src, dst);
    for (let i = 0; i < 9; i++) t[i] = t[i] / t[8];
    const m = [
      t[0],
      t[3],
      0,
      t[6],
      t[1],
      t[4],
      0,
      t[7],
      0,
      0,
      1,
      0,
      t[2],
      t[5],
      0,
      t[8]
    ];
    return "matrix3d(" + m.join(",") + ")";
  }
  function _triAffine(s, d) {
    const x0 = s[0][0], y0 = s[0][1], x1 = s[1][0], y1 = s[1][1], x2 = s[2][0], y2 = s[2][1];
    const det = x0 * (y1 - y2) - x1 * (y0 - y2) + x2 * (y0 - y1);
    if (!det) return [1, 0, 0, 1, 0, 0];
    const X0 = d[0][0], X1 = d[1][0], X2 = d[2][0], Y0 = d[0][1], Y1 = d[1][1], Y2 = d[2][1];
    const a = (X0 * (y1 - y2) + X1 * (y2 - y0) + X2 * (y0 - y1)) / det;
    const c = (X0 * (x2 - x1) + X1 * (x0 - x2) + X2 * (x1 - x0)) / det;
    const e = (X0 * (x1 * y2 - x2 * y1) + X1 * (x2 * y0 - x0 * y2) + X2 * (x0 * y1 - x1 * y0)) / det;
    const b = (Y0 * (y1 - y2) + Y1 * (y2 - y0) + Y2 * (y0 - y1)) / det;
    const dd = (Y0 * (x2 - x1) + Y1 * (x0 - x2) + Y2 * (x1 - x0)) / det;
    const f = (Y0 * (x1 * y2 - x2 * y1) + Y1 * (x2 * y0 - x0 * y2) + Y2 * (x0 * y1 - x1 * y0)) / det;
    return [a, b, c, dd, e, f];
  }
  var OVERLAY_PANE = "dwHistMapPane";
  var _GRID = 2;
  var _CORNER_IDX = /* @__PURE__ */ new Set([0, 2, 6, 8]);
  var _HIST_TRIANGLES = [];
  for (let r = 0; r < _GRID; r++) for (let c = 0; c < _GRID; c++) {
    const tl = r * (_GRID + 1) + c, tr = tl + 1, bl = tl + (_GRID + 1), br = bl + 1;
    _HIST_TRIANGLES.push([tl, tr, br], [tl, br, bl]);
  }
  var _activeOverlay = null;
  function activeHistSheet(map) {
    return _activeOverlay && _activeOverlay.map === map ? _activeOverlay : null;
  }
  function _sheetChanged(map) {
    if (map.fire) map.fire("dw:sheetchange");
  }
  var _ALIGN_KEEP = 25;
  function _alignStore() {
    try {
      const all = JSON.parse(GM_getValue(CFG.HIST_MAP_ALIGN_KEY, "{}"));
      return all && typeof all === "object" && !Array.isArray(all) ? all : {};
    } catch (_) {
      return {};
    }
  }
  function _histAlignPoints(entry, count) {
    const pts = entry && entry.pts;
    if (!Array.isArray(pts) || pts.length !== count) return null;
    const ok = pts.every((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180);
    return ok ? pts.map((p) => [p[0], p[1]]) : null;
  }
  function _histAlignUpdated(all, url, pts, now) {
    const next = { ...all };
    if (pts) next[url] = { t: now, pts: pts.map((p) => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]) };
    else delete next[url];
    const keep = Object.keys(next).sort((a, b) => (next[b].t || 0) - (next[a].t || 0)).slice(0, _ALIGN_KEEP);
    return Object.fromEntries(keep.map((k) => [k, next[k]]));
  }
  function _alignSave(url, pts) {
    try {
      GM_setValue(CFG.HIST_MAP_ALIGN_KEY, JSON.stringify(_histAlignUpdated(_alignStore(), url, pts, Date.now())));
    } catch (_) {
    }
  }
  function makeDistortableMapOverlay(map, opts) {
    const scanUrl = _histMapScanUrl(opts.url);
    if (!scanUrl) return null;
    if (_activeOverlay) _activeOverlay.remove(_activeOverlay.map === map);
    const box = map.getContainer();
    box.classList.add("dw-histmap-open");
    if (!map.getPane(OVERLAY_PANE)) {
      map.createPane(OVERLAY_PANE);
      map.getPane(OVERLAY_PANE).style.zIndex = "350";
    }
    const pane = map.getPane(OVERLAY_PANE);
    pane.style.pointerEvents = "none";
    const wrap = L.DomUtil.create("div", "dw-histmap-warp", pane);
    wrap.style.cssText = "position:absolute;left:0;top:0;transform-origin:0 0;opacity:0.7;";
    const [NW, NE, SE, SW] = opts.corners;
    const gridLL = [];
    for (let r = 0; r <= _GRID; r++) for (let cc = 0; cc <= _GRID; cc++) {
      const u = cc / _GRID, v2 = r / _GRID;
      const tLat = NW[0] + (NE[0] - NW[0]) * u, tLng = NW[1] + (NE[1] - NW[1]) * u;
      const bLat = SW[0] + (SE[0] - SW[0]) * u, bLng = SW[1] + (SE[1] - SW[1]) * u;
      gridLL.push([tLat + (bLat - tLat) * v2, tLng + (bLng - tLng) * v2]);
    }
    const cornerIcon = L.divIcon({ className: "dw-histmap-handle", iconSize: [16, 16] });
    const midIcon = L.divIcon({ className: "dw-histmap-handle dw-histmap-handle--mid", iconSize: [14, 14] });
    const saved = _histAlignPoints(_alignStore()[scanUrl], gridLL.length);
    const markers = (saved || gridLL).map((ll, i) => L.marker(ll, {
      draggable: true,
      zIndexOffset: 2e3,
      icon: _CORNER_IDX.has(i) ? cornerIcon : midIcon
    }).addTo(map));
    const tris = _HIST_TRIANGLES;
    let W = 0, H = 0, srcPts = [];
    const triDivs = [];
    const dilate = (t, px) => {
      const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
      return t.map(([x, y]) => {
        const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1;
        return [x + dx / l * px, y + dy / l * px];
      });
    };
    const buildTris = () => {
      srcPts = [];
      for (let r = 0; r <= _GRID; r++) for (let cc = 0; cc <= _GRID; cc++) srcPts.push([cc / _GRID * W, r / _GRID * H]);
      tris.forEach((t) => {
        const div = L.DomUtil.create("div", "dw-histmap-tri", wrap);
        div.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;transform-origin:0 0;background-size:${W}px ${H}px;background-repeat:no-repeat;`;
        div.style.backgroundImage = `url("${scanUrl.replace(/["\\]/g, "\\$&")}")`;
        const s = dilate([srcPts[t[0]], srcPts[t[1]], srcPts[t[2]]], 1);
        div.style.clipPath = `polygon(${s[0][0]}px ${s[0][1]}px, ${s[1][0]}px ${s[1][1]}px, ${s[2][0]}px ${s[2][1]}px)`;
        triDivs.push(div);
      });
    };
    const update = () => {
      if (!W || !H || !triDivs.length) return;
      const pts = markers.map((m) => {
        const p = map.latLngToLayerPoint(m.getLatLng());
        return [p.x, p.y];
      });
      tris.forEach((t, i) => {
        const s = [srcPts[t[0]], srcPts[t[1]], srcPts[t[2]]];
        const d = [pts[t[0]], pts[t[1]], pts[t[2]]];
        triDivs[i].style.transform = "matrix(" + _triAffine(s, d).join(",") + ")";
      });
    };
    let removed = false;
    const probe = new Image();
    probe.addEventListener("load", () => {
      if (removed) return;
      W = probe.naturalWidth;
      H = probe.naturalHeight;
      buildTris();
      update();
    });
    probe.addEventListener("error", () => {
      if (!removed) setMsg("Couldn't load the map scan.");
    });
    probe.src = scanUrl;
    markers.forEach((m) => m.on("drag", update));
    const points = () => markers.map((m) => {
      const ll = m.getLatLng();
      return [ll.lat, ll.lng];
    });
    const settle = () => {
      handle.points = points();
      _sheetChanged(map);
    };
    const remember = () => {
      _alignSave(scanUrl, points());
      setMsg("Alignment saved.", true);
      settle();
    };
    markers.forEach((m) => m.on("dragend", remember));
    const pointNames = [
      "top left",
      "top middle",
      "top right",
      "middle left",
      "centre",
      "middle right",
      "bottom left",
      "bottom middle",
      "bottom right"
    ];
    markers.forEach((m, i) => {
      const node = m.getElement && m.getElement();
      if (!node) return;
      if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "0");
      node.setAttribute("role", "button");
      node.setAttribute("aria-label", `${_CORNER_IDX.has(i) ? "Corner" : "Midpoint"} control point ${i + 1} of ${markers.length} (${pointNames[i]}). Drag or use arrow keys; hold Shift for larger steps.`);
      node.addEventListener("keydown", (event) => {
        const dx = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        const dy = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
        if (!dx && !dy) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.shiftKey ? 20 : 4;
        const p = map.latLngToContainerPoint(m.getLatLng());
        m.setLatLng(map.containerPointToLatLng([p.x + dx * step, p.y + dy * step]));
        update();
        remember();
      });
    });
    const onMove = () => update();
    map.on("move zoom viewreset zoomend moveend", onMove);
    const ctl = L.DomUtil.create("div", "dw-histmap-ctl");
    ctl.setAttribute("role", "region");
    ctl.setAttribute("aria-label", "Historical map: " + (opts.title || "Overlay").slice(0, 60));
    ctl.innerHTML = `<div class="dw-histmap-ttl">${_escHtml((opts.title || "Historical map").slice(0, 60))}</div><label>Opacity <input type="range" class="dw-histmap-op" min="0" max="1" step="0.05" value="0.7"></label><div class="dw-histmap-msg"></div><div class="dw-histmap-btns"><button type="button" class="dw-histmap-lock">Hide points</button><button type="button" class="dw-histmap-fit">Reset points</button><button type="button" class="dw-histmap-del">Remove</button></div>`;
    map.getContainer().appendChild(ctl);
    L.DomEvent.disableClickPropagation(ctl);
    L.DomEvent.disableScrollPropagation(ctl);
    for (const type of ["keydown", "keypress", "keyup"])
      ctl.addEventListener(type, (event) => event.stopPropagation());
    const msgEl = ctl.querySelector(".dw-histmap-msg");
    if (msgEl) msgEl.setAttribute("role", "status");
    const setMsg = (t, ok) => {
      if (!msgEl) return;
      msgEl.textContent = t || "";
      if (msgEl.classList) msgEl.classList.toggle("dw-histmap-msg--ok", !!ok);
    };
    if (saved) setMsg("Using your saved alignment.", true);
    ctl.querySelector(".dw-histmap-op").addEventListener("input", (e) => {
      wrap.style.opacity = e.target.value;
    });
    ctl.querySelector(".dw-histmap-fit").addEventListener("click", () => {
      markers.forEach((m, i) => m.setLatLng(gridLL[i]));
      update();
      _alignSave(scanUrl, null);
      setMsg("Back to the sheet's own corners.", true);
      settle();
    });
    const lockBtn = ctl.querySelector(".dw-histmap-lock");
    lockBtn.addEventListener("click", () => {
      const hidden = box.classList.toggle("dw-histmap-locked");
      lockBtn.textContent = hidden ? "Show points" : "Hide points";
    });
    const handle = {
      map,
      url: scanUrl,
      points: points(),
      release: null,
      remove(replacing) {
        removed = true;
        map.off("move zoom viewreset zoomend moveend", onMove);
        markers.forEach((m) => m.remove());
        if (wrap.parentNode) wrap.remove();
        if (ctl.parentNode) ctl.remove();
        if (box.classList) box.classList.remove("dw-histmap-locked");
        if (_activeOverlay !== handle) return;
        _activeOverlay = null;
        box.classList.remove("dw-histmap-open");
        if (handle.release) handle.release();
        if (!replacing) _sheetChanged(map);
      }
    };
    ctl.querySelector(".dw-histmap-del").addEventListener("click", () => handle.remove());
    _activeOverlay = handle;
    _sheetChanged(map);
    map.fire?.("dw:panel-opened", { panel: "histmap" });
    return handle;
  }
  function _pick(a, keys) {
    for (const k of keys) {
      const v2 = a[k];
      if (v2 !== null && v2 !== void 0 && String(v2).trim() && String(v2).trim().toLowerCase() !== "null") {
        return String(v2).trim();
      }
    }
    return "";
  }
  function _yearOf(v2) {
    const m = String(v2 || "").match(/\b(1[6-9]\d\d|20\d\d)\b/);
    return m ? m[1] : "";
  }
  function _histMapScanUrl(value) {
    if (typeof value !== "string") return "";
    const raw = value.trim();
    if (!/^https:\/\//i.test(raw) || /["\\\x00-\x1f\x7f]/.test(raw)) return "";
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || !(url.hostname === "qld.gov.au" || url.hostname.endsWith(".qld.gov.au")) || url.username || url.password || url.port) return "";
      return url.href;
    } catch (_) {
      return "";
    }
  }
  function _histMapSheet(attrs) {
    const a = attrs || {};
    const title = _pick(a, ["Title", "title"]) || "Untitled sheet";
    const year = _yearOf(_pick(a, ["Publication date", "publication_date"]));
    const scale = _pick(a, ["Map scale", "map_scale"]);
    const link = _histMapScanUrl(_pick(a, ["Download link", "download_link"]));
    const preview = _pick(a, ["Map preview", "map_preview"]);
    const w = parseFloat(_pick(a, ["Bounding box west longitude", "boundingboxwestlongitude"]));
    const e = parseFloat(_pick(a, ["Bounding box east longitude", "boundingboxeastlongitude"]));
    const n = parseFloat(_pick(a, ["Bounding box north latitude", "boundingboxnorthlatitude"]));
    const s = parseFloat(_pick(a, ["Bounding box south latitude", "boundingboxsouthlatitude"]));
    const bbox = [w, s, e, n].every(Number.isFinite) ? { w, s, e, n } : null;
    return { title, year, scale, link, preview, bbox };
  }
  function _histMapsSectionHtml(sheets) {
    const usable = sheets.map((m) => ({ ...m, link: _histMapScanUrl(m.link) })).filter((m) => m.link);
    if (!usable.length) return "";
    const shown = usable.slice(0, 30);
    const more = shown.length < usable.length ? `<div class="dw-histmap-more">Showing the ${shown.length} most detailed of ${usable.length} sheets.</div>` : "";
    const rows = shown.map((m) => {
      const meta = [m.year, m.scale ? "1:" + m.scale : ""].filter(Boolean).join(" · ");
      const bboxAttr = m.bbox ? ` data-w="${m.bbox.w}" data-s="${m.bbox.s}" data-e="${m.bbox.e}" data-n="${m.bbox.n}"` : "";
      const overlayBtn = m.bbox ? `<a href="#" class="dw-histmap-overlay-link" data-url="${_escHtml(m.link)}"${bboxAttr} data-title="${_escHtml(m.title)}">Overlay ▦</a>` : "";
      return `<div class="dw-histmap-row"><div class="dw-histmap-row-t">${esc`<b>${m.title}</b>`}` + (meta ? esc` <span class="dw-cad-sub">${meta}</span>` : "") + `</div><div class="dw-histmap-row-a"><a href="${_escHtml(m.link)}" target="_blank" rel="noreferrer">Open scan ↗</a>` + (overlayBtn ? " &nbsp; " + overlayBtn : "") + `</div></div>`;
    });
    return `<div class="dw-histmap-list"><div class="dw-histmap-hd">Historical map sheets here (${usable.length})</div>${rows.join("")}${more}</div>`;
  }
  var _HIST_MAX_SCALE = 3e5;
  function fetchHistMapSheets(map, latlng, cb) {
    arcgisIdentify(map, latlng, {
      baseUrl: CFG.QLD_HIST_MAPS_SERVICE,
      layers: "all:" + CFG.QLD_HIST_MAPS_LAYER_IDS,
      tolerance: 1
    }, (err, _feat, raw) => {
      const results = raw && raw.results || [];
      const seen = /* @__PURE__ */ new Set();
      const sheets = results.map((r) => _histMapSheet(r.attributes || {})).filter((m) => {
        if (!m.link || seen.has(m.link)) return false;
        seen.add(m.link);
        const s = parseFloat(m.scale);
        return !Number.isFinite(s) || s <= _HIST_MAX_SCALE;
      });
      sheets.sort((a, b) => (parseFloat(a.scale) || 9e9) - (parseFloat(b.scale) || 9e9) || Number(b.year || 0) - Number(a.year || 0));
      cb(sheets);
    });
  }
  var _histMapHookInstalled = false;
  function _ensureHistMapHook(map) {
    if (_histMapHookInstalled) return;
    _histMapHookInstalled = true;
    document.addEventListener("click", (e) => {
      const a = e.target && e.target.closest && e.target.closest(".dw-histmap-overlay-link");
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      const n = parseFloat(a.dataset.n), s = parseFloat(a.dataset.s);
      const w = parseFloat(a.dataset.w), ea = parseFloat(a.dataset.e);
      const url = _histMapScanUrl(a.dataset.url);
      if (![n, s, w, ea].every(Number.isFinite) || !url) return;
      makeDistortableMapOverlay(map, {
        url,
        title: a.dataset.title || "",
        corners: [[n, w], [n, ea], [s, ea], [s, w]]
        // TL,TR,BR,BL
      });
    }, true);
  }
  var HistoricalMapsIndexProvider = arcgisExportProvider({
    baseUrl: CFG.QLD_HIST_MAPS_SERVICE,
    showLayers: CFG.QLD_HIST_MAPS_LAYER_IDS,
    pane: "dwHistMapIndexPane",
    paneZIndex: 388,
    opacity: 0.7,
    minZoom: 9,
    maxZoom: 25,
    attribution: 'Historical maps &copy; <a href="https://www.data.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>',
    // The sheet chooser lives in the right-click / long-press location popup
    // (see _injectIdentifyIntoPopup) — no hover panel — so panning never pops
    // a floating menu. onAdd only wires the delegated Overlay-link click.
    onAdd: (layer, map) => _ensureHistMapHook(map)
  });

  // src/lidar/sheet.js
  var TILE2 = 256;
  var SIDE = TILE2 + 1;
  var MAX_PIXELS = 4096 * 4096;
  var SOURCE = "Historical map: ";
  function cancelled(message) {
    const error = new Error(message);
    error.name = "AbortError";
    return error;
  }
  var makeCanvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });
  function shrink(image, width, height) {
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error(SOURCE + "not enough memory to open the scan.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, width, height);
    return canvas;
  }
  function decode2(bytes) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([bytes]));
      const image = new Image();
      image.onload = () => {
        try {
          const { naturalWidth: w, naturalHeight: h } = image;
          const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
          resolve(shrink(image, Math.max(1, Math.floor(w * scale)), Math.max(1, Math.floor(h * scale))));
        } catch (error) {
          reject(error);
        }
        URL.revokeObjectURL(url);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(SOURCE + "the scan is not a readable image."));
      };
      image.src = url;
    });
  }
  var scans = /* @__PURE__ */ new WeakMap();
  function openScan(sheet) {
    let scan = scans.get(sheet);
    if (scan) return scan;
    scan = new Promise((resolve, reject) => {
      let levels = null, gone = false;
      const handle = gmGet(sheet.url, { responseType: "arraybuffer", timeout: 12e4 }, async (err, r) => {
        try {
          if (err) throw new Error(SOURCE + "couldn't download the scan (" + err.message + ").");
          if (r.status !== 200) throw new Error(SOURCE + "couldn't download the scan (HTTP " + r.status + ").");
          if (!r.response || !r.response.byteLength) throw new Error(SOURCE + "the scan is empty.");
          const canvas = await decode2(r.response);
          if (gone) canvas.width = canvas.height = 0;
          else resolve(levels = [canvas]);
        } catch (error) {
          reject(error);
        }
      });
      sheet.release = () => {
        gone = true;
        gmCancel(handle);
        if (levels) for (const canvas of levels) canvas.width = canvas.height = 0;
        reject(cancelled(SOURCE + "the sheet was removed."));
      };
    });
    scans.set(sheet, scan);
    scan.catch(() => {
      if (scans.get(sheet) === scan) scans.delete(sheet);
    });
    return scan;
  }
  function unlessAborted(promise, signal) {
    if (!signal) return promise;
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(cancelled("Historical map request cancelled"));
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
  }
  function project(points, z) {
    const world = TILE2 * 2 ** z;
    const all = points.map(([lat, lng]) => {
      const s = Math.sin(Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180);
      return [(lng + 180) / 360 * world, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world];
    });
    const origin = all[0], across = Math.sqrt(points.length);
    let area = 0;
    const triangles = [];
    for (const corners of _HIST_TRIANGLES) {
      const [a, b, c] = corners.map((i) => ({
        x: all[i][0] - origin[0],
        y: all[i][1] - origin[1],
        u: i % across / (across - 1),
        v: Math.floor(i / across) / (across - 1)
      }));
      const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (Math.abs(det) < 1e-9) continue;
      area += Math.abs(det) / 2;
      triangles.push({ a, b, c, det });
    }
    return { origin, triangles, area };
  }
  function locate({ origin, triangles }, x, y) {
    const west = x * TILE2 - origin[0], north = y * TILE2 - origin[1];
    const uv = new Float64Array(SIDE * SIDE * 2).fill(NaN);
    let hit = false;
    for (const { a, b, c, det } of triangles) {
      const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x) - west));
      const x1 = Math.min(TILE2, Math.ceil(Math.max(a.x, b.x, c.x) - west));
      const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y) - north));
      const y1 = Math.min(TILE2, Math.ceil(Math.max(a.y, b.y, c.y) - north));
      for (let row = y0; row <= y1; row++) {
        const py = y * TILE2 + row - origin[1] - a.y;
        for (let col = x0; col <= x1; col++) {
          const px = x * TILE2 + col - origin[0] - a.x;
          const s = (px * (c.y - a.y) - (c.x - a.x) * py) / det;
          const t = ((b.x - a.x) * py - px * (b.y - a.y)) / det;
          if (s < -1e-9 || t < -1e-9 || s + t > 1 + 1e-9) continue;
          const i = (row * SIDE + col) * 2;
          uv[i] = a.u + s * (b.u - a.u) + t * (c.u - a.u);
          uv[i + 1] = a.v + s * (b.v - a.v) + t * (c.v - a.v);
          hit = true;
        }
      }
    }
    return hit ? uv : null;
  }
  function levelFor(levels, area) {
    const [full] = levels;
    const wanted = Math.max(0, Math.floor(Math.log2(full.width * full.height / area) / 2));
    while (levels.length <= wanted) {
      const last = levels[levels.length - 1];
      if (last.width < 2 || last.height < 2) break;
      levels.push(shrink(last, last.width >> 1, last.height >> 1));
    }
    return levels[Math.min(wanted, levels.length - 1)];
  }
  function sample(canvas, uv, out) {
    const { width, height } = canvas;
    const at = (fraction, size) => Math.max(0, Math.min(size - 1, fraction * size - 0.5));
    let left = width, top = height, right = 0, bottom = 0;
    for (let i = 0; i < uv.length; i += 2) {
      if (uv[i] !== uv[i]) continue;
      const sx = at(uv[i], width), sy = at(uv[i + 1], height);
      left = Math.min(left, sx);
      right = Math.max(right, sx);
      top = Math.min(top, sy);
      bottom = Math.max(bottom, sy);
    }
    left = Math.floor(left);
    top = Math.floor(top);
    const w = Math.ceil(right) - left + 1, h = Math.ceil(bottom) - top + 1;
    const { data } = canvas.getContext("2d").getImageData(left, top, w, h);
    for (let i = 0; i < uv.length; i += 2) {
      if (uv[i] !== uv[i]) continue;
      const sx = at(uv[i], width), sy = at(uv[i + 1], height);
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
      const p = ((iy - top) * w + ix - left) * 4;
      const dx = fx ? 4 : 0, dy = fy ? w * 4 : 0;
      for (let k = 0; k < 4; k++) {
        out[i * 2 + k] = (data[p + k] * (1 - fx) + data[p + dx + k] * fx) * (1 - fy) + (data[p + dy + k] * (1 - fx) + data[p + dy + dx + k] * fx) * fy;
      }
    }
    return out;
  }
  function hasSheet(map) {
    return !!activeHistSheet(map);
  }
  async function loadSheet(map, { x, y, z }, signal) {
    if (signal && signal.aborted) throw cancelled("Historical map request cancelled");
    const tiles = 2 ** z;
    if (![x, y, z].every(Number.isInteger) || z < 0 || z > 24 || x < 0 || y < 0 || x >= tiles || y >= tiles) {
      throw new RangeError("Invalid historical map tile " + [z, x, y].join("/"));
    }
    const sheet = activeHistSheet(map);
    if (!sheet) throw new Error("No historical map is placed. Overlay a map sheet in the flat view and line it up first.");
    const out = new Uint8ClampedArray(SIDE * SIDE * 4);
    if (!locate(project(sheet.points, z), x, y)) return out;
    const levels = await unlessAborted(openScan(sheet), signal);
    if (activeHistSheet(map) !== sheet) throw cancelled(SOURCE + "the sheet was removed.");
    const mesh = project(sheet.points, z), uv = locate(mesh, x, y);
    return uv ? sample(levelFor(levels, mesh.area), uv, out) : out;
  }

  // src/lidar/comparison.js
  var SIZE4 = TERRAIN_WIDTH - 2 * TERRAIN_PAD;
  function hasGap(name, data, ground) {
    for (let y = 0; y < SIZE4; y++) {
      for (let x = 0, i = (y + TERRAIN_PAD) * TERRAIN_WIDTH + TERRAIN_PAD; x < SIZE4; x++, i++) {
        if (!Number.isFinite(ground.heights[i])) continue;
        if (name === "photo" ? !data[(y * (SIZE4 + 1) + x) * 4 + 3] : !Number.isFinite(data.heights[i])) return true;
      }
    }
    return false;
  }
  function referenceSurvey({ comparison, survey, reference }) {
    return comparison === "difference" && reference && survey !== "latest" && survey !== reference ? reference : null;
  }
  function syncComparison(map, source, tile, settings, repaint) {
    const resources = tile.resources ?? (tile.resources = {});
    function use(name, key, load) {
      const old = resources[name];
      if (old?.key === key) return;
      old?.controller.abort();
      delete resources[name];
      if (!key) return;
      const controller = new AbortController();
      const item = resources[name] = { key, controller, pending: true };
      Promise.resolve().then(() => load(controller.signal)).then((data) => {
        if (controller.signal.aborted) return;
        item.data = data;
        item.missing = name !== "roads" && hasGap(name, data, tile.data);
      }).catch(() => {
        item.failed = true;
      }).finally(() => {
        item.pending = false;
        if (!controller.signal.aborted) repaint();
      });
    }
    const { comparison, aerial } = settings;
    const reference = referenceSurvey(settings);
    const photo = comparison === "sheet" ? `sheet:${settings.sheetVersion}` : comparison === "aerial" && aerial ? `aerial:${aerial}` : null;
    use("photo", photo, (signal) => comparison === "sheet" ? loadSheet(map, tile, signal) : loadAerial(tile, aerial, signal));
    use("reference", reference, (signal) => source.load(tile, reference, signal));
    use(
      "roads",
      settings.tracks && settings.hideRoads && tile.z === 17 ? "roads" : null,
      (signal) => loadRoadMask(tile, signal)
    );
  }
  function clearComparison(tile) {
    for (const item of Object.values(tile.resources || {})) item.controller.abort();
    tile.resources = null;
  }
  function comparisonStatus(tiles) {
    let pending = false, missing = false;
    for (const tile of tiles) {
      for (const [name, item] of Object.entries(tile.resources || {})) {
        if (item.failed) return name === "roads" ? "Road filter failed · marks withheld on affected tiles" : "Comparison failed · terrain only on affected tiles";
        pending || (pending = item.pending);
        missing || (missing = item.missing);
      }
    }
    return pending ? "Loading comparison…" : missing ? "Partial coverage · gaps show terrain only" : "";
  }

  // src/lidar/mapbox.js
  var SIZE5 = 256;
  async function encodePng(rgba) {
    const canvas = new OffscreenCanvas(SIZE5, SIZE5);
    canvas.getContext("2d", { willReadFrequently: true }).putImageData(new ImageData(rgba, SIZE5, SIZE5), 0, 0);
    return (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer();
  }
  var blankRelief;
  function fillGaps({ heights, width }) {
    if (!heights.includes(NaN)) return heights;
    const filled = heights.slice(), queue4 = new Int32Array(heights.length);
    let end = 0;
    for (let i = 0; i < filled.length; i++) {
      if (Number.isFinite(filled[i])) queue4[end++] = i;
      else filled[i] = NaN;
    }
    if (end === filled.length) return filled;
    for (let at = 0; at < end; at++) {
      const i = queue4[at], x = i % width;
      const spread = (j) => {
        if (filled[j] === filled[j]) return;
        filled[j] = filled[i];
        queue4[end++] = j;
      };
      if (x) spread(i - 1);
      if (x < width - 1) spread(i + 1);
      if (i >= width) spread(i - width);
      if (i < filled.length - width) spread(i + width);
    }
    return filled;
  }
  async function elevationPng(data) {
    if (!hasGround(data)) return null;
    const filled = fillGaps(data), rgba = new Uint8ClampedArray(SIZE5 * SIZE5 * 4);
    for (let y = 0, o = 0; y < SIZE5; y++) {
      for (let x = 0; x < SIZE5; x++, o += 4) {
        const v2 = Math.round((filled[(y + TERRAIN_PAD) * data.width + x + TERRAIN_PAD] + 1e4) * 10);
        rgba[o] = v2 >> 16;
        rgba[o + 1] = v2 >> 8 & 255;
        rgba[o + 2] = v2 & 255;
        rgba[o + 3] = 255;
      }
    }
    return encodePng(rgba);
  }
  function loadComparison(map, source, tile, settings, signal) {
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      const check = () => {
        if (Object.values(tile.resources).some((item) => item.pending)) return;
        signal.removeEventListener("abort", onAbort);
        resolve();
      };
      signal.addEventListener("abort", onAbort, { once: true });
      syncComparison(map, source, tile, settings, check);
      check();
    });
  }
  async function reliefPng(map, source, { x, y, z }, settings, signal, onStatus) {
    const tile = { x, y, z }, chosen = { ...settings };
    try {
      const data = await source.load(tile, chosen.survey, signal);
      signal.throwIfAborted();
      if (!hasGround(data)) {
        blankRelief ?? (blankRelief = encodePng(new Uint8ClampedArray(SIZE5 * SIZE5 * 4)).catch((err) => {
          blankRelief = null;
          throw err;
        }));
        const png2 = await blankRelief;
        signal.throwIfAborted();
        return png2;
      }
      tile.data = data;
      await loadComparison(map, source, tile, chosen, signal);
      const text = comparisonStatus([tile]);
      if (text) onStatus(text, text.includes("failed"));
      if (showTracks(chosen, tile.resources, data.step)) {
        await prepareTracks(data, signal);
        signal.throwIfAborted();
      }
      const png = await encodePng(renderTerrain(data, chosen, false, tile.resources));
      signal.throwIfAborted();
      return png;
    } catch (err) {
      if (!signal.aborted) onStatus("LiDAR tile failed · retry or choose another survey", true);
      throw err;
    } finally {
      clearComparison(tile);
    }
  }

  // src/ui/map-bar.js
  function mountMapBar(map, bar) {
    const container = map.getContainer();
    let dock = container.querySelector(":scope > .dw-map-bars");
    if (!dock) {
      dock = document.createElement("div");
      dock.className = "dw-map-bars";
      dock.style.cssText = "position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:1160;display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;width:clamp(240px,calc(100% - 104px),720px);max-width:calc(100% - 12px);max-height:calc(100% - 24px - var(--dw-toolbar-space, 50px) - env(safe-area-inset-bottom, 0px))";
      container.appendChild(dock);
    }
    Object.assign(bar.style, {
      pointerEvents: "auto",
      background: "rgba(255,255,255,.95)",
      borderRadius: "6px",
      boxShadow: "0 1px 6px rgba(0,0,0,.35)",
      boxSizing: "border-box",
      maxWidth: "100%"
    });
    dock.appendChild(bar);
    return () => {
      bar.remove();
      if (!dock.childElementCount) dock.remove();
    };
  }

  // src/utils/route-model.js
  function _dwGetRouteModel() {
    try {
      const pageWin4 = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
      const plan = pageWin4.leafletPlan;
      if (!plan || !Array.isArray(plan.lines)) return { paths: [], markers: [] };
      const paths = [], markers = [], seenMarkers = /* @__PURE__ */ new Set();
      const addMarker = (marker, type) => {
        if (!marker || seenMarkers.has(marker) || typeof marker.getLatLng !== "function") return;
        const point = marker.getLatLng();
        if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return;
        seenMarkers.add(marker);
        markers.push({ marker, type, point: [point.lng, point.lat] });
      };
      for (const line of plan.lines) {
        if (!Array.isArray(line)) continue;
        for (let segmentIdx = 0; segmentIdx < line.length; segmentIdx++) {
          const segment = line[segmentIdx];
          addMarker(
            segment && segment.marker_end,
            segmentIdx === 0 ? "start" : segmentIdx === line.length - 1 ? "end" : "via"
          );
          const polyline = segment && segment.polyline;
          if (!polyline || typeof polyline.getLatLngs !== "function") continue;
          try {
            const visit = (part) => {
              if (!Array.isArray(part) || !part.length) return;
              if (!part.some(Array.isArray)) {
                const points = part.filter((point) => point && Number.isFinite(point.lat) && Number.isFinite(point.lng)).map((point) => [point.lng, point.lat]);
                if (points.length > 1) paths.push({ points, polyline });
                return;
              }
              for (const child of part) visit(child);
            };
            visit(polyline.getLatLngs());
          } catch (_) {
          }
        }
      }
      for (const waypoint of Array.isArray(plan.waypoints) ? plan.waypoints : []) {
        addMarker(waypoint && waypoint.marker, "waypoint");
      }
      return { paths, markers };
    } catch (_) {
      return { paths: [], markers: [] };
    }
  }
  function _dwGetRoutePaths() {
    return _dwGetRouteModel().paths.map((entry) => entry.points);
  }

  // src/utils/route-geometry.js
  var EARTH_R = 63710088e-1;
  var RAD2 = Math.PI / 180;
  var M_PER_DEG_LAT = EARTH_R * RAD2;
  var validPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  var clampFraction = (v2) => Math.max(0, Math.min(1, v2));
  function haversine(a, b) {
    const dLat = (b[1] - a[1]) * RAD2, dLng = (b[0] - a[0]) * RAD2;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD2) * Math.cos(b[1] * RAD2) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function routeParts(paths, joinMeters = 30) {
    const parts = [];
    let current = null;
    for (const path of paths || []) {
      const points = (path || []).filter(validPoint);
      if (points.length < 2) continue;
      const continues = current && haversine(current[current.length - 1], points[0]) <= joinMeters;
      if (!continues) {
        current = [];
        parts.push(current);
      } else {
        const last = current[current.length - 1], first = points[0];
        if (last[0] !== first[0] || last[1] !== first[1]) current.push([first[0], first[1]]);
      }
      for (const p of points.slice(continues ? 1 : 0)) {
        const last = current[current.length - 1];
        if (!last || last[0] !== p[0] || last[1] !== p[1]) current.push([p[0], p[1]]);
      }
    }
    return parts.filter((part) => part.length > 1);
  }
  function measureRoute(parts) {
    let total = 0, latSum = 0, count = 0;
    const measured = [];
    for (const points of parts || []) {
      const cum = [total];
      for (let i = 1; i < points.length; i++) {
        total += haversine(points[i - 1], points[i]);
        cum.push(total);
      }
      for (const p of points) {
        latSum += p[1];
        count++;
      }
      measured.push({ points, cum });
    }
    return { parts: measured, total, lat0: count ? latSum / count : 0 };
  }
  function createRouteIndex(route, radius) {
    const kx = M_PER_DEG_LAT * Math.cos(route.lat0 * RAD2);
    const ky = M_PER_DEG_LAT;
    const cell = Math.max(radius * 2, 200);
    const grid = /* @__PURE__ */ new Map();
    const add = (key, seg) => {
      const list = grid.get(key);
      if (list) list.push(seg);
      else grid.set(key, [seg]);
    };
    for (const [part, { points, cum }] of route.parts.entries()) {
      for (let i = 1; i < points.length; i++) {
        const dx = points[i][0] - points[i - 1][0], dy = points[i][1] - points[i - 1][1];
        const len = Math.hypot(dx * kx, dy * ky);
        const seg = {
          part,
          ax: points[i - 1][0] * kx,
          ay: points[i - 1][1] * ky,
          bx: points[i][0] * kx,
          by: points[i][1] * ky,
          along: cum[i - 1],
          len: cum[i] - cum[i - 1],
          nx: len ? dx * kx / len : 0,
          ny: len ? dy * ky / len : 0
        };
        const x0 = Math.floor((Math.min(seg.ax, seg.bx) - radius) / cell);
        const x1 = Math.floor((Math.max(seg.ax, seg.bx) + radius) / cell);
        const yAt = (x) => seg.ay + (seg.by - seg.ay) * clampFraction((x - seg.ax) / (seg.bx - seg.ax));
        for (let cx = x0; cx <= x1; cx++) {
          const a = x1 - x0 < 3 ? seg.ay : yAt(cx * cell - radius);
          const b = x1 - x0 < 3 ? seg.by : yAt((cx + 1) * cell + radius);
          const y0 = Math.floor((Math.min(a, b) - radius) / cell);
          const y1 = Math.floor((Math.max(a, b) + radius) / cell);
          for (let cy = y0; cy <= y1; cy++) add(cx + "," + cy, seg);
        }
      }
    }
    return { kx, ky, cell, grid, radius, total: route.total };
  }
  function routePasses(index, lng, lat) {
    const px = lng * index.kx, py = lat * index.ky;
    const segs = index.grid.get(Math.floor(px / index.cell) + "," + Math.floor(py / index.cell));
    if (!segs) return [];
    const hits = [];
    for (const s of segs) {
      const dx = s.bx - s.ax, dy = s.by - s.ay;
      const len2 = dx * dx + dy * dy;
      const mid = len2 ? ((px - s.ax) * dx + (py - s.ay) * dy) / len2 : 0;
      const t = clampFraction(mid);
      const offset = Math.hypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
      if (offset > index.radius) continue;
      const away2 = (px - (s.ax + mid * dx)) ** 2 + (py - (s.ay + mid * dy)) ** 2;
      const half = len2 ? Math.sqrt(Math.max(0, index.radius ** 2 - away2) / len2) : 0;
      const edge = (f) => ({ along: s.along + f * s.len, x: s.ax + f * dx, y: s.ay + f * dy });
      hits.push({
        along: s.along + t * s.len,
        offset,
        nx: s.nx,
        ny: s.ny,
        part: s.part,
        enter: edge(clampFraction(mid - half)),
        exit: edge(clampFraction(mid + half))
      });
    }
    hits.sort((a, b) => a.along - b.along);
    const gap = Math.max(index.radius * 4, 400);
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const lapped = (group2, hit) => hit.enter.along - group2.exit.along > 1 && distance(hit.enter, group2.enter) < distance(hit.enter, group2.exit);
    const same = (a, b) => Math.abs(a - b) < 0.01;
    const atStart = (hit, g) => same(hit.along, g.enter.along);
    const atEnd = (hit, g) => same(hit.along, g.exit.along);
    const passes = [];
    let group = null;
    for (const hit of hits) {
      const samePass = group && hit.part === group.part && hit.along - group.last <= gap && hit.nx * group.nx + hit.ny * group.ny > 0 && !lapped(group, hit);
      if (!samePass) {
        group = {
          best: hit,
          last: hit.along,
          nx: hit.nx,
          ny: hit.ny,
          part: hit.part,
          enter: hit.enter,
          exit: hit.exit,
          firstLow: hit,
          lastLow: hit
        };
        passes.push(group);
      } else {
        group.last = hit.along;
        group.exit = hit.exit;
        if (atEnd(group.firstLow, group.firstLow) && !atStart(hit, hit)) group.firstLow = hit;
        if (!atStart(hit, hit)) group.lastLow = hit;
        if (hit.offset < group.best.offset) group.best = hit;
      }
    }
    const joined = (a, b) => a && b && a.part === b.part && same(a.exit.along, b.enter.along);
    return passes.filter((g, i) => {
      const prev = passes[i - 1], next = passes[i + 1];
      if (joined(prev, g) && atStart(g.best, g) && same(prev.lastLow.along, prev.best.along)) return false;
      return !(joined(g, next) && atEnd(g.best, g) && !atStart(next.best, next) && same(next.firstLow.along, next.best.along));
    }).map(({ best }) => ({ along: best.along, offset: best.offset }));
  }
  function routeSignature(paths) {
    let h = 2166136261, n = 0;
    const mix = (v2) => {
      h = Math.imul(h ^ (v2 | 0), 16777619) >>> 0;
    };
    for (const path of paths || []) {
      mix(2147483647);
      for (const p of path || []) {
        if (!validPoint(p)) continue;
        mix(Math.round(p[0] * 1e6));
        mix(Math.round(p[1] * 1e6));
        n++;
      }
    }
    return n + ":" + h.toString(16);
  }
  function longestGap(alongs, total) {
    if (!(total > 0)) return null;
    const stops = (alongs || []).filter(Number.isFinite).map((a) => Math.max(0, Math.min(total, a))).sort((a, b) => a - b);
    let prev = 0, best = null;
    for (const at of [...stops, total]) {
      if (!best || at - prev > best.length) best = { from: prev, to: at, length: at - prev };
      prev = at;
    }
    return best;
  }
  function sliceRoute(route, from, to) {
    if (!(to > from)) return [];
    const out = [];
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (const { points, cum } of route.parts) {
      const piece = [];
      const add = (point) => {
        const last = piece[piece.length - 1];
        if (!last || last[0] !== point[0] || last[1] !== point[1]) piece.push(point);
      };
      for (let i = 1; i < points.length; i++) {
        const a = cum[i - 1], b = cum[i];
        if (b <= from || a >= to || b <= a) continue;
        if (!piece.length)
          add(a >= from ? points[i - 1] : lerp(points[i - 1], points[i], (from - a) / (b - a)));
        add(b <= to ? points[i] : lerp(points[i - 1], points[i], (to - a) / (b - a)));
      }
      if (piece.length > 1) out.push(piece);
    }
    return out;
  }
  function lngLatToTile(lng, lat, z) {
    const n = 2 ** z;
    const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat)) * RAD2;
    const x = Math.floor((lng + 180) / 360 * n);
    const y = Math.floor((1 - Math.log(Math.tan(clampedLat) + 1 / Math.cos(clampedLat)) / Math.PI) / 2 * n);
    return [Math.max(0, Math.min(n - 1, x)), Math.max(0, Math.min(n - 1, y))];
  }
  function routeTiles(route, radius, z, step = 200) {
    const tiles = /* @__PURE__ */ new Map();
    const reach = radius + step;
    const addBox = (p) => {
      const dLat = reach / M_PER_DEG_LAT;
      const dLng = dLat / Math.max(0.01, Math.cos(p[1] * RAD2));
      const [x0, y0] = lngLatToTile(p[0] - dLng, p[1] + dLat, z);
      const [x1, y1] = lngLatToTile(p[0] + dLng, p[1] - dLat, z);
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) tiles.set(x + "/" + y, [x, y]);
      }
    };
    for (const { points } of route.parts) {
      addBox(points[0]);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const steps = Math.ceil(haversine(a, b) / step);
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          addBox([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        }
      }
    }
    return [...tiles.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }

  // src/utils/route-profile.js
  var SAMPLE_STEP_M = 50;
  function resampleRoute(route, step = SAMPLE_STEP_M) {
    const samples = [];
    for (const { points, cum } of route.parts) {
      let i = 1;
      const end = cum[cum.length - 1];
      for (let at = cum[0]; ; at = end - at < step + 1 ? end : at + step) {
        while (i < cum.length - 1 && cum[i] < at) i++;
        const a = cum[i - 1], b = cum[i];
        const t = b > a ? (at - a) / (b - a) : 0;
        const p = points[i - 1], q = points[i];
        samples.push({ along: at, lng: p[0] + (q[0] - p[0]) * t, lat: p[1] + (q[1] - p[1]) * t, partStart: at === cum[0] });
        if (at >= end) break;
      }
    }
    return samples;
  }
  function smoothElevations(values, window2 = 5, { symmetric = false } = {}) {
    const half = Math.floor(window2 / 2), out = new Float64Array(values.length);
    for (let i = 0; i < values.length; i++) {
      let sum = 0, n = 0;
      const radius = symmetric ? Math.min(half, i, values.length - 1 - i) : half;
      for (let k = i - radius; k <= i + radius; k++) {
        if (k >= 0 && k < values.length && Number.isFinite(values[k])) {
          sum += values[k];
          n++;
        }
      }
      out[i] = n ? sum / n : NaN;
    }
    return out;
  }

  // src/providers/route-elevation.js
  var TILE3 = 256;
  var _tiles2 = /* @__PURE__ */ new Map();
  var TILE_CACHE_MAX = CFG.ROUTE_ELEVATION_MAX_TILES;
  function decodeTerrarium(rgba) {
    const out = new Float32Array(rgba.length / 4);
    for (let i = 0, p = 0; i < out.length; i++, p += 4) {
      out[i] = rgba[p] * 256 + rgba[p + 1] + rgba[p + 2] / 256 - 32768;
    }
    return out;
  }
  function tilePosition(lng, lat, z) {
    const n = 2 ** z;
    const r = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    return [(lng + 180) / 360 * n, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n];
  }
  var VOID_BELOW_M = -12e3;
  function sampleTile(heights, px, py) {
    const x = Math.max(0, Math.min(TILE3 - 1, px - 0.5));
    const y = Math.max(0, Math.min(TILE3 - 1, py - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const at = (cx, cy) => {
      const height = heights[cy * TILE3 + cx];
      return height > VOID_BELOW_M ? height : NaN;
    };
    const row = (cy) => fx ? at(x0, cy) * (1 - fx) + at(x0 + 1, cy) * fx : at(x0, cy);
    return fy ? row(y0) * (1 - fy) + row(y0 + 1) * fy : row(y0);
  }
  async function decodePng(buffer) {
    const bitmap = await createImageBitmap(new Blob([buffer], { type: "image/png" }));
    const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(TILE3, TILE3) : Object.assign(document.createElement("canvas"), { width: TILE3, height: TILE3 });
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    if (bitmap.close) bitmap.close();
    return ctx.getImageData(0, 0, TILE3, TILE3).data;
  }
  function gmFetchTile(url, cb) {
    const handle = gmGet(url, { responseType: "arraybuffer", timeout: 2e4 }, (err, r) => {
      if (err || !r || r.status !== 200 || !r.response) cb(err || new Error("HTTP " + (r && r.status)));
      else cb(null, r.response);
    });
    return { abort: () => gmCancel(handle) };
  }
  function cacheTile(key, heights) {
    _tiles2.delete(key);
    _tiles2.set(key, heights);
    while (_tiles2.size > TILE_CACHE_MAX) _tiles2.delete(_tiles2.keys().next().value);
  }
  function fetchRouteElevations(samples, opts, cb) {
    opts = opts || {};
    const z = opts.zoom || CFG.ROUTE_ELEVATION_ZOOM;
    const fetchTile2 = opts.fetchTile || gmFetchTile;
    const decode3 = opts.decode || ((buffer) => decodePng(buffer).then(decodeTerrarium));
    const byTile = /* @__PURE__ */ new Map();
    samples.forEach((s, i) => {
      const [fx, fy] = tilePosition(s.lng, s.lat, z);
      const key = z + "/" + Math.floor(fx) + "/" + Math.floor(fy);
      if (!byTile.has(key)) byTile.set(key, []);
      byTile.get(key).push([i, (fx - Math.floor(fx)) * TILE3, (fy - Math.floor(fy)) * TILE3]);
    });
    if (byTile.size > CFG.ROUTE_ELEVATION_MAX_TILES) {
      cb(new Error("too many elevation tiles"));
      return { cancel() {
      } };
    }
    const values = new Float64Array(samples.length).fill(NaN);
    const keys = [...byTile.keys()];
    const inflight = /* @__PURE__ */ new Set();
    let next = 0, done = 0, failed = 0, uncovered = 0, cancelled2 = false;
    const fill = (key, heights) => {
      for (const [i, px, py] of byTile.get(key)) {
        values[i] = sampleTile(heights, px, py);
        if (!Number.isFinite(values[i])) uncovered++;
      }
    };
    const finish = () => {
      if (cancelled2 || done < keys.length) return;
      cancelled2 = true;
      if (failed > keys.length / 2) cb(new Error("elevation tiles unavailable"));
      else cb(null, values, { failed, total: keys.length, uncovered });
    };
    const pump = () => {
      while (!cancelled2 && inflight.size < 4 && next < keys.length) {
        const key = keys[next++];
        const cached = _tiles2.get(key);
        if (cached) {
          _tiles2.delete(key);
          _tiles2.set(key, cached);
          fill(key, cached);
          done++;
          continue;
        }
        const [tz, tx, ty] = key.split("/");
        const url = CFG.ROUTE_ELEVATION_TILE.replace("{z}", tz).replace("{x}", tx).replace("{y}", ty);
        const slot = {};
        inflight.add(slot);
        slot.request = fetchTile2(url, (err, buffer) => {
          inflight.delete(slot);
          if (cancelled2) return;
          const settle = (heights) => {
            if (cancelled2) return;
            if (heights && heights.length === TILE3 * TILE3) {
              cacheTile(key, heights);
              fill(key, heights);
            } else failed++;
            done++;
            pump();
          };
          if (err || !buffer) {
            settle(null);
            return;
          }
          Promise.resolve().then(() => decode3(buffer)).then(settle, () => settle(null));
        });
      }
      finish();
    };
    pump();
    return {
      cancel() {
        cancelled2 = true;
        for (const slot of inflight) {
          try {
            slot.request && slot.request.abort();
          } catch (_) {
          }
        }
        inflight.clear();
      }
    };
  }

  // src/lidar/route-heights.js
  var SIZE6 = 256;
  var MAX_TILES = 1e3;
  function pixel(position) {
    const p = position * SIZE6, nearest = Math.round(p);
    return Math.abs(p - nearest) < 1e-8 ? nearest : p;
  }
  function sample2({ heights, width }, x, y) {
    const col = Math.floor(x), row = Math.floor(y);
    const i = (row + TERRAIN_PAD) * width + col + TERRAIN_PAD;
    const fx = x - col, fy = y - row;
    const across = (j) => fx === 0 ? heights[j] : (1 - fx) * heights[j] + fx * heights[j + 1];
    const metres = fy === 0 ? across(i) : (1 - fy) * across(i) + fy * across(i + width);
    return Number.isFinite(metres) ? metres : null;
  }
  async function sampleProfileHeights(samples, source, survey, signal, progress, onTileFailure) {
    const parts = [];
    for (const sample3 of samples) {
      if (sample3.partStart || !parts.length) parts.push([]);
      parts[parts.length - 1].push([sample3.lng, sample3.lat]);
    }
    const values = new Float64Array(samples.length).fill(NaN);
    if (!samples.length) return values;
    const grouped = await sampleRouteHeights(parts, source, survey, signal, progress, onTileFailure);
    let i = 0;
    for (const part of grouped)
      for (const point of part) values[i++] = point[2] ?? NaN;
    return values;
  }
  async function sampleClimbProfile(samples, source, survey, signal, progress) {
    let failed = 0, failedSamples = 0, total = 0;
    const values = await sampleProfileHeights(samples, source, survey, signal, (done, count) => {
      total = count;
      progress?.(done, count);
    }, (count) => {
      failed++;
      failedSamples += count;
    });
    const missing = values.reduce((n, h) => n + Number(!Number.isFinite(h)), 0);
    return { values, failed, total, uncovered: missing - failedSamples };
  }
  async function sampleRouteHeights(parts, source, survey, signal, progress, onTileFailure) {
    signal?.throwIfAborted();
    const [west, south, east, north] = TERRAIN_BOUNDS;
    const jobs = /* @__PURE__ */ new Map();
    const result = parts.map((part) => part.map(([lng, lat]) => {
      const point = [lng, lat, null];
      if (!(lng >= west && lng <= east && lat >= south && lat <= north)) return point;
      const [px, py] = tilePosition(lng, lat, TERRAIN_ZOOM).map(pixel);
      const x = Math.floor(px / SIZE6), y = Math.floor(py / SIZE6);
      const key = x + "/" + y;
      if (!jobs.has(key)) {
        if (jobs.size >= MAX_TILES) throw new RangeError("Route exceeds 1000 terrain tiles");
        jobs.set(key, { tile: { x, y, z: TERRAIN_ZOOM }, samples: [] });
      }
      jobs.get(key).samples.push([point, px - x * SIZE6, py - y * SIZE6]);
      return point;
    }));
    const pending = jobs.values();
    let done = 0, failed = false, consecutiveFailures = 0;
    progress?.(0, jobs.size);
    async function worker() {
      try {
        for (const { tile, samples } of pending) {
          if (failed) return;
          signal?.throwIfAborted();
          let data;
          try {
            data = await source.load(tile, survey, signal);
            consecutiveFailures = 0;
          } catch (error) {
            signal?.throwIfAborted();
            if (failed) return;
            if (!onTileFailure || error?.name === "AbortError" || ++consecutiveFailures >= 4) throw error;
            onTileFailure(samples.length);
            progress?.(++done, jobs.size);
            continue;
          }
          if (failed) return;
          signal?.throwIfAborted();
          for (const [point, x, y] of samples) point[2] = sample2(data, x, y);
          progress?.(++done, jobs.size);
        }
      } catch (error) {
        failed = true;
        throw error;
      }
    }
    await Promise.all([worker(), worker()]);
    signal?.throwIfAborted();
    return result;
  }

  // src/lidar/coverage.js
  var COVERAGE_STEP_M = 5;
  var MAX_COVERAGE_SAMPLES = 1e5;
  function summarizeCoverage(samples, heights) {
    if (!samples || !heights || samples.length !== heights.length)
      throw new RangeError("Coverage samples do not match heights");
    let total = 0, covered = 0;
    const gaps = [];
    let start = 0;
    const finishPart = (end) => {
      let gapFrom = null;
      for (let j = start + 1; j < end; j++) {
        const a = samples[j - 1], b = samples[j];
        const distance = b.along - a.along;
        if (!(distance > 0)) continue;
        total += distance;
        const ground = Number.isFinite(heights[j - 1]) && Number.isFinite(heights[j]);
        if (ground) {
          covered += distance;
          if (gapFrom != null) {
            gaps.push({ from: gapFrom, to: a.along, length: a.along - gapFrom });
            gapFrom = null;
          }
        } else if (gapFrom == null) gapFrom = a.along;
      }
      if (gapFrom != null) gaps.push({ from: gapFrom, to: samples[end - 1].along, length: samples[end - 1].along - gapFrom });
      start = end;
    };
    for (let i = 1; i <= samples.length; i++) {
      if (i === samples.length || samples[i].partStart) finishPart(i);
    }
    const missing = Math.max(0, total - covered);
    const raw = total > 0 ? covered / total * 100 : 0;
    const percent = total > 0 && missing === 0 ? 100 : Math.max(0, Math.min(99.9, Math.round(raw * 10) / 10));
    return { total, covered, missing, percent, gaps: gaps.filter((g) => g.length > 0) };
  }
  async function checkRouteCoverage(paths, source, survey, signal, progress) {
    const route = measureRoute(routeParts(paths, 0));
    if (!(route.total > 0)) throw new RangeError("No route to check");
    let maxSamples = 0;
    for (const { cum } of route.parts) maxSamples += Math.floor((cum[cum.length - 1] - cum[0]) / COVERAGE_STEP_M) + 2;
    if (maxSamples > MAX_COVERAGE_SAMPLES) throw new RangeError("Route exceeds coverage limit");
    const samples = resampleRoute(route, COVERAGE_STEP_M);
    if (samples.length > MAX_COVERAGE_SAMPLES) throw new RangeError("Route exceeds coverage limit");
    const heights = await sampleProfileHeights(samples, source, survey, signal, progress);
    return summarizeCoverage(samples, heights);
  }
  function formatCoverage(result, metric = true) {
    if (!result || !(result.total > 0)) return "No route to check.";
    const unit = metric ? 1e3 : 1609.344;
    const units = metric ? ["km", "m"] : ["mi", "ft"];
    const distance = (metres) => {
      const value = metres / unit;
      if (value >= 1) return `${value.toFixed(1)} ${units[0]}`;
      const rounded = Math.round(metric ? metres : metres * 3.28084);
      return `${rounded || (metres > 0 ? "<1" : 0)} ${units[1]}`;
    };
    const range = (gap) => {
      const long = gap.to >= unit;
      const scale = long ? 1 / unit : metric ? 1 : 3.28084;
      const digits = long ? gap.to - gap.from < 0.02 * unit ? 3 : 2 : 0;
      const from = (gap.from * scale).toFixed(digits), to = (gap.to * scale).toFixed(digits);
      return `${from === to ? from : `${from}–${to}`} ${units[long ? 0 : 1]}`;
    };
    const percent = result.covered > 0 && result.percent === 0 ? "<0.1" : result.percent;
    const text = [`${percent}% covered`];
    if (!result.gaps.length) text.push(distance(result.total));
    else if (!(result.covered > 0)) text.push("no LiDAR heights on this route");
    else {
      const ranges = result.gaps.slice(0, 2).map(range);
      const more = result.gaps.length > 2 ? ` +${result.gaps.length - 2} more` : "";
      text.push(`${distance(result.missing)} missing at ${ranges.join(", ")}${more}`);
    }
    return text.join(" · ");
  }
  function plannerMetric() {
    try {
      const page = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
      const plan = page.leafletPlan;
      return !plan || plan.unitsMetric !== false;
    } catch (_) {
      return true;
    }
  }
  function bindCoverage(root, settings, source) {
    const button = root.getElementById("coverage"), note = root.getElementById("coverageNote");
    let job = null, result = null, resultKey = null, watch = null;
    const stopWatch = () => {
      if (watch != null) clearInterval(watch);
      watch = null;
    };
    const reset = (message) => {
      job?.abort();
      job = null;
      stopWatch();
      result = resultKey = null;
      button.textContent = "Check coverage";
      note.textContent = message || `Coverage · ${root.getElementById("survey").selectedOptions[0].textContent}`;
    };
    const watchResult = () => {
      stopWatch();
      watch = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        if (root.getElementById("body").hidden) return;
        if (resultKey != null && routeSignature(_dwGetRoutePaths()) !== resultKey)
          return reset("Route changed. Check again.");
        if (!result) return;
        const text = formatCoverage(result, plannerMetric());
        if (note.textContent !== text) note.textContent = text;
      }, 1500);
    };
    reset();
    button.onclick = async () => {
      if (job) return reset("Coverage check cancelled.");
      stopWatch();
      result = resultKey = null;
      const paths = _dwGetRoutePaths();
      const key = routeSignature(paths);
      const controller = job = new AbortController();
      const { signal } = controller;
      button.textContent = "Cancel";
      try {
        if (!routeParts(paths, 0).length) return reset("Draw or open a route first.");
        note.textContent = "Checking coverage…";
        const checked = await checkRouteCoverage(paths, source, settings.survey, signal, (done, total) => {
          if (!signal.aborted) note.textContent = total ? `Checking coverage · ${done} of ${total} tiles` : "Checking coverage…";
        });
        if (signal.aborted) return;
        if (job === controller) job = null;
        if (key !== routeSignature(_dwGetRoutePaths())) return reset("Route changed. Check coverage again.");
        result = checked;
        resultKey = key;
        note.textContent = formatCoverage(result, plannerMetric());
        button.textContent = "Check again";
        watchResult();
      } catch (error) {
        if (!signal.aborted) reset(error instanceof RangeError ? "Route too long. Check a shorter section." : "Couldn’t check coverage. Try again.");
      }
    };
    return reset;
  }

  // src/lidar/gpx.js
  function routeSamples(paths) {
    let remaining = 1e5;
    return routeParts(paths, 0).map((points) => {
      const samples = [points[0]];
      remaining--;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const steps = Math.max(1, Math.ceil(haversine(a, b) / 5));
        if ((remaining -= steps) < 0) throw new RangeError("Route too long");
        for (let j = 1; j < steps; j++) {
          const t = j / steps;
          samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        }
        samples.push(b);
      }
      return samples;
    });
  }
  function routeGpx(parts, survey) {
    const name = survey === "latest" ? "Service mosaic" : survey;
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="dynamicWatch – Map Layers &amp; Overlays" xmlns="http://www.topografix.com/GPX/1/1">',
      "<trk><name>Planned route</name>",
      esc`<src>Queensland DEM Time Series · ${name} · © State of Queensland · CC BY-NC</src>`
    ];
    let missing = 0, total = 0;
    for (const part of parts) {
      lines.push("<trkseg>");
      for (const [lng, lat, height] of part) {
        total++;
        const point = `<trkpt lat="${lat.toFixed(8)}" lon="${lng.toFixed(8)}"`;
        if (Number.isFinite(height)) lines.push(`${point}><ele>${height.toFixed(2)}</ele></trkpt>`);
        else {
          missing++;
          lines.push(`${point}/>`);
        }
      }
      lines.push("</trkseg>");
    }
    lines.push("</trk></gpx>");
    return { xml: lines.join("\n"), missing, total };
  }
  function bindGpx(root, settings, source) {
    const button = root.getElementById("gpx"), note = root.getElementById("gpxNote");
    let job, ready;
    function reset(message) {
      job?.abort();
      job = ready = null;
      button.textContent = "Export GPX";
      note.textContent = message || `Elevation · ${root.getElementById("survey").selectedOptions[0].textContent}`;
    }
    reset();
    button.onclick = async () => {
      if (job) return reset("Export cancelled.");
      const paths = _dwGetRoutePaths();
      const key = routeSignature(paths), survey = settings.survey;
      if (ready) {
        if (key !== ready.key || survey !== ready.survey) return reset("Route or survey changed. Export again.");
        const link = document.createElement("a");
        link.download = "route-lidar.gpx";
        link.href = URL.createObjectURL(new Blob([ready.xml], { type: "application/gpx+xml" }));
        root.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 6e4);
        return reset();
      }
      job = new AbortController();
      const { signal } = job;
      try {
        const parts = routeSamples(paths);
        if (!parts.length) return reset("Draw or open a route first.");
        button.textContent = "Cancel";
        const sampled = await sampleRouteHeights(parts, source, survey, signal, (done, total2) => {
          if (!signal.aborted) note.textContent = `Reading terrain · ${done} of ${total2} tiles`;
        });
        if (signal.aborted) return;
        if (key !== routeSignature(_dwGetRoutePaths())) return reset("Route changed. Export again.");
        const { xml, missing, total } = routeGpx(sampled, survey);
        if (missing === total) return reset("No heights on this route. Try another survey.");
        job = null;
        ready = { xml, key, survey };
        button.textContent = "Download GPX";
        note.textContent = missing ? `${missing} of ${total} points have no elevation.` : `${total} points with elevation`;
      } catch (error) {
        if (!signal.aborted) reset(error instanceof RangeError ? "Route too long. Export a shorter section." : "Couldn’t load route heights. Try again.");
      }
    };
    return reset;
  }

  // src/lidar/panel.js
  function photoNote(list, value, label) {
    const chosen = value ? label || value : "";
    if (!list.length) return chosen ? `No photos found here. Keeping ${chosen}.` : "No photos found at this point.";
    if (value && value !== "latest" && !list.some((item) => item.id === value))
      return `Keeping ${chosen} (not listed here). Pick another or gaps show terrain.`;
    return "";
  }
  function makePanel(map, settings, actions, source) {
    const host = document.createElement("div");
    host.className = "dw-lidar-panel";
    host.style.cssText = "order:1;width:390px;min-height:0;display:flex;container-type:inline-size";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
		<style>
			* { box-sizing:border-box }
			section { width:100%;color:#222;font-size:12px;line-height:1.4;
				text-align:left;display:flex;flex-direction:column;overflow:hidden }
			header,.row,label,nav { display:flex;gap:7px;align-items:center }
			header { padding:4px 6px;flex:none }
			button,select { font:inherit;color:#333;background:#fff;border:1px solid #ccc;
				border-radius:4px;padding:5px 8px;min-width:0;min-height:30px;cursor:pointer }
			button:hover { background:#e6e6e6;border-color:#adadad }
			button:disabled { opacity:.55;cursor:default }
			header button,nav button,#mode { background:transparent;border:0;padding:2px 5px;min-height:26px }
			#fold { font-weight:700;white-space:nowrap }
			#fold::after { content:"";display:inline-block;border:4px solid transparent;border-top-color:currentColor;vertical-align:-2px;margin-left:5px }
			#fold[aria-expanded=true]::after { transform:rotate(180deg);vertical-align:2px }
			#close { font-size:18px;line-height:1;color:#555;width:26px }
			#mode { flex:none;width:99px;cursor:pointer }
			header label { margin:0;flex:1;min-width:0;font-size:11px }
			header label span,header output { flex:none;width:auto }
			header input { width:0 }
			header button:hover,#mode:hover,nav button:hover { background:#eee }
			nav { gap:2px;border-bottom:1px solid #ddd;padding:0 0 3px }
			nav button { flex:auto;white-space:nowrap }
			nav button[aria-pressed=true],#fold[aria-expanded=true] { color:var(--accent,#337ab7);background:rgba(0,0,0,.055);font-weight:600 }
			#body { padding:4px 10px 6px;overflow:auto;overscroll-behavior:contain;min-height:0;border-top:1px solid #ddd }
			label,.row { margin:7px 0 }
			.row label { margin:0 }
			label span { flex:0 0 55px }
			select,input[type=range] { flex:1;min-width:0 }
			input { accent-color:var(--accent,#337ab7);margin:0;cursor:pointer }
			#light label { min-height:20px;margin:4px 0 }
			output { width:40px;text-align:right;font-variant-numeric:tabular-nums }
			#notice,small,summary { font-size:11.5px;color:#555 }
			small { display:block }
			summary { cursor:pointer }
			details { margin-top:6px }
			#notice { margin-top:5px }
			.route-tools { border-top:1px solid #ddd;padding-top:6px;margin-top:5px;display:flex;flex-direction:column;gap:5px }
			.route-tools .row { margin:0;gap:8px }
			#coverage,#gpx { flex:none }
			#coverageNote,#gpxNote { flex:1;min-width:0;overflow-wrap:anywhere }
			#hint { font-size:11px;color:#555;padding:0 8px 5px }
			#retry { margin:4px }
			#fold[data-alert] { color:#a23d19 }
			#fold[data-alert]::before { content:"! ";font-weight:bold }
			#notice:empty,[hidden] { display:none!important }
			input[type=checkbox] { width:15px;height:15px }
			#warning { padding:6px;background:#fcf8e3;color:#795b25;border-radius:4px }
			@container (max-width:350px) {
				header,nav,.row { gap:3px }
				header output,header label span { display:none }
				header button,#mode,nav button { font-size:11px;padding:2px }
				#mode { width:84px }
				#body { padding:4px 6px 6px }
				#body select,#body button { padding-inline:3px }
				#body label span { flex-basis:56px }
				.row { flex-wrap:wrap }
				.row select { flex-basis:76px }
				#survey { flex-basis:100px }
				#surveyLabel { display:none }
			}
			@media (pointer:coarse) {
				button,select,label,header button,#mode,nav button,#light label { min-height:34px }
			}
		</style>
		<section aria-label="Queensland LiDAR">
			<header>
				<button id="fold" aria-expanded="false" aria-controls="body" title="LiDAR settings">LiDAR</button>
				<select id="mode" aria-label="Surface">
					<option value="shade">Hillshade</option><option value="relief">Local relief</option>
					<option value="slope">Slope</option>
				</select>
				<div id="opacitySlot" style="display:contents"></div>
				<button id="close" aria-label="Remove LiDAR layer" title="Remove LiDAR layer">×</button>
			</header>
			<div id="hint" hidden></div>
			<div id="body" hidden>
				<nav aria-label="LiDAR settings">
					<button id="lightTab" aria-controls="light">Lighting</button>
					<button id="compareTab" aria-controls="compare">Compare</button>
					<button id="tracksTab" aria-controls="paths">Lost Tracks</button>
				</nav>
				<div id="light"></div>
				<div id="compare" hidden>
				<div class="row"><label id="surveyLabel" for="survey"><span>Survey</span></label><select aria-label="Elevation survey" id="survey">
					<option value="latest">Service mosaic</option>
				</select><button id="find" title="Find surveys at the centre of this view">Years here</button></div>
				<small id="surveyNote"></small>
				<label><span>Compare</span><select id="comparison">
					<option value="none">Terrain only</option>
					<option value="difference">Height difference</option>
					<option value="aerial">Aerial photo</option>
					<option value="sheet" disabled>Aligned map sheet</option>
				</select></label>
				<label id="referenceRow" hidden><span>Against</span><select id="reference">
					<option value="">Choose survey</option>
				</select></label>
				<div class="row" id="photoRow" hidden>
					<select id="aerial" aria-label="Aerial capture"><option value="">Choose photo</option></select>
					<button id="findPhotos">Find photos</button>
				</div>
				<small id="compareNote"></small>
				</div>
				<div id="paths" hidden>
				<label><input id="tracks" type="checkbox">Lost Tracks · possible benches</label>
				<label id="roadRow" hidden><input id="hideRoads" type="checkbox">Hide near mapped QLD roads</label>
				<small id="warning" hidden>Experimental terrain clues only. Not verified paths or access. Zoom in for detail.</small>
				</div>
				<div id="notice" role="status"></div>
				<div class="route-tools">
					<div class="row">
						<button id="coverage" type="button" aria-describedby="coverageNote">Check coverage</button>
						<small id="coverageNote" role="status"></small>
					</div>
					<div class="row">
						<button id="gpx" type="button" aria-describedby="gpxNote">Export GPX</button>
						<small id="gpxNote" role="status"></small>
					</div>
				</div>
				<details><summary>© State of Queensland · CC BY-NC</summary>
					<small>Derived from Queensland DEM Time Series, Aerial Ortho, Roads and Tracks and historical sheets. Includes material © State of Queensland
					(Department of Natural Resources and Mines, Manufacturing, and Regional and Rural Development);
					© Commonwealth of Australia (Geoscience Australia, The Australian Hydrographic Office);
					© www.deepreef.org ${(/* @__PURE__ */ new Date()).getFullYear()}. Survey coverage and resolution vary.
					In consideration of the State of Queensland permitting use of this data you acknowledge and agree
					that the State gives no warranty in relation to the data (including accuracy, reliability, completeness,
					currency or suitability) and accepts no liability (including without limitation, liability in negligence)
					for any loss, damage or costs (including consequential damage) relating to any use of the data.</small>
				</details>
			</div>
			<button id="retry" hidden>Retry missing tiles</button>
		</section>`;
    const el = (id) => root.getElementById(id);
    for (const name of ["pointerdown", "mousedown", "dblclick", "click", "wheel", "touchstart", "contextmenu", "keydown"]) {
      host.addEventListener(name, (e) => e.stopPropagation());
    }
    const detach = mountMapBar(map, host);
    const sample3 = document.createElement("button");
    sample3.className = "btn btn-primary";
    sample3.style.display = "none";
    host.appendChild(sample3);
    const accent = getComputedStyle(sample3).backgroundColor;
    if (getComputedStyle(sample3).color === "rgb(255, 255, 255)" && accent !== "rgba(0, 0, 0, 0)")
      host.style.setProperty("--accent", accent);
    sample3.remove();
    const narrow = () => map.getSize().x < 1024;
    const open = (value, notify = true) => {
      const was = !el("body").hidden;
      el("body").hidden = !value;
      el("hint").hidden = value || !el("hint").textContent;
      el("fold").setAttribute("aria-expanded", String(value));
      map.getContainer().classList.toggle("dw-lidar-panel-open", value);
      if (notify && value && !was && narrow())
        map.fire("dw:panel-opened", { panel: "lidar" });
    };
    const onOtherPanel = (e) => {
      if (e.panel !== "lidar" && narrow() && !el("body").hidden) open(false, false);
    };
    map.on("dw:panel-opened", onOtherPanel);
    el("fold").onclick = () => open(el("body").hidden);
    const outside = (e) => {
      if (!e.composedPath().includes(host)) open(false);
    };
    map.getContainer().addEventListener("pointerdown", outside, true);
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        open(false);
        el("fold").focus();
      }
    });
    const tabs = root.querySelectorAll("nav button");
    for (const tab of tabs) tab.onclick = () => {
      for (const item of tabs) {
        item.setAttribute("aria-pressed", String(item === tab));
        el(item.getAttribute("aria-controls")).hidden = item !== tab;
      }
    };
    el("lightTab").onclick();
    el("close").onclick = actions.remove;
    el("find").onclick = actions.listSurveys;
    el("findPhotos").onclick = actions.listPhotos;
    el("retry").onclick = actions.retry;
    function choices(key, list) {
      const select = el(key), value = settings[key];
      select.length = 1;
      for (const item of list) select.add(new Option(item.label, item.id));
      if (value && value !== "latest" && !list.some((item) => item.id === value))
        select.add(new Option(settings[key + "Label"] || value, value));
      select.value = value;
    }
    function explain() {
      const { comparison, survey, reference } = settings;
      el("referenceRow").hidden = comparison !== "difference";
      el("photoRow").hidden = comparison !== "aerial";
      el("blend").parentNode.hidden = comparison === "none";
      el("compareNote").textContent = comparison === "difference" ? survey === "latest" || !reference || survey === reference ? "Use Years here and choose two different named surveys." : "Selected ground vs Against: orange higher, blue lower. Colour starts at 25 cm, strongest at 2 m. Survey error can look like change." : comparison === "sheet" ? "Uses the active sheet’s control points. Check alignment against landmarks." : comparison === "aerial" ? "Find photos at the view centre. Gaps show terrain." : el("comparison").querySelector('[value="sheet"]').disabled ? "Align a Historic Map Sheet in 2D to compare it here." : "";
    }
    for (const key of ["survey", "reference", "aerial"]) choices(key, []);
    const resetGpx = bindGpx(root, settings, source);
    const resetCoverage = bindCoverage(root, settings, source);
    for (const key of ["mode", "survey", "comparison", "reference", "aerial"]) {
      el(key).value = settings[key];
      el(key).onchange = () => {
        settings[key + "Label"] = el(key).selectedOptions[0].textContent;
        actions.change(key, el(key).value);
        if (key === "survey") {
          resetGpx();
          resetCoverage();
        }
        explain();
        if (key === "comparison" && settings.comparison === "aerial" && !settings.aerial) actions.listPhotos();
        if (key === "comparison" && settings.comparison === "difference" && el("survey").length === 1) actions.listSurveys();
      };
    }
    for (const [key, title, min, max, step, unit] of [
      ["blend", "Blend", 0, 100, 5, "%"],
      ["azimuth", "Light", 0, 360, 5, "°"],
      ["altitude", "Sun angle", 5, 85, 5, "°"],
      ["exaggeration", "Height", 1, 4, 0.25, "×"],
      ["opacity", "Opacity", 0, 100, 5, "%"]
    ]) {
      const label = document.createElement("label");
      label.innerHTML = `<span>${title}</span><input id="${key}" aria-label="${title}" type="range" min="${min}" max="${max}"
			step="${step}" value="${settings[key]}"><output>${settings[key]}${unit}</output>`;
      el(key === "opacity" ? "opacitySlot" : key === "blend" ? "compare" : "light").appendChild(label);
      el(key).oninput = () => {
        const value = Number(el(key).value);
        label.querySelector("output").value = `${value}${unit}`;
        actions.change(key, value);
      };
    }
    el("hideRoads").checked = settings.hideRoads;
    el("hideRoads").onchange = () => actions.change("hideRoads", el("hideRoads").checked);
    el("roadRow").hidden = el("warning").hidden = !(el("tracks").checked = settings.tracks);
    el("tracks").onchange = () => {
      el("roadRow").hidden = el("warning").hidden = !el("tracks").checked;
      actions.change("tracks", el("tracks").checked);
    };
    return {
      sheet(available) {
        el("comparison").querySelector('[value="sheet"]').disabled = !available;
        if (!available && settings.comparison === "sheet") {
          el("comparison").value = "none";
          actions.change("comparison", "none");
        }
        explain();
      },
      photoBusy(busy) {
        el("findPhotos").disabled = busy;
        el("findPhotos").textContent = busy ? "Finding…" : "Find photos";
      },
      photoError() {
        if (settings.comparison === "aerial")
          el("compareNote").textContent = "Photo lookup failed. Try Find photos again.";
      },
      photos(list) {
        if (settings.comparison !== "aerial") return;
        choices("aerial", list);
        const chosen = settings.aerial ? el("aerial").selectedOptions[0]?.textContent : "";
        const note = photoNote(list, settings.aerial, chosen);
        if (note) el("compareNote").textContent = note;
        else explain();
      },
      hint(text) {
        this.status(text, false, true);
      },
      status(text, failed = false, hint = false) {
        if (el("notice").textContent !== text) el("notice").textContent = text;
        el("hint").textContent = hint ? text : "";
        el("hint").hidden = !el("body").hidden || !hint;
        el("fold").title = text ? `LiDAR settings · ${text}` : "LiDAR settings";
        el("fold").toggleAttribute("data-alert", failed);
        el("retry").hidden = !failed;
      },
      searching(busy) {
        el("find").disabled = busy;
        el("find").textContent = busy ? "Finding…" : "Years here";
      },
      searchError() {
        el("surveyNote").textContent = "Could not load survey years. Try again.";
      },
      surveys(list) {
        choices("survey", list);
        choices("reference", list);
        el("surveyNote").textContent = list.length ? "Named surveys stay pinned. Refresh years after panning." : "No surveys found at this point.";
      },
      remove() {
        resetCoverage();
        resetGpx();
        map.off("dw:panel-opened", onOtherPanel);
        map.getContainer().classList.remove("dw-lidar-panel-open");
        map.getContainer().removeEventListener("pointerdown", outside, true);
        detach();
      }
    };
  }

  // src/lidar/layer.js
  var LidarProvider = class {
    create() {
      const settings = {
        survey: "latest",
        azimuth: 315,
        altitude: 35,
        exaggeration: 1,
        mode: "shade",
        tracks: false,
        opacity: 100,
        comparison: "none",
        aerial: "",
        reference: "",
        blend: 65,
        hideRoads: false,
        sheetVersion: 0
      };
      const source = createTerrainSource();
      const terrain = { bounds: TERRAIN_BOUNDS, minzoom: 12, maxzoom: TERRAIN_ZOOM };
      const [west, south, east, north] = terrain.bounds;
      const bounds = L.latLngBounds([south, west], [north, east]);
      const tiles = /* @__PURE__ */ new Map();
      let panel, lookup, photoLookup, observer, paintFrame, map, reload;
      let active = false;
      let warning = "";
      const in3d = () => map?.getContainer().classList.contains("dw-3d-active");
      const pending = /* @__PURE__ */ new Set();
      const touch = L.Browser.mobile || globalThis.matchMedia?.("(pointer: coarse)").matches;
      let dragging = false, speedLimit;
      function startDrag() {
        if (!map.hasLayer(grid)) return;
        dragging = true;
        const opts = map.options;
        const distance = grid.isLoading() || pending.size ? 0 : 96;
        const cap = Math.sqrt(2 * distance * opts.inertiaDeceleration * opts.easeLinearity);
        if (opts.inertia && cap < opts.inertiaMaxSpeed) {
          speedLimit = { previous: opts.inertiaMaxSpeed, cap };
          opts.inertiaMaxSpeed = cap;
        }
      }
      function endDrag() {
        dragging = false;
        if (pending.size) paintFrame ?? (paintFrame = requestAnimationFrame(paint));
      }
      function restoreSpeed() {
        if (speedLimit && map.options.inertiaMaxSpeed === speedLimit.cap)
          map.options.inertiaMaxSpeed = speedLimit.previous;
        speedLimit = null;
      }
      function status() {
        if (!map) return;
        const waiting2 = [...tiles.values()].filter((t) => t.done && !t.error).length;
        const failed = [...tiles.values()].some((t) => t.error);
        const visible = [...tiles.values()].filter((t) => t.covered);
        let text = "";
        if (map.getContainer().classList.contains("dw-vex-perspective-active")) return panel.hint("Return to the flat map to explore LiDAR.");
        if (!bounds.intersects(map.getBounds())) return panel.hint("Outside Queensland coverage.");
        if (map.getZoom() < terrain.minzoom) return panel.hint(`Zoom in to level ${terrain.minzoom} to load terrain.`);
        else if (in3d() && warning) return panel.status(warning, warning.includes("failed"));
        else if (waiting2) text = `Loading terrain · ${waiting2} tiles left`;
        else if (failed) text = "Some tiles failed. Retry or choose another survey.";
        else if (tiles.size && !visible.length) return panel.hint("No heights here. Try another survey.");
        else if (settings.tracks && map.getZoom() < terrain.maxzoom) text = `Zoom in to level ${terrain.maxzoom} for possible benches.`;
        else if (visible.length) text = `Grid spacing ≈ ${visible[0].data.step.toFixed(1)} m`;
        const extra = comparisonStatus(tiles.values());
        panel.status(extra || text, failed || extra.includes("failed"));
      }
      function paint() {
        paintFrame = null;
        if (dragging) return;
        const start = performance.now();
        for (const canvas of pending) {
          pending.delete(canvas);
          const tile = tiles.get(canvas);
          if (!tile?.data) continue;
          try {
            if (!tile.analysis && showTracks(settings, tile.resources, tile.data.step)) {
              tile.analysis = prepareTracks(tile.data, tile.abort.signal);
              tile.analysis?.then(() => {
                tile.analysis = null;
                if (!tile.abort.signal.aborted && settings.tracks) enqueue(canvas);
              });
            }
            const draw = tile.analysis ? { ...settings, tracks: false } : settings;
            const rgba = renderTerrain(tile.data, draw, false, tile.resources);
            canvas.getContext("2d").putImageData(new ImageData(rgba, 256, 256), 0, 0);
            tile.done?.(null, canvas);
          } catch (err) {
            tile.error = true;
            tile.done?.(err, canvas);
          }
          tile.done = null;
          if (touch || performance.now() - start >= 9) break;
        }
        if (pending.size) paintFrame ?? (paintFrame = requestAnimationFrame(paint));
        status();
      }
      function enqueue(canvas) {
        pending.add(canvas);
        if (!dragging) paintFrame ?? (paintFrame = requestAnimationFrame(paint));
      }
      function forget(canvas) {
        const tile = tiles.get(canvas);
        if (tile) {
          tile.abort.abort();
          clearComparison(tile);
        }
        tiles.delete(canvas);
        pending.delete(canvas);
      }
      const Grid = L.GridLayer.extend({
        createTile(coords, done) {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 256;
          const tile = { x: coords.x, y: coords.y, z: coords.z, abort: new AbortController(), done };
          tiles.set(canvas, tile);
          source.load(coords, settings.survey, tile.abort.signal).then((data) => {
            if (tile.abort.signal.aborted) return;
            tile.data = data;
            tile.covered = hasGround(data);
            if (!tile.covered) {
              tile.done = null;
              done(null, canvas);
              status();
              return;
            }
            syncComparison(map, source, tile, settings, () => enqueue(canvas));
            enqueue(canvas);
          }).catch((err) => {
            if (tile.abort.signal.aborted) return;
            tile.error = true;
            done(err, canvas);
            status();
          });
          return canvas;
        }
      });
      const grid = new Grid({
        bounds,
        noWrap: true,
        minZoom: terrain.minzoom,
        maxNativeZoom: terrain.maxzoom,
        updateWhenIdle: true,
        updateWhenZooming: false,
        keepBuffer: 1,
        className: "dw-lidar-grid",
        pane: "dwLidarPane"
      });
      grid.on("tileunload", (e) => forget(e.tile));
      grid.on("loading load", status);
      function moved() {
        const enabled = bounds.contains(map.getCenter()) && map.getZoom() >= terrain.minzoom;
        if (terrain.enabled !== enabled) {
          terrain.enabled = enabled;
          if (in3d()) layer.fire("terrainchange");
        }
        status();
      }
      function updateCacheLimit() {
        source.set3dComparison(settings.survey, in3d() && referenceSurvey(settings), map.getSize());
      }
      function sync() {
        if (!map) return;
        const hidden = in3d() || map.getContainer().classList.contains("dw-vex-perspective-active");
        updateCacheLimit();
        map.getContainer().classList.toggle("dw-lidar-sheet", !hidden && settings.comparison === "sheet");
        if (hidden) grid.remove();
        else if (!map.hasLayer(grid)) grid.addTo(map);
        status();
      }
      function report(text) {
        if (!in3d() || warning.includes("failed")) return;
        warning = text;
        status();
      }
      function refresh(key) {
        const current = { ...settings };
        terrain.exaggeration = current.exaggeration;
        layer.options.opacity = current.opacity / 100;
        if (key !== "opacity") {
          warning = "";
          dwUnregisterMbLayer(layer);
          dwRegisterMbLayer(layer, (z, x, y, signal) => reliefPng(map, source, { z, x, y }, current, signal, report));
        }
        if (!terrain._dwMbKey || key === "survey" || key === "retry") {
          dwUnregisterMbLayer(terrain);
          dwRegisterMbLayer(terrain, async (z, x, y, signal) => {
            try {
              const png = await elevationPng(await source.load({ z, x, y }, current.survey, signal));
              if (!png && !signal.aborted) report("Partial coverage · some heights unavailable");
              return png;
            } catch (err) {
              if (!signal.aborted) report("Terrain tile failed · retry or choose another survey");
              throw err;
            }
          });
        }
        if (in3d()) layer.fire("terrainchange");
      }
      function change(key, value) {
        if (key === "comparison" && value !== "aerial" && photoLookup) {
          photoLookup.abort();
          photoLookup = null;
          panel?.photoBusy(false);
        }
        settings[key] = value;
        if (key === "survey" && active) map?.fire("dw:lidar-elevation");
        if (key === "comparison" || key === "reference" || key === "survey") sync();
        if (key === "opacity") grid.setOpacity(value / 100);
        else if (key === "survey") {
          if (map.hasLayer(grid)) grid.redraw();
        } else for (const [canvas, tile] of tiles) if (tile.covered) {
          syncComparison(map, source, tile, settings, () => enqueue(canvas));
          enqueue(canvas);
        }
        if (key !== "opacity") clearTimeout(reload);
        if (in3d() && ["blend", "azimuth", "altitude", "exaggeration"].includes(key))
          reload = setTimeout(() => refresh(key), 100);
        else refresh(key);
        status();
      }
      function sheetChanged() {
        panel.sheet(hasSheet(map));
        if (settings.comparison === "sheet") change("sheetVersion", settings.sheetVersion + 1);
      }
      async function listPhotos() {
        photoLookup?.abort();
        photoLookup = new AbortController();
        const { signal } = photoLookup;
        const centre = map.getCenter();
        panel.photoBusy(true);
        try {
          const found = await aerialsAt(centre.lat, centre.lng, signal);
          if (!signal.aborted) panel.photos(found);
        } catch (_) {
          if (!signal.aborted) panel.photoError();
        } finally {
          if (!signal.aborted) panel.photoBusy(false);
        }
      }
      async function listSurveys() {
        lookup?.abort();
        lookup = new AbortController();
        const { signal } = lookup;
        const centre = map.getCenter();
        panel.searching(true);
        try {
          const found = await surveysAt(centre.lat, centre.lng, signal);
          if (!signal.aborted) panel.surveys(found);
        } catch (_) {
          if (!signal.aborted) panel.searchError();
        } finally {
          if (!signal.aborted) panel.searching(false);
        }
      }
      const Layer = L.Layer.extend({
        options: { pane: grid.options.pane, maxNativeZoom: terrain.maxzoom },
        _dwMbTerrain: terrain,
        _dwMb3DReloadOn: ["terrainchange"],
        // Route tooling reads the survey shown on the map, not a hidden copy.
        getRouteTerrain() {
          if (!active) return null;
          return {
            source,
            survey: settings.survey,
            label: settings.survey === "latest" ? "Service mosaic" : settings.surveyLabel || settings.survey
          };
        },
        onAdd(m) {
          map = m;
          active = true;
          if (!m.getPane("dwLidarPane")) {
            const pane = m.createPane("dwLidarPane");
            pane.style.zIndex = "210";
            pane.style.pointerEvents = "none";
          }
          m.getContainer().classList.add("dw-lidar-open");
          panel = makePanel(map, settings, {
            change,
            listSurveys,
            listPhotos,
            retry: () => in3d() ? refresh("retry") : grid.redraw(),
            remove: () => this.remove()
          }, source);
          map.on("dw:sheetchange", sheetChanged);
          refresh("survey");
          sheetChanged();
          observer = new MutationObserver(sync);
          observer.observe(map.getContainer(), { attributes: true, attributeFilter: ["class"] });
          map.on("moveend", moved);
          if (touch) map.on({ dragstart: startDrag, dragend: endDrag, moveend: restoreSpeed });
          map.on("resize", updateCacheLimit);
          moved();
          sync();
          m.fire("dw:lidar-elevation");
        },
        onRemove(m) {
          active = false;
          observer.disconnect();
          m.getContainer().classList.remove("dw-lidar-open", "dw-lidar-sheet");
          m.off("moveend", moved);
          if (touch) m.off({ dragstart: startDrag, dragend: endDrag, moveend: restoreSpeed });
          restoreSpeed();
          dragging = false;
          m.off("resize", updateCacheLimit);
          m.off("dw:sheetchange", sheetChanged);
          lookup?.abort();
          photoLookup?.abort();
          map = null;
          clearTimeout(reload);
          dwUnregisterMbLayer(layer);
          dwUnregisterMbLayer(terrain);
          grid.remove();
          for (const canvas of tiles.keys()) forget(canvas);
          cancelAnimationFrame(paintFrame);
          paintFrame = null;
          panel.remove();
          panel = null;
          source.clear();
          m.fire("dw:lidar-elevation");
        }
      });
      const layer = new Layer();
      return layer;
    }
  };

  // src/ui/layer-manager-ui.js
  var LayerManagerUI = class {
    constructor(ctrl) {
      this._ctrl = ctrl;
    }
    // -- Archive persistence ------------------------------------------
    getArchived() {
      try {
        return new Set(
          JSON.parse(localStorage.getItem(CFG.ARCHIVE_KEY) || "[]")
        );
      } catch (e) {
        return /* @__PURE__ */ new Set();
      }
    }
    saveArchived(set) {
      localStorage.setItem(CFG.ARCHIVE_KEY, JSON.stringify([...set]));
    }
    toggleArchived(name, archive) {
      const set = this.getArchived();
      archive ? set.add(name) : set.delete(name);
      this.saveArchived(set);
    }
    // -- Leaflet control helpers --------------------------------------
    _getBaseLayers() {
      return this._ctrl._layers.filter((l) => !l.overlay);
    }
    _getActiveLayerName() {
      const m = this._ctrl._map;
      if (!m) return null;
      for (const item of this._getBaseLayers()) {
        if (m.hasLayer(item.layer)) return item.name;
      }
      return null;
    }
    _getLabelForName(name) {
      const container = this._ctrl.getContainer();
      if (!container) return null;
      const base = container.querySelector(".leaflet-control-layers-base");
      if (!base) return null;
      for (const label of base.querySelectorAll("label")) {
        if (!label.querySelector("input[type=radio]")) continue;
        if (label.dataset.dwName === name) return label;
        const span = label.querySelector("span");
        if (span && span.textContent.trim() === name) return label;
      }
      return null;
    }
    applyArchived() {
      const archived = this.getArchived();
      archived.delete(this._getActiveLayerName());
      for (const item of this._getBaseLayers()) {
        const label = this._getLabelForName(item.name);
        if (label) label.style.display = archived.has(item.name) ? "none" : "";
      }
      const container = this._ctrl.getContainer();
      if (!container) return;
      const base = container.querySelector(".leaflet-control-layers-base");
      if (!base) return;
      for (const grp of base.querySelectorAll(".dw-layer-group")) {
        const all = [...grp.querySelectorAll("label")];
        grp.style.display = all.length && all.every((l) => l.style.display === "none") ? "none" : "";
      }
    }
    // -- Manage-layers button and panel -------------------------------
    addManageButton() {
      const container = this._ctrl.getContainer();
      if (!container) return;
      const base = container.querySelector(".leaflet-control-layers-base");
      if (!base || base.querySelector(".dw-manage-btn")) return;
      const wrap = document.createElement("div");
      wrap.className = "dw-manage-btn";
      wrap.innerHTML = '<a href="#" class="dw-manage-link">&#9881;&#160;Manage layers</a>';
      base.appendChild(wrap);
      wrap.querySelector("a").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.openPanel();
      });
    }
    openPanel() {
      const container = this._ctrl.getContainer();
      const base = container.querySelector(".leaflet-control-layers-base");
      const titleBar = container.querySelector(".title-bar");
      if (!base) return;
      this._managerReturnFocus = base.querySelector(".dw-manage-link");
      const list = container.querySelector(".leaflet-control-layers-list");
      this._managerScroll = list ? list.scrollTop : null;
      const archived = this.getArchived();
      const activeName = this._getActiveLayerName();
      const items = this._getBaseLayers();
      for (const child of base.children) {
        child.dataset.dwDisplay = child.style.display;
        child.style.display = "none";
      }
      if (titleBar) titleBar.textContent = "Manage Layers";
      const buildRow = (item, displayName) => {
        const isActive = item.name === activeName;
        const checked = !archived.has(item.name);
        const chkId = "dw-chk-" + item.name.replace(/[^a-z0-9]/gi, "_");
        return `<label class="dw-manager-row${isActive ? " dw-manager-row--active" : ""}"><input type="checkbox" id="${_escHtml(chkId)}" data-name="${_escHtml(item.name)}"` + (checked ? " checked" : "") + (isActive && checked ? ' disabled title="Switch to another layer before hiding this one"' : "") + `><span class="dw-manager-name">${_escHtml(displayName || item.name)}</span>` + (isActive ? '<span class="dw-badge">Active</span>' : "") + "</label>";
      };
      const usedNames = /* @__PURE__ */ new Set();
      let rows = "";
      for (const group of DW_LAYER_GROUPS) {
        const groupItems = items.filter((it) => group.names.includes(it.name));
        if (!groupItems.length) continue;
        rows += `<div class="dw-manager-group-hd">${_escHtml(group.header)}</div>`;
        rows += `<div class="dw-manager-group">`;
        for (const item of groupItems) {
          usedNames.add(item.name);
          const short = group.shortLabels && group.shortLabels[item.name];
          rows += buildRow(item, short);
        }
        rows += `</div>`;
      }
      for (const item of items) {
        if (!usedNames.has(item.name)) rows += buildRow(item, null);
      }
      const panel = document.createElement("div");
      panel.className = "dw-manager-panel";
      panel.setAttribute("role", "region");
      panel.setAttribute("aria-label", "Manage layers");
      panel.innerHTML = `<p class="dw-manager-hint">Uncheck a layer to hide it from Map Type.</p><div class="dw-manager-list">${rows}</div><div class="dw-manager-footer"><a href="#" class="dw-back-link">&#8592;&#160;Back</a></div>`;
      base.appendChild(panel);
      if (list) list.scrollTop = 0;
      panel.querySelector(".dw-manager-list").addEventListener("change", (e) => {
        if (e.target.type !== "checkbox") return;
        const name = e.target.getAttribute("data-name");
        if (name) this.toggleArchived(name, !e.target.checked);
        if (name === activeName && e.target.checked) e.target.disabled = true;
      });
      panel.querySelector(".dw-back-link").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.closePanel();
      });
      panel.querySelector("input:not(:disabled), .dw-back-link")?.focus();
    }
    closePanel() {
      const container = this._ctrl.getContainer();
      const base = container.querySelector(".leaflet-control-layers-base");
      const panel = base.querySelector(".dw-manager-panel");
      if (!panel) return;
      panel.remove();
      for (const child of base.children) {
        if ("dwDisplay" in child.dataset) {
          child.style.display = child.dataset.dwDisplay;
          delete child.dataset.dwDisplay;
        }
      }
      this.refresh();
      const list = container.querySelector(".leaflet-control-layers-list");
      if (list && this._managerScroll != null) list.scrollTop = this._managerScroll;
      this._managerScroll = null;
      if (this._managerReturnFocus?.isConnected) this._managerReturnFocus.focus();
      this._managerReturnFocus = null;
    }
    _setupMenuHeader() {
      const container = this._ctrl.getContainer();
      const list = container?.querySelector(".leaflet-control-layers-list");
      const title = list?.querySelector(":scope > .title-bar");
      const close = list?.querySelector(":scope > a.close-x");
      this._menuTitle = title?.textContent;
      if (title && close) {
        const header = document.createElement("div");
        header.className = "dw-layer-menu-header";
        title.before(header);
        header.append(title, close);
        container.classList.add("dw-layer-menu");
        close.setAttribute("role", "button");
        close.setAttribute("aria-label", "Close layer menu");
        close.tabIndex = 0;
        close.addEventListener("click", () => this.closePanel());
        close.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          close.click();
          container.querySelector(".leaflet-control-layers-toggle")?.focus();
        });
      }
    }
    // Leaflet replaces the labels (and any open manager) on a layer update.
    refresh() {
      if (!this._ready) return;
      const title = this._ctrl.getContainer()?.querySelector(".title-bar");
      if (title && this._menuTitle != null) title.textContent = this._menuTitle;
      this.applyArchived();
      this.addManageButton();
    }
    setup() {
      setTimeout(() => {
        this._setupMenuHeader();
        this._ready = true;
        this.refresh();
        this._ctrl._map?.on("baselayerchange", () => this.applyArchived());
      }, 0);
    }
  };

  // src/providers/raster-providers.js
  var QldGlobeLayerProvider = tokenTileProvider(
    (tok) => CFG.QLD_TILE_TPL + (tok.token ? "?token=" + tok.token : ""),
    {
      maxNativeZoom: 21,
      maxZoom: 25,
      overzoom: true,
      attribution: "&copy; State of Queensland (Department of Resources)"
    }
  );
  var GoogleHybridLayerProvider = tileProvider(
    CFG.GOOGLE_HYBRID_TILE,
    {
      subdomains: ["0", "1", "2", "3"],
      maxNativeZoom: 21,
      attribution: "&copy; Google"
    }
  );
  function buildAppleTileUrl(accessKey, version) {
    return CFG.APPLE_TILE_BASE + "&v=" + encodeURIComponent(version || CFG.APPLE_DEFAULT_V) + (accessKey ? "&accessKey=" + encodeURIComponent(accessKey) : "");
  }
  var AppleMapsLayerProvider = tokenTileProvider(
    (tok) => buildAppleTileUrl(tok.accessKey, tok.version),
    { maxNativeZoom: 19, maxZoom: 25, attribution: "&copy; Apple" }
  );
  var QldLabelsLayerProvider = tileProvider(CFG.QLD_LABELS_TILE, {
    maxNativeZoom: 19,
    maxZoom: 25,
    pane: "dwLabelsPane",
    attribution: "&copy; State of Queensland (Department of Resources)"
  });
  var EsriReferenceLayerProvider = class extends LayerProvider {
    create() {
      const common = {
        tileSize: 256,
        maxZoom: 25,
        crossOrigin: true,
        attribution: "Labels &copy; Esri, HERE, Garmin, OpenStreetMap contributors"
      };
      return L.layerGroup([
        L.tileLayer(
          CFG.ESRI_TRANSPORT_TILE,
          Object.assign({ pane: "dwRoadsPane", maxNativeZoom: 18 }, common)
        ),
        L.tileLayer(
          CFG.ESRI_PLACES_TILE,
          Object.assign({ pane: "dwLabelsPane", maxNativeZoom: 17 }, common)
        )
      ]);
    }
  };
  var MobileCoverageLayerProvider = arcgisExportProvider({
    baseUrl: CFG.ACCC_MOBILE_COVERAGE_SERVICE,
    showLayers: "2",
    pane: "dwMobilePane",
    paneZIndex: 380,
    opacity: 0.5,
    minZoom: 5,
    maxNativeZoom: 18,
    maxZoom: 25,
    attribution: 'Mobile coverage &copy; <a href="https://data.gov.au" target="_blank" rel="noreferrer">ACCC / Dept. of Infrastructure</a>'
  });
  var QldTopoLayerProvider = tileProvider(CFG.QLD_TOPO_TILE, {
    maxNativeZoom: 16,
    maxZoom: 25,
    attribution: "&copy; State of Queensland (Department of Resources)"
  });
  var QldReliefLayerProvider = tileProvider(CFG.QLD_RELIEF_TILE, {
    maxNativeZoom: 14,
    maxZoom: 25,
    opacity: 0.45,
    attribution: "&copy; State of Queensland (Department of Resources)"
  });
  var SafecastLayerProvider = tileProvider(
    CFG.SAFECAST_TILES,
    {
      maxNativeZoom: 14,
      maxZoom: 25,
      opacity: 0.9,
      overzoom: true,
      attribution: 'Radiation &copy; <a href="https://safecast.org/" target="_blank" rel="noreferrer">Safecast</a> (CC0)'
    }
  );
  var OpenSeaMapLayerProvider = tileProvider(
    CFG.OPENSEAMAP_TILE,
    {
      maxNativeZoom: 18,
      maxZoom: 25,
      attribution: '&copy; <a href="https://www.openseamap.org/" target="_blank" rel="noreferrer">OpenSeaMap</a> contributors'
    }
  );

  // src/providers/stamen-terrain.js
  var StamenTerrainLayerProvider = class extends LayerProvider {
    create() {
      const TILE_PX = 256;
      const TILE_BASE = "https://tiles.stadiamaps.com/tiles/stamen_terrain/";
      const spoofOrigin = CFG.STADIA_SPOOF_ORIGIN;
      const TerrainGrid = L.GridLayer.extend({
        createTile(coords, done) {
          const img = document.createElement("img");
          img.setAttribute("role", "presentation");
          const url = TILE_BASE + coords.z + "/" + coords.x + "/" + coords.y + ".png";
          img._dwHandle = gmGet(url, {
            responseType: "arraybuffer",
            headers: {
              Origin: spoofOrigin,
              Referer: spoofOrigin + "/",
              Accept: "image/png,image/*,*/*;q=0.8"
            }
          }, (err, r) => {
            img._dwHandle = null;
            if (err) {
              done(new Error("Stamen " + err.message), img);
              return;
            }
            if (r.status !== 200) {
              done(new Error("Stamen HTTP " + r.status), img);
              return;
            }
            const blob = new Blob([r.response], { type: "image/png" });
            const objUrl = URL.createObjectURL(blob);
            img.onload = () => {
              URL.revokeObjectURL(objUrl);
              done(null, img);
            };
            img.onerror = () => {
              URL.revokeObjectURL(objUrl);
              done(new Error("Stamen decode failed"), img);
            };
            img.src = objUrl;
          });
          return img;
        }
      });
      const layer = new TerrainGrid({
        tileSize: TILE_PX,
        maxNativeZoom: 18,
        maxZoom: 25,
        attribution: '&copy; <a href="https://stadiamaps.com/" target="_blank" rel="noreferrer">Stadia Maps</a> &copy; <a href="https://stamen.com/" target="_blank" rel="noreferrer">Stamen Design</a> &copy; <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'
      });
      wireTileAbort(layer);
      dwRegisterMbLayer(layer, (z, x, y) => dwMbGmFetchAB(
        TILE_BASE + z + "/" + x + "/" + y + ".png",
        {
          headers: {
            Origin: spoofOrigin,
            Referer: spoofOrigin + "/",
            Accept: "image/png,image/*,*/*;q=0.8"
          }
        }
      ));
      return layer;
    }
  };

  // src/providers/vexcel-auth.js
  function _vexcelParseToken(raw) {
    const s = String(raw || "").trim();
    const m = s.match(/token=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/) || s.match(/^([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
    return m ? m[1] : "";
  }
  function _vexcelTokenExp(token) {
    try {
      const b64 = String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(b64));
      return (Number(payload.exp) || 0) * 1e3;
    } catch (_) {
      return 0;
    }
  }
  function _vexcelTokenValid(token) {
    return !!token && _vexcelTokenExp(token) > Date.now() + 60 * 1e3;
  }
  function _getStoredToken() {
    try {
      return GM_getValue(CFG.VEXCEL_TOKEN_KEY, "") || "";
    } catch (_) {
      return "";
    }
  }
  function _storeToken(t) {
    try {
      const previous = GM_getValue(CFG.VEXCEL_TOKEN_KEY, "") || "";
      GM_setValue(CFG.VEXCEL_TOKEN_KEY, t);
      if (_vexcelTokKey(previous) !== _vexcelTokKey(t)) {
        GM_setValue(CFG.VEXCEL_SESSION_KEY, "");
      }
    } catch (_) {
    }
  }
  function _vexcelTokKey(token) {
    return String(token || "").split(".")[2] || "";
  }
  function _getStoredSession() {
    try {
      const o = JSON.parse(GM_getValue(CFG.VEXCEL_SESSION_KEY, "") || "null");
      return o && o.k === _vexcelTokKey(_getStoredToken()) ? o.s || "" : "";
    } catch (_) {
      return "";
    }
  }
  function _sessionMintedFor(token) {
    try {
      const o = JSON.parse(GM_getValue(CFG.VEXCEL_SESSION_KEY, "") || "null");
      return !!o && o.k === _vexcelTokKey(token);
    } catch (_) {
      return false;
    }
  }
  function _storeSession(session, token) {
    try {
      GM_setValue(
        CFG.VEXCEL_SESSION_KEY,
        JSON.stringify({ s: session || "", k: _vexcelTokKey(token) })
      );
    } catch (_) {
    }
  }
  function _clearSession() {
    try {
      GM_setValue(CFG.VEXCEL_SESSION_KEY, "");
    } catch (_) {
    }
  }
  function _vexcelHashCode(str, cb) {
    try {
      const bytes = new TextEncoder().encode(String(str));
      crypto.subtle.digest("SHA-256", bytes).then(
        (buf) => cb(Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("")),
        () => cb("")
      );
    } catch (_) {
      cb("");
    }
  }
  function _vexcelInitSession(token, cb) {
    cb = cb || function() {
    };
    if (!_vexcelTokenValid(token)) {
      cb("", false);
      return;
    }
    const ts = typeof Date !== "undefined" && Date.now ? Date.now() : 0;
    _vexcelHashCode(CFG.VEXCEL_APP_NAME + "_" + ts, (hash) => {
      if (!hash) {
        cb("", false);
        return;
      }
      gmJsonGet(
        CFG.VEXCEL_INIT_URL + "?token=" + encodeURIComponent(token),
        {
          method: "POST",
          data: "hash=" + hash + "&timestamp=" + ts + "&app=" + encodeURIComponent(CFG.VEXCEL_APP_NAME),
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "X-App-Key": CFG.VEXCEL_APP_HDR,
            Origin: CFG.VEXCEL_SPOOF_ORIGIN,
            Referer: CFG.VEXCEL_SPOOF_ORIGIN + "/"
          }
        },
        (err, data) => {
          if (err || !data) {
            cb("", false);
            return;
          }
          const s = data && (data.session || data.data && data.data.session);
          cb(s ? String(s) : "", true);
        }
      );
    });
  }
  var _sessionFlights = /* @__PURE__ */ new Map();
  function _ensureSession(token, cb) {
    cb = cb || function() {
    };
    if (!_vexcelTokenValid(token)) {
      cb("");
      return;
    }
    if (_sessionMintedFor(token)) {
      cb(_getStoredSession());
      return;
    }
    if (_sessionFlights.has(token)) {
      _sessionFlights.get(token).push(cb);
      return;
    }
    _sessionFlights.set(token, [cb]);
    _vexcelInitSession(token, (s, succeeded) => {
      const current = _getStoredToken() === token;
      if (succeeded && current) _storeSession(s, token);
      const waiters = _sessionFlights.get(token) || [];
      _sessionFlights.delete(token);
      for (const waiter of waiters) waiter(succeeded && current ? s : "");
    });
  }
  function _vexcelOriginHeaders(extra) {
    return Object.assign({
      Origin: CFG.VEXCEL_SPOOF_ORIGIN,
      Referer: CFG.VEXCEL_SPOOF_ORIGIN + "/",
      "X-App-Key": CFG.VEXCEL_APP_HDR
    }, extra || {});
  }
  function _getStoredCreds() {
    try {
      return {
        user: GM_getValue(CFG.VEXCEL_USER_KEY, "") || "",
        pass: GM_getValue(CFG.VEXCEL_PASS_KEY, "") || ""
      };
    } catch (_) {
      return { user: "", pass: "" };
    }
  }
  var _loginInFlight = null;
  var _loginCooldownUntil = 0;
  function _credsRejected() {
    try {
      return !!GM_getValue(CFG.VEXCEL_REJECTED_KEY, false);
    } catch (_) {
      return false;
    }
  }
  function _rejectCreds(creds) {
    const current = _getStoredCreds();
    if (current.user !== creds.user || current.pass !== creds.pass) return;
    try {
      GM_setValue(CFG.VEXCEL_REJECTED_KEY, true);
    } catch (_) {
    }
  }
  function _storeCreds(user, pass) {
    try {
      GM_setValue(CFG.VEXCEL_USER_KEY, user || "");
      GM_setValue(CFG.VEXCEL_PASS_KEY, pass || "");
      GM_setValue(CFG.VEXCEL_REJECTED_KEY, false);
      _loginCooldownUntil = 0;
    } catch (_) {
    }
  }
  function _hasCreds() {
    const c = _getStoredCreds();
    return !!(c.user && c.pass && !_credsRejected());
  }
  function _vexcelIsCredString(s) {
    s = String(s || "").trim();
    const i = s.indexOf(":");
    return i > 0 && s.slice(0, i).indexOf("@") > 0 && !/^https?:/i.test(s);
  }
  function _vexcelSigninToken(data) {
    if (!data || typeof data !== "object") return "";
    const rec = data.data && typeof data.data === "object" ? data.data : data;
    return typeof rec.token === "string" ? rec.token : "";
  }
  function _vexcelLogin(cb) {
    cb = cb || function() {
    };
    const creds = _getStoredCreds();
    if (!creds.user || !creds.pass) {
      cb(null, "nocreds");
      return;
    }
    if (_loginInFlight) {
      _loginInFlight.push(cb);
      return;
    }
    if (_credsRejected()) {
      cb(null, "badcreds");
      return;
    }
    const now = typeof Date !== "undefined" && Date.now ? Date.now() : 0;
    if (now && now < _loginCooldownUntil) {
      cb(null, "cooldown");
      return;
    }
    _loginCooldownUntil = now + 15e3;
    _loginInFlight = [cb];
    const done = (tok, reason) => {
      const waiters = _loginInFlight;
      _loginInFlight = null;
      for (const w of waiters) {
        try {
          w(tok, reason);
        } catch (_) {
        }
      }
    };
    const acceptToken = (tok) => {
      const current = _getStoredCreds();
      if (current.user !== creds.user || current.pass !== creds.pass) {
        done(null, "cancelled");
        return true;
      }
      if (!_vexcelTokenValid(tok)) return false;
      _storeToken(tok);
      _loginCooldownUntil = 0;
      done(tok, null);
      return true;
    };
    gmJsonGet(
      CFG.VEXCEL_ADMIN_BASE + "/api/auth/signin",
      {
        method: "POST",
        data: JSON.stringify({
          username: creds.user,
          password: creds.pass
        }),
        headers: {
          "Content-Type": "application/json",
          "X-App-Key": CFG.VEXCEL_APP_HDR
        }
      },
      (err, data, raw) => {
        const status = raw ? raw.status : 0;
        if (status === 401 || status === 403) {
          _rejectCreds(creds);
          done(null, "badcreds");
          return;
        }
        if (err || !data) {
          done(null, "neterr");
          return;
        }
        const tok = _vexcelSigninToken(data);
        if (!acceptToken(tok)) {
          _rejectCreds(creds);
          done(null, "badcreds");
        }
      }
    );
  }
  function _ensureTokenSilent(cb) {
    const tok = _getStoredToken();
    if (_vexcelTokenValid(tok)) {
      cb(tok);
      return;
    }
    if (_hasCreds()) {
      _vexcelLogin((t) => cb(t || null));
      return;
    }
    cb(null);
  }
  function _ensureQueryAuth(cb) {
    const resolve = () => _ensureTokenSilent((tok) => {
      if (!_vexcelTokenValid(tok)) {
        cb(null);
        return;
      }
      _ensureSession(tok, (sess) => {
        if (_getStoredToken() !== tok) {
          resolve();
          return;
        }
        cb(tok, sess || "");
      });
    });
    resolve();
  }
  function _ensureAuthedToken(lead, cb) {
    const tok = _getStoredToken();
    if (_vexcelTokenValid(tok)) {
      cb(tok);
      return;
    }
    if (_hasCreds()) {
      _vexcelLogin((newTok, reason) => {
        if (newTok) {
          cb(newTok);
          return;
        }
        if (reason === "neterr" || reason === "cooldown") {
          cb(null, reason);
          return;
        }
        _promptForVexcelAuth(lead, (t2) => cb(t2 || null));
      });
      return;
    }
    _promptForVexcelAuth(lead, (t2) => cb(t2 || null));
  }
  function _promptForVexcelAuth(lead, cb) {
    cb = cb || function() {
    };
    const raw = window.prompt(
      (lead || "Vexcel Aerial sign-in.") + "\n\nEnter your Vexcel login as  email:password  — stored on THIS device only and used to auto-refresh the daily token.\n\n…or paste a one-off api.vexcelgroup.com token/URL instead (log in at " + CFG.VEXCEL_VIEWER_URL + ").",
      ""
    );
    if (raw == null) {
      cb(null, "cancelled");
      return;
    }
    const s = raw.trim();
    if (_vexcelIsCredString(s)) {
      const i = s.indexOf(":");
      _storeCreds(s.slice(0, i).trim(), s.slice(i + 1).trim());
      _vexcelLogin((tok2, reason) => {
        const ok2 = _vexcelTokenValid(tok2);
        cb(ok2 ? tok2 : null, ok2 ? null : reason || "badcreds");
      });
      return;
    }
    const tok = _vexcelParseToken(s);
    if (tok) _storeToken(tok);
    const ok = _vexcelTokenValid(tok);
    cb(ok ? tok : null, ok ? null : "unreadable");
  }
  function vexcelChangeLogin(cb) {
    _promptForVexcelAuth("Change Vexcel login on this device.", (token, reason) => {
      if (!token) {
        if (cb) cb(false, reason);
        return;
      }
      _ensureSession(token, () => {
        if (cb) cb(_getStoredToken() === token);
      });
    });
  }
  function vexcelSignOut(gm = { GM_setValue }) {
    for (const key of [
      CFG.VEXCEL_USER_KEY,
      CFG.VEXCEL_PASS_KEY,
      CFG.VEXCEL_TOKEN_KEY,
      CFG.VEXCEL_SESSION_KEY
    ]) gm.GM_setValue(key, "");
    gm.GM_setValue(CFG.VEXCEL_REJECTED_KEY, false);
    _loginCooldownUntil = 0;
  }

  // src/providers/vexcel-oblique-layer.js
  var TILE_SIZE = 256;
  var WARP_PANE = "dwVexcelObliquePane";
  var INPUT_WINDOW_MS = 400;
  var screenPx = (width) => `calc(${width}px * var(--dw-vex-px, 1))`;
  var latLngKey = ({ lat, lng }) => lat.toFixed(6) + "," + lng.toFixed(6);
  function _vexcelMaxDownsample(w, h) {
    const px = Math.max(Number(w) || TILE_SIZE, Number(h) || TILE_SIZE);
    return Math.max(0, Math.ceil(Math.log2(px / TILE_SIZE)));
  }
  function _vexcelFootprint(geometry) {
    const ring = geometry && geometry.coordinates && geometry.coordinates[0];
    if (!Array.isArray(ring) || ring.length < 4) return null;
    const corners = ring.slice(0, 4).map((p) => [Number(p[0]), Number(p[1])]);
    return corners.every((p) => isFinite(p[0]) && isFinite(p[1])) ? corners : null;
  }
  function _vexcelBilinear(corners, u, v2) {
    const a = (1 - u) * (1 - v2);
    const b = u * (1 - v2);
    const d = u * v2;
    const e = (1 - u) * v2;
    return [
      a * corners[0][0] + b * corners[1][0] + d * corners[2][0] + e * corners[3][0],
      a * corners[0][1] + b * corners[1][1] + d * corners[2][1] + e * corners[3][1]
    ];
  }
  function _vexcelInvBilinear(corners, lng, lat) {
    let u = 0.5, v2 = 0.5;
    for (let i = 0; i < 15; i++) {
      const p = _vexcelBilinear(corners, u, v2);
      const fx = p[0] - lng, fy = p[1] - lat;
      const du = 1e-4, dv = 1e-4;
      const pu = _vexcelBilinear(corners, u + du, v2);
      const pv = _vexcelBilinear(corners, u, v2 + dv);
      const j00 = (pu[0] - p[0]) / du, j01 = (pv[0] - p[0]) / dv;
      const j10 = (pu[1] - p[1]) / du, j11 = (pv[1] - p[1]) / dv;
      const det = j00 * j11 - j01 * j10;
      if (!det) break;
      u -= (j11 * fx - j01 * fy) / det;
      v2 -= (-j10 * fx + j00 * fy) / det;
      u = Math.max(0, Math.min(1, u));
      v2 = Math.max(0, Math.min(1, v2));
    }
    return [u, v2];
  }
  function _pointInQuad(corners, lng, lat) {
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i], b = corners[(i + 1) % corners.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const cross = (lng - a[0]) * dy - (lat - a[1]) * dx;
      const tolerance = 1e-10 * Math.max(1, Math.abs(dx), Math.abs(dy));
      if (Math.abs(cross) <= tolerance && lng >= Math.min(a[0], b[0]) - tolerance && lng <= Math.max(a[0], b[0]) + tolerance && lat >= Math.min(a[1], b[1]) - tolerance && lat <= Math.max(a[1], b[1]) + tolerance) {
        return true;
      }
    }
    let inside = false;
    for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
      const a = corners[i], b = corners[j];
      if (a[1] > lat !== b[1] > lat && lng < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]) {
        inside = !inside;
      }
    }
    return inside;
  }
  function _vexcelClipPathToQuad(path, corners) {
    const segments = [];
    let current = [];
    const same = (a, b) => a && b && Math.abs(a[0] - b[0]) < 1e-10 && Math.abs(a[1] - b[1]) < 1e-10;
    const flush = () => {
      if (current.length > 1) segments.push(current);
      current = [];
    };
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const rx = b[0] - a[0], ry = b[1] - a[1];
      const ts = [0, 1];
      for (let edge = 0; edge < corners.length; edge++) {
        const c = corners[edge], d = corners[(edge + 1) % corners.length];
        const sx = d[0] - c[0], sy = d[1] - c[1];
        const den = rx * sy - ry * sx;
        if (Math.abs(den) < 1e-14) continue;
        const qx = c[0] - a[0], qy = c[1] - a[1];
        const t = (qx * sy - qy * sx) / den;
        const u = (qx * ry - qy * rx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
      ts.sort((x, y) => x - y);
      for (let j = 1; j < ts.length; j++) {
        const t0 = ts[j - 1], t1 = ts[j];
        const mid = (t0 + t1) / 2;
        if (!_pointInQuad(corners, a[0] + rx * mid, a[1] + ry * mid)) {
          flush();
          continue;
        }
        const p0 = [a[0] + rx * t0, a[1] + ry * t0];
        const p1 = [a[0] + rx * t1, a[1] + ry * t1];
        if (!same(current[current.length - 1], p0)) {
          flush();
          current.push(p0);
        }
        current.push(p1);
      }
    }
    flush();
    return segments;
  }
  function _vexcelClipPathToRect(path, width, height) {
    const segments = [];
    let current = [];
    const same = (a, b) => a && b && Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
    const flush = () => {
      if (current.length > 1) segments.push(current);
      current = [];
    };
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      if (!a || !b || !Number.isFinite(a[0]) || !Number.isFinite(a[1]) || !Number.isFinite(b[0]) || !Number.isFinite(b[1])) {
        flush();
        continue;
      }
      const dx = b[0] - a[0], dy = b[1] - a[1];
      let t0 = 0, t1 = 1, visible = true;
      for (const [p, q] of [
        [-dx, a[0]],
        [dx, width - a[0]],
        [-dy, a[1]],
        [dy, height - a[1]]
      ]) {
        if (Math.abs(p) < 1e-12) {
          if (q < 0) {
            visible = false;
            break;
          }
          continue;
        }
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
        if (t0 > t1) {
          visible = false;
          break;
        }
      }
      if (!visible) {
        flush();
        continue;
      }
      const p0 = [a[0] + dx * t0, a[1] + dy * t0];
      const p1 = [a[0] + dx * t1, a[1] + dy * t1];
      if (!same(current[current.length - 1], p0)) {
        flush();
        current.push(p0);
      }
      current.push(p1);
    }
    flush();
    return segments;
  }
  function _vexcelPathLengthMeters(path) {
    let total = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const meanLat = (a[1] + b[1]) * Math.PI / 360;
      const dx = (b[0] - a[0]) * 111320 * Math.cos(meanLat);
      const dy = (b[1] - a[1]) * 110540;
      total += Math.hypot(dx, dy);
    }
    return total;
  }
  function _vexcelDensifyPath(path, maxSegmentMeters) {
    if (!Array.isArray(path) || path.length < 2) return Array.isArray(path) ? path.slice() : [];
    const spacing = Math.max(1, Number(maxSegmentMeters) || 5);
    const result = [path[0].slice()];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const meanLat = (a[1] + b[1]) * Math.PI / 360;
      const dx = (b[0] - a[0]) * 111320 * Math.cos(meanLat);
      const dy = (b[1] - a[1]) * 110540;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / spacing));
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        result.push([
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t
        ]);
      }
    }
    return result;
  }
  function _vexcelFitHomography(src, dst) {
    const n = Math.min(src.length, dst.length);
    if (n < 4) return null;
    const norm = (points) => {
      let cx = 0, cy = 0;
      for (const p of points) {
        cx += p[0];
        cy += p[1];
      }
      cx /= points.length;
      cy /= points.length;
      let spread = 0;
      for (const p of points) spread += Math.hypot(p[0] - cx, p[1] - cy);
      const s = spread ? Math.SQRT2 * points.length / spread : 1;
      return { s, cx, cy, points: points.map((p) => [(p[0] - cx) * s, (p[1] - cy) * s]) };
    };
    const a = norm(src.slice(0, n)), b = norm(dst.slice(0, n));
    const ata = Array.from({ length: 8 }, () => new Array(8).fill(0));
    const atb = new Array(8).fill(0);
    const add = (row, value) => {
      for (let i = 0; i < 8; i++) {
        atb[i] += row[i] * value;
        for (let j = 0; j < 8; j++) ata[i][j] += row[i] * row[j];
      }
    };
    for (let i = 0; i < n; i++) {
      const [x, y] = a.points[i], [u, v2] = b.points[i];
      add([x, y, 1, 0, 0, 0, -x * u, -y * u], u);
      add([0, 0, 0, x, y, 1, -x * v2, -y * v2], v2);
    }
    for (let col = 0; col < 8; col++) {
      let pivot = col;
      for (let row = col + 1; row < 8; row++) {
        if (Math.abs(ata[row][col]) > Math.abs(ata[pivot][col])) pivot = row;
      }
      if (Math.abs(ata[pivot][col]) < 1e-12) return null;
      [ata[col], ata[pivot]] = [ata[pivot], ata[col]];
      [atb[col], atb[pivot]] = [atb[pivot], atb[col]];
      for (let row = col + 1; row < 8; row++) {
        const f = ata[row][col] / ata[col][col];
        if (!f) continue;
        for (let k = col; k < 8; k++) ata[row][k] -= f * ata[col][k];
        atb[row] -= f * atb[col];
      }
    }
    const h = new Array(8).fill(0);
    for (let row = 7; row >= 0; row--) {
      let sum = atb[row];
      for (let k = row + 1; k < 8; k++) sum -= ata[row][k] * h[k];
      h[row] = sum / ata[row][row];
    }
    const hn = [...h, 1];
    const ts = [a.s, 0, -a.s * a.cx, 0, a.s, -a.s * a.cy, 0, 0, 1];
    const tdInv = [1 / b.s, 0, b.cx, 0, 1 / b.s, b.cy, 0, 0, 1];
    return _vexcelComposeHomography(tdInv, _vexcelComposeHomography(hn, ts));
  }
  function _normaliseHomography(h) {
    if (!h || !h.every(Number.isFinite) || Math.abs(h[8]) < 1e-15) return null;
    return h.map((value) => value / h[8]);
  }
  function _vexcelComposeHomography(a, b) {
    if (!a || !b) return null;
    const out = new Array(9);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
      }
    }
    return _normaliseHomography(out);
  }
  function _vexcelInvertHomography(h) {
    if (!h) return null;
    const [a, b, c, d, e, f, g, i, k] = h;
    const det = a * (e * k - f * i) - b * (d * k - f * g) + c * (d * i - e * g);
    if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return null;
    return _normaliseHomography([
      (e * k - f * i) / det,
      (c * i - b * k) / det,
      (b * f - c * e) / det,
      (f * g - d * k) / det,
      (a * k - c * g) / det,
      (c * d - a * f) / det,
      (d * i - e * g) / det,
      (b * g - a * i) / det,
      (a * e - b * d) / det
    ]);
  }
  function _vexcelApplyHomography(h, p) {
    if (!h || !p) return null;
    const w = h[6] * p[0] + h[7] * p[1] + h[8];
    if (!(w > 1e-9)) return null;
    return [(h[0] * p[0] + h[1] * p[1] + h[2]) / w, (h[3] * p[0] + h[4] * p[1] + h[5]) / w];
  }
  function _homographyAreaScale(h, p) {
    const o = _vexcelApplyHomography(h, p);
    const x = _vexcelApplyHomography(h, [p[0] + 1, p[1]]);
    const y = _vexcelApplyHomography(h, [p[0], p[1] + 1]);
    if (!o || !x || !y) return 0;
    return Math.abs((x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0]));
  }
  function _homographyCss(h) {
    return `matrix3d(${h[0]},${h[3]},0,${h[6]},${h[1]},${h[4]},0,${h[7]},0,0,1,0,${h[2]},${h[5]},0,${h[8]})`;
  }
  var NEIGHBOUR_LIMIT = 4;
  var NEIGHBOUR_LOOKUP_LIMIT = 10;
  var NEIGHBOUR_FIT_LIMIT = 4e-3;
  var RELAX_MS = 450;
  function createVexcelObliqueLayer(options) {
    options = options || {};
    const PerspectiveLayer = L.Layer.extend({
      initialize() {
        this._frame = null;
        this._tiles = /* @__PURE__ */ new Map();
        this._queue = [];
        this._inflight = 0;
        this._generation = 0;
        this._nativeScale = 0;
        this._baseZoom = 0;
        this._centerPixel = null;
        this._centerPixelKey = "";
        this._centerLatLng = null;
        this._centerRequestKey = "";
        this._centerHandle = null;
        this._panHandle = null;
        this._gesture = false;
        this._inputAt = 0;
        this._correcting = false;
        this._fitFrame = false;
        this._zoomOutStopped = false;
        this._panRequestId = 0;
        this._routeHandle = null;
        this._routeGeneration = 0;
        this._routeKey = "";
        this._photoPixels = /* @__PURE__ */ new Map();
        this._routeTimer = null;
        this._routeRetryTimer = null;
        this._routeRetryCount = 0;
        this._routeExact = false;
        this._routeError = false;
        this._routeProgressive = false;
        this._routeProgressFrame = null;
        this._routeSources = [];
        this._routeMarkers = [];
        this._interactionQueue = [];
        this._interactionHandle = null;
        this._drag = null;
        this._routeTouch = null;
        this._suppressRouteTouchClick = null;
        this._transitionContainer = null;
        this._transitionRouteSvg = null;
        this._transitionView = null;
        this._neighbours = /* @__PURE__ */ new Map();
        this._lookups = /* @__PURE__ */ new Map();
        this._lookupHandle = null;
        this._neighbourRouteHandle = null;
        this._currentRoot = null;
        this._relax = null;
        this._relaxFrame = null;
        this._moveUpdateAt = 0;
      },
      onAdd(map) {
        if (!map.getPane(WARP_PANE)) {
          const pane = map.createPane(WARP_PANE);
          pane.style.zIndex = "220";
          pane.style.pointerEvents = "none";
        }
        if (!map.getPane("dwVexcelRoutePane")) {
          const pane = map.createPane("dwVexcelRoutePane");
          pane.style.zIndex = "420";
          pane.style.pointerEvents = "none";
        }
        this._container = L.DomUtil.create(
          "div",
          "leaflet-layer leaflet-zoom-animated dw-vex-warp",
          map.getPane(WARP_PANE)
        );
        this._container.style.cssText = "position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none";
        this._currentRoot = this._createPhotoRoot();
        this._routeSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        this._routeSvg.classList.add("dw-vex-route", "leaflet-zoom-animated");
        this._routeSvg.style.cssText = "position:absolute;left:0;top:0;overflow:visible;transform-origin:0 0;pointer-events:none";
        map.getPane("dwVexcelRoutePane").appendChild(this._routeSvg);
        this._onRouteSvgPointerDown = (event) => this._routePointerDown(event);
        this._onRouteSvgPointerMove = (event) => this._routePointerMove(event);
        this._onRouteSvgPointerUp = (event) => this._routePointerUp(event);
        this._onRouteSvgPointerCancel = (event) => this._routePointerCancel(event);
        this._onRouteTouchStart = (event) => {
          if (this._drag && event.touches.length === 1) event.stopPropagation();
        };
        this._onRouteSvgClick = (event) => this._routeClick(event);
        this._onRouteSvgDblClick = (event) => this._routeMarkerEvent(event, "dblclick");
        this._onRouteSvgContextMenu = (event) => this._routeMarkerEvent(event, "contextmenu");
        this._routeSvg.addEventListener("pointerdown", this._onRouteSvgPointerDown);
        this._routeSvg.addEventListener("pointermove", this._onRouteSvgPointerMove);
        this._routeSvg.addEventListener("pointerup", this._onRouteSvgPointerUp);
        this._routeSvg.addEventListener("pointercancel", this._onRouteSvgPointerCancel);
        this._routeSvg.addEventListener("lostpointercapture", this._onRouteSvgPointerCancel);
        this._routeSvg.addEventListener("touchstart", this._onRouteTouchStart);
        this._routeSvg.addEventListener("click", this._onRouteSvgClick);
        this._routeSvg.addEventListener("dblclick", this._onRouteSvgDblClick);
        this._routeSvg.addEventListener("contextmenu", this._onRouteSvgContextMenu);
        this._onMapClickCapture = (event) => this._projectMapEvent(event, "click");
        this._onMapContextCapture = (event) => this._projectMapEvent(event, "contextmenu");
        map.getContainer().addEventListener("click", this._onMapClickCapture, true);
        map.getContainer().addEventListener("contextmenu", this._onMapContextCapture, true);
        this._onUserInput = (event) => {
          if (event.type === "touchmove" && event.touches.length < 2) return;
          this._inputAt = Date.now();
          if (event.type === "wheel" && event.deltaY > 0 && this._map && this._map.getZoom() <= this._map.getMinZoom()) {
            this._zoomOutStopped = true;
            this._notify();
          }
        };
        for (const type of ["wheel", "dblclick", "touchmove", "keydown"]) {
          map.getContainer().addEventListener(type, this._onUserInput, { capture: true, passive: true });
        }
        this._previousMinZoom = map.options.minZoom;
        map.getContainer().classList.add("dw-vex-perspective-active");
        this._hiddenReferencePanes = [];
        for (const name of ["dwRoadsPane", "dwLabelsPane"]) {
          const pane = map.getPane(name);
          if (!pane) continue;
          this._hiddenReferencePanes.push([pane, pane.style.opacity]);
          pane.style.opacity = "0";
        }
        const overlayPane = map.getPane("overlayPane");
        if (overlayPane && (options.getRouteModel || options.getRoutePaths)) {
          this._routeObserver = new MutationObserver((records) => {
            if (records.some((record) => this._isRouteMutation(record))) this._scheduleRoute();
          });
          this._routeObserver.observe(overlayPane, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["d"]
          });
        }
        this._onPlannerLayerChange = (event) => {
          if (this._isPlannerLayer(event && event.layer)) this._scheduleRoute();
        };
        map.on("layeradd layerremove", this._onPlannerLayerChange);
        this._limitZoom();
        this._update();
        this._requestRoute();
      },
      onRemove() {
        this._generation++;
        this._cancelInteractionRequests();
        this._cancelProjectionRequests();
        this._clearNeighbours();
        this._clearTiles();
        this._clearFrameTransition();
        if (this._routeSvg) this._routeSvg.replaceChildren();
        clearTimeout(this._moveTimer);
        this._moveTimer = null;
        clearTimeout(this._routeTimer);
        clearTimeout(this._routeRetryTimer);
        this._cancelProgressiveRouteDraw();
        if (this._routeObserver) {
          this._routeObserver.disconnect();
          this._routeObserver = null;
        }
        if (this._map && this._onPlannerLayerChange) {
          this._map.off("layeradd layerremove", this._onPlannerLayerChange);
        }
        if (this._map && this._onUserInput) {
          for (const type of ["wheel", "dblclick", "touchmove", "keydown"]) {
            this._map.getContainer().removeEventListener(type, this._onUserInput, true);
          }
        }
        this._gesture = false;
        if (this._map) this._map.setMinZoom(this._previousMinZoom);
        if (this._map && this._onMapClickCapture) {
          this._map.getContainer().removeEventListener("click", this._onMapClickCapture, true);
          this._map.getContainer().removeEventListener("contextmenu", this._onMapContextCapture, true);
        }
        if (this._routeSvg) {
          this._routeSvg.removeEventListener("pointerdown", this._onRouteSvgPointerDown);
          this._routeSvg.removeEventListener("pointermove", this._onRouteSvgPointerMove);
          this._routeSvg.removeEventListener("pointerup", this._onRouteSvgPointerUp);
          this._routeSvg.removeEventListener("pointercancel", this._onRouteSvgPointerCancel);
          this._routeSvg.removeEventListener("lostpointercapture", this._onRouteSvgPointerCancel);
          this._routeSvg.removeEventListener("touchstart", this._onRouteTouchStart);
          this._routeSvg.removeEventListener("click", this._onRouteSvgClick);
          this._routeSvg.removeEventListener("dblclick", this._onRouteSvgDblClick);
          this._routeSvg.removeEventListener("contextmenu", this._onRouteSvgContextMenu);
        }
        if (this._container && this._container.parentNode) {
          this._container.parentNode.removeChild(this._container);
        }
        if (this._routeSvg && this._routeSvg.parentNode) {
          this._routeSvg.parentNode.removeChild(this._routeSvg);
        }
        if (this._map) this._map.getContainer().classList.remove("dw-vex-perspective-active");
        for (const [pane, opacity] of this._hiddenReferencePanes || []) pane.style.opacity = opacity;
        this._hiddenReferencePanes = [];
        this._container = null;
        this._currentRoot = null;
        this._routeSvg = null;
        this._drag = null;
      },
      getEvents() {
        return {
          movestart: this._onMapMoveStart,
          move: this._onMapMove,
          moveend: this._onMapMoveEnd,
          dragstart: this._beginGesture,
          zoomstart: this._onMapMoveStart,
          zoomanim: this._onMapZoomAnim,
          zoom: this._onMapZoom,
          zoomend: this._onMapZoomEnd,
          viewreset: this._update,
          resize: this._onMapResize
        };
      },
      _isPlannerLayer(layer) {
        if (!layer) return false;
        if (typeof layer.getLatLngs === "function") {
          const className = String(layer.options && layer.options.className || "");
          return /(?:^|\s)route-polyline(?:\s|$)/.test(className);
        }
        if (typeof layer.getLatLng === "function") {
          const className = String(layer.options && layer.options.icon && layer.options.icon.options && layer.options.icon.options.className || "");
          return /(?:^|\s)circle(?:\s|$)/.test(className);
        }
        return false;
      },
      _isRouteMutation(record) {
        const hasRoute = (node) => !!(node && node.nodeType === 1 && (node.matches && node.matches(".route-polyline") || node.querySelector && node.querySelector(".route-polyline")));
        if (record.type === "attributes") return hasRoute(record.target);
        return [...record.addedNodes, ...record.removedNodes].some(hasRoute);
      },
      _scheduleRoute() {
        if (!this._map || !this._frame) return;
        if (!this._routeError && this._routeKey === this._currentRouteKey()) return;
        this._routeProgress = 0;
        this._routeGeneration++;
        if (this._routeHandle && typeof this._routeHandle.abort === "function") {
          this._routeHandle.abort();
        }
        this._routeHandle = null;
        this._pendingRouteDraw = null;
        this._routeExact = false;
        this._routeError = false;
        this._routeProgressive = false;
        this._routeRetryCount = 0;
        clearTimeout(this._routeRetryTimer);
        this._cancelProgressiveRouteDraw();
        for (const hit of this._routeSvg.querySelectorAll(".dw-vex-route-hit")) {
          hit.classList.remove("dw-vex-route-hit");
        }
        for (const handle of this._routeSvg.querySelectorAll(".dw-vex-route-handle")) {
          handle.classList.add("dw-vex-route-handle--stale");
        }
        this._notify();
        clearTimeout(this._routeTimer);
        clearTimeout(this._routeRetryTimer);
        this._routeTimer = setTimeout(() => this._requestRoute(), 100);
      },
      _readRouteModel() {
        return options.getRouteModel ? options.getRouteModel() : {
          paths: options.getRoutePaths().map((points) => ({ points })),
          markers: []
        };
      },
      _currentRouteKey(model = this._readRouteModel()) {
        const id = (layer) => layer ? L.Util.stamp(layer) : 0;
        const style = ({ color, weight, opacity, dashArray } = {}) => [color, weight, opacity, dashArray];
        return JSON.stringify([
          (model && model.paths || []).map((path) => [id(path.polyline), style(path.polyline && path.polyline.options), path.points]),
          (model && model.markers || []).map((entry) => [id(entry.marker), entry.type, entry.point])
        ]);
      },
      setFrame(frame) {
        if (!frame || !frame.name || !frame.tileBase || !frame.corners || frame.corners.length !== 4) return false;
        if (this._frame && this._frame.name === frame.name && this._frame.tileBase === frame.tileBase) return true;
        this._beginFrameTransition();
        this._generation++;
        this._cancelInteractionRequests();
        clearTimeout(this._routeTimer);
        clearTimeout(this._routeRetryTimer);
        this._cancelProgressiveRouteDraw();
        this._cancelProjectionRequests();
        this._clearNeighbours();
        this._clearTiles();
        if (this._routeSvg) this._routeSvg.replaceChildren();
        this._frame = Object.assign({}, frame, {
          w: Number(frame.w) || 10560,
          h: Number(frame.h) || 14144
        });
        if (!frame.preserveScale) this._nativeScale = 0;
        this._gesture = false;
        this._fitFrame = true;
        this._zoomOutStopped = false;
        this._centerPixel = null;
        this._centerPixelKey = "";
        this._centerLatLng = null;
        this._centerRequestKey = "";
        this._routeExact = false;
        this._routeError = false;
        this._routeProgressive = false;
        this._routeRetryCount = 0;
        if (this._map) {
          this._limitZoom();
          this._update();
          this._requestRoute();
        }
        return true;
      },
      clearFrame() {
        this._generation++;
        this._clearFrameTransition();
        this._cancelInteractionRequests();
        clearTimeout(this._routeTimer);
        clearTimeout(this._routeRetryTimer);
        this._cancelProgressiveRouteDraw();
        this._frame = null;
        this._nativeScale = 0;
        this._gesture = false;
        this._centerPixel = null;
        this._centerPixelKey = "";
        this._centerLatLng = null;
        this._centerRequestKey = "";
        this._cancelProjectionRequests();
        this._clearNeighbours();
        this._clearTiles();
        if (this._routeSvg) this._routeSvg.replaceChildren();
        this._routeSources = [];
        this._routeMarkers = [];
        this._routeRetryCount = 0;
        this._routeProgressive = false;
      },
      getFrame() {
        return this._frame;
      },
      _cancelProgressiveRouteDraw() {
        if (this._routeProgressFrame != null) {
          L.Util.cancelAnimFrame(this._routeProgressFrame);
          this._routeProgressFrame = null;
        }
      },
      _beginFrameTransition() {
        this._clearFrameTransition();
        if (this._container && this.getLoadedTileCount() > 0 && this._container.parentNode) {
          this._transitionContainer = this._container.cloneNode(true);
          this._transitionContainer.classList.add("dw-vex-frame-transition");
          this._container.parentNode.insertBefore(this._transitionContainer, this._container);
        }
        if (this._routeSvg && this._routeSvg.children.length && this._routeSvg.parentNode) {
          this._transitionRouteSvg = this._routeSvg.cloneNode(true);
          this._transitionRouteSvg.classList.remove("dw-vex-route--exact");
          this._transitionRouteSvg.classList.add("dw-vex-route-transition");
          for (const node of this._transitionRouteSvg.querySelectorAll(
            ".dw-vex-route-hit,.dw-vex-route-handle"
          )) node.remove();
          this._routeSvg.parentNode.insertBefore(this._transitionRouteSvg, this._routeSvg);
        }
        if (this._map && this._centerPixel) {
          this._transitionView = {
            pixel: this._centerPixel,
            latlng: this._centerLatLng,
            nativeScale: this._nativeScale,
            baseZoom: this._baseZoom
          };
        }
      },
      _clearFrameTransition(imageryOnly) {
        if (this._transitionContainer) {
          this._transitionContainer.remove();
          this._transitionContainer = null;
        }
        if (!imageryOnly && this._transitionRouteSvg) {
          this._transitionRouteSvg.remove();
          this._transitionRouteSvg = null;
        }
        if (!this._transitionContainer && !this._transitionRouteSvg) this._transitionView = null;
      },
      _estimatedCenterPixel(at) {
        if (!this._map || !this._frame) return null;
        const center = at || this._map.getCenter();
        if (this._centerPixelKey === latLngKey(center) && this._centerPixel) return this._centerPixel;
        if (!this._centerPixel || !this._centerLatLng) return this._fallbackPixel(center);
        return this._movedPixel(this._centerPixel, this._centerLatLng, center, this._scale());
      },
      // Moving the map by N screen pixels moves the photograph by N screen pixels.
      _movedPixel(pixel2, from, to, scale) {
        const zoom = this._map.getZoom();
        const moved = this._map.project(to, zoom).subtract(this._map.project(from, zoom));
        return [pixel2[0] + moved.x / scale, pixel2[1] + moved.y / scale];
      },
      // Nearest centre that keeps the screen filled by the photograph.
      _coveredPixel(pixel2, scale) {
        const size = this._map.getSize();
        return [[size.x, this._frame.w], [size.y, this._frame.h]].map(([view, photo], axis) => {
          const half = view / (2 * scale);
          return half * 2 >= photo ? photo / 2 : Math.max(half, Math.min(photo - half, pixel2[axis]));
        });
      },
      // Share of the screen's width or height, whichever is worse, with no photograph.
      getViewGap() {
        const pixel2 = this._estimatedCenterPixel();
        if (!pixel2) return 0;
        const scale = this._scale(), size = this._map.getSize();
        if (this._viewCovered(pixel2, scale)) return 0;
        const covered = this._coveredPixel(pixel2, scale);
        return Math.max(
          Math.abs(covered[0] - pixel2[0]) * scale / size.x,
          Math.abs(covered[1] - pixel2[1]) * scale / size.y
        );
      },
      // Slide the photograph until it fills the screen again.
      fitView() {
        if (!this._map || !this._frame || this._isMoving()) return;
        const pixel2 = this._estimatedCenterPixel(), scale = this._scale();
        if (this._viewCovered(pixel2, scale)) return;
        const covered = this._coveredPixel(pixel2, scale);
        const offset = L.point((covered[0] - pixel2[0]) * scale, (covered[1] - pixel2[1]) * scale);
        if (Math.abs(offset.x) < 1 && Math.abs(offset.y) < 1) return;
        this._beginGesture();
        this._map.panBy(offset, { animate: true });
      },
      _isMoving() {
        const { dragging, _animatingZoom: zooming, _panAnim: pan } = this._map;
        return !!(zooming || pan && pan._inProgress || dragging && dragging.moving && dragging.moving());
      },
      getLoadedTileCount() {
        let count = 0;
        for (const tile of this._tiles.values()) if (tile.loaded) count++;
        return count;
      },
      refresh() {
        if (this._map) {
          this._update();
          this._requestRoute();
        }
      },
      _ensureScale() {
        if (this._nativeScale || !this._map || !this._frame) return;
        const size = this._map.getSize();
        this._nativeScale = Math.max(size.x / this._frame.w, size.y / this._frame.h);
        this._baseZoom = this._map.getZoom();
      },
      _scale(zoom = this._map.getZoom()) {
        this._ensureScale();
        return this._nativeScale * 2 ** (zoom - this._baseZoom);
      },
      // Zooming out past the whole photograph would only add empty space.
      _limitZoom(keepZoom) {
        if (!this._map || !this._frame) return;
        this._ensureScale();
        const size = this._map.getSize();
        const cover = Math.max(size.x / this._frame.w, size.y / this._frame.h);
        let zoom = Math.ceil(this._baseZoom + Math.log2(cover / this._nativeScale) - (keepZoom || this._neighbours.size ? 0.07 : 1e-6));
        if (keepZoom) zoom = Math.min(zoom, this._map.getZoom());
        this._map.setMinZoom(Math.min(Math.max(zoom, this._previousMinZoom || 0), this._map.getMaxZoom()));
      },
      _onMapResize() {
        this._limitZoom();
        this._update();
      },
      _cancelPan() {
        this._panRequestId++;
        if (this._panHandle && typeof this._panHandle.abort === "function") this._panHandle.abort();
        this._panHandle = null;
      },
      _beginGesture() {
        this._cancelPan();
        if (!this._map || !this._frame) return;
        if (!this._centerPixel) {
          const center = this._map.getCenter();
          this._centerPixel = this._fallbackPixel(center);
          this._centerLatLng = L.latLng(center);
        }
        if (this._centerHandle && typeof this._centerHandle.abort === "function") this._centerHandle.abort();
        this._centerHandle = null;
        this._centerRequestKey = "";
        this._gesture = true;
      },
      _onMapMoveStart() {
        if (this._correcting) return;
        if (Date.now() - this._inputAt < INPUT_WINDOW_MS) this._beginGesture();
        else this._cancelPan();
      },
      // Keep the photograph filling the screen through a zoom.
      _coverZoom(center, zoom) {
        if (!this._frame || !this._centerPixel) return;
        const pixel2 = this._estimatedCenterPixel(center);
        if (!this._gesture && Math.hypot(
          pixel2[0] - this._centerPixel[0],
          pixel2[1] - this._centerPixel[1]
        ) * this._scale() > 1) return;
        if (this._viewCovered(pixel2, this._scale(zoom))) return;
        const covered = this._coveredPixel(pixel2, this._scale(zoom));
        if (Math.hypot(covered[0] - pixel2[0], covered[1] - pixel2[1]) < 1e-6) return;
        this._beginGesture();
        this._centerPixel = covered;
        this._centerLatLng = L.latLng(center);
        this._centerPixelKey = "";
      },
      _onMapZoomAnim(event) {
        this._coverZoom(event.center, event.zoom);
        this._layout(event.center, event.zoom);
      },
      _onMapZoom() {
        this._coverZoom(this._map.getCenter(), this._map.getZoom());
        this._layout();
      },
      _onMapZoomEnd() {
        this._zoomOutStopped = this._map.getZoom() <= this._map.getMinZoom();
        this._update();
      },
      _onMapMoveEnd() {
        if (this._correcting) return;
        if (this._gesture && !this._isMoving()) {
          this._promoteNeighbour();
          this._settleGesture();
        } else this._update();
      },
      // While the map moves, keep fetching tiles of this photo and the
      // adjacent ones so a pan runs on into the next photograph.
      _onMapMove() {
        if (this._correcting || !this._map || !this._frame || this._map._animatingZoom) return;
        const wait = 120 - (Date.now() - this._moveUpdateAt);
        if (wait > 0) {
          if (!this._moveTimer) {
            this._moveTimer = setTimeout(() => {
              this._moveTimer = null;
              this._onMapMove();
            }, wait);
          }
          return;
        }
        this._moveUpdateAt = Date.now();
        this._update(true);
      },
      // The photograph stays still; the map centre moves to the ground it shows.
      _settleGesture() {
        this._gesture = false;
        if (!this._map || !this._frame) return;
        const center = this._map.getCenter();
        const target = this._estimatedCenterPixel(center);
        if (this._centerPixelKey === latLngKey(center) || !options.transformPoints) {
          this._update();
          return;
        }
        if (target[0] < 0 || target[1] < 0 || target[0] > this._frame.w || target[1] > this._frame.h) {
          this._centerPixelKey = "";
          this._update();
          return;
        }
        const hold = () => {
          const at = this._map.getCenter();
          this._centerPixel = target;
          this._centerLatLng = L.latLng(at);
          this._centerPixelKey = latLngKey(at);
          this._update();
        };
        this._cancelPan();
        hold();
        const generation = this._generation, frame = this._frame;
        const requestId = this._panRequestId, zoom = this._map.getZoom();
        let handle = null;
        handle = options.transformPoints(frame, [target], "pixel-2-world", (points) => {
          if (generation !== this._generation || frame !== this._frame || requestId !== this._panRequestId || !this._map || this._map.getZoom() !== zoom || this._isMoving()) return;
          const point = points && points[0];
          if (point && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
            this._correcting = true;
            try {
              this._map.setView(L.latLng(point[1], point[0]), zoom, { animate: false });
            } finally {
              this._correcting = false;
            }
            hold();
          } else {
            this._centerPixelKey = "";
            this._update();
          }
          if (this._panHandle === handle) this._panHandle = null;
        });
        this._panHandle = handle && !handle.completed ? handle : null;
      },
      _fallbackPixel(latlng) {
        const uv = _vexcelInvBilinear(
          this._frame.corners,
          Number(latlng.lng),
          Number(latlng.lat)
        );
        return [uv[0] * this._frame.w, uv[1] * this._frame.h];
      },
      // Place the photograph for a map view. During an animated zoom the view is
      // the one being zoomed to, and Leaflet's CSS transition moves it there.
      _layout(center, zoom) {
        if (!this._map || !this._frame || !this._container || !this._routeSvg) return null;
        const size = this._map.getSize();
        const layerCenter = this._map.containerPointToLayerPoint([size.x / 2, size.y / 2]);
        const place = (pixel3, scale2, nodes, warp2) => {
          const left = layerCenter.x - pixel3[0] * scale2;
          const top = layerCenter.y - pixel3[1] * scale2;
          const base = `translate3d(${left}px,${top}px,0) scale(${scale2})`;
          for (const node of nodes) {
            if (node) node.style.transform = warp2 ? base + " " + _homographyCss(warp2) : base;
          }
          return { scale: scale2, left, top, base };
        };
        const old = this._transitionView;
        if (old) {
          const scaleAt = (z) => old.nativeScale * 2 ** (z - old.baseZoom);
          const pixel3 = this._movedPixel(
            old.pixel,
            old.latlng,
            center || this._map.getCenter(),
            scaleAt(this._map.getZoom())
          );
          place(
            pixel3,
            scaleAt(zoom ?? this._map.getZoom()),
            [this._transitionContainer, this._transitionRouteSvg]
          );
        }
        const pixel2 = this._estimatedCenterPixel(center);
        if (!pixel2) return null;
        const scale = this._scale(zoom);
        const warp = this._relaxWarp();
        const layout = place(pixel2, scale, [this._container, this._routeSvg], warp);
        layout.warp = warp;
        for (const neighbour of this._neighbours.values()) {
          if (!neighbour.routeSvg || !neighbour.toCurrent) continue;
          const toScreen = warp ? _vexcelComposeHomography(warp, neighbour.toCurrent) : neighbour.toCurrent;
          neighbour.routeSvg.style.transform = layout.base + " " + _homographyCss(toScreen);
          if (center) continue;
          const at = _vexcelApplyHomography(neighbour.fromCurrent, pixel2) || [neighbour.frame.w / 2, neighbour.frame.h / 2];
          const local = Math.sqrt(_homographyAreaScale(neighbour.toCurrent, at)) || 1;
          neighbour.routeSvg.style.setProperty("--dw-vex-px", String(1 / (scale * local)));
        }
        if (center) return layout;
        this._lastLayout = layout;
        this._sizePhotoRoot(this._currentRoot, this._frame);
        this._routeSvg.style.setProperty("--dw-vex-px", String(1 / scale));
        this._routeSvg.setAttribute("width", String(this._frame.w));
        this._routeSvg.setAttribute("height", String(this._frame.h));
        this._routeSvg.setAttribute("viewBox", `0 0 ${this._frame.w} ${this._frame.h}`);
        for (const handle of this._routeSvg.querySelectorAll(".dw-vex-route-handle")) {
          handle.setAttribute("r", String(7 / scale));
        }
        return layout;
      },
      _eventPixel(event, unbounded) {
        if (!this._routeSvg || !this._frame) return null;
        let point;
        const layout = this._lastLayout;
        if (layout && layout.warp && this._map) {
          const rect = this._map.getContainer().getBoundingClientRect();
          const at = this._map.containerPointToLayerPoint(
            L.point(event.clientX - rect.left, event.clientY - rect.top)
          );
          const p = _vexcelApplyHomography(
            _vexcelInvertHomography(layout.warp),
            [(at.x - layout.left) / layout.scale, (at.y - layout.top) / layout.scale]
          );
          if (!p) return null;
          point = { x: p[0], y: p[1] };
        } else {
          const matrix = this._routeSvg.getScreenCTM();
          if (!matrix) return null;
          try {
            point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
          } catch (_) {
            return null;
          }
        }
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
        if (!unbounded && (point.x < 0 || point.y < 0 || point.x > this._frame.w || point.y > this._frame.h)) {
          return null;
        }
        return [point.x, point.y];
      },
      // The adjacent photograph, and its pixel, under a point beyond this photo.
      _neighbourAt(pixel2) {
        if (!pixel2) return null;
        for (const neighbour of this._neighbours.values()) {
          if (neighbour.state !== "ready") continue;
          const p = _vexcelApplyHomography(neighbour.fromCurrent, pixel2);
          if (p && p[0] >= 0 && p[1] >= 0 && p[0] <= neighbour.frame.w && p[1] <= neighbour.frame.h) {
            return { frame: neighbour.frame, pixel: p };
          }
        }
        return null;
      },
      _photoAt(pixel2) {
        if (!pixel2 || !this._frame) return null;
        if (pixel2[0] >= 0 && pixel2[1] >= 0 && pixel2[0] <= this._frame.w && pixel2[1] <= this._frame.h) {
          return { frame: this._frame, pixel: pixel2 };
        }
        return this._neighbourAt(pixel2);
      },
      _frameIsLive(frame) {
        if (frame === this._frame) return true;
        for (const neighbour of this._neighbours.values()) {
          if (neighbour.frame === frame && neighbour.state === "ready") return true;
        }
        return false;
      },
      _projectPixel(pixel2, callback, isCurrent, onError, frame) {
        if (!pixel2 || !this._frame || !options.transformPoints) return;
        this._interactionQueue.push({
          pixel: pixel2.slice(),
          callback,
          isCurrent,
          onError,
          generation: this._generation,
          frame: frame || this._frame
        });
        this._pumpPixelProjection();
      },
      _queueInteractionAction(callback, isCurrent) {
        this._interactionQueue.push({
          action: callback,
          isCurrent,
          generation: this._generation,
          frame: this._frame
        });
        this._pumpPixelProjection();
      },
      _pumpPixelProjection() {
        if (this._interactionHandle || !this._interactionQueue.length) return;
        const request = this._interactionQueue.shift();
        if (request.generation !== this._generation || !this._frameIsLive(request.frame)) {
          if (request.generation === this._generation && request.onError && (!request.isCurrent || request.isCurrent())) request.onError();
          this._pumpPixelProjection();
          return;
        }
        if (request.action) {
          if (!request.isCurrent || request.isCurrent()) request.action();
          this._pumpPixelProjection();
          return;
        }
        let handle = null, settled = false;
        const pending = { abort() {
          if (handle && typeof handle.abort === "function") handle.abort();
        } };
        this._interactionHandle = pending;
        const finish = (points) => {
          settled = true;
          if (this._interactionHandle === handle || this._interactionHandle === pending) {
            this._interactionHandle = null;
          }
          const active = request.generation === this._generation && (!request.isCurrent || request.isCurrent());
          if (active) {
            const exact = this._frameIsLive(request.frame) && points && points[0];
            if (exact && Number.isFinite(exact[0]) && Number.isFinite(exact[1])) {
              request.callback(exact);
            } else if (request.onError) request.onError();
          }
          if (handle !== null) this._pumpPixelProjection();
        };
        handle = options.transformPoints(request.frame, [request.pixel], "pixel-2-world", finish);
        if (settled || handle && handle.completed) {
          this._interactionHandle = null;
          this._pumpPixelProjection();
        } else {
          this._interactionHandle = handle || pending;
        }
      },
      _projectMapEvent(event, type) {
        const suppressed = type === "click" && this._suppressRouteTouchClick;
        if (suppressed && Date.now() <= suppressed.until && Math.hypot(event.clientX - suppressed.x, event.clientY - suppressed.y) <= 12) {
          this._suppressRouteTouchClick = null;
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (suppressed && Date.now() > suppressed.until) this._suppressRouteTouchClick = null;
        if (!this._map || !this._frame || event.defaultPrevented || this._map.dragging && this._map.dragging.moved && this._map.dragging.moved()) return;
        const target = event.target;
        if (target && target.closest && target.closest(
          ".leaflet-control,.leaflet-popup,.dw-vex-ctl,.leaflet-interactive,.leaflet-marker-icon,.leaflet-tooltip,.dw-vex-route-hit,.dw-vex-route-handle"
        )) return;
        const photo = this._photoAt(this._eventPixel(event, true));
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!photo) return;
        const { pixel: pixel2, frame } = photo;
        const containerRect = this._map.getContainer().getBoundingClientRect();
        const containerPoint = L.point(
          event.clientX - containerRect.left,
          event.clientY - containerRect.top
        );
        this._projectPixel(pixel2, ([lng, lat]) => {
          const latlng = L.latLng(lat, lng);
          const data = {
            latlng,
            containerPoint,
            layerPoint: this._map.containerPointToLayerPoint(containerPoint),
            originalEvent: event
          };
          if (type === "click") this._map.fire("preclick", data);
          this._map.fire(type, data);
        }, null, null, frame);
      },
      _routeClick(event) {
        const handle = event.target && event.target.closest && event.target.closest(".dw-vex-route-handle");
        if (handle) {
          event.preventDefault();
          event.stopPropagation();
          if (Date.now() < (this._suppressMarkerClickUntil || 0)) return;
          const markerEntry = this._routeMarkers[Number(handle.dataset.markerIndex)];
          if (markerEntry && markerEntry.marker && typeof markerEntry.marker.fire === "function") {
            const marker = markerEntry.marker;
            this._queueInteractionAction(() => {
              this._map.fire("preclick", { latlng: marker.getLatLng(), originalEvent: event });
              marker.fire("click", { latlng: marker.getLatLng(), originalEvent: event });
              this._anchorPopup(event);
            }, () => this._map && this._map.hasLayer(marker) && this._routeMarkers.some((entry) => entry.marker === marker));
          }
          return;
        }
        const hit = event.target && event.target.closest && event.target.closest(".dw-vex-route-hit");
        if (!hit) return;
        event.preventDefault();
        event.stopPropagation();
        this._activateRouteHit(hit, event);
      },
      _activateRouteHit(hit, event) {
        const source = this._routeSources[Number(hit.dataset.sourceIndex)];
        const pixel2 = this._eventPixel(event);
        if (!source || !source.polyline || !pixel2) return;
        this._projectPixel(pixel2, ([lng, lat]) => {
          const latlng = L.latLng(lat, lng);
          const containerRect = this._map.getContainer().getBoundingClientRect();
          const containerPoint = L.point(
            event.clientX - containerRect.left,
            event.clientY - containerRect.top
          );
          const data = {
            latlng,
            containerPoint,
            layerPoint: this._map.containerPointToLayerPoint(containerPoint),
            originalEvent: event
          };
          this._map.fire("preclick", data);
          source.polyline.fire("click", data);
        }, () => this._map && this._map.hasLayer(source.polyline) && this._routeSources.some((entry) => entry.polyline === source.polyline));
      },
      _routeMarkerEvent(event, type) {
        const handle = event.target && event.target.closest && event.target.closest(".dw-vex-route-handle");
        if (!handle) return;
        event.preventDefault();
        event.stopPropagation();
        const markerEntry = this._routeMarkers[Number(handle.dataset.markerIndex)];
        if (!markerEntry || !markerEntry.marker || typeof markerEntry.marker.fire !== "function") return;
        const marker = markerEntry.marker;
        this._queueInteractionAction(() => {
          marker.fire(type, { latlng: marker.getLatLng(), originalEvent: event });
          this._anchorPopup(event);
        }, () => this._map && this._map.hasLayer(marker) && this._routeMarkers.some((entry) => entry.marker === marker));
      },
      _anchorPopup(event) {
        const popup = this._map && this._map._popup;
        if (!popup || !popup._container) return;
        const rect = this._map.getContainer().getBoundingClientRect();
        const point = this._map.containerPointToLayerPoint(
          L.point(event.clientX - rect.left, event.clientY - rect.top)
        );
        L.DomUtil.setPosition(popup._container, point);
      },
      _routePointerDown(event) {
        const hit = event.target && event.target.closest && event.target.closest(".dw-vex-route-hit");
        if (event.pointerType === "touch" && hit && event.isPrimary !== false) {
          this._routeTouch = {
            pointerId: event.pointerId,
            hit,
            startX: event.clientX,
            startY: event.clientY,
            moved: false
          };
          return;
        }
        if (event.pointerType === "touch" && this._routeTouch) this._routeTouch = null;
        const handle = event.target && event.target.closest && event.target.closest(".dw-vex-route-handle");
        if (!handle || event.button !== 0 || this._drag || handle.classList.contains("dw-vex-route-handle--stale")) return;
        const markerIndex = Number(handle.dataset.markerIndex);
        const markerEntry = this._routeMarkers[markerIndex];
        if (!markerEntry || !markerEntry.marker) return;
        if (markerEntry.marker.dragging && typeof markerEntry.marker.dragging.enabled === "function" && !markerEntry.marker.dragging.enabled()) return;
        event.preventDefault();
        event.stopPropagation();
        handle.setPointerCapture(event.pointerId);
        this._drag = {
          handle,
          markerEntry,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          moved: false
        };
      },
      _routePointerMove(event) {
        const touch = this._routeTouch;
        if (touch && touch.pointerId === event.pointerId && Math.hypot(event.clientX - touch.startX, event.clientY - touch.startY) > 8) {
          touch.moved = true;
        }
        const drag = this._drag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        if (!drag.moved && Math.hypot(
          event.clientX - drag.startX,
          event.clientY - drag.startY
        ) >= 3) {
          drag.moved = true;
          drag.handle.classList.add("dw-vex-route-handle--dragging");
        }
        if (!drag.moved) return;
        const pixel2 = this._eventPixel(event, true);
        drag.handle.classList.toggle("dw-vex-route-handle--outside", !this._photoAt(pixel2));
        if (!pixel2) return;
        drag.handle.setAttribute("cx", String(pixel2[0]));
        drag.handle.setAttribute("cy", String(pixel2[1]));
      },
      _routePointerUp(event) {
        const touch = this._routeTouch;
        if (touch && touch.pointerId === event.pointerId) {
          this._routeTouch = null;
          const mapMoved = this._map && this._map.dragging && this._map.dragging.moved && this._map.dragging.moved();
          if (!touch.moved && !mapMoved && touch.hit.isConnected) {
            this._suppressRouteTouchClick = {
              x: event.clientX,
              y: event.clientY,
              until: Date.now() + 700
            };
            this._activateRouteHit(touch.hit, event);
          }
        }
        const drag = this._drag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        this._drag = null;
        if (drag.handle.hasPointerCapture && drag.handle.hasPointerCapture(event.pointerId)) {
          drag.handle.releasePointerCapture(event.pointerId);
        }
        event.preventDefault();
        event.stopPropagation();
        drag.handle.classList.remove("dw-vex-route-handle--dragging", "dw-vex-route-handle--outside");
        if (!drag.moved) {
          setTimeout(() => this._applyPendingRouteDraw(), 0);
          return;
        }
        this._suppressMarkerClickUntil = Date.now() + 500;
        const drop = this._photoAt(this._eventPixel(event, true));
        if (!drop) {
          if (!this._applyPendingRouteDraw()) this._requestRoute();
          return;
        }
        this._routeGeneration++;
        if (this._routeHandle && typeof this._routeHandle.abort === "function") {
          this._routeHandle.abort();
        }
        this._routeHandle = null;
        this._pendingRouteDraw = null;
        this._projectPixel(
          drop.pixel,
          ([lng, lat]) => {
            const marker = drag.markerEntry.marker;
            if (!marker || typeof marker.setLatLng !== "function") return;
            marker.fire("dragstart", { originalEvent: event });
            marker.setLatLng(L.latLng(lat, lng));
            marker.fire("dragend", { originalEvent: event });
            this._scheduleRoute();
          },
          () => this._map && this._map.hasLayer(drag.markerEntry.marker) && this._routeMarkers.some((entry) => entry.marker === drag.markerEntry.marker),
          () => this._requestRoute(),
          drop.frame
        );
      },
      _routePointerCancel(event) {
        if (this._routeTouch && this._routeTouch.pointerId === event.pointerId) {
          this._routeTouch = null;
        }
        const drag = this._drag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        this._drag = null;
        if (drag.handle.hasPointerCapture && drag.handle.hasPointerCapture(event.pointerId)) {
          drag.handle.releasePointerCapture(event.pointerId);
        }
        drag.handle.classList.remove("dw-vex-route-handle--dragging", "dw-vex-route-handle--outside");
        if (!this._applyPendingRouteDraw()) this._requestRoute();
      },
      _applyPendingRouteDraw() {
        const pending = this._pendingRouteDraw;
        if (!pending || this._drag) return false;
        this._pendingRouteDraw = null;
        this._routeExact = pending.exact;
        this._routeError = !pending.exact;
        this._drawRoute(pending.paths, pending.markers);
        this._notify();
        return true;
      },
      _visibleTiles(downsample, layout) {
        const frame = this._frame;
        const sourceScale = 2 ** downsample;
        const span = TILE_SIZE * sourceScale;
        const topLeft = this._map.containerPointToLayerPoint([-96, -96]);
        const size = this._map.getSize();
        const bottomRight = this._map.containerPointToLayerPoint([size.x + 96, size.y + 96]);
        const minX = Math.max(0, (Math.min(topLeft.x, bottomRight.x) - layout.left) / layout.scale);
        const minY = Math.max(0, (Math.min(topLeft.y, bottomRight.y) - layout.top) / layout.scale);
        const maxX = Math.min(frame.w, (Math.max(topLeft.x, bottomRight.x) - layout.left) / layout.scale);
        const maxY = Math.min(frame.h, (Math.max(topLeft.y, bottomRight.y) - layout.top) / layout.scale);
        if (maxX <= minX || maxY <= minY) return [];
        const x0 = Math.max(0, Math.floor(minX / span));
        const y0 = Math.max(0, Math.floor(minY / span));
        const x1 = Math.min(Math.ceil(frame.w / span) - 1, Math.floor(maxX / span));
        const y1 = Math.min(Math.ceil(frame.h / span) - 1, Math.floor(maxY / span));
        const tiles = [];
        const centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2;
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const tx0 = x * span, ty0 = y * span;
            const tx1 = Math.min(frame.w, tx0 + span);
            const ty1 = Math.min(frame.h, ty0 + span);
            const dx = (tx0 + tx1) / 2 - centerX;
            const dy = (ty0 + ty1) / 2 - centerY;
            tiles.push({
              x,
              y,
              x0: tx0,
              y0: ty0,
              x1: tx1,
              y1: ty1,
              downsample,
              sourceScale,
              distance: dx * dx + dy * dy
            });
          }
        }
        return tiles.sort((a, b) => a.distance - b.distance);
      },
      _chooseTiles(layout) {
        const dpr = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
        let downsample = Math.max(0, Math.min(
          3,
          Math.ceil(Math.log2(Math.max(1, 1 / (layout.scale * dpr))))
        ));
        let tiles = this._visibleTiles(downsample, layout);
        const budget = L.Browser && L.Browser.mobile ? 48 : 96;
        const coarsest = _vexcelMaxDownsample(this._frame.w, this._frame.h);
        while (tiles.length > budget && downsample < coarsest) {
          tiles = this._visibleTiles(++downsample, layout);
        }
        return tiles.slice(0, budget);
      },
      _update(moving) {
        if (!this._map || !this._container || !this._frame) return;
        const layout = this._layout();
        if (!layout) return;
        if (!moving) this._requestCenterPixel();
        const required = /* @__PURE__ */ new Set();
        const tiles = this._chooseTiles(layout);
        for (const tile of tiles) required.add(tile.downsample + "/" + tile.x + "/" + tile.y);
        this._requiredTiles = required;
        for (const [key, tile] of this._tiles) {
          if (!required.has(key) && !tile.loaded) this._removeTile(key, tile);
        }
        const currentBase = options.tileBase ? options.tileBase(this._frame) : this._frame.tileBase;
        for (const tile of tiles) {
          const key = tile.downsample + "/" + tile.x + "/" + tile.y;
          let record = this._tiles.get(key);
          if (record && record.failed && currentBase && record.lastTileBase && currentBase !== record.lastTileBase) {
            record.tries = 0;
            record.retryAt = 0;
          }
          if (record && record.failed && record.tries < 3 && Date.now() >= record.retryAt) {
            record.failed = false;
            this._queue.push(record);
          }
          if (!record) {
            record = this._createTile(key, tile);
            this._tiles.set(key, record);
            this._queue.push(record);
          }
        }
        this._updateNeighbours(layout);
        this._pump();
        this._pruneStaleTiles();
        this._notify();
      },
      _pruneStaleTiles(owner) {
        if (owner) {
          const required = owner.required || /* @__PURE__ */ new Set();
          let settled2 = true;
          for (const key of required) {
            const tile = owner.tiles.get(key);
            if (!tile || !tile.loaded && !(tile.failed && tile.tries >= 3)) {
              settled2 = false;
              break;
            }
          }
          const stale2 = [...owner.tiles].filter(([key, tile]) => !required.has(key) && tile.loaded);
          const keep = settled2 && required.size ? 0 : L.Browser && L.Browser.mobile ? 24 : 48;
          for (let i = 0; i < stale2.length - keep; i++) this._removeTile(stale2[i][0], stale2[i][1], owner.tiles);
          return;
        }
        if (!this._requiredTiles) return;
        if (!this._requiredTiles.size) {
          for (const [key, tile] of [...this._tiles]) this._removeTile(key, tile);
          return;
        }
        let settled = true;
        for (const key of this._requiredTiles) {
          const tile = this._tiles.get(key);
          if (!tile || !tile.loaded && !(tile.failed && tile.tries >= 3)) {
            settled = false;
            break;
          }
        }
        const stale = [...this._tiles].filter(([key, tile]) => !this._requiredTiles.has(key) && tile.loaded);
        const staleLimit = L.Browser && L.Browser.mobile ? 48 : 96;
        const removeCount = settled ? stale.length : Math.max(0, stale.length - staleLimit);
        for (let i = 0; i < removeCount; i++) {
          const [key, tile] = stale[i];
          this._removeTile(key, tile);
        }
      },
      _createPhotoRoot(neighbour) {
        const root = document.createElement("div");
        root.className = neighbour ? "dw-vex-neighbour" : "dw-vex-photo";
        root.style.cssText = "position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none";
        if (neighbour && this._currentRoot) this._container.insertBefore(root, this._currentRoot);
        else this._container.appendChild(root);
        return root;
      },
      // A wrapper without the photo's size gets its tiles culled from paint
      // when the map pane moves them into view.
      _sizePhotoRoot(root, frame) {
        if (!root || !frame) return;
        const width = frame.w + "px", height = frame.h + "px";
        if (root.style.width !== width) root.style.width = width;
        if (root.style.height !== height) root.style.height = height;
        if (root.dataset.imageName !== frame.name) root.dataset.imageName = frame.name;
      },
      _createTile(key, tile, owner) {
        const root = document.createElement("div");
        root.className = "dw-vex-warp-tile";
        root.dataset.tile = key;
        if (owner) root.className = "dw-vex-neighbour-tile";
        root.dataset.imageName = owner ? owner.frame.name : this._frame.name;
        root.style.cssText = "position:absolute;pointer-events:none;overflow:hidden";
        root.style.left = tile.x0 + "px";
        root.style.top = tile.y0 + "px";
        root.style.width = tile.x1 - tile.x0 + "px";
        root.style.height = tile.y1 - tile.y0 + "px";
        (owner ? owner.root : this._currentRoot || this._container).appendChild(root);
        const img = document.createElement("img");
        img.alt = "";
        img.setAttribute("role", "presentation");
        const fullSpan = TILE_SIZE * tile.sourceScale;
        img.style.cssText = "display:block;max-width:none;opacity:0;width:" + fullSpan + "px;height:" + fullSpan + "px";
        root.appendChild(img);
        return Object.assign({
          key,
          root,
          img,
          loaded: false,
          removed: false,
          tries: 0,
          retryAt: 0,
          owner: owner || null
        }, tile);
      },
      _requestCenterPixel() {
        if (!options.transformPoints || !this._map || !this._frame || this._gesture) return;
        const center = this._map.getCenter();
        const key = latLngKey(center);
        if (key === this._centerPixelKey || key === this._centerRequestKey) return;
        if (this._centerHandle && typeof this._centerHandle.abort === "function") {
          this._centerHandle.abort();
        }
        this._centerHandle = null;
        this._centerRequestKey = key;
        const generation = this._generation, frame = this._frame;
        let handle = null;
        handle = options.transformPoints(
          frame,
          [[center.lng, center.lat]],
          "world-2-pixel",
          (pixels) => {
            if (generation !== this._generation || frame !== this._frame) return;
            if (pixels && pixels[0] && isFinite(pixels[0][0]) && isFinite(pixels[0][1])) {
              this._centerPixel = pixels[0];
              this._centerPixelKey = key;
              this._centerLatLng = L.latLng(center);
              this._update();
            }
            if (this._centerRequestKey === key) this._centerRequestKey = "";
            if (this._centerHandle === handle) this._centerHandle = null;
            if (this._fitFrame) {
              this._fitFrame = false;
              this.fitView();
            }
          }
        );
        this._centerHandle = handle && !handle.completed ? handle : null;
      },
      // The route as ground samples inside one photograph's footprint. The
      // same samples are used whichever photo is current, so their exact
      // camera pixels can be reused.
      _routePlan(frame, rawModel) {
        const sources = Array.isArray(rawModel && rawModel.paths) ? rawModel.paths.filter((entry) => entry && Array.isArray(entry.points)) : [];
        const clippedPaths = [];
        for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
          for (const points of _vexcelClipPathToQuad(
            sources[sourceIndex].points,
            frame.corners
          )) {
            clippedPaths.push({ points, sourceIndex });
          }
        }
        const totalMeters = clippedPaths.reduce((total, entry) => total + _vexcelPathLengthMeters(entry.points), 0);
        const routeSpacing = Math.max(3, totalMeters / 1800);
        const paths = clippedPaths.map((entry) => ({
          sourceIndex: entry.sourceIndex,
          points: _vexcelDensifyPath(entry.points, routeSpacing)
        }));
        const markers = (Array.isArray(rawModel && rawModel.markers) ? rawModel.markers : []).filter((entry) => entry && Array.isArray(entry.point) && Number.isFinite(entry.point[0]) && Number.isFinite(entry.point[1]) && _pointInQuad(frame.corners, entry.point[0], entry.point[1]));
        return { sources, paths, markers };
      },
      // Pixel coordinates belong to one camera image, not to the current
      // zoom or the route. Keep a bounded, memory-only cache for revisits.
      _pixelCache(photo) {
        const cache = this._photoPixels.get(photo) || /* @__PURE__ */ new Map();
        this._photoPixels.delete(photo);
        this._photoPixels.set(photo, cache);
        if (this._photoPixels.size > 4 + NEIGHBOUR_LIMIT) {
          this._photoPixels.delete(this._photoPixels.keys().next().value);
        }
        return cache;
      },
      _requestRoute() {
        if (!this._map || !this._frame || !this._routeSvg || !options.getRouteModel && !options.getRoutePaths) return;
        clearTimeout(this._routeTimer);
        this._routeGeneration++;
        if (this._routeHandle && typeof this._routeHandle.abort === "function") {
          this._routeHandle.abort();
        }
        this._routeHandle = null;
        this._routeProgress = 0;
        const rawModel = this._readRouteModel();
        this._routeKey = this._currentRouteKey(rawModel);
        const { sources, paths, markers } = this._routePlan(this._frame, rawModel);
        this._routeSources = sources;
        this._routeMarkers = markers;
        if (!paths.length && !markers.length) {
          this._routeExact = true;
          this._routeError = false;
          this._drawRoute([], []);
          this._notify();
          return;
        }
        const cache = this._pixelCache(this._frame.name);
        const flat = [], targets = [], missing = /* @__PURE__ */ new Map();
        const place = (point, array, index) => {
          const key = point[0] + "," + point[1];
          const hit = cache.get(key);
          if (hit) {
            array[index] = hit;
            return;
          }
          if (!missing.has(key)) {
            missing.set(key, flat.length);
            flat.push(point);
            targets.push({ key, slots: [] });
          }
          targets[missing.get(key)].slots.push({ array, index });
        };
        const projected = paths.map((entry) => ({
          sourceIndex: entry.sourceIndex,
          points: entry.points.map(() => null)
        }));
        const projectedMarkers = markers.map((entry) => ({ entry, point: null }));
        for (let pathIdx = 0; pathIdx < paths.length; pathIdx++) {
          for (let pointIdx = 0; pointIdx < paths[pathIdx].points.length; pointIdx++) {
            place(paths[pathIdx].points[pointIdx], projected[pathIdx].points, pointIdx);
          }
        }
        for (let markerIdx = 0; markerIdx < markers.length; markerIdx++) {
          place(markers[markerIdx].point, projectedMarkers[markerIdx], "point");
        }
        this._routeExact = false;
        this._routeError = false;
        this._routeProgressive = false;
        if (flat.length) this._notify();
        if (!options.transformPoints) {
          this._routeError = true;
          this._drawRoute([], []);
          this._notify();
          return;
        }
        const generation = this._generation, routeGeneration = this._routeGeneration;
        const frame = this._frame;
        const applyPixels = (pixels, start) => {
          let valid = false;
          for (let i = 0; i < pixels.length; i++) {
            const pixel2 = pixels[i];
            if (!pixel2 || !isFinite(pixel2[0]) || !isFinite(pixel2[1])) continue;
            valid = true;
            const target = targets[start + i];
            if (!target) continue;
            for (const slot of target.slots) slot.array[slot.index] = pixel2;
            cache.set(target.key, pixel2);
            if (cache.size > 4096) cache.delete(cache.keys().next().value);
          }
          return valid;
        };
        let handle = null;
        const finish = (pixels, transformStatus) => {
          if (generation !== this._generation || routeGeneration !== this._routeGeneration || frame !== this._frame) return;
          if (transformStatus && transformStatus.failedChunks > 0 && transformStatus.successfulChunks === 0) {
            if (this._routeRetryCount < 2) {
              this._routeRetryCount++;
              const retryGeneration = this._generation;
              this._routeRetryTimer = setTimeout(() => {
                if (retryGeneration === this._generation && frame === this._frame) {
                  this._requestRoute();
                }
              }, 300 * this._routeRetryCount);
              if (this._routeHandle === handle) this._routeHandle = null;
              return;
            }
            this._routeError = true;
            this._notify();
            if (this._routeHandle === handle) this._routeHandle = null;
            return;
          }
          if (!pixels || pixels.length !== flat.length) {
            this._routeError = true;
            this._drawRoute([], []);
            this._notify();
            if (this._routeHandle === handle) this._routeHandle = null;
            return;
          }
          this._routeRetryCount = 0;
          clearTimeout(this._routeRetryTimer);
          applyPixels(pixels, 0);
          this._cancelProgressiveRouteDraw();
          this._routeProgressive = false;
          if (this._drag) {
            this._pendingRouteDraw = {
              paths: projected,
              markers: projectedMarkers,
              exact: true
            };
          } else {
            this._routeExact = true;
            this._routeError = false;
            this._drawRoute(projected, projectedMarkers);
            this._notify();
          }
          if (this._routeHandle === handle) this._routeHandle = null;
          this._requestNeighbourRoutes();
        };
        if (!flat.length) {
          finish([]);
          return;
        }
        let received = 0;
        handle = options.transformPoints(frame, flat, "world-2-pixel", finish, (chunkPixels, start) => {
          if (generation !== this._generation || routeGeneration !== this._routeGeneration || frame !== this._frame || this._drag || !applyPixels(chunkPixels, start)) return;
          this._routeProgressive = true;
          received += chunkPixels.length;
          this._routeProgress = Math.floor(100 * received / flat.length);
          if (this._routeProgressFrame == null) {
            this._routeProgressFrame = L.Util.requestAnimFrame(() => {
              this._routeProgressFrame = null;
              if (generation !== this._generation || routeGeneration !== this._routeGeneration || frame !== this._frame || this._drag) return;
              if (!this._routeSvg.querySelector(".dw-vex-route-visual:not([data-partial])")) {
                this._drawRoute(projected, [], false);
              }
              this._notify();
            }, this);
          }
        }, this._map.getCenter());
        this._routeHandle = handle && !handle.completed ? handle : null;
      },
      _drawRoute(paths, markers, interactive = true, svg = this._routeSvg, frame = this._frame) {
        if (!svg || !frame) return;
        if (svg === this._routeSvg && this._transitionRouteSvg) {
          this._transitionRouteSvg.remove();
          this._transitionRouteSvg = null;
        }
        svg.replaceChildren();
        const rendered = [];
        for (const entry of paths) {
          const points = entry.points || entry;
          const source = this._routeSources[entry.sourceIndex];
          const options2 = source && source.polyline && source.polyline.options || {};
          const sourceWeight = Number.isFinite(Number(options2.weight)) ? Number(options2.weight) : 8;
          const sourceOpacity = Number.isFinite(Number(options2.opacity)) ? Number(options2.opacity) : 0.4;
          for (const segment of _vexcelClipPathToRect(points, frame.w, frame.h)) {
            rendered.push({
              d: segment.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" "),
              sourceIndex: entry.sourceIndex == null ? -1 : entry.sourceIndex,
              color: String(options2.color || "#9400D3"),
              weight: Math.max(8, sourceWeight),
              opacity: Math.max(0.9, sourceOpacity),
              lineCap: String(options2.lineCap || "round"),
              lineJoin: String(options2.lineJoin || "round"),
              dashArray: options2.dashArray == null ? "" : String(options2.dashArray),
              dashOffset: options2.dashOffset == null ? "" : String(options2.dashOffset)
            });
          }
        }
        for (const item of rendered) {
          const casing = document.createElementNS("http://www.w3.org/2000/svg", "path");
          casing.classList.add("dw-vex-route-casing");
          casing.dataset.sourceIndex = String(item.sourceIndex);
          casing.setAttribute("d", item.d);
          casing.setAttribute("fill", "none");
          casing.setAttribute("stroke", "#fff");
          casing.setAttribute("stroke-width", String(item.weight + 5));
          casing.style.strokeWidth = screenPx(item.weight + 5);
          casing.setAttribute("stroke-opacity", "0.9");
          casing.setAttribute("stroke-linecap", "round");
          casing.setAttribute("stroke-linejoin", "round");
          svg.appendChild(casing);
        }
        for (const item of rendered) {
          const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
          path.classList.add("dw-vex-route-visual");
          path.dataset.sourceIndex = String(item.sourceIndex);
          if (!interactive) path.dataset.partial = "true";
          path.setAttribute("d", item.d);
          path.setAttribute("fill", "none");
          path.setAttribute("stroke", item.color);
          path.setAttribute("stroke-width", String(item.weight));
          path.style.strokeWidth = screenPx(item.weight);
          path.setAttribute("stroke-opacity", String(item.opacity));
          path.setAttribute("stroke-linecap", item.lineCap);
          path.setAttribute("stroke-linejoin", item.lineJoin);
          if (item.dashArray) path.setAttribute("stroke-dasharray", item.dashArray);
          if (item.dashArray) path.style.strokeDasharray = item.dashArray.split(/[\s,]+/).map(
            (dash) => Number.isFinite(Number(dash)) ? screenPx(dash) : dash
          ).join(" ");
          if (item.dashOffset) path.setAttribute("stroke-dashoffset", item.dashOffset);
          svg.appendChild(path);
        }
        if (interactive) for (const item of rendered) {
          const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
          hit.classList.add("dw-vex-route-hit");
          hit.dataset.sourceIndex = String(item.sourceIndex);
          hit.setAttribute("d", item.d);
          hit.setAttribute("fill", "none");
          hit.setAttribute("stroke", "transparent");
          hit.style.strokeWidth = screenPx(Math.max(20, item.weight + 12));
          hit.setAttribute("stroke-linecap", "round");
          hit.setAttribute("stroke-linejoin", "round");
          svg.appendChild(hit);
        }
        const scale = this._scale() || 1;
        if (interactive) for (let markerIdx = 0; markerIdx < (markers || []).length; markerIdx++) {
          const marker = markers[markerIdx];
          const point = marker && marker.point;
          if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) || point[0] < 0 || point[1] < 0 || point[0] > this._frame.w || point[1] > this._frame.h) {
            continue;
          }
          const type = marker.entry && marker.entry.type || "via";
          const colors = {
            start: "#7ac943",
            end: "#ef2929",
            via: "#fff",
            waypoint: "#2684ff"
          };
          const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          circle.classList.add("dw-vex-route-handle", "dw-vex-route-handle--" + type);
          const sourceMarker = marker.entry && marker.entry.marker;
          if (sourceMarker && sourceMarker.dragging && typeof sourceMarker.dragging.enabled === "function" && !sourceMarker.dragging.enabled()) {
            circle.classList.add("dw-vex-route-handle--disabled");
          }
          circle.dataset.markerIndex = String(markerIdx);
          circle.setAttribute("cx", String(point[0]));
          circle.setAttribute("cy", String(point[1]));
          circle.setAttribute("r", String(7 / scale));
          circle.setAttribute("fill", colors[type] || colors.via);
          circle.setAttribute("stroke", "#333");
          circle.style.strokeWidth = screenPx(2);
          svg.appendChild(circle);
        }
      },
      // ---- Adjacent photographs ------------------------------------------
      // Near an edge the next photograph of the same direction, date and band
      // is fetched and drawn behind this one, mapped onto its ground through
      // camera control points. A pan therefore runs on into it; when the pan
      // ends with the centre in that photo it becomes the current one without
      // the picture moving, and then eases into its own undistorted view.
      addNeighbour(frame) {
        if (!this._map || !this._frame || !frame || !frame.name || !Array.isArray(frame.corners) || frame.corners.length !== 4 || frame.name === this._frame.name) return false;
        const existing = this._neighbours.get(frame.name);
        if (existing) return existing.state !== "failed";
        if (!this._footprintsOverlap(this._frame.corners, frame.corners)) return false;
        if (this._neighbours.size >= NEIGHBOUR_LIMIT && !this._evictNeighbour()) return false;
        const neighbour = {
          frame: Object.assign({}, frame, {
            w: Number(frame.w) || 10560,
            h: Number(frame.h) || 14144
          }),
          state: "fitting",
          tiles: /* @__PURE__ */ new Map(),
          required: /* @__PURE__ */ new Set(),
          root: null,
          routeSvg: null,
          toCurrent: null,
          fromCurrent: null,
          routeKey: "",
          seenAt: Date.now(),
          visible: true,
          handles: []
        };
        this._neighbours.set(frame.name, neighbour);
        this._fitNeighbour(neighbour);
        return true;
      },
      getNeighbours() {
        return [...this._neighbours.values()].map((neighbour) => ({
          name: neighbour.frame.name,
          state: neighbour.state,
          fitError: neighbour.fitError,
          tiles: neighbour.tiles.size
        }));
      },
      _footprintsOverlap(a, b) {
        for (const [one, other] of [[a, b], [b, a]]) {
          for (let i = 0; i <= 4; i++) {
            for (let j = 0; j <= 4; j++) {
              const g = _vexcelBilinear(one, i / 4, j / 4);
              if (_pointInQuad(other, g[0], g[1])) return true;
            }
          }
        }
        return false;
      },
      _evictNeighbour() {
        let victim = null;
        const rank = (neighbour) => [neighbour.state === "failed" ? 0 : 1, neighbour.seenAt];
        for (const neighbour of this._neighbours.values()) {
          if (neighbour.visible && neighbour.state !== "failed") continue;
          const [a, b] = rank(neighbour), [c, d] = victim ? rank(victim) : [Infinity, Infinity];
          if (a < c || a === c && b < d) victim = neighbour;
        }
        if (victim) this._removeNeighbour(victim);
        return !!victim;
      },
      _removeNeighbour(neighbour) {
        for (const handle of neighbour.handles) {
          if (handle && typeof handle.abort === "function") handle.abort();
        }
        neighbour.handles = [];
        for (const [key, tile] of [...neighbour.tiles]) this._removeTile(key, tile, neighbour.tiles);
        if (neighbour.root) neighbour.root.remove();
        if (neighbour.routeSvg) neighbour.routeSvg.remove();
        neighbour.root = null;
        neighbour.routeSvg = null;
        if (this._neighbours.get(neighbour.frame.name) === neighbour) {
          this._neighbours.delete(neighbour.frame.name);
        }
      },
      _clearNeighbours() {
        this._stopRelax();
        if (this._lookupHandle) this._lookupHandle.cancelled = true;
        this._lookupHandle = null;
        this._lookups.clear();
        const routeRequest = this._neighbourRouteHandle;
        this._neighbourRouteHandle = null;
        if (routeRequest && routeRequest.handle && typeof routeRequest.handle.abort === "function") {
          routeRequest.handle.abort();
        }
        for (const neighbour of [...this._neighbours.values()]) this._removeNeighbour(neighbour);
      },
      // Fit the mapping from the neighbour's pixels to this photo's pixels on
      // ground points both photographs show, through Vexcel's camera model.
      _fitNeighbour(neighbour) {
        const current = this._frame, generation = this._generation;
        if (!options.transformPoints || !current) {
          neighbour.state = "failed";
          return;
        }
        const grid = (corners, steps) => {
          const points = [];
          for (let i = 0; i < steps; i++) {
            for (let j = 0; j < steps; j++) {
              points.push(_vexcelBilinear(
                corners,
                0.04 + 0.92 * i / (steps - 1),
                0.04 + 0.92 * j / (steps - 1)
              ));
            }
          }
          return points;
        };
        let ground = grid(neighbour.frame.corners, 7).concat(grid(current.corners, 7)).filter((g) => _pointInQuad(current.corners, g[0], g[1]) && _pointInQuad(neighbour.frame.corners, g[0], g[1]));
        if (ground.length < 6) ground = grid(neighbour.frame.corners, 4);
        if (ground.length > 16) {
          const step = ground.length / 16;
          ground = Array.from({ length: 16 }, (_, i) => ground[Math.floor(i * step)]);
        }
        const answers = /* @__PURE__ */ new Map();
        const settle = () => {
          if (answers.size < 2) return;
          neighbour.handles = [];
          if (generation !== this._generation || this._neighbours.get(neighbour.frame.name) !== neighbour) return;
          if (current !== this._frame) {
            this._fitNeighbour(neighbour);
            return;
          }
          const own = answers.get("current"), theirs = answers.get("neighbour");
          const src = [], dst = [];
          for (let i = 0; i < ground.length; i++) {
            const a = theirs[i], b = own[i];
            if (a && b && [a[0], a[1], b[0], b[1]].every(Number.isFinite)) {
              src.push(a);
              dst.push(b);
            }
          }
          const toCurrent = src.length >= 5 ? _vexcelFitHomography(src, dst) : null;
          const fromCurrent = _vexcelInvertHomography(toCurrent);
          let error = Infinity;
          if (toCurrent && fromCurrent) {
            let sum = 0;
            for (let i = 0; i < src.length; i++) {
              const p = _vexcelApplyHomography(toCurrent, src[i]);
              sum += p ? (p[0] - dst[i][0]) ** 2 + (p[1] - dst[i][1]) ** 2 : Infinity;
            }
            error = Math.sqrt(sum / src.length);
          }
          neighbour.fitError = error;
          if (!(error <= NEIGHBOUR_FIT_LIMIT * Math.max(current.w, current.h))) {
            neighbour.state = "failed";
            this._neighbourFailed();
            return;
          }
          neighbour.state = "ready";
          neighbour.toCurrent = toCurrent;
          neighbour.fromCurrent = fromCurrent;
          neighbour.root = this._createPhotoRoot(true);
          neighbour.root.dataset.imageName = neighbour.frame.name;
          this._sizePhotoRoot(neighbour.root, neighbour.frame);
          neighbour.root.style.transform = _homographyCss(toCurrent);
          neighbour.routeSvg = this._createNeighbourRouteSvg(neighbour.frame);
          this._update(this._isMoving());
          this._promoteIfIdle();
        };
        const ask = (frame, name) => {
          let done = false;
          const handle = options.transformPoints(frame, ground, "world-2-pixel", (pixels) => {
            done = true;
            answers.set(name, Array.isArray(pixels) ? pixels : []);
            settle();
          });
          if (!done && handle) neighbour.handles.push(handle);
        };
        ask(current, "current");
        ask(neighbour.frame, "neighbour");
      },
      _createNeighbourRouteSvg(frame) {
        if (!this._routeSvg || !this._routeSvg.parentNode) return null;
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.classList.add("dw-vex-route-neighbour", "leaflet-zoom-animated");
        svg.dataset.imageName = frame.name;
        svg.style.cssText = "position:absolute;left:0;top:0;overflow:visible;transform-origin:0 0;pointer-events:none;will-change:transform";
        svg.setAttribute("width", String(frame.w));
        svg.setAttribute("height", String(frame.h));
        svg.setAttribute("viewBox", `0 0 ${frame.w} ${frame.h}`);
        this._routeSvg.parentNode.insertBefore(svg, this._routeSvg);
        return svg;
      },
      // No adjacent photograph after all: slide this one back over the gap.
      _neighbourFailed() {
        if (!this._map || this._gesture || this._isMoving()) return;
        if (this.getViewGap() > 0.1) this.fitView();
      },
      _viewRect(layout, margin) {
        const size = this._map.getSize();
        const mx = size.x * margin, my = size.y * margin;
        const a = this._map.containerPointToLayerPoint([-mx, -my]);
        const b = this._map.containerPointToLayerPoint([size.x + mx, size.y + my]);
        return [
          (Math.min(a.x, b.x) - layout.left) / layout.scale,
          (Math.min(a.y, b.y) - layout.top) / layout.scale,
          (Math.max(a.x, b.x) - layout.left) / layout.scale,
          (Math.max(a.y, b.y) - layout.top) / layout.scale
        ];
      },
      _insideCurrent(p) {
        return p[0] >= 0 && p[1] >= 0 && p[0] <= this._frame.w && p[1] <= this._frame.h;
      },
      _neighbourCovers(p) {
        let ground = null;
        for (const neighbour of this._neighbours.values()) {
          if (neighbour.state === "ready") {
            const q = _vexcelApplyHomography(neighbour.fromCurrent, p);
            if (q && q[0] >= 0 && q[1] >= 0 && q[0] <= neighbour.frame.w && q[1] <= neighbour.frame.h) {
              return true;
            }
          } else if (neighbour.state === "fitting") {
            ground = ground || this._approxGround(p);
            if (_pointInQuad(neighbour.frame.corners, ground[0], ground[1])) return true;
          }
        }
        return false;
      },
      // Whether this photo and its adjacent ones fill the screen for a view.
      _viewCovered(pixel2, scale) {
        if (!this._neighbours.size || !this._map || !this._frame || !pixel2) return false;
        const size = this._map.getSize();
        for (let i = 0; i <= 4; i++) {
          for (let j = 0; j <= 4; j++) {
            const p = [
              pixel2[0] + (i / 4 - 0.5) * size.x / scale,
              pixel2[1] + (j / 4 - 0.5) * size.y / scale
            ];
            if (!this._insideCurrent(p) && !this._neighbourCovers(p)) return false;
          }
        }
        return true;
      },
      // Rough ground beyond this photo's edge, only to choose where to look
      // for the next photograph.
      _approxGround(p) {
        return _vexcelBilinear(this._frame.corners, p[0] / this._frame.w, p[1] / this._frame.h);
      },
      _updateNeighbours(layout) {
        if (!this._frame || !this._map) return;
        const view = this._viewRect(layout, 0.35);
        for (const neighbour of this._neighbours.values()) {
          if (neighbour.state === "ready") this._updateNeighbourTiles(neighbour, layout, view);
        }
        this._discoverNeighbours(view);
        this._requestNeighbourRoutes();
      },
      _discoverNeighbours(view) {
        if (!options.findNeighbour || this._lookupHandle || this._lookups.size >= NEIGHBOUR_LOOKUP_LIMIT) return;
        const frame = this._frame;
        const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2;
        let best = null;
        for (let i = 0; i <= 4; i++) {
          for (let j = 0; j <= 4; j++) {
            const p = [view[0] + (view[2] - view[0]) * i / 4, view[1] + (view[3] - view[1]) * j / 4];
            if (this._insideCurrent(p) || this._neighbourCovers(p)) continue;
            const key = Math.floor(3 * p[0] / frame.w) + "," + Math.floor(3 * p[1] / frame.h);
            if (this._lookups.has(key)) continue;
            const distance = (p[0] - cx) ** 2 + (p[1] - cy) ** 2;
            if (!best || distance < best.distance) best = { key, p, distance };
          }
        }
        if (!best) return;
        const ground = this._approxGround(best.p);
        if (!ground.every(Number.isFinite)) {
          this._lookups.set(best.key, "none");
          return;
        }
        const generation = this._generation, request = { cancelled: false };
        this._lookups.set(best.key, "pending");
        this._lookupHandle = request;
        options.findNeighbour(frame, ground[0], ground[1], (found) => {
          if (request.cancelled || generation !== this._generation || frame !== this._frame) return;
          this._lookupHandle = null;
          this._lookups.set(best.key, found ? "found" : "none");
          if (found) this.addNeighbour(found);
          if (this._map) this._update(this._isMoving());
        });
      },
      _updateNeighbourTiles(neighbour, layout, view) {
        const { frame } = neighbour;
        const corners = [];
        for (let i = 0; i <= 2; i++) {
          for (let j = 0; j <= 2; j++) {
            corners.push(_vexcelApplyHomography(
              neighbour.fromCurrent,
              [view[0] + (view[2] - view[0]) * i / 2, view[1] + (view[3] - view[1]) * j / 2]
            ));
          }
        }
        let minX = 0, minY = 0, maxX = frame.w, maxY = frame.h;
        if (corners.every(Boolean)) {
          minX = Math.max(0, Math.min(...corners.map((p) => p[0])));
          minY = Math.max(0, Math.min(...corners.map((p) => p[1])));
          maxX = Math.min(frame.w, Math.max(...corners.map((p) => p[0])));
          maxY = Math.min(frame.h, Math.max(...corners.map((p) => p[1])));
        }
        const required = /* @__PURE__ */ new Set();
        neighbour.required = required;
        neighbour.visible = maxX > minX && maxY > minY;
        if (!neighbour.visible) {
          this._pruneStaleTiles(neighbour);
          return;
        }
        neighbour.seenAt = Date.now();
        const middle = [(minX + maxX) / 2, (minY + maxY) / 2];
        const scale = layout.scale * Math.sqrt(_homographyAreaScale(neighbour.toCurrent, middle) || 1);
        const dpr = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
        const coarsest = _vexcelMaxDownsample(frame.w, frame.h);
        let downsample = Math.max(0, Math.min(
          coarsest,
          Math.ceil(Math.log2(Math.max(1, 1 / (scale * dpr))))
        ));
        const budget = L.Browser && L.Browser.mobile ? 24 : 48;
        let tiles = this._neighbourTileList(neighbour, downsample, [minX, minY, maxX, maxY], view);
        while (tiles.length > budget && downsample < coarsest) {
          tiles = this._neighbourTileList(neighbour, ++downsample, [minX, minY, maxX, maxY], view);
        }
        tiles = tiles.slice(0, budget).filter(Boolean);
        for (const tile of tiles) required.add(tile.downsample + "/" + tile.x + "/" + tile.y);
        for (const [key, record] of [...neighbour.tiles]) {
          if (!required.has(key) && !record.loaded) this._removeTile(key, record, neighbour.tiles);
        }
        for (const tile of tiles) {
          const key = tile.downsample + "/" + tile.x + "/" + tile.y;
          let record = neighbour.tiles.get(key);
          if (record && record.failed && record.tries < 3 && Date.now() >= record.retryAt) {
            record.failed = false;
            this._queue.push(record);
          }
          if (!record) {
            record = this._createTile(key, tile, neighbour);
            neighbour.tiles.set(key, record);
            this._queue.push(record);
          }
        }
        this._pruneStaleTiles(neighbour);
      },
      // Neighbour tiles that show on screen (with a prefetch margin) and are
      // not hidden behind the current photograph.
      _neighbourTileList(neighbour, downsample, bounds, view) {
        const { frame, toCurrent } = neighbour;
        const span = TILE_SIZE * 2 ** downsample;
        const tiles = [];
        const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2;
        const x0 = Math.floor(bounds[0] / span), y0 = Math.floor(bounds[1] / span);
        const x1 = Math.min(Math.ceil(frame.w / span) - 1, Math.floor(bounds[2] / span));
        const y1 = Math.min(Math.ceil(frame.h / span) - 1, Math.floor(bounds[3] / span));
        if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4096) return new Array(4097);
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const tx0 = x * span, ty0 = y * span;
            const tx1 = Math.min(frame.w, tx0 + span), ty1 = Math.min(frame.h, ty0 + span);
            const quad = [[tx0, ty0], [tx1, ty0], [tx1, ty1], [tx0, ty1]].map((p) => _vexcelApplyHomography(toCurrent, p));
            if (!quad.every(Boolean)) continue;
            if (quad.every((p) => this._insideCurrent(p))) continue;
            const qx0 = Math.min(...quad.map((p) => p[0])), qx1 = Math.max(...quad.map((p) => p[0]));
            const qy0 = Math.min(...quad.map((p) => p[1])), qy1 = Math.max(...quad.map((p) => p[1]));
            if (qx1 < view[0] || qx0 > view[2] || qy1 < view[1] || qy0 > view[3]) continue;
            const dx = (qx0 + qx1) / 2 - cx, dy = (qy0 + qy1) / 2 - cy;
            tiles.push({
              x,
              y,
              x0: tx0,
              y0: ty0,
              x1: tx1,
              y1: ty1,
              downsample,
              sourceScale: 2 ** downsample,
              distance: dx * dx + dy * dy
            });
          }
        }
        return tiles.sort((a, b) => a.distance - b.distance);
      },
      // Project the route into each visible neighbour, one request at a time.
      _requestNeighbourRoutes() {
        if (this._neighbourRouteHandle || !this._map || !this._frame || !options.transformPoints || !options.getRouteModel && !options.getRoutePaths) return;
        const rawModel = this._readRouteModel();
        const key = this._currentRouteKey(rawModel);
        for (const neighbour of this._neighbours.values()) {
          if (neighbour.state !== "ready" || !neighbour.routeSvg || !neighbour.visible || neighbour.routeKey === key) continue;
          const plan = this._routePlan(neighbour.frame, rawModel);
          const cache = this._pixelCache(neighbour.frame.name);
          const projected = plan.paths.map((entry) => ({
            sourceIndex: entry.sourceIndex,
            points: entry.points.map(() => null)
          }));
          const flat = [], slots2 = [];
          plan.paths.forEach((entry, pathIdx) => entry.points.forEach((point, pointIdx) => {
            const cacheKey = point[0] + "," + point[1];
            const hit = cache.get(cacheKey);
            if (hit) projected[pathIdx].points[pointIdx] = hit;
            else {
              flat.push(point);
              slots2.push([pathIdx, pointIdx, cacheKey]);
            }
          }));
          const draw = () => {
            neighbour.routeKey = key;
            this._drawRoute(projected, [], false, neighbour.routeSvg, neighbour.frame);
            this._updateNeighbourClips();
          };
          if (!flat.length) {
            draw();
            continue;
          }
          const generation = this._generation, request = { handle: null };
          this._neighbourRouteHandle = request;
          request.handle = options.transformPoints(neighbour.frame, flat, "world-2-pixel", (pixels) => {
            if (this._neighbourRouteHandle === request) this._neighbourRouteHandle = null;
            if (generation !== this._generation || !neighbour.routeSvg || this._neighbours.get(neighbour.frame.name) !== neighbour) return;
            if (key !== this._currentRouteKey()) {
              this._requestNeighbourRoutes();
              return;
            }
            if (Array.isArray(pixels) && pixels.length === flat.length) {
              pixels.forEach((pixel2, i) => {
                if (!pixel2 || !Number.isFinite(pixel2[0]) || !Number.isFinite(pixel2[1])) return;
                const [pathIdx, pointIdx, cacheKey] = slots2[i];
                projected[pathIdx].points[pointIdx] = pixel2;
                cache.set(cacheKey, pixel2);
                if (cache.size > 4096) cache.delete(cache.keys().next().value);
              });
              draw();
            } else neighbour.routeKey = key;
            this._requestNeighbourRoutes();
          });
          return;
        }
      },
      // Where this photo's own exact route is drawn, hide a neighbour's copy.
      _updateNeighbourClips() {
        for (const neighbour of this._neighbours.values()) {
          if (!neighbour.routeSvg || neighbour.state !== "ready") continue;
          const quad = this._routeExact && this._frame ? [
            [0, 0],
            [this._frame.w, 0],
            [this._frame.w, this._frame.h],
            [0, this._frame.h]
          ].map((p) => _vexcelApplyHomography(neighbour.fromCurrent, p)) : [];
          const clip2 = quad.length && quad.every(Boolean) ? `path(evenodd, "M-100000 -100000H100000V100000H-100000Z M${quad.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L")}Z")` : "";
          if (neighbour.clip === clip2) continue;
          neighbour.clip = clip2;
          neighbour.routeSvg.style.clipPath = clip2;
        }
      },
      // A neighbour that holds the screen centre better than this photo.
      _bestNeighbour(p) {
        const inside = (frame, q) => q ? Math.min(
          q[0] / frame.w,
          1 - q[0] / frame.w,
          q[1] / frame.h,
          1 - q[1] / frame.h
        ) : -Infinity;
        const own = inside(this._frame, p);
        if (own >= 0.15) return null;
        let best = null, score = own + 0.05;
        for (const neighbour of this._neighbours.values()) {
          if (neighbour.state !== "ready") continue;
          const q = _vexcelApplyHomography(neighbour.fromCurrent, p);
          const value = inside(neighbour.frame, q);
          if (value > score && value > 0.02) {
            best = { neighbour, q };
            score = value;
          }
        }
        return best;
      },
      _promoteIfIdle() {
        if (!this._map || !this._frame || this._drag || this._gesture || this._isMoving()) return;
        if (!this._bestNeighbour(this._estimatedCenterPixel())) return;
        this._beginGesture();
        this._promoteNeighbour();
        this._settleGesture();
      },
      // Make the neighbour under the screen centre the current photograph.
      // Nothing on screen moves: the new photo starts drawn through the same
      // mapping it was shown with and then eases to its own view.
      _promoteNeighbour() {
        if (!this._map || !this._frame || !this._neighbours.size || this._drag || !this._container) return false;
        const center = this._map.getCenter();
        const p = this._estimatedCenterPixel(center);
        const best = p && this._bestNeighbour(p);
        if (!best) return false;
        const { neighbour: next, q } = best;
        const toNext = next.fromCurrent, toOld = next.toCurrent;
        const area = _homographyAreaScale(toNext, p);
        if (!(area > 0)) return false;
        const old = this._frame;
        const k = Math.sqrt(area);
        const settle = [k, 0, q[0] - k * p[0], 0, k, q[1] - k * p[1], 0, 0, 1];
        const warp = _vexcelComposeHomography(
          settle,
          _vexcelComposeHomography(this._relaxWarp() || [1, 0, 0, 0, 1, 0, 0, 0, 1], toOld)
        );
        if (!warp) return false;
        const previous = {
          frame: old,
          state: "ready",
          tiles: this._tiles,
          required: /* @__PURE__ */ new Set(),
          root: this._currentRoot,
          routeSvg: null,
          toCurrent: toNext,
          fromCurrent: toOld,
          routeKey: "",
          seenAt: Date.now(),
          visible: true,
          handles: [],
          fitError: 0
        };
        for (const neighbour of [...this._neighbours.values()]) {
          if (neighbour === next || neighbour.state !== "ready") continue;
          neighbour.toCurrent = _vexcelComposeHomography(toNext, neighbour.toCurrent);
          neighbour.fromCurrent = _vexcelInvertHomography(neighbour.toCurrent);
          if (!neighbour.toCurrent || !neighbour.fromCurrent) {
            this._removeNeighbour(neighbour);
            continue;
          }
          neighbour.root.style.transform = _homographyCss(neighbour.toCurrent);
        }
        this._neighbours.delete(next.frame.name);
        this._neighbours.set(old.name, previous);
        for (const tile of previous.tiles.values()) this._setTileOwner(tile, previous);
        previous.root.className = "dw-vex-neighbour";
        previous.root.dataset.imageName = old.name;
        previous.root.style.transform = _homographyCss(toNext);
        this._frame = next.frame;
        this._tiles = next.tiles;
        this._requiredTiles = null;
        this._currentRoot = next.root;
        next.root.className = "dw-vex-photo";
        next.root.style.transform = "";
        this._container.appendChild(next.root);
        for (const tile of next.tiles.values()) this._setTileOwner(tile, null);
        this._routeGeneration++;
        if (this._routeHandle && typeof this._routeHandle.abort === "function") this._routeHandle.abort();
        this._routeHandle = null;
        this._pendingRouteDraw = null;
        clearTimeout(this._routeTimer);
        clearTimeout(this._routeRetryTimer);
        this._cancelProgressiveRouteDraw();
        this._routeSvg.replaceChildren(...next.routeSvg ? [...next.routeSvg.children] : []);
        if (next.routeSvg) next.routeSvg.remove();
        previous.routeSvg = this._createNeighbourRouteSvg(old);
        this._routeExact = false;
        this._routeError = false;
        this._routeKey = "";
        this._nativeScale = this._nativeScale / k;
        this._centerPixel = q;
        this._centerLatLng = L.latLng(center);
        this._centerPixelKey = "";
        this._centerRequestKey = "";
        if (this._centerHandle && typeof this._centerHandle.abort === "function") this._centerHandle.abort();
        this._centerHandle = null;
        this._cancelPan();
        if (this._lookupHandle) this._lookupHandle.cancelled = true;
        this._lookupHandle = null;
        this._lookups.clear();
        this._clearFrameTransition();
        this._startRelax(warp);
        this._limitZoom(true);
        if (options.onFrameChange) options.onFrameChange(this._frame);
        this._requestRoute();
        this._update(this._isMoving());
        return true;
      },
      _relaxWarp() {
        const relax = this._relax;
        if (!relax) return null;
        const t = Math.min(1, relax.elapsed / RELAX_MS);
        if (t >= 1) return null;
        const e = t * t * (3 - 2 * t);
        return _normaliseHomography(relax.from.map((value, i) => value * (1 - e) + (i % 4 === 0 ? e : 0)));
      },
      // The ease runs on drawn frames: a slow frame (tiles decoding) must not
      // skip most of it in one step.
      _startRelax(from) {
        this._stopRelax();
        this._relax = { from, elapsed: 0, last: 0 };
        const step = () => {
          this._relaxFrame = null;
          const relax = this._relax;
          if (!relax || !this._map) return;
          const now = Date.now();
          if (relax.last) relax.elapsed += Math.min(34, now - relax.last);
          relax.last = now;
          if (relax.elapsed >= RELAX_MS) this._relax = null;
          if (!this._map._animatingZoom) this._layout();
          if (this._relax) this._relaxFrame = L.Util.requestAnimFrame(step, this);
        };
        this._relaxFrame = L.Util.requestAnimFrame(step, this);
      },
      _stopRelax() {
        if (this._relaxFrame != null) L.Util.cancelAnimFrame(this._relaxFrame);
        this._relaxFrame = null;
        this._relax = null;
      },
      _pump() {
        const max = L.Browser && L.Browser.mobile ? 4 : 8;
        if (this._neighbours.size) {
          const waiting2 = this._queue.filter((tile) => tile && !tile.removed && !tile.loaded && !tile.loading);
          this._queue = [...new Set(waiting2.filter((tile) => !tile.owner).concat(waiting2.filter((tile) => tile.owner)))];
        }
        while (this._inflight < max && this._queue.length) {
          const tile = this._queue.shift();
          if (!tile || tile.removed || tile.loaded || tile.loading) continue;
          this._loadTile(tile);
        }
      },
      _loadTile(tile) {
        tile.loading = true;
        tile.tries++;
        this._inflight++;
        const generation = this._generation;
        const owner = tile.owner, photo = owner ? owner.frame : this._frame;
        const tileBase = options.tileBase ? options.tileBase(photo) : photo.tileBase;
        tile.lastTileBase = tileBase;
        if (!tileBase) {
          tile.loading = false;
          tile.failed = true;
          tile.retryAt = Date.now() + Math.min(3e4, 1e3 * 2 ** tile.tries);
          this._inflight = Math.max(0, this._inflight - 1);
          const retryGeneration = this._generation;
          if (tile.tries < 3) setTimeout(() => {
            if (retryGeneration === this._generation && this._map) this._update();
          }, tile.retryAt - Date.now());
          if (tile.owner) this._notify();
          else this._notify(new Error("Vexcel session unavailable"));
          this._pump();
          return;
        }
        const url = tileBase + "&downsample=" + tile.downsample + "&tile-x=" + tile.x + "&tile-y=" + tile.y;
        tile.handle = gmGet(url, {
          responseType: "arraybuffer",
          headers: options.headers || {}
        }, (err, response) => {
          tile.handle = null;
          tile.loading = false;
          this._inflight = Math.max(0, this._inflight - 1);
          this._pump();
          if (tile.removed || generation !== this._generation) return;
          if (err || !response || response.status !== 200) {
            tile.failed = true;
            tile.retryAt = Date.now() + Math.min(3e4, 1e3 * 2 ** tile.tries);
            const retryGeneration = this._generation;
            const status = response && response.status;
            const retryable = !status || status === 429 || status >= 500;
            if (retryable && tile.tries < 3) setTimeout(() => {
              if (retryGeneration === this._generation && this._map) this._update();
            }, tile.retryAt - Date.now());
            else if (!retryable) tile.tries = 3;
            if (tile.owner) {
              this._pruneStaleTiles(tile.owner);
              return;
            }
            this._pruneStaleTiles();
            this._notify(err || new Error("Vexcel HTTP " + (response && response.status)));
            return;
          }
          const blob = new Blob([response.response], { type: "image/jpeg" });
          tile.objectUrl = URL.createObjectURL(blob);
          tile.img.onload = () => {
            if (tile.removed) return;
            tile.loaded = true;
            this._setTileOwner(tile, tile.owner);
            tile.img.style.opacity = "1";
            if (tile.owner) {
              this._pruneStaleTiles(tile.owner);
              return;
            }
            this._clearFrameTransition(true);
            this._pruneStaleTiles();
            this._notify();
          };
          tile.img.onerror = () => {
            if (tile.removed) return;
            tile.failed = true;
            tile.retryAt = Date.now() + Math.min(3e4, 1e3 * 2 ** tile.tries);
            if (tile.objectUrl) {
              URL.revokeObjectURL(tile.objectUrl);
              tile.objectUrl = null;
            }
            tile.tries = 3;
            if (tile.owner) {
              this._pruneStaleTiles(tile.owner);
              return;
            }
            this._pruneStaleTiles();
            this._notify(new Error("Vexcel decode failed"));
          };
          tile.img.src = tile.objectUrl;
        });
      },
      _setTileOwner(tile, owner) {
        tile.owner = owner || null;
        const prefix = owner ? "dw-vex-neighbour-tile" : "dw-vex-warp-tile";
        tile.root.className = prefix + (tile.loaded ? " " + prefix + "-loaded" : "");
      },
      _removeTile(key, tile, tiles = this._tiles) {
        tile.removed = true;
        if (tile.handle) {
          gmCancel(tile.handle);
          tile.handle = null;
          if (tile.loading) this._inflight = Math.max(0, this._inflight - 1);
        }
        if (tile.objectUrl) URL.revokeObjectURL(tile.objectUrl);
        if (tile.root && tile.root.parentNode) tile.root.parentNode.removeChild(tile.root);
        tiles.delete(key);
      },
      _clearTiles() {
        this._queue = [];
        this._requiredTiles = null;
        for (const [key, tile] of [...this._tiles]) this._removeTile(key, tile);
        this._inflight = 0;
      },
      _cancelProjectionRequests() {
        for (const handle of [this._centerHandle, this._panHandle, this._routeHandle]) {
          if (handle && typeof handle.abort === "function") handle.abort();
          else gmCancel(handle);
        }
        this._centerHandle = null;
        this._panHandle = null;
        this._routeHandle = null;
      },
      _cancelInteractionRequests() {
        this._interactionQueue = [];
        this._routeTouch = null;
        this._suppressRouteTouchClick = null;
        if (this._interactionHandle && typeof this._interactionHandle.abort === "function") {
          this._interactionHandle.abort();
        }
        this._interactionHandle = null;
        this._pendingRouteDraw = null;
        if (this._drag && this._drag.handle) {
          this._drag.handle.classList.remove("dw-vex-route-handle--dragging");
        }
        this._drag = null;
      },
      _notify(error) {
        let loaded = 0, pending = 0;
        const currentTiles = this._requiredTiles ? [...this._requiredTiles].map((key) => this._tiles.get(key)).filter(Boolean) : [...this._tiles.values()];
        for (const tile of currentTiles) {
          if (tile.loaded) loaded++;
          else if (!tile.failed) pending++;
        }
        if (this._routeSvg) this._routeSvg.classList.toggle("dw-vex-route--exact", this._routeExact);
        if (this._routeSvg) this._routeSvg.classList.toggle(
          "dw-vex-route--progressive",
          this._routeProgressive
        );
        if (this._neighbours.size) this._updateNeighbourClips();
        if (!options.onStatus) return;
        options.onStatus({
          loaded,
          pending,
          error: error || null,
          frame: this._frame,
          painted: this.getLoadedTileCount(),
          zoomOutStopped: this._zoomOutStopped,
          routeExact: this._routeExact,
          routeError: this._routeError,
          routeProgress: this._routeProgress
        });
      }
    });
    return new PerspectiveLayer();
  }

  // src/providers/vexcel-protocol.js
  var VEXCEL_DIRECTIONS = [
    { key: "oblique-north", label: "N" },
    { key: "oblique-east", label: "E" },
    { key: "oblique-south", label: "S" },
    { key: "oblique-west", label: "W" },
    { key: "nadir", label: "Top" }
  ];
  function _vexcelCollectionYear(collection) {
    const m = String(collection || "").match(/(\d{4})(?!.*\d{4})/);
    return m ? m[1] : String(collection || "");
  }
  function _vexcelBand(name) {
    return /_irg$/i.test(String(name || "")) ? "irg" : "rgb";
  }
  function vexcelPointWkt(lng, lat) {
    return `POINT(${Number(lng)} ${Number(lat)})`;
  }
  function vexcelOrientedQueryBody(lat, lng) {
    return {
      wkt: vexcelPointWkt(lng, lat),
      srid: "4326",
      layer: "wide-area,urban",
      "order-by": "image-center-distance-asc",
      include: "collection,capture-date,product-type,image-name,source-layer,raster-size-width,raster-size-height,geometry"
    };
  }
  function vexcelFrameQueryBody(lng, lat, collection, dir, band) {
    const query = {
      wkt: vexcelPointWkt(lng, lat),
      srid: "4326",
      layer: "wide-area,urban",
      "product-type": dir,
      bands: band || "rgb",
      "order-by": "image-center-distance-asc",
      "total-records": 1,
      include: "image-name,source-layer,raster-size-width,raster-size-height,geometry"
    };
    if (collection) query.collection = collection;
    return query;
  }

  // src/providers/vexcel.js
  function _vexcelTileTpl(token, session) {
    const base = CFG.VEXCEL_WMTS_BASE + "?service=wmts&request=getTile&layer=urban&Style=RGB&TileMatrixSet=urban&TileMatrix={z}&TileRow={y}&TileCol={x}&format=image/jpeg";
    return session ? base + "&session=" + encodeURIComponent(session) + "&token=" + encodeURIComponent(token) : base + "&token=" + encodeURIComponent(token);
  }
  function _vexcelParseObliques(data) {
    const images = {};
    const captureMeta = /* @__PURE__ */ new Map();
    const dirSet = /* @__PURE__ */ new Set();
    for (const f of data && Array.isArray(data.features) ? data.features : []) {
      const p = f.properties || {};
      const dir = p["product-type"];
      const coll = p.collection;
      const name = p["image-name"];
      if (!dir || !coll || !name) continue;
      const key = dir + "@" + coll;
      const band = _vexcelBand(name);
      if (!images[key]) images[key] = {};
      if (!images[key][band]) {
        images[key][band] = {
          name,
          layer: p["source-layer"] || p.layer || "urban",
          w: Number(p["raster-size-width"]) || 0,
          h: Number(p["raster-size-height"]) || 0,
          corners: _vexcelFootprint(f.geometry)
        };
      }
      if (!captureMeta.has(coll)) {
        const date = String(p["capture-date"] || "").slice(0, 10) || _vexcelCollectionYear(coll);
        captureMeta.set(coll, { year: _vexcelCollectionYear(coll), date });
      }
      dirSet.add(dir);
    }
    const captures = [...captureMeta.entries()].map(([collection, meta]) => ({ collection, year: meta.year, date: meta.date })).sort((a, b) => b.date.localeCompare(a.date));
    const directions = VEXCEL_DIRECTIONS.filter((d) => dirSet.has(d.key));
    return { images, captures, directions };
  }
  function _vexcelObliqueExtractUrl(imageName, layer, lat, lng, token) {
    if (!imageName || !_vexcelTokenValid(token)) return "";
    const wkt = vexcelPointWkt(lng, lat);
    return CFG.VEXCEL_API_BASE + "/v2/oriented/extract?wkt=" + encodeURIComponent(wkt) + "&srid=4326&layer=" + encodeURIComponent(layer || "urban") + "&image-name=" + encodeURIComponent(imageName) + "&token=" + encodeURIComponent(token);
  }
  function _vexcelObliqueTileBase(imageName, layer, token, session) {
    if (!imageName || !_vexcelTokenValid(token)) return "";
    return CFG.VEXCEL_API_BASE + "/v2/oriented/tile?layer=" + encodeURIComponent(layer || "urban") + "&image-name=" + encodeURIComponent(imageName) + (session ? "&session=" + encodeURIComponent(session) : "") + "&token=" + encodeURIComponent(token);
  }
  function fetchVexcelObliques(lat, lng, cb) {
    _ensureQueryAuth((token, session) => {
      if (!token) {
        cb(null);
        return;
      }
      _fetchVexcelObliques(lat, lng, token, session, cb);
    });
  }
  function _fetchVexcelObliques(lat, lng, token, session, cb) {
    if (!_vexcelTokenValid(token)) {
      cb(null);
      return;
    }
    gmJsonGet(
      CFG.VEXCEL_API_BASE + "/v2/oriented/query?" + (session ? "session=" + encodeURIComponent(session) + "&" : "") + "token=" + encodeURIComponent(token),
      {
        method: "POST",
        data: JSON.stringify(vexcelOrientedQueryBody(lat, lng)),
        headers: _vexcelOriginHeaders({ "Content-Type": "application/json" })
      },
      (err, data, raw) => {
        if (raw && (raw.status === 401 || raw.status === 403)) {
          cb(null, "auth");
          return;
        }
        if (err || !data) {
          cb(null);
          return;
        }
        const parsed = _vexcelParseObliques(data);
        cb(parsed.directions.length ? parsed : null);
      }
    );
  }
  function _dirLabel(key) {
    const d = VEXCEL_DIRECTIONS.find((x) => x.key === key);
    return d ? d.label : key;
  }
  function fetchVexcelFrame(lng, lat, collection, dir, band, cb) {
    _ensureQueryAuth((token, session) => {
      if (!token) {
        cb(null);
        return;
      }
      _fetchVexcelFrame(lng, lat, collection, dir, band, token, session, cb);
    });
  }
  function _fetchVexcelFrame(lng, lat, collection, dir, band, token, session, cb) {
    if (!_vexcelTokenValid(token)) {
      cb(null);
      return;
    }
    const query = vexcelFrameQueryBody(lng, lat, collection, dir, band);
    gmJsonGet(
      CFG.VEXCEL_API_BASE + "/v2/oriented/query?" + (session ? "session=" + encodeURIComponent(session) + "&" : "") + "token=" + encodeURIComponent(token),
      {
        method: "POST",
        data: JSON.stringify(query),
        headers: _vexcelOriginHeaders({ "Content-Type": "application/json" })
      },
      (err, data) => {
        const f = !err && data && Array.isArray(data.features) && data.features[0];
        if (!f) {
          cb(null);
          return;
        }
        const p = f.properties || {};
        cb({
          name: p["image-name"],
          layer: p["source-layer"] || "urban",
          w: Number(p["raster-size-width"]) || 0,
          h: Number(p["raster-size-height"]) || 0,
          corners: _vexcelFootprint(f.geometry)
        });
      }
    );
  }
  var GROUND_DEM = "vexcel-dtm,public-dtm,flat-dtm";
  var groundDem = "untried";
  function fetchVexcelPixelPoints(frame, points, operation, cb, onProgress, focus) {
    if (typeof operation === "function") {
      cb = operation;
      operation = "pixel-2-world";
    }
    operation = operation === "world-2-pixel" ? operation : "pixel-2-world";
    cb = cb || function() {
    };
    if (!frame || !frame.name || !Array.isArray(points) || !points.length) {
      cb(null);
      return;
    }
    const request = {
      aborted: false,
      completed: false,
      handles: [],
      abort() {
        this.aborted = true;
        for (const handle of this.handles) gmCancel(handle);
        this.handles = [];
      }
    };
    _ensureQueryAuth((token, session) => {
      if (request.aborted) return;
      if (!token) {
        request.completed = true;
        cb(null);
        return;
      }
      const chunks = [];
      for (let i = 0; i < points.length; i += 100) {
        chunks.push({ start: i, points: points.slice(i, i + 100) });
      }
      if (focus && chunks.length > 1 && operation === "world-2-pixel") {
        const scale = Math.cos(focus.lat * Math.PI / 180);
        for (const chunk of chunks) {
          chunk.distance = Math.min(...chunk.points.map(([lng, lat]) => ((lng - focus.lng) * scale) ** 2 + (lat - focus.lat) ** 2));
        }
        chunks.sort((a, b) => a.distance - b.distance);
      }
      const result = new Array(points.length);
      let remaining = chunks.length;
      let nextChunk = 0, active = 0;
      let successfulChunks = 0, failedChunks = 0;
      const pump = () => {
        const maxConcurrent = operation === "world-2-pixel" && groundDem === "untried" ? 2 : 4;
        while (!request.aborted && active < maxConcurrent && nextChunk < chunks.length) {
          const chunk = chunks[nextChunk++];
          active++;
          const coords = chunk.points.map((p) => `${Number(p[0])} ${Number(p[1])}`);
          const wkt = coords.length === 1 ? `POINT(${coords[0]})` : `LINESTRING(${coords.join(",")})`;
          const send = (ground, refusedStatus) => {
            let handle = null;
            handle = gmJsonGet(
              CFG.VEXCEL_API_BASE + "/v2/oriented/transform-points?" + (session ? "session=" + encodeURIComponent(session) + "&" : "") + "token=" + encodeURIComponent(token),
              {
                method: "POST",
                data: JSON.stringify({
                  operation,
                  "image-name": frame.name,
                  wkt,
                  srid: 4326,
                  ...ground ? { "dem-priority": GROUND_DEM } : {},
                  "metadata-format": "json"
                }),
                headers: _vexcelOriginHeaders({ "Content-Type": "application/json" })
              },
              (err, data, raw) => {
                if (request.aborted) return;
                request.handles = request.handles.filter((item) => item !== handle);
                const answered = !err && data && Array.isArray(data.points);
                const status = raw && raw.status || 0;
                if (ground && answered) groundDem = "accepted";
                else if (ground && groundDem !== "accepted" && status && ![401, 403, 429].includes(status)) {
                  send(false, status);
                  return;
                } else if (answered && refusedStatus < 500 && groundDem === "untried") {
                  groundDem = "refused";
                  console.warn("[CustomTiles] Vexcel refused ground heights (HTTP " + refusedStatus + "); the route may follow treetops.");
                }
                active--;
                const transformed = answered ? data.points : null;
                if (transformed) {
                  successfulChunks++;
                  const chunkResult = new Array(chunk.points.length);
                  for (let i = 0; i < Math.min(transformed.length, chunk.points.length); i++) {
                    const p = transformed[i] || {};
                    const validCoord = (value2) => (typeof value2 === "number" || typeof value2 === "string" && value2.trim() !== "") && Number.isFinite(Number(value2));
                    const directValid = validCoord(p.x) && validCoord(p.y);
                    const directUsable = directValid && (operation === "world-2-pixel" || Math.abs(Number(p.x)) <= 180 && Math.abs(Number(p.y)) <= 90);
                    const value = directUsable ? p : p.location || {};
                    const x = Number(value.x), y = Number(value.y);
                    const inRange = operation === "world-2-pixel" || Math.abs(x) <= 180 && Math.abs(y) <= 90;
                    if (validCoord(value.x) && validCoord(value.y) && inRange) {
                      chunkResult[i] = result[chunk.start + i] = [x, y];
                    }
                  }
                  if (onProgress && !request.aborted) onProgress(chunkResult, chunk.start);
                } else failedChunks++;
                if (--remaining === 0) {
                  request.completed = true;
                  cb(result, { successfulChunks, failedChunks });
                } else pump();
              }
            );
            request.handles.push(handle);
          };
          send(groundDem !== "refused");
        }
      };
      pump();
    });
    return request;
  }
  var _vexCtl = null;
  var _vexLayer = null;
  function fetchVexcelOrthoDates(lat, lng, cb) {
    _ensureQueryAuth((token, session) => {
      if (!token) {
        cb(null);
        return;
      }
      gmJsonGet(
        CFG.VEXCEL_API_BASE + "/v2/ortho/collections?wkt=" + encodeURIComponent(vexcelPointWkt(lng, lat)) + "&srid=4326&layer=urban,wide-area" + (session ? "&session=" + encodeURIComponent(session) : "") + "&token=" + encodeURIComponent(token),
        { headers: _vexcelOriginHeaders() },
        (err, data, raw) => {
          if (raw && (raw.status === 401 || raw.status === 403)) {
            cb(null, "auth");
            return;
          }
          if (err || !data || !Array.isArray(data.features)) {
            cb(null);
            return;
          }
          const seen = /* @__PURE__ */ new Set(), caps = [];
          for (const f of data.features) {
            const c = f?.properties?.collection;
            if (typeof c !== "string" || !c.trim() || seen.has(c)) continue;
            seen.add(c);
            caps.push({ collection: c, year: _vexcelCollectionYear(c) });
          }
          caps.sort((a, b) => String(b.year).localeCompare(String(a.year)));
          cb(data.features.length && !caps.length ? null : caps);
        }
      );
    });
  }
  function selectCaptureIndex(previousCaps, previousIdx, caps) {
    const list = Array.isArray(caps) ? caps : [];
    if (!list.length) return 0;
    const prev = Array.isArray(previousCaps) ? previousCaps[previousIdx] : null;
    if (!prev) return 0;
    const same = list.findIndex((cap) => cap.collection === prev.collection);
    if (same >= 0) return same;
    const year = list.findIndex((cap) => String(cap.year) === String(prev.year));
    return year >= 0 ? year : 0;
  }
  function createVexcelControl() {
    if (_vexCtl) return _vexCtl;
    const el = document.createElement("div");
    el.className = "dw-vex-ctl";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Vexcel view controls");
    el.innerHTML = '<div class="dw-vex-rose"><button type="button" class="dw-vex-dir dw-vex-n" data-dir="oblique-north" title="Look from the north">N</button><button type="button" class="dw-vex-dir dw-vex-w" data-dir="oblique-west" title="Look from the west">W</button><button type="button" class="dw-vex-dir dw-vex-flat dw-vex-c" title="Return to the vertical aerial map">2D</button><button type="button" class="dw-vex-dir dw-vex-e" data-dir="oblique-east" title="Look from the east">E</button><button type="button" class="dw-vex-dir dw-vex-s" data-dir="oblique-south" title="Look from the south">S</button></div><button type="button" class="dw-vex-ir" title="Toggle near-infrared imagery (vegetation shows red)">IR</button><div class="dw-vex-basemsg" style="display:none"></div>';
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
    const listeners = {};
    const ctl = {
      el,
      _map: null,
      lat: 0,
      lng: 0,
      atKey: "",
      captures: [],
      capIdx: 0,
      lastChoice: null,
      // capture chosen before the list was lost
      captureFailed: false,
      band: "rgb",
      frameBand: "rgb",
      obModel: null,
      obAtKey: "",
      obModelLat: null,
      obModelLng: null,
      obRequestKey: "",
      capturePendingKey: "",
      pendingOblique: false,
      dir: "oblique-north",
      queried: false,
      obliqueActive: false,
      in3d: false,
      captureGen: 0,
      viewGen: 0,
      frameGen: 0,
      _warpLayer: null,
      _frame: null,
      on(ev, fn) {
        (listeners[ev] = listeners[ev] || []).push(fn);
        return ctl;
      },
      off(ev, fn) {
        listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn);
        return ctl;
      },
      _fire(ev) {
        for (const f of listeners[ev] || []) {
          try {
            f();
          } catch (_) {
          }
        }
      },
      setBaseMsg(text) {
        const n = el.querySelector(".dw-vex-basemsg");
        if (!n) return;
        n.textContent = text || "";
        n.style.display = text ? "block" : "none";
      }
    };
    const dirBtns = [...el.querySelectorAll(".dw-vex-dir[data-dir]")];
    const irBtn = el.querySelector(".dw-vex-ir");
    const flatBtn = el.querySelector(".dw-vex-flat");
    const curCapture = () => ctl.captures[ctl.capIdx] || ctl.lastChoice;
    const curCollection = () => {
      const cap = curCapture();
      return cap ? cap.collection : "";
    };
    const obliqueCollection = () => {
      if (!ctl.obModel) return curCollection();
      const cap = curCapture();
      const exact = ctl.obModel.captures.find((c) => c.collection === curCollection());
      if (exact) return exact.collection;
      const sameYear = cap && ctl.obModel.captures.find((c) => c.year === cap.year);
      if (sameYear) return sameYear.collection;
      return ctl.capIdx === 0 && ctl.obModel.captures[0] ? ctl.obModel.captures[0].collection : curCollection();
    };
    const cellFor = (dir) => {
      if (!ctl.obModel) return null;
      return ctl.obModel.images[dir + "@" + obliqueCollection()] || null;
    };
    const hasCurrentObModel = () => {
      if (!ctl._map || !ctl.obModel) return false;
      const center = ctl._map.getCenter();
      return ctl.obAtKey === center.lat.toFixed(5) + "," + center.lng.toFixed(5);
    };
    const setMsg = (text) => ctl.setBaseMsg(text);
    const clearPendingOblique = () => {
      const wasPending = ctl.pendingOblique;
      ctl.pendingOblique = false;
      if (wasPending && !ctl.obliqueActive) setMsg("");
    };
    const setFlatSuppressed = (suppressed) => {
      const container = _vexLayer && (typeof _vexLayer.getContainer === "function" ? _vexLayer.getContainer() : _vexLayer._container);
      if (!container) return;
      const wasHidden = container.classList.contains("dw-vex-flat-suppressed");
      container.classList.toggle("dw-vex-flat-suppressed", !!suppressed);
      if (wasHidden && !suppressed && _vexLayer._map?.hasLayer(_vexLayer)) {
        _vexLayer._update();
      }
    };
    ctl.isObliqueActive = () => ctl.obliqueActive;
    ctl.isOverlayOpen = ctl.isObliqueActive;
    const updateIrBtn = () => {
      if (!irBtn) return;
      const available = !ctl.obliqueActive || ctl.frameBand === "irg" || !!(ctl.obModel && cellFor(ctl.dir) && cellFor(ctl.dir).irg);
      irBtn.disabled = !available;
      irBtn.setAttribute("aria-pressed", String(ctl.band === "irg"));
      irBtn.classList.toggle("dw-vex-ir--on", ctl.band === "irg");
    };
    const ensureWarpLayer = () => {
      if (ctl._warpLayer) return ctl._warpLayer;
      ctl._warpLayer = createVexcelObliqueLayer({
        headers: _vexcelOriginHeaders({ Accept: "image/jpeg,image/*,*/*;q=0.8" }),
        tileBase(frame) {
          return _vexcelObliqueTileBase(
            frame.name,
            frame.layer,
            _getStoredToken(),
            _getStoredSession()
          );
        },
        transformPoints: fetchVexcelPixelPoints,
        getRouteModel: _dwGetRouteModel,
        // The next photo across an edge: same direction, date and band.
        findNeighbour(frame, lng, lat, done) {
          const direction = ctl.dir, band = ctl.frameBand;
          const collection = frame.collection || obliqueCollection();
          fetchVexcelFrame(lng, lat, collection, direction, band, (found) => {
            if (!ctl.obliqueActive || direction !== ctl.dir || band !== ctl.frameBand) {
              done(null);
              return;
            }
            done(neighbourFrame(found, collection));
          });
        },
        // A pan carried the view into an adjacent photo.
        onFrameChange(frame) {
          if (ctl.obliqueActive) ctl._frame = frame;
        },
        onStatus(status) {
          if (!ctl.obliqueActive || !status.frame || !ctl._frame || status.frame.name !== ctl._frame.name) return;
          if (status.loaded > 0) setFlatSuppressed(true);
          else if (status.error && status.pending === 0 && !status.painted) setFlatSuppressed(false);
          if (status.loaded > 0 && status.routeExact) {
            setMsg(status.zoomOutStopped ? "This is the whole photo. Press 2D for the wider map." : "");
          } else if (status.loaded > 0 && status.routeError) {
            setMsg("The oblique is loaded, but route projection is unavailable.");
          } else if (status.loaded > 0) {
            setMsg(status.routeProgress ? `Projecting route… ${status.routeProgress}%` : "Projecting the route onto the oblique…");
          } else if (status.error && status.pending === 0) {
            setMsg("Vexcel could not load this oblique frame.");
          }
        }
      });
      return ctl._warpLayer;
    };
    const hideOblique = (message) => {
      if (!ctl._warpLayer || ctl._warpLayer.getLoadedTileCount() === 0) {
        setFlatSuppressed(false);
      }
      ctl.viewGen++;
      ctl.frameGen++;
      ctl.pendingOblique = false;
      ctl.obRequestKey = "";
      ctl.obliqueActive = false;
      ctl.frameBand = "rgb";
      ctl._frame = null;
      el.classList.remove("dw-vex-ctl--active");
      if (ctl._warpLayer) {
        ctl._warpLayer.clearFrame();
        if (ctl._map && ctl._map.hasLayer(ctl._warpLayer)) ctl._map.removeLayer(ctl._warpLayer);
      }
      setFlatSuppressed(false);
      setMsg(message || "");
      markActiveDir();
      ctl._fire("overlaytoggle");
    };
    const neighbourFrame = (frame, collection) => {
      if (!frame || !frame.name || !frame.corners) return null;
      const base = _vexcelObliqueTileBase(
        frame.name,
        frame.layer,
        _getStoredToken(),
        _getStoredSession()
      );
      return base ? Object.assign({ collection }, frame, { tileBase: base }) : null;
    };
    const loadFrame = (frame, preserveScale) => {
      const base = _vexcelObliqueTileBase(
        frame.name,
        frame.layer,
        _getStoredToken(),
        _getStoredSession()
      );
      if (!base) {
        hideOblique("Vexcel session expired — reselect the base to refresh it.");
        return;
      }
      if (!frame.corners) {
        hideOblique("Vexcel did not provide ground geometry for this frame.");
        return;
      }
      const next = Object.assign({}, frame, { tileBase: base, preserveScale: !!preserveScale });
      if (ctl.obliqueActive && ctl._frame && ctl._frame.name === next.name && ctl._frame.tileBase === next.tileBase) {
        markActiveDir();
        return;
      }
      if (!ctl.obliqueActive) setFlatSuppressed(false);
      ctl._frame = next;
      ctl.obliqueActive = true;
      el.classList.add("dw-vex-ctl--active");
      setMsg("Loading " + _dirLabel(ctl.dir) + " oblique…");
      const warp = ensureWarpLayer();
      warp.setFrame(next);
      if (ctl._map && !ctl._map.hasLayer(warp)) warp.addTo(ctl._map);
      markActiveDir();
      ctl._fire("overlaytoggle");
    };
    const load = () => {
      if (!ctl.obModel) {
        hideOblique("No Vexcel oblique here — recentre over a flown area.");
        return;
      }
      if (!cellFor(ctl.dir)) {
        const fallback = dirBtns.find((button) => cellFor(button.dataset.dir));
        if (fallback) ctl.dir = fallback.dataset.dir;
      }
      const cell = cellFor(ctl.dir);
      if (cell && ctl.band === "irg" && !cell.irg) {
        ctl.band = "rgb";
        if (_vexLayer && _vexLayer._dwSetBand) _vexLayer._dwSetBand("rgb");
        updateIrBtn();
      }
      const img = cell ? cell[ctl.band] || cell.rgb || cell.irg : null;
      if (!img) {
        hideOblique("No " + _dirLabel(ctl.dir) + " photo for " + (curCollection() || "this date") + " here.");
        return;
      }
      ctl.frameBand = cell[ctl.band] ? ctl.band : cell.rgb ? "rgb" : "irg";
      loadFrame(Object.assign({ collection: obliqueCollection() }, img));
    };
    const dirHasPhoto = (dir) => {
      const c = cellFor(dir);
      return !!(c && (c.rgb || c.irg));
    };
    function markActiveDir() {
      dirBtns.forEach((b) => {
        const has = !ctl.obModel || dirHasPhoto(b.dataset.dir);
        const active = ctl.obliqueActive && b.dataset.dir === ctl.dir && has;
        b.setAttribute("aria-pressed", String(active));
        b.classList.toggle("dw-vex-dir--on", active);
        b.classList.toggle("dw-vex-dir--off", ctl.in3d || !!ctl.obModel && !has);
        b.disabled = ctl.in3d || !!ctl.obModel && !has;
      });
      if (flatBtn) {
        flatBtn.setAttribute("aria-pressed", String(!ctl.obliqueActive));
        flatBtn.classList.toggle("dw-vex-dir--on", !ctl.obliqueActive);
        flatBtn.classList.toggle("dw-vex-dir--off", ctl.in3d);
        flatBtn.disabled = ctl.in3d;
      }
      updateIrBtn();
    }
    const ensureObModel = (cb, quiet) => {
      if (!ctl._map) return;
      const center = ctl._map.getCenter();
      ctl.lat = center.lat;
      ctl.lng = center.lng;
      const key = center.lat.toFixed(5) + "," + center.lng.toFixed(5);
      if (ctl.obModel && ctl.obAtKey === key) {
        cb();
        return;
      }
      if (!quiet) setMsg("Loading oblique imagery…");
      const generation = ++ctl.viewGen;
      ctl.obRequestKey = key;
      fetchVexcelObliques(center.lat, center.lng, (model) => {
        const current = ctl._map && ctl._map.getCenter();
        const currentKey = current && current.lat.toFixed(5) + "," + current.lng.toFixed(5);
        if (!ctl._map || generation !== ctl.viewGen || currentKey !== key) return;
        ctl.obRequestKey = "";
        ctl.obModel = model || null;
        ctl.obAtKey = key;
        ctl.obModelLat = center.lat;
        ctl.obModelLng = center.lng;
        markActiveDir();
        cb();
      });
    };
    dirBtns.forEach((b) => b.addEventListener("click", () => {
      if (b.disabled) return;
      if (!_vexcelTokenValid(_getStoredToken()) && !_hasCreds()) {
        setMsg("Sign in to Vexcel (reselect the base) to load imagery.");
        return;
      }
      if (ctl.obliqueActive && ctl.dir === b.dataset.dir) return;
      ctl.dir = b.dataset.dir;
      ctl.frameGen++;
      ctl.pendingOblique = true;
      setMsg("Loading oblique imagery…");
      const center = ctl._map && ctl._map.getCenter();
      const direction = ctl.dir, band = ctl.band;
      const fastGeneration = ctl.frameGen;
      const loadFromModel = () => ensureObModel(() => {
        if (!ctl._map || fastGeneration !== ctl.frameGen || direction !== ctl.dir || band !== ctl.band || !ctl.pendingOblique) return;
        ctl.pendingOblique = false;
        markActiveDir();
        load();
      });
      if (!center) {
        loadFromModel();
        return;
      }
      let fastFinished = false;
      const fallbackTimer = setTimeout(() => {
        if (!fastFinished && ctl.pendingOblique && fastGeneration === ctl.frameGen) loadFromModel();
      }, 1200);
      fetchVexcelFrame(center.lng, center.lat, curCollection(), direction, band, (frame) => {
        if (!ctl._map || fastGeneration !== ctl.frameGen || direction !== ctl.dir || band !== ctl.band) return;
        fastFinished = true;
        clearTimeout(fallbackTimer);
        if (!frame || !frame.name) {
          loadFromModel();
          return;
        }
        ctl.pendingOblique = false;
        loadFrame(Object.assign({ collection: curCollection() }, frame));
        setTimeout(() => {
          if (ctl._map && direction === ctl.dir) ensureObModel(markActiveDir, true);
        }, 500);
      });
    }));
    if (flatBtn) flatBtn.addEventListener("click", () => {
      if (ctl.obliqueActive) hideOblique();
    });
    if (irBtn) irBtn.addEventListener("click", () => {
      const toggle = () => {
        clearPendingOblique();
        ctl.frameGen++;
        ctl.band = ctl.band === "irg" ? "rgb" : "irg";
        if (_vexLayer && _vexLayer._dwSetBand) _vexLayer._dwSetBand(ctl.band);
        updateIrBtn();
        if (ctl.obliqueActive) load();
        else markActiveDir();
      };
      if (ctl.obliqueActive && !hasCurrentObModel()) ensureObModel(toggle);
      else toggle();
    });
    ctl.getCaptureCount = () => ctl.captures.length;
    ctl.getCaptureIdx = () => ctl.capIdx;
    ctl.getCaptureState = () => !ctl.queried ? "loading" : ctl.captures.length ? "ready" : "empty";
    ctl.canRetryCaptures = () => ctl.captureFailed;
    ctl.retryCaptures = () => {
      if (!ctl._map || !ctl.captureFailed || !ctl.queried) return;
      ctl.atKey = "";
      refreshCaptures();
    };
    ctl.getCaptureDate = (i) => ctl.captures[i] ? ctl.captures[i].year : "";
    const applyCaptureSelection = (reloadOblique) => {
      const cap = ctl.captures[ctl.capIdx];
      if (_vexLayer && _vexLayer._dwSetCollection) {
        _vexLayer._dwSetCollection(ctl.capIdx === 0 ? "" : cap ? cap.collection : "");
      }
      ctl._fire("capturechange");
      markActiveDir();
      if (reloadOblique && ctl.obliqueActive) {
        clearPendingOblique();
        ctl.frameGen++;
        if (hasCurrentObModel()) {
          markActiveDir();
          load();
        } else ensureObModel(() => {
          markActiveDir();
          load();
        });
      }
    };
    ctl.setCapture = (i) => {
      const count = ctl.captures.length, requested = Number(i);
      if (!count || !Number.isFinite(requested) || requested < 0 || requested >= count) return;
      clearPendingOblique();
      ctl.captureGen++;
      ctl.capturePendingKey = "";
      ctl.frameGen++;
      ctl.capIdx = Math.floor(requested);
      applyCaptureSelection(true);
      if (!ctl.queried) setTimeout(refreshCaptures, 0);
    };
    let refreshTimer = null, frameTimer = null, modelTimer = null;
    const clearCaptures = (failed) => {
      const older = !!_vexLayer?._dwVexColl;
      const cap = curCapture();
      ctl.captureFailed = failed;
      ctl.lastChoice = failed || older ? cap : null;
      ctl.captures = [];
      ctl.capIdx = 0;
      ctl.queried = true;
      ctl._fire("capturechange");
      markActiveDir();
    };
    const refreshCaptures = () => {
      if (!ctl._map) return;
      const c = ctl._map.getCenter();
      const key = c.lat.toFixed(4) + "," + c.lng.toFixed(4);
      if (ctl.atKey === key) {
        if (!ctl.queried) {
          ctl.queried = true;
          ctl._fire("capturechange");
        }
        return;
      }
      if (ctl.capturePendingKey === key) return;
      ctl.lat = c.lat;
      ctl.lng = c.lng;
      if (!ctl.obliqueActive) {
        ctl.obModel = null;
        ctl.obAtKey = "";
        ctl.obModelLat = null;
        ctl.obModelLng = null;
        markActiveDir();
      }
      if (!_vexcelTokenValid(_getStoredToken()) && !_hasCreds()) {
        ctl.atKey = key;
        clearCaptures(true);
        return;
      }
      ctl.queried = false;
      ctl._fire("capturechange");
      const previous = curCollection();
      const generation = ++ctl.captureGen;
      ctl.capturePendingKey = key;
      fetchVexcelOrthoDates(ctl.lat, ctl.lng, (caps) => {
        const current = ctl._map && ctl._map.getCenter();
        const currentKey = current && current.lat.toFixed(4) + "," + current.lng.toFixed(4);
        if (!ctl._map || generation !== ctl.captureGen || currentKey !== key) {
          if (generation === ctl.captureGen && ctl.capturePendingKey === key) ctl.capturePendingKey = "";
          return;
        }
        ctl.capturePendingKey = "";
        ctl.atKey = key;
        if (!caps || !caps.length) {
          clearCaptures(!caps);
          return;
        }
        const chosen = curCapture();
        ctl.captures = caps;
        ctl.captureFailed = false;
        ctl.queried = true;
        ctl.capIdx = selectCaptureIndex([chosen], 0, caps);
        ctl.lastChoice = null;
        const changed = curCollection() !== previous;
        applyCaptureSelection(changed);
      });
    };
    const refreshFrame = () => {
      if (!ctl._map || !ctl.obliqueActive || !ctl._frame) return;
      if (ctl._warpLayer && ctl._warpLayer.getViewGap() <= 0.1) return;
      const center = ctl._map.getCenter();
      const collection = ctl._frame.collection || obliqueCollection();
      const direction = ctl.dir, band = ctl.frameBand;
      const centerKey = center.lat.toFixed(5) + "," + center.lng.toFixed(5);
      const generation = ++ctl.frameGen;
      fetchVexcelFrame(center.lng, center.lat, collection, direction, band, (frame) => {
        const current = ctl._map && ctl._map.getCenter();
        const currentKey = current && current.lat.toFixed(5) + "," + current.lng.toFixed(5);
        if (!ctl._map || !ctl.obliqueActive || generation !== ctl.frameGen || direction !== ctl.dir || band !== ctl.frameBand || currentKey !== centerKey) return;
        if (!frame || !frame.name || ctl._frame && frame.name === ctl._frame.name) {
          ctl._warpLayer.fitView();
          return;
        }
        const next = neighbourFrame(frame, collection);
        if (next && ctl._warpLayer.addNeighbour(next)) return;
        loadFrame(Object.assign({ collection }, frame), true);
        ensureObModel(markActiveDir, true);
      });
    };
    const scheduleRefresh = () => {
      if (!ctl._map) return;
      const center = ctl._map.getCenter();
      const key5 = center.lat.toFixed(5) + "," + center.lng.toFixed(5);
      const key4 = center.lat.toFixed(4) + "," + center.lng.toFixed(4);
      const modelMoved = ctl.obRequestKey && ctl.obRequestKey !== key5 || ctl.obAtKey && ctl.obAtKey !== key5;
      if (modelMoved && !ctl.obliqueActive) {
        ctl.viewGen++;
        ctl.obRequestKey = "";
        ctl.obModel = null;
        ctl.obAtKey = "";
        ctl.obModelLat = null;
        ctl.obModelLng = null;
        markActiveDir();
      }
      if (ctl.capturePendingKey && ctl.capturePendingKey !== key4) {
        ctl.captureGen++;
        ctl.capturePendingKey = "";
      }
      ctl.frameGen++;
      clearTimeout(refreshTimer);
      clearTimeout(frameTimer);
      clearTimeout(modelTimer);
      refreshTimer = setTimeout(refreshCaptures, 500);
      if (ctl.obliqueActive) frameTimer = setTimeout(refreshFrame, 350);
      const modelDistance = Number.isFinite(ctl.obModelLat) && Number.isFinite(ctl.obModelLng) ? Math.hypot(center.lat - ctl.obModelLat, center.lng - ctl.obModelLng) : Infinity;
      const needsModel = ctl.pendingOblique || ctl.obliqueActive && (!ctl.obModel || modelDistance > 2e-3);
      if (needsModel && ctl.obRequestKey !== key5) {
        const quiet = ctl.obliqueActive && !ctl.pendingOblique;
        modelTimer = setTimeout(() => {
          if (!ctl.pendingOblique && !ctl.obliqueActive) return;
          ensureObModel(() => {
            if (ctl.pendingOblique) {
              clearPendingOblique();
              markActiveDir();
              load();
            } else {
              markActiveDir();
              if (!ctl.obliqueActive) setMsg("");
            }
          }, quiet);
        }, 900);
      }
    };
    const sync3d = () => {
      if (!ctl._map) return;
      const active = ctl._map.getContainer().classList.contains("dw-3d-active");
      ctl.in3d = active;
      if (active && ctl.obliqueActive) hideOblique();
      markActiveDir();
    };
    ctl.addTo = (m) => {
      if (ctl._map) return ctl;
      ctl._map = m;
      m.getContainer().appendChild(el);
      m.on("moveend", scheduleRefresh);
      ctl._modeObserver = new MutationObserver(sync3d);
      ctl._modeObserver.observe(m.getContainer(), { attributes: true, attributeFilter: ["class"] });
      sync3d();
      updateIrBtn();
      markActiveDir();
      refreshCaptures();
      return ctl;
    };
    ctl.remove = () => {
      if (!ctl._map) return ctl;
      ctl._map.off("moveend", scheduleRefresh);
      if (ctl._modeObserver) {
        ctl._modeObserver.disconnect();
        ctl._modeObserver = null;
      }
      clearTimeout(refreshTimer);
      clearTimeout(frameTimer);
      clearTimeout(modelTimer);
      ctl.captureGen++;
      hideOblique();
      if (el.parentNode) el.parentNode.removeChild(el);
      ctl._map = null;
      ctl.atKey = "";
      ctl.obModel = null;
      ctl.obAtKey = "";
      ctl.obModelLat = null;
      ctl.obModelLng = null;
      ctl.obRequestKey = "";
      ctl.capturePendingKey = "";
      return ctl;
    };
    _vexCtl = ctl;
    return ctl;
  }
  var VexcelLayerProvider = class extends LayerProvider {
    create() {
      const spoofOrigin = CFG.VEXCEL_SPOOF_ORIGIN;
      const tileHeaders = {
        Origin: spoofOrigin,
        Referer: spoofOrigin + "/",
        Accept: "image/jpeg,image/*,*/*;q=0.8"
      };
      const tileUrl = (z, x, y) => {
        const tok = _getStoredToken(), sess = _getStoredSession();
        if (!_vexcelTokenValid(tok) || !sess) return "";
        let u = CFG.VEXCEL_API_BASE + "/v2/ortho/tile?zoom=" + z + "&tile-x=" + x + "&tile-y=" + y + "&interpolation=true&layer=urban,wide-area&session=" + encodeURIComponent(sess) + "&token=" + encodeURIComponent(tok);
        if (layer._dwVexColl) {
          u += "&order-by=" + encodeURIComponent(layer._dwVexColl) + ",collection-last-capture-date-desc";
        }
        if (layer._dwVexBand === "irg") u += "&bands=irg";
        return u;
      };
      const VexGrid = L.GridLayer.extend({
        // Keep Leaflet's grid geometry current, but do not queue overhead
        // imagery while the oblique photo covers it. Resume on reveal.
        _update(center) {
          if (this._container?.classList.contains("dw-vex-flat-suppressed")) return;
          return L.GridLayer.prototype._update.call(this, center);
        },
        createTile(coords, done) {
          const img = document.createElement("img");
          img.setAttribute("role", "presentation");
          const url = tileUrl(coords.z, coords.x, coords.y);
          if (this._dwAuthGaveUp || !url) {
            img.src = BLANK_TILE;
            setTimeout(() => done(null, img), 0);
            return img;
          }
          img._dwHandle = gmGet(url, {
            responseType: "arraybuffer",
            headers: tileHeaders
          }, (err, r) => {
            img._dwHandle = null;
            if (err) {
              done(new Error("Vexcel " + err.message), img);
              return;
            }
            if (r.status === 404) {
              img.src = BLANK_TILE;
              done(null, img);
              return;
            }
            if (r.status !== 200) {
              done(new Error("Vexcel HTTP " + r.status), img);
              return;
            }
            const blob = new Blob([r.response], { type: "image/jpeg" });
            const objUrl = URL.createObjectURL(blob);
            img.onload = () => {
              URL.revokeObjectURL(objUrl);
              done(null, img);
            };
            img.onerror = () => {
              URL.revokeObjectURL(objUrl);
              done(new Error("Vexcel decode failed"), img);
            };
            img.src = objUrl;
          });
          return img;
        }
      });
      const layer = new VexGrid({
        tileSize: 256,
        maxNativeZoom: 21,
        maxZoom: 25,
        attribution: '&copy; <a href="https://www.vexcelgroup.com/" target="_blank" rel="noreferrer">Vexcel Imaging</a>'
      });
      wireTileAbort(layer);
      const refreshAuthenticatedLayers = () => {
        layer.redraw();
        if (_vexCtl && _vexCtl.obliqueActive && _vexCtl._warpLayer) {
          _vexCtl._warpLayer.refresh();
        }
      };
      layer._dwRefreshAuth = () => {
        layer._dwAuthTries = 0;
        layer._dwAuthGaveUp = false;
        if (_vexCtl) _vexCtl.atKey = "";
        if (layer._map) refreshAuthenticatedLayers();
      };
      layer._dwVexColl = "";
      layer._dwVexBand = "rgb";
      layer._dwMb3DReloadOn = ["dw:tileschange"];
      const redrawImagery = () => {
        dwUnregisterMbLayer(layer);
        dwRegisterMbLayer(layer, fetch3d);
        layer.fire("dw:tileschange");
        layer.redraw();
      };
      layer._dwSetCollection = (c) => {
        if ((c || "") === layer._dwVexColl) return;
        layer._dwVexColl = c || "";
        redrawImagery();
      };
      layer._dwSetBand = (b) => {
        if (b !== layer._dwVexBand) {
          layer._dwVexBand = b;
          redrawImagery();
        }
      };
      _vexLayer = layer;
      layer.on("add", (e) => {
        layer._dwAuthTries = 0;
        layer._dwAuthGaveUp = false;
        const ready = (tok) => {
          if (!_vexcelTokenValid(tok)) return;
          _ensureSession(tok, refreshAuthenticatedLayers);
        };
        const cur = _getStoredToken();
        if (_vexcelTokenValid(cur)) ready(cur);
        else _ensureAuthedToken(void 0, ready);
        const map = e && e.target && e.target._map;
        if (map) createVexcelControl().addTo(map);
      });
      layer.on("remove", () => {
        if (_vexCtl) _vexCtl.remove();
      });
      layer.on("tileload", (e) => {
        const src = e && e.tile && e.tile.src || "";
        if (src.slice(0, 5) === "data:") return;
        layer._dwAuthTries = 0;
        layer._dwAuthGaveUp = false;
        if (_vexCtl && _vexCtl.setBaseMsg && !_vexCtl.obliqueActive) {
          _vexCtl.setBaseMsg("");
        }
      });
      let errBurst = 0, errTimer = null;
      layer.on("tileerror", () => {
        if (!layer._map || layer._dwReprompt || layer._dwAuthGaveUp) return;
        errBurst++;
        clearTimeout(errTimer);
        errTimer = setTimeout(() => {
          errBurst = 0;
        }, 3e3);
        if (errBurst < 6) return;
        errBurst = 0;
        layer._dwReprompt = true;
        const tok = _getStoredToken();
        if (layer._dwAuthTries === 0 && _vexcelTokenValid(tok)) {
          layer._dwAuthTries = 1;
          _clearSession();
          _ensureSession(tok, () => {
            layer._dwReprompt = false;
            refreshAuthenticatedLayers();
          });
          return;
        }
        if (layer._dwAuthTries === 1) {
          layer._dwAuthTries = 2;
          _storeToken("");
          _clearSession();
          _ensureAuthedToken(
            "Vexcel refused the current session (expired or usage limit).",
            (t) => {
              layer._dwReprompt = false;
              if (_vexcelTokenValid(t)) {
                _ensureSession(t, refreshAuthenticatedLayers);
                if (_vexCtl) {
                  _vexCtl.atKey = "";
                }
              } else {
                layer._dwAuthGaveUp = true;
                layer.redraw();
              }
            }
          );
          return;
        }
        layer._dwReprompt = false;
        layer._dwAuthGaveUp = true;
        layer.redraw();
        if (_vexCtl && _vexCtl.setBaseMsg) {
          _vexCtl.setBaseMsg(
            "No Vexcel imagery loaded here — either this area isn't covered, or the account/session was refused. Try another area, or reselect the base."
          );
        }
        console.warn("[CustomTiles] Vexcel: session+token still refused after re-auth — no coverage or account refused; stopping retries.");
      });
      const fetch3d = (z, x, y) => new Promise((resolve, reject) => {
        const tok = _getStoredToken();
        if (!_vexcelTokenValid(tok)) {
          reject(new Error("Vexcel: no token"));
          return;
        }
        _ensureSession(tok, () => {
          const url = tileUrl(z, x, y);
          if (!url) {
            reject(new Error("Vexcel: no session"));
            return;
          }
          dwMbGmFetchAB(url, { headers: tileHeaders }).then(resolve, reject);
        });
      });
      dwRegisterMbLayer(layer, fetch3d);
      return layer;
    }
  };

  // src/providers/wayback.js
  var WaybackLayerProvider = class extends LayerProvider {
    constructor() {
      super();
      this._releases = null;
      this._idx = 0;
      this._fetching = false;
      this._failed = false;
      this._layerRef = null;
    }
    _tileUrl(releaseNum) {
      return "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/" + releaseNum + "/{z}/{y}/{x}";
    }
    _fetchCatalog() {
      if (this._fetching || this._releases) return;
      this._fetching = true;
      if (this._failed) this._layerRef?.fire("histchange");
      cachedFetch(
        "wayback_catalog",
        24 * 3600 * 1e3,
        (done) => gmJsonGet(CFG.WAYBACK_CONFIG_URL, (err, data) => {
          if (err) {
            done(err, null);
            return;
          }
          const entries = data && typeof data === "object" && !Array.isArray(data) && Object.entries(data);
          const releases = (entries || []).filter(([key, item]) => /^\d+$/.test(key) && typeof item?.itemTitle === "string" && item.itemTitle.trim()).map(([key, item]) => ({
            releaseNum: parseInt(key, 10),
            label: item.itemTitle.replace(/^World Imagery \(Wayback /, "").replace(/\)$/, "")
          }));
          if (!entries || entries.length && !releases.length) {
            done(new Error("Invalid Wayback catalogue"), null);
            return;
          }
          releases.sort((a, b) => a.label < b.label ? 1 : a.label > b.label ? -1 : 0);
          done(null, releases);
        }),
        (err, releases) => {
          this._fetching = false;
          if (err || !releases) {
            this._failed = true;
            console.error("[CustomTiles] Wayback catalog:", err && err.message);
            if (this._layerRef) this._layerRef.fire("histchange");
            return;
          }
          this._failed = false;
          this._releases = releases.map((r) => ({
            ...r,
            url: this._tileUrl(r.releaseNum)
          }));
          console.info(
            "[CustomTiles] Wayback:",
            this._releases.length,
            "releases loaded"
          );
          this._idx = 0;
          if (this._layerRef) {
            if (this._releases.length) this._layerRef.setUrl(this._releases[0].url);
            this._layerRef.fire("histchange");
          }
        }
      );
    }
    create() {
      const provider = this;
      const layer = L.tileLayer(BLANK_TILE, {
        maxNativeZoom: 19,
        maxZoom: 25,
        tileSize: 256,
        attribution: "&copy; Esri, Maxar, Earthstar Geographics"
      });
      wireOverzoomFallback(layer);
      this._layerRef = layer;
      layer._dwMb3DReloadOn = ["histchange"];
      layer.getHistCount = () => provider._releases ? provider._releases.length : 0;
      layer.getHistState = () => provider._releases ? provider._releases.length ? "ready" : "empty" : provider._failed && !provider._fetching ? "empty" : "loading";
      layer.canRetryHist = () => provider._failed;
      layer.retryHist = () => {
        if (layer._map && provider._failed) provider._fetchCatalog();
      };
      layer.getHistIdx = () => provider._idx;
      layer.getHistLabel = (i) => {
        if (!provider._releases) return null;
        return (provider._releases[i ?? provider._idx] || {}).label || null;
      };
      layer.setHistIdx = (i) => {
        if (!provider._releases) return;
        if (i < 0 || i >= provider._releases.length || i === provider._idx)
          return;
        provider._idx = i;
        layer.setUrl(provider._releases[i].url);
        layer.fire("histchange");
      };
      layer.on("add", () => provider._fetchCatalog());
      return layer;
    }
  };

  // src/providers/qld-imagery.js
  var QldRoadsLayerProvider = class extends LayerProvider {
    constructor(qldToken) {
      super();
      this._token = qldToken;
    }
    create() {
      const TILE_PX = 256;
      const token = this._token;
      const DYN_LAYERS = encodeURIComponent(JSON.stringify(
        [21, 22, 23, 10].map((id) => ({
          id,
          source: { type: "mapLayer", mapLayerId: id },
          drawingInfo: { showLabels: true }
        }))
      ));
      const QldRoadsGrid = L.GridLayer.extend({
        createTile(coords, done) {
          const img = document.createElement("img");
          img.setAttribute("role", "presentation");
          const b = tileToBBox3857(coords.z, coords.x, coords.y);
          const bbox = encodeURIComponent(
            `${b.west},${b.south},${b.east},${b.north}`
          );
          const tok = token.token ? "&token=" + encodeURIComponent(token.token) : "";
          img.onload = () => done(null, img);
          img.onerror = () => done(new Error("Roads tile failed"), img);
          img.src = CFG.QLD_ROADS_EXPORT + `?bbox=${bbox}&bboxSR=102100&imageSR=102100&size=${TILE_PX}%2C${TILE_PX}&dpi=192&format=png32&transparent=true&dynamicLayers=${DYN_LAYERS}&f=image${tok}`;
          return img;
        }
      });
      const layer = new QldRoadsGrid({
        tileSize: TILE_PX,
        maxNativeZoom: 19,
        maxZoom: 25,
        pane: "dwRoadsPane",
        attribution: "&copy; State of Queensland (Department of Resources)"
      });
      layer._dwMb3DGetUrl = () => {
        if (!token.token) return null;
        const tok = "&token=" + encodeURIComponent(token.token);
        return CFG.QLD_ROADS_EXPORT + `?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=${TILE_PX},${TILE_PX}&dpi=192&format=png32&transparent=true&dynamicLayers=${DYN_LAYERS}&f=image${tok}`;
      };
      return layer;
    }
  };
  var QldHistoricalLayerProvider = class extends LayerProvider {
    constructor(qldToken) {
      super();
      this._qldToken = qldToken || null;
      this._captures = [];
      this._captureIdx = 0;
      this._currentOid = null;
      this._captureGeneration = 0;
      this._redrawTimer = null;
      this._fetching = false;
      this._fetchPending = [];
      this._lastCenter = null;
      this._gridLayerRef = null;
      this._queryDone = false;
      this._queryId = 0;
      this._failedServices = /* @__PURE__ */ new Set();
    }
    // Forget the captures once the map is somewhere else. Returns whether it did.
    _resetIfMoved(map) {
      if (!this._lastCenter) return false;
      const c = map.getCenter();
      const dist = Math.abs(c.lng - this._lastCenter.lng) + Math.abs(c.lat - this._lastCenter.lat);
      if (dist <= 0.1) return false;
      this._queryId++;
      this._currentOid = null;
      this._captures = [];
      this._captureIdx = 0;
      this._fetching = false;
      this._fetchPending = [];
      this._lastCenter = null;
      this._queryDone = false;
      this._failedServices.clear();
      return true;
    }
    // "No coverage" only holds for the point that was asked about. Failed
    // lookups wait for Retry instead.
    _emptyElsewhere(map) {
      if (!map || !this._lastCenter || this._captures.length || this._failedServices.size) return false;
      const c = map.getCenter();
      return c.lng !== this._lastCenter.lng || c.lat !== this._lastCenter.lat;
    }
    _queryCatalog(map, cb) {
      if (this._currentOid !== null) {
        cb(this._currentOid);
        return;
      }
      this._fetchPending.push(cb);
      this._loadCatalog(map);
    }
    _loadCatalog(map) {
      if (this._fetching) return;
      this._fetching = true;
      const queryId = ++this._queryId;
      if (this._queryDone) this._gridLayerRef?.fire("capturechange");
      const partial = this._captures.length > 0;
      const c = partial ? this._lastCenter : map.getCenter();
      this._lastCenter = c;
      const geomParam = "?geometry=" + encodeURIComponent(
        JSON.stringify({
          x: c.lng,
          y: c.lat,
          spatialReference: { wkid: 4326 }
        })
      ) + "&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=objectid,name,year,title,capturestart&returnGeometry=false&orderByFields=capturestart+DESC&f=json";
      const parseCaptures = (data, service, needsToken, mosaicWhere) => (data && data.features || []).map((f) => ({
        objectid: f.attributes.objectid,
        title: f.attributes.title || f.attributes.name || String(f.attributes.year || ""),
        captureDate: f.attributes.capturestart ? new Date(f.attributes.capturestart).toISOString().slice(0, 10) : f.attributes.year ? String(f.attributes.year) : null,
        service,
        needsToken,
        mosaicWhere
      })).filter((f) => f.objectid);
      const ortho = CFG.QLD_HIST_SERVICE, photos = CFG.QLD_HIST_PHOTOS_SERVICE;
      const pending = new Set(partial ? this._failedServices : [ortho, photos]);
      const failed = /* @__PURE__ */ new Set();
      const all = this._captures.slice();
      const receive = (service, err, data, needsToken = false) => {
        if (queryId !== this._queryId || !pending.has(service)) return;
        if (err || data?.error || !Array.isArray(data?.features)) {
          failed.add(service);
        } else {
          all.push(...parseCaptures(data, service, needsToken, service === ortho ? "category=1" : null));
        }
        pending.delete(service);
        if (pending.size) return;
        this._failedServices = failed;
        const selected = this._captures[this._captureIdx];
        const wasEmpty = this._queryDone && !this._captures.length;
        this._fetching = false;
        const shownOn = this._gridLayerRef?._map;
        if (!all.length && this._emptyElsewhere(shownOn)) {
          this._loadCatalog(shownOn);
          return;
        }
        this._queryDone = true;
        all.sort((a, b) => {
          const da = a.captureDate || "";
          const db = b.captureDate || "";
          return db < da ? -1 : db > da ? 1 : 0;
        });
        this._captures = all;
        if (this._captures.length) {
          console.info(
            "[CustomTiles] QLD Historical:",
            this._captures.length,
            "captures, latest:",
            this._captures[0].captureDate || this._captures[0].title
          );
        } else if (!failed.size) {
          console.warn(
            "[CustomTiles] QLD Historical: no coverage at",
            c.lng.toFixed(4),
            c.lat.toFixed(4)
          );
        }
        this._captureIdx = selected ? all.indexOf(selected) : 0;
        this._currentOid = all[this._captureIdx]?.objectid ?? null;
        const repaint = wasEmpty && this._currentOid !== null;
        if (repaint) this._captureGeneration++;
        this._fetchPending.splice(0).forEach((fn) => fn(this._currentOid));
        if (this._gridLayerRef) this._gridLayerRef.fire("capturechange");
        if (repaint && this._gridLayerRef) this._gridLayerRef.redraw();
      };
      if (pending.has(ortho)) gmJsonGet(
        ortho + "/query" + geomParam + "&where=category%3D1",
        { headers: { Origin: "https://qldglobe.information.qld.gov.au" } },
        (err, data) => receive(ortho, err, data)
      );
      if (!pending.has(photos)) return;
      const doPhotosQuery = (tok) => {
        if (queryId !== this._queryId) return;
        const tokenParam = tok ? "&token=" + encodeURIComponent(tok) : "";
        const url = CFG.QLD_HIST_PHOTOS_SERVICE + "/query" + geomParam + "&where=1%3D1" + tokenParam;
        gmJsonGet(url, {
          headers: {
            Origin: "https://qldglobe.information.qld.gov.au",
            Referer: "https://qldglobe.information.qld.gov.au/"
          }
        }, (err, data) => receive(photos, err, data, !!tok));
      };
      if (this._qldToken) {
        this._qldToken.get((err, tok) => doPhotosQuery(err ? null : tok));
      } else {
        doPhotosQuery(null);
      }
    }
    create() {
      const provider = this;
      const TILE_PX = 256;
      const QldHistGrid = L.GridLayer.extend({
        onAdd(map) {
          provider._resetIfMoved(map);
          if (provider._captures.length && provider._failedServices.size) provider._loadCatalog(map);
          return L.GridLayer.prototype.onAdd.call(this, map);
        },
        createTile(coords, done) {
          const img = document.createElement("img");
          img.setAttribute("role", "presentation");
          const map = this._map;
          const b = tileToBBox3857(coords.z, coords.x, coords.y);
          const bbox = encodeURIComponent(
            `${b.west},${b.south},${b.east},${b.north}`
          );
          const myGen = provider._captureGeneration;
          provider._queryCatalog(map, (oid) => {
            if (!oid || provider._captureGeneration !== myGen) {
              done(null, img);
              return;
            }
            const cap = provider._captures[provider._captureIdx];
            const svc = cap ? cap.service : CFG.QLD_HIST_SERVICE;
            const mosaicWhere = cap ? cap.mosaicWhere : "category=1";
            const needsToken = cap && cap.needsToken;
            const tokenStr = needsToken && provider._qldToken && provider._qldToken.token ? "&token=" + encodeURIComponent(provider._qldToken.token) : "";
            const mosaicRuleObj = {
              mosaicMethod: "esriMosaicLockRaster",
              lockRasterIds: [oid],
              ascending: true
            };
            if (mosaicWhere) mosaicRuleObj.where = mosaicWhere;
            const mosaicRule = encodeURIComponent(
              JSON.stringify(mosaicRuleObj)
            );
            img.onload = () => done(null, img);
            img.onerror = () => done(new Error("QLD Hist tile failed"), img);
            img.src = svc + "/exportImage?bbox=" + bbox + "&bboxSR=102100&imageSR=102100&size=" + TILE_PX + "%2C" + TILE_PX + "&format=jpg&mosaicRule=" + mosaicRule + "&f=image" + tokenStr;
          });
          return img;
        }
      });
      const gridLayer = new QldHistGrid({
        maxNativeZoom: 21,
        maxZoom: 25,
        tileSize: TILE_PX,
        keepBuffer: 2,
        attribution: "&copy; State of Queensland (Department of Resources) " + (/* @__PURE__ */ new Date()).getFullYear()
      });
      this._gridLayerRef = gridLayer;
      gridLayer.canRetryCaptures = () => provider._failedServices.size > 0;
      gridLayer.retryCaptures = () => {
        if (gridLayer._map && gridLayer.canRetryCaptures()) provider._loadCatalog(gridLayer._map);
      };
      gridLayer.getCaptureCount = function() {
        return provider._captures.length;
      };
      gridLayer.getCaptureState = function() {
        return provider._fetching || !provider._queryDone ? "loading" : provider._captures.length ? "ready" : "empty";
      };
      gridLayer.getCaptureIdx = function() {
        return provider._captureIdx;
      };
      gridLayer.getCaptureDate = function(idx) {
        const c = provider._captures[idx !== void 0 ? idx : provider._captureIdx];
        return c ? c.captureDate || null : null;
      };
      gridLayer.setCapture = function(idx) {
        if (idx < 0 || idx >= provider._captures.length || idx === provider._captureIdx)
          return;
        provider._captureIdx = idx;
        provider._currentOid = provider._captures[idx].objectid;
        provider._captureGeneration++;
        this.fire("capturechange");
        if (provider._redrawTimer) clearTimeout(provider._redrawTimer);
        const self = this;
        provider._redrawTimer = setTimeout(() => {
          provider._redrawTimer = null;
          self.redraw();
        }, 300);
      };
      gridLayer._dwMb3DGetUrl = () => {
        if (provider._currentOid == null) {
          const map = gridLayer._map;
          if (map && !provider._fetching && !provider._queryDone) {
            provider._queryCatalog(map, () => {
            });
          }
          return null;
        }
        const cap = provider._captures[provider._captureIdx];
        const svc = cap ? cap.service : CFG.QLD_HIST_SERVICE;
        const mosaicWhere = cap ? cap.mosaicWhere : "category=1";
        const needsToken = cap && cap.needsToken;
        const tokStr = needsToken && provider._qldToken && provider._qldToken.token ? "&token=" + encodeURIComponent(provider._qldToken.token) : "";
        const mosaicRuleObj = {
          mosaicMethod: "esriMosaicLockRaster",
          lockRasterIds: [provider._currentOid],
          ascending: true
        };
        if (mosaicWhere) mosaicRuleObj.where = mosaicWhere;
        const mosaicRule = encodeURIComponent(
          JSON.stringify(mosaicRuleObj)
        );
        return svc + "/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=" + TILE_PX + "," + TILE_PX + "&format=jpg&mosaicRule=" + mosaicRule + "&f=image" + tokStr;
      };
      gridLayer._dwMb3DReloadOn = ["capturechange"];
      const EMPTY_PNG_AB = (() => {
        const b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
        const bin = atob(b64);
        const ab = new ArrayBuffer(bin.length);
        const u8 = new Uint8Array(ab);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return ab;
      })();
      dwRegisterMbLayer(gridLayer, (z, x, y) => new Promise((resolve, reject) => {
        const map = gridLayer._map;
        if (!map) return resolve(EMPTY_PNG_AB);
        const myGen = provider._captureGeneration;
        provider._queryCatalog(map, (oid) => {
          if (!oid || provider._captureGeneration !== myGen) {
            return resolve(EMPTY_PNG_AB);
          }
          const b = tileToBBox3857(z, x, y);
          const bbox = encodeURIComponent(
            `${b.west},${b.south},${b.east},${b.north}`
          );
          const cap = provider._captures[provider._captureIdx];
          const svc = cap ? cap.service : CFG.QLD_HIST_SERVICE;
          const mosaicWhere = cap ? cap.mosaicWhere : "category=1";
          const needsToken = cap && cap.needsToken;
          const tokenStr = needsToken && provider._qldToken && provider._qldToken.token ? "&token=" + encodeURIComponent(provider._qldToken.token) : "";
          const mosaicRuleObj = {
            mosaicMethod: "esriMosaicLockRaster",
            lockRasterIds: [oid],
            ascending: true
          };
          if (mosaicWhere) mosaicRuleObj.where = mosaicWhere;
          const mosaicRule = encodeURIComponent(
            JSON.stringify(mosaicRuleObj)
          );
          const url = svc + "/exportImage?bbox=" + bbox + "&bboxSR=102100&imageSR=102100&size=" + TILE_PX + "%2C" + TILE_PX + "&format=jpg&mosaicRule=" + mosaicRule + "&f=image" + tokenStr;
          dwMbFetchAB(url).then(resolve, reject);
        });
      }));
      gridLayer.on("add", function() {
        const m = this._map;
        const onMoveEnd = () => {
          if (!provider._resetIfMoved(m)) {
            if (provider._queryDone && provider._emptyElsewhere(m)) provider._loadCatalog(m);
            return;
          }
          gridLayer.fire("capturechange");
          gridLayer.redraw();
        };
        m.on("moveend", onMoveEnd);
        this.once("remove", () => m.off("moveend", onMoveEnd));
      });
      return gridLayer;
    }
  };

  // src/layers/polling-data-layer.js
  var MAX_PENDING_MS = 6e4;
  function pollingDataLayer(opts) {
    return L.Layer.extend({
      initialize() {
        this._group = null;
        this._timer = null;
        this._debounce = null;
        this._generation = 0;
        this._pending = 0;
        this._skippedMs = 0;
      },
      onAdd(map) {
        if (!map.getPane(opts.pane)) {
          map.createPane(opts.pane);
          map.getPane(opts.pane).style.zIndex = String(opts.paneZIndex);
        }
        this._group = L.layerGroup().addTo(map);
        this._onVisibility = () => {
          this._generation++;
          clearTimeout(this._debounce);
          this._startPoll();
        };
        globalThis.document?.addEventListener?.("visibilitychange", this._onVisibility);
        this._startPoll();
        map.on("moveend zoomend", this._onViewChange, this);
      },
      onRemove(map) {
        this._generation++;
        globalThis.document?.removeEventListener?.("visibilitychange", this._onVisibility);
        clearInterval(this._timer);
        clearTimeout(this._debounce);
        this._timer = this._debounce = null;
        map.off("moveend zoomend", this._onViewChange, this);
        if (this._group) {
          this._group.remove();
          this._group = null;
        }
      },
      _startPoll() {
        clearInterval(this._timer);
        this._timer = null;
        if (globalThis.document?.hidden || !this._group) return;
        this._fetchGuarded();
        if (opts.pollMs) {
          this._timer = setInterval(() => this._pollTick(), opts.pollMs);
        }
      },
      _pollTick() {
        if (this._pending && this._pending === this._generation) {
          this._skippedMs += opts.pollMs;
          if (this._skippedMs < MAX_PENDING_MS) return;
        }
        this._fetchGuarded();
      },
      _onViewChange() {
        this._generation++;
        clearInterval(this._timer);
        clearTimeout(this._debounce);
        this._timer = null;
        if (this._map.getZoom() < opts.minZoom) this._group.clearLayers();
        if (!globalThis.document?.hidden) {
          this._debounce = setTimeout(() => this._startPoll(), opts.debounceMs || 400);
        }
      },
      _fetchGuarded() {
        const generation = ++this._generation;
        const map = this._map;
        if (!map || !this._group) return;
        if (map.getZoom() < opts.minZoom) {
          this._group.clearLayers();
          return;
        }
        const group = this._group;
        const isCurrent = () => this._generation === generation && this._map === map && this._group === group && map.getZoom() >= opts.minZoom;
        this._pending = generation;
        this._skippedMs = 0;
        const done = () => {
          if (this._pending === generation) this._pending = 0;
        };
        opts.fetch(map, group, this, isCurrent, done);
      },
      getAttribution() {
        return opts.attribution;
      }
    });
  }

  // src/providers/waze-token.js
  var WAZE_RECAPTCHA_SITE_KEY = "6Lf4WdUqAAAAAEUYUvzyLYIkO3PoFAqi8ZHGiDLW";
  var WAZE_RECAPTCHA_ACTION = "api";
  var SHARED_KEY = "dw_waze_token_shared";
  var MANUAL_KEY = "dw_waze_token_manual";
  var BROKER_REMINT_MS = 75 * 1e3;
  var SHARED_MAX_AGE_MS = 3 * 60 * 1e3;
  var EMBED_URL = "https://embed.waze.com/iframe?zoom=12&lat=0&lon=0";
  var pageWin2 = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
  function isWazeTokenFrame() {
    try {
      return location.hostname === "embed.waze.com";
    } catch (_) {
      return false;
    }
  }
  function mintFromPage() {
    return new Promise((resolve) => {
      const g = pageWin2.grecaptcha && pageWin2.grecaptcha.enterprise;
      if (!g || typeof g.execute !== "function") {
        resolve(null);
        return;
      }
      try {
        g.ready(() => {
          try {
            g.execute(
              WAZE_RECAPTCHA_SITE_KEY,
              { action: WAZE_RECAPTCHA_ACTION }
            ).then((t) => resolve(t || null), () => resolve(null));
          } catch (_) {
            resolve(null);
          }
        });
      } catch (_) {
        resolve(null);
      }
    });
  }
  function publishToken(token) {
    if (!token) return;
    try {
      GM_setValue(SHARED_KEY, JSON.stringify({ token, ts: Date.now() }));
    } catch (_) {
    }
  }
  function startWazeTokenBroker() {
    if (startWazeTokenBroker._started) return;
    startWazeTokenBroker._started = true;
    let tries = 0;
    const kick = () => {
      const g = pageWin2.grecaptcha && pageWin2.grecaptcha.enterprise;
      if (g && typeof g.execute === "function") {
        const cycle = () => mintFromPage().then(publishToken);
        cycle();
        setInterval(cycle, BROKER_REMINT_MS);
        return;
      }
      if (tries++ < 120) setTimeout(kick, 500);
      else console.warn("[CustomTiles] Waze embed grecaptcha never appeared");
    };
    kick();
  }
  var _iframe = null;
  var _directMintPromise = null;
  var _directGrecaptcha = null;
  function ensureBrokerFrame() {
    if (_iframe || isWazeTokenFrame()) return;
    if (document.getElementById("dw-waze-token-frame")) {
      _iframe = true;
      return;
    }
    try {
      const f = document.createElement("iframe");
      f.id = "dw-waze-token-frame";
      f.setAttribute("aria-hidden", "true");
      f.setAttribute("tabindex", "-1");
      f.style.cssText = "position:absolute;left:-9999px;top:-9999px;width:1px;height:1px;border:0;opacity:0;pointer-events:none;visibility:hidden;";
      f.src = EMBED_URL;
      (document.body || document.documentElement).appendChild(f);
      _iframe = f;
    } catch (e) {
      console.warn("[CustomTiles] Waze token iframe failed:", e.message);
    }
  }
  function readSharedToken() {
    try {
      const raw = GM_getValue(SHARED_KEY, "");
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (o && o.token && Date.now() - o.ts < SHARED_MAX_AGE_MS) {
        return o.token;
      }
    } catch (_) {
    }
    return null;
  }
  function directMint() {
    try {
      const manual = GM_getValue(MANUAL_KEY, "");
      if (manual) return Promise.resolve(String(manual));
    } catch (_) {
    }
    if (_directGrecaptcha && _directGrecaptcha.enterprise) {
      return _directGrecaptcha.enterprise.execute(WAZE_RECAPTCHA_SITE_KEY, { action: WAZE_RECAPTCHA_ACTION }).then((t) => t || null, () => null);
    }
    if (!_directMintPromise) {
      _directMintPromise = new Promise((resolve, reject) => {
        if (pageWin2.grecaptcha && pageWin2.grecaptcha.enterprise) {
          resolve(pageWin2.grecaptcha);
          return;
        }
        const existing = document.getElementById("dw-waze-recaptcha");
        if (existing) {
          existing.addEventListener(
            "load",
            () => resolve(pageWin2.grecaptcha),
            { once: true }
          );
          return;
        }
        const s = document.createElement("script");
        s.id = "dw-waze-recaptcha";
        s.src = "https://www.google.com/recaptcha/enterprise.js?render=" + WAZE_RECAPTCHA_SITE_KEY;
        s.async = true;
        s.onload = () => resolve(pageWin2.grecaptcha);
        s.onerror = () => reject(new Error("recaptcha load failed"));
        (document.head || document.documentElement).appendChild(s);
      }).catch(() => null);
    }
    return _directMintPromise.then((gr) => {
      if (!gr || !gr.enterprise) return null;
      _directGrecaptcha = gr;
      return new Promise((resolve) => {
        try {
          gr.enterprise.ready(() => {
            gr.enterprise.execute(
              WAZE_RECAPTCHA_SITE_KEY,
              { action: WAZE_RECAPTCHA_ACTION }
            ).then((t) => resolve(t || null), () => resolve(null));
          });
        } catch (_) {
          resolve(null);
        }
      });
    });
  }
  function getWazeToken() {
    try {
      const manual = GM_getValue(MANUAL_KEY, "");
      if (manual) return Promise.resolve(String(manual));
    } catch (_) {
    }
    const cached = readSharedToken();
    if (cached) return Promise.resolve(cached);
    ensureBrokerFrame();
    return new Promise((resolve) => {
      let waited = 0;
      const iv = setInterval(() => {
        const t = readSharedToken();
        if (t) {
          clearInterval(iv);
          resolve(t);
          return;
        }
        waited += 500;
        if (waited >= 15e3) {
          clearInterval(iv);
          directMint().then(resolve, () => resolve(null));
        }
      }, 500);
    });
  }

  // src/providers/live-data.js
  var validPosition = (x, y) => Number.isFinite(x) && Math.abs(x) <= 180 && Number.isFinite(y) && Math.abs(y) <= 90;
  var STALE_COLOR_3D = "#9E9E9E";
  var STALE_OPACITY = 0.5;
  var FlightsLayerProvider = class extends LayerProvider {
    create() {
      const OPENSKY = "https://opensky-network.org/api/states/all";
      const markStale = (group) => {
        if (!group._dwFlights?.size || group._dwStale) return;
        group._dwStale = true;
        const note = "Not updated since " + new Date(group._dwReceived).toLocaleTimeString();
        for (const m of group._dwFlights.values()) {
          if (!group.hasLayer(m)) continue;
          m.setOpacity(STALE_OPACITY);
          m.setTooltipContent(m._dwTip + esc`<br><i>${note}</i>`);
          m._dwData = { name: `${m._dwData.name}: ${note}`, color: STALE_COLOR_3D };
        }
        group._map.fire("dw:shapeschange");
      };
      const renderStates = (group, states) => {
        const prev = group._dwFlights instanceof Map ? group._dwFlights : /* @__PURE__ */ new Map();
        const next = /* @__PURE__ */ new Map();
        for (const s of states) {
          const lon = s[5], lat = s[6];
          const id = s[0];
          if (next.has(id)) continue;
          const callsign = String(s[1] || "").trim() || id;
          const track = Number.isFinite(s[10]) ? s[10] : 0;
          const onGround = s[8];
          const altM = s[7];
          const speedMs = s[9];
          const country = s[2] || "";
          const altStr = altM != null ? Math.round(altM) + " m" : "—";
          const spdStr = speedMs != null ? Math.round(speedMs * 1.944) + " kts" : "—";
          const fill = onGround ? "#aaa" : "#FFE066";
          const stroke = onGround ? "#666" : "#444";
          const plane = `<svg viewBox="0 0 20 20" width="20" height="20" xmlns="http://www.w3.org/2000/svg"><g transform="translate(10,10) rotate(${track})"><ellipse rx="1.5" ry="7" fill="${fill}" stroke="${stroke}" stroke-width="0.6"/><polygon points="0,-2 -9,4 -8,5.5 0,2 8,5.5 9,4" fill="${fill}" stroke="${stroke}" stroke-width="0.6"/><polygon points="0,5 -4,8 -3.5,9 0,7 3.5,9 4,8" fill="${fill}" stroke="${stroke}" stroke-width="0.6"/></g></svg>`;
          const icon = L.divIcon({
            className: "dw-flight-icon",
            html: plane,
            iconSize: [20, 20],
            iconAnchor: [10, 10]
          });
          const tip = esc`<b>${callsign}</b><br>Alt: ${altStr}&nbsp; Speed: ${spdStr}<br>${country}`;
          let m = prev.get(id);
          if (m && group.hasLayer(m)) {
            m.setLatLng([lat, lon]);
            if (group._dwStale) m.setOpacity(1);
            if (m._dwIconKey !== plane) {
              m.setIcon(icon);
              m._dwIconKey = plane;
            }
            m.setTooltipContent(tip);
            prev.delete(id);
          } else {
            m = L.marker([lat, lon], {
              icon,
              pane: "dwFlightsPane",
              interactive: true
            }).bindTooltip(tip, { className: "dw-flight-tip", sticky: true }).addTo(group);
            m._dwIconKey = plane;
          }
          m._dwTip = tip;
          m._dwData = { name: callsign };
          next.set(id, m);
        }
        for (const m of prev.values()) {
          if (group.hasLayer(m)) group.removeLayer(m);
        }
        if (!group._dwFlights) group.once("remove", () => clearTimeout(group._dwExpiry));
        group._dwFlights = next;
        group._dwStale = false;
        group._dwReceived = Date.now();
        clearTimeout(group._dwExpiry);
        if (next.size) group._dwExpiry = setTimeout(() => {
          group.clearLayers();
          next.clear();
        }, 6e4);
        group._map.fire("dw:shapeschange");
      };
      const FlightsLayer = pollingDataLayer({
        pane: "dwFlightsPane",
        paneZIndex: 450,
        minZoom: 6,
        pollMs: 1e4,
        attribution: 'Flights © <a href="https://opensky-network.org" target="_blank" rel="noreferrer">OpenSky Network</a>',
        fetch: (map, group, _layer, isCurrent, done) => {
          const b = map.getBounds();
          const url = OPENSKY + "?lamin=" + b.getSouth().toFixed(3) + "&lomin=" + b.getWest().toFixed(3) + "&lamax=" + b.getNorth().toFixed(3) + "&lomax=" + b.getEast().toFixed(3);
          gmJsonGet(url, (err, data) => {
            done();
            if (!isCurrent()) return;
            if (err || !(data?.states === null || Array.isArray(data?.states))) return markStale(group);
            const states = data.states || [];
            const valid = states.filter((s) => Array.isArray(s) && typeof s[0] === "string" && s[0] && validPosition(s[5], s[6]));
            if (states.length && !valid.length) return markStale(group);
            renderStates(group, valid);
          });
        }
      });
      return new FlightsLayer();
    }
  };
  var WazeLayerProvider = class extends LayerProvider {
    create() {
      const GEORSS = "https://www.waze.com/live-map/api/georss";
      const POLL_MS = 3e4;
      function wazeEnv(lat, lon) {
        if (lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36) return "il";
        if (lat >= 12 && lat <= 76 && lon >= -170 && lon <= -48) return "na";
        return "row";
      }
      const ALERT_STYLE = {
        POLICE: { glyph: "👮", color: "#4A89F3" },
        ACCIDENT: { glyph: "💥", color: "#E74C3C" },
        HAZARD: { glyph: "⚠️", color: "#F0A500" },
        WEATHERHAZARD: { glyph: "⚠️", color: "#F0A500" },
        ROAD_CLOSED: { glyph: "⛔", color: "#C0392B" },
        JAM: { glyph: "🚗", color: "#E67E22" },
        CONSTRUCTION: { glyph: "🚧", color: "#E67E22" },
        CHIT_CHAT: { glyph: "💬", color: "#90A4AE" }
      };
      const DEFAULT_STYLE = { glyph: "📍", color: "#90A4AE" };
      const JAM_COLORS = ["#7CB342", "#C0CA33", "#F0A500", "#E67E22", "#D9534F", "#7F1D1D"];
      const MOOD_EMOJI = {
        1: "🙂",
        14: "🙂",
        // HAPPY
        2: "😢",
        15: "😢",
        // SAD
        3: "😠",
        16: "😠",
        // MAD
        4: "😐",
        17: "😐",
        // BORED
        5: "💨",
        18: "💨",
        // SPEEDY
        6: "😋",
        19: "😋",
        // STARVING
        7: "😴",
        20: "😴",
        // SLEEPY
        8: "😎",
        21: "😎",
        // COOL
        9: "😍",
        22: "😍",
        // IN_LOVE
        10: "😂",
        23: "😂",
        // LOL
        11: "😌",
        24: "😌",
        // PEACEFUL
        12: "🎤",
        25: "🎤",
        // SINGING
        13: "🤔",
        26: "🤔",
        // WONDERING
        27: "🤖",
        28: "👾",
        29: "🦕",
        // ROBOT, BIT, DINO
        30: "😫",
        31: "😫",
        // BUSY
        32: "🏃",
        33: "🏃",
        // IN_A_HURRY
        34: "👶",
        35: "👹",
        // BABY, MONSTER
        36: "🦆",
        37: "🦆",
        // DUCK
        38: "🤓",
        39: "🤓",
        // GEEK
        40: "😏",
        41: "😏",
        // SARCASTIC
        42: "😊",
        43: "😊",
        // SHY
        44: "🤒",
        45: "🤒",
        // SICK
        46: "🥷",
        47: "🥷",
        // NINJA
        48: "🐶",
        49: "🐱",
        // DOG, CAT
        50: "🌻",
        51: "🧟",
        52: "😤",
        53: "😤",
        // SUNFLOWER, ZOMBIE, PROUD
        54: "🗑️",
        55: "❄️",
        56: "👨‍🔬",
        57: "🐛",
        // GARBAGE, SNOW, ALBERT, BUG_BUSTER
        58: "🏍️",
        59: "🏍️"
        // BIKER_RED, BIKER_DARK
      };
      const moodEmoji = (m) => MOOD_EMOJI[m] || "🙂";
      const wazerIcon = (emoji) => L.divIcon({
        className: "dw-waze-user-icon",
        html: `<div style="background:#33ccff;width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;line-height:1;border:2px solid #fff;box-shadow:0 0 3px rgba(0,0,0,.5);">${emoji}</div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10]
      });
      const agoStr = (ms) => {
        if (!ms) return "";
        const s = Math.max(0, (Date.now() - ms) / 1e3);
        if (s < 90) return Math.round(s) + "s ago";
        if (s < 5400) return Math.round(s / 60) + " min ago";
        return (s / 3600).toFixed(1) + " h ago";
      };
      const titleCase = (s) => String(s || "").replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
      const alertTitle = (a) => titleCase(a.subtype || a.type) || "Report";
      const placeStr = (o) => [o.street, o.city].filter(Boolean).join(", ");
      const thumbsCount = (a) => {
        if (typeof a.nThumbsUp === "number") return a.nThumbsUp;
        if (Array.isArray(a.comments))
          return a.comments.filter((c) => c && c.isThumbsUp).length;
        return 0;
      };
      const clip2 = (s, n) => {
        const t = String(s || "").trim().replace(/\s+/g, " ");
        return t.length > n ? t.slice(0, n - 1) + "…" : t;
      };
      const markStale = (group) => {
        if (!group._dwWaze?.size || group._dwStale) return;
        group._dwStale = true;
        const note = "Not updated since " + new Date(group._dwReceived).toLocaleTimeString();
        for (const [key, lyr] of group._dwWaze) {
          if (!group.hasLayer(lyr)) continue;
          const title = key.startsWith("u:") ? "Waze driver" : lyr._dwData?.name || "Traffic";
          lyr.setTooltipContent(esc`<b>${title}</b><br><i>${note}</i>`);
          if (key.startsWith("j:")) {
            lyr.setStyle({ color: STALE_COLOR_3D, opacity: 0.4 });
          } else {
            lyr.setOpacity(STALE_OPACITY);
            lyr._dwData = { color: STALE_COLOR_3D, name: `${title}: ${note}` };
          }
        }
        group._map.fire("dw:shapeschange");
      };
      const render2 = (group, data) => {
        const lists = [data?.alerts, data?.jams, data?.users];
        if (data?.error || !lists.some(Array.isArray) || lists.some((v2) => v2 != null && !Array.isArray(v2))) {
          return markStale(group);
        }
        const prev = group._dwWaze instanceof Map ? group._dwWaze : /* @__PURE__ */ new Map();
        const next = /* @__PURE__ */ new Map();
        const keep = (key, make, update) => {
          if (next.has(key)) return;
          let lyr = prev.get(key);
          if (lyr && group.hasLayer(lyr)) {
            update(lyr);
            if (group._dwStale && !key.startsWith("j:")) lyr.setOpacity(1);
            prev.delete(key);
          } else {
            lyr = make();
            if (!lyr) return;
            lyr.addTo(group);
          }
          next.set(key, lyr);
        };
        for (const a of data.alerts || []) {
          const loc = a?.location;
          if (!a?.id || !loc || !validPosition(loc.x, loc.y)) continue;
          const style = ALERT_STYLE[a.type] || DEFAULT_STYLE;
          const title = alertTitle(a);
          const meta = [placeStr(a), agoStr(a.pubMillis)].filter(Boolean).join(" · ");
          const thumbs = thumbsCount(a);
          const thumbStr = thumbs ? ` · 👍 ${thumbs}` : "";
          const desc = clip2(a.reportDescription, 160);
          const descStr = desc ? esc`<br><i>${desc}</i>` : "";
          const by = clip2(a.reportBy || a.provider, 48);
          const byStr = by ? esc`<br><span class="dw-cad-sub">via ${by}</span>` : "";
          const metaStr = meta || thumbStr ? esc`<br><span class="dw-cad-sub">${meta}${thumbStr}</span>` : "";
          const tip = esc`<b>${style.glyph} ${title}</b>` + descStr + metaStr + byStr;
          const details = { color: style.color, name: title + (a.street ? " — " + a.street : "") };
          const alertIcon = () => L.divIcon({
            className: "dw-waze-icon",
            html: `<div style="background:${style.color};width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;border:2px solid #fff;box-shadow:0 0 3px rgba(0,0,0,.6);">${style.glyph}</div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          });
          keep("a:" + a.id, () => {
            const m = L.marker([loc.y, loc.x], {
              icon: alertIcon(),
              pane: "dwWazePane",
              interactive: true
            }).bindTooltip(tip, { className: "dw-waze-tip", sticky: true });
            m._dwData = details;
            return m;
          }, (m) => {
            m.setLatLng([loc.y, loc.x]);
            if (m._dwData.color !== details.color) m.setIcon(alertIcon());
            m._dwData = details;
            m.setTooltipContent(tip);
          });
        }
        for (const j of data.jams || []) {
          if (j?.id == null || !Array.isArray(j.line) || j.line.length < 2)
            continue;
          const pts = j.line.filter((p) => p && validPosition(p.x, p.y)).map((p) => [p.y, p.x]);
          if (pts.length < 2) continue;
          const level = Math.max(0, Math.min(5, j.level || 0));
          const color = JAM_COLORS[level];
          const kmh = j.speed != null ? Math.round(j.speed * 3.6) : null;
          const spdStr = kmh != null ? kmh + " km/h" : "";
          const delayStr = j.delay > 0 ? "+" + Math.round(j.delay / 60) + " min" : "";
          const lenStr = j.length != null ? (j.length / 1e3).toFixed(1) + " km" : "";
          const place = placeStr(j);
          const endTo = clip2(j.endNode, 40);
          const head = "Traffic" + (place ? " — " + place : "") + (endTo ? " → " + endTo : "");
          const meta = [spdStr, delayStr, lenStr, agoStr(j.updateMillis)].filter(Boolean).join(" · ");
          const ca = j.causeAlert;
          const cause = ca ? clip2(alertTitle(ca) + (ca.reportDescription ? " — " + ca.reportDescription : ""), 140) : "";
          const causeStr = cause ? esc`<br><span class="dw-cad-sub">Cause: ${cause}</span>` : "";
          const tip = esc`<b>\u{1F697} ${head}</b>` + (meta ? esc`<br><span class="dw-cad-sub">${meta}</span>` : "") + causeStr;
          keep(
            "j:" + j.id,
            () => L.polyline(pts, {
              pane: "dwWazePane",
              color,
              weight: 5,
              opacity: 0.8,
              interactive: true
            }).bindTooltip(tip, { className: "dw-waze-tip", sticky: true }),
            (pl) => {
              pl.setLatLngs(pts);
              pl.setStyle({ color, opacity: 0.8 });
              pl.setTooltipContent(tip);
            }
          );
        }
        for (const u of data.users || []) {
          const loc = u?.location;
          if (u?.id == null || !loc || !validPosition(loc.x, loc.y))
            continue;
          const named = u.userName && u.userName !== "guest" ? u.userName : "";
          const title = named || "Active Waze driver";
          const spd = u.speed != null && u.speed > 0 ? Math.round(u.speed * 3.6) + " km/h" : "";
          const coords = loc.y.toFixed(5) + ", " + loc.x.toFixed(5);
          const meta = [spd, coords].filter(Boolean).join(" · ");
          const emoji = moodEmoji(u.mood);
          const tip = esc`<b>${emoji} ${title}</b><br>` + esc`<span class="dw-cad-sub">${meta}</span>`;
          keep("u:" + u.id, () => {
            const m = L.marker([loc.y, loc.x], {
              icon: wazerIcon(emoji),
              pane: "dwWazePane",
              interactive: true
            }).bindTooltip(tip, { className: "dw-waze-tip", sticky: true });
            m._dwEmoji = emoji;
            m._dwData = { color: "#33ccff", name: title };
            return m;
          }, (m) => {
            m.setLatLng([loc.y, loc.x]);
            m._dwData = { color: "#33ccff", name: title };
            if (m._dwEmoji !== emoji) {
              m.setIcon(wazerIcon(emoji));
              m._dwEmoji = emoji;
            }
            m.setTooltipContent(tip);
          });
        }
        if (!next.size && lists.some((list) => list?.length)) return markStale(group);
        for (const lyr of prev.values()) {
          if (group.hasLayer(lyr)) group.removeLayer(lyr);
        }
        if (!group._dwWaze) group.once("remove", () => {
          clearTimeout(group._dwFade);
          clearTimeout(group._dwExpiry);
        });
        group._dwWaze = next;
        group._dwStale = false;
        group._dwReceived = Date.now();
        clearTimeout(group._dwFade);
        clearTimeout(group._dwExpiry);
        if (next.size) {
          group._dwFade = setTimeout(() => markStale(group), 2 * POLL_MS);
          group._dwExpiry = setTimeout(() => {
            group.clearLayers();
            next.clear();
          }, 3 * POLL_MS);
        }
        group._map.fire("dw:shapeschange");
      };
      const WazeLayer = pollingDataLayer({
        pane: "dwWazePane",
        paneZIndex: 445,
        minZoom: 9,
        pollMs: POLL_MS,
        attribution: 'Traffic © <a href="https://www.waze.com/live-map" target="_blank" rel="noreferrer">Waze</a>',
        fetch: (map, group, _layer, isCurrent, done) => {
          const b = map.getBounds();
          const c = map.getCenter();
          const url = GEORSS + "?top=" + b.getNorth().toFixed(6) + "&bottom=" + b.getSouth().toFixed(6) + "&left=" + b.getWest().toFixed(6) + "&right=" + b.getEast().toFixed(6) + "&env=" + wazeEnv(c.lat, c.lng) + "&types=alerts,traffic,users";
          const failed = () => {
            done();
            if (isCurrent()) markStale(group);
          };
          getWazeToken().then((token) => {
            if (!isCurrent()) return done();
            if (!token) return failed();
            gmJsonGet(url, {
              headers: {
                Referer: "https://www.waze.com/live-map",
                "X-Recaptcha-Token": token
              }
            }, (err, data) => {
              if (err) return failed();
              done();
              if (isCurrent()) render2(group, data);
            });
          }, failed);
        }
      });
      return new WazeLayer();
    }
  };
  var MarineTrafficLayerProvider = class extends LayerProvider {
    create() {
      const MAX_TILES2 = 25;
      const MAX_STALE_MS = 10 * 60 * 1e3;
      const MT_BASE = "https://www.marinetraffic.com/getData/get_data_json_4";
      const wrapX = (x, n) => (x % n + n) % n;
      function latLonToTile(lat, lon, z) {
        lat = Math.max(-85.0511, Math.min(85.0511, lat));
        const n = Math.pow(2, z);
        const x = Math.floor((lon + 180) / 360 * n);
        const rad = lat * Math.PI / 180;
        const y = Math.floor(
          (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n
        );
        return {
          x,
          y: Math.max(0, Math.min(n - 1, y))
        };
      }
      function shipColor(type) {
        const t = parseInt(type) || 0;
        if (t === 7) return "#5B9BD5";
        if (t === 8) return "#D9534F";
        if (t === 6) return "#9B59B6";
        if (t === 4) return "#F0A500";
        if (t === 3) return "#2ECC71";
        if (t === 5) return "#2980B9";
        if (t >= 70 && t < 80) return "#5B9BD5";
        if (t >= 80 && t < 90) return "#D9534F";
        if (t >= 60 && t < 70) return "#9B59B6";
        if (t >= 40 && t < 50) return "#F0A500";
        if (t === 30) return "#2ECC71";
        if (t >= 36 && t <= 37) return "#2980B9";
        return "#90A4AE";
      }
      const shipKey = (v2) => {
        const mmsi = v2.MMSI || v2.mmsi;
        if (mmsi && mmsi !== "0") return "m:" + mmsi;
        return v2.SHIP_ID ? "s:" + v2.SHIP_ID : `${v2.LAT ?? v2.lat},${v2.LON ?? v2.lon}`;
      };
      function tileRows(parsed) {
        const raw = [parsed?.data?.rows, parsed?.data, parsed].find(Array.isArray);
        if (!raw) return null;
        if (!raw.length) return [];
        const header = Array.isArray(raw[0]) ? raw[0] : null;
        const rows = header ? raw.slice(1).filter(Array.isArray).map((row) => Object.fromEntries(header.map((h, i) => [h, row[i]]))) : raw;
        const valid = rows.filter((v2) => Number.isFinite(parseFloat(v2?.LAT ?? v2?.lat)) && Number.isFinite(parseFloat(v2?.LON ?? v2?.lon)));
        return valid.length || header && raw.length === 1 && header.some((h) => /^lat$/i.test(h)) ? valid : null;
      }
      function keepFailedTileShips(vessels, prev, failed, tileZ) {
        const oldest = Date.now() - MAX_STALE_MS;
        for (const [key, rec] of prev) {
          if (vessels.has(key) || rec.at < oldest) continue;
          const lat = parseFloat(rec.row.LAT ?? rec.row.lat);
          const lon = parseFloat(rec.row.LON ?? rec.row.lon);
          const t = latLonToTile(lat, lon, tileZ);
          if (failed.has(wrapX(t.x, 2 ** tileZ) + "/" + t.y)) vessels.set(key, { ...rec, stale: true });
        }
      }
      function renderShip(group, v2) {
        const fill = shipColor(v2.type);
        const svg = `<svg viewBox="0 0 14 20" width="14" height="20" xmlns="http://www.w3.org/2000/svg"><g transform="translate(7,10) rotate(${v2.hdg})"><polygon points="0,-9 4.5,8 0,5 -4.5,8" fill="${fill}" stroke="#333" stroke-width="0.7"/></g></svg>`;
        const icon = L.divIcon({
          className: "dw-marine-icon",
          html: svg,
          iconSize: [14, 20],
          iconAnchor: [7, 10]
        });
        const note = v2.stale ? "Not updated since " + new Date(v2.at).toLocaleTimeString() : "";
        const stale = note ? esc`<br><i>${note}</i>` : "";
        const m = L.marker([v2.lat, v2.lon], {
          icon,
          pane: "dwMarinePane",
          interactive: true,
          opacity: v2.stale ? STALE_OPACITY : 1
        }).bindTooltip(
          esc`<b>${v2.name}</b><br>MMSI: ${v2.mmsi}<br>Speed: ${v2.spdKts} kts Hdg: ${Math.round(v2.hdg)}°` + stale,
          { className: "dw-marine-tip", sticky: true }
        );
        m._dwData = { name: note ? `${v2.name}: ${note}` : v2.name };
        if (note) m._dwData.color = STALE_COLOR_3D;
        m.addTo(group);
      }
      function renderCluster(group, map, lat, lon, vessels) {
        const count = vessels.length;
        const size = count < 6 ? 22 : count < 21 ? 28 : 36;
        const fontPx = Math.round(size * 0.42);
        const fill = count < 6 ? "#5b9bd5" : count < 21 ? "#2e6a98" : "#1c4870";
        const icon = L.divIcon({
          className: "dw-marine-cluster",
          html: `<div style="background:${fill};color:#fff;width:${size}px;height:${size}px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:bold ${fontPx}px/1 sans-serif;border:2px solid rgba(255,255,255,0.85);box-shadow:0 0 4px rgba(0,0,0,.5);">${count}</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2]
        });
        const sample3 = vessels.slice(0, 5).map((v2) => _escHtml(v2.name)).join("<br>");
        const more = vessels.length > 5 ? `<br><i>+${vessels.length - 5} more</i>` : "";
        const staleCount = vessels.filter((v2) => v2.stale).length;
        const stale = staleCount ? `<br><i>${staleCount} not updated</i>` : "";
        const m = L.marker([lat, lon], {
          icon,
          pane: "dwMarinePane",
          interactive: true,
          opacity: staleCount === count ? STALE_OPACITY : 1
        }).bindTooltip(
          `<b>${count} vessels</b><br><span class="dw-cad-sub">${sample3}${more}${stale}</span>`,
          { className: "dw-marine-tip", sticky: true }
        ).on("click", () => {
          const zoom = Math.min(map.getZoom() + 2, map.getMaxZoom());
          const noMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          if (noMotion) map.setView([lat, lon], zoom, { animate: false });
          else map.flyTo([lat, lon], zoom, { duration: 0.5 });
        });
        m._dwData = { name: `${count} vessels` + (staleCount ? `, ${staleCount} not updated` : "") };
        if (staleCount === count) m._dwData.color = STALE_COLOR_3D;
        m.addTo(group);
      }
      function renderRows(group, map, records) {
        group.clearLayers();
        const pick = (obj, ...keys) => {
          for (const k of keys) {
            const v2 = obj[k];
            if (v2 !== void 0 && v2 !== null && v2 !== "") return v2;
          }
          return "";
        };
        const vessels = [];
        const centerLng = map.getCenter().lng;
        for (const { row: v2, at, stale } of records) {
          const lat = parseFloat(pick(v2, "LAT", "lat"));
          const lng = parseFloat(pick(v2, "LON", "lon"));
          if (!isFinite(lat) || !isFinite(lng)) continue;
          const lon = lng + 360 * Math.round((centerLng - lng) / 360);
          const name = String(pick(v2, "SHIPNAME", "shipname", "NAME", "name", "MMSI") || "").trim() || "Unknown";
          const mmsi = pick(v2, "MMSI", "mmsi") || "";
          const type = parseInt(pick(v2, "SHIPTYPE", "shiptype", "TYPE", "type") || "0") || 0;
          const hdg = parseFloat(pick(v2, "HEADING", "heading", "COURSE", "course") || "0") || 0;
          const rawSpd = parseFloat(pick(v2, "SPEED", "speed") || "0") || 0;
          const spdKts = rawSpd > 102 ? (rawSpd / 10).toFixed(1) : rawSpd.toFixed(1);
          vessels.push({ lat, lon, name, mmsi, type, hdg, spdKts, at, stale });
        }
        if (!vessels.length) return;
        const CELL_PX = 50;
        const zoom = map.getZoom();
        const cells = /* @__PURE__ */ new Map();
        for (const v2 of vessels) {
          const pt = map.project([v2.lat, v2.lon], zoom);
          const key = Math.floor(pt.x / CELL_PX) + "/" + Math.floor(pt.y / CELL_PX);
          let cell = cells.get(key);
          if (!cell) {
            cell = { vessels: [], sumLat: 0, sumLon: 0 };
            cells.set(key, cell);
          }
          cell.vessels.push(v2);
          cell.sumLat += v2.lat;
          cell.sumLon += v2.lon;
        }
        for (const cell of cells.values()) {
          if (cell.vessels.length === 1) {
            renderShip(group, cell.vessels[0]);
          } else {
            renderCluster(
              group,
              map,
              cell.sumLat / cell.vessels.length,
              cell.sumLon / cell.vessels.length,
              cell.vessels
            );
          }
        }
      }
      const MTLayer = pollingDataLayer({
        pane: "dwMarinePane",
        paneZIndex: 440,
        minZoom: 6,
        pollMs: 2e4,
        attribution: 'Vessels © <a href="https://www.marinetraffic.com" target="_blank" rel="noreferrer">MarineTraffic</a>',
        fetch: (map, group, _layer, isCurrent, done) => {
          let tileZ = Math.min(Math.floor(map.getZoom()), 8);
          const b = map.getBounds();
          const center = map.getCenter();
          const west = b.getWest(), east = b.getEast() < west ? b.getEast() + 360 : b.getEast();
          let nw, se, columns;
          for (; ; tileZ--) {
            nw = latLonToTile(b.getNorth(), west, tileZ);
            se = latLonToTile(b.getSouth(), east, tileZ);
            columns = Math.min(2 ** tileZ, se.x - nw.x + 1);
            if (columns * (se.y - nw.y + 1) <= MAX_TILES2 || tileZ <= 0) break;
          }
          const apiZ = tileZ + 1;
          const tiles = [];
          for (let y = nw.y; y <= se.y; y++) {
            for (let i = 0; i < columns; i++) {
              tiles.push({ x: wrapX(nw.x + i, 2 ** tileZ), y });
            }
          }
          if (!tiles.length) {
            done();
            return;
          }
          const vessels = /* @__PURE__ */ new Map();
          const failed = /* @__PURE__ */ new Set();
          let remaining = tiles.length;
          const referer = `https://www.marinetraffic.com/en/ais/home/centerx:${center.lng.toFixed(1)}/centery:${center.lat.toFixed(1)}/zoom:${tileZ}`;
          const tileDone = () => {
            if (--remaining) return;
            done();
            if (!isCurrent()) return;
            if (failed.size && group._dwMarine) {
              keepFailedTileShips(vessels, group._dwMarine, failed, tileZ);
            }
            group._dwMarine = vessels;
            renderRows(group, map, vessels.values());
          };
          for (const { x, y } of tiles) {
            const url = `${MT_BASE}/z:${apiZ}/X:${x}/Y:${y}/station:0`;
            gmJsonGet(url, {
              headers: {
                "Accept": "*/*",
                "X-Requested-With": "XMLHttpRequest",
                "Referer": referer
              }
            }, (err, parsed) => {
              const rows = err ? null : tileRows(parsed);
              if (!rows) failed.add(x + "/" + y);
              const at = Date.now();
              for (const row of rows || []) {
                const key = shipKey(row);
                if (!vessels.has(key)) vessels.set(key, { row, at, stale: false });
              }
              tileDone();
            });
          }
        }
      });
      return new MTLayer();
    }
  };

  // src/providers/heatmaps.js
  var StravaHeatmapLayerProvider = class extends LayerProvider {
    create() {
      const layer = L.tileLayer(CFG.STRAVA_HEATMAP_TILE, {
        tileSize: 256,
        maxNativeZoom: CFG.STRAVA_HEATMAP_MAX_NATIVE_Z,
        maxZoom: 25,
        opacity: 0.8,
        crossOrigin: false,
        attribution: "© Strava"
      });
      dwRegisterMbLayer(layer, (z, x, y) => dwMbGmFetchAB(
        CFG.STRAVA_HEATMAP_TILE.replace("{z}", z).replace("{x}", x).replace("{y}", y)
      ));
      return layer;
    }
  };
  var GarminHeatmapLayerProvider = class extends LayerProvider {
    create() {
      const ACTIVITIES = [
        "RUNNING",
        "HIKING",
        "TRAIL_RUNNING",
        "ROAD_CYCLING",
        "MOUNTAIN_BIKING"
      ];
      const garminMiss = /* @__PURE__ */ new Set();
      const GARMIN_MISS_MAX = 4096;
      const garminMissKey = (a, z, x, y) => a + "/" + z + "/" + x + "/" + y;
      const garminNoteMiss = (key) => {
        if (garminMiss.size < GARMIN_MISS_MAX) garminMiss.add(key);
      };
      const GarminHeatGrid = L.GridLayer.extend({
        createTile(coords, done) {
          const canvas = document.createElement("canvas");
          canvas.width = 256;
          canvas.height = 256;
          const ctx = canvas.getContext("2d");
          let remaining = ACTIVITIES.length;
          let failed = 0;
          canvas._dwHandles = [];
          const finish = () => {
            remaining--;
            if (remaining === 0) {
              canvas._dwHandles = null;
              if (failed === ACTIVITIES.length) {
                done(new Error("All Garmin activity tiles failed"), canvas);
              } else {
                done(null, canvas);
              }
            }
          };
          for (const activity of ACTIVITIES) {
            const missKey = garminMissKey(activity, coords.z, coords.x, coords.y);
            if (garminMiss.has(missKey)) {
              failed++;
              queueMicrotask(finish);
              continue;
            }
            const url = "https://connecttile.garmin.com/" + activity + "/" + coords.z + "/" + coords.x + "/" + coords.y + ".png";
            canvas._dwHandles.push(
              gmGet(url, { responseType: "arraybuffer" }, (err, r) => {
                if (err || r?.status !== 200) {
                  if (r?.status === 404) garminNoteMiss(missKey);
                  failed++;
                  finish();
                  return;
                }
                const blob = new Blob([r.response], { type: "image/png" });
                const objUrl = URL.createObjectURL(blob);
                const img = new Image();
                img.onload = () => {
                  ctx.globalCompositeOperation = "lighter";
                  ctx.drawImage(img, 0, 0);
                  URL.revokeObjectURL(objUrl);
                  finish();
                };
                img.onerror = () => {
                  URL.revokeObjectURL(objUrl);
                  failed++;
                  finish();
                };
                img.src = objUrl;
              })
            );
          }
          return canvas;
        }
      });
      const layer = new GarminHeatGrid({
        tileSize: 256,
        minZoom: 4,
        maxNativeZoom: 17,
        maxZoom: 25,
        opacity: 0.8,
        attribution: "© Garmin"
      });
      wireTileAbort(layer);
      dwRegisterMbLayer(layer, async (z, x, y) => {
        const urls = ACTIVITIES.map((a) => "https://connecttile.garmin.com/" + a + "/" + z + "/" + x + "/" + y + ".png");
        const blobs = await Promise.all(urls.map((u) => dwMbGmFetchAB(u).then((ab) => new Blob([ab], { type: "image/png" })).catch(() => null)));
        const bitmaps = await Promise.all(blobs.map((b) => b ? createImageBitmap(b).catch(() => null) : null));
        const alive = bitmaps.filter(Boolean);
        if (!alive.length) throw new Error("All Garmin activity tiles failed");
        const canvas = new OffscreenCanvas(256, 256);
        const ctx = canvas.getContext("2d");
        ctx.globalCompositeOperation = "lighter";
        for (const bm of alive) ctx.drawImage(bm, 0, 0);
        const out = await canvas.convertToBlob({ type: "image/png" });
        return await out.arrayBuffer();
      });
      return layer;
    }
  };

  // src/utils/lightpoll-token.js
  var PUBLIC_CLIENT_HASH = "971c8ccc11150435bc555a975751b909";
  function lightPollutionToken(now = Date.now()) {
    return btoa(`${Math.floor(now / 1e3)}.${PUBLIC_CLIENT_HASH}`);
  }

  // src/providers/light-pollution.js
  var LightPollutionLayerProvider = class extends LayerProvider {
    create() {
      const TILE_PX = 256;
      const wmsParams = "?REQUEST=GetMap&SERVICE=WMS&VERSION=1.3.0&FORMAT=image%2Fpng&STYLES=" + encodeURIComponent(CFG.LIGHTPOL_WMS_STYLE) + "&TRANSPARENT=TRUE&LAYERS=" + encodeURIComponent(CFG.LIGHTPOL_WMS_LAYER) + "&TILED=true&SRS=EPSG%3A3857&CRS=EPSG%3A3857&WIDTH=" + TILE_PX + "&HEIGHT=" + TILE_PX;
      const LightPolWmsLayer = L.TileLayer.extend({
        getTileUrl(coords) {
          const bb = tileToBBox3857(coords.z, coords.x, coords.y);
          return CFG.LIGHTPOL_WMS_BASE + wmsParams + "&BBOX=" + bb.west + "," + bb.south + "," + bb.east + "," + bb.north + "&token=" + encodeURIComponent(lightPollutionToken());
        }
      });
      const layer = new LightPolWmsLayer("", {
        tileSize: TILE_PX,
        minZoom: 0,
        maxNativeZoom: 12,
        maxZoom: 25,
        opacity: 0.65,
        attribution: 'Light pollution © <a href="https://www.lightpollutionmap.info/" target="_blank" rel="noreferrer">lightpollutionmap.info</a>'
      });
      Object.defineProperty(layer, "_dwMb3DUrl", {
        get: () => CFG.LIGHTPOL_WMS_BASE + wmsParams + "&BBOX={bbox-epsg-3857}&token=" + encodeURIComponent(lightPollutionToken())
      });
      layer._dwMb3DReloadOn = ["lightpolltokenrefresh"];
      let refreshTimer;
      layer.on("add", () => {
        clearInterval(refreshTimer);
        refreshTimer = setInterval(() => layer.fire("lightpolltokenrefresh"), 4 * 60 * 1e3);
      });
      layer.on("remove", () => {
        clearInterval(refreshTimer);
        refreshTimer = null;
      });
      return layer;
    }
  };

  // src/providers/qld-cadastre.js
  function _cadVal(v2) {
    if (v2 === null || v2 === void 0) return "";
    const s = String(v2).trim();
    return s && s !== "Null" ? s : "";
  }
  function _formatCadastreTooltip(attrs, addressInfo, omitSalesLink) {
    const lotPlan = _cadVal(attrs["Lot/plan"]) || (_cadVal(attrs.Lot) && _cadVal(attrs.Plan) ? attrs.Lot + attrs.Plan : "");
    const lines = [];
    if (lotPlan) lines.push(esc`<b>${lotPlan}</b>`);
    const name = _cadVal(attrs.Name);
    const alias = _cadVal(attrs.Alias);
    if (name) lines.push(_escHtml(name));
    else if (alias) lines.push(_escHtml(alias));
    if (addressInfo && addressInfo.primary) {
      let addrLine = _escHtml(addressInfo.primary);
      if (addressInfo.extra) addrLine += esc` <span class="dw-cad-sub">${addressInfo.extra}</span>`;
      lines.push(addrLine);
    }
    const bits = [];
    const tenure = _cadVal(attrs.Tenure);
    if (tenure) bits.push(tenure);
    const parcelType = _cadVal(attrs["Parcel type"]);
    if (parcelType && parcelType.toLowerCase() !== "lot") bits.push(parcelType);
    const area = parseFloat(attrs["Lot area (m²)"]);
    if (isFinite(area) && area > 0) {
      bits.push(
        area >= 1e4 ? (area / 1e4).toFixed(2) + " ha" : Math.round(area) + " m²"
      );
    }
    if (bits.length) lines.push(bits.join(" · "));
    const locality = _cadVal(attrs.Locality);
    const lga = _cadVal(attrs["Local authority"]);
    if (locality) lines.push(_escHtml(locality));
    if (lga) lines.push(esc`<span class="dw-cad-sub">${lga}</span>`);
    const links = [];
    const smis = _cadVal(attrs["SmartMap link"]);
    if (smis && /^https?:\/\//i.test(smis) && !/["'<>]/.test(smis)) {
      links.push(
        `<a class="dw-cad-link" href="${_escHtml(smis)}" target="_blank" rel="noreferrer">SmartMap ↗</a>`
      );
    }
    if (!omitSalesLink && addressInfo && isFinite(addressInfo.lat) && isFinite(addressInfo.lon) && addressInfo.streetName && addressInfo.streetNumber) {
      links.push(
        `<a class="dw-cad-link dw-cad-sales-link" href="#" data-lat="${addressInfo.lat}" data-lon="${addressInfo.lon}" data-lotplan="${(_cadVal(attrs["Lot/plan"]) || "").replace(/"/g, "&quot;")}">Sales ↗</a>`
      );
    }
    if (links.length) lines.push(links.join(" &nbsp; "));
    return lines.join("<br>") || "Parcel";
  }
  var _dwSalesHookInstalled = false;
  var _dwSalesMap = null;
  var _dwSalesGen = 0;
  function _renderSalesContent(result) {
    if (!result || !result.property) {
      const fallback = result && result.fallbackUrl ? `<div class="dw-sales-row"><a href="${_escHtml(result.fallbackUrl)}" target="_blank" rel="noreferrer">Open OnTheHouse search ↗</a></div>` : "";
      return `<div class="dw-sales-pop">
			<div class="dw-sales-err">${_escHtml(result && result.error || "No sales data.")}</div>
			${fallback}
		</div>`;
    }
    const p = result.property;
    const addr = p.address || {};
    const sale = p.lastSale || {};
    const guess = p.guesstimate || null;
    const headerAddr = addr.shortAddress || addr.formattedAddress || "";
    const stats = [];
    if (p.beds != null) stats.push(`<b>${p.beds}</b> bd`);
    if (p.baths != null) stats.push(`<b>${p.baths}</b> ba`);
    if (p.carSpaces != null) stats.push(`<b>${p.carSpaces}</b> car`);
    if (p.landSize) stats.push(`${p.landSize} m²`);
    if (p.yearBuilt) stats.push(`built ${p.yearBuilt}`);
    const statsLine = stats.length ? `<div class="dw-sales-stats">${stats.join(" · ")}${p.type ? ` <span class="dw-sales-sub">${_escHtml(p.type)}</span>` : ""}</div>` : "";
    let saleBlock = "";
    if (sale.salePrice || sale.eventDate) {
      const price = sale.salePrice ? _fmtPrice(sale.salePrice) : "";
      const when = _fmtDate(sale.eventDate);
      const ag = sale.sellingAgency && sale.sellingAgency.name;
      saleBlock = `<div class="dw-sales-row"><span class="dw-sales-k">Last sale</span>
			<span class="dw-sales-v"><b>${_escHtml(price || "—")}</b> · ${_escHtml(when || "?")}
			${ag ? `<span class="dw-sales-sub">${_escHtml(ag)}</span>` : ""}</span></div>`;
    }
    let avmBlock = "";
    if (guess && guess.price) {
      const lo = guess.fromPrice ? _fmtPrice(guess.fromPrice) : "";
      const hi = guess.toPrice ? _fmtPrice(guess.toPrice) : "";
      const range = lo && hi ? ` <span class="dw-sales-sub">(${lo}–${hi})</span>` : "";
      avmBlock = `<div class="dw-sales-row"><span class="dw-sales-k">Estimate</span>
			<span class="dw-sales-v"><b>${_escHtml(_fmtPrice(guess.price))}</b>${range}</span></div>`;
    }
    let eventsBlock = "";
    const events = Array.isArray(p.events) ? p.events.filter((e) => e && e.type === "SoldEvent") : [];
    if (events.length > 1) {
      const rows = events.slice(0, 6).map((e) => {
        const px = e.salePrice ? _fmtPrice(e.salePrice) : "—";
        const dt = _fmtDate(e.eventDate);
        const ag = e.agencyName || "";
        return `<li><b>${_escHtml(px)}</b> <span class="dw-sales-sub">${_escHtml(dt)}${ag ? " · " + _escHtml(ag) : ""}</span></li>`;
      }).join("");
      eventsBlock = `<div class="dw-sales-row"><span class="dw-sales-k">History</span>
			<ul class="dw-sales-events">${rows}</ul></div>`;
    }
    const lotplan = p.legalAttributes && p.legalAttributes["Lot/Plan"] || "";
    const lotBlock = lotplan ? `<div class="dw-sales-row"><span class="dw-sales-k">Lot/Plan</span><span class="dw-sales-v">${_escHtml(lotplan)}</span></div>` : "";
    const sourceLink = result.sourceUrl ? `<a class="dw-sales-source" href="${_escHtml(result.sourceUrl)}" target="_blank" rel="noreferrer">Open on OnTheHouse ↗</a>` : "";
    return `<div class="dw-sales-pop">
		<div class="dw-sales-hd">${_escHtml(headerAddr)}</div>
		${statsLine}
		${saleBlock}
		${avmBlock}
		${eventsBlock}
		${lotBlock}
		${sourceLink}
	</div>`;
  }
  function _openSalesPopup(latlng, addrInfo, lotplan) {
    if (!_dwSalesMap) return;
    const map = _dwSalesMap;
    const popup = L.popup({
      minWidth: 280,
      maxWidth: 360,
      autoPan: true,
      autoClose: true,
      closeOnClick: false,
      className: "dw-sales-pop-wrap"
    }).setLatLng(latlng).setContent(`<div class="dw-sales-pop"><div class="dw-sales-loading">Loading OnTheHouse data…</div></div>`).openOn(map);
    const gen = ++_dwSalesGen;
    const finish = (result) => {
      if (gen !== _dwSalesGen) return;
      if (!popup.isOpen()) return;
      popup.setContent(_renderSalesContent(result));
    };
    if (!lotplan) {
      fetchOthSales(addrInfo, finish);
      return;
    }
    cachedFetch(
      "oth_sales_" + lotplan,
      _CACHE_TTL.OTH_PROPERTY,
      (done) => fetchOthSales(addrInfo, (result) => {
        const persistable = result && (result.ok === true || result.ok === false && !/rate-limit|status \d{3}/.test(result.error || ""));
        done(null, persistable ? result : null);
        if (!persistable) finish(result);
      }),
      (err, cached) => {
        if (cached) finish(cached);
      }
    );
  }
  function _onSalesLinkClick(e) {
    const a = e.target && e.target.closest && e.target.closest(".dw-cad-sales-link");
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    const lat = parseFloat(a.dataset.lat);
    const lon = parseFloat(a.dataset.lon);
    const lotplan = a.dataset.lotplan || "";
    if (!isFinite(lat) || !isFinite(lon)) return;
    const cached = getCachedCadastreAddress(lotplan);
    if (cached) {
      _openSalesPopup(L.latLng(lat, lon), cached, lotplan);
      return;
    }
    fetchCadastreAddress(lotplan, (info) => {
      if (!info) return;
      _openSalesPopup(L.latLng(lat, lon), info, lotplan);
    });
  }
  function _ensureSalesHook(map) {
    _dwSalesMap = map;
    if (_dwSalesHookInstalled) return;
    _dwSalesHookInstalled = true;
    document.addEventListener("click", _onSalesLinkClick, true);
  }
  function _formatAddressLine(rec) {
    if (!rec) return "";
    const unit = (rec.unit_number || "").trim();
    const unitType = (rec.unit_type || "").trim();
    const street = (rec.street_full || "").trim();
    const propName = (rec.property_name || "").trim();
    const parts = [];
    if (unit) parts.push(unitType ? `${unitType} ${unit}` : unit);
    if (street) parts.push(street);
    let line = parts.join(" / ");
    if (!line && propName) line = propName;
    else if (propName && !line.toLowerCase().includes(propName.toLowerCase()))
      line = line ? `${line} (${propName})` : propName;
    return line;
  }
  function fetchCadastreAddress(lotplan, cb) {
    if (!lotplan) {
      cb(null);
      return;
    }
    cachedFetch(
      "cad_addr_" + lotplan,
      _CACHE_TTL.CAD_ADDRESS,
      (done) => {
        const url = `${CFG.QLD_CADASTRE_SERVICE}/0/query?where=${encodeURIComponent(`lotplan='${lotplan.replace(/'/g, "''")}'`)}&outFields=street_full,unit_number,unit_type,property_name,street_number,street_name,street_type,locality,latitude,longitude&returnGeometry=false&f=json`;
        gmJsonGet(url, (err, data) => {
          if (err) {
            done(null, null);
            return;
          }
          const feats = (data.features || []).map((f) => f.attributes || {});
          const primaryRec = feats.find((a) => (a.street_full || "").trim()) || feats[0];
          const primary = _formatAddressLine(primaryRec);
          if (!primary) {
            done(null, null);
            return;
          }
          const extraCount = Math.max(0, feats.length - 1);
          const mkAddr = (a) => ({
            streetNumber: (a.street_number || "").trim(),
            streetName: (a.street_name || "").trim(),
            streetType: (a.street_type || "").trim(),
            locality: (a.locality || "").trim()
          });
          const seenAddr = /* @__PURE__ */ new Set();
          const addresses = [];
          for (const rec of [primaryRec, ...feats.filter((a) => a !== primaryRec)]) {
            const addr = mkAddr(rec);
            if (!addr.streetNumber && !addr.streetName) continue;
            const key = `${addr.streetNumber}|${addr.streetName}|${addr.streetType}`.toUpperCase();
            if (seenAddr.has(key)) continue;
            seenAddr.add(key);
            addresses.push(addr);
          }
          done(null, {
            primary,
            extra: extraCount ? `+${extraCount} more` : "",
            state: "QLD",
            // Structured bits the OnTheHouse lookup needs. Lat/lon
            // also anchors the sales popup at the parcel point.
            lat: parseFloat(primaryRec.latitude),
            lon: parseFloat(primaryRec.longitude),
            streetNumber: (primaryRec.street_number || "").trim(),
            streetName: (primaryRec.street_name || "").trim(),
            streetType: (primaryRec.street_type || "").trim(),
            locality: (primaryRec.locality || "").trim(),
            addresses
          });
        });
      },
      (err, info) => cb(err ? null : info)
    );
  }
  function getCachedCadastreAddress(lotplan) {
    if (!lotplan) return null;
    try {
      const raw = GM_getValue("dw_cache_cad_addr_" + lotplan, null);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.e !== 0 && parsed.e <= Date.now()) return null;
      return parsed.v || null;
    } catch (_) {
      return null;
    }
  }
  function _slugify(s) {
    return String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  var _OTH_STREET_TYPE = {
    STREET: "st",
    ROAD: "rd",
    AVENUE: "ave",
    DRIVE: "dr",
    LANE: "la",
    CRESCENT: "cres",
    PLACE: "pl",
    TERRACE: "tce",
    COURT: "ct",
    BOULEVARD: "bvd",
    BOULEVARDE: "bvd",
    CIRCUIT: "cct",
    HIGHWAY: "hwy",
    PARADE: "pde",
    CLOSE: "cl",
    WAY: "way",
    ESPLANADE: "esp",
    QUAY: "qy",
    CIRCLE: "cir",
    LINK: "lnk",
    MEWS: "mews",
    SQUARE: "sq",
    WALK: "wlk",
    ARCADE: "arc",
    ALLEY: "al",
    ROW: "row",
    VIEW: "vw",
    RIDGE: "rdge",
    RISE: "ri",
    BEND: "bend",
    LOOP: "loop",
    TRACK: "trk",
    TRAIL: "trl"
  };
  function _othStreetTypeSlug(type) {
    const up = String(type || "").trim().toUpperCase();
    return _OTH_STREET_TYPE[up] || _slugify(type);
  }
  function _othCanonicalUrlFromLocation(loc, state) {
    const st = String(state || loc.state || "qld").toLowerCase();
    const suburbSlug = _slugify(loc.suburb);
    const streetSlug = _slugify(
      `${loc.streetNumber} ${loc.streetName} ${_othStreetTypeSlug(loc.streetType)}`
    );
    const tail = `${streetSlug}-${suburbSlug}-${st}-${loc.postCode}`;
    return `${CFG.OTH_BASE}/property/${st}/${suburbSlug}-${loc.postCode}/${tail}-${loc.propertyId}`;
  }
  function fetchOthLocations(query, cb) {
    cachedFetch(
      "oth_loc_" + query.toLowerCase().replace(/\s+/g, "_"),
      _CACHE_TTL.OTH_LOCATIONS,
      (done) => {
        const url = `${CFG.OTH_BASE}/odin/api/locations?query=` + encodeURIComponent(query);
        gmJsonGet(url, (err, data, raw) => {
          if (err) {
            done(null, { error: err.message, status: raw && raw.status });
            return;
          }
          done(null, { content: Array.isArray(data.content) ? data.content : [] });
        });
      },
      (_err, result) => cb(result || { error: "cache miss" })
    );
  }
  function _othResolveMatch(addr, state, cb) {
    const qParts = [];
    if (addr.streetNumber) qParts.push(addr.streetNumber);
    if (addr.streetName) qParts.push(addr.streetName);
    if (addr.streetType) qParts.push(addr.streetType);
    if (addr.locality) qParts.push(addr.locality);
    qParts.push(state || "QLD");
    const query = qParts.join(" ").trim();
    fetchOthLocations(query, (locResult) => {
      if (locResult && locResult.error) {
        cb({ error: locResult.error, status: locResult.status });
        return;
      }
      const candidates = (locResult.content || []).filter(
        (p) => p && /^\d+$/.test(String(p.propertyId || ""))
      );
      const wantNum = String(addr.streetNumber || "").toUpperCase();
      const wantName = String(addr.streetName || "").toUpperCase();
      const match = candidates.find(
        (p) => String(p.streetNumber || "").toUpperCase() === wantNum && String(p.streetName || "").toUpperCase() === wantName
      ) || candidates.find(
        (p) => String(p.streetNumber || "").toUpperCase() === wantNum
      ) || null;
      cb({ match, fallback: candidates[0] || null });
    });
  }
  function fetchOthSales(addrInfo, cb) {
    const addresses = Array.isArray(addrInfo.addresses) && addrInfo.addresses.length ? addrInfo.addresses : [{
      streetNumber: addrInfo.streetNumber,
      streetName: addrInfo.streetName,
      streetType: addrInfo.streetType,
      locality: addrInfo.locality
    }];
    const state = String(addrInfo.state || "QLD").toUpperCase();
    const withNumber = addresses.filter(
      (a) => a && String(a.streetNumber || "").trim()
    );
    if (!withNumber.length) {
      cb({
        ok: false,
        error: "This parcel has no street number in the cadastre — OnTheHouse can't look it up."
      });
      return;
    }
    let idx = 0;
    let fallback = null;
    const tryNext = () => {
      if (idx >= withNumber.length) {
        if (fallback) {
          proceed(fallback);
          return;
        }
        cb({
          ok: false,
          error: "OnTheHouse doesn't have a record for this address."
        });
        return;
      }
      _othResolveMatch(withNumber[idx++], state, (res) => {
        if (res.error) {
          cb({
            ok: false,
            error: res.status === 429 ? "OnTheHouse is rate-limiting us — try again in a minute." : `Couldn't reach OnTheHouse (${res.error}).`
          });
          return;
        }
        if (res.match) {
          proceed(res.match);
          return;
        }
        if (!fallback && res.fallback) fallback = res.fallback;
        tryNext();
      });
    };
    function proceed(match) {
      const pid = match.propertyId;
      const sourceUrl = _othCanonicalUrlFromLocation(match, state);
      let coreRes = null, eventsRes = null, done = false;
      const finish = () => {
        if (done) return;
        if (coreRes === null || eventsRes === null) return;
        done = true;
        if (coreRes.error) {
          cb({
            ok: false,
            error: "Couldn't fetch OnTheHouse property data.",
            fallbackUrl: sourceUrl
          });
          return;
        }
        const property = Object.assign({}, coreRes.data, {
          events: eventsRes.data && eventsRes.data.content || []
        });
        cb({ ok: true, property, sourceUrl });
      };
      cachedFetch(
        "oth_prop_" + pid,
        _CACHE_TTL.OTH_PROPERTY,
        (d) => gmJsonGet(
          `${CFG.OTH_BASE}/odin/api/properties/${pid}`,
          (err, data) => d(err, err ? void 0 : { data })
        ),
        (e, r) => {
          coreRes = r || { error: e ? e.message : "cache miss" };
          finish();
        }
      );
      cachedFetch(
        "oth_evt_" + pid,
        _CACHE_TTL.OTH_EVENTS,
        (d) => gmJsonGet(
          `${CFG.OTH_BASE}/odin/api/properties/${pid}/events`,
          (err, data) => d(err, err ? void 0 : { data })
        ),
        (e, r) => {
          eventsRes = r || { error: e ? e.message : "cache miss" };
          finish();
        }
      );
    }
    tryNext();
  }

  // src/providers/cadastre-au.js
  var SVC = {
    NSW_PARCEL: "https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Cadastre/MapServer",
    NSW_ADDR: "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Land_Parcel_Property_Theme/FeatureServer/12",
    VIC: "https://plan-gis.mapshare.vic.gov.au/arcgis/rest/services/Planning/VicPlan_PropertyAndParcel/MapServer",
    SA: "https://lsa4.geohub.sa.gov.au/server/rest/services/LSA/LocationSAViewerV34/MapServer",
    TAS: "https://services.thelist.tas.gov.au/arcgis/rest/services/Public/CadastreParcels/MapServer",
    ACT: "https://services1.arcgis.com/E5n4f1VY84i0xSjy/arcgis/rest/services/ACTGOV_BLOCKS/FeatureServer/0",
    WA_SLIP: "https://public-services.slip.wa.gov.au/public/rest/services/SLIP_Public_Services/Property_and_Planning/MapServer"
  };
  var NAT_LAYER = CFG.NATIONAL_CADASTRE_SERVICE + "/" + CFG.NATIONAL_CADASTRE_LAYER;
  function _titleCase(s) {
    const v2 = _cadVal(s);
    return v2 ? v2.toLowerCase().replace(/\b([a-z])/g, (_, c) => c.toUpperCase()) : "";
  }
  function _num(v2) {
    const n = parseFloat(v2);
    return isFinite(n) ? n : NaN;
  }
  var _ST_TYPES = /* @__PURE__ */ new Set([
    "STREET",
    "ST",
    "ROAD",
    "RD",
    "AVENUE",
    "AVE",
    "AV",
    "DRIVE",
    "DR",
    "DRV",
    "LANE",
    "LA",
    "LN",
    "CRESCENT",
    "CRES",
    "CR",
    "PLACE",
    "PL",
    "TERRACE",
    "TCE",
    "COURT",
    "CT",
    "CRT",
    "BOULEVARD",
    "BOULEVARDE",
    "BVD",
    "BLVD",
    "CIRCUIT",
    "CCT",
    "HIGHWAY",
    "HWY",
    "PARADE",
    "PDE",
    "CLOSE",
    "CL",
    "WAY",
    "ESPLANADE",
    "ESP",
    "QUAY",
    "QY",
    "CIRCLE",
    "CIR",
    "CIRCUS",
    "LINK",
    "LNK",
    "MEWS",
    "SQUARE",
    "SQ",
    "WALK",
    "WLK",
    "ARCADE",
    "ARC",
    "ALLEY",
    "ROW",
    "VIEW",
    "VW",
    "RIDGE",
    "RDGE",
    "RISE",
    "BEND",
    "LOOP",
    "TRACK",
    "TRK",
    "TRAIL",
    "TRL",
    "GROVE",
    "GR",
    "GRV",
    "GARDENS",
    "GDNS",
    "PARKWAY",
    "PKWY",
    "PROMENADE",
    "PROM",
    "CROSS",
    "GATE",
    "GLEN",
    "GREEN",
    "GRANGE",
    "HEIGHTS",
    "HTS",
    "PARK",
    "PLAZA",
    "POCKET",
    "RESERVE"
  ]);
  function _parseAuStreetAddress(full, knownLocality) {
    let s = String(full || "").toUpperCase().replace(/,/g, " ").trim();
    if (!s) return null;
    s = s.replace(/\s+(NSW|QLD|VIC|SA|WA|TAS|NT|ACT)\b/g, " ").replace(/\s+\d{4}\b/g, " ").replace(/\s+/g, " ").trim();
    const tokens = s.split(" ").filter(Boolean);
    if (!tokens.length) return null;
    let num = tokens.shift();
    if (num.includes("/")) num = num.split("/").pop();
    if (!/^\d+[A-Z]?$/.test(num)) return null;
    let typeIdx = -1;
    for (let i = 0; i < tokens.length; i++) {
      if (_ST_TYPES.has(tokens[i])) {
        typeIdx = i;
        break;
      }
    }
    const known = _cadVal(knownLocality).toUpperCase();
    let streetName, streetType, locality;
    if (typeIdx >= 0) {
      streetName = tokens.slice(0, typeIdx).join(" ");
      streetType = tokens[typeIdx];
      locality = known || tokens.slice(typeIdx + 1).join(" ");
    } else {
      streetName = tokens.join(" ");
      streetType = "";
      locality = known;
    }
    if (!streetName) return null;
    return { streetNumber: num, streetName, streetType, locality };
  }
  function _mkAttrs(o) {
    const a = {};
    const lotplan = _cadVal(o.lotplan);
    if (lotplan) a["Lot/plan"] = lotplan;
    const name = _cadVal(o.name);
    if (name) a.Name = name;
    const tenure = _cadVal(o.tenure);
    if (tenure) a.Tenure = tenure;
    const parcelType = _cadVal(o.parcelType);
    if (parcelType) a["Parcel type"] = parcelType;
    if (isFinite(o.areaM2) && o.areaM2 > 0) a["Lot area (m²)"] = o.areaM2;
    const locality = _cadVal(o.locality);
    if (locality) a.Locality = locality;
    const lga = _cadVal(o.lga);
    if (lga) a["Local authority"] = lga;
    return a;
  }
  function _mkAddressInfo(parsed, latlng, state, primary) {
    return {
      primary: _cadVal(primary) || [parsed.streetNumber, _titleCase(parsed.streetName), _titleCase(parsed.streetType)].filter(Boolean).join(" "),
      extra: "",
      state,
      lat: latlng.lat,
      lon: latlng.lng,
      streetNumber: parsed.streetNumber || "",
      streetName: parsed.streetName || "",
      streetType: parsed.streetType || "",
      locality: parsed.locality || ""
    };
  }
  var _BBOX = {
    ACT: [148.75, -35.95, 149.42, -35.1],
    TAS: [143.75, -43.75, 148.55, -39.15],
    NT: [128.95, -26.01, 138.05, -10.9],
    WA: [112.9, -35.2, 129.01, -13.5],
    SA: [128.95, -38.1, 141.03, -25.95],
    QLD: [137.95, -29.2, 153.6, -9.1],
    VIC: [140.95, -39.25, 150.05, -33.95],
    NSW: [140.95, -37.55, 153.7, -28.1]
  };
  var _ORDER = ["ACT", "TAS", "NT", "WA", "SA", "QLD", "VIC", "NSW"];
  function _pickJurisdiction(lat, lng) {
    for (const code of _ORDER) {
      const b = _BBOX[code];
      if (lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3]) return code;
    }
    return "";
  }
  var _NAT_OVL = { url: CFG.NATIONAL_CADASTRE_SERVICE, layers: "show:" + CFG.NATIONAL_CADASTRE_LAYER };
  var _OVL = {
    QLD: { url: CFG.QLD_CADASTRE_SERVICE, layers: "show:" + CFG.QLD_CADASTRE_LAYER_ID },
    NSW: { url: SVC.NSW_PARCEL, layers: "show:9" },
    VIC: { url: SVC.VIC, layers: "show:4" },
    SA: { url: SVC.SA, layers: "show:124" },
    TAS: { url: SVC.TAS, layers: "show:0" },
    WA: { url: SVC.WA_SLIP, layers: "show:2" },
    // geometry-only, renders from ~z6
    ACT: _NAT_OVL,
    // no free /export → national (z17)
    NT: _NAT_OVL
    // WMS-only → national (z17)
  };
  var AustraliaCadastreLayerProvider = class extends LayerProvider {
    create() {
      return _makeUnifiedCadastreLayer();
    }
  };
  function _makeUnifiedCadastreLayer() {
    const pane = "dwCadastrePane", paneZ = 385;
    const Layer = L.TileLayer.extend({
      onAdd(map) {
        if (!map.getPane(pane)) {
          map.createPane(pane);
          const el = map.getPane(pane);
          el.style.zIndex = String(paneZ);
          el.style.pointerEvents = "none";
        }
        L.TileLayer.prototype.onAdd.call(this, map);
        _ensureSalesHook(map);
      },
      getTileUrl(coords) {
        const bb = tileToBBox4326(coords.z, coords.x, coords.y);
        const cfg = _OVL[_pickJurisdiction(
          (bb.minLat + bb.maxLat) / 2,
          (bb.minLon + bb.maxLon) / 2
        )] || _NAT_OVL;
        return `${cfg.url}/export?bbox=${bb.minLon},${bb.minLat},${bb.maxLon},${bb.maxLat}&bboxSR=4326&imageSR=4326&layers=${cfg.layers}&size=256,256&format=png32&transparent=true&f=image`;
      }
    });
    return new Layer("", {
      opacity: 0.75,
      minZoom: CFG.CADASTRE_MIN_ZOOM,
      maxZoom: 25,
      maxNativeZoom: 21,
      tileSize: 256,
      pane,
      attribution: 'Cadastre &copy; State/Territory land agencies &amp; <a href="https://geoscape.com.au/legal/data-copyright-and-disclaimer/" target="_blank" rel="noreferrer">Geoscape Australia</a>'
    });
  }
  function _adaptQLD(map, latlng, state, cb) {
    arcgisIdentify(map, latlng, {
      baseUrl: CFG.QLD_CADASTRE_SERVICE,
      layers: "all:" + CFG.QLD_CADASTRE_IDENTIFY_LAYER,
      tolerance: 3
    }, (err, feat) => {
      if (err || !feat) {
        cb(null);
        return;
      }
      const attrs = feat.attributes || {};
      cb({ attrs, state: "QLD" });
      const lotplan = _cadVal(attrs["Lot/plan"]);
      if (!lotplan) return;
      fetchCadastreAddress(lotplan, (info) => {
        if (info) cb({ attrs, addressInfo: info, state: "QLD" });
      });
    });
  }
  function _adaptNSW(map, latlng, state, cb) {
    arcgisEnvelopeQuery(SVC.NSW_PARCEL + "/9", latlng, {
      outFields: "lotidstring,planlotarea,planlotareaunits"
    }, (err, a) => {
      if (err || !a) {
        cb(null);
        return;
      }
      const areaM2 = /meter/i.test(a.planlotareaunits || "") ? _num(a.planlotarea) : NaN;
      const attrs = _mkAttrs({ lotplan: a.lotidstring, areaM2 });
      cb({ attrs, state: "NSW" });
      arcgisEnvelopeQuery(SVC.NSW_ADDR, latlng, { outFields: "address,housenumber" }, (e2, ad) => {
        if (e2 || !ad || !ad.address) return;
        const parsed = _parseAuStreetAddress(ad.address);
        if (!parsed) return;
        cb({
          attrs: Object.assign(
            {},
            attrs,
            parsed.locality ? { Locality: _titleCase(parsed.locality) } : {}
          ),
          addressInfo: _mkAddressInfo(parsed, latlng, "NSW", ad.address),
          state: "NSW"
        });
      });
    });
  }
  function _adaptVIC(map, latlng, state, cb) {
    arcgisEnvelopeQuery(SVC.VIC + "/4", latlng, {
      outFields: "PARCEL_SPI,PARCEL_LOT_NUMBER,PARCEL_PLAN_NUMBER"
    }, (err, a) => {
      if (err || !a) {
        cb(null);
        return;
      }
      const attrs = _mkAttrs({ lotplan: _cadVal(a.PARCEL_SPI) });
      cb({ attrs, state: "VIC" });
      arcgisEnvelopeQuery(SVC.VIC + "/3", latlng, {
        outFields: "ADD_HOUSE_NUMBER_1,ADD_ROAD_NAME,ADD_ROAD_TYPE,ADD_LOCALITY_NAME,ADD_EZI_ADDRESS"
      }, (e2, p) => {
        if (e2 || !p) return;
        const parsed = {
          streetNumber: _cadVal(p.ADD_HOUSE_NUMBER_1),
          streetName: _cadVal(p.ADD_ROAD_NAME),
          streetType: _cadVal(p.ADD_ROAD_TYPE),
          locality: _cadVal(p.ADD_LOCALITY_NAME)
        };
        if (!parsed.streetNumber || !parsed.streetName) return;
        cb({
          attrs: Object.assign(
            {},
            attrs,
            parsed.locality ? { Locality: _titleCase(parsed.locality) } : {}
          ),
          addressInfo: _mkAddressInfo(parsed, latlng, "VIC", p.ADD_EZI_ADDRESS),
          state: "VIC"
        });
      });
    });
  }
  function _adaptSA(map, latlng, state, cb) {
    arcgisEnvelopeQuery(SVC.SA + "/124", latlng, {
      outFields: "planparcel,st_area(shape)"
    }, (err, a) => {
      if (err || !a) {
        cb(null);
        return;
      }
      const attrs = _mkAttrs({ lotplan: a.planparcel, areaM2: _num(a["st_area(shape)"]) });
      cb({ attrs, state: "SA" });
      arcgisEnvelopeQuery(SVC.SA + "/19", latlng, { outFields: "suburb,postcode" }, (e2, s) => {
        if (e2 || !s || !s.suburb) return;
        cb({ attrs: Object.assign({}, attrs, { Locality: _titleCase(s.suburb) }), state: "SA" });
      });
    });
  }
  function _adaptTAS(map, latlng, state, cb) {
    arcgisEnvelopeQuery(SVC.TAS + "/0", latlng, {
      outFields: "LPI,VOLUME,FOLIO,COMP_AREA,PROP_ADD"
    }, (err, a) => {
      if (err || !a) {
        cb(null);
        return;
      }
      const lotplan = _cadVal(a.LPI) || (_cadVal(a.VOLUME) ? `Vol ${_cadVal(a.VOLUME)}/${_cadVal(a.FOLIO)}` : "");
      const parsed = a.PROP_ADD ? _parseAuStreetAddress(a.PROP_ADD) : null;
      const attrs = _mkAttrs({
        lotplan,
        areaM2: _num(a.COMP_AREA),
        locality: parsed ? _titleCase(parsed.locality) : ""
      });
      cb({
        attrs,
        addressInfo: parsed ? _mkAddressInfo(parsed, latlng, "TAS", a.PROP_ADD) : void 0,
        state: "TAS"
      });
    });
  }
  function _adaptACT(map, latlng, state, cb) {
    arcgisEnvelopeQuery(SVC.ACT, latlng, {
      outFields: "BLOCK_NUMBER,SECTION_NUMBER,BLOCK_DERIVED_AREA,Shape__Area,ADDRESSES,DIVISION_NAME,TYPE"
    }, (err, a) => {
      if (err || !a) {
        cb(null);
        return;
      }
      const lotplan = a.BLOCK_NUMBER != null && a.SECTION_NUMBER != null ? `Block ${a.BLOCK_NUMBER} Section ${a.SECTION_NUMBER}` : "";
      const parsed = a.ADDRESSES ? _parseAuStreetAddress(a.ADDRESSES, _cadVal(a.DIVISION_NAME)) : null;
      const attrs = _mkAttrs({
        lotplan,
        areaM2: _num(a.BLOCK_DERIVED_AREA) || _num(a.Shape__Area),
        locality: _titleCase(a.DIVISION_NAME),
        parcelType: _titleCase(a.TYPE)
      });
      cb({
        attrs,
        addressInfo: parsed ? _mkAddressInfo(parsed, latlng, "ACT", a.ADDRESSES) : void 0,
        state: "ACT"
      });
    });
  }
  function _adaptNational(map, latlng, state, cb) {
    arcgisEnvelopeQuery(NAT_LAYER, latlng, {
      outFields: "STATE_ABBREVIATION,JURISDICTION_ID,LOCALITY_NAME,LGA_NAME,PARCEL_TYPE_NAME",
      halfDeg: 3e-5
    }, (err, a) => {
      if (err || !a) {
        cb(null);
        return;
      }
      const attrs = _mkAttrs({
        lotplan: String(a.JURISDICTION_ID || "").replace(/~.*$/, "").replace(/\s+/g, " ").trim(),
        locality: _titleCase(a.LOCALITY_NAME),
        lga: _titleCase(a.LGA_NAME),
        parcelType: _titleCase(a.PARCEL_TYPE_NAME)
      });
      cb({ attrs, state: _cadVal(a.STATE_ABBREVIATION) || state });
    });
  }
  var _ADAPTERS = {
    QLD: _adaptQLD,
    NSW: _adaptNSW,
    VIC: _adaptVIC,
    SA: _adaptSA,
    TAS: _adaptTAS,
    ACT: _adaptACT,
    WA: _adaptNational,
    NT: _adaptNational
  };
  function fetchCadastreParcel(map, latlng, cb) {
    const state = _pickJurisdiction(latlng.lat, latlng.lng);
    const adapter = _ADAPTERS[state] || _adaptNational;
    adapter(map, latlng, state, cb);
  }

  // src/utils/mvt.js
  function mvtDecode(buf) {
    const layers = [];
    const view = new Uint8Array(buf);
    let off = 0;
    while (off < view.length) {
      const tag = readVarint(view, off);
      off = tag.end;
      const fn = tag.v >>> 3, wt = tag.v & 7;
      if (fn === 3 && wt === 2) {
        const len = readVarint(view, off);
        off = len.end;
        layers.push(parseLayer(view.subarray(off, off + len.v)));
        off += len.v;
      } else {
        off = skipField(view, off, wt);
      }
    }
    return layers;
  }
  function readVarint(buf, off) {
    let result = 0, shift = 0, b;
    do {
      b = buf[off++];
      result |= (b & 127) << shift;
      shift += 7;
    } while (b & 128);
    return { v: result >>> 0, end: off };
  }
  function skipField(buf, off, wireType) {
    if (wireType === 0) {
      return readVarint(buf, off).end;
    } else if (wireType === 1) {
      return off + 8;
    } else if (wireType === 2) {
      const r = readVarint(buf, off);
      return r.end + r.v;
    } else if (wireType === 5) {
      return off + 4;
    }
    return off;
  }
  function parseLayer(buf) {
    const info = { name: "", extent: 4096, keys: [], values: [], features: [] };
    let off = 0;
    while (off < buf.length) {
      const tag = readVarint(buf, off);
      off = tag.end;
      const fn = tag.v >>> 3, wt = tag.v & 7;
      if (fn === 1 && wt === 2) {
        const r = readVarint(buf, off);
        off = r.end;
        info.name = utf8(buf, off, r.v);
        off += r.v;
      } else if (fn === 5 && wt === 0) {
        const r = readVarint(buf, off);
        off = r.end;
        info.extent = r.v;
      } else if (fn === 3 && wt === 2) {
        const r = readVarint(buf, off);
        off = r.end;
        info.keys.push(utf8(buf, off, r.v));
        off += r.v;
      } else if (fn === 4 && wt === 2) {
        const r = readVarint(buf, off);
        off = r.end;
        info.values.push(parseValue(buf.subarray(off, off + r.v)));
        off += r.v;
      } else if (fn === 2 && wt === 2) {
        const r = readVarint(buf, off);
        off = r.end;
        info.features.push(parseFeature(buf.subarray(off, off + r.v)));
        off += r.v;
      } else {
        off = skipField(buf, off, wt);
      }
    }
    return info;
  }
  function parseValue(buf) {
    let off = 0;
    while (off < buf.length) {
      const tag = readVarint(buf, off);
      off = tag.end;
      const fn = tag.v >>> 3, wt = tag.v & 7;
      if (fn === 1 && wt === 2) {
        const r = readVarint(buf, off);
        off = r.end;
        return utf8(buf, off, r.v);
      }
      if (fn === 2 && wt === 5) {
        return new DataView(buf.buffer, buf.byteOffset + off).getFloat32(0, true);
      }
      if (fn === 3 && wt === 1) {
        return new DataView(buf.buffer, buf.byteOffset + off).getFloat64(0, true);
      }
      if ((fn === 4 || fn === 5) && wt === 0) {
        return readVarint(buf, off).v;
      }
      if (fn === 6 && wt === 0) {
        const v2 = readVarint(buf, off).v;
        return v2 >>> 1 ^ -(v2 & 1);
      }
      if (fn === 7 && wt === 0) {
        return readVarint(buf, off).v !== 0;
      }
      off = skipField(buf, off, wt);
    }
    return null;
  }
  function parseFeature(buf) {
    const f = { tags: [], type: 0, geom: [] };
    let off = 0;
    while (off < buf.length) {
      const tag = readVarint(buf, off);
      off = tag.end;
      const fn = tag.v >>> 3, wt = tag.v & 7;
      if (fn === 2 && wt === 2) {
        const r = readVarint(buf, off);
        off = r.end;
        const end = off + r.v;
        while (off < end) {
          const x = readVarint(buf, off);
          off = x.end;
          f.tags.push(x.v);
        }
      } else if (fn === 3 && wt === 0) {
        const r = readVarint(buf, off);
        off = r.end;
        f.type = r.v;
      } else if (fn === 4 && wt === 2) {
        const r = readVarint(buf, off);
        off = r.end;
        const end = off + r.v;
        while (off < end) {
          const x = readVarint(buf, off);
          off = x.end;
          f.geom.push(x.v);
        }
      } else {
        off = skipField(buf, off, wt);
      }
    }
    return f;
  }
  function decodeGeometry(geom) {
    const rings = [];
    let ring = null;
    let i = 0, x = 0, y = 0;
    while (i < geom.length) {
      const cmd = geom[i] & 7;
      const count = geom[i] >>> 3;
      i++;
      if (cmd === 1) {
        for (let k = 0; k < count; k++) {
          x += zig(geom[i++]);
          y += zig(geom[i++]);
          if (ring && ring.length) rings.push(ring);
          ring = [[x, y]];
        }
      } else if (cmd === 2) {
        for (let k = 0; k < count; k++) {
          x += zig(geom[i++]);
          y += zig(geom[i++]);
          ring.push([x, y]);
        }
      } else if (cmd === 7) {
        if (ring) {
          rings.push(ring);
          ring = null;
        }
      }
    }
    if (ring && ring.length) rings.push(ring);
    return rings;
  }
  function zig(n) {
    return n >>> 1 ^ -(n & 1);
  }
  function utf8(buf, off, len) {
    let s = "";
    let allAscii = true;
    for (let i = 0; i < len; i++) {
      const b = buf[off + i];
      if (b > 127) {
        allAscii = false;
        break;
      }
      s += String.fromCharCode(b);
    }
    return allAscii ? s : new TextDecoder().decode(buf.subarray(off, off + len));
  }
  function prepareLayers(layers, fillAlpha) {
    const out = [];
    const fillCache = /* @__PURE__ */ new Map();
    for (const layer of layers) {
      if (layer.name !== "territories") continue;
      const features = [];
      for (const f of layer.features) {
        if (f.type !== 3) continue;
        const props = {};
        for (let i = 0; i < f.tags.length; i += 2) {
          props[layer.keys[f.tags[i]]] = layer.values[f.tags[i + 1]];
        }
        const colour = props.colour || "#3b82f6";
        let fillStyle = fillCache.get(colour);
        if (!fillStyle) {
          fillStyle = hexAlpha(colour, fillAlpha);
          fillCache.set(colour, fillStyle);
        }
        const rings = decodeGeometry(f.geom);
        let mnX = Infinity, mnY = Infinity, mxX = -Infinity, mxY = -Infinity;
        for (const ring of rings) {
          for (const p of ring) {
            const x = p[0], y = p[1];
            if (x < mnX) mnX = x;
            if (x > mxX) mxX = x;
            if (y < mnY) mnY = y;
            if (y > mxY) mxY = y;
          }
        }
        features.push({
          props,
          colour,
          fillStyle,
          startTime: typeof props.startTime === "number" ? props.startTime : 0,
          rings,
          mnX,
          mnY,
          mxX,
          mxY
        });
      }
      features.sort((a, b) => a.startTime - b.startTime);
      out.push({ name: layer.name, extent: layer.extent, features });
    }
    return out;
  }

  // src/providers/intvl-global.js
  var tileKey = (z, x, y) => `${z}/${x}/${y}`;
  var DIM_ALPHA = 0.16;
  var LIT_ALPHA = 0.85;
  var IntvlGlobalTilesLayerProvider = class extends LayerProvider {
    create() {
      const TILE_PX = 256;
      const FILL_ALPHA = 0.55;
      const IntvlGlobalGrid = L.GridLayer.extend({
        onAdd(map) {
          if (!map.getPane("dwIntvlGlobalPane")) {
            map.createPane("dwIntvlGlobalPane");
            map.getPane("dwIntvlGlobalPane").style.zIndex = "404";
            map.getPane("dwIntvlGlobalPane").style.pointerEvents = "none";
          }
          L.GridLayer.prototype.onAdd.call(this, map);
          const noHover = L.Browser.mobile || window.matchMedia && window.matchMedia("(hover: none)").matches;
          this._tooltip = hoverSlot({ className: "dw-intvl-tip", order: 10 });
          this._hoverDebounce = null;
          this._lastFeatKey = null;
          if (!noHover) {
            this._onMove = (e) => {
              if (!e?.latlng) return;
              clearTimeout(this._hoverDebounce);
              const latlng = e.latlng;
              this._hoverDebounce = setTimeout(
                () => this._identifyHover(latlng),
                60
              );
            };
            this._onLeave = () => {
              clearTimeout(this._hoverDebounce);
              this._clearTooltip();
            };
            map.on("mousemove", this._onMove);
            map.on("mouseout", this._onLeave);
          } else {
            const container = map.getContainer();
            this._press = null;
            this._onPressDown = (event) => {
              if (event.target && event.target.closest && event.target.closest(
                ".leaflet-control,.leaflet-popup,.leaflet-marker-icon,.leaflet-interactive"
              )) return;
              if (event.pointerType !== "touch" || event.isPrimary === false) {
                this._cancelPress();
                return;
              }
              this._cancelPress();
              this._clearTooltip();
              const press = this._press = {
                pointerId: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                latlng: map.mouseEventToLatLng(event),
                active: false,
                timer: null
              };
              press.timer = setTimeout(() => {
                if (this._press !== press || !this._map) return;
                this._identifyHover(press.latlng);
                press.active = !!(this._tooltip && this._tooltip._map);
              }, 550);
            };
            this._onPressMove = (event) => {
              const press = this._press;
              if (!press || press.pointerId !== event.pointerId) return;
              if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
                this._cancelPress();
              }
            };
            this._onPressEnd = (event) => {
              const press = this._press;
              if (!press || press.pointerId !== event.pointerId) return;
              clearTimeout(press.timer);
              if (press.active) {
                this._suppressPressClick = {
                  x: event.clientX,
                  y: event.clientY,
                  until: Date.now() + 800
                };
              }
              this._press = null;
            };
            this._onPressCancel = () => this._cancelPress();
            this._onPressClick = (event) => {
              const suppress = this._suppressPressClick;
              if (!suppress || Date.now() > suppress.until || Math.hypot(event.clientX - suppress.x, event.clientY - suppress.y) > 16) return;
              this._suppressPressClick = null;
              event.preventDefault();
              event.stopImmediatePropagation();
            };
            this._onPressContext = (event) => {
              const press = this._press;
              if (press) clearTimeout(press.timer);
              this._identifyHover(map.mouseEventToLatLng(event));
              const identified = !!(this._tooltip && this._tooltip._map);
              if (press) press.active = identified;
              if (identified) {
                this._suppressPressClick = {
                  x: event.clientX,
                  y: event.clientY,
                  until: Date.now() + 800
                };
                event.preventDefault();
                event.stopImmediatePropagation();
              }
            };
            this._onPressDragStart = () => {
              this._cancelPress();
              this._clearTooltip();
            };
            container.addEventListener("pointerdown", this._onPressDown, true);
            container.addEventListener("pointermove", this._onPressMove, true);
            container.addEventListener("pointerup", this._onPressEnd, true);
            container.addEventListener("pointercancel", this._onPressCancel, true);
            container.addEventListener("click", this._onPressClick, true);
            container.addEventListener("contextmenu", this._onPressContext, true);
            map.on("dragstart zoomstart", this._onPressDragStart);
          }
          this._onTileUnload = (e) => {
            if (e.tile && e.tile._dwHandle) {
              gmCancel(e.tile._dwHandle);
              e.tile._dwHandle = null;
            }
            const c = e.coords;
            if (this._tileCtx) this._tileCtx.delete(tileKey(c.z, c.x, c.y));
            if (!this._tileFeatures) return;
            this._tileFeatures.delete(tileKey(c.z, c.x, c.y));
          };
          this.on("tileunload", this._onTileUnload);
          try {
            this._pinned = String(GM_getValue(CFG.INTVL_PIN_KEY, "") || "");
          } catch (_) {
            this._pinned = "";
          }
          this._highlight = "";
          this._setHighlight("");
          this._syncPin();
          this._lb = L.DomUtil.create("div", "dw-intvl-lb leaflet-control", map.getContainer());
          this._lb.innerHTML = `<button type="button" class="dw-intvl-lb-head" aria-expanded="true">INTVL leaders on screen</button><div class="dw-intvl-lb-rows"></div>`;
          L.DomEvent.disableClickPropagation(this._lb);
          L.DomEvent.disableScrollPropagation(this._lb);
          L.DomEvent.on(this._lb, "pointerdown pointerup mousedown mouseup touchstart touchend", L.DomEvent.stopPropagation);
          this._lb.addEventListener("click", (e) => {
            const head = e.target.closest(".dw-intvl-lb-head");
            if (head) {
              const open = this._lb.classList.toggle("dw-intvl-lb--closed") === false;
              head.setAttribute("aria-expanded", String(open));
              return;
            }
            const row = e.target.closest(".dw-intvl-lb-row");
            if (!row) return;
            const key = row.dataset.key === this._pinned ? "" : row.dataset.key;
            setTimeout(() => this._pin(key), 0);
          });
          this._onViewChange = () => this._queueBoard();
          map.on("moveend", this._onViewChange);
          this._queueBoard();
        },
        onRemove(map) {
          clearTimeout(this._hoverDebounce);
          this._cancelPress();
          if (this._onMove) {
            map.off("mousemove", this._onMove);
            map.off("mouseout", this._onLeave);
          }
          if (this._onPressDown) {
            const container = map.getContainer();
            container.removeEventListener("pointerdown", this._onPressDown, true);
            container.removeEventListener("pointermove", this._onPressMove, true);
            container.removeEventListener("pointerup", this._onPressEnd, true);
            container.removeEventListener("pointercancel", this._onPressCancel, true);
            container.removeEventListener("click", this._onPressClick, true);
            container.removeEventListener("contextmenu", this._onPressContext, true);
            map.off("dragstart zoomstart", this._onPressDragStart);
          }
          clearTimeout(this._boardTimer);
          if (this._onViewChange) map.off("moveend", this._onViewChange);
          if (this._lb) {
            this._lb.remove();
            this._lb = null;
          }
          this._clearTooltip();
          this._tooltip = null;
          L.GridLayer.prototype.onRemove.call(this, map);
          this.off("tileunload", this._onTileUnload);
          this._tileFeatures && this._tileFeatures.clear();
          this._tileCtx && this._tileCtx.clear();
          this._highlight = "";
        },
        _cancelPress() {
          if (this._press) clearTimeout(this._press.timer);
          this._press = null;
        },
        _clearTooltip() {
          if (this._tooltip && this._tooltip._map) this._tooltip.remove();
          this._lastFeatKey = null;
          this._setHighlight("");
        },
        // Make one runner's territories stand out by dimming the rest:
        // the one under the pointer, else the pinned one. Only repaints
        // when that changes.
        _setHighlight(ownerKey) {
          this._hoverKey = ownerKey || "";
          const want = this._hoverKey || this._pinned || "";
          if ((this._highlight || "") === want) return;
          this._highlight = want;
          if (!this._tileFeatures || !this._tileCtx) return;
          for (const [key, ctx] of this._tileCtx) {
            const prepared = this._tileFeatures.get(key);
            if (prepared) this._renderTile(ctx, prepared, TILE_PX);
          }
        },
        _pin(key) {
          this._pinned = key || "";
          try {
            GM_setValue(CFG.INTVL_PIN_KEY, this._pinned);
          } catch (_) {
          }
          this._setHighlight(this._hoverKey || "");
          this._syncPin();
          this._renderBoard();
        },
        _syncPin() {
          const fill = this._dwMb3DStyle.layers[0];
          const value = this._pinned ? ["case", ["==", ["get", "userHash"], this._pinned], LIT_ALPHA, DIM_ALPHA] : FILL_ALPHA;
          fill.paint = { ...fill.paint, "fill-opacity": value };
          this.fire("dw:paintchange", { id: fill.id, property: "fill-opacity", value });
        },
        _queueBoard() {
          clearTimeout(this._boardTimer);
          this._boardTimer = setTimeout(() => this._renderBoard(), 300);
        },
        _renderBoard() {
          if (!this._lb || !this._map) return;
          const b = this._map.getBounds();
          const all = intvlLeaderboard(
            this._tileFeatures ? this._tileFeatures.values() : [],
            { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() },
            Infinity
          );
          const mine = this._pinned && all.find((r, i) => i >= 10 && r.key === this._pinned);
          const rows = all.slice(0, 10);
          if (mine) rows.push(mine);
          const list = this._lb.querySelector(".dw-intvl-lb-rows");
          const focused = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
          list.innerHTML = intvlLeaderboardHtml(rows, this._pinned);
          if (focused) {
            const row = [...list.children].find((el) => el.dataset.key === focused);
            (row || this._lb.querySelector(".dw-intvl-lb-head")).focus({ preventScroll: true });
          }
        },
        createTile(coords, done) {
          const canvas = L.DomUtil.create("canvas", "leaflet-tile");
          const dpr = Math.max(1, window.devicePixelRatio || 1);
          canvas.width = TILE_PX * dpr;
          canvas.height = TILE_PX * dpr;
          canvas.style.width = TILE_PX + "px";
          canvas.style.height = TILE_PX + "px";
          const ctx = canvas.getContext("2d");
          ctx.scale(dpr, dpr);
          const url = `${CFG.INTVL_TILES_BASE}/${coords.z}/${coords.x}/${coords.y}.pbf`;
          canvas._dwHandle = gmGet(url, {
            responseType: "arraybuffer",
            timeout: 15e3
          }, (err, r) => {
            canvas._dwHandle = null;
            if (err || r.status !== 200 || !r.response) {
              safeDone();
              return;
            }
            try {
              const layers = mvtDecode(r.response);
              const prepared = prepareLayers(layers, FILL_ALPHA);
              this._renderTile(ctx, prepared, TILE_PX);
              if (!this._tileFeatures) this._tileFeatures = /* @__PURE__ */ new Map();
              if (!this._tileCtx) this._tileCtx = /* @__PURE__ */ new Map();
              this._tileFeatures.set(
                tileKey(coords.z, coords.x, coords.y),
                prepared
              );
              this._tileCtx.set(tileKey(coords.z, coords.x, coords.y), ctx);
              this._queueBoard();
            } catch (e) {
              console.warn("[CustomTiles] INTVL global decode:", e);
            }
            safeDone();
          });
          function safeDone() {
            try {
              done(null, canvas);
            } catch (e) {
              if (!String(e?.message || "").includes("style")) throw e;
            }
          }
          return canvas;
        },
        _renderTile(ctx, prepared, tilePx) {
          ctx.clearRect(0, 0, tilePx, tilePx);
          for (const layer2 of prepared) {
            const scale = tilePx / layer2.extent;
            for (const f of layer2.features) {
              ctx.beginPath();
              for (const ring of f.rings) {
                if (ring.length < 3) continue;
                let started = false;
                for (const [tx, ty] of ring) {
                  const px = tx * scale, py = ty * scale;
                  if (!started) {
                    ctx.moveTo(px, py);
                    started = true;
                  } else ctx.lineTo(px, py);
                }
                ctx.closePath();
              }
              ctx.fillStyle = !this._highlight ? f.fillStyle : hexAlpha(f.colour, intvlOwnerKey(f.props) === this._highlight ? LIT_ALPHA : DIM_ALPHA);
              ctx.fill();
            }
          }
        },
        _identifyHover(latlng) {
          if (!this._tileFeatures || !this._tileFeatures.size) return;
          const map = this._map;
          if (!map || !this._tooltip) return;
          const z = map.getZoom();
          const cappedZ = Math.min(z, CFG.INTVL_TILES_MAX_NATIVE_Z);
          const proj = map.project(latlng, cappedZ);
          const tileX = Math.floor(proj.x / TILE_PX);
          const tileY = Math.floor(proj.y / TILE_PX);
          const prepared = this._tileFeatures.get(
            tileKey(cappedZ, tileX, tileY)
          );
          if (!prepared) {
            this._clearTooltip();
            return;
          }
          for (const layer2 of prepared) {
            const scaleInv = layer2.extent / TILE_PX;
            const ex = (proj.x - tileX * TILE_PX) * scaleInv;
            const ey = (proj.y - tileY * TILE_PX) * scaleInv;
            for (let fi = layer2.features.length - 1; fi >= 0; fi--) {
              const f = layer2.features[fi];
              if (ex < f.mnX || ex > f.mxX || ey < f.mnY || ey > f.mxY) continue;
              let inside = false;
              for (const ring of f.rings) {
                if (ring.length < 3) continue;
                if (pointInRing(ex, ey, ring)) inside = !inside;
              }
              if (!inside) continue;
              const featKey = tileKey(cappedZ, tileX, tileY) + "/" + fi;
              if (featKey === this._lastFeatKey) {
                this._tooltip.setLatLng(latlng);
                return;
              }
              this._lastFeatKey = featKey;
              const owner = intvlOwnerKey(f.props);
              this._setHighlight(owner);
              const html = intvlTooltipHtml({ ...f.props, colour: f.colour }, {
                stats: intvlOwnerStats(this._tileFeatures.values(), owner)
              });
              this._tooltip.setLatLng(latlng).setContent(html);
              if (!this._tooltip._map) this._tooltip.addTo(map);
              return;
            }
          }
          this._clearTooltip();
        },
        getAttribution() {
          return 'Global territories © <a href="https://www.intvl.com.au" target="_blank" rel="noreferrer">INTVL</a>';
        }
      });
      const layer = new IntvlGlobalGrid({
        tileSize: TILE_PX,
        minZoom: 4,
        maxNativeZoom: CFG.INTVL_TILES_MAX_NATIVE_Z,
        maxZoom: 25,
        opacity: 1,
        pane: "dwIntvlGlobalPane"
      });
      layer._dwMb3DReloadOn = ["dw:paintchange"];
      layer._dwMb3DStyle = {
        sources: {
          src: {
            type: "vector",
            tiles: [`${CFG.INTVL_TILES_BASE}/{z}/{x}/{y}.pbf`],
            minzoom: 0,
            maxzoom: CFG.INTVL_TILES_MAX_NATIVE_Z
          }
        },
        layers: [{
          id: "fill",
          type: "fill",
          source: "src",
          "source-layer": "territories",
          paint: {
            // INTVL features already store `#RRGGBB` (with the
            // leading hash). Mapbox's `to-color` reads that
            // directly; do NOT concat another `#` or every
            // feature comes back as `##RRGGBB` and the entire
            // expression throws "could not parse color".
            "fill-color": [
              "case",
              ["has", "colour"],
              ["to-color", ["get", "colour"]],
              "#888"
            ],
            "fill-opacity": FILL_ALPHA,
            "fill-emissive-strength": 0.85
          }
        }]
      };
      return layer;
    }
  };

  // src/providers/qld-environment.js
  function makeArcgisQueryLayer(opts, gmJsonGet2) {
    const debounceMs = opts.debounceMs || 400;
    const timeoutMs = opts.timeoutMs || 3e4;
    const padBounds = opts.padBounds || 0;
    const Layer = L.Layer.extend({
      initialize() {
        this._group = null;
        this._debounce = null;
        this._lastBbox = null;
        this._gen = 0;
        this._byKey = /* @__PURE__ */ new Map();
      },
      onAdd(map) {
        if (!map.getPane(opts.pane)) {
          map.createPane(opts.pane);
          map.getPane(opts.pane).style.zIndex = String(opts.paneZIndex);
        }
        this._group = L.layerGroup().addTo(map);
        this._fetch();
        map.on("moveend zoomend", this._onViewChange, this);
      },
      onRemove(map) {
        clearTimeout(this._debounce);
        this._debounce = null;
        this._gen++;
        this._lastBbox = null;
        map.off("moveend zoomend", this._onViewChange, this);
        if (this._group) {
          this._group.remove();
          this._group = null;
        }
        this._byKey.clear();
      },
      _onViewChange() {
        clearTimeout(this._debounce);
        if (this._map && this._map.getZoom() < opts.minZoom) {
          this._fetch();
          return;
        }
        this._debounce = setTimeout(() => this._fetch(), debounceMs);
      },
      _fetch() {
        const map = this._map;
        if (!map || !this._group) return;
        const z = map.getZoom();
        if (z < opts.minZoom) {
          this._gen++;
          this._group.clearLayers();
          this._byKey.clear();
          this._lastBbox = null;
          return;
        }
        const b = padBounds ? map.getBounds().pad(padBounds) : map.getBounds();
        const bbox = `${b.getWest().toFixed(4)},${b.getSouth().toFixed(4)},${b.getEast().toFixed(4)},${b.getNorth().toFixed(4)}`;
        if (bbox === this._lastBbox) return;
        this._lastBbox = bbox;
        const myGen = ++this._gen;
        const offset = 360 / (256 * Math.pow(2, z)) * 2;
        let url, gmOpts = { timeout: timeoutMs };
        if (opts.buildRequest) {
          const req = opts.buildRequest(bbox, z);
          url = req.url;
          Object.assign(gmOpts, req.gmOpts || {});
        } else {
          url = opts.queryUrl + "?f=geojson&returnGeometry=true&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&spatialRel=esriSpatialRelIntersects&geometryPrecision=5&where=" + encodeURIComponent(opts.where) + "&outFields=" + encodeURIComponent(opts.outFields) + "&geometry=" + encodeURIComponent(bbox) + "&maxAllowableOffset=" + offset + // Deterministic order matters when the server truncates
          // at maxRecordCount — newest applications survive the cut.
          (opts.orderBy ? "&orderByFields=" + encodeURIComponent(opts.orderBy) : "");
        }
        gmJsonGet2(url, gmOpts, (err, raw) => {
          if (myGen !== this._gen || !this._group) return;
          let geojson = raw;
          if (!err && opts.transform) {
            try {
              geojson = opts.transform(raw);
            } catch (e) {
              err = e;
            }
          }
          if (err || geojson && geojson.error) {
            this._lastBbox = null;
            console.warn(
              `[CustomTiles] ${opts.label} request error`,
              err ? err.message : JSON.stringify(geojson.error)
            );
            return;
          }
          const geoOpts = {
            pane: opts.pane,
            style: () => opts.style,
            onEachFeature: (f, lyr) => {
              const tip = opts.tooltip && opts.tooltip(f.properties || {});
              if (tip) lyr.bindTooltip(tip, {
                className: opts.tipClass || "dw-park-tip",
                sticky: true
              });
              const pop = opts.popup && opts.popup(f.properties || {});
              if (pop) lyr.bindPopup(pop, opts.popupOpts || {});
            }
          };
          if (opts.pointToLayer) {
            geoOpts.pointToLayer = (f, latlng) => opts.pointToLayer(f, latlng);
          }
          if (!opts.featureKey) {
            this._group.clearLayers();
            L.geoJSON(geojson, geoOpts).addTo(this._group);
            return;
          }
          const next = /* @__PURE__ */ new Map();
          for (const f of geojson && geojson.features || []) {
            const k = opts.featureKey(f);
            if (k != null) next.set(String(k), f);
          }
          for (const [k, lyr] of this._byKey) {
            if (next.has(k)) continue;
            this._group.removeLayer(lyr);
            this._byKey.delete(k);
          }
          for (const [k, f] of next) {
            if (this._byKey.has(k)) continue;
            const lyr = L.geoJSON(f, geoOpts);
            this._byKey.set(k, lyr);
            this._group.addLayer(lyr);
          }
        });
      },
      getAttribution() {
        return opts.attribution;
      }
    });
    return new Layer();
  }
  function qpwsEstateHtml(a) {
    const name = a["Estate name"] || a.estatename || a.ESTATENAME || a.NAME || a.name || a.PARK_NAME || a.park_name;
    const type = a["Estate type"] || a.esttype || a.ESTTYPE || a.FEAT_TYPE || a.feat_type || a.MANAGE_TYPE || a.manage_type;
    const lines = [];
    if (name) lines.push(esc`<b>${name}</b>`);
    if (type) lines.push(_escHtml(type));
    return lines.join("<br>");
  }
  function createQldEnvironmentProviders({ makeHoverIdentify: makeHoverIdentify2, gmJsonGet: gmJsonGet2 }) {
    const installQpwsHover = makeHoverIdentify2({
      baseUrl: CFG.QLD_QPWS_SERVICE,
      layers: "all:10",
      tolerance: 5,
      minZoom: CFG.QLD_QPWS_HOVER_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      formatTooltip: (a) => qpwsEstateHtml(a) || "Protected area"
    });
    const QpwsLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_QPWS_SERVICE,
      showLayers: CFG.QLD_QPWS_LAYER_IDS,
      pane: "dwQpwsPane",
      paneZIndex: 396,
      opacity: 0.85,
      minZoom: 9,
      maxZoom: 25,
      attribution: 'QPWS &copy; <a href="https://parks.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (DETSI)</a>',
      onAdd: (layer, map) => installQpwsHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
    class NationalParksLayerProvider2 extends LayerProvider {
      create() {
        return makeArcgisQueryLayer({
          label: "National Parks",
          pane: "dwNationalParksPane",
          paneZIndex: 397,
          minZoom: 8,
          queryUrl: CFG.QLD_QPWS_SERVICE + "/10/query",
          where: "esttype IN ('NP','NS','NY','NA')",
          outFields: "estatename,esttype",
          style: {
            color: "#166534",
            weight: 1,
            opacity: 0.9,
            fillColor: "#22c55e",
            fillOpacity: 0.22
          },
          tipClass: "dw-park-tip",
          tooltip: (p) => {
            const name = p.estatename || p.ESTATENAME || p.NAME || "National Park";
            const type = p.esttype || p.ESTTYPE || "";
            return esc`<b>${name}</b>` + (type ? `<br>${_escHtml(type)}` : "");
          },
          attribution: 'QPWS &copy; <a href="https://parks.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (DETSI)</a>'
        }, gmJsonGet2);
      }
    }
    return { QpwsLayerProvider: QpwsLayerProvider2, NationalParksLayerProvider: NationalParksLayerProvider2 };
  }

  // src/providers/scc-applications.js
  var PANE = "dwSccAppsPane";
  var PANE_Z = 398;
  var _KIND = {
    DA: { liveId: 0, pastId: 1, label: "Development", color: "#8b5cf6", param: "DANumber" },
    BA: { liveId: 2, pastId: 3, label: "Building", color: "#f59e0b", param: "BANumber" },
    PL: { liveId: 4, pastId: 5, label: "Plumbing", color: "#0ea5e9", param: "PlumbNumber" }
  };
  var _APP_FIELDS = "ram_id,group_desc,category_desc,description,decision,progress,assessment_level,d_date_rec,d_decision_made";
  var _touchCached = null;
  function _isTouch() {
    if (_touchCached === null) {
      _touchCached = !!(typeof L !== "undefined" && L.Browser && L.Browser.mobile) || !!(typeof window !== "undefined" && window.matchMedia && window.matchMedia("(hover: none)").matches);
    }
    return _touchCached;
  }
  function _fmtSccDate(ms) {
    const n = Number(ms);
    if (!isFinite(n) || n <= 0) return "";
    const d = new Date(n);
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec"
    ];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  }
  var _clip = (s, n) => {
    const t = String(s || "").trim().replace(/\s+/g, " ");
    return t.length > n ? t.slice(0, n - 1) + "…" : t;
  };
  function _deviAppUrl(kind, ramId) {
    const meta = _KIND[kind];
    const id = String(ramId || "").trim();
    if (!meta || !id || !/^[A-Za-z0-9/\-. ]+$/.test(id)) return "";
    return CFG.SCC_DEVI_BASE + "/Home/FilterDirect?filters=" + encodeURIComponent(meta.param + "=" + id);
  }
  function _formatSccTooltip(p, kind, live) {
    const meta = _KIND[kind];
    const status = live ? p.progress || "In Progress" : p.decision || "Decided";
    const chip = live ? "dw-scc-chip--live" : "dw-scc-chip--past";
    const lines = [];
    lines.push(
      esc`<span class="dw-scc-tip-hd"><b>${p.ram_id || "Application"}</b>` + `<span class="dw-scc-chip ${chip}">${_escHtml(status)}</span></span>`
    );
    const cat = String(p.category_desc || "").trim();
    const catLine = [meta.label, cat && cat !== meta.label ? cat : ""].filter(Boolean).join(" · ");
    if (catLine) lines.push(esc`<span class="dw-scc-tip-cat">${catLine}</span>`);
    const desc = _clip(p.description, 90);
    if (desc) lines.push(esc`<span class="dw-scc-sub">${desc}</span>`);
    const when = live ? p.d_date_rec ? "Lodged " + _fmtSccDate(p.d_date_rec) : "" : p.d_decision_made ? "Decided " + _fmtSccDate(p.d_decision_made) : "";
    if (when) lines.push(esc`<span class="dw-scc-sub">${when}</span>`);
    return lines.join("<br>");
  }
  var _DEVI_TYPE = {
    DA: "plan_scc_development_apps_unique",
    BA: "plan_scc_building_apps_unique",
    PL: "plan_scc_plumbing_apps_unique"
  };
  var _DEVI_APPTYPE = { DA: "development", BA: "building", PL: "plumbing" };
  function _validRamId(ramId) {
    const id = String(ramId || "").trim();
    return id && /^[A-Za-z0-9/\-. ]+$/.test(id) ? id : "";
  }
  function _deviDetailUrl(kind, ramId) {
    const type = _DEVI_TYPE[kind];
    const id = _validRamId(ramId);
    if (!type || !id) return "";
    return CFG.SCC_DEVI_BASE + "/Home/ApplicationDetail?type=" + type + "&id=" + encodeURIComponent(id);
  }
  function _deviAppByIdUrl(kind, ramId) {
    const appType = _DEVI_APPTYPE[kind];
    const id = _validRamId(ramId);
    if (!appType || !id) return "";
    return CFG.SCC_DEVI_BASE + "/Geo/GetApplicationById?applicationId=" + encodeURIComponent(id) + "&appType=" + appType;
  }
  function _deviReportUrl(kind, ramId) {
    const appType = _DEVI_TYPE[kind];
    const id = _validRamId(ramId);
    if (!appType || !id) return "";
    return CFG.SCC_DEVI_BASE + "/Home/ApplicationDetailsView?appNo=" + encodeURIComponent(id) + "&type=" + appType.replace(/_unique$/, "") + "&do=pdf";
  }
  function _sccDocsSearchUrl(ramId) {
    const id = _validRamId(ramId);
    if (!id) return "";
    const q = `ApplicationNumberList:"${id}" And NOT recType:"Folder" And NOT recType:"Sub Folder"`;
    return CFG.SCC_DOCS_BASE + "/HPECMWebDrawer/Record?q=" + encodeURIComponent(q) + "&format=json&pageSize=100";
  }
  function _sccDocDownloadUrl(uri) {
    const n = Number(uri);
    if (!Number.isFinite(n) || n <= 0) return "";
    return CFG.SCC_DOCS_BASE + "/HPECMWebDrawer/Record/" + n + "/file/document";
  }
  function _parseSccDocs(data) {
    const out = [];
    for (const r of data && Array.isArray(data.Results) ? data.Results : []) {
      const uri = Number(r && r.Uri);
      const title = String(((r || {}).RecordTitle || {}).Value || "").trim();
      if (!Number.isFinite(uri) || uri <= 0 || !title) continue;
      out.push({
        uri,
        title,
        ext: String(((r || {}).RecordExtension || {}).Value || "").trim(),
        dateMs: Date.parse(
          ((r || {}).RecordDateRegistered || {}).DateTime || ""
        ) || 0
      });
    }
    out.sort((a, b) => b.dateMs - a.dateMs);
    return out;
  }
  function _deviFilterBody(o) {
    o = o || {};
    let viewPort = null;
    if (o.bbox) {
      const [west, south, east, north] = String(o.bbox).split(",").map(Number);
      viewPort = {
        BoundaryType: "POLYGON",
        GeometryPropertyName: "geom_point",
        Boundary: [[[south, west], [south, east], [north, east], [north, west], [south, west]].map(([Lat, Lng]) => ({ Lat, Lng }))]
      };
    }
    return {
      Progress: o.progress || "all",
      StartDateUnixEpochNumber: null,
      EndDateUnixEpochNumber: null,
      DateRangeField: "submitted",
      DateRangeDescriptor: null,
      LotPlan: null,
      LandNumber: o.landNumber != null ? o.landNumber : null,
      PropNumber: null,
      DANumber: null,
      BANumber: null,
      PlumbNumber: null,
      IncludeDA: true,
      IncludeBA: o.includeBA !== false,
      IncludePlumb: o.includePlumb !== false,
      LocalityId: null,
      DivisionId: null,
      ApplicationTypeId: null,
      SubCategoryUseId: null,
      ShowCode: true,
      ShowImpact: true,
      ShowOther: true,
      PagingStartIndex: 0,
      MaxRecords: o.maxRecords || 200,
      Boundary: null,
      ViewPort: viewPort,
      IncludeAroundMe: false,
      SortField: "submitted",
      SortAscending: false,
      BBox: o.bbox || null,
      PixelWidth: 800,
      PixelHeight: 800
    };
  }
  function _dedupeDeviFeatures(data) {
    if (!data) return [];
    const all = (Array.isArray(data.features) ? data.features : []).slice();
    const ms = data.multiSpot;
    if (ms && typeof ms === "object") {
      for (const key of Object.keys(ms)) {
        if (Array.isArray(ms[key])) all.push(...ms[key]);
      }
    }
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const f of all) {
      const p = f && f.properties || {};
      const num = p.application_number;
      if (!num) continue;
      const coords = f.geometry && f.geometry.coordinates || [];
      const key = num + "@" + coords.join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(f);
    }
    return out;
  }
  function _sccFeatureKey(f) {
    if (!f) return null;
    if (f.id != null) return f.id;
    const p = f.properties || {};
    const num = p.ram_id || p.application_number;
    if (!num) return null;
    return num + "@" + JSON.stringify((f.geometry || {}).coordinates || []);
  }
  function _deviKindFromCategory(category) {
    const c = String(category || "").toLowerCase();
    if (c === "building") return "BA";
    if (c === "plumbing") return "PL";
    return "DA";
  }
  function _histFromFilterResults(data, excludeNum) {
    const seen = new Set(excludeNum ? [excludeNum] : []);
    const hist = [];
    for (const f of _dedupeDeviFeatures(data)) {
      const p = f.properties || {};
      const num = p.application_number;
      if (seen.has(num)) continue;
      seen.add(num);
      hist.push({
        num,
        kind: _deviKindFromCategory(p.category),
        desc: String(p.description || ""),
        progress: String(p.progress || ""),
        decision: String(p.decision_desc || "").trim(),
        dateMs: Date.parse(p.date_received || "") || 0,
        decidedMs: Date.parse(p.date_determined || "") || 0
      });
    }
    hist.sort((a, b) => b.dateMs - a.dateMs);
    return hist;
  }
  function _decisionClass(decision) {
    const d = String(decision || "").toLowerCase();
    if (/refus|withdraw|not proceed|returned/.test(d)) return "dw-scc-dec--bad";
    if (/approv|permit|agree|finalis|accept|compl/.test(d)) return "dw-scc-dec--ok";
    return "";
  }
  function _histRowHtml(h, focalBase) {
    const url = _deviAppUrl(h.kind, h.num);
    const numHtml = url ? `<a href="${_escHtml(url)}" target="_blank" rel="noreferrer"><b>${_escHtml(h.num)}</b></a>` : esc`<b>${h.num}</b>`;
    const related = focalBase && String(h.num).split(".")[0] === focalBase ? '<span class="dw-scc-chip dw-scc-chip--rel">same approval</span>' : "";
    const inProgress = /in progress/i.test(h.progress);
    let meta, metaCls = "";
    if (!inProgress && h.decision) {
      meta = h.decision + (h.decidedMs > 0 ? " · " + _fmtSccDate(h.decidedMs) : "");
      metaCls = _decisionClass(h.decision);
    } else if (inProgress) {
      meta = "In Progress" + (h.dateMs > 0 ? " · lodged " + _fmtSccDate(h.dateMs) : "");
    } else {
      meta = [h.progress, h.dateMs > 0 ? _fmtSccDate(h.dateMs) : ""].filter(Boolean).join(" · ");
    }
    return `<div class="dw-scc-stage"><span class="dw-scc-stage-desc">${numHtml}${related} ${_escHtml(_clip(h.desc, 56))}</span>` + (meta ? `<span class="dw-scc-stage-val ${metaCls}">${_escHtml(meta)}</span>` : "") + "</div>";
  }
  function fetchSccPropertyHistory(lat, lng, cb) {
    if (!isFinite(lat) || !isFinite(lng)) {
      cb(null);
      return;
    }
    gmJsonGet(
      CFG.SCC_DEVI_BASE + "/Geo/GetPropertyDetailsByLatLng?lat=" + lat.toFixed(6) + "&lng=" + lng.toFixed(6),
      (err, d) => {
        const f = !err && d && Array.isArray(d.features) && d.features[0] || null;
        const p = f && f.properties;
        if (!p || p.land_no == null) {
          cb(null);
          return;
        }
        const prop = {
          landNo: p.land_no,
          address: String(p.address_format || p.address_short || "").trim(),
          lotPlan: String(p.lot_plan || "").trim()
        };
        cachedFetch(
          "scc_prophist_" + prop.landNo,
          _CACHE_TTL.SCC_DETAIL,
          (done) => gmJsonGet(
            CFG.SCC_DEVI_BASE + "/Geo/GetApplicationFilterResults",
            {
              method: "POST",
              data: JSON.stringify(_deviFilterBody({ landNumber: prop.landNo })),
              headers: { "Content-Type": "application/json" }
            },
            (err2, data) => {
              if (err2 || !data) {
                done(err2 || new Error("no data"), void 0);
                return;
              }
              done(null, _histFromFilterResults(data));
            }
          ),
          (err2, hist) => cb(err2 ? null : { prop, hist: hist || [] })
        );
      }
    );
  }
  function _renderSccPropertyHistory(res) {
    if (!res || !res.hist.length) {
      return res && res.prop.address ? '<b>SCC applications</b><br><span class="dw-scc-sub">None found.</span>' : "";
    }
    const rows = res.hist.map((h) => _histRowHtml(h, "")).join("");
    return esc`<b>SCC applications (${res.hist.length})</b>` + `<div class="dw-scc-stages">${rows}</div>`;
  }
  function _deviText(s) {
    return String(s || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  }
  function _parseSccDetailHtml(html) {
    const h = String(html || "");
    const out = { properties: [], stages: [] };
    const propRe = /PropertyDetailsView\?landNumber=\d+'[^>]*>([^<]+)</g;
    let m;
    while (m = propRe.exec(h)) {
      const addr = _deviText(m[1]);
      if (addr) out.properties.push(addr);
    }
    const cell = "((?:(?!<\\/tr>)[\\s\\S])*?)";
    const rowRe = new RegExp(
      "<tr>\\s*<td>" + cell + "<\\/td>\\s*<td>" + cell + '<\\/td>\\s*<td>(?:(?!<\\/tr>)[\\s\\S])*?data-date-number="(\\d+)"',
      "g"
    );
    while (m = rowRe.exec(h)) {
      const desc = _deviText(m[1]);
      if (!desc) continue;
      out.stages.push({
        desc,
        decision: _deviText(m[2]),
        dateMs: Number(m[3]) || 0
      });
    }
    return out;
  }
  function _renderSccDetail(d) {
    if (!d || !d.properties.length && !d.stages.length && !(d.history || []).length && !d.officer && !d.statusDesc && !(d.docs || []).length) {
      return '<span class="dw-scc-sub">No further detail available.</span>';
    }
    const bits = [];
    const facts = [];
    if (d.statusDesc) facts.push(esc`${d.statusDesc}`);
    if (d.appType) facts.push(esc`Type: ${d.appType}`);
    if (d.officer) facts.push(esc`Officer: ${d.officer}`);
    if (d.appeal) facts.push(esc`Appeal: ${d.appeal}`);
    if (facts.length) {
      bits.push(
        `<div class="dw-scc-det-sec dw-scc-sub">${facts.join("<br>")}</div>`
      );
    }
    if (d.properties.length) {
      const shown = d.properties.slice(0, 3).map(_escHtml).join("<br>");
      const extra = d.properties.length > 3 ? esc`<br><span class="dw-scc-sub">+${d.properties.length - 3} more</span>` : "";
      bits.push(
        `<div class="dw-scc-det-sec"><b>Properties</b><br>${shown}${extra}</div>`
      );
    }
    if (d.stages.length) {
      const rows = d.stages.map((s) => {
        const when = s.dateMs > 0 ? _fmtSccDate(s.dateMs) : "";
        const right = [s.decision, when].filter(Boolean).join(" · ");
        return esc`<div class="dw-scc-stage"><span class="dw-scc-stage-desc">${s.desc}</span>` + (right ? esc`<span class="dw-scc-stage-val">${right}</span>` : "") + "</div>";
      }).join("");
      bits.push(
        `<div class="dw-scc-det-sec"><b>Assessment stages</b><div class="dw-scc-stages">${rows}</div></div>`
      );
    }
    const docs = d.docs || [];
    if (docs.length) {
      const rows = docs.map((doc) => {
        const dl = _sccDocDownloadUrl(doc.uri);
        const title = _clip(doc.title, 64);
        const name = dl ? `<a href="${_escHtml(dl)}" target="_blank" rel="noreferrer">${_escHtml(title)}</a>` : _escHtml(title);
        const meta = [doc.ext, doc.dateMs > 0 ? _fmtSccDate(doc.dateMs) : ""].filter(Boolean).join(" · ");
        return `<div class="dw-scc-stage"><span class="dw-scc-stage-desc">${name}</span>` + (meta ? esc`<span class="dw-scc-stage-val">${meta}</span>` : "") + "</div>";
      }).join("");
      bits.push(
        `<div class="dw-scc-det-sec"><b>Documents (${docs.length})</b><div class="dw-scc-stages">${rows}</div></div>`
      );
    }
    const hist = d.history || [];
    if (hist.length) {
      const focalBase = d.focal ? String(d.focal).split(".")[0] : "";
      const isRel = (h) => focalBase && String(h.num).split(".")[0] === focalBase ? 1 : 0;
      const ordered = hist.slice().sort(
        (a, b) => isRel(b) - isRel(a) || b.dateMs - a.dateMs
      );
      const rows = ordered.map((h) => _histRowHtml(h, focalBase)).join("");
      bits.push(
        `<div class="dw-scc-det-sec"><b>Property history (${hist.length})</b><div class="dw-scc-stages">${rows}</div></div>`
      );
    }
    return bits.join("");
  }
  function fetchSccDetail(kind, ramId, cb) {
    const fragUrl = _deviDetailUrl(kind, ramId);
    const infoUrl = _deviAppByIdUrl(kind, ramId);
    const docsUrl = _sccDocsSearchUrl(ramId);
    if (!fragUrl || !infoUrl || !docsUrl) {
      cb(null);
      return;
    }
    cachedFetch(
      "scc_detail_" + kind + "_" + ramId,
      _CACHE_TTL.SCC_DETAIL,
      (done) => {
        let frag = null, info = null, docs = null, pending = 3;
        const finish = (history) => {
          const out = Object.assign(
            { properties: [], stages: [], history: [], focal: ramId },
            frag || {}
          );
          if (history) out.history = history;
          out.docs = docs || [];
          if (info) {
            out.officer = String(info.project_officer || "").trim();
            out.appType = String(info.application_type || "").trim();
            out.statusDesc = String(info.decision_desc || "").trim();
            const appeal = String(info.appeal_result || "").trim();
            if (appeal && !/^not applicable$/i.test(appeal)) {
              out.appeal = appeal;
            }
          }
          const hasAnything = out.properties.length || out.stages.length || out.history.length || out.officer || out.statusDesc || out.docs.length;
          if (!hasAnything && !frag && !info && !docs) {
            done(new Error("devi detail unavailable"), void 0);
            return;
          }
          done(null, hasAnything ? out : null);
        };
        const step = () => {
          if (--pending) return;
          const landNo = info && info.land_no;
          if (landNo == null) {
            finish();
            return;
          }
          gmJsonGet(
            CFG.SCC_DEVI_BASE + "/Geo/GetApplicationFilterResults",
            {
              method: "POST",
              data: JSON.stringify(_deviFilterBody({ landNumber: landNo })),
              headers: { "Content-Type": "application/json" }
            },
            (err, data) => {
              if (err || !data) {
                finish();
                return;
              }
              finish(_histFromFilterResults(data, ramId));
            }
          );
        };
        gmGet(
          fragUrl,
          { headers: { "X-Requested-With": "XMLHttpRequest", Accept: "text/html" } },
          (err, r) => {
            frag = !err && r && r.status >= 200 && r.status < 300 ? _parseSccDetailHtml(r.responseText) : null;
            step();
          }
        );
        gmJsonGet(infoUrl, (err, d) => {
          info = !err && d && Array.isArray(d.features) && d.features[0] ? d.features[0].properties || null : null;
          step();
        });
        gmJsonGet(docsUrl, (err, d) => {
          docs = err ? null : _parseSccDocs(d);
          step();
        });
      },
      (err, v2) => cb(err ? null : v2)
    );
  }
  function _onSccPopupOpen(e) {
    const el = e.popup && e.popup.getElement && e.popup.getElement();
    const slot = el && el.querySelector(".dw-scc-detail");
    if (!slot || slot.dataset.dwDone) return;
    slot.dataset.dwDone = "1";
    fetchSccDetail(slot.dataset.sccKind, slot.dataset.sccId, (detail) => {
      if (!slot.isConnected) return;
      slot.innerHTML = _renderSccDetail(detail);
    });
  }
  function _formatSccPopup(p, kind, live) {
    const meta = _KIND[kind];
    const rows = [];
    rows.push(
      esc`<div class="dw-scc-pop-hd"><b>${p.ram_id || "Application"}</b>` + esc` <span class="dw-scc-sub">${meta.label} application</span></div>`
    );
    const cat = String(p.category_desc || "").trim();
    const grp = String(p.group_desc || "").trim();
    if (cat || grp) {
      rows.push(esc`<div>${cat || grp}` + (cat && grp && grp !== cat ? esc` <span class="dw-scc-sub">(${grp})</span>` : "") + "</div>");
    }
    const desc = _clip(p.description, 300);
    if (desc) rows.push(esc`<div class="dw-scc-pop-desc">${desc}</div>`);
    const bits = [];
    if (p.d_date_rec) bits.push("Lodged " + _fmtSccDate(p.d_date_rec));
    if (!live && p.d_decision_made)
      bits.push("Decided " + _fmtSccDate(p.d_decision_made));
    const status = live ? p.progress || "In Progress" : p.decision || "";
    if (status) bits.push(status);
    if (bits.length)
      rows.push(esc`<div class="dw-scc-sub">${bits.join(" · ")}</div>`);
    const lvl = String(p.assessment_level || "").trim();
    if (lvl && lvl.toLowerCase() !== "other")
      rows.push(esc`<div class="dw-scc-sub">Assessment: ${lvl}</div>`);
    const id = String(p.ram_id || "").trim();
    if (_deviDetailUrl(kind, id)) {
      rows.push(
        `<div class="dw-scc-detail" data-scc-kind="${kind}" data-scc-id="${_escHtml(id)}"><span class="dw-scc-sub">Loading Development.i detail…</span></div>`
      );
    }
    const links = [];
    if (/notification/i.test(String(p.progress || ""))) {
      links.push(
        `<a class="dw-scc-link dw-scc-link--notif" href="${_escHtml(CFG.SCC_SUBMISSION_URL)}" target="_blank" rel="noreferrer">Make a submission ↗</a>`
      );
    }
    const url = _deviAppUrl(kind, p.ram_id);
    if (url) {
      links.push(
        `<a class="dw-scc-link" href="${_escHtml(url)}" target="_blank" rel="noreferrer">Open in Development.i ↗</a>`
      );
    }
    const report = _deviReportUrl(kind, p.ram_id);
    if (report) {
      links.push(
        `<a class="dw-scc-link" href="${_escHtml(report)}" target="_blank" rel="noreferrer">Report PDF ↗</a>`
      );
    }
    if (links.length) {
      rows.push(`<div class="dw-scc-links">${links.join(" ")}</div>`);
    }
    return `<div class="dw-scc-pop">${rows.join("")}</div>`;
  }
  function _makeSubLayer(kind, live) {
    const meta = _KIND[kind];
    return makeArcgisQueryLayer({
      label: `SCC ${meta.label} (${live ? "current" : "decided"})`,
      pane: PANE,
      paneZIndex: PANE_Z,
      // In-progress sets are small council-wide (~600–3500 features);
      // decided sets run to 190k, so those wait for street-level zoom.
      minZoom: live ? 13 : 16,
      queryUrl: `${CFG.SCC_APPS_SERVICE}/${live ? meta.liveId : meta.pastId}/query`,
      where: "1=1",
      outFields: _APP_FIELDS,
      orderBy: "d_date_rec DESC",
      featureKey: _sccFeatureKey,
      pointToLayer: (f, latlng) => L.circleMarker(latlng, {
        pane: PANE,
        radius: (live ? 6 : 4) * (_isTouch() ? 1.7 : 1),
        color: live ? "#ffffff" : meta.color,
        weight: (live ? 1.5 : 1) * (_isTouch() ? 1.5 : 1),
        opacity: live ? 0.9 : 0.5,
        fillColor: meta.color,
        fillOpacity: live ? 0.85 : 0.35,
        // Keep marker taps OURS: without this the click re-fires
        // on the map and the site opens its add-point popup on
        // top of the application popup.
        bubblingMouseEvents: false
      }),
      tipClass: "dw-scc-tip",
      // Touch has no hover — a bound tooltip would open on tap,
      // stacking on the popup. The popup is the single touch surface.
      tooltip: _isTouch() ? null : (p) => _formatSccTooltip(p, kind, live),
      popup: (p) => _formatSccPopup(p, kind, live),
      popupOpts: { maxWidth: 320, className: "dw-scc-pop-wrap" },
      attribution: 'Applications &copy; <a href="https://developmenti.sunshinecoast.qld.gov.au/" target="_blank" rel="noreferrer">Sunshine Coast Council</a>'
    }, gmJsonGet);
  }
  function _formatNotifTooltip(p) {
    const lines = [
      esc`<span class="dw-scc-tip-hd"><b>${p.application_number || "Application"}</b>` + '<span class="dw-scc-chip dw-scc-chip--notif">On public notification</span></span>'
    ];
    const desc = _clip(p.description, 90);
    if (desc) lines.push(esc`<span class="dw-scc-sub">${desc}</span>`);
    const alertMs = Date.parse(p.alertDate || "") || 0;
    if (alertMs) {
      lines.push(esc`<span class="dw-scc-sub">Submissions invited — listed ${_fmtSccDate(alertMs)}</span>`);
    }
    return lines.join("<br>");
  }
  function _notifPopupProps(p) {
    return {
      ram_id: p.application_number,
      group_desc: p.group_desc || p.application_type,
      category_desc: p.category_desc,
      description: p.description,
      progress: "In Progress — On Public Notification",
      assessment_level: p.assessment_level,
      d_date_rec: Date.parse(p.date_received || "") || null
    };
  }
  function _makeNotifyingLayer() {
    return makeArcgisQueryLayer({
      label: "SCC notifying applications",
      pane: PANE,
      paneZIndex: PANE_Z,
      minZoom: 10,
      buildRequest: (bbox) => ({
        url: CFG.SCC_DEVI_BASE + "/Geo/GetApplicationFilterResults",
        gmOpts: {
          method: "POST",
          data: JSON.stringify(_deviFilterBody({
            progress: "notification",
            bbox,
            includeBA: false,
            includePlumb: false
          })),
          headers: { "Content-Type": "application/json" }
        }
      }),
      transform: (data) => ({
        type: "FeatureCollection",
        features: _dedupeDeviFeatures(data)
      }),
      featureKey: _sccFeatureKey,
      pointToLayer: (f, latlng) => L.circleMarker(latlng, {
        pane: PANE,
        radius: 8 * (_isTouch() ? 1.7 : 1),
        color: "#ffffff",
        weight: 2 * (_isTouch() ? 1.5 : 1),
        opacity: 0.95,
        fillColor: "#dc2626",
        fillOpacity: 0.9,
        bubblingMouseEvents: false
      }),
      tipClass: "dw-scc-tip",
      tooltip: _isTouch() ? null : (p) => _formatNotifTooltip(p),
      popup: (p) => _formatSccPopup(_notifPopupProps(p), "DA", true),
      popupOpts: { maxWidth: 320, className: "dw-scc-pop-wrap" },
      attribution: 'Applications &copy; <a href="https://developmenti.sunshinecoast.qld.gov.au/" target="_blank" rel="noreferrer">Sunshine Coast Council</a>'
    }, gmJsonGet);
  }
  function _sccDefaultState() {
    return { DA: true, BA: true, PL: true, live: true, past: false, notif: true };
  }
  function _sccLoadState() {
    const state = _sccDefaultState();
    try {
      const saved = JSON.parse(GM_getValue(CFG.SCC_APPS_STATE_KEY, "{}"));
      for (const k of Object.keys(state)) {
        if (typeof saved[k] === "boolean") state[k] = saved[k];
      }
    } catch (_) {
    }
    return state;
  }
  function _sccSaveState(state) {
    try {
      GM_setValue(CFG.SCC_APPS_STATE_KEY, JSON.stringify(state));
    } catch (_) {
    }
  }
  function _buildSccPanel(state, onChange) {
    const el = document.createElement("div");
    el.className = "dw-scc-panel";
    el.innerHTML = '<div class="dw-scc-panel-hd">SCC Applications</div>' + Object.keys(_KIND).map((kind) => {
      const m = _KIND[kind];
      return `<div class="dw-scc-row"><label><input type="checkbox" data-key="${kind}"><span class="dw-scc-dot" style="background:${m.color}"></span>${m.label}</label></div>`;
    }).join("") + '<div class="dw-scc-row dw-scc-status"><span class="dw-scc-row-label">Status</span><label><input type="checkbox" data-key="live"> current</label><label><input type="checkbox" data-key="past"> decided</label></div><div class="dw-scc-row dw-scc-notif-row"><label><input type="checkbox" data-key="notif"><span class="dw-scc-dot" style="background:#dc2626"></span>on public notification</label></div><div class="dw-scc-hint">decided sets appear from zoom 16</div>';
    el.querySelectorAll("input[data-key]").forEach((cb) => {
      cb.checked = !!state[cb.dataset.key];
      cb.addEventListener("change", () => onChange(cb.dataset.key, cb.checked));
    });
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
    return el;
  }
  var _SccAppsLayer = null;
  function _getSccAppsLayerClass() {
    if (_SccAppsLayer) return _SccAppsLayer;
    _SccAppsLayer = L.LayerGroup.extend({
      initialize() {
        L.LayerGroup.prototype.initialize.call(this, []);
        this._subs = {};
        this._panel = null;
        this._state = _sccLoadState();
      },
      onAdd(map) {
        L.LayerGroup.prototype.onAdd.call(this, map);
        this._syncSubs();
        this._panel = _buildSccPanel(this._state, (key, on) => {
          this._state[key] = on;
          _sccSaveState(this._state);
          this._syncSubs();
        });
        map.getContainer().appendChild(this._panel);
        map.on("popupopen", _onSccPopupOpen);
      },
      onRemove(map) {
        map.off("popupopen", _onSccPopupOpen);
        if (this._panel) {
          this._panel.remove();
          this._panel = null;
        }
        L.LayerGroup.prototype.onRemove.call(this, map);
      },
      _syncSubs() {
        const want = {};
        for (const kind of Object.keys(_KIND)) {
          for (const phase of ["live", "past"]) {
            want[kind + "_" + phase] = !!(this._state[kind] && this._state[phase]);
          }
        }
        want.notif = !!this._state.notif;
        for (const key of Object.keys(want)) {
          const on = want[key];
          let sub = this._subs[key];
          if (on && !sub) {
            sub = this._subs[key] = key === "notif" ? _makeNotifyingLayer() : _makeSubLayer(
              key.split("_")[0],
              key.split("_")[1] === "live"
            );
          }
          if (!sub) continue;
          if (on && !this.hasLayer(sub)) this.addLayer(sub);
          else if (!on && this.hasLayer(sub)) this.removeLayer(sub);
        }
      }
    });
    return _SccAppsLayer;
  }
  var SccApplicationsLayerProvider = class extends LayerProvider {
    create() {
      const Cls = _getSccAppsLayerClass();
      return new Cls();
    }
  };

  // src/providers/geocaching.js
  var GeocachingLayerProvider = class extends LayerProvider {
    create() {
      const MIN_ZOOM = 10;
      const FETCH_MAX_Z = 13;
      const DEBOUNCE_MS = 500;
      const MAX_TILES2 = 64;
      const TYPE_LABELS2 = {
        2: "T",
        3: "M",
        8: "?",
        5: "L",
        6: "E",
        11: "C",
        137: "E",
        1858: "W",
        4: "V",
        13: "C"
      };
      const TYPE_COLOR = {
        2: "#1f8e3e",
        3: "#fcb900",
        8: "#1e3fae",
        5: "#5b2a86",
        6: "#d33a3a",
        11: "#444",
        137: "#7d5a2a",
        1858: "#2aa198",
        4: "#888",
        13: "#d33a3a"
      };
      const detailsCache = /* @__PURE__ */ new Map();
      const tileCache = /* @__PURE__ */ new Map();
      const TILE_CACHE_MAX3 = 64;
      let subdomainIdx = 0;
      function nextSubdomain() {
        const list = CFG.GEOCACHING_TILE_SUBDOMAINS;
        const s = list[subdomainIdx % list.length];
        subdomainIdx++;
        return s;
      }
      function visibleTiles(map) {
        const z = Math.min(Math.floor(map.getZoom()), FETCH_MAX_Z);
        const b = map.getBounds();
        const n = Math.pow(2, z);
        const lngToTx = (lng) => Math.floor((lng + 180) / 360 * n);
        const latToTy = (lat) => {
          const r = lat * Math.PI / 180;
          return Math.floor(
            (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n
          );
        };
        const yMin = Math.max(0, latToTy(b.getNorth()));
        const yMax = Math.min(n - 1, latToTy(b.getSouth()));
        const xStart = lngToTx(b.getWest());
        let xCount = lngToTx(b.getEast()) - xStart + 1;
        if (xCount <= 0) xCount += n;
        xCount = Math.min(xCount, n);
        const tiles = [];
        for (let i = 0; i < xCount; i++) {
          const x = ((xStart + i) % n + n) % n;
          for (let y = yMin; y <= yMax; y++) {
            tiles.push({ z, x, y });
          }
        }
        return tiles;
      }
      const IS_TOUCH = L.Browser.mobile || window.matchMedia && window.matchMedia("(hover: none)").matches;
      const HIT_PX = IS_TOUCH ? 40 : 28;
      function buildHitIcon() {
        return L.divIcon({
          className: "dw-geo-icon",
          html: `<div style="width:${HIT_PX}px;height:${HIT_PX}px;background:transparent;cursor:pointer;"></div>`,
          iconSize: [HIT_PX, HIT_PX],
          iconAnchor: [HIT_PX / 2, HIT_PX / 2]
        });
      }
      function buildPinIcon(typeId, fill, opacity, favs) {
        const label = TYPE_LABELS2[typeId] || "G";
        const favBadge = favs > 0 ? `<div style="position:absolute;top:-6px;right:-8px;background:#d33;color:#fff;font:bold 9px/1 sans-serif;padding:2px 4px;border-radius:8px;border:1px solid #fff;white-space:nowrap;box-shadow:0 0 2px rgba(0,0,0,.45);pointer-events:none;">♥${favs > 99 ? "99+" : favs}</div>` : "";
        const html = `<div style="position:relative;width:20px;height:20px;overflow:visible;cursor:pointer;"><div style="background:${fill};color:#fff;opacity:${opacity};width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:bold 11px/1 sans-serif;border:1px solid #222;box-shadow:0 0 1px rgba(0,0,0,.6);">${label}</div>` + favBadge + `</div>`;
        return L.divIcon({
          className: "dw-geo-icon",
          html,
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        });
      }
      function pinForCode(code) {
        const row = detailsCache.get(code);
        if (!row) return buildPinIcon(2, TYPE_COLOR[2], 1, 0);
        const typeId = row.type && row.type.value || 2;
        const disabled = !row.available;
        return buildPinIcon(
          typeId,
          disabled ? "#888" : TYPE_COLOR[typeId] || "#1f8e3e",
          disabled ? 0.6 : 1,
          parseInt(row.fp, 10) || 0
        );
      }
      const GeoLayer = L.Layer.extend({
        initialize() {
          this._group = null;
          this._tiles = null;
          this._debounce = null;
          this._gen = 0;
          this._inflight = /* @__PURE__ */ new Set();
          this._byCode = /* @__PURE__ */ new Map();
          this._tileGroups = /* @__PURE__ */ new Map();
          this._pinMode = null;
        },
        onAdd(map) {
          if (!map.getPane("dwGeocachingTilePane")) {
            map.createPane("dwGeocachingTilePane");
            map.getPane("dwGeocachingTilePane").style.zIndex = "440";
          }
          if (!map.getPane("dwGeocachingPane")) {
            map.createPane("dwGeocachingPane");
            map.getPane("dwGeocachingPane").style.zIndex = "445";
          }
          this._tiles = L.tileLayer(CFG.GEOCACHING_PUBLIC_PNG, {
            pane: "dwGeocachingTilePane",
            subdomains: CFG.GEOCACHING_TILE_SUBDOMAINS,
            minZoom: MIN_ZOOM,
            maxNativeZoom: FETCH_MAX_Z,
            // Hide the raster past its native zoom instead of
            // CSS-stretching it — overzoomed bitmap icons blow
            // up big and blurry. z14+ uses crisp DOM pins (see
            // the zoom-staged visuals note above).
            maxZoom: FETCH_MAX_Z,
            tileSize: 256,
            // map.png sends NO Access-Control-Allow-Origin, so
            // a CORS-enabled <img> (crossOrigin:true) fails its
            // check in a real browser and renders NOTHING —
            // every other raster endpoint we use serves ACAO;
            // this one doesn't. We never read these pixels, so
            // a plain <img> is correct. (The e2e harness can't
            // catch this class of bug: it launches Chromium
            // with --disable-web-security, which masks CORS —
            // the same blind spot that hid the Strava
            // crossOrigin breakage.)
            crossOrigin: false,
            attribution: 'Caches © <a href="https://www.geocaching.com" target="_blank" rel="noreferrer">Geocaching.com</a>'
          }).addTo(map);
          this._group = L.layerGroup().addTo(map);
          this._fetchSoon();
          map.on("moveend zoomend", this._onViewChange, this);
        },
        onRemove(map) {
          clearTimeout(this._debounce);
          this._debounce = null;
          map.off("moveend zoomend", this._onViewChange, this);
          for (const h of this._inflight) gmCancel(h);
          this._inflight.clear();
          if (this._tiles) {
            this._tiles.remove();
            this._tiles = null;
          }
          if (this._group) {
            this._group.remove();
            this._group = null;
          }
          this._tileGroups.clear();
          this._byCode.clear();
        },
        _onViewChange() {
          this._fetchSoon();
        },
        _fetchSoon() {
          clearTimeout(this._debounce);
          this._debounce = setTimeout(() => this._fetch(), DEBOUNCE_MS);
        },
        _fetch() {
          const map = this._map;
          if (!map || !this._group) return;
          if (map.getZoom() < MIN_ZOOM) {
            this._gen++;
            for (const h of this._inflight) gmCancel(h);
            this._inflight.clear();
            this._group.clearLayers();
            this._tileGroups.clear();
            this._byCode.clear();
            return;
          }
          const myGen = ++this._gen;
          for (const h of this._inflight) gmCancel(h);
          this._inflight.clear();
          const tiles = visibleTiles(map);
          if (tiles.length > MAX_TILES2) {
            return;
          }
          const pinMode = map.getZoom() > FETCH_MAX_Z;
          if (this._pinMode !== pinMode) {
            this._group.clearLayers();
            this._tileGroups.clear();
            this._byCode.clear();
            this._pinMode = pinMode;
          }
          const visKeys = new Set(
            tiles.map((t) => `${t.z}/${t.x}/${t.y}`)
          );
          for (const [key, rec] of this._tileGroups) {
            if (visKeys.has(key)) continue;
            this._group.removeLayer(rec.group);
            for (const code of rec.codes) this._byCode.delete(code);
            this._tileGroups.delete(key);
          }
          for (const t of tiles) {
            const key = `${t.z}/${t.x}/${t.y}`;
            if (this._tileGroups.has(key)) continue;
            const cached = tileCache.get(key);
            if (cached) {
              this._renderTile(t, cached);
              continue;
            }
            this._fetchTile(t, myGen, key);
          }
        },
        _fetchTile(t, myGen, key) {
          this._getInfo(t, myGen, key, true);
        },
        _tileUrl(template, t) {
          return template.replace("{s}", nextSubdomain()).replace("{x}", String(t.x)).replace("{y}", String(t.y)).replace("{z}", String(t.z));
        },
        _getInfo(t, myGen, key, allowWarm) {
          const url = this._tileUrl(CFG.GEOCACHING_PUBLIC_INFO, t);
          const handle = gmJsonGet(url, {
            headers: {
              "Accept": "application/json",
              "Referer": "https://www.geocaching.com/play/map"
            },
            timeout: 15e3
          }, (err, data, raw) => {
            this._inflight.delete(handle);
            if (myGen !== this._gen || !this._group) return;
            if (!err && data) {
              tileCache.set(key, data);
              if (tileCache.size > TILE_CACHE_MAX3) {
                const first = tileCache.keys().next().value;
                tileCache.delete(first);
              }
              this._renderTile(t, data);
              return;
            }
            const status = raw && raw.status;
            if (status === 204 && allowWarm) {
              this._warmThenRetry(t, myGen, key);
            }
          });
          this._inflight.add(handle);
        },
        _warmThenRetry(t, myGen, key) {
          const url = this._tileUrl(CFG.GEOCACHING_PUBLIC_PNG, t);
          const warm = gmGet(url, {
            headers: { "Referer": "https://www.geocaching.com/play/map" },
            timeout: 15e3
          }, () => {
            this._inflight.delete(warm);
            if (myGen !== this._gen || !this._group) return;
            this._getInfo(t, myGen, key, false);
          });
          this._inflight.add(warm);
        },
        _renderTile(t, grid) {
          if (!this._group) return;
          if (!grid || !Array.isArray(grid.keys)) return;
          const tileKey2 = `${t.z}/${t.x}/${t.y}`;
          if (this._tileGroups.has(tileKey2)) return;
          const zoom = this._map ? this._map.getZoom() : 0;
          if (zoom < MIN_ZOOM || zoom > FETCH_MAX_Z !== this._pinMode) return;
          const pinMode = this._pinMode;
          const tileGroup = L.layerGroup();
          const tileCodes = [];
          const newCodes = [];
          const data = grid.data || {};
          for (const k of grid.keys) {
            if (!k) continue;
            const m = /^\((\d+),\s*(\d+)\)$/.exec(k);
            if (!m) continue;
            const cx = +m[1], cy = +m[2];
            const raw = data[k];
            const entries = Array.isArray(raw) ? raw : raw && raw.i ? [raw] : [];
            for (const entry of entries) {
              if (!entry || !entry.i) continue;
              const code = entry.i;
              if (!/^GC[0-9A-Z]+$/.test(code)) continue;
              if (this._byCode.has(code)) continue;
              newCodes.push(code);
              const [lat, lon] = utfGridCellToLatLng(t.z, t.x, t.y, cx, cy);
              const name = entry.n || code;
              const marker = L.marker([lat, lon], {
                icon: pinMode ? pinForCode(code) : buildHitIcon(),
                pane: "dwGeocachingPane",
                interactive: true
              }).bindTooltip(
                `<b>${_escHtml(name)}</b><br><span class="dw-cad-sub">${_escHtml(code)} · <i>click for details</i></span>`,
                { className: "dw-flight-tip", sticky: true }
              );
              marker._dwData = {
                kind: "geocache",
                code,
                name,
                color: TYPE_COLOR[2],
                url: `https://www.geocaching.com/geocache/${code}`
              };
              marker.on("add", () => {
                const el = marker._icon;
                if (!el || el._dwStopWired) return;
                el._dwStopWired = true;
                L.DomEvent.disableClickPropagation(el);
                L.DomEvent.on(el, "click", (ev) => {
                  L.DomEvent.stop(ev);
                  this._onClick(marker, code);
                });
                L.DomEvent.on(
                  el,
                  "contextmenu touchend",
                  L.DomEvent.stopPropagation
                );
              });
              marker.addTo(tileGroup);
              this._byCode.set(code, marker);
              tileCodes.push(code);
            }
          }
          tileGroup.addTo(this._group);
          this._tileGroups.set(tileKey2, { group: tileGroup, codes: tileCodes });
          if (pinMode) {
            let budget = 40;
            for (const code of newCodes) {
              if (detailsCache.has(code)) continue;
              if (budget-- <= 0) break;
              this._fetchDetails(code, (row) => {
                const mk = this._byCode.get(code);
                if (!row || !mk) return;
                this._applyDetails(mk, code, row, { open: false });
              });
            }
          }
        },
        // Fetch + cache map.details for one cache. cb(row|null) —
        // null means error or no data (caller decides fallback).
        _fetchDetails(code, cb) {
          const url = CFG.GEOCACHING_PUBLIC_DETAILS + code;
          gmJsonGet(url, {
            headers: {
              "Accept": "application/json",
              "Referer": "https://www.geocaching.com/play/map"
            },
            timeout: 1e4
          }, (err, data) => {
            if (err || !data || data.status !== "success") {
              cb(null);
              return;
            }
            const row = data.data && data.data[0] || null;
            if (row) detailsCache.set(code, row);
            cb(row);
          });
        },
        _onClick(marker, code) {
          const showOpts = IS_TOUCH ? { open: false, popup: true } : { open: true };
          const cached = detailsCache.get(code);
          if (cached) {
            this._applyDetails(marker, code, cached, showOpts);
            return;
          }
          this._fetchDetails(code, (row) => {
            if (!row) {
              window.open(
                `https://www.geocaching.com/geocache/${code}`,
                "_blank",
                "noopener,noreferrer"
              );
              return;
            }
            this._applyDetails(marker, code, row, showOpts);
          });
        },
        // Pull the display fields out of a map.details row once, so the
        // tooltip and the touch popup format identically.
        _detailFields(row) {
          const typeId = row.type && row.type.value || 2;
          return {
            typeId,
            disabled: !row.available,
            favs: parseInt(row.fp, 10) || 0,
            premium: !!row.subrOnly,
            name: row.name || "",
            diff: row.difficulty && row.difficulty.value || row.difficulty && row.difficulty.text || "?",
            terr: row.terrain && row.terrain.value || row.terrain && row.terrain.text || "?",
            size: row.container && row.container.text || "",
            owner: row.owner && row.owner.text || "",
            typeText: row.type && row.type.text || ""
          };
        },
        // Touch-only: an anchored popup with the cache stats + a button
        // to open the full geocaching.com listing. Tapping the icon no
        // longer jumps straight to the (often paywalled) listing.
        _openDetailPopup(marker, code, row) {
          if (!this._map) return;
          const f = this._detailFields(row);
          const el = document.createElement("div");
          el.className = "dw-geo-pop";
          el.innerHTML = `<div class="dw-geo-pop-hd"><b>${_escHtml(f.name || code)}</b>` + (f.disabled ? ` <i>(disabled)</i>` : "") + (f.premium ? ` <span class="dw-geo-pmo">🔒 Premium</span>` : "") + `</div><div class="dw-geo-pop-sub">${_escHtml(code)} · D ${_escHtml(String(f.diff))} / T ${_escHtml(String(f.terr))}` + (f.size ? " · " + _escHtml(String(f.size)) : "") + (f.favs ? ` · ♥ ${f.favs}` : "") + (f.typeText ? " · " + _escHtml(f.typeText) : "") + `</div>` + (f.owner ? `<div class="dw-geo-pop-owner">by ${_escHtml(f.owner)}</div>` : "") + (f.premium ? `<div class="dw-geo-pop-note">Full listing needs geocaching.com Premium</div>` : "") + `<button type="button" class="dw-geo-pop-open">View full listing ↗</button>`;
          L.DomEvent.disableClickPropagation(el);
          el.querySelector(".dw-geo-pop-open").addEventListener("click", (ev) => {
            L.DomEvent.stop(ev);
            window.open(
              `https://www.geocaching.com/geocache/${code}`,
              "_blank",
              "noopener,noreferrer"
            );
          });
          marker.closeTooltip && marker.closeTooltip();
          L.popup({ className: "dw-geo-popup", offset: [0, -6], autoPan: true }).setLatLng(marker.getLatLng()).setContent(el).openOn(this._map);
        },
        _applyDetails(marker, code, row, opts) {
          const typeId = row.type && row.type.value || 2;
          const color = TYPE_COLOR[typeId] || "#1f8e3e";
          const disabled = !row.available;
          const fill = disabled ? "#888" : color;
          const favs = parseInt(row.fp, 10) || 0;
          if (this._map && this._map.getZoom() > FETCH_MAX_Z && marker.setIcon) {
            marker.setIcon(pinForCode(code));
          }
          const name = row.name || code;
          const diff = row.difficulty && row.difficulty.value || row.difficulty && row.difficulty.text || "?";
          const terr = row.terrain && row.terrain.value || row.terrain && row.terrain.text || "?";
          const size = row.container && row.container.text || "";
          const owner = row.owner && row.owner.text || "";
          const typeText = row.type && row.type.text || "";
          const premium = !!row.subrOnly;
          marker._dwData = Object.assign(marker._dwData || {}, {
            color: fill,
            disabled,
            label: TYPE_LABELS2[typeId] || "G",
            diff,
            terr,
            size,
            owner,
            favs,
            typeText,
            premium
          });
          if (marker.setTooltipContent) {
            marker.setTooltipContent(
              `<b>${_escHtml(name)}</b>` + (disabled ? " <i>(disabled)</i>" : "") + (premium ? ` <span class="dw-geo-pmo" title="Premium Member Only on geocaching.com — basic info shown here">🔒 Premium</span>` : "") + `<br><span class="dw-cad-sub">${_escHtml(code)} · D ${diff} / T ${terr}` + (size ? " · " + _escHtml(String(size)) : "") + (favs ? ` · ♥ ${favs}` : "") + (typeText ? " · " + _escHtml(typeText) : "") + (owner ? "<br>by " + _escHtml(owner) : "") + (premium ? `<br><i>Full listing needs geocaching.com Premium</i>` : "") + `</span>`
            );
          }
          if (opts && opts.open) {
            window.open(
              `https://www.geocaching.com/geocache/${code}`,
              "_blank",
              "noopener,noreferrer"
            );
          }
          if (opts && opts.popup) {
            this._openDetailPopup(marker, code, row);
          }
        },
        getAttribution() {
          return 'Caches © <a href="https://www.geocaching.com" target="_blank" rel="noreferrer">Geocaching.com</a>';
        }
      });
      return new GeoLayer();
    }
  };

  // src/layers/vector-tile-layer.js
  var RETRY_MS = [3e3, 1e4, 3e4];
  var isTemporary = (err, r) => !/^retry-after:/im.test(r?.responseHeaders || "") && (r?.status ? r.status === 408 || r.status >= 500 : !!err);
  function makeVectorTileLayer(opts) {
    const debounceMs = opts.debounceMs || 400;
    const timeoutMs = opts.timeoutMs || 2e4;
    const padBounds = opts.padBounds || 0;
    const maxNativeZoom = opts.maxNativeZoom || 16;
    const maxTiles = opts.maxTiles || 60;
    const Layer = L.Layer.extend({
      initialize() {
        this._group = null;
        this._debounce = null;
        this._retryTimer = null;
        this._lastKey = null;
        this._gen = 0;
        this._inflight = /* @__PURE__ */ new Map();
        this._tileEls = /* @__PURE__ */ new Map();
      },
      onAdd(map) {
        if (!map.getPane(opts.pane)) {
          map.createPane(opts.pane);
          map.getPane(opts.pane).style.zIndex = String(opts.paneZIndex);
        }
        this._group = L.layerGroup().addTo(map);
        if (opts.onAdd) opts.onAdd(this, map);
        this._fetch();
        map.on("moveend zoomend", this._onViewChange, this);
      },
      onRemove(map) {
        clearTimeout(this._debounce);
        this._debounce = null;
        this._gen++;
        this._lastKey = null;
        this._cancel();
        map.off("moveend zoomend", this._onViewChange, this);
        if (opts.onRemove) opts.onRemove(this, map);
        if (this._group) {
          this._group.remove();
          this._group = null;
        }
        this._tileEls.clear();
      },
      _cacheTile(tk, els) {
        const TILE_EL_MAX = 256;
        this._tileEls.set(tk, els);
        if (this._tileEls.size > TILE_EL_MAX) {
          const oldest = this._tileEls.keys().next().value;
          this._tileEls.delete(oldest);
        }
      },
      _onViewChange() {
        clearTimeout(this._debounce);
        clearTimeout(this._retryTimer);
        if (this._map && this._map.getZoom() < opts.minZoom) {
          this._fetch();
          return;
        }
        this._debounce = setTimeout(() => this._fetch(), debounceMs);
      },
      // Fetch again from scratch, e.g. once a source that was not ready is.
      refresh() {
        this._cancel();
        this._lastKey = null;
        this._fetch();
      },
      _cancel(keep) {
        clearTimeout(this._retryTimer);
        for (const [key, request] of this._inflight) {
          if (keep?.has(key)) continue;
          this._inflight.delete(key);
          gmCancel(request.handle);
        }
      },
      _fetch(retries = 0, only = null) {
        const map = this._map;
        if (!map || !this._group) return;
        if (opts.isReady && !opts.isReady()) return;
        const vz = map.getZoom();
        if (vz < opts.minZoom) {
          this._gen++;
          this._group.clearLayers();
          this._lastKey = null;
          this._cancel();
          return;
        }
        const tz = Math.min(Math.floor(vz), maxNativeZoom);
        const n = Math.pow(2, tz);
        const b = padBounds ? map.getBounds().pad(padBounds) : map.getBounds();
        const lon2t = (lon) => Math.floor((lon + 180) / 360 * n);
        const lat2t = (lat) => {
          const r = lat * Math.PI / 180;
          return Math.floor(
            (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n
          );
        };
        const x0 = Math.max(0, lon2t(b.getWest()));
        const x1 = Math.min(n - 1, lon2t(b.getEast()));
        const y0 = Math.max(0, lat2t(b.getNorth()));
        const y1 = Math.min(n - 1, lat2t(b.getSouth()));
        const key = `${tz}:${x0},${y0},${x1},${y1}`;
        if (key === this._lastKey) return;
        const coords = [];
        for (let x = x0; x <= x1; x++)
          for (let y = y0; y <= y1; y++) coords.push([x, y]);
        if (coords.length > maxTiles) {
          this._gen++;
          this._cancel();
          this._group.clearLayers();
          this._lastKey = null;
          console.warn(`[CustomTiles] ${opts.label}: ${coords.length} tiles exceeds cap ${maxTiles}, skipping`);
          return;
        }
        const myGen = ++this._gen;
        this._lastKey = key;
        const need = [];
        for (const [x, y] of coords) {
          const tk = `${tz}/${x}/${y}`;
          const cached = this._tileEls.get(tk);
          if (!cached) {
            if (!only || only.has(tk)) need.push([x, y, tk]);
            continue;
          }
          this._tileEls.delete(tk);
          this._tileEls.set(tk, cached);
        }
        this._cancel(new Set(need.map(([, , tk]) => tk)));
        let pending = need.length;
        let failedCount = 0;
        const retryable = /* @__PURE__ */ new Set();
        const finish = () => {
          if (myGen !== this._gen || !this._group) return;
          if (failedCount || coords.some(([x, y]) => !this._tileEls.has(`${tz}/${x}/${y}`))) this._lastKey = null;
          if (retryable.size && retries < RETRY_MS.length)
            this._retryTimer = setTimeout(() => this._fetch(retries + 1, retryable), RETRY_MS[retries]);
          if (retries && failedCount === need.length) return;
          const elements = [];
          for (const [x, y] of coords) {
            const arr = this._tileEls.get(`${tz}/${x}/${y}`);
            if (arr) for (const e of arr) elements.push(e);
          }
          const wayIds = /* @__PURE__ */ new Set();
          for (const el of elements)
            if (el.type === "way" && el._id) wayIds.add(el._id);
          const seenNode = /* @__PURE__ */ new Set();
          const out = elements.filter((el) => {
            if (el.type === "node" && el._id) {
              if (wayIds.has(el._id) || seenNode.has(el._id)) return false;
              seenNode.add(el._id);
            }
            return true;
          });
          this._group.clearLayers();
          opts.render(this._group, out, tz);
        };
        if (!pending) {
          finish();
          return;
        }
        const complete = (failed, retryKey) => {
          if (failed) failedCount++;
          if (retryKey) retryable.add(retryKey);
          if (--pending === 0) finish();
        };
        for (const [x, y, tk] of need) {
          const previous = this._inflight.get(tk);
          if (previous) {
            previous.complete = complete;
            continue;
          }
          const request = { complete };
          this._inflight.set(tk, request);
          const fetchTile2 = opts.fetchTile || ((z, tx, ty, cb) => gmGet(
            opts.tileUrl(z, tx, ty),
            { responseType: "arraybuffer", timeout: timeoutMs },
            cb
          ));
          request.handle = fetchTile2(
            tz,
            x,
            y,
            (err, r) => {
              if (this._inflight.get(tk) !== request || !this._group) return;
              this._inflight.delete(tk);
              let failed = false;
              if (!err && r && r.status === 200 && r.response) {
                const tileEls = [];
                try {
                  const layers = mvtDecode(r.response);
                  for (const layer of layers) {
                    const ext = layer.extent || 4096;
                    for (const f of layer.features) {
                      const props = {};
                      for (let i = 0; i < f.tags.length; i += 2)
                        props[layer.keys[f.tags[i]]] = layer.values[f.tags[i + 1]];
                      const rings = decodeGeometry(f.geom).map((ring) => ring.map((p) => ({
                        lon: (x + p[0] / ext) / n * 360 - 180,
                        lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + p[1] / ext) / n))) * 180 / Math.PI
                      })));
                      const els = opts.toElements(layer.name, props, f.type, rings);
                      if (els) for (const e of els) tileEls.push(e);
                    }
                  }
                  this._cacheTile(tk, tileEls);
                } catch (e) {
                  failed = true;
                }
              } else if (opts.missingIsEmpty && !err && r && (r.status === 404 || r.status === 204)) {
                this._cacheTile(tk, []);
              } else {
                failed = true;
                if (opts.onTileError && !err && r) opts.onTileError(r.status);
              }
              request.complete(failed, failed && isTemporary(err, r) ? tk : null);
            }
          );
        }
      },
      getAttribution() {
        return opts.attribution;
      }
    });
    return new Layer();
  }

  // src/providers/openinframap.js
  function oimIcon(className, glyph, fill, size) {
    size = size || 15;
    return L.divIcon({
      className,
      html: `<svg viewBox="0 0 16 16" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="6.5" fill="${fill}" stroke="#222" stroke-width="1" opacity="0.92"/><text x="8" y="11.5" text-anchor="middle" font-size="9" font-family="sans-serif" fill="#fff">${glyph}</text></svg>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });
  }
  var PowerInfraLayerProvider = class extends LayerProvider {
    create() {
      function fmtVoltage(v2) {
        const n = parseInt(v2, 10) || 0;
        if (!n) return null;
        if (n >= 1e3) {
          const kv = n / 1e3;
          return (Number.isInteger(kv) ? kv : kv.toFixed(1)) + " kV";
        }
        return n + " V";
      }
      function lineColor(voltageStr) {
        const v2 = parseInt(voltageStr, 10) || 0;
        if (v2 >= 3e5) return "#D9534F";
        if (v2 >= 1e5) return "#F0A500";
        if (v2 >= 33e3) return "#FFD93D";
        if (v2 > 0) return "#9CCC65";
        return "#aaa";
      }
      function lineWeight(power, voltageStr) {
        const v2 = parseInt(voltageStr, 10) || 0;
        if (power === "line") return v2 >= 3e5 ? 3 : v2 >= 1e5 ? 2.5 : 2;
        if (power === "cable") return 1.6;
        return 1.2;
      }
      const pointIcon = (g, f, s) => oimIcon("dw-infra-icon", g, f, s || 16);
      function kvToV(v2) {
        const x = parseFloat(v2);
        return x ? String(Math.round(x * 1e3)) : "";
      }
      function fmtMW(v2) {
        const x = parseFloat(v2);
        if (!x) return "";
        return (Number.isInteger(x) ? x : x < 10 ? x.toFixed(2) : x.toFixed(1)) + " MW";
      }
      return makeVectorTileLayer({
        label: "PowerInfra",
        pane: "dwInfraPane",
        paneZIndex: 410,
        minZoom: 9,
        padBounds: 0.1,
        maxNativeZoom: CFG.OIM_MAX_NATIVE_Z,
        attribution: 'Power data © <a href="https://openinframap.org/" target="_blank" rel="noreferrer">OpenInfraMap</a> / <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
        tileUrl: (z, x, y) => `${CFG.OIM_POWER_TILES}/${z}/${x}/${y}.pbf`,
        toElements: (layerName, p, gtype, rings) => {
          if (p.disused) return null;
          if (layerName === "power_line") {
            const t = p.type;
            const power = t === "cable" ? "cable" : t === "minor_line" ? "minor_line" : "line";
            const tags = {
              power,
              voltage: kvToV(p.voltage),
              name: p.name,
              operator: p.operator,
              ref: p.ref
            };
            return rings.map((r) => ({ type: "way", geometry: r, tags }));
          }
          if (layerName === "power_substation") {
            const tags = {
              power: "substation",
              voltage: kvToV(p.voltage),
              name: p.name,
              operator: p.operator
            };
            return rings.map((r) => ({
              type: "way",
              geometry: r,
              tags,
              _id: "sub/" + p.osm_id
            }));
          }
          if (layerName === "power_substation_point") {
            const r = rings[0];
            if (!r || !r.length) return null;
            return [{
              type: "node",
              lat: r[0].lat,
              lon: r[0].lon,
              _id: "sub/" + p.osm_id,
              tags: {
                power: "substation",
                voltage: kvToV(p.voltage),
                name: p.name,
                operator: p.operator
              }
            }];
          }
          if (layerName === "power_plant") {
            const tags = {
              power: "plant",
              "plant:source": p.source,
              "plant:output:electricity": fmtMW(p.output),
              name: p.name,
              operator: p.operator
            };
            return rings.map((r) => ({
              type: "way",
              geometry: r,
              tags,
              _id: "plant/" + p.osm_id
            }));
          }
          if (layerName === "power_plant_point") {
            const r = rings[0];
            if (!r || !r.length) return null;
            return [{
              type: "node",
              lat: r[0].lat,
              lon: r[0].lon,
              _id: "plant/" + p.osm_id,
              tags: {
                power: "plant",
                "plant:source": p.source,
                "plant:output:electricity": fmtMW(p.output),
                name: p.name,
                operator: p.operator
              }
            }];
          }
          if (layerName === "power_generator_area") {
            const tags = {
              power: "generator",
              "generator:source": p.source,
              "generator:output:electricity": fmtMW(p.output),
              name: p.name,
              operator: p.operator
            };
            return rings.map((r) => ({ type: "way", geometry: r, tags }));
          }
          return null;
        },
        render: (group, elements, zoom) => {
          for (const el of elements) {
            const tags = el.tags || {};
            const power = tags.power;
            if (!power) continue;
            const geom = el.geometry || [];
            if (el.type === "way" && geom.length && (power === "line" || power === "minor_line" || power === "cable")) {
              const latlngs = geom.map((g) => [g.lat, g.lon]);
              const color = lineColor(tags.voltage);
              const weight = lineWeight(power, tags.voltage);
              const vLabel2 = fmtVoltage(tags.voltage);
              const tip2 = esc`<b>${vLabel2 || (power === "cable" ? "Underground cable" : "Power line")}</b>` + (tags.name ? esc`<br>${tags.name}` : "") + (tags.operator ? esc`<br>${tags.operator}` : "") + (tags.ref ? esc`<br>Ref: ${tags.ref}` : "");
              L.polyline(latlngs, {
                pane: "dwInfraPane",
                color: "#222",
                weight: weight + 2.5,
                opacity: 0.35,
                interactive: false
              }).addTo(group);
              L.polyline(latlngs, {
                pane: "dwInfraPane",
                color,
                weight,
                opacity: 0.92,
                dashArray: power === "cable" ? "6 4" : null
              }).bindTooltip(tip2, { className: "dw-infra-tip", sticky: true }).addTo(group);
              continue;
            }
            if (el.type === "way" && geom.length && (power === "substation" || power === "plant")) {
              const latlngs = geom.map((g) => [g.lat, g.lon]);
              const isPlant = power === "plant";
              const fill2 = isPlant ? "#9B59B6" : "#F0A500";
              const vLabel2 = fmtVoltage(tags.voltage);
              const tip2 = esc`<b>${tags.name || (isPlant ? "Power plant" : "Substation")}</b>` + (vLabel2 ? esc`<br>${vLabel2}` : "") + (tags.operator ? esc`<br>${tags.operator}` : "") + (tags["plant:source"] ? esc`<br>Source: ${tags["plant:source"]}` : "") + (tags["plant:output:electricity"] ? esc`<br>Output: ${tags["plant:output:electricity"]}` : "");
              L.polygon(latlngs, {
                pane: "dwInfraPane",
                color: fill2,
                weight: 1.5,
                opacity: 0.9,
                fillColor: fill2,
                fillOpacity: 0.2
              }).bindTooltip(tip2, { className: "dw-infra-tip", sticky: true }).addTo(group);
              continue;
            }
            if (el.type === "way" && geom.length && power === "generator" && tags["generator:source"] === "solar") {
              const latlngs = geom.map((g) => [g.lat, g.lon]);
              const tip2 = esc`<b>${tags.name || "Solar farm"}</b>` + (tags["generator:output:electricity"] ? esc`<br>Output: ${tags["generator:output:electricity"]}` : "") + (tags.operator ? esc`<br>${tags.operator}` : "");
              L.polygon(latlngs, {
                pane: "dwInfraPane",
                color: "#F6C90E",
                weight: 1.5,
                opacity: 0.9,
                fillColor: "#F6C90E",
                fillOpacity: 0.25
              }).bindTooltip(tip2, { className: "dw-infra-tip", sticky: true }).addTo(group);
              continue;
            }
            let lat, lon;
            if (el.type === "node") {
              lat = el.lat;
              lon = el.lon;
            } else if (geom.length) {
              let sLat = 0, sLon = 0;
              for (const g of geom) {
                sLat += g.lat;
                sLon += g.lon;
              }
              lat = sLat / geom.length;
              lon = sLon / geom.length;
            } else {
              continue;
            }
            if (!isFinite(lat) || !isFinite(lon)) continue;
            const src = tags["generator:source"] || "";
            let glyph, fill, label;
            if (power === "substation") {
              glyph = "⚡";
              fill = "#F0A500";
              label = tags.name || "Substation";
            } else if (power === "plant") {
              glyph = "⚙";
              fill = "#9B59B6";
              label = tags.name || "Power plant";
            } else if (power === "transformer") {
              glyph = "T";
              fill = "#E67E22";
              label = "Transformer";
            } else if (src === "wind") {
              glyph = "〇";
              fill = "#5B9BD5";
              label = tags.name || "Wind turbine";
            } else if (src === "solar") {
              glyph = "☀";
              fill = "#F6C90E";
              label = tags.name || "Solar generator";
            } else {
              glyph = "⚡";
              fill = "#aaa";
              label = tags.name || power;
            }
            const sz = power === "transformer" ? 12 : 16;
            const vLabel = fmtVoltage(tags.voltage);
            let tip = esc`<b>${label}</b>`;
            if (vLabel) tip += esc`<br>${vLabel}`;
            if (tags.operator) tip += esc`<br>${tags.operator}`;
            if (tags["generator:output:electricity"]) tip += esc`<br>Output: ${tags["generator:output:electricity"]}`;
            if (tags["plant:source"]) tip += esc`<br>Source: ${tags["plant:source"]}`;
            L.marker([lat, lon], { icon: pointIcon(glyph, fill, sz), pane: "dwInfraPane", interactive: true }).bindTooltip(tip, { className: "dw-infra-tip", sticky: true }).addTo(group);
          }
        }
      });
    }
  };
  var TelecomsLayerProvider = class extends LayerProvider {
    create() {
      const dotIcon = (g, f, s) => oimIcon("dw-telecom-icon", g, f, s || 15);
      const DC_FILL = "#00897B";
      const MAST_FILL = "#26A69A";
      return makeVectorTileLayer({
        label: "Telecoms",
        pane: "dwTelecomPane",
        paneZIndex: 409,
        minZoom: 10,
        padBounds: 0.1,
        maxNativeZoom: CFG.OIM_MAX_NATIVE_Z,
        attribution: 'Telecoms data © <a href="https://openinframap.org/" target="_blank" rel="noreferrer">OpenInfraMap</a> / <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
        tileUrl: (z, x, y) => `${CFG.OIM_TELECOM_TILES}/${z}/${x}/${y}.pbf`,
        toElements: (layerName, p, gtype, rings) => {
          if (p.disused) return null;
          if (layerName === "telecoms_data_center") {
            const tags = {
              kind: "datacenter",
              name: p.name,
              operator: p.operator,
              dtype: p.type
            };
            return rings.map((r) => ({
              type: "way",
              geometry: r,
              tags,
              _id: "dc/" + p.osm_id
            }));
          }
          if (layerName === "telecoms_data_center_point") {
            const r = rings[0];
            if (!r || !r.length) return null;
            return [{
              type: "node",
              lat: r[0].lat,
              lon: r[0].lon,
              _id: "dc/" + p.osm_id,
              tags: {
                kind: "datacenter",
                name: p.name,
                operator: p.operator,
                dtype: p.type
              }
            }];
          }
          if (layerName === "telecoms_mast" || layerName === "telecoms_antenna") {
            const r = rings[0];
            if (!r || !r.length) return null;
            return [{
              type: "node",
              lat: r[0].lat,
              lon: r[0].lon,
              tags: {
                kind: layerName === "telecoms_mast" ? "mast" : "antenna",
                name: p.name,
                operator: p.operator
              }
            }];
          }
          return null;
        },
        render: (group, elements) => {
          for (const el of elements) {
            const t = el.tags || {};
            if (el.type === "way" && el.geometry && el.geometry.length) {
              const latlngs = el.geometry.map((g) => [g.lat, g.lon]);
              const tip2 = esc`<b>${t.name || "Telephone exchange / data centre"}</b>` + (t.dtype ? esc`<br>${t.dtype}` : "") + (t.operator ? esc`<br>${t.operator}` : "");
              L.polygon(latlngs, {
                pane: "dwTelecomPane",
                color: DC_FILL,
                weight: 1.5,
                opacity: 0.9,
                fillColor: DC_FILL,
                fillOpacity: 0.2
              }).bindTooltip(tip2, { className: "dw-infra-tip", sticky: true }).addTo(group);
              continue;
            }
            if (el.type !== "node" || !isFinite(el.lat) || !isFinite(el.lon))
              continue;
            let glyph, fill, label;
            if (t.kind === "datacenter") {
              glyph = "▣";
              fill = DC_FILL;
              label = t.name || "Telephone exchange / data centre";
            } else if (t.kind === "mast") {
              glyph = "T";
              fill = MAST_FILL;
              label = t.name || "Comms mast";
            } else {
              glyph = "Y";
              fill = MAST_FILL;
              label = t.name || "Antenna";
            }
            let tip = esc`<b>${label}</b>`;
            if (t.dtype) tip += esc`<br>${t.dtype}`;
            if (t.operator) tip += esc`<br>${t.operator}`;
            L.marker([el.lat, el.lon], {
              icon: dotIcon(glyph, fill, t.kind === "datacenter" ? 16 : 13),
              pane: "dwTelecomPane",
              interactive: true
            }).bindTooltip(tip, { className: "dw-infra-tip", sticky: true }).addTo(group);
          }
        }
      });
    }
  };
  var WaterLayerProvider = class extends LayerProvider {
    create() {
      const dotIcon = (g, f, s) => oimIcon("dw-water-icon", g, f, s || 14);
      const STYLE = {
        plant_water: { fill: "#0277BD", glyph: "≈", label: "Water treatment plant" },
        plant_waste: { fill: "#6D4C41", glyph: "≈", label: "Wastewater plant" },
        reservoir: { fill: "#0288D1", glyph: "R", label: "Reservoir" },
        tower: { fill: "#0288D1", glyph: "T", label: "Water tower" },
        well: { fill: "#0288D1", glyph: "○", label: "Well" },
        pump: { fill: "#00897B", glyph: "P", label: "Pumping station" }
      };
      const WASTE = /waste|sewage|sewer|drain/i;
      return makeVectorTileLayer({
        label: "Water",
        pane: "dwWaterPane",
        paneZIndex: 400,
        minZoom: 10,
        padBounds: 0.1,
        maxNativeZoom: CFG.OIM_MAX_NATIVE_Z,
        attribution: 'Water data © <a href="https://openinframap.org/" target="_blank" rel="noreferrer">OpenInfraMap</a> / <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
        tileUrl: (z, x, y) => `${CFG.OIM_WATER_TILES}/${z}/${x}/${y}.pbf`,
        toElements: (layerName, p, gtype, rings) => {
          if (p.disused) return null;
          const tagsFor = (wk) => ({
            wk,
            name: p.name,
            operator: p.operator,
            substance: p.substance
          });
          const ways = (wk, id) => rings.map((r) => ({
            type: "way",
            geometry: r,
            tags: tagsFor(wk),
            _id: id
          }));
          const point = (wk, id) => {
            const r = rings[0];
            if (!r || !r.length) return null;
            return [{
              type: "node",
              lat: r[0].lat,
              lon: r[0].lon,
              _id: id,
              tags: tagsFor(wk)
            }];
          };
          switch (layerName) {
            case "water_pipeline": {
              const wk = WASTE.test(p.substance || "") ? "pipe_waste" : "pipe_water";
              return rings.map((r) => ({
                type: "way",
                geometry: r,
                tags: tagsFor(wk)
              }));
            }
            case "water_treatment_plant_polygon":
              return ways("plant_water", "wtp/" + p.osm_id);
            case "water_treatment_plant_point":
              return point("plant_water", "wtp/" + p.osm_id);
            case "wastewater_plant_polygon":
              return ways("plant_waste", "wwp/" + p.osm_id);
            case "wastewater_plant_point":
              return point("plant_waste", "wwp/" + p.osm_id);
            case "water_reservoir":
              return ways("reservoir", "res/" + p.osm_id);
            case "water_reservoir_point":
              return point("reservoir", "res/" + p.osm_id);
            case "pumping_station_polygon":
              return ways("pump", "pmp/" + p.osm_id);
            case "pumping_station_point":
              return point("pump", "pmp/" + p.osm_id);
            case "water_tower":
              return point("tower");
            case "water_well":
              return point("well");
            default:
              return null;
          }
        },
        render: (group, elements) => {
          for (const el of elements) {
            const t = el.tags || {};
            const extra = (t.operator ? esc`<br>${t.operator}` : "") + (t.substance ? esc`<br>${t.substance}` : "");
            if (el.type === "way" && el.geometry && el.geometry.length) {
              const latlngs = el.geometry.map((g) => [g.lat, g.lon]);
              if (t.wk === "pipe_water" || t.wk === "pipe_waste") {
                const waste = t.wk === "pipe_waste";
                L.polyline(latlngs, {
                  pane: "dwWaterPane",
                  color: waste ? "#8D6E63" : "#039BE5",
                  weight: 2,
                  opacity: 0.9,
                  dashArray: waste ? "5 4" : null
                }).bindTooltip(
                  esc`<b>${t.name || (waste ? "Wastewater pipeline" : "Water pipeline")}</b>` + extra,
                  { className: "dw-infra-tip", sticky: true }
                ).addTo(group);
                continue;
              }
              const st2 = STYLE[t.wk] || STYLE.reservoir;
              L.polygon(latlngs, {
                pane: "dwWaterPane",
                color: st2.fill,
                weight: 1.5,
                opacity: 0.9,
                fillColor: st2.fill,
                fillOpacity: 0.2
              }).bindTooltip(
                esc`<b>${t.name || st2.label}</b>` + extra,
                { className: "dw-infra-tip", sticky: true }
              ).addTo(group);
              continue;
            }
            if (el.type !== "node" || !isFinite(el.lat) || !isFinite(el.lon))
              continue;
            const st = STYLE[t.wk];
            if (!st) continue;
            L.marker([el.lat, el.lon], {
              icon: dotIcon(st.glyph, st.fill, t.wk === "well" ? 12 : 14),
              pane: "dwWaterPane",
              interactive: true
            }).bindTooltip(
              esc`<b>${t.name || st.label}</b>` + extra,
              { className: "dw-infra-tip", sticky: true }
            ).addTo(group);
          }
        }
      });
    }
  };

  // src/providers/aussie-bushwalking.js
  var DIFFICULTY_COLORS = {
    "Very Easy": "#1e4f9c",
    Easy: "#ac1c64",
    Medium: "#f0a830",
    Hard: "#e12e2a",
    "Very Hard": "#231f20"
  };
  function abwDifficultyColor(difficulty) {
    return DIFFICULTY_COLORS[difficulty] || "#6b7280";
  }
  function abwWalkUrl(path) {
    const p = String(path || "");
    return /^\/[A-Za-z0-9][A-Za-z0-9/_\-.%]*$/.test(p) ? CFG.ABW_ORIGIN + p : "";
  }
  var clean = (value, max) => String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
  function abwSummary(props) {
    return [clean(props.Distance, 40), clean(props.Difficulty, 20), clean(props.Duration, 30)].filter(Boolean).join(" · ");
  }
  function abwPopupHtml(props) {
    const url = abwWalkUrl(props.Url);
    const summary = abwSummary(props);
    const region = clean(props.Region, 120);
    let description = clean(props.Description, 400);
    if (description.length === 400) description = description.slice(0, 397) + "…";
    return `<div class="dw-abw-pop">` + esc`<b>${clean(props.Name, 120) || "Walk"}</b>` + (summary ? esc`<div>${summary}</div>` : "") + (region ? esc`<div class="dw-abw-sub">${region}</div>` : "") + (description ? esc`<div class="dw-abw-desc">${description}</div>` : "") + (url ? esc`<div><a href="${url}" target="_blank" rel="noopener noreferrer">Open on Aussie Bushwalking ↗</a></div>` : "") + `</div>`;
  }
  function abwToElements(layerName, props, geometryType, rings) {
    if (props.Id == null) return null;
    if (layerName === "abwTracks" && geometryType === 2) {
      return rings.filter((ring) => ring.length > 1).map((ring) => ({ type: "way", geometry: ring, tags: props }));
    }
    if (layerName === "abw" && geometryType === 1 && rings[0] && rings[0][0]) {
      const p = rings[0][0];
      return [{ type: "node", lat: p.lat, lon: p.lon, tags: props, _id: "abw" + props.Id }];
    }
    return null;
  }
  var AussieBushwalkingLayerProvider = class extends LayerProvider {
    create() {
      const pin = (color) => L.divIcon({
        className: "dw-abw-icon",
        html: `<span class="dw-abw-pin" style="background:${color}"></span>`,
        iconSize: [14, 14],
        iconAnchor: [7, 7],
        popupAnchor: [0, -7],
        tooltipAnchor: [0, -7]
      });
      return makeVectorTileLayer({
        label: "AussieBushwalking",
        pane: "dwAbwPane",
        paneZIndex: 415,
        minZoom: CFG.ABW_MIN_ZOOM,
        padBounds: 0.1,
        maxNativeZoom: CFG.ABW_MAX_NATIVE_Z,
        attribution: 'Walks © <a href="https://www.aussiebushwalking.com/" target="_blank" rel="noreferrer">Aussie Bushwalking</a> contributors',
        tileUrl: (z, x, y) => `${CFG.ABW_TILES}/${z}/${x}/${y}`,
        // Tiles with no walks come back as 404.
        missingIsEmpty: true,
        toElements: abwToElements,
        render: (group, elements) => {
          for (const el of elements) {
            if (el.type !== "way") continue;
            const color = abwDifficultyColor(el.tags.Difficulty);
            const latlngs = el.geometry.map((g) => [g.lat, g.lon]);
            L.polyline(latlngs, { pane: "dwAbwPane", color: "#fff", weight: 6, opacity: 0.85, interactive: false }).addTo(group);
            L.polyline(latlngs, { pane: "dwAbwPane", color, weight: 3, opacity: 0.95 }).bindTooltip(
              esc`<b>${el.tags.Name || "Walk"}</b><br>${abwSummary(el.tags)}`,
              { className: "dw-abw-tip", sticky: true }
            ).bindPopup(() => abwPopupHtml(el.tags), { className: "dw-abw-popup", maxWidth: 280, autoPan: false }).addTo(group);
          }
          for (const el of elements) {
            if (el.type !== "node") continue;
            const marker = L.marker([el.lat, el.lon], {
              icon: pin(abwDifficultyColor(el.tags.Difficulty)),
              pane: "dwAbwPane",
              keyboard: false
            });
            marker._dwData = {
              name: el.tags.Name || "Walk",
              label: "",
              url: abwWalkUrl(el.tags.Url),
              color: abwDifficultyColor(el.tags.Difficulty),
              radius: 6
            };
            marker.bindTooltip(
              esc`<b>${el.tags.Name || "Walk"}</b><br>${abwSummary(el.tags)}`,
              { className: "dw-abw-tip", direction: "top" }
            ).bindPopup(() => abwPopupHtml(el.tags), { className: "dw-abw-popup", maxWidth: 280, autoPan: false }).addTo(group);
          }
        }
      });
    }
  };

  // src/providers/qld-mining.js
  function _mineVal(v2) {
    if (v2 === null || v2 === void 0) return "";
    const s = String(v2).trim();
    return s && s.toLowerCase() !== "null" ? s : "";
  }
  function _pickAny(a, keys) {
    for (const k of keys) {
      const v2 = _mineVal(a[k]);
      if (v2) return v2;
    }
    return "";
  }
  function _mineYear(value) {
    const v2 = _mineVal(value);
    if (!v2) return "";
    let year = "";
    if (/^-?\d{9,}$/.test(v2)) year = String(new Date(Number(v2)).getUTCFullYear());
    else year = (/(?:^|\D)(\d{4})(?:\D|$)/.exec(v2) || [])[1] || "";
    return year >= "1800" && year <= "2100" ? year : "";
  }
  function _allCommodities(value) {
    return _mineVal(value).split(/[;,]/).map((c) => c.replace(/\(.*?\)/g, "").trim()).filter(Boolean).join(", ");
  }
  function _formatMineTooltip(attrs) {
    const a = attrs || {};
    const name = _pickAny(a, ["Occurrence name", "occur_name"]);
    const commodity = _pickAny(a, ["Main commodity", "main_commodity"]);
    const status = _pickAny(a, ["Mine status", "mine_status"]);
    const size = _pickAny(a, ["Deposit size", "deposit_size"]);
    const locality = _pickAny(a, ["site locality", "Site locality", "site_locality"]);
    const kind = _pickAny(a, ["Group name", "group_name", "Site type", "site_type"]);
    const all = _allCommodities(_pickAny(a, ["All commodities", "all_commodities"]));
    const workings = _pickAny(a, ["Work extent", "work_extent"]);
    const accuracy = Number(_pickAny(a, ["Location accuracy (m)", "loc_accuracy"]));
    const recorded = _mineYear(_pickAny(a, ["Date recorded", "date_recorded"]));
    const lines = [esc`<b>${name || "Historic mine"}</b>`];
    const bits = [commodity, status, size].filter(Boolean);
    if (bits.length) lines.push(_escHtml(bits.join(" · ")));
    if (all.includes(",")) lines.push(esc`Also recorded: ${all}`);
    if (workings) lines.push(esc`Workings: ${workings.toLowerCase()}`);
    if (locality) lines.push(_escHtml(locality));
    if (accuracy >= 50) lines.push(esc`<span class="dw-cad-sub">Position within about ${Math.round(accuracy)} m</span>`);
    const sub = [kind, recorded ? "recorded " + recorded : ""].filter(Boolean).join(" · ");
    if (sub) lines.push(esc`<span class="dw-cad-sub">${sub}</span>`);
    return lines.join("<br>");
  }
  var SHAFT_LAYER_KINDS = {
    44: "Mine vent",
    60: "Remediated opening",
    62: "Underground workings",
    63: "Underground workings",
    70: "Mineral material",
    85: "Pit",
    90: "Tailings",
    95: "Mineral material",
    105: "Shallow workings",
    110: "Mine openings"
  };
  function _formatShaftTooltip(attrs, feature) {
    const a = attrs || {};
    const layerKind = feature && SHAFT_LAYER_KINDS[feature.layerId];
    const type = _pickAny(a, [
      "Type",
      "feature_type",
      "Feature Sub Type",
      "Feature Subtype",
      "ftr_sub",
      "Vent Construction"
    ]);
    const mine = _pickAny(a, ["Mine Name", "mine_name", "Feature Name", "ftr_name"]);
    const commodity = _pickAny(a, ["Commodity", "commodity", "Mine Seam", "mine_seam"]);
    const rem = _pickAny(a, [
      "Remediation Status",
      "rem_status",
      "Feature Remediated",
      "ftr_rehab",
      "Feature Rehabilitated?"
    ]);
    const worksYear = _mineYear(_pickAny(a, ["Year of Works", "rehab_yr"]));
    const title = layerKind && type && type.toLowerCase() !== layerKind.toLowerCase() ? `${layerKind} — ${type}` : type || layerKind || "Mine opening";
    const lines = [esc`<b>${title}</b>`];
    const named = mine && mine.toLowerCase() !== "unknown" ? mine : "";
    const bits = [named, commodity].filter(Boolean);
    if (bits.length) lines.push(_escHtml(bits.join(" · ")));
    const status = /^(none|no|n)$/i.test(rem) ? "" : /^(yes|y)$/i.test(rem) ? "Remediated" : rem;
    const sub = [status, worksYear ? "works " + worksYear : ""].filter(Boolean).join(" · ");
    if (sub) lines.push(esc`<span class="dw-cad-sub">${sub}</span>`);
    return lines.join("<br>");
  }
  var LEASE_TYPES = { ML: "Mining lease", MC: "Mining claim", MDL: "Mineral development licence", MFS: "Mineral freehold selection" };
  function _formatLeaseTooltip(attrs) {
    const a = attrs || {};
    const num = _pickAny(a, ["Permit number", "displayname", "tenurenum"]);
    const rawType = _pickAny(a, ["Permit type", "permittype", "tenuretype"]);
    const type = LEASE_TYPES[rawType] || rawType;
    const status = _pickAny(a, ["Permit sub-status", "permitstate", "Permit status", "permitstatus"]);
    const mineral = _pickAny(a, ["Mineral", "permitminerals", "minerals"]);
    const holder = _pickAny(a, ["Authorised holder name", "authorisedholdername"]);
    const name = _pickAny(a, ["Name", "name", "Permit name", "permitname"]);
    const previous = _pickAny(a, ["Previous permit number", "previouspermits", "prev_ten_n"]);
    const from = _mineYear(_pickAny(a, ["Grant date", "approvedate", "date_grant"])) || _mineYear(_pickAny(a, ["Lodge date", "lodgedate", "lodge_date"]));
    const to = _mineYear(_pickAny(a, ["Non-current date", "noncurrentdate", "Expiry date", "date_nc"]));
    const title = /^\d+$/.test(num) && LEASE_TYPES[rawType] ? `${rawType} ${num}` : num;
    const lines = [esc`<b>${name || title || "Historic mining title"}</b>`];
    if (name && title) lines.push(_escHtml(title));
    const st = [type, status].filter(Boolean).join(" · ");
    if (st) lines.push(_escHtml(st));
    const years = from && to && from !== to ? `${from}–${to}` : from || to;
    const facts = [years, mineral.replace(/,/g, ", ")].filter(Boolean).join(" · ");
    if (facts) lines.push(_escHtml(facts));
    if (previous) lines.push(esc`<span class="dw-cad-sub">Formerly ${previous}</span>`);
    if (holder) lines.push(esc`<span class="dw-cad-sub">${holder}</span>`);
    return lines.join("<br>");
  }
  function miningIdentifySources() {
    return [
      {
        layerName: CFG.LAYER_HIST_MINES,
        heading: "Historic mines",
        baseUrl: CFG.QLD_MINING_SERVICE,
        layers: "all:" + CFG.QLD_MINING_LAYER_IDS,
        tolerance: 8,
        minZoom: CFG.QLD_MINING_HOVER_MIN_ZOOM,
        format: _formatMineTooltip
      },
      {
        layerName: CFG.LAYER_MINE_SHAFTS,
        heading: "Shafts and workings",
        baseUrl: CFG.QLD_SHAFTS_SERVICE,
        layers: "all:" + CFG.QLD_SHAFTS_LAYER_IDS,
        tolerance: 6,
        minZoom: CFG.QLD_SHAFTS_HOVER_MIN_ZOOM,
        format: _formatShaftTooltip
      },
      {
        layerName: CFG.LAYER_MINE_LEASES,
        heading: "Historic mining titles",
        baseUrl: CFG.QLD_LEASES_SERVICE,
        layers: "all:" + CFG.QLD_LEASES_LAYER_IDS,
        tolerance: 4,
        minZoom: CFG.QLD_LEASES_HOVER_MIN_ZOOM,
        format: _formatLeaseTooltip
      },
      {
        layerName: CFG.LAYER_LEASE_POINTS,
        heading: "Old leases",
        baseUrl: CFG.QLD_LEASES_SERVICE,
        layers: "all:" + CFG.QLD_LEASE_POINTS_LAYER_IDS,
        tolerance: 8,
        minZoom: CFG.QLD_LEASE_POINTS_MIN_ZOOM,
        format: _formatLeaseTooltip
      }
    ];
  }
  var MINING_SECTION_MAX = 12;
  function _miningSectionHtml(src, results) {
    const seen = /* @__PURE__ */ new Set();
    const rows = [];
    for (const r of results || []) {
      const html = src.format(r.attributes || {}, r);
      if (seen.has(html)) continue;
      seen.add(html);
      rows.push(`<div class="dw-mine-row">${html}</div>`);
    }
    if (!rows.length) return "";
    const more = rows.length > MINING_SECTION_MAX ? `<div class="dw-cad-sub">and ${rows.length - MINING_SECTION_MAX} more: zoom in to separate them</div>` : "";
    return `<div class="dw-mine-hd">${_escHtml(src.heading)} here (${rows.length})</div><div class="dw-mine-list">${rows.slice(0, MINING_SECTION_MAX).join("")}${more}</div>`;
  }
  function createQldMiningProviders({ makeHoverIdentify: makeHoverIdentify2 }) {
    const installLeasesHover = makeHoverIdentify2({
      baseUrl: CFG.QLD_LEASES_SERVICE,
      layers: "all:" + CFG.QLD_LEASES_LAYER_IDS,
      tolerance: 4,
      minZoom: CFG.QLD_LEASES_HOVER_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatLeaseTooltip
    });
    const HistoricLeasesLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_LEASES_SERVICE,
      showLayers: CFG.QLD_LEASES_LAYER_IDS,
      pane: "dwLeasesPane",
      paneZIndex: 393,
      opacity: 0.8,
      minZoom: 9,
      maxZoom: 25,
      attribution: 'Mining permits &copy; <a href="https://georesglobe.information.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>',
      onAdd: (layer, map) => installLeasesHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
    const installLeasePointsHover = makeHoverIdentify2({
      baseUrl: CFG.QLD_LEASES_SERVICE,
      layers: "all:" + CFG.QLD_LEASE_POINTS_LAYER_IDS,
      tolerance: 8,
      minZoom: CFG.QLD_LEASE_POINTS_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatLeaseTooltip
    });
    const LeasePointsLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_LEASES_SERVICE,
      showLayers: CFG.QLD_LEASE_POINTS_LAYER_IDS,
      pane: "dwLeasePointsPane",
      paneZIndex: 394,
      opacity: 0.9,
      minZoom: CFG.QLD_LEASE_POINTS_MIN_ZOOM,
      maxZoom: 25,
      attribution: 'Mining permits &copy; <a href="https://georesglobe.information.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>',
      onAdd: (layer, map) => installLeasePointsHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
    const installShaftsHover = makeHoverIdentify2({
      baseUrl: CFG.QLD_SHAFTS_SERVICE,
      layers: "all:" + CFG.QLD_SHAFTS_LAYER_IDS,
      tolerance: 6,
      minZoom: CFG.QLD_SHAFTS_HOVER_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatShaftTooltip
    });
    const MineShaftsLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_SHAFTS_SERVICE,
      showLayers: CFG.QLD_SHAFTS_LAYER_IDS,
      pane: "dwShaftsPane",
      paneZIndex: 400,
      opacity: 0.95,
      minZoom: 9,
      maxZoom: 25,
      attribution: 'Abandoned mines &copy; <a href="https://georesglobe.information.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>',
      onAdd: (layer, map) => installShaftsHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
    const installMinesHover = makeHoverIdentify2({
      baseUrl: CFG.QLD_MINING_SERVICE,
      layers: "all:" + CFG.QLD_MINING_LAYER_IDS,
      tolerance: 8,
      // points need a wider grab than polygons
      minZoom: CFG.QLD_MINING_HOVER_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatMineTooltip
    });
    const HistoricMinesLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_MINING_SERVICE,
      showLayers: CFG.QLD_MINING_LAYER_IDS,
      pane: "dwMiningPane",
      paneZIndex: 399,
      opacity: 0.95,
      minZoom: 8,
      maxZoom: 25,
      attribution: 'Mines &copy; <a href="https://georesglobe.information.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (GSQ)</a>',
      onAdd: (layer, map) => installMinesHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
    return { HistoricMinesLayerProvider: HistoricMinesLayerProvider2, MineShaftsLayerProvider: MineShaftsLayerProvider2, HistoricLeasesLayerProvider: HistoricLeasesLayerProvider2, LeasePointsLayerProvider: LeasePointsLayerProvider2 };
  }

  // src/providers/qld-land.js
  function _landVal(v2) {
    if (v2 === null || v2 === void 0) return "";
    const s = String(v2).trim();
    return s && s.toLowerCase() !== "null" && s.toLowerCase() !== "none" ? s : "";
  }
  function _landPick(a, keys) {
    for (const k of keys) {
      const v2 = _landVal(a[k]);
      if (v2) return v2;
    }
    return "";
  }
  var LAND_USE_CLASSES = [
    [8, "Nature conservation"],
    [14, "Managed resource protection"],
    [19, "Other minimal use"],
    [20, "Grazing native vegetation"],
    [23, "Production forestry"],
    [28, "Plantation forestry"],
    [35, "Grazing modified pastures"],
    [44, "Cropping"],
    [54, "Perennial horticulture"],
    [59, "Seasonal horticulture"],
    [65, "Land in transition"],
    [70, "Irrigated plantation forestry"],
    [76, "Irrigated modified pastures"],
    [86, "Irrigated cropping"],
    [96, "Irrigated perennial horticulture"],
    [102, "Irrigated seasonal horticulture"],
    [108, "Irrigated land in transition"],
    [113, "Intensive horticulture"],
    [123, "Intensive animal husbandry"],
    [132, "Manufacturing and industrial"],
    [138, "Residential"],
    [144, "Services"],
    [151, "Utilities"],
    [157, "Transport and communication"],
    [162, "Mining"],
    [168, "Waste treatment and disposal"],
    [173, "Lake"],
    [177, "Reservoir/dam"],
    [181, "River"],
    [185, "Channel/aqueduct"],
    [190, "Marsh/wetland"],
    [194, "Estuary/coastal waters"]
  ];
  function _landUseClass(code) {
    const n = Number(code);
    if (!Number.isInteger(n) || n < 1) return "";
    const hit = LAND_USE_CLASSES.find(([last]) => n <= last);
    return hit ? hit[1] : "";
  }
  function _formatLandUseTooltip(attrs) {
    const a = attrs || {};
    const cls = _landUseClass(_landPick(a, ["QLUMP_Code", "qlump_code"]));
    const detail = _landPick(a, ["Tertiary", "tertiary"]) || _landPick(a, ["Secondary", "secondary"]);
    const commodity = _landPick(a, ["COMMODITY", "commodity"]);
    const alum = _landPick(a, ["ALUM_Code", "alum_code"]);
    const year = _landPick(a, ["Year", "year"]);
    const lines = [esc`<b>${cls || detail || "Land use"}</b>`];
    if (detail && cls && detail.toLowerCase() !== cls.toLowerCase()) lines.push(_escHtml(detail));
    if (commodity) lines.push(_escHtml(commodity));
    const sub = [alum ? "ALUM " + alum : "", year ? "mapped " + year : ""].filter(Boolean).join(" · ");
    if (sub) lines.push(esc`<span class="dw-cad-sub">${sub}</span>`);
    return lines.join("<br>");
  }
  var STATE_LAND_TENURES = [
    { tenure: "National Park", rgb: [21, 128, 61], note: "National park" },
    { tenure: "State Forest", rgb: [133, 77, 14], note: "State forest" },
    { tenure: "Forest Reserve", rgb: [133, 77, 14], note: "Forest reserve" },
    { tenure: "Timber Reserve", rgb: [133, 77, 14], note: "Timber reserve" },
    { tenure: "Reserve", rgb: [13, 148, 136], note: "Reserve set aside for a community purpose" },
    { tenure: "State Land", rgb: [234, 88, 12], note: "Unallocated State land" },
    { tenure: "Lands Lease", rgb: [202, 138, 4], note: "State land held under lease" }
  ];
  var STATE_LAND_WHERE = "tenure IN (" + STATE_LAND_TENURES.map((t) => `'${t.tenure}'`).join(",") + ")";
  function stateLandDynamicLayers() {
    return JSON.stringify([{
      id: CFG.QLD_STATE_LAND_LAYER_ID,
      source: { type: "mapLayer", mapLayerId: CFG.QLD_STATE_LAND_LAYER_ID },
      definitionExpression: STATE_LAND_WHERE,
      drawingInfo: { renderer: {
        type: "uniqueValue",
        field1: "tenure",
        uniqueValueInfos: STATE_LAND_TENURES.map((t) => ({
          value: t.tenure,
          label: t.tenure,
          symbol: {
            type: "esriSFS",
            style: "esriSFSSolid",
            color: [...t.rgb, 110],
            outline: {
              type: "esriSLS",
              style: "esriSLSSolid",
              color: [...t.rgb.map((c) => Math.round(c * 0.7)), 235],
              width: 0.8
            }
          }
        }))
      } }
    }]);
  }
  function _landArea(value) {
    const m2 = Number(_landVal(value));
    if (!Number.isFinite(m2) || m2 <= 0) return "";
    if (m2 < 1e4) return Math.round(m2).toLocaleString("en-AU") + " m²";
    const ha = m2 / 1e4;
    return (ha >= 100 ? Math.round(ha) : Number(ha.toFixed(1))).toLocaleString("en-AU") + " ha";
  }
  function _formatStateLandTooltip(attrs) {
    const a = attrs || {};
    const tenure = _landPick(a, ["Tenure", "tenure"]);
    const known = STATE_LAND_TENURES.find((t) => t.tenure === tenure);
    const name = _landPick(a, ["Name", "feat_name"]);
    const alias = _landPick(a, ["Alias", "alias_name"]);
    const lotplan = _landPick(a, ["Lot/plan", "lotplan"]);
    const area = _landArea(_landPick(a, ["Lot area (m²)", "lot_area"]));
    const locality = _landPick(a, ["Locality", "locality"]);
    const kind = known ? known.note : tenure;
    const lines = [esc`<b>${name || kind || "State land"}</b>`];
    if (name && kind) lines.push(_escHtml(kind));
    if (alias && alias.toLowerCase() !== name.toLowerCase() && !/\barea\b|\d\s*ha\b/i.test(alias)) {
      lines.push(esc`Also known as ${alias}`);
    }
    const sub = [lotplan ? "Lot " + lotplan : "", area, locality].filter(Boolean).join(" · ");
    if (sub) lines.push(esc`<span class="dw-cad-sub">${sub}</span>`);
    return lines.join("<br>");
  }
  function landIdentifySources() {
    return [
      {
        layerName: CFG.LAYER_STATE_LAND,
        heading: "State land",
        baseUrl: CFG.QLD_STATE_LAND_SERVICE,
        layers: "all:" + CFG.QLD_STATE_LAND_LAYER_ID,
        tolerance: 1,
        minZoom: CFG.QLD_STATE_LAND_MIN_ZOOM,
        layerDefs: { [CFG.QLD_STATE_LAND_LAYER_ID]: STATE_LAND_WHERE },
        format: _formatStateLandTooltip
      },
      {
        layerName: CFG.LAYER_LAND_USE,
        heading: "Land use",
        baseUrl: CFG.QLD_LAND_USE_SERVICE,
        layers: "all:0",
        tolerance: 1,
        minZoom: CFG.QLD_LAND_USE_HOVER_MIN_ZOOM,
        format: _formatLandUseTooltip
      }
    ];
  }
  function createQldLandProviders({ makeHoverIdentify: makeHoverIdentify2 }) {
    const offHover = (layer) => {
      if (layer._dwHoverOff) {
        layer._dwHoverOff();
        layer._dwHoverOff = null;
      }
    };
    const [stateSrc, useSrc] = landIdentifySources();
    const installStateHover = makeHoverIdentify2({
      baseUrl: stateSrc.baseUrl,
      layers: stateSrc.layers,
      layerDefs: stateSrc.layerDefs,
      tolerance: 1,
      minZoom: CFG.QLD_STATE_LAND_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatStateLandTooltip
    });
    const StateLandLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_STATE_LAND_SERVICE,
      extraParams: "&dynamicLayers=" + encodeURIComponent(stateLandDynamicLayers()),
      pane: "dwStateLandPane",
      paneZIndex: 386,
      opacity: 0.85,
      minZoom: CFG.QLD_STATE_LAND_MIN_ZOOM,
      maxZoom: 25,
      attribution: 'Tenure &copy; <a href="https://www.data.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>',
      onAdd: (layer, map) => installStateHover(layer, map),
      onRemove: offHover
    });
    const installUseHover = makeHoverIdentify2({
      baseUrl: useSrc.baseUrl,
      layers: useSrc.layers,
      tolerance: 1,
      minZoom: CFG.QLD_LAND_USE_HOVER_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatLandUseTooltip
    });
    const LandUseLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_LAND_USE_SERVICE,
      showLayers: "0",
      pane: "dwLandUsePane",
      paneZIndex: 385,
      opacity: 0.55,
      minZoom: 7,
      maxZoom: 25,
      attribution: 'Land use &copy; <a href="https://www.qld.gov.au/environment/land/management/mapping/statewide-monitoring/qlump" target="_blank" rel="noreferrer">State of Queensland (QLUMP)</a>',
      onAdd: (layer, map) => installUseHover(layer, map),
      onRemove: offHover
    });
    return { StateLandLayerProvider: StateLandLayerProvider2, LandUseLayerProvider: LandUseLayerProvider2 };
  }

  // src/providers/qld-survey.js
  var FIELD = "sirpub.prop.qld_surveycontrol_scdb.mrkcnd_de";
  var LAYERS = [3, 4, 16];
  var WHERE2 = `${FIELD} <> 'Destroyed'`;
  var SURVEY_CONDITIONS = [
    { value: "Good", rgb: [22, 163, 74] },
    { value: "Not Found", rgb: [234, 88, 12] },
    { value: "Disturbed", rgb: [202, 138, 4] },
    { value: "Damaged", rgb: [202, 138, 4] },
    { value: "Unstable", rgb: [202, 138, 4] },
    { value: "Buried", rgb: [107, 114, 128] },
    { value: "Submerged", rgb: [37, 99, 235] }
  ];
  function surveyDynamicLayers() {
    const sym = (rgb) => ({
      type: "esriSMS",
      style: "esriSMSCircle",
      color: [...rgb, 235],
      size: 7,
      outline: { color: [255, 255, 255, 255], width: 1.2 }
    });
    const renderer = {
      type: "uniqueValue",
      field1: FIELD,
      defaultSymbol: sym([107, 114, 128]),
      uniqueValueInfos: SURVEY_CONDITIONS.map((c) => ({ value: c.value, label: c.value, symbol: sym(c.rgb) }))
    };
    return JSON.stringify(LAYERS.map((id) => ({
      id,
      source: { type: "mapLayer", mapLayerId: id },
      definitionExpression: WHERE2,
      drawingInfo: { renderer }
    })));
  }
  function _val(v2) {
    if (v2 === null || v2 === void 0) return "";
    const s = String(v2).trim();
    return s && !/^(null|none|unknown)$/i.test(s) ? s : "";
  }
  function _surveyYear(v2) {
    const s = _val(v2);
    if (!s) return "";
    if (/^\d{11,13}$/.test(s)) return String(new Date(Number(s)).getUTCFullYear());
    const m = /\b(1[89]\d\d|20\d\d)\b/.exec(s);
    return m ? m[1] : "";
  }
  function _surveyReportUrl(v2) {
    const s = _val(v2);
    if (!/^https:\/\//i.test(s) || /["\\\s]/.test(s)) return "";
    try {
      const u = new URL(s);
      return u.protocol === "https:" && (u.hostname === "qld.gov.au" || u.hostname.endsWith(".qld.gov.au")) && !u.username && !u.password && !u.port ? u.href : "";
    } catch (_) {
      return "";
    }
  }
  function _formatSurveyMark(attrs) {
    const a = attrs || {};
    const id = _val(a["Permanent mark"]);
    const name = _val(a["Alternate name 1"]);
    const type = _val(a["Mark type"]).replace(/^Other\s+/i, "");
    const cond = _val(a["Mark condition"]);
    const visited = _surveyYear(a["Last visit date"]);
    const installed = _surveyYear(a["Installed date"]);
    const by = _val(a["Installed by"]);
    const where = _val(a["Locality description"]);
    const height = Number(_val(a["AHD height"]));
    const report = _surveyReportUrl(a["Report link"] || a["Report Link"]);
    const title = name ? `${name} (PM ${id})` : id ? `PM ${id}` : "Survey mark";
    const lines = [esc`<b>${title}</b>`];
    const kind = type ? type.charAt(0).toUpperCase() + type.slice(1).toLowerCase() : "";
    if (kind || where) lines.push(_escHtml([kind, where ? where.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : ""].filter(Boolean).join(" · ")));
    if (Number.isFinite(height) && _val(a["AHD height"])) lines.push(esc`Height ${height.toFixed(1)} m above sea level`);
    const state = [cond, visited ? `last visited ${visited}` : ""].filter(Boolean).join(", ");
    if (state) lines.push(cond && cond !== "Good" ? esc`<span class="dw-at-warn">${state}</span>` : _escHtml(state));
    const hist = [installed ? `installed ${installed}` : "", by ? `by ${by}` : ""].filter(Boolean).join(" ");
    if (hist) lines.push(esc`<span class="dw-cad-sub">${hist}</span>`);
    if (report) lines.push(esc`<a href="${report}" target="_blank" rel="noopener noreferrer">Survey report (PDF) ↗</a>`);
    return lines.join("<br>");
  }
  var LAYER_DEFS = Object.fromEntries(LAYERS.map((id) => [id, WHERE2]));
  function surveyIdentifySource() {
    return {
      layerName: CFG.LAYER_SURVEY_MARKS,
      heading: "Survey marks",
      baseUrl: CFG.QLD_SURVEY_SERVICE,
      layers: "all:" + LAYERS.join(","),
      layerDefs: LAYER_DEFS,
      tolerance: 6,
      minZoom: CFG.QLD_SURVEY_MIN_ZOOM,
      format: _formatSurveyMark
    };
  }
  function createQldSurveyProvider({ makeHoverIdentify: makeHoverIdentify2 }) {
    const src = surveyIdentifySource();
    const installHover = makeHoverIdentify2({
      baseUrl: src.baseUrl,
      layers: src.layers,
      layerDefs: src.layerDefs,
      tolerance: 6,
      minZoom: CFG.QLD_SURVEY_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      // The tooltip cannot be clicked, so its report link is left to the pop-up.
      formatTooltip: (attrs) => _formatSurveyMark({ ...attrs, "Report link": "", "Report Link": "" })
    });
    return arcgisExportProvider({
      baseUrl: CFG.QLD_SURVEY_SERVICE,
      extraParams: "&dynamicLayers=" + encodeURIComponent(surveyDynamicLayers()),
      pane: "dwSurveyPane",
      paneZIndex: 402,
      opacity: 1,
      minZoom: CFG.QLD_SURVEY_MIN_ZOOM,
      maxZoom: 25,
      attribution: 'Survey marks &copy; <a href="https://www.qld.gov.au/environment/land/title/surveying" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>',
      onAdd: (layer, map) => installHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
  }

  // src/providers/qld-tracks.js
  var TRACKS = "class IN ('Track','Walkway')";
  var OPEN = "(user_access IS NULL OR user_access NOT IN ('Private','Restricted'))";
  var NOT_FOOT = "(sub_class IS NULL OR sub_class <> 'Non vehicular track')";
  var TRACK_KINDS = [
    ["Private or restricted", `${TRACKS} AND user_access IN ('Private','Restricted')`, [220, 38, 38], "esriSLSDash", 1.5],
    ["Closed", `${TRACKS} AND ${OPEN} AND trafficability = 'Closed'`, [220, 38, 38], "esriSLSDot", 2],
    ["Walking", `${OPEN} AND ((class = 'Track' AND (trafficability IN ('Pedestrian','Horse','Shared') OR sub_class = 'Non vehicular track')) OR class = 'Walkway')`, [22, 163, 74], "esriSLSDash", 2.25],
    ["Vehicle", `class = 'Track' AND ${OPEN} AND trafficability IN ('4WD','2WD','Regular vehicle') AND ${NOT_FOOT}`, [146, 64, 14], "esriSLSDash", 2.25],
    ["Other", `class = 'Track' AND ${OPEN} AND (trafficability IS NULL OR trafficability = 'Unknown') AND ${NOT_FOOT}`, [120, 113, 108], "esriSLSDash", 1.75]
  ];
  function tracksDynamicLayers() {
    return JSON.stringify(TRACK_KINDS.map(([label, where, rgb, style, width], i) => ({
      id: 101 + i,
      source: { type: "mapLayer", mapLayerId: CFG.QLD_TRACKS_LAYER_ID },
      definitionExpression: where,
      drawingInfo: { renderer: { type: "simple", label, symbol: { type: "esriSLS", style, color: [...rgb, 235], width } }, showLabels: false }
    })));
  }
  function _val2(v2) {
    if (v2 === null || v2 === void 0) return "";
    const s = String(v2).trim();
    return s && !/^(null|none|unknown|na)$/i.test(s) ? s : "";
  }
  var OWNERS = {
    LG: "the local council",
    QPWS: "Queensland Parks and Wildlife Service",
    TMR: "Transport and Main Roads",
    Private: "a private owner"
  };
  var USES = {
    Pedestrian: "Walking track",
    Horse: "Horse track",
    Shared: "Shared track (walk, ride)",
    "4WD": "4WD track",
    "2WD": "2WD track",
    "Regular vehicle": "Vehicle track",
    Closed: "Closed track"
  };
  function _formatTrack(attrs) {
    const a = attrs || {};
    const cls = _val2(a.Class);
    const sub = _val2(a["Sub class"]);
    const traffic = _val2(a.Trafficability);
    const access = _val2(a["User access"]);
    const owner = _val2(a["Road owner"]);
    const maintainer = _val2(a["Road maintainer"]);
    const name = _val2(a["Full road name"]);
    const alias = _val2(a["Road name alias (1)"]);
    const kind = cls === "Walkway" ? "Walkway" : USES[traffic] || (sub === "Non vehicular track" ? "Walking track" : sub === "4WD" ? "4WD track" : "Track");
    const named = name && !/^(track|break|fire ?break|walkway)$/i.test(name) ? name : "";
    const lines = [esc`<b>${named || kind}</b>`];
    if (named) lines.push(_escHtml(kind));
    if (alias && alias !== named) lines.push(esc`Also known as ${alias}`);
    if (access === "Private" || access === "Restricted") lines.push(esc`<span class="dw-at-warn">${access} access</span>`);
    else if (traffic === "Closed") lines.push(`<span class="dw-at-warn">Closed</span>`);
    if (_val2(a.Seasonality) === "F") lines.push("Fair-weather track");
    const care = [
      OWNERS[owner] ? `owned by ${OWNERS[owner]}` : "",
      maintainer === "Unmaintained" ? "not maintained" : ""
    ].filter(Boolean).join(", ");
    if (care) lines.push(esc`<span class="dw-cad-sub">${care.charAt(0).toUpperCase() + care.slice(1)}</span>`);
    return lines.join("<br>");
  }
  var LAYER_DEFS2 = { [CFG.QLD_TRACKS_LAYER_ID]: TRACKS };
  function tracksIdentifySource() {
    return {
      layerName: CFG.LAYER_QLD_TRACKS,
      heading: "Tracks",
      baseUrl: CFG.QLD_TRACKS_SERVICE,
      layers: "all:" + CFG.QLD_TRACKS_LAYER_ID,
      layerDefs: LAYER_DEFS2,
      tolerance: 5,
      minZoom: CFG.QLD_TRACKS_MIN_ZOOM,
      format: _formatTrack
    };
  }
  function createQldTracksProvider({ makeHoverIdentify: makeHoverIdentify2 }) {
    const src = tracksIdentifySource();
    const installHover = makeHoverIdentify2({
      baseUrl: src.baseUrl,
      layers: src.layers,
      layerDefs: src.layerDefs,
      tolerance: 5,
      minZoom: CFG.QLD_TRACKS_MIN_ZOOM,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatTrack
    });
    return arcgisExportProvider({
      baseUrl: CFG.QLD_TRACKS_SERVICE,
      extraParams: "&dynamicLayers=" + encodeURIComponent(tracksDynamicLayers()),
      pane: "dwTracksPane",
      paneZIndex: 412,
      opacity: 1,
      minZoom: CFG.QLD_TRACKS_MIN_ZOOM,
      maxZoom: 25,
      attribution: 'Tracks &copy; <a href="https://www.data.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>',
      onAdd: (layer, map) => installHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
  }

  // src/providers/qld-fire.js
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var FIRE_AGES = [
    ["Within about a year", 1, 0, [220, 38, 38]],
    ["2 to 4 years ago", 4, 2, [234, 88, 12]],
    ["5 to 10 years ago", 10, 5, [202, 138, 4]]
  ];
  function parkFireDynamicLayers(year) {
    const out = [];
    FIRE_AGES.forEach(([label, from, to, rgb], ai) => {
      for (const [ti, [type, style, alpha]] of [["WF", "esriSFSSolid", 110], ["PB", "esriSFSBackwardDiagonal", 200]].entries()) {
        out.push({
          id: 201 + ai * 2 + ti,
          source: { type: "mapLayer", mapLayerId: 0 },
          definitionExpression: `type = '${type}' AND outyear >= ${year - from} AND outyear <= ${year - to}`,
          drawingInfo: { renderer: {
            type: "simple",
            label: `${label} (${type === "WF" ? "wildfire" : "planned burn"})`,
            symbol: {
              type: "esriSFS",
              style,
              color: [...rgb, alpha],
              outline: { type: "esriSLS", style: "esriSLSSolid", color: [...rgb, 230], width: 1 }
            }
          }, showLabels: false }
        });
      }
    });
    return JSON.stringify(out);
  }
  function fireScarLayerId(year) {
    return year - 1986;
  }
  function fireScarDynamicLayers(year) {
    const pass = (id, source, rgb, alpha, label) => ({
      id,
      source: { type: "mapLayer", mapLayerId: source },
      drawingInfo: { renderer: { type: "simple", label, symbol: {
        type: "esriSFS",
        style: "esriSFSSolid",
        color: [...rgb, alpha],
        outline: { type: "esriSLS", style: "esriSLSSolid", color: [...rgb, 200], width: 0.4 }
      } }, showLabels: false }
    });
    return JSON.stringify([
      pass(301, 0, [220, 38, 38], 140, String(year)),
      pass(302, fireScarLayerId(year - 1), [234, 88, 12], 90, String(year - 1))
    ]);
  }
  function _val3(v2) {
    if (v2 === null || v2 === void 0) return "";
    const s = String(v2).trim();
    return s && !/^(null|none)$/i.test(s) ? s : "";
  }
  function _fireMonth(v2) {
    const s = _val3(v2);
    if (!s) return "";
    let d = null;
    if (/^-?\d{11,13}$/.test(s)) d = new Date(Number(s));
    else {
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
      if (m) d = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
    }
    return d && !isNaN(d) && d.getUTCFullYear() > 1900 ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : "";
  }
  var _ha = (v2) => {
    const n = Number(_val3(v2));
    return n > 0 ? (n >= 100 ? Math.round(n).toLocaleString("en-AU") : n.toFixed(n < 10 ? 1 : 0)) + " ha" : "";
  };
  function _formatParkFire(attrs) {
    const a = attrs || {};
    const type = _val3(a.Type || a.type);
    const kind = type === "WF" ? "Wildfire" : type === "PB" ? "Planned burn" : "Fire";
    const when = _fireMonth(a.IgnitionDate || a.ignitiondate) || _fireMonth(a.OutDate || a.outdate) || _val3(a.OutYear || a.outyear);
    const park = _val3(a.Label || a.label).split("/")[0].trim();
    const where = _val3(a.General_Location || a.general_location);
    const pct = Number(_val3(a.Pct_Burn || a.pct_burn));
    const lines = [esc`<b>${kind}${when ? ", " + when : ""}</b>`];
    if (park) lines.push(_escHtml(park));
    const facts = [_ha(a.Area_ha || a.area_ha), Number.isFinite(pct) && pct > 0 && _val3(a.Pct_Burn || a.pct_burn) ? `${Math.round(pct)}% burnt` : ""].filter(Boolean).join(" · ");
    if (facts) lines.push(_escHtml(facts));
    if (where) lines.push(esc`<span class="dw-cad-sub">${where.slice(0, 160)}</span>`);
    return lines.join("<br>");
  }
  function _formatFireScar(attrs) {
    const a = attrs || {};
    const rawMonth = Number(_val3(a.Month || a.month));
    const month = _val3(a["Month of Year"] || a["Month of year"] || a.month_desc) || (rawMonth >= 1 && rawMonth <= 12 ? ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][rawMonth - 1] : "");
    const year = _val3(a.Year || a.year);
    const lines = [esc`<b>Burnt${month || year ? ", " + [month, year].filter(Boolean).join(" ") : ""}</b>`];
    const area = _ha(a["Area(ha)"] || a.area_ha);
    lines.push(_escHtml(["Detected by satellite", area].filter(Boolean).join(" · ")));
    return lines.join("<br>");
  }
  function fireIdentifySources(year) {
    return [
      {
        layerName: CFG.LAYER_PARK_FIRES,
        heading: "Park fire history",
        baseUrl: CFG.QLD_PARK_FIRE_SERVICE,
        layers: "all:0",
        layerDefs: { 0: `outyear >= ${year - 10}` },
        tolerance: 1,
        unformatted: true,
        minZoom: CFG.QLD_FIRE_HOVER_MIN_ZOOM,
        format: _formatParkFire
      },
      {
        layerName: CFG.LAYER_FIRE_SCARS,
        heading: "Fire scars",
        baseUrl: CFG.QLD_FIRE_SCAR_SERVICE,
        layers: `all:0,${fireScarLayerId(year - 1)}`,
        tolerance: 1,
        unformatted: true,
        minZoom: CFG.QLD_FIRE_HOVER_MIN_ZOOM,
        format: _formatFireScar
      }
    ];
  }
  function createQldFireProviders({ makeHoverIdentify: makeHoverIdentify2 }) {
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const [parkSrc, scarSrc] = fireIdentifySources(year);
    const offHover = (layer) => {
      if (layer._dwHoverOff) {
        layer._dwHoverOff();
        layer._dwHoverOff = null;
      }
    };
    const hover = (src) => makeHoverIdentify2({
      baseUrl: src.baseUrl,
      layers: src.layers,
      layerDefs: src.layerDefs,
      tolerance: src.tolerance,
      unformatted: true,
      minZoom: src.minZoom,
      tipClass: "dw-qpws-tip",
      formatTooltip: src.format
    });
    const installPark = hover(parkSrc), installScar = hover(scarSrc);
    const ParkFireLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_PARK_FIRE_SERVICE,
      extraParams: "&dynamicLayers=" + encodeURIComponent(parkFireDynamicLayers(year)),
      pane: "dwParkFirePane",
      paneZIndex: 384,
      opacity: 0.9,
      minZoom: 8,
      maxZoom: 25,
      attribution: 'Park fire history &copy; <a href="https://www.data.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (QPWS)</a>',
      onAdd: (layer, map) => installPark(layer, map),
      onRemove: offHover
    });
    const FireScarLayerProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_FIRE_SCAR_SERVICE,
      extraParams: "&dynamicLayers=" + encodeURIComponent(fireScarDynamicLayers(year)),
      pane: "dwFireScarPane",
      paneZIndex: 383,
      opacity: 0.85,
      minZoom: 6,
      maxZoom: 25,
      attribution: 'Fire scars &copy; <a href="https://www.data.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Sentinel-2 fire scar mapping)</a>',
      onAdd: (layer, map) => installScar(layer, map),
      onRemove: offHover
    });
    return { ParkFireLayerProvider: ParkFireLayerProvider2, FireScarLayerProvider: FireScarLayerProvider2 };
  }

  // src/providers/ga-radiometrics.js
  var LAYER = "geophys:radmap_v4_2019_filtered_dose";
  var COMMON = `SERVICE=WMS&VERSION=1.3.0&LAYERS=${encodeURIComponent(LAYER)}&STYLES=&CRS=EPSG:3857`;
  function gaDoseTileUrl(z, x, y) {
    const b = tileToBBox3857(z, x, y);
    return `${CFG.GA_GEOPHYS_WMS}?${COMMON}&REQUEST=GetMap&BBOX=${b.west},${b.south},${b.east},${b.north}&WIDTH=256&HEIGHT=256&FORMAT=image%2Fpng8&TRANSPARENT=true`;
  }
  function gaDoseInfoUrl(x, y, metresPerPixel) {
    const h = metresPerPixel * 1.5;
    return `${CFG.GA_GEOPHYS_WMS}?${COMMON}&REQUEST=GetFeatureInfo&QUERY_LAYERS=${encodeURIComponent(LAYER)}&BBOX=${x - h},${y - h},${x + h},${y + h}&WIDTH=3&HEIGHT=3&I=1&J=1&INFO_FORMAT=application%2Fjson`;
  }
  function gaDoseValue(data) {
    const f = data && Array.isArray(data.features) ? data.features[0] : null;
    const v2 = f && f.properties ? Number(f.properties.GRAY_INDEX) : NaN;
    return Number.isFinite(v2) && v2 >= 0 && v2 < 1e5 ? v2 : null;
  }
  var WORLD_AVG = 59;
  function _formatDose(value) {
    if (value == null) return "";
    const v2 = value < 10 ? value.toFixed(1) : String(Math.round(value));
    const ratio = value / WORLD_AVG;
    const compare = ratio < 0.67 ? "below the world average outdoors" : ratio <= 1.5 ? "about the world average outdoors" : ratio <= 3 ? "above the world average outdoors" : "well above the world average outdoors (often granite or mineral sands)";
    return esc`<b>Natural radiation ${v2} nGy/h</b><br>${compare} (${WORLD_AVG} nGy/h)` + `<br><span class="dw-cad-sub">Gamma from the ground, Geoscience Australia 2019 airborne survey</span>`;
  }
  function fetchGaDose(map, latlng, cb) {
    const p = L.CRS.EPSG3857.project(latlng);
    const mpp = 2 * Math.PI * 6378137 / (256 * Math.pow(2, map.getZoom()));
    return gmJsonGet(gaDoseInfoUrl(p.x, p.y, mpp), { timeout: 15e3 }, (err, data) => cb(err ? null : gaDoseValue(data)));
  }
  function gaDoseIdentify(map, latlng, cb) {
    fetchGaDose(map, latlng, (v2) => cb(v2 == null ? "" : `<div class="dw-mine-hd">Natural radiation here</div><div class="dw-mine-list"><div class="dw-mine-row">${_formatDose(v2)}</div></div>`));
  }
  var GaRadiometricsLayerProvider = class extends LayerProvider {
    create() {
      const Grid = L.TileLayer.extend({
        getTileUrl(coords) {
          return gaDoseTileUrl(this._getZoomForUrl(), coords.x, coords.y);
        },
        onAdd(map) {
          L.TileLayer.prototype.onAdd.call(this, map);
          const noHover = L.Browser.mobile || window.matchMedia && window.matchMedia("(hover: none)").matches;
          if (noHover) return;
          const tip = hoverSlot({ className: "dw-qpws-tip", order: 60 });
          let timer = null, gen = 0;
          this._dwMove = (e) => {
            clearTimeout(timer);
            const ll = e.latlng, my = ++gen;
            timer = setTimeout(() => fetchGaDose(map, ll, (v2) => {
              if (my !== gen || !this._map) return;
              if (v2 == null) {
                if (tip._map) tip.remove();
                return;
              }
              tip.setLatLng(ll).setContent(_formatDose(v2));
              if (!tip._map) tip.addTo(map);
            }), 300);
          };
          this._dwOut = () => {
            clearTimeout(timer);
            gen++;
            if (tip._map) tip.remove();
          };
          map.on("mousemove", this._dwMove);
          map.on("mouseout", this._dwOut);
        },
        onRemove(map) {
          if (this._dwMove) {
            this._dwOut();
            map.off("mousemove", this._dwMove);
            map.off("mouseout", this._dwOut);
          }
          this._dwMove = this._dwOut = null;
          L.TileLayer.prototype.onRemove.call(this, map);
        }
      });
      const layer = new Grid("", {
        tileSize: 256,
        minZoom: 3,
        maxNativeZoom: 13,
        maxZoom: 25,
        opacity: 0.6,
        crossOrigin: true,
        bounds: L.latLngBounds([-44.5, 112], [-9, 154.5]),
        attribution: 'Radiometrics &copy; <a href="https://www.ga.gov.au/" target="_blank" rel="noreferrer">Geoscience Australia</a> (CC BY 4.0)'
      });
      layer._dwMb3DUrl = `${CFG.GA_GEOPHYS_WMS}?${COMMON}&REQUEST=GetMap&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image%2Fpng8&TRANSPARENT=true`;
      return layer;
    }
  };

  // src/providers/geology.js
  var PERIODS = [
    ["holocene", 0.012, 0],
    ["pleistocene", 2.6, 0.012],
    ["quaternary", 2.6, 0],
    ["pliocene", 5.3, 2.6],
    ["miocene", 23, 5.3],
    ["neogene", 23, 2.6],
    ["oligocene", 34, 23],
    ["eocene", 56, 34],
    ["paleocene", 66, 56],
    ["palaeocene", 66, 56],
    ["paleogene", 66, 23],
    ["palaeogene", 66, 23],
    ["tertiary", 66, 2.6],
    ["cainozoic", 66, 0],
    ["cenozoic", 66, 0],
    ["cretaceous", 145, 66],
    ["jurassic", 201, 145],
    ["triassic", 252, 201],
    ["mesozoic", 252, 66],
    ["permian", 299, 252],
    ["carboniferous", 359, 299],
    ["devonian", 419, 359],
    ["silurian", 444, 419],
    ["ordovician", 485, 444],
    ["cambrian", 539, 485],
    ["palaeozoic", 539, 252],
    ["paleozoic", 539, 252],
    ["neoproterozoic", 1e3, 539],
    ["mesoproterozoic", 1600, 1e3],
    ["paleoproterozoic", 2500, 1600],
    ["palaeoproterozoic", 2500, 1600],
    ["proterozoic", 2500, 539],
    ["neoarchean", 2800, 2500],
    ["mesoarchean", 3200, 2800],
    ["archean", 4e3, 2500],
    ["archaean", 4e3, 2500]
  ];
  var fmtMa = (ma) => ma >= 1e3 ? `${(ma / 1e3).toFixed(ma >= 1e4 ? 0 : 1)} billion` : ma >= 1 ? `${Math.round(ma)} million` : `${Math.round(ma * 1e3)} thousand`;
  function geologyAgeYears(text) {
    const t = String(text || "").toLowerCase();
    let oldest = 0, youngest = Infinity;
    for (const [name, start, end] of PERIODS) {
      if (!new RegExp(`\\b${name}\\b`).test(t)) continue;
      oldest = Math.max(oldest, start);
      youngest = Math.min(youngest, end);
    }
    if (!oldest) return "";
    if (youngest < 0.02) return `up to about ${fmtMa(oldest)} years old`;
    return `about ${fmtMa(oldest).replace(/ (million|billion|thousand)$/, "")}–${fmtMa(youngest)} years old`;
  }
  var _val4 = (v2) => {
    const s = v2 == null ? "" : String(v2).trim();
    return s && !/^(null|none|-999)$/i.test(s) ? s : "";
  };
  var sentence = (s) => {
    const t = _val4(s);
    if (!t) return "";
    return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t;
  };
  var clip = (s, n) => {
    const t = _val4(s);
    return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
  };
  function _formatGaGeology(attrs) {
    const a = attrs || {};
    const name = _val4(a.name).replace(/\s+\d{3,}$/, "");
    const rock = _val4(a.lithology).replace(/;\s*/g, ", ");
    const age = _val4(a.geologicHistory);
    const desc = clip(a.description, 180);
    const lines = [esc`<b>${name || "Rock unit"}</b>`];
    if (rock) lines.push(_escHtml(rock.charAt(0).toUpperCase() + rock.slice(1)));
    const years = geologyAgeYears(age);
    if (age) lines.push(_escHtml(years ? `${age} (${years})` : age));
    if (desc) lines.push(esc`<span class="dw-cad-sub">${desc}</span>`);
    return lines.join("<br>");
  }
  function _formatQldGeology(attrs) {
    const a = attrs || {};
    const name = _val4(a["Rock Unit Name"]).replace(/-SEQ$/, "");
    const rock = sentence(a["Dominant Rock"]);
    const summary = clip(a["Lithological Summary"], 180);
    const age = sentence(a.Age);
    const codeOnly = name && !/\s/.test(name) && name.length <= 6;
    const lines = [esc`<b>${codeOnly ? `${rock || "Rock unit"} (${name})` : name || rock || "Rock unit"}</b>`];
    if (rock && !codeOnly && name) lines.push(_escHtml(rock));
    const years = geologyAgeYears(age);
    if (age) lines.push(_escHtml(years ? `${age} (${years})` : age));
    if (summary && summary.toLowerCase() !== rock.toLowerCase()) lines.push(esc`<span class="dw-cad-sub">${summary}</span>`);
    return lines.join("<br>");
  }
  function geologyIdentifySources() {
    return [
      {
        layerName: CFG.LAYER_GEOLOGY_QLD,
        heading: "Geology (QLD detailed)",
        baseUrl: CFG.QLD_GEOLOGY_SERVICE,
        layers: "visible:15",
        tolerance: 0,
        minZoom: 9,
        format: _formatQldGeology
      },
      {
        layerName: CFG.LAYER_GEOLOGY_AU,
        heading: "Geology",
        baseUrl: CFG.GA_GEOLOGY_SERVICE,
        layers: "visible:4,11",
        tolerance: 0,
        minZoom: 5,
        format: _formatGaGeology
      }
    ];
  }
  function createGeologyProviders({ makeHoverIdentify: makeHoverIdentify2 }) {
    const [qld, au] = geologyIdentifySources();
    const off = (layer) => {
      if (layer._dwHoverOff) {
        layer._dwHoverOff();
        layer._dwHoverOff = null;
      }
    };
    const hover = (src) => makeHoverIdentify2({
      baseUrl: src.baseUrl,
      layers: src.layers,
      tolerance: 0,
      minZoom: src.minZoom,
      tipClass: "dw-qpws-tip",
      formatTooltip: src.format
    });
    const installAu = hover(au), installQld = hover(qld);
    const GeologyAustraliaProvider2 = arcgisExportProvider({
      baseUrl: CFG.GA_GEOLOGY_SERVICE,
      showLayers: "4,11",
      pane: "dwGeologyAuPane",
      paneZIndex: 381,
      opacity: 0.55,
      minZoom: 4,
      maxZoom: 25,
      attribution: 'Surface geology &copy; <a href="https://www.ga.gov.au/" target="_blank" rel="noreferrer">Geoscience Australia</a> (CC BY 4.0)',
      onAdd: (layer, map) => installAu(layer, map),
      onRemove: off
    });
    const GeologyQldProvider2 = arcgisExportProvider({
      baseUrl: CFG.QLD_GEOLOGY_SERVICE,
      showLayers: "15,4",
      pane: "dwGeologyQldPane",
      paneZIndex: 382,
      opacity: 0.6,
      minZoom: 9,
      maxZoom: 25,
      attribution: 'Detailed geology &copy; <a href="https://www.data.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Geological Survey of Queensland)</a>',
      onAdd: (layer, map) => installQld(layer, map),
      onRemove: off
    });
    return { GeologyAustraliaProvider: GeologyAustraliaProvider2, GeologyQldProvider: GeologyQldProvider2 };
  }

  // src/providers/extra-layers.js
  var v = (x) => {
    const s = x == null ? "" : String(x).trim();
    return s && !/^(null|none)$/i.test(s) ? s : "";
  };
  function _formatPipeline(attrs) {
    const a = attrs || {};
    const name = v(a.Name || a.feature_name);
    const type = v(a["Feature Type"] || a.feature_type) || "Pipeline";
    const status = v(a.Status || a.status);
    const operator = v(a.Operator || a.operator);
    const km = Number(v(a["Length Km"] || a.length_km));
    const lines = [esc`<b>${name || type}</b>`];
    const facts = [name ? type : "", km > 0 ? `${km >= 10 ? Math.round(km) : km.toFixed(1)} km` : ""].filter(Boolean).join(" · ");
    if (facts) lines.push(_escHtml(facts));
    const st = status === "Fully capable of operation" ? "In operation" : status;
    if (st || operator) lines.push(_escHtml([st, operator ? "operator " + operator : ""].filter(Boolean).join(" · ")));
    return lines.join("<br>");
  }
  function _formatEasement(attrs) {
    const a = attrs || {};
    const lot = v(a.Lot), plan = v(a.Plan);
    const m2 = Number(v(a["Lot area (m²)"]));
    const lines = [esc`<b>Easement ${lot}${plan ? " on " + plan : ""}</b>`];
    const facts = [m2 > 0 ? m2 >= 1e4 ? `${(m2 / 1e4).toFixed(1)} ha` : `${Math.round(m2).toLocaleString("en-AU")} m²` : "", v(a.Locality)].filter(Boolean).join(" · ");
    if (facts) lines.push(_escHtml(facts));
    lines.push(`<span class="dw-cad-sub">A strip reserved for power, pipes, drainage or access; the record does not say which</span>`);
    return lines.join("<br>");
  }
  function _formatPastoral(attrs) {
    const a = attrs || {};
    const d = v(a.DISTRICT || a.district);
    const name = d ? d.charAt(0) + d.slice(1).toLowerCase() : "";
    return esc`<b>${name || "Pastoral"} pastoral district</b>` + `<br><span class="dw-cad-sub">One of Queensland's 15 historic pastoral districts</span>`;
  }
  function destroyedMarksDynamicLayers() {
    return JSON.stringify([{
      id: 13,
      source: { type: "mapLayer", mapLayerId: 13 },
      drawingInfo: { renderer: { type: "simple", symbol: {
        type: "esriSMS",
        style: "esriSMSX",
        color: [107, 114, 128, 230],
        size: 7,
        outline: { color: [107, 114, 128, 230], width: 1.4 }
      } }, showLabels: false }
    }]);
  }
  function pastoralDynamicLayers() {
    return JSON.stringify([{
      id: 0,
      source: { type: "mapLayer", mapLayerId: 0 },
      drawingInfo: {
        renderer: { type: "simple", symbol: {
          type: "esriSFS",
          style: "esriSFSNull",
          outline: { type: "esriSLS", style: "esriSLSDashDot", color: [146, 64, 14, 220], width: 1.6 }
        } },
        showLabels: true,
        labelingInfo: [{
          labelExpression: "[district]",
          labelPlacement: "esriServerPolygonPlacementAlwaysHorizontal",
          symbol: {
            type: "esriTS",
            color: [120, 53, 15, 255],
            haloColor: [255, 255, 255, 255],
            haloSize: 2,
            font: { family: "Arial", size: 11, weight: "bold" }
          }
        }]
      }
    }]);
  }
  function extraIdentifySources() {
    return [
      {
        layerName: CFG.LAYER_PIPELINES,
        heading: "Pipelines",
        baseUrl: CFG.GA_PIPELINES_SERVICE,
        layers: "all:0,1",
        tolerance: 5,
        minZoom: 6,
        format: _formatPipeline
      },
      {
        layerName: CFG.LAYER_EASEMENTS,
        heading: "Easements",
        baseUrl: CFG.QLD_STATE_LAND_SERVICE,
        layers: "all:9",
        tolerance: 1,
        minZoom: 14,
        format: _formatEasement
      },
      {
        layerName: CFG.LAYER_PASTORAL,
        heading: "Pastoral district",
        baseUrl: CFG.QLD_PASTORAL_SERVICE,
        layers: "all:0",
        tolerance: 0,
        minZoom: 4,
        format: _formatPastoral
      },
      {
        layerName: CFG.LAYER_OLD_MARKS,
        heading: "Destroyed survey marks",
        baseUrl: CFG.QLD_SURVEY_SERVICE,
        layers: "all:13",
        tolerance: 6,
        minZoom: CFG.QLD_SURVEY_MIN_ZOOM,
        format: _formatSurveyMark
      }
    ];
  }
  function createExtraProviders({ makeHoverIdentify: makeHoverIdentify2 }) {
    const [pipe, ease, past, marks] = extraIdentifySources();
    const off = (layer) => {
      if (layer._dwHoverOff) {
        layer._dwHoverOff();
        layer._dwHoverOff = null;
      }
    };
    const hover = (src, format) => makeHoverIdentify2({
      baseUrl: src.baseUrl,
      layers: src.layers,
      tolerance: src.tolerance,
      minZoom: src.minZoom,
      tipClass: "dw-qpws-tip",
      formatTooltip: format || src.format
    });
    const hp = hover(pipe), he = hover(ease), ha = hover(past);
    const hm = hover(marks, (a) => _formatSurveyMark({ ...a, "Report link": "", "Report Link": "" }));
    const prov = (o, install) => arcgisExportProvider({ ...o, onAdd: (layer, map) => install(layer, map), onRemove: off });
    return {
      PipelinesProvider: prov({
        baseUrl: CFG.GA_PIPELINES_SERVICE,
        showLayers: "0,1",
        pane: "dwPipelinePane",
        paneZIndex: 408,
        opacity: 1,
        minZoom: 4,
        maxZoom: 25,
        attribution: 'Pipelines &copy; <a href="https://www.ga.gov.au/" target="_blank" rel="noreferrer">Geoscience Australia</a> (CC BY 4.0)'
      }, hp),
      EasementsProvider: prov({
        baseUrl: CFG.QLD_STATE_LAND_SERVICE,
        showLayers: "9",
        pane: "dwEasementPane",
        paneZIndex: 389,
        opacity: 0.9,
        minZoom: 14,
        maxZoom: 25,
        attribution: 'Easements &copy; <a href="https://www.data.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>'
      }, he),
      PastoralProvider: prov({
        baseUrl: CFG.QLD_PASTORAL_SERVICE,
        tileSize: 512,
        extraParams: "&dynamicLayers=" + encodeURIComponent(pastoralDynamicLayers()),
        pane: "dwPastoralPane",
        paneZIndex: 380,
        opacity: 0.8,
        minZoom: 4,
        maxZoom: 25,
        attribution: 'Pastoral districts &copy; <a href="https://www.data.qld.gov.au/" target="_blank" rel="noreferrer">State of Queensland</a>'
      }, ha),
      OldMarksProvider: prov({
        baseUrl: CFG.QLD_SURVEY_SERVICE,
        extraParams: "&dynamicLayers=" + encodeURIComponent(destroyedMarksDynamicLayers()),
        pane: "dwOldMarksPane",
        paneZIndex: 401,
        opacity: 1,
        minZoom: CFG.QLD_SURVEY_MIN_ZOOM,
        maxZoom: 25,
        attribution: 'Survey marks &copy; <a href="https://www.qld.gov.au/environment/land/title/surveying" target="_blank" rel="noreferrer">State of Queensland (Resources)</a>'
      }, hm)
    };
  }

  // src/providers/old-railways.js
  var TILE_Z = 10;
  var KEEP_MS = 30 * 864e5;
  var KEEP_TILES = 60;
  function railTileBox(x, y) {
    const n = 2 ** TILE_Z;
    const lon = (i) => i / n * 360 - 180;
    const lat = (j) => Math.atan(Math.sinh(Math.PI * (1 - 2 * j / n))) * 180 / Math.PI;
    return { south: lat(y + 1), west: lon(x), north: lat(y), east: lon(x + 1) };
  }
  function railTilesFor(bounds) {
    const n = 2 ** TILE_Z;
    const tx = (lon) => Math.floor((lon + 180) / 360 * n);
    const ty = (lat) => {
      const r = lat * Math.PI / 180;
      return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
    };
    const out = [];
    for (let x = tx(bounds.west); x <= tx(bounds.east); x++) for (let y = ty(bounds.north); y <= ty(bounds.south); y++) out.push([x, y]);
    return out;
  }
  function railQuery(box) {
    const b = [box.south, box.west, box.north, box.east].map((v2) => v2.toFixed(5)).join(",");
    return `[out:json][timeout:60];(way["railway"~"^(abandoned|disused|dismantled|razed)$"](${b});way["abandoned:railway"](${b});way["disused:railway"](${b}););out tags geom;`;
  }
  function parseRailways(data) {
    const out = [];
    for (const e of data && Array.isArray(data.elements) ? data.elements : []) {
      if (e.type !== "way" || !Array.isArray(e.geometry) || e.geometry.length < 2) continue;
      const t = e.tags || {};
      const status = /^(abandoned|disused|dismantled|razed)$/.test(t.railway) ? t.railway : t["disused:railway"] ? "disused" : "abandoned";
      out.push({
        n: String(t.name || t["railway:name"] || "").slice(0, 80),
        s: status,
        h: String(t.highway || ""),
        o: String(t.operator || t["was:operator"] || "").slice(0, 60),
        g: e.geometry.map((p) => [Number(p.lat.toFixed(5)), Number(p.lon.toFixed(5))])
      });
    }
    return out;
  }
  var isComplete = (data) => !!data && Array.isArray(data.elements) && !/error/i.test(data.remark || "");
  var NOW = {
    path: "now a path",
    footway: "now a path",
    cycleway: "now a cycle path",
    track: "now a track",
    bridleway: "now a bridle trail"
  };
  function _formatOldRailway(r) {
    const now = r.h ? NOW[r.h] || "now a road" : "";
    const what = r.s === "disused" ? "Disused railway" : r.s === "razed" ? "Railway, removed" : "Old railway line";
    const lines = [esc`<b>${r.n || what}</b>`];
    lines.push(_escHtml([r.n ? what : "", now].filter(Boolean).join(" · ") || what));
    if (r.o) lines.push(esc`<span class="dw-cad-sub">${r.o}</span>`);
    return lines.join("<br>");
  }
  function loadCache() {
    try {
      const c = JSON.parse(GM_getValue(CFG.OLD_RAIL_CACHE_KEY, "{}"));
      return c && typeof c === "object" ? c : {};
    } catch (_) {
      return {};
    }
  }
  function saveCache(cache) {
    const keys = Object.keys(cache).sort((a, b) => cache[b].t - cache[a].t).slice(0, KEEP_TILES);
    try {
      GM_setValue(CFG.OLD_RAIL_CACHE_KEY, JSON.stringify(Object.fromEntries(keys.map((k) => [k, cache[k]]))));
    } catch (_) {
    }
  }
  var OldRailwaysLayerProvider = class extends LayerProvider {
    create() {
      const PANE2 = "dwOldRailPane";
      const Layer = L.Layer.extend({
        onAdd(map) {
          if (!map.getPane(PANE2)) {
            map.createPane(PANE2);
            map.getPane(PANE2).style.zIndex = "411";
          }
          this._group = L.layerGroup().addTo(map);
          this._cache = loadCache();
          this._drawn = /* @__PURE__ */ new Set();
          this._queue = [];
          this._tries = {};
          this._busy = null;
          this._busyKey = null;
          this._retryTimer = null;
          map.on("moveend", this._update, this);
          this._update();
        },
        onRemove(map) {
          map.off("moveend", this._update, this);
          if (this._busy) {
            gmCancel(this._busy);
            this._busy = null;
          }
          this._busyKey = null;
          this._queue = [];
          clearTimeout(this._retryTimer);
          this._retryTimer = null;
          this._note(false);
          if (this._group) {
            this._group.remove();
            this._group = null;
          }
        },
        _note(on, text) {
          const box = this._map && this._map.getContainer();
          if (!on) {
            if (this._noteEl) {
              this._noteEl.remove();
              this._noteEl = null;
            }
            return;
          }
          if (!this._noteEl && box) this._noteEl = L.DomUtil.create("div", "dw-at-note", box);
          if (this._noteEl) this._noteEl.textContent = text || "Loading old railways from OpenStreetMap… (slow the first time; kept for a month)";
        },
        // Keys of the squares on screen; none below the minimum zoom.
        _inView() {
          const map = this._map;
          if (!map || map.getZoom() < CFG.OLD_RAIL_MIN_ZOOM) return [];
          const b = map.getBounds();
          return railTilesFor({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }).map(([x, y]) => `${x}/${y}`);
        },
        _update() {
          const map = this._map;
          this._queue = [];
          if (!map || map.getZoom() < CFG.OLD_RAIL_MIN_ZOOM) {
            this._group && this._group.clearLayers();
            this._drawn.clear();
            return;
          }
          const want = this._inView();
          const now = Date.now();
          for (const k of want) {
            const hit = this._cache[k];
            if (hit && now - hit.t < KEEP_MS) this._draw(k, hit.r);
            else if (k !== this._busyKey) this._queue.push(k);
          }
          this._next();
        },
        _next() {
          if (this._busy || this._retryTimer || !this._queue.length || !this._map) {
            if (!this._busy && !this._retryTimer) this._note(false);
            return;
          }
          const k = this._queue.shift();
          const [x, y] = k.split("/").map(Number);
          this._note(true);
          this._busyKey = k;
          this._busy = gmGet(CFG.OVERPASS_URL, {
            method: "POST",
            timeout: 9e4,
            // Overpass refuses unidentified browser requests (406); it accepts
            // them with the page they come from.
            headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: "https://dynamic.watch/" },
            data: "data=" + encodeURIComponent(railQuery(railTileBox(x, y)))
          }, (err, r) => {
            this._busy = this._busyKey = null;
            if (!this._map) return;
            let ok = false;
            if (!err && r && r.status === 200) {
              try {
                const data = JSON.parse(r.responseText);
                if (!isComplete(data)) throw new Error("incomplete answer");
                const rails = parseRailways(data);
                this._cache[k] = { t: Date.now(), r: rails };
                saveCache(this._cache);
                this._draw(k, rails);
                ok = true;
              } catch (_) {
              }
            }
            if (!ok) {
              const n = this._tries[k] = (this._tries[k] || 0) + 1;
              const wanted = this._inView().includes(k);
              if (n <= 3) {
                if (wanted) this._queue.unshift(k);
                if (this._queue.length) this._note(true, `OpenStreetMap is busy; trying the old railways again in ${30 * n} s…`);
                else this._note(false);
                this._retryTimer = setTimeout(() => {
                  this._retryTimer = null;
                  this._next();
                }, 3e4 * n);
                return;
              }
              delete this._tries[k];
              if (!wanted) {
                this._next();
                return;
              }
              this._note(true, "Couldn't load old railways from OpenStreetMap; move the map to try again.");
              setTimeout(() => {
                if (!this._busy && !this._retryTimer) this._note(false);
              }, 8e3);
              if (!this._queue.length) return;
            }
            this._next();
          });
        },
        _draw(k, rails) {
          if (this._drawn.has(k) || !this._group || this._map.getZoom() < CFG.OLD_RAIL_MIN_ZOOM) return;
          this._drawn.add(k);
          for (const r of rails) {
            L.polyline(r.g, { pane: PANE2, color: "#fff", weight: 6, opacity: 0.7, interactive: false }).addTo(this._group);
            L.polyline(r.g, { pane: PANE2, color: r.s === "disused" ? "#57534e" : "#7c2d12", weight: 3, opacity: 0.95, dashArray: "8 4" }).bindTooltip(_formatOldRailway(r), { className: "dw-abw-tip", sticky: true }).addTo(this._group);
          }
        },
        getAttribution() {
          return 'Old railways &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
        }
      });
      return new Layer();
    }
  };

  // src/utils/pmtiles.js
  function readVarint2(bytes, pos) {
    let result = 0, shift = 0, b;
    do {
      b = bytes[pos.i++];
      result += (b & 127) * 2 ** shift;
      shift += 7;
    } while (b & 128);
    return result;
  }
  var u64 = (v2, o) => Number(v2.getBigUint64(o, true));
  function parsePmHeader(buf) {
    const v2 = new DataView(buf);
    const magic = String.fromCharCode(...new Uint8Array(buf, 0, 7));
    if (magic !== "PMTiles" || v2.getUint8(7) !== 3) throw new Error("not a PMTiles v3 file");
    return {
      rootOffset: u64(v2, 8),
      rootLength: u64(v2, 16),
      metadataOffset: u64(v2, 24),
      metadataLength: u64(v2, 32),
      leafOffset: u64(v2, 40),
      leafLength: u64(v2, 48),
      tileDataOffset: u64(v2, 56),
      tileDataLength: u64(v2, 64),
      internalCompression: v2.getUint8(97),
      tileCompression: v2.getUint8(98),
      tileType: v2.getUint8(99),
      minZoom: v2.getUint8(100),
      maxZoom: v2.getUint8(101),
      minLon: v2.getInt32(102, true) / 1e7,
      minLat: v2.getInt32(106, true) / 1e7,
      maxLon: v2.getInt32(110, true) / 1e7,
      maxLat: v2.getInt32(114, true) / 1e7
    };
  }
  function parsePmDirectory(bytes) {
    const pos = { i: 0 };
    const n = readVarint2(bytes, pos);
    const entries = new Array(n);
    let last = 0;
    for (let k = 0; k < n; k++) {
      last += readVarint2(bytes, pos);
      entries[k] = { tileId: last, offset: 0, length: 0, runLength: 0 };
    }
    for (let k = 0; k < n; k++) entries[k].runLength = readVarint2(bytes, pos);
    for (let k = 0; k < n; k++) entries[k].length = readVarint2(bytes, pos);
    for (let k = 0; k < n; k++) {
      const o = readVarint2(bytes, pos);
      entries[k].offset = o === 0 && k > 0 ? entries[k - 1].offset + entries[k - 1].length : o - 1;
    }
    return entries;
  }
  function zxyToTileId(z, x, y) {
    let acc = 0;
    for (let t = 0; t < z; t++) acc += 4 ** t;
    const n = 2 ** z;
    let d = 0, rx, ry, xx = x, yy = y;
    for (let s = n / 2; s >= 1; s /= 2) {
      rx = (xx & s) > 0 ? 1 : 0;
      ry = (yy & s) > 0 ? 1 : 0;
      d += s * s * (3 * rx ^ ry);
      if (ry === 0) {
        if (rx === 1) {
          xx = s - 1 - xx;
          yy = s - 1 - yy;
        }
        const tmp = xx;
        xx = yy;
        yy = tmp;
      }
    }
    return acc + d;
  }
  function findPmEntry(entries, tileId) {
    let lo = 0, hi = entries.length - 1;
    while (lo <= hi) {
      const mid = lo + hi >> 1, c = entries[mid].tileId - tileId;
      if (c < 0) lo = mid + 1;
      else if (c > 0) hi = mid - 1;
      else return entries[mid];
    }
    if (hi >= 0) {
      const e = entries[hi];
      if (e.runLength === 0) return e;
      if (tileId - e.tileId < e.runLength) return e;
    }
    return null;
  }
  function pmtilesReader({ fetchRange, decompress }) {
    let header = null, root = null, starting = null;
    const leaves = /* @__PURE__ */ new Map();
    const range = (o, l) => new Promise((res, rej) => fetchRange(o, l, (e, b) => e ? rej(e) : res(b)));
    const start = () => starting || (starting = (async () => {
      const first = await range(0, 16384);
      header = parsePmHeader(first);
      let rootBuf = header.rootOffset + header.rootLength <= first.byteLength ? first.slice(header.rootOffset, header.rootOffset + header.rootLength) : await range(header.rootOffset, header.rootLength);
      root = parsePmDirectory(new Uint8Array(await decompress(rootBuf, header.internalCompression)));
    })().catch((e) => {
      starting = null;
      throw e;
    }));
    const leaf = async (offset, length) => {
      const key = offset + ":" + length;
      if (!leaves.has(key)) {
        const p = range(header.leafOffset + offset, length).then((b) => decompress(b, header.internalCompression)).then((b) => parsePmDirectory(new Uint8Array(b)));
        leaves.set(key, p);
        p.catch(() => leaves.delete(key));
        if (leaves.size > 64) leaves.delete(leaves.keys().next().value);
      }
      return leaves.get(key);
    };
    return {
      async header() {
        await start();
        return header;
      },
      // The decompressed tile bytes, or null where the file has no tile.
      async tile(z, x, y) {
        await start();
        if (z < header.minZoom || z > header.maxZoom) return null;
        const id = zxyToTileId(z, x, y);
        let dir = root;
        for (let depth = 0; depth < 4; depth++) {
          const e = findPmEntry(dir, id);
          if (!e) return null;
          if (e.runLength === 0) {
            dir = await leaf(e.offset, e.length);
            continue;
          }
          const raw = await range(header.tileDataOffset + e.offset, e.length);
          return decompress(raw, header.tileCompression);
        }
        return null;
      },
      async metadata() {
        await start();
        const b = await range(header.metadataOffset, header.metadataLength);
        return JSON.parse(new TextDecoder().decode(await decompress(b, header.internalCompression)));
      }
    };
  }
  async function pmDecompress(buf, code) {
    if (code === 1 || code === 0) return buf;
    if (code !== 2) throw new Error("unsupported PMTiles compression " + code);
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).arrayBuffer();
  }

  // src/providers/uxo.js
  var UXO_KINDS = {
    "substantial-potential-uxo": { label: "Substantial UXO potential", color: "#dc2626", order: 1 },
    "slight-potential-uxo": { label: "Slight UXO potential", color: "#ea580c", order: 2 },
    "remote-potential-uxo": { label: "Remote UXO potential", color: "#ca8a04", order: 3 },
    "other-uxo": { label: "Former military training area (UXO category: Other)", color: "#a16207", order: 4 },
    "wwii-depth-charge-operations-uxo": { label: "WWII depth charge operations", color: "#0e7490", order: 5 },
    "sea-dumping-sites-uxo": { label: "Sea dumping site", color: "#2563eb", order: 6 },
    "dca": { label: "Defence controlled area", color: "#166534", order: 7 }
  };
  function uxoToElements(layerName, props, geometryType, rings) {
    if (geometryType !== 3 || !UXO_KINDS[layerName]) return null;
    const kept = rings.filter((r) => r.length > 2);
    return kept.length ? [{ type: "way", kind: layerName, geometry: kept, tags: props }] : null;
  }
  function _formatUxo(kind, p) {
    const k = UXO_KINDS[kind] || { label: "Defence site" };
    const name = String(p.siteName || p.name || "").trim();
    const desc = String(p.siteDescription || "").trim();
    const lines = [esc`<b>${name || k.label}</b>`];
    if (name) lines.push(_escHtml(k.label));
    if (desc) lines.push(esc`<span class="dw-cad-sub">${desc.length > 200 ? desc.slice(0, 199) + "…" : desc}</span>`);
    return lines.join("<br>");
  }
  function polygonContains(rings, lat, lon) {
    let inside = false;
    for (const ring of rings) if (pointInRing(lon, lat, ring.map((p) => [p.lon, p.lat]))) inside = !inside;
    return inside;
  }
  var reader = null;
  function uxoReader() {
    if (!reader) {
      reader = pmtilesReader({
        fetchRange: (offset, length, cb) => gmGet(CFG.UXO_PMTILES, {
          responseType: "arraybuffer",
          timeout: 3e4,
          headers: { Range: `bytes=${offset}-${offset + length - 1}` }
        }, (err, r) => {
          if (err || !r || r.status !== 206 && r.status !== 200 || !r.response) cb(err || new Error("http " + (r && r.status)));
          else cb(null, r.response);
        }),
        decompress: pmDecompress
      });
    }
    return reader;
  }
  var UxoLayerProvider = class extends LayerProvider {
    create() {
      const PANE2 = "dwUxoPane", DCA_PANE = "dwUxoDcaPane";
      let shapes = [];
      const tip = hoverSlot({ className: "dw-qpws-tip", order: 20 });
      let onMove = null, onOut = null;
      const layer = makeVectorTileLayer({
        label: "UXO",
        pane: PANE2,
        paneZIndex: 386,
        minZoom: CFG.UXO_MIN_ZOOM,
        // The file's tiles hold every parcel too, so fetch one fixed zoom.
        maxNativeZoom: 11,
        maxTiles: 24,
        attribution: 'UXO areas &copy; <a href="https://www.defence.gov.au/about/locations-property/unexploded-ordnance-australia" target="_blank" rel="noreferrer">Department of Defence</a>',
        fetchTile: (z, x, y, cb) => {
          let cancelled2 = false;
          uxoReader().tile(z, x, y).then(
            (buf) => {
              if (!cancelled2) cb(null, buf ? { status: 200, response: buf } : { status: 204, response: null });
            },
            (e) => {
              if (!cancelled2) cb(e, null);
            }
          );
          return { aborted: false, _xhr: { abort() {
            cancelled2 = true;
          } } };
        },
        missingIsEmpty: true,
        toElements: uxoToElements,
        onAdd: (_l, map) => {
          if (!map.getPane(DCA_PANE)) {
            const p = map.createPane(DCA_PANE);
            p.style.zIndex = "385";
            p.style.opacity = "0.15";
          }
          map.getPane(PANE2).style.opacity = "0.35";
          onMove = (e) => {
            const { lat, lng } = e.latlng;
            const hits = shapes.filter((s) => polygonContains(s.geometry, lat, lng)).sort((a, b) => UXO_KINDS[a.kind].order - UXO_KINDS[b.kind].order);
            const seen = /* @__PURE__ */ new Set(), html = [];
            for (const s of hits) {
              const h = _formatUxo(s.kind, s.tags);
              if (!seen.has(h)) {
                seen.add(h);
                html.push(h);
              }
            }
            if (!html.length) {
              tip.remove();
              return;
            }
            tip.setLatLng(e.latlng).setContent(html.join('<div class="dw-hover-sep"></div>'));
            if (!tip._map) tip.addTo(map);
          };
          onOut = () => tip.remove();
          map.on("mousemove", onMove);
          map.on("mouseout", onOut);
        },
        onRemove: (_l, map) => {
          if (onMove) {
            map.off("mousemove", onMove);
            map.off("mouseout", onOut);
          }
          onMove = onOut = null;
          tip.remove();
          shapes = [];
        },
        render: (group, elements) => {
          shapes = elements.filter((e) => e.type === "way");
          for (const el of [...shapes].sort((a, b) => UXO_KINDS[b.kind].order - UXO_KINDS[a.kind].order)) {
            const k = UXO_KINDS[el.kind];
            L.polygon(el.geometry.map((r) => r.map((g) => [g.lat, g.lon])), {
              pane: el.kind === "dca" ? DCA_PANE : PANE2,
              interactive: false,
              stroke: false,
              fillColor: k.color,
              fillOpacity: 1
            }).addTo(group);
          }
        }
      });
      return layer;
    }
  };

  // src/providers/toilets.js
  var TOILET_FIELDS = [
    "objectid",
    "facilityid",
    "name",
    "facilitytype",
    "address1",
    "town",
    "openinghours",
    "accessible",
    "drinkingwater",
    "shower",
    "babychange",
    "parking",
    "keyrequired",
    "mlak24",
    "paymentrequired",
    "dumppoint",
    "openinghoursnote",
    "accessnote"
  ];
  var yes = (v2) => v2 === true || v2 === "TRUE" || v2 === "True" || v2 === "true" || v2 === 1;
  var clean2 = (v2, max) => String(v2 == null ? "" : v2).replace(/\s+/g, " ").trim().slice(0, max);
  var PAGE_SIZE = 2e3;
  var MAX_PAGES2 = 16;
  function toiletQueryUrl(bounds, offset = 0) {
    const q = new URLSearchParams({
      where: "1=1",
      geometry: [bounds.west, bounds.south, bounds.east, bounds.north].map((v2) => v2.toFixed(5)).join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      outSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: TOILET_FIELDS.join(","),
      returnGeometry: "true",
      orderByFields: "objectid",
      resultOffset: String(offset),
      resultRecordCount: String(PAGE_SIZE),
      f: "json"
    });
    return CFG.TOILETS_SERVICE + "/query?" + q.toString();
  }
  function toiletHours(text) {
    const t = clean2(text, 160);
    if (!t || /^opening hours unknown$/i.test(t)) return "";
    const m = /^OPEN:\s*(.*)$/i.exec(t);
    return m ? "Open " + m[1].replace(/^Daylight/, "daylight").replace(/^Variable/, "variable").replace(/^Venue/, "venue") : t;
  }
  var toiletClosed = (a) => /^currently closed/i.test(clean2(a && a.openinghours, 40));
  function toiletFacts(a) {
    return [
      yes(a.accessible) && "accessible",
      yes(a.drinkingwater) && "drinking water",
      yes(a.shower) && "shower",
      yes(a.babychange) && "baby change",
      yes(a.parking) && "parking",
      yes(a.dumppoint) && "dump point",
      (yes(a.keyrequired) || yes(a.mlak24)) && "key needed",
      yes(a.paymentrequired) && "pay to use"
    ].filter(Boolean);
  }
  function toiletPageUrl(id) {
    return /^\d{1,9}$/.test(String(id)) ? `https://toiletmap.gov.au/facility/${id}` : "";
  }
  function _formatToilet(attrs, withLink) {
    const a = attrs || {};
    const name = clean2(a.name, 120) || "Public toilet";
    const where = [clean2(a.facilitytype, 40), clean2(a.address1, 80), clean2(a.town, 60)].filter((s) => s && s !== "Other").join(" · ");
    const lines = [esc`<b>${name}</b>`];
    if (where) lines.push(_escHtml(where));
    const hours = toiletHours(a.openinghours);
    if (hours) lines.push(_escHtml(hours));
    const facts = toiletFacts(a);
    if (facts.length) lines.push(esc`<span class="dw-cad-sub">${facts.join(" · ")}</span>`);
    const url = withLink && toiletPageUrl(a.facilityid);
    if (url) lines.push(esc`<a href="${url}" target="_blank" rel="noopener noreferrer">Open on the Toilet Map ↗</a>`);
    return lines.join("<br>");
  }
  var ToiletsLayerProvider = class extends LayerProvider {
    create() {
      const PANE2 = "dwToiletPane";
      const icon = (closed) => L.divIcon({
        className: "dw-wc-icon",
        html: `<span class="dw-wc-pin${closed ? " dw-wc-closed" : ""}">WC</span>`,
        iconSize: [22, 16],
        iconAnchor: [11, 8],
        popupAnchor: [0, -8],
        tooltipAnchor: [0, -8]
      });
      const Layer = L.Layer.extend({
        onAdd(map) {
          if (!map.getPane(PANE2)) {
            map.createPane(PANE2);
            map.getPane(PANE2).style.zIndex = "446";
          }
          this._group = L.layerGroup().addTo(map);
          this._seen = /* @__PURE__ */ new Map();
          map.on("moveend", this._update, this);
          this._update();
        },
        onRemove(map) {
          map.off("moveend", this._update, this);
          if (this._busy) {
            gmCancel(this._busy);
            this._busy = null;
          }
          if (this._group) {
            this._group.remove();
            this._group = null;
          }
          this._seen = null;
        },
        _update() {
          const map = this._map;
          if (!map || !this._group) return;
          if (this._busy) {
            gmCancel(this._busy);
            this._busy = null;
          }
          if (map.getZoom() < CFG.TOILETS_MIN_ZOOM) {
            this._group.clearLayers();
            this._seen.clear();
            return;
          }
          const b = map.getBounds().pad(0.15);
          this._fetchPage({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, 0);
        },
        _fetchPage(bounds, page) {
          this._busy = gmJsonGet(
            toiletQueryUrl(bounds, page * PAGE_SIZE),
            { timeout: 3e4 },
            (err, data) => {
              this._busy = null;
              if (err || data?.error || !Array.isArray(data?.features) || !this._group) return;
              if (page === 0 && this._seen.size > 5e3) {
                this._group.clearLayers();
                this._seen.clear();
              }
              for (const f of data.features) {
                const a = f.attributes || {}, g = f.geometry;
                if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y) || this._seen.has(a.objectid)) continue;
                const closed = toiletClosed(a);
                const m = L.marker([g.y, g.x], { icon: icon(closed), pane: PANE2, keyboard: false }).bindTooltip(_formatToilet(a, false), { className: "dw-abw-tip", direction: "top" }).bindPopup(() => _formatToilet(a, true), { className: "dw-abw-popup", maxWidth: 280, autoPan: false });
                m._dwData = {
                  name: [clean2(a.name, 120) || "Public toilet", toiletHours(a.openinghours), ...toiletFacts(a)].filter(Boolean).join(" · "),
                  color: closed ? "#9ca3af" : "#0369a1",
                  url: toiletPageUrl(a.facilityid)
                };
                this._seen.set(a.objectid, m);
                m.addTo(this._group);
              }
              if (data.exceededTransferLimit && page + 1 < MAX_PAGES2) this._fetchPage(bounds, page + 1);
            }
          );
        },
        getAttribution() {
          return 'Toilets &copy; <a href="https://toiletmap.gov.au/" target="_blank" rel="noreferrer">National Public Toilet Map</a> (Department of Health, Disability and Ageing, CC BY 3.0 AU)';
        }
      });
      return new Layer();
    }
  };

  // src/providers/abs-postcodes.js
  function postcodeDynamicLayers() {
    return JSON.stringify([{
      id: 0,
      source: { type: "mapLayer", mapLayerId: 0 },
      drawingInfo: {
        renderer: { type: "simple", symbol: {
          type: "esriSFS",
          style: "esriSFSNull",
          // Dark grey dashes: the planner draws routes in purple.
          outline: { type: "esriSLS", style: "esriSLSDash", color: [55, 65, 81, 220], width: 1.4 }
        } },
        showLabels: true,
        labelingInfo: [{
          labelExpression: "[poa_code_2021]",
          labelPlacement: "esriServerPolygonPlacementAlwaysHorizontal",
          symbol: {
            type: "esriTS",
            color: [31, 41, 55, 255],
            haloColor: [255, 255, 255, 255],
            haloSize: 2,
            font: { family: "Arial", size: 11, weight: "bold" }
          }
        }]
      }
    }]);
  }
  function _formatPostcode(attrs) {
    const a = attrs || {};
    const code = String(a.POA_CODE_2021 || a.poa_code_2021 || "").trim();
    const km2 = Number(a.AREA_ALBERS_SQKM || a.area_albers_sqkm);
    const lines = [esc`<b>Postcode ${code || "unknown"}</b>`];
    if (km2 > 0) lines.push(_escHtml(`${km2 >= 10 ? Math.round(km2).toLocaleString("en-AU") : km2.toFixed(1)} km²`));
    lines.push(`<span class="dw-cad-sub">ABS approximation of the postcode area</span>`);
    return lines.join("<br>");
  }
  function postcodeIdentifySource() {
    return {
      layerName: CFG.LAYER_POSTCODES,
      heading: "Postcode",
      baseUrl: CFG.ABS_POA_SERVICE,
      layers: "all:0",
      tolerance: 0,
      minZoom: CFG.ABS_POA_MIN_ZOOM,
      format: _formatPostcode
    };
  }
  function createPostcodeProvider({ makeHoverIdentify: makeHoverIdentify2 }) {
    const src = postcodeIdentifySource();
    const installHover = makeHoverIdentify2({
      baseUrl: src.baseUrl,
      layers: src.layers,
      tolerance: 0,
      minZoom: src.minZoom,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatPostcode
    });
    return arcgisExportProvider({
      baseUrl: CFG.ABS_POA_SERVICE,
      extraParams: "&dynamicLayers=" + encodeURIComponent(postcodeDynamicLayers()),
      // Large tiles: each tile labels its own piece of an area, so fewer tiles
      // means fewer repeated numbers.
      tileSize: 512,
      pane: "dwPostcodePane",
      paneZIndex: 387,
      opacity: 1,
      minZoom: CFG.ABS_POA_MIN_ZOOM,
      maxZoom: 25,
      attribution: 'Postal areas &copy; <a href="https://www.abs.gov.au/" target="_blank" rel="noreferrer">Australian Bureau of Statistics</a>, CC BY 4.0',
      onAdd: (layer, map) => installHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
  }
  function suburbDynamicLayers() {
    return JSON.stringify([{
      id: 0,
      source: { type: "mapLayer", mapLayerId: 0 },
      drawingInfo: {
        renderer: { type: "simple", symbol: {
          type: "esriSFS",
          style: "esriSFSNull",
          outline: { type: "esriSLS", style: "esriSLSSolid", color: [15, 118, 110, 200], width: 1.2 }
        } },
        showLabels: true,
        labelingInfo: [{
          labelExpression: "[sal_name_2021]",
          labelPlacement: "esriServerPolygonPlacementAlwaysHorizontal",
          symbol: {
            type: "esriTS",
            color: [17, 94, 89, 255],
            haloColor: [255, 255, 255, 255],
            haloSize: 2,
            font: { family: "Arial", size: 10, style: "italic", weight: "bold" }
          }
        }]
      }
    }]);
  }
  function _formatSuburb(attrs) {
    const a = attrs || {};
    const name = String(a.SAL_NAME_2021 || a.sal_name_2021 || "").replace(/\s*\((?:Qld|NSW|Vic\.?|SA|WA|Tas\.?|NT|ACT|OT)\)\s*$/i, "").trim();
    const state = String(a.STATE_NAME_2021 || a.state_name_2021 || "").trim();
    const km2 = Number(a.AREA_ALBERS_SQKM || a.area_albers_sqkm);
    const lines = [esc`<b>${name || "Suburb"}</b>`];
    const facts = [state, km2 > 0 ? `${km2 >= 10 ? Math.round(km2).toLocaleString("en-AU") : km2.toFixed(1)} km²` : ""].filter(Boolean).join(" · ");
    if (facts) lines.push(_escHtml(facts));
    return lines.join("<br>");
  }
  function suburbIdentifySource() {
    return {
      layerName: CFG.LAYER_SUBURBS,
      heading: "Suburb",
      baseUrl: CFG.ABS_SAL_SERVICE,
      layers: "all:0",
      tolerance: 0,
      minZoom: CFG.ABS_SAL_MIN_ZOOM,
      format: _formatSuburb
    };
  }
  function createSuburbProvider({ makeHoverIdentify: makeHoverIdentify2 }) {
    const src = suburbIdentifySource();
    const installHover = makeHoverIdentify2({
      baseUrl: src.baseUrl,
      layers: src.layers,
      tolerance: 0,
      minZoom: src.minZoom,
      tipClass: "dw-qpws-tip",
      formatTooltip: _formatSuburb
    });
    return arcgisExportProvider({
      baseUrl: CFG.ABS_SAL_SERVICE,
      extraParams: "&dynamicLayers=" + encodeURIComponent(suburbDynamicLayers()),
      tileSize: 512,
      pane: "dwSuburbPane",
      paneZIndex: 386,
      opacity: 1,
      minZoom: CFG.ABS_SAL_MIN_ZOOM,
      maxZoom: 25,
      attribution: 'Suburbs &copy; <a href="https://www.abs.gov.au/" target="_blank" rel="noreferrer">Australian Bureau of Statistics</a>, CC BY 4.0',
      onAdd: (layer, map) => installHover(layer, map),
      onRemove: (layer) => {
        if (layer._dwHoverOff) {
          layer._dwHoverOff();
          layer._dwHoverOff = null;
        }
      }
    });
  }

  // src/utils/alltrails.js
  function allTrailsExploreUrl(view) {
    const v2 = view || {};
    const n = Number(v2.north), s = Number(v2.south), w = Number(v2.west), e = Number(v2.east);
    if (![n, s, w, e].every(Number.isFinite) || n <= s || e <= w) return "";
    if (n > 90 || s < -90 || w < -180 || e > 180) return "";
    const f = (x) => x.toFixed(5);
    return `https://www.alltrails.com/explore?b_tl_lat=${f(n)}&b_tl_lng=${f(w)}&b_br_lat=${f(s)}&b_br_lng=${f(e)}`;
  }
  function allTrailsViewAround(lat, lng, km) {
    const half = (km || 10) / 2;
    const dLat = half / 111.32;
    const dLng = half / (111.32 * Math.max(0.1, Math.cos(lat * Math.PI / 180)));
    return {
      north: Math.min(90, lat + dLat),
      south: Math.max(-90, lat - dLat),
      west: Math.max(-180, lng - dLng),
      east: Math.min(180, lng + dLng)
    };
  }
  function allTrailsChunkUrls(html) {
    const out = [];
    const re = /https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_\-/]*_next\/static\/chunks\/[A-Za-z0-9_\-.]+\.js/g;
    for (const m of String(html || "").match(re) || []) if (!out.includes(m)) out.push(m);
    return out.slice(0, 150);
  }
  function allTrailsTokenIn(text) {
    for (const tok of String(text || "").match(/pk\.[A-Za-z0-9_-]{50,}\.[A-Za-z0-9_-]{15,}/g) || []) {
      try {
        const payload = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (payload && payload.u === "alltrails") return tok;
      } catch (_) {
      }
    }
    return "";
  }

  // src/providers/alltrails.js
  var clean3 = (v2, max) => String(v2 == null ? "" : v2).replace(/\s+/g, " ").trim().slice(0, max);
  var ROUTE_COLORS = { hiking: "#15803d", mountain_biking: "#b45309", biking: "#1d4ed8", running: "#be123c" };
  var ROUTE_NAMES = { hiking: "Walking route", mountain_biking: "Mountain bike route", biking: "Cycling route", running: "Running route" };
  var NETWORKS = {
    lwn: "local",
    rwn: "regional",
    nwn: "national",
    iwn: "international",
    lcn: "local",
    rcn: "regional",
    ncn: "national",
    icn: "international"
  };
  var SAC = {
    hiking: "easy walking",
    mountain_hiking: "mountain walking",
    demanding_mountain_hiking: "demanding mountain walking",
    alpine_hiking: "alpine",
    demanding_alpine_hiking: "demanding alpine",
    difficult_alpine_hiking: "difficult alpine"
  };
  var HIGHWAYS = { path: "Path", track: "Track", footway: "Footpath", cycleway: "Cycleway", bridleway: "Bridle path", steps: "Steps" };
  function atAccess(props) {
    const p = props || {};
    for (const v2 of [p.f, p.a, p.ac]) {
      if (v2 === "private" || v2 === "no" || v2 === "permit") return v2;
      if (v2 === "yes" || v2 === "designated" || v2 === "permissive") return "";
    }
    return "";
  }
  function atSegmentHtml(props) {
    const p = props || {};
    const kind = HIGHWAYS[p.h] || "Trail";
    const access = atAccess(p);
    const facts = [
      clean3(p.s, 30),
      SAC[p.sac] || "",
      Number(p.l) > 0 ? `${Number(p.l)} km section` : ""
    ].filter(Boolean).join(" · ");
    return esc`<b>${clean3(p.n, 100) || kind}</b>` + (p.n ? esc`<br>${kind}` : "") + (facts ? esc`<br>${facts}` : "") + (access ? esc`<br><span class="dw-at-warn">${access === "permit" ? "Permit needed" : access === "private" ? "Private: no public access" : "No access on foot"}</span>` : "");
  }
  function atRouteHtml(props) {
    const p = props || {};
    const kind = ROUTE_NAMES[p.type] || "Waymarked route";
    const net = NETWORKS[p.network] ? `${NETWORKS[p.network]} route` : clean3(p.network, 60);
    const sub = [kind, net, p.ref ? `marked "${clean3(p.ref, 20)}"` : ""].filter(Boolean).join(" · ");
    return esc`<b>${clean3(p.name, 100) || kind}</b><br>${sub}`;
  }
  function atPopupHtml(detailsHtml, latlng) {
    const url = latlng && Number.isFinite(latlng.lat) && Number.isFinite(latlng.lng) ? allTrailsExploreUrl(allTrailsViewAround(latlng.lat, latlng.lng, 3)) : "";
    return `<div class="dw-abw-pop">${detailsHtml}` + (url ? esc`<div><a href="${url}" target="_blank" rel="noopener noreferrer">See trails here on AllTrails ↗</a></div>` : "") + `</div>`;
  }
  function atToElements(layerName, props, geometryType, rings) {
    if (layerName === "at_routes_production" && geometryType === 2) {
      return rings.filter((r) => r.length > 1).map((r) => ({ type: "way", geometry: r, tags: props, kind: "route" }));
    }
    if (layerName === "at_osm_trail_segments_production" && geometryType === 2) {
      return rings.filter((r) => r.length > 1).map((r) => ({ type: "way", geometry: r, tags: props, kind: "segment" }));
    }
    return null;
  }
  var _lookup = null;
  function storedToken() {
    try {
      const v2 = JSON.parse(GM_getValue(CFG.ALLTRAILS_TOKEN_KEY, "null"));
      return v2 && typeof v2.tok === "string" ? v2.tok : "";
    } catch (_) {
      return "";
    }
  }
  function storeToken(tok) {
    try {
      GM_setValue(CFG.ALLTRAILS_TOKEN_KEY, tok ? JSON.stringify({ tok, t: Date.now() }) : "null");
    } catch (_) {
    }
  }
  function lookupAllTrailsToken(cb, opts) {
    const fresh = opts && opts.fresh;
    if (!fresh) {
      const tok = storedToken();
      if (tok) {
        cb(tok);
        return;
      }
    }
    if (_lookup) {
      _lookup.push(cb);
      return;
    }
    const waiting2 = _lookup = [cb];
    const done = (tok, reason) => {
      _lookup = null;
      if (tok) storeToken(tok);
      for (const fn of waiting2) fn(tok, reason);
    };
    gmGet(CFG.ALLTRAILS_PAGE, { anonymous: false, timeout: 25e3 }, (err, r) => {
      if (err || !r) {
        done("", "network");
        return;
      }
      if (r.status !== 200) {
        done("", r.status === 403 || r.status === 401 || r.status === 429 ? "blocked" : "network");
        return;
      }
      const html = r.responseText || "";
      const inPage = allTrailsTokenIn(html);
      if (inPage) {
        done(inPage);
        return;
      }
      const urls = allTrailsChunkUrls(html);
      if (!urls.length) {
        done("", "notfound");
        return;
      }
      let next = 0, active = 0, finished = false;
      const pump = () => {
        if (finished) return;
        if (next >= urls.length && !active) {
          finished = true;
          done("", "notfound");
          return;
        }
        while (active < 4 && next < urls.length) {
          active++;
          gmGet(urls[next++], { timeout: 25e3 }, (e2, r2) => {
            active--;
            if (finished) return;
            const tok = !e2 && r2 && r2.status === 200 ? allTrailsTokenIn(r2.responseText || "") : "";
            if (tok) {
              finished = true;
              done(tok);
              return;
            }
            pump();
          });
        }
      };
      pump();
    });
  }
  var NOTES = {
    blocked: "AllTrails asked for a human check. Open alltrails.com in this browser once, then switch this layer off and on.",
    network: "Couldn't reach AllTrails. Switch this layer off and on to try again.",
    notfound: "Couldn't find AllTrails' map key; their site may have changed."
  };
  var AllTrailsLayerProvider = class extends LayerProvider {
    create() {
      const PANE2 = "dwAllTrailsPane";
      let token = "";
      let retried = false;
      let note = null;
      const showNote = (map, reason) => {
        hideNote();
        if (!map || !reason) return;
        note = L.DomUtil.create("div", "dw-at-note", map.getContainer());
        note.innerHTML = _escHtml(NOTES[reason] || NOTES.network) + (reason === "blocked" ? ` <a href="${CFG.ALLTRAILS_PAGE}" target="_blank" rel="noopener noreferrer">Open AllTrails ↗</a>` : "");
        L.DomEvent.disableClickPropagation(note);
      };
      const hideNote = () => {
        if (note && note.parentNode) note.remove();
        note = null;
      };
      const obtain = (layer2, fresh) => lookupAllTrailsToken((tok, reason) => {
        token = tok;
        if (!layer2._map) return;
        if (tok) {
          hideNote();
          layer2.refresh();
        } else showNote(layer2._map, reason);
      }, { fresh });
      const layer = makeVectorTileLayer({
        label: "AllTrails",
        pane: PANE2,
        paneZIndex: 414,
        minZoom: CFG.ALLTRAILS_MIN_ZOOM,
        padBounds: 0.05,
        maxNativeZoom: CFG.ALLTRAILS_MAX_NATIVE_Z,
        attribution: 'Trail map © <a href="https://www.alltrails.com/" target="_blank" rel="noreferrer">AllTrails</a>, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
        isReady: () => !!token,
        tileUrl: (z, x, y) => `${CFG.ALLTRAILS_TILES}/${z}/${x}/${y}.vector.pbf?access_token=${token}`,
        missingIsEmpty: true,
        // A refused tile means the remembered key has been replaced: look it up again, once.
        onTileError: (status) => {
          if (status !== 401 && status !== 403 || retried) return;
          retried = true;
          token = "";
          obtain(layer, true);
        },
        onAdd: () => {
          retried = false;
          if (!token) obtain(layer, false);
        },
        onRemove: () => hideNote(),
        toElements: atToElements,
        render: (group, elements, tz) => {
          const line = (el, style, html) => {
            const latlngs = el.geometry.map((g) => [g.lat, g.lon]);
            L.polyline(latlngs, { pane: PANE2, interactive: false, ...style }).addTo(group);
            let clicked = null;
            L.polyline(latlngs, { pane: PANE2, color: "#000", weight: 14, opacity: 0 }).on("click", (e) => {
              clicked = e.latlng;
            }).bindTooltip(html, { className: "dw-abw-tip", sticky: true }).bindPopup(() => atPopupHtml(html, clicked), { className: "dw-abw-popup", maxWidth: 280, autoPan: false }).addTo(group);
          };
          if (tz >= 12) for (const el of elements) {
            if (el.kind !== "segment") continue;
            const closed = atAccess(el.tags);
            line(el, {
              color: closed ? "#b91c1c" : el.tags.h === "track" ? "#92400e" : "#166534",
              weight: 2,
              opacity: 0.85,
              dashArray: closed ? "2 5" : el.tags.h === "track" ? "7 4" : "4 4"
            }, atSegmentHtml(el.tags));
          }
          for (const el of elements) {
            if (el.kind !== "route") continue;
            L.polyline(el.geometry.map((g) => [g.lat, g.lon]), { pane: PANE2, color: "#fff", weight: 6, opacity: 0.8, interactive: false }).addTo(group);
            line(el, { color: ROUTE_COLORS[el.tags.type] || "#15803d", weight: 3, opacity: 0.95 }, atRouteHtml(el.tags));
          }
        }
      });
      return layer;
    }
  };

  // src/utils/route-features.js
  var M_PER_DEG = 63710088e-1 * Math.PI / 180;
  var ABBREVIATIONS = [
    ["National Park", "NP"],
    ["Conservation Park", "CP"],
    ["Creek", "Ck"],
    ["Track", "Trk"],
    ["Trail", "Trl"],
    ["Road", "Rd"],
    ["Street", "St"],
    ["Mountain", "Mtn"],
    ["Mount", "Mt"],
    ["Drive", "Dr"],
    ["Avenue", "Ave"],
    ["Highway", "Hwy"],
    ["Lane", "Ln"],
    ["Parade", "Pde"],
    ["Crescent", "Cres"],
    ["Terrace", "Tce"],
    ["Esplanade", "Esp"],
    ["Boulevard", "Bvd"],
    ["Lookout", "Lkt"]
  ].map(([word, short]) => [new RegExp("\\b" + word + "\\b", "g"), short]);
  function abbreviate(name) {
    return ABBREVIATIONS.reduce((text, [re, short]) => text.replace(re, short), String(name || ""));
  }
  function segmentGrid(segments, cell) {
    const grid = /* @__PURE__ */ new Map();
    segments.forEach((s, i) => {
      const x0 = Math.floor(Math.min(s.a[0], s.b[0]) / cell), x1 = Math.floor(Math.max(s.a[0], s.b[0]) / cell);
      const y0 = Math.floor(Math.min(s.a[1], s.b[1]) / cell), y1 = Math.floor(Math.max(s.a[1], s.b[1]) / cell);
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const key = x + "," + y;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(i);
        }
      }
    });
    return {
      near(minLng, minLat, maxLng, maxLat) {
        const found = /* @__PURE__ */ new Set();
        for (let x = Math.floor(minLng / cell); x <= Math.floor(maxLng / cell); x++) {
          for (let y = Math.floor(minLat / cell); y <= Math.floor(maxLat / cell); y++) {
            for (const i of grid.get(x + "," + y) || []) found.add(i);
          }
        }
        return found;
      }
    };
  }
  function routeSegments(route) {
    const segments = [];
    (route.parts || []).forEach(({ points, cum }, part) => {
      for (let i = 1; i < points.length; i++) {
        segments.push({ a: points[i - 1], b: points[i], from: cum[i - 1], to: cum[i], part });
      }
    });
    return segments;
  }
  function crossAt(p, q, a, b) {
    const rx = q[0] - p[0], ry = q[1] - p[1], sx = b[0] - a[0], sy = b[1] - a[1];
    const d = rx * sy - ry * sx;
    if (!d) return null;
    const t = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / d;
    const u = ((a[0] - p[0]) * ry - (a[1] - p[1]) * rx) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
  }
  var metresBetween = (p, q) => {
    const k = Math.cos((p[1] + q[1]) / 2 * Math.PI / 180);
    return Math.hypot((q[0] - p[0]) * k, q[1] - p[1]) * M_PER_DEG;
  };
  function creekCrossings(route, waterways, { mergeM = 150 } = {}) {
    const segments = routeSegments(route);
    if (!segments.length) return [];
    const grid = segmentGrid(segments, 0.01);
    const hits = [];
    for (const w of waterways || []) {
      const line = w.line || [];
      for (let i = 1; i < line.length; i++) {
        const p = line[i - 1], q = line[i];
        for (const k of grid.near(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]))) {
          const s = segments[k];
          const t = crossAt(s.a, s.b, p, q);
          if (t == null) continue;
          hits.push({
            along: s.from + (s.to - s.from) * t,
            name: w.name || "",
            cls: w.cls || "",
            part: s.part,
            lng: s.a[0] + (s.b[0] - s.a[0]) * t,
            lat: s.a[1] + (s.b[1] - s.a[1]) * t
          });
        }
      }
    }
    hits.sort((x, y) => x.along - y.along);
    const merged = [];
    for (const hit of hits) {
      const last = merged[merged.length - 1];
      const sameName = !last || !hit.name || !last.name || last.name === hit.name;
      if (last && hit.part === last.part && hit.along - last.along <= mergeM && sameName) {
        if (!last.name && hit.name) Object.assign(last, { name: hit.name, cls: hit.cls });
        continue;
      }
      merged.push({ ...hit });
    }
    const features = [];
    for (const hit of merged) {
      const same = features.find((f) => f.part === hit.part && (!f.name || !hit.name || f.name === hit.name) && metresBetween([f.lng, f.lat], [hit.lng, hit.lat]) < 30);
      if (same) {
        same.passes.push(hit.along);
        if (!same.name) {
          same.name = hit.name;
          same.cls = hit.cls;
        }
        continue;
      }
      features.push({ lng: hit.lng, lat: hit.lat, name: hit.name, cls: hit.cls, passes: [hit.along], part: hit.part });
    }
    return features;
  }
  function trackSections(samples, roads, { snapM = 15, minM = 300, gapM = 100, briefM = 150, skipStartM = 100 } = {}) {
    const segments = [];
    for (const r of roads || []) {
      if (!r.name) continue;
      for (let i = 1; i < (r.line || []).length; i++) segments.push({ a: r.line[i - 1], b: r.line[i], name: r.name, cls: r.cls || "" });
    }
    if (!segments.length || !samples.length) return [];
    const grid = segmentGrid(segments, 2e-3);
    const pad = snapM / M_PER_DEG;
    const nearest = (s) => {
      const k = Math.cos(s.lat * Math.PI / 180);
      let best = null, bestD = snapM;
      for (const i of grid.near(s.lng - pad / k, s.lat - pad, s.lng + pad / k, s.lat + pad)) {
        const g = segments[i];
        const ax = (g.a[0] - s.lng) * k, ay = g.a[1] - s.lat, bx = (g.b[0] - s.lng) * k, by = g.b[1] - s.lat;
        const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
        const d = Math.hypot(ax + t * dx, ay + t * dy) * M_PER_DEG;
        if (d <= bestD) {
          best = g;
          bestD = d;
        }
      }
      return best;
    };
    const runs = [];
    let run = null, part = 0, gapExceeded = false;
    for (const s of samples) {
      if (s.partStart) {
        if (run) {
          runs.push(run);
          run = null;
        }
        part++;
        gapExceeded = false;
      }
      const road = nearest(s);
      if (!road) {
        if (run && s.along - run.to > gapM) {
          runs.push(run);
          run = null;
          gapExceeded = true;
        }
        continue;
      }
      if (run && run.part === part && run.name === road.name && !gapExceeded) {
        run.to = s.along;
        continue;
      }
      if (run) runs.push(run);
      run = {
        part,
        name: road.name,
        cls: road.cls,
        from: s.along,
        to: s.along,
        lng: s.lng,
        lat: s.lat,
        afterGap: gapExceeded
      };
      gapExceeded = false;
    }
    if (run) runs.push(run);
    const merged = [];
    let afterGap = false;
    for (const r of runs) {
      afterGap || (afterGap = r.afterGap);
      if (r.to - r.from < briefM) continue;
      const last = merged[merged.length - 1];
      if (last && last.part === r.part && last.name === r.name && !afterGap) last.to = r.to;
      else merged.push({ ...r });
      afterGap = false;
    }
    const sections = [];
    for (const r of merged)
      if (r.to - r.from >= minM && r.from >= skipStartM)
        sections.push({ along: r.from, to: r.to, name: r.name, cls: r.cls, lng: r.lng, lat: r.lat });
    return sections;
  }
  function turningPoints(values, hysteresis) {
    const points = [{ i: 0, v: values[0] }];
    let dir = 0, hi = { i: 0, v: values[0] }, lo = { i: 0, v: values[0] };
    for (let i = 1; i < values.length; i++) {
      const v2 = values[i];
      if (v2 > hi.v) hi = { i, v: v2 };
      if (v2 < lo.v) lo = { i, v: v2 };
      if (dir >= 0 && hi.v - v2 > hysteresis) {
        if (hi.i > points[points.length - 1].i) points.push(hi);
        dir = -1;
        lo = { i, v: v2 };
      } else if (dir <= 0 && v2 - lo.v > hysteresis) {
        if (lo.i > points[points.length - 1].i) points.push(lo);
        dir = 1;
        hi = { i, v: v2 };
      }
    }
    const end = dir > 0 ? hi : dir < 0 ? lo : { i: values.length - 1, v: values[values.length - 1] };
    if (end.i > points[points.length - 1].i) points.push(end);
    return points;
  }
  function climbPieces(samples, ele, ia, ib, flatM, flatGrade) {
    const flat = new Uint8Array(ib - ia + 1);
    for (let j = ia, k = ia; j <= ib; j++) {
      while (k < ib && samples[k].along - samples[j].along < flatM) k++;
      const run = samples[k].along - samples[j].along;
      if (run >= flatM && ele[k] - ele[j] < flatGrade * run) flat.fill(1, j - ia, k - ia + 1);
    }
    const grow = (m, by) => {
      const end = by > 0 ? ib : ia;
      let at = m, firstGentle = null;
      while (at !== end) {
        const next = at + by, rise = (ele[next] - ele[at]) * by;
        if (!(rise > 0)) break;
        if (rise < flatGrade * Math.abs(samples[next].along - samples[at].along)) firstGentle ?? (firstGentle = at);
        if (!flat[next - ia]) return firstGentle ?? at;
        at = next;
      }
      return at;
    };
    const pieces = [];
    for (let j = ia; j <= ib; j++) {
      if (flat[j - ia]) continue;
      let end = j;
      while (end < ib && !flat[end + 1 - ia]) end++;
      const s = grow(j, -1), e = grow(end, 1);
      let low = s, high = s;
      for (let m = s; m <= e; m++) if (ele[m] > ele[high]) high = m;
      for (let m = s; m <= high; m++) if (ele[m] <= ele[low]) low = m;
      const tol = Math.max(1, 0.03 * (ele[high] - ele[low]));
      let start = low, top = high;
      while (start < top && ele[start + 1] <= ele[low] + tol) start++;
      while (top > start && ele[top - 1] >= ele[high] - tol) top--;
      if (top > start) pieces.push([start, top, ele[low], ele[high]]);
      j = end;
    }
    return pieces;
  }
  function smoothProfile(elevations, samples) {
    const out = new Float64Array(samples.length).fill(NaN);
    let from = -1, to = -1;
    for (let i = 0; i <= samples.length; i++) {
      if (from >= 0 && (i === samples.length || samples[i].partStart || i - to > 2)) {
        const run = elevations.slice(from, to + 1);
        out.set(smoothElevations(run, 5, { symmetric: true }), from);
        from = -1;
      }
      if (!Number.isFinite(elevations[i])) continue;
      if (from < 0) from = i;
      to = i;
    }
    return out;
  }
  function findClimbs(samples, elevations, {
    minGain = 40,
    minGrade = 0.03,
    hysteresis = 12,
    steepM = 200,
    flatM = 400,
    flatGrade = 0.01
  } = {}) {
    if (!elevations || elevations.length !== samples.length) return [];
    const ele = smoothProfile(elevations, samples);
    const climbs = [];
    let start = 0;
    for (let i = 1; i <= samples.length; i++) {
      const breaks = i === samples.length || samples[i].partStart || !Number.isFinite(ele[i]) || !Number.isFinite(ele[start]);
      if (!breaks) continue;
      if (Number.isFinite(ele[start]) && i - start > 2) {
        const offset = start;
        const values = Array.from(ele.subarray ? ele.subarray(start, i) : ele.slice(start, i));
        const points = turningPoints(values, hysteresis);
        for (let k = 1; k < points.length; k++) {
          const a = points[k - 1], b = points[k];
          if (b.v <= a.v) continue;
          for (const [ia, ib, base, top] of climbPieces(samples, ele, a.i + offset, b.i + offset, flatM, flatGrade)) {
            const gain = top - base, length = samples[ib].along - samples[ia].along;
            if (gain < minGain || !(length > 0) || gain / length < minGrade) continue;
            let steepest = gain / length;
            for (let j = ia, m = ia; j < ib; j++) {
              while (m < ib && samples[m].along - samples[j].along < steepM) m++;
              const run = samples[m].along - samples[j].along;
              if (run >= steepM * 0.75) steepest = Math.max(steepest, (ele[m] - ele[j]) / run);
            }
            climbs.push({
              from: samples[ia].along,
              to: samples[ib].along,
              gain,
              length,
              grade: gain / length,
              steepest,
              base,
              top,
              startIndex: ia,
              endIndex: ib
            });
          }
        }
      }
      start = i;
    }
    return climbs;
  }
  var gainText = (metres, metric) => metric ? Math.round(metres) + "m" : Math.round(metres * 3.28084) + "ft";
  var firstFitting = (candidates, maxLength) => candidates.find((text) => text.length <= maxLength) || candidates[candidates.length - 1];
  function climbLabel(climb, metric = true, maxLength = 16) {
    const gain = gainText(climb.gain, metric);
    const d = climb.length / (metric ? 1e3 : 1609.344);
    return firstFitting([`Climb ${gain} ${d.toFixed(1)}${metric ? "k" : "mi"}`, `Climb ${gain}`, `+${gain}`], maxLength);
  }
  function climbTopLabel(climb, metric = true, maxLength = 16) {
    const gain = gainText(climb.gain, metric);
    return firstFitting([`Top ${gain} climb`, `Top ${gain}`, "Top"], maxLength);
  }

  // src/providers/route-pois.js
  var POI_CATEGORIES = [
    { id: "climb", label: "Climbs", icon: "fa-line-chart", color: "#d84315", types: ["climb"] },
    { id: "climbtop", label: "Climb tops", icon: "fa-flag", color: "#6a1b9a", types: ["climb_top"] },
    { id: "creek", label: "Creek crossings", glyph: "≈", color: "#0277bd", types: ["creek_crossing"] },
    { id: "track", label: "Track sections", icon: "fa-road", color: "#6d4c41", types: ["track_section"] },
    {
      id: "water",
      label: "Water",
      icon: "fa-tint",
      color: "#1e88e5",
      types: ["drinking_water", "water_point", "water_tap", "spring"]
    },
    {
      id: "toilets",
      label: "Toilets",
      glyph: "WC",
      color: "#5d4037",
      types: ["toilets"]
    },
    {
      id: "food",
      label: "Food & drink",
      icon: "fa-coffee",
      color: "#ef6c00",
      types: ["cafe", "restaurant", "fast_food", "pub", "bar", "biergarten", "ice_cream", "food_court"]
    },
    {
      id: "shop",
      label: "Shops & fuel",
      icon: "fa-shopping-cart",
      color: "#2e7d32",
      types: ["supermarket", "convenience", "bakery", "greengrocer", "deli", "fuel"]
    },
    {
      id: "views",
      label: "Views & peaks",
      icon: "fa-binoculars",
      color: "#7b1fa2",
      types: ["viewpoint", "peak", "volcano"]
    },
    {
      id: "shelter",
      label: "Shelter & camping",
      icon: "fa-home",
      color: "#455a64",
      types: ["shelter", "alpine_hut", "wilderness_hut", "camp_site"]
    },
    {
      id: "parking",
      label: "Car parks & picnic",
      glyph: "P",
      color: "#546e7a",
      types: ["parking", "picnic_site"]
    },
    {
      id: "medical",
      label: "Medical",
      icon: "fa-medkit",
      color: "#c62828",
      types: ["pharmacy", "hospital", "defibrillator"]
    },
    {
      id: "bike",
      label: "Bike",
      icon: "fa-wrench",
      color: "#00838f",
      types: ["bicycle_repair_station", "bicycle"]
    },
    // Queensland only; hidden until switched on in the list.
    {
      id: "marks",
      label: "Survey marks",
      glyph: "△",
      color: "#15803d",
      types: ["survey_mark"],
      defaultHidden: true
    }
  ];
  var CATEGORY = Object.fromEntries(POI_CATEGORIES.map((c) => [c.id, c]));
  var CATEGORY_BY_TYPE = new Map(
    POI_CATEGORIES.flatMap((c) => c.types.map((type) => [type, c.id]))
  );
  var TYPE_LABELS = {
    drinking_water: "Drinking water",
    water_point: "Water point",
    water_tap: "Water tap",
    spring: "Spring",
    toilets: "Toilets",
    cafe: "Café",
    restaurant: "Restaurant",
    fast_food: "Fast food",
    pub: "Pub",
    bar: "Bar",
    biergarten: "Beer garden",
    ice_cream: "Ice cream",
    food_court: "Food court",
    supermarket: "Supermarket",
    convenience: "Convenience store",
    bakery: "Bakery",
    greengrocer: "Greengrocer",
    deli: "Deli",
    fuel: "Fuel station",
    viewpoint: "Viewpoint",
    peak: "Peak",
    volcano: "Volcano",
    shelter: "Shelter",
    alpine_hut: "Hut",
    wilderness_hut: "Hut",
    camp_site: "Campsite",
    pharmacy: "Pharmacy",
    hospital: "Hospital",
    defibrillator: "Defibrillator",
    bicycle_repair_station: "Bike repair",
    bicycle: "Bike shop",
    parking: "Car park",
    picnic_site: "Picnic area",
    climb: "Climb",
    climb_top: "Top of climb",
    creek_crossing: "Creek crossing",
    track_section: "Track or road",
    survey_mark: "Survey mark"
  };
  var TYPE_GLYPHS = { peak: "▲", volcano: "▲" };
  var COURSE_TYPES = /* @__PURE__ */ new Set(["climb", "climb_top", "creek_crossing", "track_section"]);
  var TRACK_KINDS2 = {
    path: "path",
    track: "track",
    minor: "road",
    service: "road",
    tertiary: "road",
    secondary: "main road",
    primary: "main road",
    trunk: "highway",
    motorway: "motorway"
  };
  var POI_RADIUS_OPTIONS = [50, 100, 250, 500];
  function classifyPoi(layerName, props) {
    if (layerName === "mountain_peak") {
      const type2 = String(props.class || "");
      return type2 === "peak" || type2 === "volcano" ? { category: "views", type: type2 } : null;
    }
    if (layerName !== "poi") return null;
    const type = String(props.subclass || props.class || "");
    const category = CATEGORY_BY_TYPE.get(type);
    return category ? { category, type } : null;
  }
  function cleanName(value) {
    return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
  }
  var LINE_WATERWAYS = /* @__PURE__ */ new Set(["river", "stream", "canal"]);
  function decodePoiTile(buffer, z, x, y) {
    const n = 2 ** z;
    const pois = [], busStops = [], lines = [];
    for (const layer of mvtDecode(buffer)) {
      const water = layer.name === "waterway", road = layer.name === "transportation_name";
      if (layer.name !== "poi" && layer.name !== "mountain_peak" && !water && !road) continue;
      const ext = layer.extent || 4096;
      for (const f of layer.features) {
        const props = {};
        for (let i = 0; i + 1 < f.tags.length; i += 2) {
          props[layer.keys[f.tags[i]]] = layer.values[f.tags[i + 1]];
        }
        if (water || road) {
          const name = cleanName(props.name);
          if (f.type !== 2 || water && !LINE_WATERWAYS.has(String(props.class)) || road && !name) continue;
          for (const line of decodeGeometry(f.geom)) {
            if (line.length > 1) lines.push({ kind: water ? "water" : "road", name, cls: String(props.class || ""), ext, xy: Int16Array.from(line.flat()) });
          }
          continue;
        }
        const busStop = layer.name === "poi" && props.subclass === "bus_stop";
        const kind = busStop ? null : classifyPoi(layer.name, props);
        if (!busStop && !kind) continue;
        const p = decodeGeometry(f.geom)[0]?.[0];
        if (!p) continue;
        const lng = (x + p[0] / ext) / n * 360 - 180;
        const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + p[1] / ext) / n))) * 180 / Math.PI;
        if (busStop) {
          busStops.push([lng, lat]);
          continue;
        }
        const ele = Number(props.ele);
        pois.push({
          ...kind,
          name: cleanName(props.name),
          ele: props.ele != null && Number.isFinite(ele) ? Math.round(ele) : null,
          lng,
          lat
        });
      }
    }
    return { pois, busStops, lines, z, x, y };
  }
  function tileLines(tile) {
    const n = 2 ** tile.z;
    return (tile.lines || []).map(({ kind, name, cls, ext, xy }) => {
      const line = [];
      for (let i = 0; i + 1 < xy.length; i += 2) {
        line.push([
          (tile.x + xy[i] / ext) / n * 360 - 180,
          Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + xy[i + 1] / ext) / n))) * 180 / Math.PI
        ]);
      }
      return { kind, name, cls, line };
    });
  }
  function courseFeatures({ route, samples, elevations, lines, metric = true }) {
    const items = [], ids = /* @__PURE__ */ new Set();
    const baseId = (type, lng, lat) => type + ":" + lat.toFixed(5) + "," + lng.toFixed(5);
    const item = (type, category, at, name, passes, extra) => {
      let id = baseId(type, at.lng, at.lat);
      for (let i = 2; ids.has(id); i++) id = id.replace(/#\d+$/, "") + "#" + i;
      ids.add(id);
      return {
        id,
        category,
        type,
        name,
        ele: null,
        lng: at.lng,
        lat: at.lat,
        passes: passes.map((along) => ({ along, offset: 0 })),
        along: passes[0],
        offset: 0,
        ...extra
      };
    };
    for (const c of creekCrossings(route, lines.filter((l) => l.kind === "water"))) {
      items.push(item("creek_crossing", "creek", c, c.name, c.passes, { cls: c.cls }));
    }
    for (const t of trackSections(samples, lines.filter((l) => l.kind === "road"))) {
      items.push(item("track_section", "track", t, t.name, [t.along], { cls: t.cls, until: t.to }));
    }
    for (const c of findClimbs(samples, elevations)) {
      const base = samples[c.startIndex], top = samples[c.endIndex];
      items.push(item("climb", "climb", base, climbLabel(c, metric), [c.from], { climb: c, ele: Math.round(c.base) }));
      items.push(item("climb_top", "climbtop", top, climbTopLabel(c, metric), [c.to], { climb: c, ele: Math.round(c.top) }));
    }
    if (items.length) {
      const index = createRouteIndex(route, 1);
      for (const poi of items) {
        const visits = routePasses(index, poi.lng, poi.lat);
        if (visits.length > 1) poi.spacingPasses = visits;
      }
    }
    return items;
  }
  function selectRoutePois(tiles, route, radius) {
    const index = createRouteIndex(route, radius);
    const stopCells = /* @__PURE__ */ new Map();
    const cellKey = (lng, lat) => Math.round(lng * 2e3) + "," + Math.round(lat * 2e3);
    for (const tile of tiles) {
      for (const stop of tile.busStops || []) {
        const key = cellKey(stop[0], stop[1]);
        if (!stopCells.has(key)) stopCells.set(key, []);
        stopCells.get(key).push(stop);
      }
    }
    const nearBusStop = (poi) => {
      const cx = Math.round(poi.lng * 2e3), cy = Math.round(poi.lat * 2e3);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const stop of stopCells.get(cx + dx + "," + (cy + dy)) || []) {
            if (haversine(stop, [poi.lng, poi.lat]) <= 25) return true;
          }
        }
      }
      return false;
    };
    const seen = /* @__PURE__ */ new Map(), ids = /* @__PURE__ */ new Set(), kept = [];
    for (const tile of tiles) {
      for (const poi of tile.pois || []) {
        if (poi.type === "shelter" && nearBusStop(poi)) continue;
        const key = poi.type + "|" + poi.name.toLowerCase();
        const same = seen.get(key) || [];
        if (same.some((q) => haversine([q.lng, q.lat], [poi.lng, poi.lat]) < 15)) continue;
        const passes = routePasses(index, poi.lng, poi.lat);
        if (!passes.length) continue;
        same.push(poi);
        seen.set(key, same);
        let id = poi.type + ":" + poi.lat.toFixed(5) + "," + poi.lng.toFixed(5);
        for (let i = 2; ids.has(id); i++) id = id.replace(/#\d+$/, "") + "#" + i;
        ids.add(id);
        kept.push({
          ...poi,
          id,
          passes,
          along: passes[0].along,
          offset: Math.min(...passes.map((pass) => pass.offset))
        });
      }
    }
    return kept.sort((a, b) => a.along - b.along || a.offset - b.offset);
  }
  function poiTypeLabel(poi) {
    return TYPE_LABELS[poi.type] || CATEGORY[poi.category]?.label || "Point of interest";
  }
  var NAME_MODES = [
    { id: "name", label: "Name only" },
    { id: "km", label: "Distance + name" }
  ];
  var DISTANCE_PREFIX = /^(\d+(?:\.\d)?(?:k|mi)) (.*)$/;
  function fitName(poi, room, metric) {
    let base;
    if (poi.climb && poi.type === "climb") base = climbLabel(poi.climb, metric, room);
    else if (poi.climb && poi.type === "climb_top") base = climbTopLabel(poi.climb, metric, room);
    else base = (poi.name || poiTypeLabel(poi)).replace(/\s+/g, " ").trim();
    if (base.length > room) base = abbreviate(base);
    return base.slice(0, room);
  }
  function waypointLabel(poi, { mode = "name", along = poi.along, metric = true, maxLength = 16 } = {}) {
    const max = Math.max(1, maxLength);
    let prefix = "";
    if (mode === "km" && Number.isFinite(along)) {
      const d = along / (metric ? 1e3 : 1609.344);
      prefix = (d < 10 ? d.toFixed(1) : String(Math.round(d))) + (metric ? "k" : "mi") + " ";
    }
    return (prefix + fitName(poi, Math.max(1, max - prefix.length), metric)).slice(0, max).trim();
  }
  function looksGenerated(name, poi, { metric = true, maxLength = 16 } = {}) {
    const max = Math.max(1, maxLength);
    const text = String(name || "").trim();
    if (!text) return false;
    const m = DISTANCE_PREFIX.exec(text);
    if (m && m[2] === fitName(poi, Math.max(1, max - m[1].length - 1), metric).trim()) return true;
    return text === fitName(poi, max, metric).trim();
  }
  var CLIMB_NAMES = {
    climb: /^(Climb \d+(m|ft)( [\d.]+(k|mi))?|\+\d+(m|ft))$/,
    climb_top: /^Top( \d+(m|ft)( climb)?)?$/
  };
  function nameSuits(name, poi, opts) {
    if (looksGenerated(name, poi, opts)) return true;
    const shape = poi.climb && CLIMB_NAMES[poi.type];
    return !!shape && shape.test(String(name || "").trim().replace(DISTANCE_PREFIX, "$2"));
  }
  function poiForWaypoint(wp, pois, opts) {
    let best = null, nearest = SAME_SPOT_M, suited = false;
    for (const poi of pois || []) {
      const d = haversine([wp.lng, wp.lat], [poi.lng, poi.lat]);
      if (d >= SAME_SPOT_M) continue;
      const suits = !!wp.mine && nameSuits(wp.name, poi, opts);
      if (suits === suited ? d < nearest : suits) {
        best = poi;
        nearest = d;
        suited = suits;
      }
    }
    return best;
  }
  function planUpAhead(pois, waypoints, { all = pois, ...opts } = {}) {
    const on = /* @__PURE__ */ new Map();
    const placed = /* @__PURE__ */ new Set();
    const shown = new Set(pois || []);
    for (const wp of waypoints || []) {
      const best = poiForWaypoint(wp, wp.mine ? all : pois, opts);
      if (!best || !shown.has(best)) continue;
      const current = on.get(best.id);
      if (!current || current.mine && !wp.mine) on.set(best.id, wp);
    }
    const taken = (pois || []).filter((poi) => on.has(poi.id) && !on.get(poi.id).mine);
    const candidates = (pois || []).filter((poi) => !on.has(poi.id) || on.get(poi.id).mine);
    const chosen = thinClusters(candidates, taken);
    const add = [];
    for (const poi of chosen) {
      const wp = on.get(poi.id);
      if (wp) placed.add(wp.id);
      else add.push(poi);
    }
    const remove = (waypoints || []).filter((wp) => wp.mine && !placed.has(wp.id));
    return { add, remove, kept: placed.size, skipped: candidates.length - chosen.length };
  }
  var CATEGORY_PRIORITY = {
    water: 0,
    toilets: 1,
    food: 2,
    shop: 2,
    medical: 3,
    climb: 4,
    climbtop: 4,
    creek: 5,
    track: 6,
    views: 7,
    shelter: 7,
    bike: 7,
    marks: 8
  };
  var TYPE_PRIORITY = { picnic_site: 8, parking: 9 };
  function waypointPriority(poi) {
    return TYPE_PRIORITY[poi.type] ?? CATEGORY_PRIORITY[poi.category] ?? 7;
  }
  var SAME_SPOT_M = 15;
  function sameStretch(a, b, windowM) {
    const apart = haversine([a.lng, a.lat], [b.lng, b.lat]);
    if (apart < SAME_SPOT_M) return true;
    const passes = (poi) => poi.spacingPasses || (poi.passes?.length ? poi.passes : [poi]);
    return passes(a).some((p) => passes(b).some((q) => Math.abs(p.along - q.along) <= windowM && apart <= (windowM + (p.offset ?? 0) + (q.offset ?? 0)) * 1.05));
  }
  function thinClusters(candidates, taken = [], windowM = 100) {
    const pool = (candidates || []).map((poi, index) => ({ poi, index })).filter(({ poi }) => !taken.some((stop) => sameStretch(poi, stop, windowM))).sort((a, b) => waypointPriority(a.poi) - waypointPriority(b.poi) || a.poi.along - b.poi.along || a.index - b.index);
    const keep = [];
    for (const { poi } of pool) {
      if (keep.some((chosen) => sameStretch(chosen, poi, windowM))) continue;
      keep.push(poi);
    }
    return keep.sort((a, b) => a.along - b.along);
  }
  function formatRouteDistance(metres, metric = true) {
    return metric ? (metres / 1e3).toFixed(1) + " km" : (metres / 1609.344).toFixed(1) + " mi";
  }
  function formatRange(from, to, metric = true) {
    const unit = metric ? 1e3 : 1609.344;
    return (from / unit).toFixed(1) + "–" + (to / unit).toFixed(1) + (metric ? " km" : " mi");
  }
  var SUPPLY_GAPS = {
    water: ["water"],
    resupply: ["water", "food", "shop"]
  };
  function supplyGap(pois, total, categories) {
    const wanted = new Set(categories);
    const sources = (pois || []).filter((poi) => wanted.has(poi.category));
    const gap = longestGap(sources.flatMap((poi) => poi.passes.map((pass) => pass.along)), total);
    return gap && { ...gap, count: sources.length };
  }
  function formatOffset(metres, metric = true) {
    return metric ? Math.round(metres) + " m" : Math.round(metres * 3.28084) + " ft";
  }
  var _tileCache = /* @__PURE__ */ new Map();
  var TILE_CACHE_MAX2 = 800;
  var TEMPLATE_RE = /^https:\/\/tiles\.openfreemap\.org\/[^?#\s]*\{z\}\/\{x\}\/\{y\}\.pbf$/;
  function cacheTile2(key, value) {
    _tileCache.delete(key);
    _tileCache.set(key, value);
    while (_tileCache.size > TILE_CACHE_MAX2) _tileCache.delete(_tileCache.keys().next().value);
  }
  function resolveTileTemplate(cb) {
    cachedFetch("openfreemap_tiles_v1", 12 * 3600 * 1e3, (done) => {
      gmJsonGet(CFG.OPENFREEMAP_TILEJSON, { timeout: 15e3 }, (err, data) => {
        const template = data && Array.isArray(data.tiles) ? String(data.tiles[0] || "") : "";
        if (err || !TEMPLATE_RE.test(template)) {
          done(err || new Error("tilejson"));
          return;
        }
        done(null, template);
      });
    }, cb);
  }
  function gmFetchTile2(url, cb) {
    const handle = gmGet(url, { responseType: "arraybuffer", timeout: 2e4 }, (err, r) => {
      if (err || !r || r.status !== 200 || !r.response) cb(err || new Error("HTTP " + (r && r.status)));
      else cb(null, r.response);
    });
    return { abort: () => gmCancel(handle) };
  }
  function loadPoiTiles(tiles, { template, z, fetchTile: fetchTile2 = gmFetchTile2, concurrency = 6, onProgress }, cb) {
    const results = new Array(tiles.length);
    const inflight = /* @__PURE__ */ new Set();
    let next = 0, completed = 0, failed = 0, cancelled2 = false, finished = false;
    const progress = () => {
      if (onProgress) onProgress(completed, tiles.length);
    };
    const finish = () => {
      if (finished || cancelled2 || completed < tiles.length) return;
      finished = true;
      cb(null, { tiles: results.filter(Boolean), failed });
    };
    const pump = () => {
      while (!cancelled2 && inflight.size < concurrency && next < tiles.length) {
        const i = next++;
        const [x, y] = tiles[i];
        const key = template + "|" + z + "/" + x + "/" + y;
        const cached = _tileCache.get(key);
        if (cached) {
          _tileCache.delete(key);
          _tileCache.set(key, cached);
          results[i] = cached;
          completed++;
          progress();
          continue;
        }
        const url = template.replace("{z}", z).replace("{x}", x).replace("{y}", y);
        const attempt = (retry) => {
          const slot = {};
          inflight.add(slot);
          slot.request = fetchTile2(url, (err, buffer) => {
            inflight.delete(slot);
            if (cancelled2) return;
            let decoded = null;
            if (!err && buffer) {
              try {
                decoded = decodePoiTile(buffer, z, x, y);
              } catch (_) {
              }
            }
            if (!decoded && !retry) {
              attempt(true);
              return;
            }
            if (decoded) {
              results[i] = decoded;
              cacheTile2(key, decoded);
            } else failed++;
            completed++;
            progress();
            pump();
          });
        };
        attempt(false);
      }
      finish();
    };
    pump();
    return {
      cancel() {
        cancelled2 = true;
        for (const slot of inflight) {
          try {
            slot.request && slot.request.abort && slot.request.abort();
          } catch (_) {
          }
        }
        inflight.clear();
      }
    };
  }
  var SM = "sirpub.prop.qld_surveycontrol_scdb.";
  var QLD_BOX = { west: 137.9, south: -29.3, east: 153.7, north: -9 };
  function surveyMarkQueryUrls(box) {
    const [w, s, e, n] = box;
    if (e < QLD_BOX.west || w > QLD_BOX.east || n < QLD_BOX.south || s > QLD_BOX.north) return [];
    const where = `${SM}alt1_nm IS NOT NULL AND ${SM}mrkcnd_de = 'Good'`;
    const fields = ["mrk_id", "alt1_nm", "mrktype_de", "ahdheight"].map((f) => SM + f).join(",");
    return [3, 4, 16].map((id) => `${CFG.QLD_SURVEY_SERVICE}/${id}/query?where=${encodeURIComponent(where)}&geometry=${[w, s, e, n].map((v2) => v2.toFixed(5)).join(",")}&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&spatialRel=esriSpatialRelIntersects&outFields=${encodeURIComponent(fields)}&returnGeometry=true&f=json`);
  }
  function markName(raw) {
    return String(raw || "").trim().split(/\s+/).map((w) => /^[A-Z]+$/.test(w) ? w.charAt(0) + w.slice(1).toLowerCase() : w).join(" ");
  }
  function parseSurveyMarks(data) {
    const out = [];
    for (const f of data && Array.isArray(data.features) ? data.features : []) {
      const a = f.attributes || {}, g = f.geometry || {};
      const name = markName(a[SM + "alt1_nm"]);
      if (!name || !Number.isFinite(g.x) || !Number.isFinite(g.y)) continue;
      const ele = Number(a[SM + "ahdheight"]);
      out.push({
        category: "marks",
        type: "survey_mark",
        name,
        lng: g.x,
        lat: g.y,
        ele: a[SM + "ahdheight"] != null && Number.isFinite(ele) ? Math.round(ele) : null,
        markId: String(a[SM + "mrk_id"] || "")
      });
    }
    return out;
  }
  function routeBox(parts, padM) {
    let w = 180, s = 90, e = -180, n = -90;
    for (const part of parts) for (const [lng, lat] of part) {
      if (lng < w) w = lng;
      if (lng > e) e = lng;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
    }
    const dLat = padM / 111320, dLng = padM / (111320 * Math.max(0.1, Math.cos((s + n) / 2 * Math.PI / 180)));
    return [w - dLng, s - dLat, e + dLng, n + dLat];
  }
  function fetchSurveyMarks(box, cb) {
    const urls = surveyMarkQueryUrls(box);
    if (!urls.length) {
      cb([]);
      return { cancel() {
      } };
    }
    let left = urls.length, done = false;
    const marks = [], handles = [];
    const one = () => {
      if (--left === 0 && !done) {
        done = true;
        cb(marks);
      }
    };
    for (const url of urls) {
      try {
        handles.push(gmJsonGet(url, { timeout: 2e4 }, (err, data) => {
          if (!err) marks.push(...parseSurveyMarks(data));
          one();
        }));
      } catch (_) {
        one();
      }
    }
    return { cancel() {
      done = true;
      for (const h of handles) {
        try {
          gmCancel(h);
        } catch (_) {
        }
      }
    } };
  }
  function poiError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }
  function fetchLidarElevations({ source, survey }, progress) {
    return (samples, done) => {
      const controller = new AbortController();
      sampleClimbProfile(samples, source, survey, controller.signal, progress).then(
        (profile) => {
          if (!controller.signal.aborted) done(null, profile.values, profile);
        },
        (error) => {
          if (!controller.signal.aborted) done(error);
        }
      );
      return { cancel: () => controller.abort() };
    };
  }
  function findRoutePois(paths, radius, opts, cb) {
    opts = opts || {};
    const parts = routeParts(paths);
    if (!parts.length) {
      cb(poiError("noroute", "Draw a route first, then try again."));
      return { cancel() {
      } };
    }
    const route = measureRoute(parts);
    const z = CFG.ROUTE_POI_TILE_ZOOM;
    const tiles = routeTiles(route, radius, z);
    if (tiles.length > CFG.ROUTE_POI_MAX_TILES) {
      cb(poiError("toolong", "This route is too long to search in one go — try a smaller corridor or split the route."));
      return { cancel() {
      } };
    }
    const samples = resampleRoute(route);
    let cancelled2 = false, inner = null, elevationJob = null, tileResult = null, elevation = null;
    let marks = null, marksJob = null;
    const stop = () => {
      cancelled2 = true;
      if (inner) inner.cancel();
      if (elevationJob && elevationJob.cancel) elevationJob.cancel();
      if (marksJob && marksJob.cancel) marksJob.cancel();
    };
    const fail2 = (error) => {
      if (!cancelled2) {
        stop();
        cb(error);
      }
    };
    const finish = () => {
      if (cancelled2 || !tileResult || !elevation || !marks) return;
      cancelled2 = true;
      const lines = tileResult.tiles.flatMap(tileLines);
      const features = courseFeatures({ route, samples, elevations: elevation.values, lines, metric: opts.metric !== false });
      const pois = selectRoutePois(tileResult.tiles.concat([{ pois: marks, busStops: [] }]), route, radius).concat(features).sort((a, b) => a.along - b.along || a.offset - b.offset);
      cb(null, {
        pois,
        route,
        samples,
        elevations: elevation.values,
        elevationError: elevation.err || null,
        elevationMissing: elevation.failed,
        elevationTileCount: elevation.total,
        uncoveredSamples: elevation.uncovered || 0,
        tileCount: tiles.length,
        failedTiles: tileResult.failed
      });
    };
    let terrainDone = 0, terrainTotal = 0;
    const terrainProgress = (done, total) => {
      terrainDone = done;
      terrainTotal = total;
      if (!cancelled2 && tileResult && !elevation && done < total) opts.onTerrainProgress?.(done, total);
    };
    const fetchElevations = opts.fetchElevations || (opts.lidarTerrain ? fetchLidarElevations(opts.lidarTerrain, terrainProgress) : ((points, done) => fetchRouteElevations(points, {}, done)));
    try {
      elevationJob = fetchElevations(samples, (err, values, info) => {
        elevation = {
          err: err || null,
          values: err ? null : values,
          failed: info?.failed || 0,
          total: info?.total || 0,
          uncovered: info?.uncovered || 0
        };
        finish();
      });
    } catch (e) {
      elevation = { err: e, values: null, failed: 0, total: 0 };
    }
    try {
      marksJob = (opts.fetchSurveyMarks || fetchSurveyMarks)(routeBox(parts, radius + 50), (list) => {
        marks = Array.isArray(list) ? list : [];
        finish();
      });
    } catch (e) {
      marks = [];
    }
    (opts.resolveTemplate || resolveTileTemplate)((err, template) => {
      if (cancelled2) return;
      if (err || !template) {
        fail2(poiError("tiles", "Couldn't reach the OpenFreeMap map-data index. Try again shortly."));
        return;
      }
      inner = loadPoiTiles(tiles, {
        template,
        z,
        fetchTile: opts.fetchTile,
        onProgress: opts.onProgress
      }, (_err, result) => {
        if (cancelled2) return;
        if (tiles.length && result.failed === tiles.length) {
          fail2(poiError("tiles", "Couldn't load map data for this route. Try again shortly."));
          return;
        }
        tileResult = result;
        terrainProgress(terrainDone, terrainTotal);
        finish();
      });
    });
    return { cancel: stop };
  }
  function climbWarning(result, lidar) {
    if (result.elevationError) {
      if (lidar && result.elevationError instanceof RangeError)
        return " · route too long for LiDAR climbs — split the route";
      return " · no climbs (elevation data didn't load)";
    }
    if (result.uncoveredSamples && result.uncoveredSamples === result.samples.length)
      return lidar ? " · no climbs — this survey has no heights on the route" : " · no climbs — no terrain heights on the route";
    const failed = result.elevationMissing ? ` · ${result.elevationMissing} of ${result.elevationTileCount} elevation tiles didn't load` : "";
    if (!result.uncoveredSamples) return failed;
    return failed + (lidar ? " · some climbs may be missing where the survey has gaps" : " · some climbs may be missing where terrain heights are unavailable");
  }
  function pageWindow2() {
    return typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
  }
  function toPage(value) {
    return typeof cloneInto === "function" ? cloneInto(value, pageWindow2()) : value;
  }
  function loadPrefs() {
    let prefs = {};
    try {
      prefs = JSON.parse(GM_getValue(CFG.ROUTE_POI_PREFS_KEY, "{}")) || {};
    } catch (_) {
    }
    const radius = Number(prefs.radius);
    const nameMode = prefs.nameMode === "km-time" ? "km" : prefs.nameMode;
    const known = Array.isArray(prefs.known) ? prefs.known : [];
    const hidden = Array.isArray(prefs.hidden) ? prefs.hidden.filter((id) => CATEGORY[id]) : [];
    for (const cat of POI_CATEGORIES) if (cat.defaultHidden && !known.includes(cat.id) && !hidden.includes(cat.id)) hidden.push(cat.id);
    return {
      radius: POI_RADIUS_OPTIONS.includes(radius) ? radius : 100,
      hidden,
      known: POI_CATEGORIES.map((c) => c.id),
      nameMode: NAME_MODES.some((m) => m.id === nameMode) ? nameMode : "name"
    };
  }
  var MAX_REMEMBERED_ROUTES = 40;
  function waypointEntry(lat, lng, name) {
    return [Number(lat.toFixed(6)), Number(lng.toFixed(6)), name];
  }
  function isWaypointReplay({ stack, base, point, before }) {
    const saved = point?.waypoints;
    return Array.isArray(saved) && saved.length === before.length && before.every((_, i) => {
      const partial = stack[base + i]?.waypoints;
      return Array.isArray(partial) && partial.length === i && partial.every((wp, j) => {
        const old = saved[j];
        return wp?.name === old?.name && wp?.location?.length === 2 && old?.location?.length === 2 && wp.location[0] === old.location[0] && wp.location[1] === old.location[1];
      });
    });
  }
  function loadAddedLedger() {
    try {
      const all = JSON.parse(GM_getValue(CFG.ROUTE_POI_ADDED_KEY, "{}"));
      return all && typeof all === "object" && !Array.isArray(all) ? all : {};
    } catch (_) {
      return {};
    }
  }
  function saveAddedLedger(all) {
    const keys = Object.keys(all).filter((key) => Array.isArray(all[key]) && all[key].length);
    const trimmed = {};
    for (const key of keys.slice(-MAX_REMEMBERED_ROUTES)) trimmed[key] = all[key].slice(-400);
    try {
      GM_setValue(CFG.ROUTE_POI_ADDED_KEY, JSON.stringify(trimmed));
    } catch (_) {
    }
  }
  function sameRoute(a, b) {
    const close = (p, q) => Math.abs(p[0] - q[0]) <= 11e-6 && Math.abs(p[1] - q[1]) <= 11e-6;
    return !!a && !!b && a.length === b.length && a.every((path, i) => path.length === b[i].length && path.every((point, j) => close(point, b[i][j])));
  }
  var LIST_LIMIT = 300;
  var CONFIRM_ADD_ALL_OVER = 20;
  var ROUTE_WATCH_MS = 1500;
  var RoutePoiController = class {
    constructor(map, getTerrain) {
      this._map = map;
      this._getTerrain = typeof getTerrain === "function" ? getTerrain : null;
      this._state = "idle";
      this._gen = 0;
      this._handle = null;
      this._pois = [];
      this._route = null;
      this._markers = /* @__PURE__ */ new Map();
      this._added = /* @__PURE__ */ new Set();
      this._group = null;
      this._panel = null;
      this._btn = null;
      this._status = { text: "", error: false, note: false };
      this._summary = null;
      this._prefs = loadPrefs();
      this._syncTimer = null;
      this._gapLayer = null;
      this._watchTimer = null;
      this._searchedSig = null;
      this._searchedPaths = null;
      this._pendingSig = null;
      this._scrollReset = false;
      this._hasElevation = false;
      this._terrainKey = null;
      this._terrainLabel = null;
      this._waypointSig = null;
      this._metricShown = null;
      this._onTerrain = () => this._checkTerrain();
      this._ledger = null;
      this._waypointUndo = [];
      this._onUndoLayer = () => {
        const step = this._waypointUndo[this._waypointUndo.length - 1];
        if (!step || step.pending || step.stack[step.base] === step.point) return;
        step.pending = true;
        const start = step.stack.length === step.base || step.stack.length === step.base + 1;
        queueMicrotask(() => {
          step.pending = false;
          this._syncWaypointUndo(void 0, start ? step : null);
        });
      };
      this._onMapLayers = () => {
        clearTimeout(this._syncTimer);
        this._syncTimer = setTimeout(() => this._syncAdded(), 200);
      };
    }
    attachButton() {
      mountPlannerButton({
        id: "dw-poi-btn",
        className: "dw-poi-btn",
        title: "Find POIs along the route",
        iconClass: "fa-map-signs",
        onClick: () => this.toggle(),
        onMount: (btn) => {
          this._btn = btn;
          this._syncButton();
        }
      });
    }
    toggle() {
      if (this._state === "idle") this.search();
      else this.clear();
    }
    search(auto = false, message) {
      this._cancel();
      const gen = ++this._gen;
      const opening = !this._panel || this._panel.classList.contains("dw-poi-panel--collapsed");
      this._ensurePanel();
      this._setState("loading");
      this._setStatus(message || (auto ? "Route changed — updating POIs…" : "Finding POIs along the route…"));
      if (opening && !this._panel.classList.contains("dw-poi-panel--collapsed"))
        this._map.fire("dw:panel-opened", { panel: "route-pois" });
      const paths = this._currentPaths();
      const terrain = this._terrain();
      this._terrainKey = terrain ? terrain.survey : null;
      this._terrainLabel = terrain?.label || null;
      this._searchedSig = routeSignature(paths);
      this._searchedPaths = paths;
      this._pendingSig = null;
      this._startWatching();
      this._handle = findRoutePois(paths, this._prefs.radius, {
        metric: this._metric(),
        lidarTerrain: terrain,
        onProgress: (done, total) => {
          if (gen === this._gen) this._setStatus(`Reading map data… ${done}/${total} tiles`);
        },
        onTerrainProgress: (done, total) => {
          if (gen === this._gen) this._setStatus(`Reading LiDAR heights… ${done}/${total} tiles`);
        }
      }, (err, result) => {
        if (gen !== this._gen) return;
        this._handle = null;
        this._pois = err ? [] : result.pois;
        this._route = err ? null : result.route;
        this._map.off("layeradd layerremove", this._onMapLayers);
        if (this._pois.length) this._map.on("layeradd layerremove", this._onMapLayers);
        this._clearGap();
        this._waypointSig = this._waypointSignature();
        this._renderMarkers();
        this._scrollReset = true;
        this._setState("active");
        this._hasElevation = !err && !!result.elevations?.some(Number.isFinite);
        if (err) {
          this._summary = { text: err.message, error: true };
          this._setStatus(err.message, true);
          return;
        }
        const metric = this._metric();
        this._metricShown = metric;
        this._relabelClimbs(metric);
        const course = this._pois.filter((poi) => COURSE_TYPES.has(poi.type)).length;
        const nearby = this._pois.length - course;
        const found = [
          nearby ? `${nearby} POI${nearby === 1 ? "" : "s"}` : "",
          course ? `${course} course point${course === 1 ? "" : "s"}` : ""
        ].filter(Boolean).join(" · ") || "No POIs or course points";
        const failed = (result.failedTiles ? ` · ${result.failedTiles} of ${result.tileCount} map tiles didn't load` : "") + climbWarning(result, terrain);
        this._summary = {
          found,
          radius: this._prefs.radius,
          total: result.route.total,
          failed,
          error: !!failed
        };
        this._summary.text = this._summaryText(metric);
        this._setStatus(this._summary.text, this._summary.error);
      });
    }
    clear() {
      this._cancel();
      this._gen++;
      this._pois = [];
      this._route = null;
      this._map.off("layeradd layerremove", this._onMapLayers);
      clearTimeout(this._syncTimer);
      this._stopWatching();
      this._hasElevation = false;
      this._terrainKey = this._terrainLabel = null;
      this._waypointSig = null;
      this._metricShown = null;
      this._clearGap();
      this._map.getContainer().classList.remove("dw-poi-panel-open");
      if (this._group) {
        this._group.remove();
        this._group = null;
      }
      this._markers.clear();
      if (this._panel) {
        this._panel.remove();
        this._panel = null;
      }
      this._setState("idle");
    }
    _cancel() {
      if (this._handle) {
        this._handle.cancel();
        this._handle = null;
      }
    }
    _currentPaths() {
      return _dwGetRouteModel().paths.map((entry) => entry.points);
    }
    // -- Following route edits ----------------------------------------------
    _terrain() {
      try {
        return this._getTerrain?.() || null;
      } catch (_) {
        return null;
      }
    }
    _startWatching() {
      if (this._watchTimer) return;
      this._watchTimer = setInterval(() => this._checkRoute(), ROUTE_WATCH_MS);
      this._map.on("dw:lidar-elevation", this._onTerrain);
    }
    _stopWatching() {
      clearInterval(this._watchTimer);
      this._watchTimer = null;
      this._map.off("dw:lidar-elevation", this._onTerrain);
      this._searchedSig = this._pendingSig = this._searchedPaths = null;
    }
    // Whether the POIs shown belong to the route as it is now. Every click that
    // changes waypoints asks first: the route watcher waits for an edit to
    // settle, and until then the list is the old route's.
    _routeIsCurrent() {
      if (this._state !== "active") return false;
      if (sameRoute(this._currentPaths(), this._searchedPaths)) return true;
      this.search(true);
      return false;
    }
    _checkTerrain() {
      if (this._state === "idle") return;
      const terrain = this._terrain();
      if ((terrain ? terrain.survey : null) !== this._terrainKey)
        this.search(true, "Terrain source changed — updating POIs…");
    }
    _summaryText(metric) {
      const s = this._summary;
      return `${s.found} within ${formatOffset(s.radius, metric)} of the ${formatRouteDistance(s.total, metric)} route${s.failed}`;
    }
    _relabelClimbs(metric) {
      for (const poi of this._pois) {
        if (!poi.climb) continue;
        if (poi.type === "climb") poi.name = climbLabel(poi.climb, metric);
        else if (poi.type === "climb_top") poi.name = climbTopLabel(poi.climb, metric);
      }
    }
    // Planner metric/imperial changes affect names and wording without new data.
    _checkUnits() {
      if (this._state === "idle") return;
      const metric = this._metric();
      if (metric === this._metricShown) return;
      this._metricShown = metric;
      this._relabelClimbs(metric);
      for (const marker of this._markers.values()) {
        if (marker.isTooltipOpen?.()) marker.getTooltip().update();
        if (!marker.isPopupOpen?.()) continue;
        const popup = marker.getPopup(), el = popup.getElement();
        const focused = el.querySelector(".dw-poi-pop-actions :focus")?.tagName;
        popup.update();
        if (focused) el.querySelector(`.dw-poi-pop-actions ${focused}`)?.focus({ preventScroll: true });
      }
      if (this._summary && this._summary.found != null) {
        const old = this._summary.text;
        this._summary.text = this._summaryText(metric);
        if (!this._status.note && this._status.text === old)
          this._status = { ...this._summary, note: false };
      }
      this._renderPanel();
    }
    _waypointSignature() {
      const plan = this._plan();
      const list = plan && Array.isArray(plan.waypoints) ? plan.waypoints : [];
      return list.map((wp) => {
        const ll = wp && wp.marker && typeof wp.marker.getLatLng === "function" ? wp.marker.getLatLng() : null;
        return ll && Number.isFinite(ll.lat) && Number.isFinite(ll.lng) ? `${wp.markerId ?? ""}:${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}:${String(wp.name || "")}` : "";
      }).join("|");
    }
    _checkRoute() {
      if (this._state === "idle") return;
      if (typeof document !== "undefined" && document.hidden) return;
      this._checkUnits();
      const sig = routeSignature(this._currentPaths());
      if (sig === this._searchedSig) {
        const waypoints = this._waypointSignature();
        if (waypoints !== this._waypointSig) {
          this._waypointSig = waypoints;
          this._waypointRecords();
          this._syncAdded();
          this._refreshPopups();
          this._renderPanel();
        }
        this._pendingSig = null;
        return;
      }
      if (sig !== this._pendingSig) {
        this._pendingSig = sig;
        return;
      }
      this.search(true);
    }
    // -- Supply gaps ---------------------------------------------------------
    _gap(kind) {
      return this._route ? supplyGap(this._pois, this._route.total, SUPPLY_GAPS[kind]) : null;
    }
    _clearGap() {
      if (this._gapLayer) {
        this._gapLayer.remove();
        this._gapLayer = null;
      }
    }
    // Highlight a gap on the route and fit it beside the panel.
    _showGap(kind) {
      const gap = this._gap(kind);
      if (!gap) return;
      const lines = sliceRoute(this._route, gap.from, gap.to).map((line) => line.map((p) => [p[1], p[0]]));
      if (!lines.length) return;
      this._clearGap();
      this._gapLayer = L.layerGroup(lines.map((line) => L.polyline(line, {
        color: "#e53935",
        weight: 9,
        opacity: 0.45,
        dashArray: "10 8",
        lineCap: "butt",
        interactive: false
      }))).addTo(this._map);
      const bounds = L.latLngBounds(lines.flat());
      const size = this._map.getSize();
      let collapsed = !this._panel || this._panel.classList.contains("dw-poi-panel--collapsed");
      if (!collapsed) {
        const panelWidth = this._panel.offsetWidth + 24;
        if (size.x < panelWidth + 160) {
          this._panel.classList.add("dw-poi-panel--collapsed");
          this._renderPanel();
          collapsed = true;
        }
      }
      const paddingTopLeft = collapsed ? [40, 120] : [this._panel.offsetWidth + 24, 50];
      this._map.fitBounds(bounds, { paddingTopLeft, paddingBottomRight: [40, 70] });
    }
    _gapHtml() {
      if (this._state !== "active" || !this._route) return "";
      const metric = this._metric();
      const radius = formatOffset(this._prefs.radius, metric);
      const water = this._gap("water");
      const resupply = this._gap("resupply");
      if (!water) return "";
      const line = (kind, gap, label) => esc`<button type="button" class="dw-poi-gap" data-poi-gap="${kind}" title="Show this stretch on the map">` + esc`${label}: <b>${formatRouteDistance(gap.length, metric)}</b> (${formatRange(gap.from, gap.to, metric)})</button>`;
      const parts = [];
      if (!water.count) {
        parts.push(esc`<div class="dw-poi-gap-warn"><i class="fa fa-tint"></i> No drinking water within ${radius} of the route</div>`);
      } else {
        parts.push(`<div><i class="fa fa-tint"></i> ` + line("water", water, "Longest stretch without water") + `</div>`);
      }
      if (resupply && resupply.count > water.count && resupply.length < water.length - 250) {
        parts.push(`<div class="dw-poi-gap-sub">` + line("resupply", resupply, "Counting cafés & shops") + `</div>`);
      }
      return `<div class="dw-poi-gaps">${parts.join("")}</div>`;
    }
    _plan() {
      try {
        return pageWindow2().leafletPlan || null;
      } catch (_) {
        return null;
      }
    }
    _metric() {
      const plan = this._plan();
      return !plan || plan.unitsMetric !== false;
    }
    _savePrefs() {
      try {
        GM_setValue(CFG.ROUTE_POI_PREFS_KEY, JSON.stringify(this._prefs));
      } catch (_) {
      }
    }
    _setState(state) {
      this._state = state;
      this._syncButton();
      this._refreshPopups();
    }
    _syncButton() {
      const btn = this._btn;
      if (!btn) return;
      btn.classList.toggle("active", this._state !== "idle");
      btn.setAttribute("aria-pressed", this._state === "idle" ? "false" : "true");
      const icon = btn.querySelector("i");
      if (icon) icon.className = this._state === "loading" ? "fa fa-spinner fa-spin" : "fa fa-map-signs";
      setPlannerButtonLabel(btn, this._state === "idle" ? "Find POIs along the route" : "Clear route POIs");
    }
    _setStatus(text, error = false) {
      this._status = { text, error, note: false };
      this._renderPanel();
    }
    // Waypoint messages replace the search summary until the waypoints change.
    _note(text, error = false) {
      this._status = { text, error, note: true };
      this._renderPanel();
    }
    _visiblePois() {
      const hidden = new Set(this._prefs.hidden);
      return this._pois.filter((poi) => !hidden.has(poi.category));
    }
    // -- Markers ----------------------------------------------------------
    _icon(poi) {
      const cat = CATEGORY[poi.category];
      const glyph = TYPE_GLYPHS[poi.type] || cat.glyph;
      const inner = glyph ? `<b>${_escHtml(glyph)}</b>` : `<i class="fa ${cat.icon}"></i>`;
      return L.divIcon({
        className: "dw-poi-icon" + (this._added.has(poi.id) ? " dw-poi-icon--added" : ""),
        html: `<span class="dw-poi-pin" style="background:${cat.color}">${inner}</span>`,
        // A teardrop whose tip marks the POI, so its head stays visible and
        // clickable when a planner marker sits on the same spot.
        iconSize: [22, 22],
        iconAnchor: [11, 27],
        popupAnchor: [0, -27],
        tooltipAnchor: [0, -27]
      });
    }
    _renderMarkers() {
      this._refreshAdded();
      if (!this._group) this._group = L.layerGroup().addTo(this._map);
      this._group.clearLayers();
      this._markers.clear();
      for (const poi of this._visiblePois()) {
        const marker = L.marker([poi.lat, poi.lng], {
          icon: this._icon(poi),
          keyboard: false,
          riseOnHover: true,
          zIndexOffset: -1e3
        });
        marker.bindTooltip(() => this._tooltipHtml(poi), { direction: "top", className: "dw-poi-tip" });
        marker.bindPopup(() => this._popupHtml(poi), { className: "dw-poi-popup", maxWidth: 260 });
        marker.on("popupopen", (e) => this._onPopupOpen(e));
        marker.on("popupclose", () => {
          const plan = this._plan();
          if (plan && typeof plan.ignoreMapClicks === "function") plan.ignoreMapClicks(false);
        });
        this._group.addLayer(marker);
        this._markers.set(poi.id, marker);
      }
    }
    _passesText(poi) {
      const metric = this._metric();
      return poi.passes.map((pass) => formatRouteDistance(pass.along, metric)).join(" & ");
    }
    _tooltipHtml(poi) {
      const label = poiTypeLabel(poi);
      return esc`<b>${poi.name || label}</b><br>${label} · ${this._passesText(poi)}`;
    }
    // Extra popup lines for climbs and track sections.
    _featureHtml(poi) {
      const metric = this._metric();
      const c = poi.climb;
      if (c) {
        const dist = formatRouteDistance(c.length, metric);
        const pct = (g) => Math.round(g * 100) + "%";
        const line = esc`↑ ${formatOffset(c.gain, metric)} over ${dist} · average ${pct(c.grade)} · steepest ${pct(c.steepest)}`;
        const span = poi.type === "climb_top" ? esc`From ${formatRouteDistance(c.from, metric)} (${formatOffset(c.base, metric)})` : esc`Top at ${formatRouteDistance(c.to, metric)} (${formatOffset(c.top, metric)})`;
        return `<div>${line}</div><div>${span}</div>`;
      }
      if (poi.type === "track_section" && poi.until != null) {
        const kind = TRACK_KINDS2[poi.cls] || "";
        return esc`<div>Until about ${formatRouteDistance(poi.until, metric)}${kind ? " · " + kind : ""}</div>`;
      }
      return "";
    }
    _popupHtml(poi) {
      const label = poiTypeLabel(poi);
      const metric = this._metric();
      const ele = poi.ele != null ? ` · ${formatOffset(poi.ele, metric)}` : "";
      const added = this._added.has(poi.id);
      const maps = "https://www.google.com/maps/search/?api=1&query=" + poi.lat.toFixed(6) + "," + poi.lng.toFixed(6);
      const onRoute = COURSE_TYPES.has(poi.type);
      return `<div class="dw-poi-pop">` + esc`<b>${poi.name || label}</b>` + esc`<div class="dw-poi-pop-sub">${label}${ele}</div>` + this._featureHtml(poi) + esc`<div>At ${this._passesText(poi)}${onRoute ? "" : ` · ${formatOffset(poi.offset, metric)} off route`}</div>` + `<div class="dw-poi-pop-actions">` + esc`<button type="button" class="dw-poi-add-btn" data-poi-id="${poi.id}"` + (added ? " disabled>Waypoint added" : this._state === "loading" ? ` aria-disabled="true">Updating POIs…` : ">Add as waypoint") + `</button>` + esc`<a href="${maps}" target="_blank" rel="noreferrer">Google Maps ↗</a>` + `</div></div>`;
    }
    _onPopupOpen(e) {
      const plan = this._plan();
      if (plan && typeof plan.ignoreMapClicks === "function") plan.ignoreMapClicks(true);
      const el = e.popup.getElement ? e.popup.getElement() : e.popup._container;
      if (!el || el._dwPoiBound) return;
      el._dwPoiBound = true;
      L.DomEvent.on(el, "click", (ev) => {
        const btn = ev.target && ev.target.closest ? ev.target.closest(".dw-poi-add-btn") : null;
        if (!btn) return;
        L.DomEvent.stop(ev);
        if (!this._routeIsCurrent()) return;
        const target = this._poiById(btn.dataset.poiId);
        if (!target) return;
        if (this._addWaypoint(target) || this._added.has(target.id)) {
          btn.disabled = true;
          btn.textContent = "Waypoint added";
        }
      });
    }
    _focusPoi(poi) {
      const marker = this._markers.get(poi.id);
      let panel = this._panel && !this._panel.classList.contains("dw-poi-panel--collapsed") ? this._panel : null;
      let shift = 0;
      if (panel) {
        const size = this._map.getSize(), panelWidth = panel.offsetWidth + 24;
        if (size.x < panelWidth + 320) {
          panel.classList.add("dw-poi-panel--collapsed");
          this._renderPanel();
          panel = null;
        } else shift = panelWidth / 2;
      }
      const zoom = Math.max(this._map.getZoom(), 16);
      const centre = this._map.unproject(this._map.project([poi.lat, poi.lng], zoom).subtract([shift, 0]), zoom);
      this._map.setView(centre, zoom, { animate: false });
      if (marker) marker.openPopup();
    }
    // -- Waypoints ----------------------------------------------------------
    // -- Which waypoints are the script's own ---------------------------------
    _routeKey() {
      const plan = this._plan();
      return plan && plan.routeId ? String(plan.routeId) : "new";
    }
    _mine() {
      const key = this._routeKey();
      if (this._ledger && this._ledger.key === key) return this._ledger.list;
      const all = loadAddedLedger();
      let list = Array.isArray(all[key]) ? all[key] : [];
      if (key !== "new" && !list.length && Array.isArray(all.new)) {
        const here = this._waypointList();
        list = all.new.filter((e) => here.some((wp) => this._sameWaypoint(e, wp)));
        if (list.length) {
          all[key] = list;
          delete all.new;
          saveAddedLedger(all);
        }
      }
      this._ledger = { key, list: list.filter((e) => Array.isArray(e) && e.length === 3) };
      return this._ledger.list;
    }
    _saveMine() {
      if (!this._ledger) return;
      const all = loadAddedLedger();
      delete all[this._ledger.key];
      all[this._ledger.key] = this._ledger.list;
      saveAddedLedger(all);
    }
    _sameWaypoint(entry, wp) {
      return entry[2] === wp.name && haversine([entry[1], entry[0]], [wp.lng, wp.lat]) < 3;
    }
    _recordMine(lat, lng, name) {
      const list = this._mine().filter((e) => haversine([e[1], e[0]], [lng, lat]) >= 3);
      list.push(waypointEntry(lat, lng, name));
      this._ledger.list = list;
      this._saveMine();
    }
    _forgetMine(lat, lng) {
      const list = this._mine();
      const kept = list.filter((e) => haversine([e[1], e[0]], [lng, lat]) >= 3);
      if (kept.length === list.length) return;
      this._ledger.list = kept;
      this._saveMine();
    }
    _waypointList() {
      const plan = this._plan();
      const out = [];
      for (const wp of plan && Array.isArray(plan.waypoints) ? plan.waypoints : []) {
        const ll = wp && wp.marker && typeof wp.marker.getLatLng === "function" ? wp.marker.getLatLng() : null;
        if (!ll) continue;
        out.push({ id: wp.markerId, lat: ll.lat, lng: ll.lng, name: String(wp.name || ""), wp });
      }
      return out;
    }
    // The planner's waypoints as plain records; `mine` when the script added
    // it and it hasn't been renamed or moved since.
    _waypointRecords() {
      const here = this._waypointList();
      this._syncWaypointUndo(here);
      for (const rec of here) rec.mine = false;
      for (const entry of this._mine()) {
        const matches = here.filter((rec) => this._sameWaypoint(entry, rec));
        if (matches.length === 1) matches[0].mine = true;
      }
      return here;
    }
    _nameOptions() {
      const plan = this._plan();
      return { metric: this._metric(), maxLength: Number(plan && plan.waypointNameLength) || 16 };
    }
    // Waypoints on a POI whose name the script wrote
    // and that no longer match: the route changed before them, or the name
    // setting did. Each as { rec, poi, name } with the name it should have.
    _staleNames() {
      const plan = this._plan();
      if (!plan || !this._pois.length) return [];
      const opts = this._nameOptions();
      const stale = [];
      for (const rec of this._waypointRecords()) {
        const poi = rec.mine ? poiForWaypoint(rec, this._pois, opts) : null;
        if (!poi) continue;
        const name = waypointLabel(poi, { mode: this._prefs.nameMode, ...opts });
        if (name !== rec.name) stale.push({ rec, poi, name });
      }
      return stale;
    }
    _renameWaypoint(rec, name) {
      const wp = rec.wp;
      try {
        wp.name = name;
        const marker = wp.marker;
        if (marker && typeof marker.getTooltip === "function" && marker.getTooltip()) marker.setTooltipContent(name);
        else if (marker && typeof marker.bindTooltip === "function") marker.bindTooltip(name);
      } catch (e) {
        console.warn("[CustomTiles] Route POIs: rename failed", e);
        return false;
      }
      if (rec.mine) this._recordMine(rec.lat, rec.lng, name);
      return true;
    }
    // The planner recreates the markers on Undo. Restore ownership only when
    // it popped our step and brought back the whole previous set of stops.
    // A familiar name or a new marker at the same spot isn't evidence of Undo.
    _syncWaypointUndo(here, observed) {
      const history = this._waypointUndo;
      if (!history.length) return;
      const stack = this._plan()?.undoStack;
      const last = history[history.length - 1];
      if (last.stack !== stack || last.key !== this._routeKey()) {
        history.length = 0;
        this._map.off?.("layeradd layerremove", this._onUndoLayer);
        return;
      }
      let step;
      while (history.length) {
        const top = history[history.length - 1];
        if (stack[top.base] === top.point) break;
        step = history.pop();
      }
      if (!step) return;
      if (!history.length) this._map.off?.("layeradd layerremove", this._onUndoLayer);
      here ?? (here = this._waypointList());
      const replay = stack.length === step.base + here.length && here.every((_, i) => stack[step.base + i]?.waypoints?.length === i);
      const restored = (stack.length === step.base || replay) && stack[step.base - 1] === step.previous && here.length === step.before.length && here.every(({ lat, lng, name }, i) => {
        const old = step.before[i];
        return old.lat === lat && old.lng === lng && old.name === name;
      });
      if (step === observed && restored && replay && here.length && isWaypointReplay(step)) {
        stack.splice(step.base, here.length);
      }
      const current = this._mine();
      this._ledger.list = restored ? step.mine : current.filter((entry) => step.mine.some((old) => this._sameWaypoint(old, { lat: entry[0], lng: entry[1], name: entry[2] })));
      this._saveMine();
    }
    // Single adds and removals already push an Undo point. For a batch keep
    // just the first one, including when a later change fails.
    _oneUndoStep(fn, batch = true) {
      const plan = this._plan();
      const stack = plan && Array.isArray(plan.undoStack) ? plan.undoStack : null;
      const records = stack ? this._waypointRecords() : [];
      const base = stack ? stack.length : 0;
      const previous = stack?.[base - 1];
      try {
        if (batch && typeof plan?.setUndoPoint === "function") plan.setUndoPoint();
      } catch (_) {
      }
      try {
        return fn();
      } finally {
        try {
          if (batch && stack && stack.length > base + 1) stack.splice(base + 1);
        } catch (_) {
        }
        if (stack && stack.length === base + 1) {
          const before = records.map(({ lat, lng, name }) => ({ lat, lng, name }));
          const mine = records.filter((r) => r.mine).map((r) => waypointEntry(r.lat, r.lng, r.name));
          if (!this._waypointUndo.length) this._map.on?.("layeradd layerremove", this._onUndoLayer);
          this._waypointUndo.push({ stack, key: this._routeKey(), base, previous, point: stack[base], before, mine });
        }
      }
    }
    _updateNames() {
      const stale = this._staleNames();
      if (!stale.length) {
        this._note("Waypoint names are already up to date.");
        return;
      }
      let count = 0;
      this._oneUndoStep(() => {
        for (const { rec, name } of stale) if (this._renameWaypoint(rec, name)) count++;
      });
      this._note(`Updated ${count} waypoint name${count === 1 ? "" : "s"} — save the route to keep ${count === 1 ? "it" : "them"}.`);
    }
    _addWaypoint(poi, quiet = false) {
      const plan = this._plan();
      if (!plan || typeof plan.addWaypoint !== "function") {
        this._note("This dynamic.watch page doesn't support adding waypoints.", true);
        return false;
      }
      if (this._waypointNear(poi)) {
        this._markAdded(poi);
        if (!quiet) this._note("A waypoint is already there.");
        return false;
      }
      const max = Number(plan.waypointCountMax);
      if (Number.isFinite(max) && Array.isArray(plan.waypoints) && plan.waypoints.length >= max) {
        this._note(`This route already has the maximum of ${max} waypoints.`, true);
        return false;
      }
      const name = waypointLabel(poi, {
        mode: this._prefs.nameMode,
        metric: this._metric(),
        maxLength: Number(plan.waypointNameLength) || 16
      });
      let added = null;
      const add = () => plan.addWaypoint(toPage([poi.lat, poi.lng]), name, false);
      try {
        added = quiet ? add() : this._oneUndoStep(add, false);
      } catch (e) {
        console.warn("[CustomTiles] Route POIs: addWaypoint failed", e);
      }
      if (!added) {
        this._note("dynamic.watch didn't accept the waypoint.", true);
        return false;
      }
      this._recordMine(poi.lat, poi.lng, name);
      this._markAdded(poi);
      if (!quiet) this._note(`Added “${name}” as a waypoint — save the route to keep it.`);
      return true;
    }
    // The planner waypoint on a POI (the nearest within 15 m), if there is one.
    _waypointAt(poi) {
      const plan = this._plan();
      const waypoints = plan && Array.isArray(plan.waypoints) ? plan.waypoints : [];
      let found = null, nearest = SAME_SPOT_M;
      for (const wp of waypoints) {
        const ll = wp && wp.marker && typeof wp.marker.getLatLng === "function" ? wp.marker.getLatLng() : null;
        const d = ll ? haversine([ll.lng, ll.lat], [poi.lng, poi.lat]) : Infinity;
        if (d < nearest) {
          found = wp;
          nearest = d;
        }
      }
      return found;
    }
    _waypointNear(poi) {
      return !!this._waypointAt(poi);
    }
    _canRemoveWaypoints() {
      const plan = this._plan();
      return !!plan && typeof plan.removeWaypoint === "function";
    }
    // Take the waypoint on a POI off the plan again, as its Delete button would.
    _removeWaypoint(poi) {
      const plan = this._plan();
      const wp = this._waypointAt(poi);
      if (!this._canRemoveWaypoints() || !wp || wp.markerId == null || !plan.waypoints.some((w) => w && w.markerId === wp.markerId)) {
        this._syncAdded();
        return false;
      }
      const name = String(wp.name || "").trim() || poi.name || poiTypeLabel(poi);
      const spot = wp.marker.getLatLng();
      try {
        this._oneUndoStep(() => plan.removeWaypoint(wp.markerId), false);
      } catch (e) {
        console.warn("[CustomTiles] Route POIs: removeWaypoint failed", e);
      }
      if (plan.waypoints.some((w) => w && w.markerId === wp.markerId)) {
        this._note("dynamic.watch didn't remove the waypoint.", true);
        return false;
      }
      this._forgetMine(spot.lat, spot.lng);
      this._syncAdded();
      this._note(`Removed “${name}” — Undo brings it back.`);
      return true;
    }
    _refreshAdded() {
      const next = new Set(this._pois.filter((poi) => this._waypointNear(poi)).map((poi) => poi.id));
      const changed = next.size !== this._added.size || [...next].some((id) => !this._added.has(id));
      this._added = next;
      return changed;
    }
    _syncAdded() {
      this._syncWaypointUndo();
      if (!this._refreshAdded()) return;
      for (const poi of this._pois) {
        const marker = this._markers.get(poi.id);
        if (marker) marker.setIcon(this._icon(poi));
      }
      if (this._status.note && !this._status.error && this._summary)
        this._status = { ...this._summary, note: false };
      this._refreshPopups();
      this._renderPanel();
    }
    _refreshPopups() {
      for (const [id, marker] of this._markers) {
        if (typeof marker.isPopupOpen !== "function" || !marker.isPopupOpen()) continue;
        const popup = typeof marker.getPopup === "function" ? marker.getPopup() : null;
        const el = popup && (typeof popup.getElement === "function" ? popup.getElement() : popup._container);
        const btn = el && typeof el.querySelector === "function" ? el.querySelector(".dw-poi-add-btn") : null;
        if (!btn) continue;
        const added = this._added.has(id), loading = this._state === "loading";
        btn.disabled = added;
        if (loading && !added) btn.setAttribute?.("aria-disabled", "true");
        else btn.removeAttribute?.("aria-disabled");
        btn.textContent = added ? "Waypoint added" : loading ? "Updating POIs…" : "Add as waypoint";
      }
    }
    _markAdded(poi) {
      this._added.add(poi.id);
      const marker = this._markers.get(poi.id);
      if (marker) marker.setIcon(this._icon(poi));
      this._refreshPopups();
      this._renderPanel();
    }
    // Make the plan's waypoints match what's shown: add what's missing (one
    // per 100 m stretch), take away the script's own that are no longer
    // wanted, and refresh names. Waypoints you added yourself are left alone.
    _buildUpAhead() {
      const plan = this._plan();
      if (!plan || typeof plan.addWaypoint !== "function") {
        this._note("This dynamic.watch page doesn't support adding waypoints.", true);
        return;
      }
      this._refreshAdded();
      const build = planUpAhead(
        this._visiblePois(),
        this._waypointRecords(),
        { all: this._pois, ...this._nameOptions() }
      );
      const remove = this._canRemoveWaypoints() ? build.remove.filter((rec) => rec.id != null && plan.waypoints.some((w) => w && w.markerId === rec.id)) : [];
      const going = new Set(remove.map((rec) => rec.id));
      const stale = this._staleNames().filter(({ rec }) => !going.has(rec.id));
      if (!build.add.length && !remove.length && !stale.length) {
        this._note(build.kept || build.skipped ? "Up Ahead already matches what's shown." : "Nothing shown to add.");
        return;
      }
      if (build.add.length + remove.length > CONFIRM_ADD_ALL_OVER && !window.confirm(`Build Up Ahead: add ${build.add.length} and remove ${remove.length} waypoints?`)) return;
      let added = 0, removed = 0, renamed = 0, failed = false;
      this._status = { text: "", error: false, note: true };
      this._oneUndoStep(() => {
        for (const rec of remove) {
          try {
            plan.removeWaypoint(rec.id);
          } catch (e) {
            console.warn("[CustomTiles] Route POIs: removeWaypoint failed", e);
          }
          if (plan.waypoints.some((w) => w && w.markerId === rec.id)) continue;
          this._forgetMine(rec.lat, rec.lng);
          removed++;
        }
        for (const poi of build.add) {
          if (this._addWaypoint(poi, true)) added++;
          else if (this._status.error) {
            failed = true;
            return;
          }
        }
        for (const { rec, name } of stale) if (this._renameWaypoint(rec, name)) renamed++;
      });
      this._syncAdded();
      if (failed) return;
      const parts = [];
      if (added) parts.push(`${added} added`);
      if (removed) parts.push(`${removed} removed`);
      if (renamed) parts.push(`${renamed} renamed`);
      const skipped = build.skipped ? ` (${build.skipped} next to a more useful one left out)` : "";
      this._note(parts.length ? `Up Ahead built: ${parts.join(", ")}${skipped} — one Undo reverts it; save the route to keep it.` : "Those POIs already have waypoints.");
    }
    // -- Panel --------------------------------------------------------------
    _ensurePanel() {
      if (this._panel) return;
      const el = L.DomUtil.create("div", "dw-poi-panel", this._map.getContainer());
      el.setAttribute("role", "region");
      el.setAttribute("aria-label", "POIs along route");
      L.DomEvent.disableClickPropagation(el);
      L.DomEvent.disableScrollPropagation(el);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        this._onPanelClick(e);
      });
      el.addEventListener("change", (e) => this._onPanelChange(e));
      const isField = (t) => t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.nodeName);
      for (const type of ["keydown", "keypress", "keyup"]) {
        el.addEventListener(type, (e) => {
          if (isField(e.target)) e.stopPropagation();
        });
      }
      this._panel = el;
    }
    _capturePanelFocus(el) {
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (!active || !el.contains(active)) return null;
      const key = {};
      for (const name of ["poiAct", "poiCat", "poiAdd", "poiRemove", "poiOpen"])
        if (active.dataset?.[name] != null) key[name] = active.dataset[name];
      if (active.dataset?.poiGap != null) key.gap = active.dataset.poiGap;
      const row = active.closest?.("[data-poi-row]");
      if (row?.dataset?.poiRow != null) key.row = row.dataset.poiRow;
      if (active.hasAttribute?.("data-poi-radius")) key.radius = true;
      if (active.hasAttribute?.("data-poi-names")) key.names = true;
      return Object.keys(key).length ? key : null;
    }
    _restorePanelFocus(el, key) {
      if (!key) return;
      const nodes = [...el.querySelectorAll("button,select,[tabindex]")];
      const targetId = key.poiAdd ?? key.poiRemove;
      let next = nodes.find((node) => {
        if (node.disabled) return false;
        if (["poiAct", "poiCat", "poiAdd", "poiRemove", "poiOpen"].some((name) => key[name] != null && node.dataset?.[name] === key[name])) return true;
        if (targetId != null && (node.dataset?.poiAdd === targetId || node.dataset?.poiRemove === targetId))
          return true;
        if (key.gap != null && node.dataset?.poiGap === key.gap) return true;
        return key.radius && node.hasAttribute("data-poi-radius") || key.names && node.hasAttribute("data-poi-names");
      });
      if (!next && key.row != null) {
        const row = [...el.querySelectorAll("[data-poi-row]")].find((node) => node.dataset?.poiRow === key.row);
        next = row ? [...row.querySelectorAll("button,select,[tabindex]")].find((node) => !node.disabled && node.dataset?.poiOpen != null) : null;
      }
      if (!next) next = nodes.find((node) => !node.disabled && node.dataset?.poiAct === "refresh") || nodes.find((node) => !node.disabled && node.dataset?.poiAct === "collapse");
      next?.focus({ preventScroll: true });
    }
    _renderPanel() {
      const el = this._panel;
      if (!el) return;
      const focus = this._capturePanelFocus(el);
      const metric = this._metric();
      const counts = {};
      for (const poi of this._pois) counts[poi.category] = (counts[poi.category] || 0) + 1;
      const hidden = new Set(this._prefs.hidden);
      const chips = POI_CATEGORIES.filter((cat) => counts[cat.id]).map((cat) => `<button type="button" class="dw-poi-chip${hidden.has(cat.id) ? " dw-poi-chip--off" : ""}"` + esc` data-poi-cat="${cat.id}" aria-pressed="${hidden.has(cat.id) ? "false" : "true"}">` + `<span class="dw-poi-dot" style="background:${cat.color}"></span>` + esc`${cat.label} <span class="dw-poi-count">${counts[cat.id]}</span></button>`).join("");
      const visible = this._visiblePois();
      const canRemove = this._canRemoveWaypoints();
      const loading = this._state === "loading";
      const stale = this._state === "active" ? this._staleNames().length : 0;
      const rows = visible.slice(0, LIST_LIMIT).map((poi) => {
        const cat = CATEGORY[poi.category];
        const added = this._added.has(poi.id);
        const label = poi.name || poiTypeLabel(poi);
        let button = esc`<button type="button" class="dw-poi-row-add" data-poi-add="${poi.id}"` + esc`${loading ? " disabled" : ""} title="Add as waypoint" aria-label="Add ${label} as waypoint">+</button>`;
        if (added && canRemove) {
          button = esc`<button type="button" class="dw-poi-row-add dw-poi-row-add--added" data-poi-remove="${poi.id}"` + esc`${loading ? " disabled" : ""} title="Remove this waypoint" aria-label="Remove ${label} as waypoint">` + `<span class="dw-poi-tick">✓</span><span class="dw-poi-untick">×</span></button>`;
        } else if (added) {
          button = esc`<button type="button" class="dw-poi-row-add dw-poi-row-add--added" data-poi-add="${poi.id}"` + esc` disabled title="Waypoint added" aria-label="${label} is a waypoint">✓</button>`;
        }
        return esc`<li class="dw-poi-row" data-poi-row="${poi.id}">` + esc`<button type="button" class="dw-poi-open" data-poi-open="${poi.id}" title="Show ${label}">` + `<span class="dw-poi-dot" style="background:${cat.color}"></span>` + esc`<span class="dw-poi-name" title="${label}">${label}</span>` + esc`<span class="dw-poi-km">${formatRouteDistance(poi.along, metric)}</span>` + `</button>` + button + `</li>`;
      }).join("");
      const more = visible.length > LIST_LIMIT ? `<li class="dw-poi-more">+${visible.length - LIST_LIMIT} more on the map</li>` : "";
      const radiusOptions = POI_RADIUS_OPTIONS.map((r) => `<option value="${r}"${r === this._prefs.radius ? " selected" : ""}>${_escHtml(formatOffset(r, metric))}</option>`).join("");
      const collapsed = el.classList.contains("dw-poi-panel--collapsed");
      const oldList = el.querySelector(".dw-poi-list");
      const scrollTop = oldList && !this._scrollReset ? oldList.scrollTop : 0;
      this._scrollReset = false;
      const nameOptions = NAME_MODES.map((m) => `<option value="${m.id}"${m.id === this._prefs.nameMode ? " selected" : ""}>${_escHtml(m.label)}</option>`).join("");
      el.innerHTML = `<div class="dw-poi-hd"><b>POIs along route</b><span class="dw-poi-hd-btns"><button type="button" data-poi-act="collapse" aria-controls="dw-poi-body" aria-expanded="${collapsed ? "false" : "true"}" aria-label="${collapsed ? "Expand route POIs" : "Collapse route POIs"}" title="${collapsed ? "Expand" : "Collapse"}">${collapsed ? "+" : "–"}</button><button type="button" data-poi-act="close" aria-label="Close and clear route POIs" title="Close and clear POIs">×</button></span></div><div class="dw-poi-body" id="dw-poi-body">` + esc`<div class="dw-poi-status${this._status.error ? " dw-poi-status--error" : ""}" role="status">${this._status.text}</div>` + this._gapHtml() + `<div class="dw-poi-opts"><label>Within <select data-poi-radius>${radiusOptions}</select></label><button type="button" data-poi-act="refresh"${loading ? ' aria-disabled="true"' : ""}>Search again</button></div><div class="dw-poi-opts"><label title="Waypoint names are all that reach the watch">Waypoint names <select data-poi-names>${nameOptions}</select></label></div>` + (chips ? `<div class="dw-poi-chips">${chips}</div>` : "") + (rows ? `<ol class="dw-poi-list">${rows}${more}</ol>` : "") + (visible.length || stale ? `<div class="dw-poi-ft">` + (visible.length ? `<button type="button" data-poi-act="build"${loading ? " disabled" : ""} title="Add what's shown as waypoints, and replace the ones this button added before">Build Up Ahead</button>` : "") + (stale ? esc`<button type="button" data-poi-act="update-names" title="Rename them to match the current route and name setting">Update ${stale} name${stale === 1 ? "" : "s"}</button>` : "") + `</div>` : "") + `<div class="dw-poi-attr">POI data © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, via <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a>` + (this._state === "active" && this._hasElevation ? this._terrainLabel ? ` · Elevation Queensland DEM Time Series · ${_escHtml(this._terrainLabel)}` : ` · Elevation <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">AWS Terrain Tiles</a>` : "") + `</div></div>`;
      const list = el.querySelector(".dw-poi-list");
      if (list && scrollTop) list.scrollTop = scrollTop;
      this._restorePanelFocus(el, focus);
      this._map.getContainer().classList.toggle(
        "dw-poi-panel-open",
        this._state !== "idle" && !collapsed
      );
    }
    _poiById(id) {
      return this._pois.find((poi) => poi.id === id) || null;
    }
    _onPanelClick(e) {
      const target = e.target && typeof e.target.closest === "function" ? e.target : null;
      if (!target) return;
      const act = target.closest("[data-poi-act]");
      if (act) {
        if (act.disabled || act.getAttribute?.("aria-disabled") === "true") return;
        const action = act.dataset.poiAct;
        if (action === "close") this.clear();
        else if (action === "refresh") this.search();
        else if (action === "build") {
          if (this._routeIsCurrent()) this._buildUpAhead();
        } else if (action === "update-names") {
          if (this._routeIsCurrent()) this._updateNames();
        } else if (action === "collapse") {
          const collapsed = this._panel.classList.toggle("dw-poi-panel--collapsed");
          this._renderPanel();
          if (!collapsed) this._map.fire("dw:panel-opened", { panel: "route-pois" });
        }
        return;
      }
      const gap = target.closest("[data-poi-gap]");
      if (gap) {
        this._showGap(gap.dataset.poiGap);
        return;
      }
      const chip = target.closest("[data-poi-cat]");
      if (chip) {
        const id = chip.dataset.poiCat;
        const hidden = new Set(this._prefs.hidden);
        if (hidden.has(id)) hidden.delete(id);
        else hidden.add(id);
        this._prefs.hidden = [...hidden];
        this._savePrefs();
        this._renderMarkers();
        this._renderPanel();
        return;
      }
      const remove = target.closest("[data-poi-remove]");
      if (remove) {
        if (!this._routeIsCurrent()) return;
        const poi = this._poiById(remove.dataset.poiRemove);
        if (poi) this._removeWaypoint(poi);
        return;
      }
      const add = target.closest("[data-poi-add]");
      if (add) {
        if (!this._routeIsCurrent()) return;
        const poi = this._poiById(add.dataset.poiAdd);
        if (poi) this._addWaypoint(poi);
        return;
      }
      const row = target.closest("[data-poi-row]");
      if (row) {
        const poi = this._poiById(row.dataset.poiRow);
        if (poi) this._focusPoi(poi);
      }
    }
    _onPanelChange(e) {
      const names = e.target && e.target.closest ? e.target.closest("[data-poi-names]") : null;
      if (names) {
        if (NAME_MODES.some((m) => m.id === names.value)) {
          this._prefs.nameMode = names.value;
          this._savePrefs();
          this._renderPanel();
        }
        return;
      }
      const select = e.target && e.target.closest ? e.target.closest("[data-poi-radius]") : null;
      if (!select) return;
      const radius = Number(select.value);
      if (!POI_RADIUS_OPTIONS.includes(radius)) return;
      this._prefs.radius = radius;
      this._savePrefs();
      this.search();
    }
  };

  // src/tokens.js
  var TokenManagerBase = class {
    constructor(opts) {
      opts = opts || {};
      this._label = opts.label || "Token";
      this._refreshMargin = opts.refreshMarginMs || CFG.REFRESH_MARGIN;
      this.expires = 0;
      this.fetching = false;
      this.pending = [];
      this.refreshScheduled = false;
      this.retryCount = 0;
      this.onRefresh = null;
    }
    isValid() {
      return false;
    }
    _cached() {
      return [];
    }
    _fetch(done) {
      done(new Error(`${this._label} _fetch() not implemented`));
    }
    get(cb) {
      if (this.isValid()) {
        this.scheduleRefresh();
        cb(null, ...this._cached());
        return;
      }
      this.pending.push(cb);
      if (this.fetching) return;
      this.fetching = true;
      this._fetch((err, ...result) => {
        this.fetching = false;
        const cbs = this.pending.splice(0);
        cbs.forEach((fn) => fn(err, ...result));
        if (!err) {
          this.retryCount = 0;
          this.scheduleRefresh();
        } else if (!this.refreshScheduled) {
          const delay = Math.min(
            CFG.RETRY_DELAY * Math.pow(2, this.retryCount),
            CFG.RETRY_MAX_DELAY
          );
          this.retryCount++;
          setTimeout(() => this.scheduleRefresh(), delay);
        }
      });
    }
    scheduleRefresh() {
      if (this.refreshScheduled) return;
      this.refreshScheduled = true;
      const wait = Math.min(
        2147483647,
        Math.max(3e4, this.expires - Date.now() - this._refreshMargin)
      );
      setTimeout(() => {
        this.refreshScheduled = false;
        this._fetch((err, ...result) => {
          if (err) {
            const delay = Math.min(
              CFG.RETRY_DELAY * Math.pow(2, this.retryCount),
              CFG.RETRY_MAX_DELAY
            );
            this.retryCount++;
            console.warn(
              `[CustomTiles] ${this._label} token refresh failed:`,
              err.message,
              "- retry in",
              Math.round(delay / 6e4),
              "min"
            );
            setTimeout(() => this.scheduleRefresh(), delay);
            return;
          }
          this.retryCount = 0;
          if (this.onRefresh) this.onRefresh(...result);
          this.scheduleRefresh();
        });
      }, wait);
    }
  };
  var QldTokenManager = class _QldTokenManager extends TokenManagerBase {
    constructor(opts) {
      opts = opts || {};
      super({ label: opts.label || "QLD" });
      this._serviceUrl = opts.serviceUrl || CFG.QLD_SERVICE;
      this._storageKey = opts.storageKey || "qld_token";
      this.token = GM_getValue(this._storageKey, null);
      this.expires = GM_getValue(this._storageKey + "_expires", 0);
    }
    isValid() {
      return !!(this.token && this.expires - Date.now() > CFG.REFRESH_MARGIN);
    }
    _cached() {
      return [this.token];
    }
    save(token, expiresMs) {
      this.token = token;
      this.expires = expiresMs;
      GM_setValue(this._storageKey, token);
      GM_setValue(this._storageKey + "_expires", expiresMs);
    }
    _fetch(done) {
      gmGet(CFG.QLD_ORIGIN + "/", {
        anonymous: false,
        headers: {
          Accept: "text/html,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          Origin: CFG.QLD_ORIGIN,
          Referer: CFG.QLD_ORIGIN + "/"
        }
      }, (err, r) => {
        if (err) {
          done(new Error(
            `[${this._label}] GET qldglobe.information.qld.gov.au failed`
          ));
          return;
        }
        const csrf = _QldTokenManager._xsrfFromSetCookie(r.responseHeaders) || _QldTokenManager._csrfFromHtml(r.responseText);
        if (!csrf) {
          done(new Error(
            `[${this._label}] CSRF token not found in Set-Cookie or HTML`
          ));
          return;
        }
        this._doPost(csrf, done);
      });
    }
    _doPost(csrf, done) {
      gmJsonGet(CFG.QLD_TOKEN_EP, {
        method: "POST",
        anonymous: false,
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
          Origin: CFG.QLD_ORIGIN,
          Referer: CFG.QLD_ORIGIN + "/"
        },
        data: JSON.stringify({
          url: this._serviceUrl,
          location: {
            href: CFG.QLD_ORIGIN + "/",
            origin: CFG.QLD_ORIGIN,
            protocol: "https:",
            host: "qldglobe.information.qld.gov.au",
            hostname: "qldglobe.information.qld.gov.au",
            port: "",
            pathname: "/",
            search: "",
            hash: "",
            ancestorOrigins: {}
          },
          _csrf: csrf
        })
      }, (err, data, raw) => {
        if (err) {
          const tail = raw && raw.responseText ? `: ${raw.responseText.slice(0, 160)}` : "";
          done(new Error(`[${this._label}] Token endpoint ${err.message}${tail}`), null);
          return;
        }
        if (!data.token) {
          done(new Error(`[${this._label}] Parse error: No token field in response`), null);
          return;
        }
        const exp = data.expires ? data.expires > 1e12 ? data.expires : data.expires * 1e3 : Date.now() + CFG.DEFAULT_TTL;
        this.save(data.token, exp);
        console.info(
          `[CustomTiles] ${this._label} token acquired, expires`,
          new Date(exp).toISOString()
        );
        done(null, data.token);
      });
    }
    static _xsrfFromSetCookie(rawHeaders) {
      if (!rawHeaders) return null;
      for (const line of rawHeaders.split(/\r?\n/)) {
        if (/^set-cookie\s*:/i.test(line)) {
          const pair = line.replace(/^set-cookie\s*:\s*/i, "").split(";")[0];
          const eq = pair.indexOf("=");
          if (eq > -1 && pair.slice(0, eq).trim() === "XSRF-TOKEN") {
            return decodeURIComponent(pair.slice(eq + 1).trim());
          }
        }
      }
      return null;
    }
    static _csrfFromHtml(html) {
      const patterns = [
        /<meta[^>]+name=["']csrf-token["'][^>]+content=["']([^"']+)["']/i,
        /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']csrf-token["']/i,
        /window\._csrf\s*=\s*["']([^"']+)["']/,
        /['"_]csrf['"]\s*:\s*["']([^"']{20,80})["']/,
        /csrfToken\s*:\s*["']([^"']{20,80})["']/,
        // The page's hidden field, named or (since late 2026) only id'd
        // "_csrf", in either attribute order.
        /<input[^>]+(?:name|id)=["']_csrf["'][^>]+value=["']([^"']+)["']/i,
        /<input[^>]+value=["']([^"']+)["'][^>]+(?:name|id)=["']_csrf["']/i
      ];
      for (const p of patterns) {
        const m = html.match(p);
        if (m) return m[1];
      }
      return null;
    }
  };
  var AppleTokenManager = class extends TokenManagerBase {
    constructor() {
      super({ label: "Apple" });
      this.accessKey = GM_getValue("apple_accesskey", null);
      this.version = GM_getValue("apple_version", CFG.APPLE_DEFAULT_V);
      this.expires = GM_getValue("apple_accesskey_expires", 0);
    }
    isValid() {
      return !!(this.accessKey && this.expires - Date.now() > CFG.REFRESH_MARGIN);
    }
    _cached() {
      return [this.accessKey, this.version];
    }
    save(accessKey, version, expiresMs) {
      this.accessKey = accessKey;
      this.version = version || this.version;
      this.expires = expiresMs;
      GM_setValue("apple_accesskey", accessKey);
      GM_setValue("apple_version", this.version);
      GM_setValue("apple_accesskey_expires", expiresMs);
    }
    _fetch(done) {
      gmGet(CFG.APPLE_DDG_TOKEN_URL, {
        headers: {
          Accept: "*/*",
          Referer: CFG.APPLE_DDG_ORIGIN + "/"
        }
      }, (err, r) => {
        if (err || r.status < 200 || r.status >= 300) {
          done(new Error("[Apple] DDG token HTTP " + (r ? r.status : "network")));
          return;
        }
        const jwt = (r.responseText || "").trim();
        if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt)) {
          done(new Error("[Apple] DDG returned invalid JWT"));
          return;
        }
        this._doBootstrap(jwt, done);
      });
    }
    _doBootstrap(jwt, done) {
      gmGet(CFG.APPLE_BOOTSTRAP_URL, {
        headers: {
          Accept: "*/*",
          Authorization: "Bearer " + jwt,
          Origin: CFG.APPLE_DDG_ORIGIN,
          Referer: CFG.APPLE_DDG_ORIGIN + "/"
        }
      }, (err, r) => {
        if (err) {
          done(new Error("[Apple] Bootstrap network error"));
          return;
        }
        if (r.status < 200 || r.status >= 300) {
          done(new Error(
            `[Apple] Bootstrap HTTP ${r.status}: ${r.responseText.slice(0, 160)}`
          ));
          return;
        }
        try {
          const data = JSON.parse(r.responseText);
          if (!data.accessKey) throw new Error("No accessKey in bootstrap response");
          const vMatch = r.responseText.match(/[?&]v=(\d+)/);
          const version = vMatch ? vMatch[1] : this.version;
          const exp = Date.now() + CFG.APPLE_TOKEN_TTL;
          this.save(data.accessKey, version, exp);
          console.info(
            "[CustomTiles] Apple accessKey acquired, v=" + version + ", expires",
            new Date(exp).toISOString()
          );
          done(null, data.accessKey, version);
        } catch (e) {
          done(new Error("[Apple] Bootstrap parse: " + e.message));
        }
      });
    }
  };

  // src/app/custom-tiles-app.js
  var pageWin3 = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
  var { QpwsLayerProvider, NationalParksLayerProvider } = createQldEnvironmentProviders({ makeHoverIdentify, gmJsonGet });
  var { HistoricMinesLayerProvider, MineShaftsLayerProvider, HistoricLeasesLayerProvider, LeasePointsLayerProvider } = createQldMiningProviders({ makeHoverIdentify });
  var { StateLandLayerProvider, LandUseLayerProvider } = createQldLandProviders({ makeHoverIdentify });
  var SurveyMarksLayerProvider = createQldSurveyProvider({ makeHoverIdentify });
  var QldTracksLayerProvider = createQldTracksProvider({ makeHoverIdentify });
  var { ParkFireLayerProvider, FireScarLayerProvider } = createQldFireProviders({ makeHoverIdentify });
  var PostcodeLayerProvider = createPostcodeProvider({ makeHoverIdentify });
  var SuburbLayerProvider = createSuburbProvider({ makeHoverIdentify });
  var { GeologyAustraliaProvider, GeologyQldProvider } = createGeologyProviders({ makeHoverIdentify });
  var { PipelinesProvider, EasementsProvider, PastoralProvider, OldMarksProvider } = createExtraProviders({ makeHoverIdentify });
  var CustomTilesApp = class {
    constructor() {
      this.qldToken = new QldTokenManager({
        serviceUrl: CFG.QLD_SERVICE,
        storageKey: "qld_token",
        label: "QLD Globe"
      });
      this.qldPhotosToken = new QldTokenManager({
        serviceUrl: CFG.QLD_HIST_PHOTOS_SERVICE,
        storageKey: "qld_photos_token",
        label: "QLD Photos"
      });
      this.appleToken = new AppleTokenManager();
      this.layers = {};
      this.injected = false;
      this.histCompass = null;
      this.waybackHistControl = null;
      this.qldToken.onRefresh = (token) => {
        const qld = this.layers[CFG.LAYER_QLD];
        const roads = this.layers[CFG.LAYER_ROADS];
        if (qld)
          qld.setUrl(CFG.QLD_TILE_TPL + (token ? "?token=" + token : ""));
        if (roads) roads.redraw();
      };
      this.appleToken.onRefresh = (accessKey, version) => {
        const apple = this.layers[CFG.LAYER_APPLE];
        if (apple) apple.setUrl(buildAppleTileUrl(accessKey, version));
      };
    }
    boot() {
      this._injectStyles();
      if (this.qldToken.isValid()) {
        this.qldToken.scheduleRefresh();
      } else {
        this.qldToken.get((err) => {
          if (err)
            console.warn("[CustomTiles] Initial QLD token fetch:", err.message);
        });
      }
      if (this.appleToken.isValid()) {
        this.appleToken.scheduleRefresh();
      } else {
        this.appleToken.get((err) => {
          if (err)
            console.warn(
              "[CustomTiles] Initial Apple token fetch:",
              err.message
            );
        });
      }
      this._patchControlLayers();
    }
    // -- Leaflet interception -----------------------------------------
    _patchControlLayers() {
      if (typeof pageWin3.L !== "undefined" && pageWin3.L.control && pageWin3.L.tileLayer) {
        this._applyPatch();
      } else {
        try {
          Object.defineProperty(pageWin3, "L", {
            configurable: true,
            enumerable: true,
            set: (val) => {
              Object.defineProperty(pageWin3, "L", {
                value: val,
                writable: true,
                configurable: true,
                enumerable: true
              });
              if (val && val.control && val.tileLayer) this._applyPatch();
            }
          });
        } catch (e) {
          console.warn("[CustomTiles] defineProperty fallback:", e.message);
          const poll = () => {
            if (typeof pageWin3.L !== "undefined" && pageWin3.L.control && pageWin3.L.tileLayer) {
              this._applyPatch();
            } else {
              setTimeout(poll, 16);
            }
          };
          poll();
        }
      }
    }
    _applyPatch() {
      const orig = L.control.layers;
      const app = this;
      L.control.layers = function(baseLayers, overlays, opts) {
        const ctrl = orig.apply(this, arguments);
        const isMain = baseLayers && Object.keys(baseLayers).length >= 1;
        if (isMain) {
          const _addTo = ctrl.addTo.bind(ctrl);
          ctrl.addTo = function(m) {
            const ret = _addTo(m);
            try {
              app._injectLayers(ctrl, m);
            } catch (e) {
              console.error("[CustomTiles] Injection error:", e);
            }
            return ret;
          };
        }
        return ctrl;
      };
    }
    _injectLayers(ctrl, map) {
      if (this.injected) return;
      this.injected = true;
      this._ctrl = ctrl;
      try {
        pageWin3._dwLayerCtrl = ctrl;
      } catch (_) {
      }
      const addBase = (name, provider) => {
        const lyr = this.layers[name] = provider.create();
        ctrl.addBaseLayer(lyr, name);
        return lyr;
      };
      const addOverlay = (name, provider) => {
        const lyr = this.layers[name] = provider.create();
        ctrl.addOverlay(lyr, name);
        return lyr;
      };
      try {
        addBase(CFG.LAYER_GOOGLE, new GoogleHybridLayerProvider());
        addBase(CFG.LAYER_APPLE, new AppleMapsLayerProvider(this.appleToken));
        addBase(CFG.LAYER_STAMEN_TERRAIN, new StamenTerrainLayerProvider());
        addBase(CFG.LAYER_VEXCEL, new VexcelLayerProvider());
        const vexCtl = this._vexCtl = createVexcelControl();
        this.vexcelHistControl = this._makeHistoryBar({
          layer: vexCtl,
          event: "capturechange",
          getCount: () => vexCtl.getCaptureCount(),
          getIdx: () => vexCtl.getCaptureIdx(),
          setIdx: (i) => vexCtl.setCapture(i),
          getLabel: (i) => vexCtl.getCaptureDate(i),
          getState: () => vexCtl.getCaptureState(),
          // Until a new place answers, the bar still holds the last one's dates.
          isUnchecked: () => vexCtl.getCaptureState() === "loading",
          canRetry: vexCtl.canRetryCaptures,
          retry: vexCtl.retryCaptures
        });
        const wayLyr = addBase(CFG.LAYER_WAYBACK, new WaybackLayerProvider());
        this.waybackHistControl = this._makeHistoryBar({
          layer: wayLyr,
          event: "histchange",
          getCount: () => wayLyr.getHistCount(),
          getIdx: () => wayLyr.getHistIdx(),
          setIdx: (i) => wayLyr.setHistIdx(i),
          getLabel: (i) => wayLyr.getHistLabel(i),
          getState: () => wayLyr.getHistState(),
          canRetry: wayLyr.canRetryHist,
          retry: wayLyr.retryHist
        });
        addBase(CFG.LAYER_QLD, new QldGlobeLayerProvider(this.qldToken));
        const qldLyr = addBase(
          CFG.LAYER_HIST,
          new QldHistoricalLayerProvider(this.qldPhotosToken)
        );
        this.qldPhotosToken.onRefresh = () => {
          if (qldLyr._map) qldLyr.fire("capturechange");
        };
        this.histCompass = this._makeHistoryBar({
          layer: qldLyr,
          event: "capturechange",
          getCount: () => qldLyr.getCaptureCount(),
          getIdx: () => qldLyr.getCaptureIdx(),
          setIdx: (i) => qldLyr.setCapture(i),
          getLabel: (i) => qldLyr.getCaptureDate(i),
          getState: () => qldLyr.getCaptureState(),
          canRetry: qldLyr.canRetryCaptures,
          retry: qldLyr.retryCaptures
        });
        addBase(CFG.LAYER_TOPO, new QldTopoLayerProvider());
        const manager = new LayerManagerUI(ctrl);
        this._injectGroupHeaders(ctrl, manager);
        addOverlay(CFG.LAYER_STRAVA, new StravaHeatmapLayerProvider());
        addOverlay(CFG.LAYER_GARMIN, new GarminHeatmapLayerProvider());
        addOverlay(CFG.LAYER_WATER, new WaterLayerProvider());
        addOverlay(CFG.LAYER_FLIGHTS, new FlightsLayerProvider());
        addOverlay(CFG.LAYER_MARINE, new MarineTrafficLayerProvider());
        addOverlay(CFG.LAYER_WAZE, new WazeLayerProvider());
        addOverlay(CFG.LAYER_GEOCACHING, new GeocachingLayerProvider());
        addOverlay(CFG.LAYER_ABW, new AussieBushwalkingLayerProvider());
        addOverlay(CFG.LAYER_ALLTRAILS, new AllTrailsLayerProvider());
        addOverlay(CFG.LAYER_QLD_TRACKS, new QldTracksLayerProvider());
        addOverlay(CFG.LAYER_MOBILE, new MobileCoverageLayerProvider());
        addOverlay(CFG.LAYER_SEAMARKS, new OpenSeaMapLayerProvider());
        addOverlay(CFG.LAYER_GA_RADIATION, new GaRadiometricsLayerProvider());
        addOverlay(CFG.LAYER_GEOLOGY_AU, new GeologyAustraliaProvider());
        addOverlay(CFG.LAYER_GEOLOGY_QLD, new GeologyQldProvider());
        addOverlay(CFG.LAYER_PIPELINES, new PipelinesProvider());
        addOverlay(CFG.LAYER_EASEMENTS, new EasementsProvider());
        addOverlay(CFG.LAYER_PASTORAL, new PastoralProvider());
        addOverlay(CFG.LAYER_OLD_MARKS, new OldMarksProvider());
        addOverlay(CFG.LAYER_OLD_RAIL, new OldRailwaysLayerProvider());
        addOverlay(CFG.LAYER_UXO, new UxoLayerProvider());
        addOverlay(CFG.LAYER_TOILETS, new ToiletsLayerProvider());
        addOverlay(CFG.LAYER_SAFECAST, new SafecastLayerProvider());
        addOverlay(CFG.LAYER_INFRA, new PowerInfraLayerProvider());
        addOverlay(CFG.LAYER_TELECOM, new TelecomsLayerProvider());
        addOverlay(CFG.LAYER_LIGHTPOL, new LightPollutionLayerProvider());
        addOverlay(CFG.LAYER_CADASTRE, new AustraliaCadastreLayerProvider());
        addOverlay(CFG.LAYER_SCC_APPS, new SccApplicationsLayerProvider());
        addOverlay(CFG.LAYER_QPWS, new QpwsLayerProvider());
        addOverlay(CFG.LAYER_RELIEF, new QldReliefLayerProvider());
        addOverlay(CFG.LAYER_LIDAR, new LidarProvider());
        addOverlay(
          CFG.LAYER_NATIONAL_PARKS,
          new NationalParksLayerProvider()
        );
        addOverlay(CFG.LAYER_MINE_SHAFTS, new MineShaftsLayerProvider());
        addOverlay(CFG.LAYER_HIST_MINES, new HistoricMinesLayerProvider());
        addOverlay(CFG.LAYER_MINE_LEASES, new HistoricLeasesLayerProvider());
        addOverlay(CFG.LAYER_LEASE_POINTS, new LeasePointsLayerProvider());
        addOverlay(CFG.LAYER_HIST_MAPS, new HistoricalMapsIndexProvider());
        addOverlay(CFG.LAYER_STATE_LAND, new StateLandLayerProvider());
        addOverlay(CFG.LAYER_LAND_USE, new LandUseLayerProvider());
        addOverlay(CFG.LAYER_SURVEY_MARKS, new SurveyMarksLayerProvider());
        addOverlay(CFG.LAYER_PARK_FIRES, new ParkFireLayerProvider());
        addOverlay(CFG.LAYER_FIRE_SCARS, new FireScarLayerProvider());
        addOverlay(CFG.LAYER_POSTCODES, new PostcodeLayerProvider());
        addOverlay(CFG.LAYER_SUBURBS, new SuburbLayerProvider());
        addOverlay(
          CFG.LAYER_INTVL_GLOBAL,
          new IntvlGlobalTilesLayerProvider()
        );
        this._mode3DController = new Mode3DController(this);
        Mode3DButton.attach(map, this._mode3DController);
        this._routePois = new RoutePoiController(
          map,
          () => this.layers[CFG.LAYER_LIDAR].getRouteTerrain()
        );
        this._routePois.attachButton();
        if (!map.getPane("dwRoadsPane")) {
          map.createPane("dwRoadsPane");
          map.getPane("dwRoadsPane").style.zIndex = 225;
          map.getPane("dwRoadsPane").style.pointerEvents = "none";
        }
        if (!map.getPane("dwLabelsPane")) {
          map.createPane("dwLabelsPane");
          map.getPane("dwLabelsPane").style.zIndex = 250;
          map.getPane("dwLabelsPane").style.pointerEvents = "none";
        }
        this.layers[CFG.LAYER_ROADS] = new QldRoadsLayerProvider(
          this.qldToken
        ).create();
        this.layers[CFG.LAYER_LABELS] = new QldLabelsLayerProvider().create();
        this.layers[CFG.LAYER_ESRI_REF] = new EsriReferenceLayerProvider().create();
        map.on("baselayerchange", () => {
          this._syncLabelsLayer(map);
          this._syncHistCompass(map);
          this._syncWaybackHistControl(map);
          this._syncVexcelHistControl(map);
          this._syncZoomLevel(map);
        });
        map.on("layeradd", (e) => {
          if (e.layer === this.layers[CFG.LAYER_QLD] || e.layer === this.layers[CFG.LAYER_GOOGLE] || e.layer === this.layers[CFG.LAYER_HIST] || e.layer === this.layers[CFG.LAYER_TOPO] || e.layer === this.layers[CFG.LAYER_WAYBACK] || e.layer === this.layers[CFG.LAYER_VEXCEL]) {
            this._syncLabelsLayer(map);
            this._syncHistCompass(map);
            this._syncWaybackHistControl(map);
            this._syncVexcelHistControl(map);
            this._syncZoomLevel(map);
          }
        });
        for (const [name, layer] of Object.entries(this.layers || {})) {
          if (!layer) continue;
          const origOnAdd = layer.onAdd;
          const origOnRemove = layer.onRemove;
          if (typeof origOnAdd === "function") {
            layer.onAdd = function(m) {
              try {
                return origOnAdd.call(this, m);
              } catch (e) {
                console.warn(`[CustomTiles] onAdd '${name}':`, e);
              }
            };
          }
          if (typeof origOnRemove === "function") {
            layer.onRemove = function(m) {
              try {
                return origOnRemove.call(this, m);
              } catch (e) {
                console.warn(`[CustomTiles] onRemove '${name}':`, e);
              }
            };
          }
        }
        this._restoreLayer(map);
        this._restoreOverlays(map, ctrl);
        this._normalizeBaseZoom(map);
        map.on("baselayerchange", () => this._normalizeBaseZoom(map));
        map.on("zoomend", () => this._reenableBaseSelectability());
        manager.setup();
        this._hookSitePopup(map);
      } catch (e) {
        this.injected = false;
        throw e;
      }
    }
    // -- Layer sync ---------------------------------------------------
    _syncLabelsLayer(map) {
      const isQld = map.hasLayer(this.layers[CFG.LAYER_QLD]) || map.hasLayer(this.layers[CFG.LAYER_HIST]);
      for (const lyr of [
        this.layers[CFG.LAYER_ROADS],
        this.layers[CFG.LAYER_LABELS]
      ]) {
        if (!lyr) continue;
        if (isQld) {
          if (!map.hasLayer(lyr)) map.addLayer(lyr);
        } else {
          if (map.hasLayer(lyr)) map.removeLayer(lyr);
        }
      }
      const esriRef = this.layers[CFG.LAYER_ESRI_REF];
      if (esriRef) {
        const wantEsri = map.hasLayer(this.layers[CFG.LAYER_WAYBACK]) || map.hasLayer(this.layers[CFG.LAYER_VEXCEL]);
        if (wantEsri && !map.hasLayer(esriRef)) map.addLayer(esriRef);
        else if (!wantEsri && map.hasLayer(esriRef)) map.removeLayer(esriRef);
      }
    }
    _syncHistCompass(map) {
      const hist = this.histCompass;
      if (!hist) return;
      const isHist = !!(this.layers[CFG.LAYER_HIST] && map.hasLayer(this.layers[CFG.LAYER_HIST]));
      if (isHist && !hist._map) hist.addTo(map);
      else if (!isHist && hist._map) hist.remove();
    }
    _syncWaybackHistControl(map) {
      const ctrl = this.waybackHistControl;
      if (!ctrl) return;
      const active = !!(this.layers[CFG.LAYER_WAYBACK] && map.hasLayer(this.layers[CFG.LAYER_WAYBACK]));
      if (active && !ctrl._map) ctrl.addTo(map);
      else if (!active && ctrl._map) ctrl.remove();
    }
    _syncVexcelHistControl(map) {
      const ctrl = this.vexcelHistControl;
      if (!ctrl) return;
      const active = !!(this.layers[CFG.LAYER_VEXCEL] && map.hasLayer(this.layers[CFG.LAYER_VEXCEL]));
      if (active && !ctrl._map) ctrl.addTo(map);
      else if (!active && ctrl._map) ctrl.remove();
    }
    _syncZoomLevel(map) {
      const ours = [
        CFG.LAYER_QLD,
        CFG.LAYER_HIST,
        CFG.LAYER_TOPO,
        CFG.LAYER_WAYBACK,
        CFG.LAYER_GOOGLE,
        CFG.LAYER_APPLE,
        CFG.LAYER_STAMEN_TERRAIN,
        CFG.LAYER_VEXCEL
      ];
      const isDeep = ours.some(
        (name) => this.layers[name] && map.hasLayer(this.layers[name])
      );
      const newMax = isDeep ? 25 : 22;
      map.setMaxZoom(newMax);
      if (map.getZoom() > newMax) map.setZoom(newMax);
    }
    // Keep EVERY base layer — including dynamic.watch's own (Satellite,
    // Satellite Hi-Res, OpenCycleMap, …) — selectable AND rendering at
    // deep zoom. Two problems this solves:
    //   1. Leaflet's L.Control.Layers disables the radio of any base
    //      whose `maxZoom < current map zoom`. Once our overzooming
    //      bases unlock z25, the site's shallower bases (cap ~19-20)
    //      get their radios greyed out — you can't switch back to them.
    //   2. Even if selectable, a base with maxZoom below the view drops
    //      out of range and shows nothing.
    // Fix: lift each base tile/grid layer's maxZoom to the deep max and
    // pin maxNativeZoom at its old ceiling so Leaflet STRETCHES its
    // deepest tile; and neutralise the zoom-based input disabling.
    _normalizeBaseZoom(map) {
      const ctrl = this._ctrl;
      if (!ctrl || !ctrl._layers) return;
      const DEEP = 25;
      for (const entry of ctrl._layers) {
        if (entry.overlay) continue;
        const lyr = entry.layer;
        const o = lyr && lyr.options;
        if (!o) continue;
        const isGrid = lyr instanceof L.GridLayer || lyr instanceof L.TileLayer;
        if (!isGrid) continue;
        const curMax = typeof o.maxZoom === "number" ? o.maxZoom : DEEP;
        if (curMax < DEEP) {
          if (o.maxNativeZoom == null) o.maxNativeZoom = curMax;
          o.maxZoom = DEEP;
          if (lyr._map && typeof lyr.redraw === "function") {
            try {
              lyr.redraw();
            } catch (_) {
            }
          }
        }
      }
      if (!ctrl._dwSelectablePatched && typeof ctrl._checkDisabledLayers === "function") {
        ctrl._dwSelectablePatched = true;
        ctrl._checkDisabledLayers = function() {
          for (const inp of this._layerControlInputs || []) {
            if (inp) inp.disabled = false;
          }
        };
      }
      this._reenableBaseSelectability();
    }
    // Cheap zoomend path: re-clear the zoom-based radio disabling.
    // Leaflet binds its ORIGINAL _checkDisabledLayers to zoomend at
    // addTo time (captured by reference), so reassigning the method
    // doesn't stop the original from re-disabling on zoom — we call
    // our patched version again to undo it. No base-layer loop here.
    _reenableBaseSelectability() {
      const ctrl = this._ctrl;
      if (ctrl && typeof ctrl._checkDisabledLayers === "function") {
        try {
          ctrl._checkDisabledLayers();
        } catch (_) {
        }
      }
    }
    // -- Layer restore ------------------------------------------------
    // Save which overlays are active to localStorage so they survive page
    // reloads. Restore is called once after all overlays are registered;
    // saving happens on every overlayadd/overlayremove event.
    _restoreOverlays(map, ctrl) {
      const overlayNames = new Set(
        ctrl._layers.filter((l) => l.overlay).map((l) => l.name)
      );
      const read = () => {
        try {
          const saved = JSON.parse(localStorage.getItem(CFG.OVERLAY_STATE_KEY) || "[]");
          return new Set(saved.filter((name) => overlayNames.has(name) && this.layers[name]));
        } catch (_) {
          return /* @__PURE__ */ new Set();
        }
      };
      for (const name of read()) {
        const lyr = this.layers[name];
        try {
          if (!map.hasLayer(lyr)) map.addLayer(lyr);
        } catch (_) {
          console.warn("[CustomTiles] Could not restore overlay:", name);
        }
      }
      const save = ({ name, layer, type }) => {
        if (!overlayNames.has(name) || this.layers[name] !== layer) return;
        const active = read();
        if (type === "overlayadd") active.add(name);
        else active.delete(name);
        try {
          localStorage.setItem(CFG.OVERLAY_STATE_KEY, JSON.stringify([...active]));
        } catch (_) {
        }
      };
      map.on("overlayadd overlayremove", save);
    }
    _restoreLayer(map) {
      const saved = this._readPageCookie(CFG.MAPTYPE_COOKIE);
      const target = saved ? this.layers[saved] : null;
      if (!target) return;
      const baseLayers = new Set(
        (this._ctrl && this._ctrl._layers || []).filter((entry) => !entry.overlay).map((entry) => entry.layer)
      );
      map.whenReady(() => {
        const toRemove = [];
        baseLayers.forEach((l) => {
          if (l !== target && map.hasLayer(l)) toRemove.push(l);
        });
        toRemove.forEach((l) => map.removeLayer(l));
        if (!map.hasLayer(target)) map.addLayer(target);
        console.info("[CustomTiles] Restored layer:", saved);
      });
    }
    _readPageCookie(name) {
      const m = document.cookie.match(
        new RegExp(
          "(?:^|;\\s*)" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"
        )
      );
      return m ? decodeURIComponent(m[1]) : null;
    }
    // -- Street View popup injection --------------------------------
    _hookSitePopup(map) {
      const open = /* @__PURE__ */ new Map();
      map.on("layerremove", ({ layer }) => {
        for (const sections of open.values()) {
          const nodes = sections.get(layer);
          if (!nodes) continue;
          sections.delete(layer);
          for (const node of nodes) node.remove();
        }
      });
      const retire = (popup) => {
        open.get(popup)?.clear();
        open.delete(popup);
      };
      map.on("popupclose", ({ popup }) => retire(popup));
      map.on("popupopen", (e) => {
        retire(e.popup);
        const el = e.popup.getElement ? e.popup.getElement() : e.popup._container;
        if (!el) return;
        const pod = el.querySelector(".popup-on-location");
        if (!pod) return;
        pod.querySelectorAll(".dw-popup-ident,.dw-sv-btn").forEach((n) => n.remove());
        delete pod.dataset.dwLat;
        delete pod.dataset.dwLng;
        const titleEl = pod.querySelector("#waypoint-popup-title");
        if (!titleEl) return;
        if (titleEl.dataset.dwCopyHooked) {
          titleEl.classList.remove("dw-popup-coords", "dw-popup-coords--copied");
          for (const attr of ["title", "tabindex", "role", "aria-label"]) titleEl.removeAttribute(attr);
        }
        const txt = (titleEl.textContent || "").trim();
        const cm = txt.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
        if (!cm) return;
        const lat = parseFloat(cm[1]);
        const lng = parseFloat(cm[2]);
        if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return;
        const sections = /* @__PURE__ */ new Map();
        open.set(e.popup, sections);
        pod.dataset.dwLat = lat.toFixed(6);
        pod.dataset.dwLng = lng.toFixed(6);
        this._injectIdentifyIntoPopup(map, lat, lng, pod, sections);
        titleEl.classList.add("dw-popup-coords");
        titleEl.title = "Click to copy coordinates";
        titleEl.tabIndex = 0;
        titleEl.setAttribute("role", "button");
        titleEl.setAttribute("aria-label", "Copy coordinates");
        if (!titleEl.dataset.dwCopyHooked) {
          titleEl.dataset.dwCopyHooked = "1";
          const copyCoords = () => {
            const curLat = Number(pod.dataset.dwLat);
            const curLng = Number(pod.dataset.dwLng);
            if (!isFinite(curLat) || !isFinite(curLng)) return;
            const text = `${curLat.toFixed(6)},${curLng.toFixed(6)}`;
            navigator.clipboard?.writeText(text).then(() => {
              if (text !== `${pod.dataset.dwLat},${pod.dataset.dwLng}`) return;
              titleEl.classList.add("dw-popup-coords--copied");
              setTimeout(() => titleEl.classList.remove("dw-popup-coords--copied"), 1400);
            }).catch(() => {
            });
          };
          titleEl.addEventListener("click", copyCoords);
          titleEl.addEventListener("keydown", (event) => {
            if (!pod.dataset.dwLat) return;
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            copyCoords();
          });
        }
        const btn = document.createElement("button");
        btn.className = "dw-sv-btn";
        btn.type = "button";
        btn.setAttribute("aria-label", "Open current coordinates in Google Maps");
        btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg><span>Google Maps</span>';
        btn.addEventListener("click", () => {
          const curLat = Number(pod.dataset.dwLat);
          const curLng = Number(pod.dataset.dwLng);
          if (!isFinite(curLat) || !isFinite(curLng)) return;
          const url = "https://www.google.com/maps?q=" + curLat.toFixed(6) + "," + curLng.toFixed(6);
          window.open(url, "_blank", "noopener,noreferrer");
        });
        pod.appendChild(btn);
        const at = document.createElement("button");
        at.className = "dw-sv-btn dw-at-btn";
        at.type = "button";
        at.setAttribute("aria-label", "Find trails around here on AllTrails");
        at.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.5 4 2 20h5l2.5-5.5L12 20h10L14.5 6l-2.4 4.6z"/></svg><span>AllTrails</span>';
        at.addEventListener("click", () => {
          const curLat = Number(pod.dataset.dwLat);
          const curLng = Number(pod.dataset.dwLng);
          if (!isFinite(curLat) || !isFinite(curLng)) return;
          const b = map.getBounds();
          const acrossKm = b.getNorthWest().distanceTo(b.getNorthEast()) / 1e3;
          const view = acrossKm >= 2 && acrossKm <= 60 && b.contains([curLat, curLng]) ? { north: b.getNorth(), south: b.getSouth(), west: b.getWest(), east: b.getEast() } : allTrailsViewAround(curLat, curLng, 10);
          const url = allTrailsExploreUrl(view);
          if (url) window.open(url, "_blank", "noopener,noreferrer");
        });
        pod.appendChild(at);
      });
    }
    // Touch devices have no hover, so the Cadastre / QPWS identify
    // tooltips (and the cadastre Sales link → price window) were
    // unreachable on mobile: tapping the map opens the site's
    // add-point popup instead. So on touch-primary devices we make
    // that popup the info surface — when those layers are active, run
    // the same /identify the desktop hover uses for the tapped point
    // and append the result (including the Sales ↗ link, which the
    // document-level delegated handler already services wherever it
    // appears in the DOM).
    _injectIdentifyIntoPopup(map, lat, lng, pod, sections) {
      const latlng = L.latLng(lat, lng);
      const noHover = L.Browser.mobile || window.matchMedia && window.matchMedia("(hover: none)").matches;
      const active = (layer, minZoom = 0) => {
        if (!layer || !map.hasLayer(layer) || map.getZoom() < minZoom) return false;
        if (!sections.has(layer)) sections.set(layer, []);
        return true;
      };
      const isCurrent = (layer) => pod.isConnected && sections.has(layer);
      const section = (layer, cls, html) => {
        if (!isCurrent(layer)) return null;
        const div = document.createElement("div");
        div.className = "dw-popup-ident " + cls;
        div.innerHTML = html;
        sections.get(layer).push(div);
        pod.appendChild(div);
        return div;
      };
      const setSection = (div, html) => {
        if (div?.isConnected) div.innerHTML = html;
      };
      const cad = this.layers[CFG.LAYER_CADASTRE];
      if (active(cad, CFG.CADASTRE_MIN_ZOOM)) {
        _ensureSalesHook(map);
        let cadSec = null, salesStarted = false;
        fetchCadastreParcel(map, latlng, (res) => {
          if (!isCurrent(cad) || !res || !res.attrs) return;
          const html = _formatCadastreTooltip(res.attrs, res.addressInfo || null, true);
          if (!cadSec) cadSec = section(cad, "dw-popup-ident-cad", html);
          else setSection(cadSec, html);
          const info = res.addressInfo;
          if (!salesStarted && info && isFinite(info.lat) && isFinite(info.lon) && info.streetName && info.streetNumber) {
            salesStarted = true;
            const salesSec = section(
              cad,
              "dw-popup-ident-sales",
              `<div class="dw-sales-pop"><div class="dw-sales-loading">Loading sales…</div></div>`
            );
            fetchOthSales(info, (result) => {
              if (!isCurrent(cad)) return;
              setSection(salesSec, _renderSalesContent(result));
            });
          }
        });
      }
      const scc = this.layers[CFG.LAYER_SCC_APPS];
      if (active(scc, 12)) {
        fetchSccPropertyHistory(lat, lng, (res) => {
          if (!isCurrent(scc) || !res) return;
          const html = _renderSccPropertyHistory(res);
          if (html) section(scc, "dw-popup-ident-scc", html);
        });
      }
      const qpws = this.layers[CFG.LAYER_QPWS];
      if (noHover && active(qpws, CFG.QLD_QPWS_HOVER_MIN_ZOOM)) {
        arcgisIdentify(map, latlng, {
          baseUrl: CFG.QLD_QPWS_SERVICE,
          layers: "all:10",
          tolerance: 5
        }, (err, feat) => {
          if (!isCurrent(qpws)) return;
          if (err || !feat) return;
          const html = qpwsEstateHtml(feat.attributes || {});
          if (html) section(qpws, "dw-popup-ident-qpws", html);
        });
      }
      for (const src of [
        ...miningIdentifySources(),
        ...landIdentifySources(),
        surveyIdentifySource(),
        tracksIdentifySource(),
        ...fireIdentifySources((/* @__PURE__ */ new Date()).getFullYear()),
        postcodeIdentifySource(),
        suburbIdentifySource(),
        ...geologyIdentifySources(),
        ...extraIdentifySources()
      ]) {
        const lyr = this.layers[src.layerName];
        if (!active(lyr, src.minZoom)) continue;
        arcgisIdentify(map, latlng, {
          baseUrl: src.baseUrl,
          layers: src.layers,
          layerDefs: src.layerDefs,
          unformatted: src.unformatted,
          tolerance: noHover ? src.tolerance * 2 : src.tolerance
        }, (err, _feat, raw) => {
          if (err || !isCurrent(lyr)) return;
          const html = _miningSectionHtml(src, raw && raw.results || []);
          if (html) section(lyr, "dw-popup-ident-mining", html);
        });
      }
      const ga = this.layers[CFG.LAYER_GA_RADIATION];
      if (active(ga)) {
        gaDoseIdentify(map, latlng, (html) => {
          if (html) section(ga, "dw-popup-ident-mining", html);
        });
      }
      const histMaps = this.layers[CFG.LAYER_HIST_MAPS];
      if (active(histMaps, CFG.QLD_HIST_MAPS_MIN_ZOOM)) {
        fetchHistMapSheets(map, latlng, (sheets) => {
          if (!isCurrent(histMaps) || !sheets.length) return;
          const html = _histMapsSectionHtml(sheets);
          if (html) section(histMaps, "dw-popup-ident-histmaps", html);
        });
      }
    }
    _injectGroupHeaders(ctrl, manager) {
      const readGroups = () => {
        try {
          const saved = JSON.parse(GM_getValue("dw_collapsed_groups", "[]"));
          return new Set(Array.isArray(saved) ? saved : []);
        } catch (_) {
          return /* @__PURE__ */ new Set();
        }
      };
      let collapsedGroups = readGroups();
      const injectSection = (sectionEl, groups) => {
        if (!sectionEl) return;
        const labelMap = /* @__PURE__ */ new Map();
        for (const lbl of sectionEl.querySelectorAll(":scope > label")) {
          const span = lbl.querySelector("span");
          if (!span) continue;
          const name = span.textContent.trim();
          lbl.dataset.dwName = name;
          labelMap.set(name, lbl);
        }
        for (const group of groups) {
          const labels = group.names.map((n) => labelMap.get(n)).filter(Boolean);
          if (!labels.length) continue;
          const grpDiv = document.createElement("div");
          grpDiv.className = "dw-layer-group";
          if (collapsedGroups.has(group.header))
            grpDiv.classList.add("dw-layer-group--closed");
          const hdr = document.createElement("div");
          hdr.className = "dw-layer-group-header";
          hdr.textContent = group.header;
          hdr.setAttribute("role", "button");
          hdr.setAttribute("tabindex", "0");
          hdr.setAttribute(
            "aria-expanded",
            String(!collapsedGroups.has(group.header))
          );
          const toggleGroup = () => {
            const nowClosed = grpDiv.classList.toggle("dw-layer-group--closed");
            hdr.setAttribute("aria-expanded", String(!nowClosed));
            collapsedGroups = readGroups();
            if (nowClosed) collapsedGroups.add(group.header);
            else collapsedGroups.delete(group.header);
            try {
              GM_setValue(
                "dw_collapsed_groups",
                JSON.stringify([...collapsedGroups])
              );
            } catch (_) {
            }
          };
          hdr.addEventListener("click", toggleGroup);
          hdr.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
              e.preventDefault();
              toggleGroup();
            }
          });
          grpDiv.appendChild(hdr);
          const content = document.createElement("div");
          content.className = "dw-layer-group-content";
          grpDiv.appendChild(content);
          sectionEl.insertBefore(grpDiv, labels[0]);
          for (const lbl of labels) {
            content.appendChild(lbl);
            if (group.shortLabels) {
              const short = group.shortLabels[lbl.dataset.dwName];
              if (short) {
                const span = lbl.querySelector("span span");
                if (span) span.textContent = " " + short;
              }
            }
          }
        }
      };
      const doInject = () => {
        const container = ctrl.getContainer();
        if (!container) return;
        injectSection(
          container.querySelector(".leaflet-control-layers-base"),
          DW_LAYER_GROUPS
        );
        injectSection(
          container.querySelector(".leaflet-control-layers-overlays"),
          DW_OVERLAY_GROUPS
        );
      };
      const origUpdate = ctrl._update.bind(ctrl);
      ctrl._update = function() {
        origUpdate();
        doInject();
        manager.refresh();
        return this;
      };
      doInject();
    }
    // Horizontal scrubber bar for historical-layer time travel.
    // Renders an absolute-positioned bar at the top-centre of the map with
    // prev/next arrows, a range slider for rapid scrubbing, and a date
    // label. Slider drags are debounced so tile servers aren't hammered.
    //
    // adapter shape: { layer, event, getCount(), getIdx(), setIdx(i), getLabel(i) }
    // idx convention: 0 = newest, count-1 = oldest. Slider visually
    // reverses that (left = old, right = new).
    _makeHistoryBar(adapter) {
      const bar = document.createElement("div");
      bar.className = "dw-history-bar";
      const prev = document.createElement("button");
      prev.type = "button";
      prev.className = "dw-vxh-btn";
      prev.title = "Older";
      prev.setAttribute("aria-label", "Older imagery");
      prev.innerHTML = "&#9664;";
      bar.appendChild(prev);
      const slider = document.createElement("input");
      slider.type = "range";
      slider.className = "dw-history-slider";
      slider.setAttribute("aria-label", "Imagery date");
      slider.min = "0";
      slider.max = "0";
      slider.value = "0";
      bar.appendChild(slider);
      const next = document.createElement("button");
      next.type = "button";
      next.className = "dw-vxh-btn";
      next.title = "Newer";
      next.setAttribute("aria-label", "Newer imagery");
      next.innerHTML = "&#9654;";
      bar.appendChild(next);
      const label = document.createElement("span");
      label.className = "dw-history-bar-label";
      bar.appendChild(label);
      const retry = adapter.retry && document.createElement("button");
      if (retry) {
        retry.type = "button";
        retry.className = "dw-vxh-btn dw-history-retry";
        retry.addEventListener("click", adapter.retry);
        bar.appendChild(retry);
      }
      L.DomEvent.disableClickPropagation(bar);
      L.DomEvent.disableScrollPropagation(bar);
      const formatLabel = (lab, idx, count) => {
        if (!count) {
          const state = adapter.getState ? adapter.getState() : "loading";
          if (state === "loading") return "Loading…";
          return adapter.canRetry?.() ? "Dates unavailable" : "No imagery here";
        }
        const s = lab ? String(lab) : "?";
        const trimmed = s.length > 10 && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
        if (adapter.isUnchecked?.()) return `Checking ${trimmed}…`;
        return count > 1 ? `${trimmed}  ${idx + 1}/${count}` : trimmed;
      };
      const update = () => {
        const count = adapter.getCount();
        const idx = adapter.getIdx();
        slider.max = String(Math.max(0, count - 1));
        slider.value = String(Math.max(0, count - 1 - idx));
        slider.disabled = count <= 1;
        label.textContent = formatLabel(adapter.getLabel(idx), idx, count);
        prev.disabled = idx >= count - 1;
        next.disabled = idx <= 0;
        prev.classList.toggle("dw-vxh-disabled", prev.disabled);
        next.classList.toggle("dw-vxh-disabled", next.disabled);
        if (retry) {
          const busy = adapter.getState() === "loading";
          const restoreFocus = document.activeElement === retry && !adapter.canRetry();
          retry.hidden = !adapter.canRetry();
          retry.textContent = busy ? "…" : "Retry";
          retry.title = busy ? "Retrying…" : count ? "Some dates didn’t load. Retry missing dates." : "Retry loading imagery dates";
          retry.setAttribute("aria-label", retry.title);
          retry.setAttribute("aria-disabled", String(busy));
          if (restoreFocus && !slider.disabled) slider.focus({ preventScroll: true });
        }
      };
      let debounce = null;
      const applyIdx = (i, immediate) => {
        if (debounce) {
          clearTimeout(debounce);
          debounce = null;
        }
        if (immediate) {
          adapter.setIdx(i);
        } else {
          debounce = setTimeout(() => {
            debounce = null;
            adapter.setIdx(i);
          }, 200);
        }
      };
      L.DomEvent.on(prev, "click", (e) => {
        L.DomEvent.preventDefault(e);
        if (adapter.getIdx() >= adapter.getCount() - 1) return;
        applyIdx(adapter.getIdx() + 1, true);
      });
      L.DomEvent.on(next, "click", (e) => {
        L.DomEvent.preventDefault(e);
        if (adapter.getIdx() <= 0) return;
        applyIdx(adapter.getIdx() - 1, true);
      });
      slider.addEventListener("input", () => {
        const count = adapter.getCount();
        const newIdx = Math.max(0, count - 1 - parseInt(slider.value, 10));
        label.textContent = formatLabel(
          adapter.getLabel(newIdx),
          newIdx,
          count
        );
        applyIdx(newIdx, false);
      });
      slider.addEventListener("change", () => {
        const count = adapter.getCount();
        const newIdx = Math.max(0, count - 1 - parseInt(slider.value, 10));
        applyIdx(newIdx, true);
      });
      let attachedMap = null, detach;
      const onChange = () => {
        clearTimeout(debounce);
        debounce = null;
        update();
      };
      return {
        get _map() {
          return attachedMap;
        },
        addTo(map) {
          if (attachedMap === map) return;
          attachedMap = map;
          detach = mountMapBar(map, bar);
          adapter.layer.on(adapter.event, onChange);
          update();
        },
        remove() {
          if (!attachedMap) return;
          clearTimeout(debounce);
          debounce = null;
          adapter.layer.off(adapter.event, onChange);
          detach();
          attachedMap = null;
        }
      };
    }
    // -- Styles -------------------------------------------------------
    _injectStyles() {
      if (document.getElementById("dw-custom-tiles-styles")) return;
      const css = [
        // Reserve room above the planner toolbar for bars and panels.
        ".leaflet-container { --dw-toolbar-space: 50px; }",
        // Keep the focusable close link inside the list so focus cannot
        // scroll the radios off the left edge.
        "#leaflet-container .dw-layer-menu .dw-layer-menu-header a.close-x { right:0; }",
        // Let the list shrink between the other Leaflet controls, clear of the
        // planner toolbar. Leaflet's inline height is only measured on expand.
        `@media (pointer: coarse), (max-width: 600px) {
				.leaflet-top.leaflet-left:has(> .dw-layer-menu.leaflet-control-layers-expanded) {
					display:flex; flex-direction:column; align-items:flex-start;
					max-height:calc(100% - var(--dw-toolbar-space, 50px) - env(safe-area-inset-bottom, 0px)); z-index:1161;
				}
				@media (max-width: 360px) {
					/* The bottom toolbar wraps to two rows. */
					.leaflet-container { --dw-toolbar-space:92px; }
				}
				.leaflet-top.leaflet-left > .dw-layer-menu.leaflet-control-layers-expanded {
					display:flex; flex-direction:column; min-height:0; max-width:calc(100vw - 20px);
				}
				.dw-layer-menu.leaflet-control-layers-expanded .leaflet-control-layers-list {
					height:auto !important; overflow:hidden auto; overscroll-behavior:contain;
					touch-action:pan-y; scroll-padding-top:45px; padding-bottom:6px;
				}
				.dw-layer-menu-header {
					display:flex; align-items:center; position:sticky; top:0; z-index:2;
					background:white; border-bottom:1px solid #ddd;
				}
				#leaflet-container .dw-layer-menu .dw-layer-menu-header .title-bar {
					flex:1; padding:0; border:0; font-size:14px; font-weight:600;
				}
				#leaflet-container .dw-layer-menu .dw-layer-menu-header a.close-x {
					position:static; display:flex; align-items:center; justify-content:center;
					width:44px; height:44px; padding:0; font-size:20px;
				}
				.dw-layer-menu .dw-layer-group-header { color:#606970; padding-block:8px; }
			}`,
        ".dw-layer-menu .dw-manage-btn { padding: 4px 8px 2px; border-top: 1px solid #ddd; margin-top: 3px; }",
        ".dw-layer-menu .dw-manage-link { display: inline-flex; align-items: center; gap: 4px; min-height: 24px; padding: 1px 4px; margin-left: -4px; border-radius: 4px; color: #555; font-size: 11px; text-decoration: none; white-space: nowrap; cursor: pointer; }",
        ".dw-layer-menu .dw-manage-link:hover { color: #222; background: #f0f0f0; }",
        ".dw-layer-menu .dw-manager-panel { padding: 0 0 2px; }",
        ".dw-layer-menu .dw-manager-hint { font-size: 11px; color: #6b7280; padding: 2px 8px 4px; margin: 0; line-height: 1.35; }",
        ".dw-layer-menu .dw-manager-list { padding: 0 2px; }",
        // The site's label rule outranks a lone class and makes it block;
        // scope the flex row to the menu so checkboxes and names centre.
        ".dw-layer-menu .dw-manager-row { display: flex; align-items: center; gap: 6px; min-height: 24px; padding: 2px 6px; cursor: pointer; white-space: nowrap; font-size: 12px; border-radius: 4px; margin: 1px 0; user-select: none; }",
        ".dw-layer-menu .dw-manager-row:not(.dw-manager-row--active):hover { background: #f1f3f5; }",
        ".dw-layer-menu .dw-manager-row--active { color: #6b7280; cursor: default; }",
        ".dw-layer-menu .dw-manager-row input[type=checkbox] { margin: 0; flex-shrink: 0; width: 14px; height: 14px; accent-color: #337ab7; }",
        ".dw-layer-menu .dw-manager-row--active input[type=checkbox] { opacity: 0.55; }",
        ".dw-layer-menu .dw-manager-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
        ".dw-layer-menu .dw-badge { font-size: 10px; background: #eef2f6; color: #546273; padding: 1px 6px; border-radius: 999px; flex-shrink: 0; font-weight: 600; letter-spacing: 0.01em; }",
        ".dw-layer-menu .dw-manager-footer { padding: 4px 8px 2px; border-top: 1px solid #ddd; margin-top: 3px; }",
        ".dw-layer-menu .dw-back-link { display: inline-flex; align-items: center; min-height: 24px; padding: 2px 8px; border: 1px solid #ccc; border-radius: 4px; background: #fff; color: #333; font-size: 11px; text-decoration: none; cursor: pointer; }",
        ".dw-layer-menu .dw-back-link:hover { background: #e6e6e6; border-color: #adadad; color: #222; }",
        // Keep the shared date bar above map panes and below the Vexcel compass.
        ".dw-history-bar { display:flex;align-items:center;gap:8px;padding:5px 10px;font:11px sans-serif;white-space:nowrap;width:100%;flex:none; }",
        ".dw-history-slider { flex: 1; min-width: 0; margin: 0; accent-color: #4a8; cursor: pointer; }",
        ".dw-history-slider:disabled { cursor: not-allowed; opacity: 0.4; }",
        ".dw-history-bar-label { width:min(130px,45%);overflow:hidden;text-overflow:ellipsis;text-align:right;color:#333;font-variant-numeric:tabular-nums; }",
        ".dw-vxh-btn { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; background: #fff; border: 1px solid #bbb; border-radius: 3px; font: inherit; font-size: 11px; line-height: 1; color: #444; text-decoration: none; cursor: pointer; flex-shrink: 0; }",
        ".dw-vxh-btn:hover:not(.dw-vxh-disabled) { background: #e8f0fb; color: #000; border-color: #888; }",
        ".dw-history-bar .dw-history-retry { width:38px; font:inherit; }",
        ".dw-history-retry[hidden] { display:none; }",
        ".dw-history-bar:has(.dw-history-retry:not([hidden])) .dw-history-bar-label { width:auto; white-space:normal; }",
        ".dw-history-bar:has(.dw-history-retry:not([hidden])) { gap:4px; padding-inline:5px; }",
        ".dw-history-bar:has(.dw-history-retry:not([hidden])) .dw-history-slider { min-width:26px; }",
        ".dw-vxh-disabled { opacity: 0.3; cursor: default; pointer-events: none; }",
        ".dw-layer-group { margin: 1px 0; }",
        ".dw-layer-group-header { font-size: 10px; font-weight: 700; color: #aaa; text-transform: uppercase; letter-spacing: 0.05em; padding: 5px 8px 1px; cursor: pointer; user-select: none; }",
        ".dw-layer-group:not(.dw-layer-group--closed) > .dw-layer-group-header::before { content: '▾  '; }",
        ".dw-layer-group--closed > .dw-layer-group-header::before { content: '▸  '; }",
        ".dw-layer-group--closed > .dw-layer-group-content { display: none; }",
        ".dw-layer-menu .dw-manager-group-hd { font-size: 10px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em; padding: 5px 6px 1px; margin-top: 3px; border-top: 1px solid #f0f0f0; }",
        ".dw-layer-menu .dw-manager-group { padding-left: 6px; border-left: 2px solid #eee; margin: 0 0 2px 8px; }",
        "@media (pointer: coarse) {",
        "  .dw-layer-menu .dw-manage-btn { padding: 3px 8px 2px; }",
        "  .dw-layer-menu .dw-manage-link { min-height: 30px; padding: 2px 6px; font-size: 12px; }",
        "  .dw-layer-menu .dw-manager-hint { font-size: 11.5px; }",
        "  .dw-layer-menu .dw-manager-row { min-height: 28px; padding: 2px 6px; gap: 7px; font-size: 12px; }",
        "  .dw-layer-menu .dw-manager-row input[type=checkbox] { width: 16px; height: 16px; }",
        "  .dw-layer-menu .dw-back-link { min-height: 30px; padding: 4px 8px; font-size: 12px; }",
        "}",
        ".dw-popup-coords { font-family: ui-monospace, Menlo, monospace; font-size: 11.5px; color: #6b7280; margin: 0 0 10px; letter-spacing: 0.04em; cursor: pointer; transition: color 0.12s; }",
        ".dw-popup-coords:hover { color: #374151; }",
        ".dw-popup-coords--copied { color: #16a34a !important; }",
        ".dw-qpws-tip { font-size: 11px; line-height: 1.35; padding: 4px 7px; background: rgba(255,255,255,0.97); border-color: #888; }",
        // One shared hover box: each overlay's part keeps its text styles but
        // not a second frame; parts are split by a thin rule.
        ".dw-hover-stack .dw-hover-part { padding: 0; margin: 0; border: 0; background: none; box-shadow: none; }",
        ".dw-hover-stack .dw-hover-sep { border-top: 1px solid #d1d5db; margin: 4px -7px; }",
        ".dw-qpws-tip b { font-weight: 700; }",
        ".dw-infra-tip { font-size: 11px; line-height: 1.4; }",
        ".dw-abw-icon { background: none; border: 0; }",
        ".dw-wc-icon { background: none; border: 0; }",
        ".dw-wc-pin { display: block; width: 22px; height: 16px; line-height: 12px; border-radius: 4px; border: 2px solid #fff; box-sizing: border-box; background: #0369a1; color: #fff; font: bold 9px/12px Arial, sans-serif; text-align: center; box-shadow: 0 0 2px rgba(0,0,0,.6); }",
        ".dw-wc-pin.dw-wc-closed { background: #9ca3af; }",
        ".dw-at-warn { color: #b91c1c; font-weight: 600; }",
        ".dw-at-note { position: absolute; left: 50%; bottom: 56px; transform: translateX(-50%); z-index: 1000; max-width: 340px; background: rgba(255,255,255,.97); border: 1px solid #b45309; border-radius: 8px; padding: 8px 12px; font-size: 12px; line-height: 1.4; box-shadow: 0 2px 8px rgba(0,0,0,.25); }",
        ".dw-abw-pin { display: block; width: 14px; height: 14px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 2px rgba(0,0,0,.6); box-sizing: border-box; }",
        ".dw-abw-tip { font-size: 11px; line-height: 1.4; }",
        ".dw-abw-pop { font-size: 12px; line-height: 1.45; min-width: 190px; }",
        ".dw-abw-sub { color: #6b7280; }",
        ".dw-abw-desc { margin: 4px 0; }",
        // Match the site's native popup buttons (full popup width,
        // rounded, light border, generous padding) with a blue accent
        // so Street View reads as the external/exit action.
        ".popup-on-location .dw-sv-btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; margin: 6px 0 0; padding: 12px 16px; font-size: 14px; font-family: inherit; font-weight: 500; line-height: 1.2; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; border-radius: 10px; cursor: pointer; box-sizing: border-box; }",
        ".popup-on-location .dw-sv-btn:hover { background: #dbeafe; border-color: #93c5fd; }",
        ".popup-on-location .dw-sv-btn svg { flex-shrink: 0; }",
        // Layer-identify sections injected into the site's add-point
        // popup on touch devices (Cadastre parcel + Sales link, QPWS
        // protected area) — mobile's replacement for hover tooltips.
        ".dw-geo-pmo { color: #b8860b; font-weight: 600; font-size: 10px; white-space: nowrap; }",
        ".popup-on-location .dw-popup-ident { border-top: 1px solid #e5e7eb; margin-top: 8px; padding-top: 8px; font-size: 12.5px; line-height: 1.5; text-align: left; }",
        ".popup-on-location .dw-popup-ident b { font-weight: 700; }",
        ".popup-on-location .dw-popup-ident .dw-cad-sub { color: #6b7280; font-size: 11px; }",
        ".popup-on-location .dw-popup-ident .dw-cad-link { font-weight: 600; }",
        // Historic map sheets: popup list + the distortable-overlay
        // corner handles and floating control.
        ".dw-histmap-list .dw-histmap-hd { font-weight: 700; margin-bottom: 4px; }",
        ".dw-histmap-more { padding: 4px 0 0; color: #666; font-size: 11px; }",
        ".dw-histmap-row { margin: 4px 0; }",
        ".dw-histmap-row-a a { font-weight: 600; }",
        // The sheet list lives in the right-click / long-press popup — cap
        // its height + scroll so a busy spot can't run off the popup.
        ".dw-popup-ident-histmaps .dw-histmap-list { max-height: 300px; overflow-y: auto; overscroll-behavior: contain; }",
        ".dw-histmap-handle { width: 16px; height: 16px; margin: -8px 0 0 -8px; background: #fff; border: 2px solid #dc2626; border-radius: 50%; box-shadow: 0 1px 4px rgba(0,0,0,.5); cursor: move; }",
        // Edge-midpoint + centre control points: smaller and blue, so the
        // four corner points still read as the primary anchors.
        ".dw-histmap-handle--mid { width: 12px; height: 12px; margin: -6px 0 0 -6px; border-color: #2563eb; border-width: 2px; }",
        '.dw-histmap-handle::after { content: ""; position: absolute; inset: -8px; border-radius: 50%; }',
        ".dw-histmap-handle:focus-visible { outline: 3px solid #2563eb; outline-offset: 2px; }",
        ".dw-histmap-tri { pointer-events: none; }",
        ".dw-histmap-locked .dw-histmap-handle { display: none; }",
        ".dw-histmap-ctl .dw-histmap-msg.dw-histmap-msg--ok { color: #15803d; }",
        ".dw-lidar-sheet .dw-histmap-warp { visibility:hidden; }",
        ".dw-3d-active.dw-lidar-open .dw-histmap-ctl { display:none; }",
        ".dw-histmap-open .dw-vex-ctl { display:none; }",
        // On phones a map bar, the POI panel, or the historical-sheet
        // controls cannot share the same strip; an open LiDAR bar wins.
        "@media (max-width: 1023px) {",
        "  .dw-lidar-panel-open .dw-poi-panel, .dw-lidar-panel-open .dw-histmap-ctl, .dw-lidar-panel-open .dw-vex-ctl { display:none; }",
        "  .dw-poi-panel-open .dw-histmap-ctl, .dw-poi-panel-open .dw-vex-ctl, .dw-histmap-open .dw-poi-panel { display:none; }",
        "}",
        ".dw-popup-ident-mining .dw-mine-hd { font-weight: 700; margin-bottom: 3px; }",
        ".dw-popup-ident-mining .dw-mine-row { margin: 4px 0; padding-top: 4px; border-top: 1px solid rgba(0,0,0,.12); }",
        ".dw-popup-ident-mining .dw-mine-list { max-height: 260px; overflow-y: auto; overscroll-behavior: contain; }",
        ".dw-histmap-ctl { position: absolute; top: 90px; right: 12px; z-index: 1000; width: min(236px, calc(100% - 24px)); background: rgba(255,255,255,.97); border: 1px solid #ccc; border-radius: 6px; padding: 8px 10px; font: 12px/1.4 sans-serif; color: #222; box-shadow: 0 1px 6px rgba(0,0,0,.35); }",
        ".dw-histmap-ctl .dw-histmap-ttl { font-weight: 700; line-height: 1.35; margin-bottom: 5px; overflow-wrap: anywhere; }",
        ".dw-histmap-ctl label { display: flex; align-items: center; gap: 8px; margin: 4px 0 2px; }",
        ".dw-histmap-ctl input[type=range] { flex: 1; min-width: 0; width: auto; margin: 0; accent-color: #337ab7; cursor: pointer; }",
        ".dw-histmap-ctl .dw-histmap-msg { color: #b91c1c; min-height: 0; margin: 2px 0; }",
        ".dw-histmap-ctl .dw-histmap-btns { display: flex; gap: 6px; margin-top: 6px; }",
        ".dw-histmap-ctl button { flex: 1; min-width: 0; min-height: 26px; padding: 4px 6px; border: 1px solid #ccc; border-radius: 4px; background: #fff; color: #333; font: inherit; font-size: 11px; white-space: nowrap; cursor: pointer; }",
        ".dw-histmap-ctl button:hover { background: #e6e6e6; border-color: #adadad; }",
        // Script buttons in the planner action row are spaced like the
        // native ones (see insertPlannerButton). On phones about 360 px
        // wide that makes the row a few pixels too long and the distance
        // readout drops to a second line, so there the gaps are closed.
        "@media (max-width: 374px) { .leaflet-planner-controls .btn.dw-planner-btn { margin-left: -4px; } }",
        // 3D toggle in the planner action row. Matches the native
        // btn-default look; `.active` darkens it the same way
        // Bootstrap 3 does for pressed buttons.
        ".dw-3d-btn { padding: 5px 8px; }",
        ".dw-3d-btn.active { background: #e0e0e0; border-color: #999; box-shadow: inset 0 3px 5px rgba(0,0,0,.125); }",
        // POIs along the route: toolbar button, map pins and results panel.
        ".dw-poi-btn { padding: 5px 8px; }",
        ".dw-poi-btn.active { background: #e0e0e0; border-color: #999; box-shadow: inset 0 3px 5px rgba(0,0,0,.125); }",
        ".dw-poi-icon { background: none; border: 0; }",
        ".dw-poi-pin { display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; box-sizing: border-box; border: 2px solid #fff; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); color: #fff; font: 700 9px/1 sans-serif; box-shadow: -1px 1px 4px rgba(0,0,0,.45); }",
        ".dw-poi-pin > * { transform: rotate(45deg); }",
        ".dw-poi-pin .fa { font-size: 11px; }",
        ".dw-poi-icon--added .dw-poi-pin { opacity: .55; border-color: #1565c0; }",
        ".dw-poi-tip { font-size: 11px; }",
        ".dw-poi-pop { font-size: 12px; line-height: 1.45; min-width: 170px; }",
        ".dw-poi-pop-sub { color: #6b7280; }",
        ".dw-poi-pop-actions { display: flex; align-items: center; gap: 10px; margin-top: 6px; }",
        ".dw-poi-add-btn { padding: 2px 8px; border: 1px solid #1565c0; border-radius: 4px; background: #1e88e5; color: #fff; cursor: pointer; font-size: 11px; }",
        ".dw-poi-add-btn:disabled, .dw-poi-add-btn[aria-disabled=true] { background: #e3f2fd; color: #1565c0; cursor: default; }",
        ".dw-poi-panel { position: absolute; left: 12px; top: 90px; z-index: 1150; width: min(300px, calc(100% - 24px)); max-height: min(calc(100% - 98px - var(--dw-toolbar-space, 50px)), 760px); display: flex; flex-direction: column; background: rgba(255,255,255,.97); border-radius: 6px; box-shadow: 0 1px 6px rgba(0,0,0,.35); font: 12px/1.4 sans-serif; color: #222; }",
        ".dw-poi-hd { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 4px 4px 10px; border-bottom: 1px solid #e5e5e5; }",
        ".dw-poi-hd > b { min-width: 0; font-weight: 700; line-height: 1.35; }",
        ".dw-poi-hd-btns { display: flex; flex: 0 0 auto; gap: 2px; }",
        ".dw-poi-hd-btns button { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: #555; font: inherit; font-size: 16px; line-height: 1; cursor: pointer; }",
        ".dw-poi-hd-btns button:hover { color: #222; background: #eee; }",
        ".dw-poi-body { display: flex; flex-direction: column; gap: 6px; padding: 6px 10px 8px; overflow-y: auto; min-height: 0; }",
        ".dw-poi-panel--collapsed .dw-poi-body { display: none; }",
        ".dw-poi-status { color: #374151; }",
        ".dw-poi-status--error { color: #b91c1c; }",
        ".dw-poi-gaps { display: flex; flex-direction: column; gap: 2px; padding: 4px 6px; border-radius: 4px; background: #eef5fc; }",
        ".dw-poi-gaps > div { display: flex; align-items: baseline; gap: 4px; }",
        ".dw-poi-gaps .fa-tint { flex: 0 0 12px; color: #1e88e5; }",
        ".dw-poi-gap { border: 0; padding: 0; background: none; color: #0d47a1; cursor: pointer; text-align: left; font: inherit; }",
        ".dw-poi-gap:hover { text-decoration: underline; }",
        ".dw-poi-gap-sub { padding-left: 16px; }",
        ".dw-poi-gap b { font-weight: 700; }",
        ".dw-poi-gap-sub .dw-poi-gap { color: #37474f; font-size: 11px; }",
        ".dw-poi-gap-warn { color: #9a3412; }",
        ".dw-poi-gap-warn .fa-tint { color: #c2410c; }",
        ".dw-poi-opts { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }",
        ".dw-poi-opts label { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }",
        ".dw-poi-opts select, .dw-poi-opts button, .dw-poi-ft button { font: inherit; font-size: 11px; color: #333; background: #fff; border: 1px solid #ccc; border-radius: 4px; padding: 3px 7px; min-height: 26px; max-width: 100%; cursor: pointer; }",
        ".dw-poi-opts select { padding-block: 2px; }",
        '.dw-poi-opts select:hover, .dw-poi-opts button:hover:not(:disabled):not([aria-disabled="true"]), .dw-poi-ft button:hover:not(:disabled) { background: #e6e6e6; border-color: #adadad; }',
        '.dw-poi-opts button:disabled, .dw-poi-opts button[aria-disabled="true"] { opacity: .55; cursor: default; }',
        ".dw-poi-ft { display: flex; flex-wrap: wrap; gap: 6px; }",
        ".dw-poi-chips { display: flex; flex-wrap: wrap; gap: 4px; }",
        ".dw-poi-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border: 1px solid #bbb; border-radius: 10px; background: #fff; cursor: pointer; font: inherit; font-size: 11px; line-height: 1.4; }",
        ".dw-poi-chip--off { opacity: .45; text-decoration: line-through; }",
        ".dw-poi-count { color: #6b7280; }",
        ".dw-poi-dot { display: inline-block; flex: 0 0 auto; width: 9px; height: 9px; border-radius: 50%; }",
        ".dw-poi-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; min-height: 110px; flex: 1 1 auto; border-top: 1px solid #eee; }",
        ".dw-poi-row { display: flex; align-items: center; gap: 6px; padding: 3px 2px; border-bottom: 1px solid #f2f2f2; cursor: pointer; }",
        ".dw-poi-row:hover { background: #f5f8ff; }",
        ".dw-poi-open { display: flex; align-items: center; align-self: stretch; gap: 6px; flex: 1; min-width: 0; padding: 0; border: 0; border-radius: 3px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }",
        ".dw-poi-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
        ".dw-poi-km { flex: 0 0 auto; color: #6b7280; font-variant-numeric: tabular-nums; }",
        ".dw-poi-row-add { flex: 0 0 auto; width: 20px; height: 20px; padding: 0; border: 1px solid #90caf9; border-radius: 4px; background: #fff; color: #1565c0; cursor: pointer; font: inherit; font-size: 14px; line-height: 1; }",
        ".dw-poi-row-add:disabled { border-color: #ddd; color: #2e7d32; cursor: default; }",
        ".dw-poi-row-add:disabled:not(.dw-poi-row-add--added) { color: #6b7280; }",
        // An added row's tick removes the waypoint again; it turns into a
        // red cross under the pointer to say so.
        ".dw-poi-row-add--added { border-color: #c8e6c9; color: #2e7d32; }",
        ".dw-poi-untick { display: none; }",
        ".dw-poi-row-add--added:not(:disabled):hover, .dw-poi-row-add--added:not(:disabled):focus-visible { border-color: #ef9a9a; background: #ffebee; color: #c62828; }",
        ".dw-poi-row-add--added:not(:disabled):hover .dw-poi-tick, .dw-poi-row-add--added:not(:disabled):focus-visible .dw-poi-tick { display: none; }",
        ".dw-poi-row-add--added:not(:disabled):hover .dw-poi-untick, .dw-poi-row-add--added:not(:disabled):focus-visible .dw-poi-untick { display: inline; }",
        ".dw-poi-more { padding: 4px 2px; color: #6b7280; }",
        ".dw-poi-attr { font-size: 10px; line-height: 1.45; color: #6b7280; }",
        ".dw-poi-attr a { color: #6b7280; }",
        "@media (pointer: coarse) {",
        "  .dw-poi-panel { font-size: 12.5px; }",
        "  .dw-poi-hd { padding: 2px 3px 2px 10px; }",
        "  .dw-poi-hd-btns button { width: 36px; height: 36px; font-size: 19px; }",
        "  .dw-poi-opts select, .dw-poi-opts button, .dw-poi-ft button { min-height: 34px; padding: 5px 9px; font-size: 12px; }",
        "  .dw-poi-chip { min-height: 30px; padding: 4px 9px; font-size: 12px; }",
        "  .dw-poi-row { min-height: 36px; padding: 5px 2px; gap: 8px; }",
        "  .dw-poi-row-add { width: 30px; height: 30px; font-size: 15px; }",
        "  .dw-poi-gaps { padding: 5px 7px; gap: 4px; }",
        "  .dw-poi-gap { padding: 2px 0; }",
        "  .dw-poi-attr { font-size: 10.5px; }",
        "  .dw-poi-add-btn { min-height: 32px; padding: 4px 9px; font-size: 12px; }",
        "  .dw-vxh-btn { width: 30px; height: 30px; font-size: 13px; }",
        "  .dw-history-bar { gap: 6px; padding: 4px 8px; }",
        "  .dw-histmap-ctl { padding: 6px 8px; }",
        "  .dw-histmap-ctl label { min-height: 32px; gap: 6px; }",
        "  .dw-histmap-ctl button { min-height: 32px; padding: 5px 6px; font-size: 12px; }",
        "  .dw-histmap-handle::after { inset: -10px; }",
        "  .dw-poi-row-add--added:not(:disabled) { border-color: #ef9a9a; color: #c62828; }",
        "  .dw-poi-row-add--added:not(:disabled) .dw-poi-tick { display: none; }",
        "  .dw-poi-row-add--added:not(:disabled) .dw-poi-untick { display: inline; }",
        "}",
        "@media (hover: none) {",
        "  .dw-poi-row-add--added:not(:disabled) { border-color: #ef9a9a; color: #c62828; }",
        "  .dw-poi-row-add--added:not(:disabled) .dw-poi-tick { display: none; }",
        "  .dw-poi-row-add--added:not(:disabled) .dw-poi-untick { display: inline; }",
        "}",
        ".dw-flight-icon { background: none !important; border: none !important; }",
        ".dw-flight-tip { font-size: 11px; line-height: 1.4; }",
        // Geocache icon — overflow:visible so the favourites-points
        // badge can sit above the pin's top-right corner without
        // being clipped by Leaflet's marker container.
        ".dw-geo-icon { background: none !important; border: none !important; overflow: visible !important; }",
        // Touch tap-popup with cache stats + a button to the listing
        // (so a tap previews the cache instead of jumping to the link).
        ".dw-geo-pop { font-size: 12.5px; line-height: 1.5; color: #1f2937; min-width: 180px; }",
        ".dw-geo-pop-hd { font-weight: 400; margin-bottom: 2px; }",
        ".dw-geo-pop-hd b { font-weight: 700; }",
        ".dw-geo-pop-sub { color: #6b7280; font-size: 11.5px; }",
        ".dw-geo-pop-owner { color: #6b7280; font-size: 11.5px; margin-top: 2px; }",
        ".dw-geo-pop-note { color: #b8860b; font-size: 11px; margin-top: 4px; }",
        ".dw-geo-pop-open { display: block; width: 100%; margin-top: 8px; padding: 8px 10px; font-size: 13px; font-weight: 500; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; border-radius: 8px; cursor: pointer; }",
        ".dw-geo-pop-open:hover { background: #dbeafe; border-color: #93c5fd; }",
        ".dw-marine-icon { background: none !important; border: none !important; }",
        ".dw-marine-cluster { background: none !important; border: none !important; overflow: visible !important; cursor: pointer; }",
        ".dw-marine-tip { font-size: 11px; line-height: 1.4; }",
        // SCC applications (Development.i) — hover tooltip + click
        // popup with the full record and a Development.i deep link.
        // width:max-content beats the site's shrink-to-fit tooltip
        // sizing (which otherwise wraps into a skinny column), while
        // max-width keeps long descriptions from sprawling.
        ".dw-scc-tip { width: max-content; max-width: 280px; white-space: normal; font-size: 11.5px; line-height: 1.45; padding: 8px 10px; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.22); color: #1f2937; }",
        ".dw-scc-tip b { font-weight: 700; }",
        ".dw-scc-tip-hd { display: flex; align-items: center; gap: 6px; }",
        ".dw-scc-tip-cat { color: #374151; }",
        ".dw-scc-chip { display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 10px; font-weight: 600; white-space: nowrap; }",
        ".dw-scc-chip--live { background: #ecfdf5; color: #047857; }",
        ".dw-scc-chip--past { background: #f3f4f6; color: #6b7280; }",
        ".dw-scc-chip--notif { background: #fef2f2; color: #dc2626; }",
        ".dw-scc-chip--rel { background: #eff6ff; color: #1d4ed8; margin-left: 4px; font-size: 9px; padding: 0 5px; vertical-align: 1px; }",
        ".dw-scc-dec--ok { color: #047857 !important; }",
        ".dw-scc-dec--bad { color: #dc2626 !important; }",
        ".dw-scc-sub { color: #6b7280; font-size: 10.5px; }",
        ".dw-scc-pop { font-size: 12.5px; line-height: 1.5; color: #1f2937; min-width: 200px; }",
        ".dw-scc-pop-hd { margin-bottom: 2px; }",
        ".dw-scc-pop-hd b { font-weight: 700; }",
        ".dw-scc-pop-desc { margin: 4px 0; }",
        ".dw-scc-pop .dw-scc-sub { display: block; margin-top: 2px; }",
        ".dw-scc-link { display: inline-block; margin-top: 6px; font-weight: 600; }",
        ".dw-scc-links { display: flex; flex-wrap: wrap; gap: 0 14px; }",
        ".dw-scc-link--notif { color: #dc2626 !important; }",
        // Floating sublayer picker shown while the overlay is active
        // (dev/building/plumbing × current/decided checkboxes).
        ".dw-scc-panel { position: absolute; right: 10px; bottom: 30px; z-index: 1000; background: rgba(255,255,255,0.96); border-radius: 6px; box-shadow: 0 1px 6px rgba(0,0,0,0.35); padding: 7px 10px; font-size: 11px; font-family: sans-serif; line-height: 1.6; user-select: none; }",
        ".dw-scc-panel-hd { font-weight: 700; font-size: 10px; color: #888; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 3px; }",
        ".dw-scc-row { display: flex; align-items: center; gap: 8px; white-space: nowrap; }",
        ".dw-scc-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }",
        ".dw-scc-row-label { color: #888; }",
        ".dw-scc-row label { display: flex; align-items: center; gap: 5px; cursor: pointer; margin: 0; font-weight: normal; }",
        ".dw-scc-row input { margin: 0; }",
        ".dw-scc-status { border-top: 1px solid #eee; margin-top: 4px; padding-top: 4px; }",
        ".dw-scc-notif-badge { color: #dc2626; font-weight: 700; font-size: 10.5px; }",
        // Vexcel direction control for the warped primary-map imagery.
        // Docked lower-right, clear of the site's top-right close/exit
        // button (the compass used to cover it on the basemap).
        ".dw-vex-ctl { position: absolute; top: 84px; right: 12px; z-index: 1200; background: rgba(255,255,255,0.95); border-radius: 6px; box-shadow: 0 1px 6px rgba(0,0,0,0.35); color: #333; font-family: sans-serif; padding: 8px; width: max-content; }",
        ".dw-vex-rose { display: grid; grid-template-columns: repeat(3, 30px); grid-template-rows: repeat(3, 30px); gap: 3px; margin: 0 auto; }",
        ".dw-vex-rose .dw-vex-n { grid-column: 2; grid-row: 1; }",
        ".dw-vex-rose .dw-vex-w { grid-column: 1; grid-row: 2; }",
        ".dw-vex-rose .dw-vex-c { grid-column: 2; grid-row: 2; }",
        ".dw-vex-rose .dw-vex-e { grid-column: 3; grid-row: 2; }",
        ".dw-vex-rose .dw-vex-s { grid-column: 2; grid-row: 3; }",
        ".dw-vex-dir { width: 30px; height: 30px; padding: 0; font-size: 13px; font-weight: 700; background: #fff; color: #444; border: 1px solid #bbb; border-radius: 3px; cursor: pointer; }",
        ".dw-vex-dir:hover { background: #e8f0fb; color: #000; border-color: #888; }",
        ".dw-vex-dir--on { background: #2563eb; color: #fff; border-color: #2563eb; }",
        // Greyed = no photo for this direction on the selected date.
        ".dw-vex-dir--off { opacity: 0.35; cursor: default; background: #f3f4f6; }",
        ".dw-vex-dir--off:hover { background: #f3f4f6; color: #444; border-color: transparent; }",
        // Near-infrared band toggle (vegetation → red). Sits under the
        // compass rose; greyed where no IR band exists.
        ".dw-vex-ir { display: block; width: 96px; margin: 6px auto 0; padding: 4px 0; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; background: #fff; color: #444; border: 1px solid #bbb; border-radius: 3px; cursor: pointer; }",
        ".dw-vex-ir:hover:not(:disabled) { background: #fdecec; color: #b91c1c; border-color: #dca; }",
        ".dw-vex-ir:disabled { opacity: 0.4; cursor: not-allowed; background: #f3f4f6; color: #777; }",
        ".dw-vex-ir--on { background: #dc2626; color: #fff; border-color: #dc2626; }",
        ".dw-vex-ir--on:hover { background: #dc2626 !important; color: #fff !important; }",
        ".dw-vex-flat { font-size: 10px; }",
        ".dw-vex-basemsg { max-width: 150px; margin: 6px auto 0; padding: 5px 7px; font-size: 10.5px; line-height: 1.35; color: #7a2e2e; background: #fdecec; border: 1px solid #f0c0c0; border-radius: 3px; text-align: center; }",
        ".dw-vex-ctl--active { box-shadow: 0 0 0 2px rgba(37,99,235,0.3), 0 1px 6px rgba(0,0,0,0.35); }",
        ".dw-3d-active .dw-vex-ctl { display: none; }",
        ".dw-vex-warp, .dw-vex-warp-tile, .dw-vex-warp img, .dw-vex-route { pointer-events: none !important; user-select: none; }",
        ".dw-vex-warp, .dw-vex-route { will-change: transform; }",
        ".dw-vex-flat-suppressed { visibility: hidden !important; }",
        ".dw-vex-route-hit { pointer-events: stroke !important; cursor: crosshair; }",
        ".dw-vex-route-handle { pointer-events: all !important; cursor: grab; touch-action: none; }",
        ".dw-vex-route-handle--dragging { cursor: grabbing; }",
        ".dw-vex-route-handle--outside { cursor: not-allowed; opacity: .45; }",
        ".dw-vex-route-handle--disabled { cursor: pointer; }",
        ".dw-vex-route-handle--stale { pointer-events: none !important; }",
        ".dw-vex-perspective-active .leaflet-overlay-pane .route-polyline { opacity: 0 !important; pointer-events: none !important; }",
        ".dw-vex-perspective-active .leaflet-marker-pane .dist-marker, .dw-vex-perspective-active .leaflet-marker-pane .circle.lightgreen, .dw-vex-perspective-active .leaflet-marker-pane .circle.red, .dw-vex-perspective-active .leaflet-marker-pane .circle.blue, .dw-vex-perspective-active .leaflet-marker-pane .circle.white { opacity: 0 !important; pointer-events: none !important; }",
        ".dw-scc-notif-badge { color: #dc2626; font-weight: 600; }",
        ".dw-scc-hint { color: #999; font-size: 10px; margin-top: 3px; }",
        // Deep-detail section inside the application popup (assessment
        // stages + associated parcels, auto-loaded from Development.i).
        ".dw-scc-detail { border-top: 1px solid #e5e7eb; margin-top: 6px; padding-top: 6px; }",
        ".dw-scc-det-sec { margin-bottom: 5px; }",
        ".dw-scc-det-sec b { font-weight: 700; font-size: 11px; }",
        ".dw-scc-stages { max-height: 240px; overflow-y: auto; margin-top: 3px; padding-right: 4px; }",
        // The site's location popup has more vertical room than a
        // Leaflet marker popup — let the full parcel history breathe.
        ".popup-on-location .dw-scc-stages { max-height: 320px; }",
        // flex-wrap + a min share for the description keep these rows
        // readable in ANY container: a long meta ("In Progress ·
        // lodged 26 Jun 2019") wraps under the description instead of
        // crushing it into a one-word-per-line column (as happened in
        // the site's location popup) or overflowing the popup edge.
        ".dw-scc-stage { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 10px; font-size: 11px; line-height: 1.45; padding: 2px 0; border-bottom: 1px dotted #eee; }",
        ".dw-scc-stage-desc { flex: 1 1 62%; min-width: 0; overflow-wrap: break-word; color: #374151; }",
        ".dw-scc-stage-val { flex: 0 1 auto; margin-left: auto; max-width: 100%; color: #6b7280; text-align: right; }",
        ".dw-cad-tip { font-size: 11px; line-height: 1.35; padding: 4px 7px; background: rgba(255,255,255,0.97); border-color: #888; }",
        ".dw-cad-tip b { font-weight: 700; }",
        ".dw-cad-tip .dw-cad-sub { color: #6b7280; }",
        // Re-enable pointer events just on the SmartMap anchor (the
        // surrounding tooltip is non-interactive so the cursor still
        // passes hover events through to the map).
        ".dw-cad-tip .dw-cad-link { display: inline-block; margin-top: 3px; color: #1d4ed8; text-decoration: none; pointer-events: auto; }",
        ".dw-cad-tip .dw-cad-link:hover { text-decoration: underline; }",
        // INTVL territory tooltip — same minimalist style as cadastre.
        ".dw-intvl-tip { font-size: 11px; line-height: 1.4; padding: 4px 7px; background: rgba(255,255,255,0.97); border-color: #888; }",
        ".dw-intvl-tip b { font-weight: 700; }",
        ".dw-intvl-lb { position: absolute; top: 60px; right: 10px; z-index: 800; width: 230px; background: rgba(255,255,255,.96); border: 1px solid #999; border-radius: 8px; font-size: 12px; box-shadow: 0 1px 6px rgba(0,0,0,.25); overflow: hidden; }",
        ".leaflet-container:has(> .dw-map-bars) .dw-intvl-lb { top: 96px; }",
        // Leave room for the folded LiDAR bar below the date slider.
        "@media (max-width: 1150px) {",
        "  .leaflet-container:has(> .dw-map-bars > :nth-child(2)) { --dw-stack-offset: 24px; }",
        "  .leaflet-container:has(> .dw-map-bars > :nth-child(2)) .dw-vex-ctl { top:108px; }",
        "  .leaflet-container:has(> .dw-map-bars > :nth-child(2)) .dw-intvl-lb { top:108px; }",
        "}",
        ".leaflet-container:not(.dw-3d-active):has(> .dw-vex-ctl) .dw-intvl-lb { right: 205px; }",
        "@media (max-width: 460px) {",
        "  .leaflet-container:not(.dw-3d-active):has(> .dw-vex-ctl) .dw-intvl-lb { top: calc(236px + var(--dw-stack-offset, 0px)); right: 10px; }",
        "  .leaflet-container:not(.dw-3d-active):has(> .dw-vex-ctl .dw-vex-basemsg:not(:empty)) .dw-intvl-lb { top: calc(320px + var(--dw-stack-offset, 0px)); }",
        "  .leaflet-container:has(> .dw-vex-ctl) .dw-intvl-lb-rows { max-height:clamp(32px,calc(100vh - 420px),260px); }",
        "}",
        "@media (max-width: 1023px) {",
        "  .dw-lidar-panel-open .dw-intvl-lb, .dw-poi-panel-open .dw-intvl-lb, .dw-histmap-open .dw-intvl-lb { display:none; }",
        "  .dw-intvl-lb .dw-intvl-lb-row { min-height:32px; }",
        "}",
        ".dw-intvl-lb-head { display: block; width: 100%; padding: 6px 9px; border: 0; background: #f3f4f6; font: 700 12px/1.3 sans-serif; text-align: left; cursor: pointer; }",
        ".dw-intvl-lb-head::after { content: ' ▾'; color: #6b7280; }",
        ".dw-intvl-lb--closed .dw-intvl-lb-head::after { content: ' ▸'; }",
        ".dw-intvl-lb--closed .dw-intvl-lb-rows { display: none; }",
        ".dw-intvl-lb-rows { max-height: 300px; overflow-y: auto; }",
        ".dw-intvl-lb-row { display: flex; align-items: center; gap: 6px; width: 100%; padding: 4px 9px; border: 0; border-top: 1px solid #eee; background: none; font: 12px/1.3 sans-serif; text-align: left; cursor: pointer; }",
        ".dw-intvl-lb button:focus-visible { outline: 2px solid #2563eb; outline-offset: -2px; }",
        ".dw-intvl-lb-row:hover { background: #eff6ff; }",
        ".dw-intvl-lb-row--pinned { background: #dbeafe; font-weight: 700; }",
        ".dw-intvl-lb-n { flex: none; min-width: 14px; color: #6b7280; text-align: right; }",
        ".dw-intvl-lb-sw { flex: none; width: 10px; height: 10px; border: 1px solid #444; }",
        ".dw-intvl-lb-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
        ".dw-intvl-lb-fig { color: #374151; white-space: nowrap; }",
        ".dw-intvl-lb-empty { padding: 6px 9px; color: #6b7280; }",
        // Sales popup — opened by clicking the "Sales ↗" link in the
        // cadastre tooltip. Uses Leaflet's popup primitive so it
        // inherits autopan + map-anchored behaviour for free.
        ".dw-sales-pop { font-size: 12px; line-height: 1.45; color: #1f2937; min-width: 250px; }",
        ".dw-sales-pop .dw-sales-hd { font-weight: 700; font-size: 12.5px; margin-bottom: 4px; color: #111827; }",
        ".dw-sales-pop .dw-sales-stats { color: #374151; margin-bottom: 6px; }",
        ".dw-sales-pop .dw-sales-sub { color: #6b7280; }",
        ".dw-sales-pop .dw-sales-row { margin: 4px 0; display: flex; gap: 8px; align-items: baseline; }",
        ".dw-sales-pop .dw-sales-k { flex: 0 0 64px; color: #6b7280; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; }",
        ".dw-sales-pop .dw-sales-v { flex: 1; }",
        ".dw-sales-pop .dw-sales-events { margin: 0; padding: 0 0 0 4px; list-style: none; }",
        ".dw-sales-pop .dw-sales-events li { margin: 2px 0; }",
        ".dw-sales-pop .dw-sales-err { color: #b91c1c; padding: 4px 0; }",
        ".dw-sales-pop .dw-sales-loading { color: #6b7280; padding: 6px 0; font-style: italic; }",
        ".dw-sales-pop .dw-sales-source { display: inline-block; margin-top: 8px; color: #1d4ed8; text-decoration: none; }",
        ".dw-sales-pop .dw-sales-source:hover { text-decoration: underline; }"
      ].join("\n");
      const style = document.createElement("style");
      style.id = "dw-custom-tiles-styles";
      style.textContent = css;
      function attachStyle() {
        const styleHost = document.head || document.documentElement;
        if (!styleHost) {
          const docObs = new MutationObserver(() => {
            if (document.documentElement) {
              docObs.disconnect();
              attachStyle();
            }
          });
          docObs.observe(document, { childList: true });
          return;
        }
        styleHost.appendChild(style);
        if (styleHost !== document.head) {
          const headObs = new MutationObserver(() => {
            if (document.head && style.parentNode !== document.head) {
              document.head.appendChild(style);
              headObs.disconnect();
            }
          });
          headObs.observe(document.documentElement, { childList: true });
        }
      }
      attachStyle();
    }
  };

  // src/ui/userscript-menu.js
  var LOCAL_PREFERENCE_KEYS = [CFG.ARCHIVE_KEY, CFG.OVERLAY_STATE_KEY];
  var GM_PREFERENCE_DEFAULTS = {
    dw_collapsed_groups: "[]",
    [CFG.MODE_3D_STATE_KEY]: false,
    [CFG.ROUTE_POI_PREFS_KEY]: "{}",
    [CFG.SCC_APPS_STATE_KEY]: "{}",
    [CFG.INTVL_PIN_KEY]: ""
  };
  var LOGIN_FAILURES = {
    badcreds: "Vexcel didn't accept that login. Check the email and password and try again.",
    unreadable: "That isn't a valid Vexcel token. Enter email:password, or paste a current token or URL.",
    neterr: "Couldn't reach Vexcel. Check your connection and try again.",
    cooldown: "Vexcel sign-in was just tried. Wait a few seconds and try again."
  };
  function redact(text) {
    return String(text ?? "").replace(/\bhttps?:\/\/[^\s<>"']+/gi, (url) => url.split(/[?#]/)[0].replace(/(https?:\/\/)[^/@]+@/i, "$1[private]@").replace(/\/((?:plans?|routes?)\/)[^/]+/gi, "/$1[redacted]").replace(/\/-?\d+(?:\.\d+)?(?=[/.]|$)/g, "/[number]")).replace(/\b(?:eyJ[A-Za-z0-9_-]*|[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[token]").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]").replace(/\b(?:password|passwd|username|authorization|cookie|session|token|plan[ _-]?id)\s*[:=]\s*[^\s,;]+/gi, "[private]").replace(/\b\d+\s*\/?\s*(?:SP|RP|CP|BUP|GTP)\s*\d+\b/gi, "[plan]").replace(/\b(?:lat(?:itude)?|lng|lon(?:gitude)?)\s*[=:]\s*[-+]?\d+(?:\.\d+)?/gi, "[coordinate]").replace(/[-+]?\d{1,3}(?:\.\d+)?\s*[,/]\s*[-+]?\d{1,3}(?:\.\d+)?/g, "[coordinates]").replace(/[A-Za-z0-9_+\/-]{24,}={0,2}/g, "[encoded]");
  }
  function createLogBuffer() {
    const messages = [];
    return {
      add(level, args) {
        if (typeof args[0] !== "string" || !args[0].startsWith("[CustomTiles]")) return;
        const message = args.map((arg) => typeof arg === "string" || typeof arg === "number" ? String(arg) : arg instanceof Error ? arg.message : "[object omitted]").join(" ");
        messages.push(`${level}: ${redact(message).slice(0, 2e3)}`);
        if (messages.length > 20) messages.shift();
      },
      read() {
        return messages.slice();
      }
    };
  }
  var consoleBuffers = /* @__PURE__ */ new WeakMap();
  function captureUserscriptLogs(target) {
    if (consoleBuffers.has(target)) return consoleBuffers.get(target);
    const buffer = createLogBuffer();
    consoleBuffers.set(target, buffer);
    for (const level of ["warn", "error"]) {
      const original = target[level];
      target[level] = function(...args) {
        try {
          buffer.add(level, args);
        } catch (_) {
        }
        return original.apply(this, args);
      };
    }
    return buffer;
  }
  function buildDiagnostics(snapshot = {}) {
    const health = snapshot.health || {};
    return [
      `CustomTiles version: ${redact(snapshot.version || "?")}`,
      `Userscript manager: ${redact(snapshot.manager || "unknown")}`,
      `Browser: ${redact(snapshot.userAgent || "unknown")}`,
      `Active base: ${redact(snapshot.base || "unknown")}`,
      `Active overlays: ${(snapshot.overlays || []).map(redact).join(", ") || "none"}`,
      `3D mode: ${!!snapshot.mode3D}`,
      ...["qldValid", "appleValid", "vexcelValid", "loginStored", "loginRejected"].map((key) => `${key}: ${!!health[key]}`),
      "Recent CustomTiles warnings/errors:",
      ...(snapshot.logs || []).slice(-20).map(redact)
    ].join("\n");
  }
  function showDiagnostics(win, text) {
    const doc = win.document;
    const old = doc.getElementById("dw-diag-overlay");
    if (old) {
      old._dwCleanup?.();
      old.remove();
    }
    if (!doc.getElementById("dw-diag-style")) {
      const style = doc.createElement("style");
      style.id = "dw-diag-style";
      style.textContent = "#dw-diag-overlay{position:fixed;inset:0;z-index:2147483647;background:#0009;display:grid;place-items:center}#dw-diag-overlay section{background:white;color:#222;padding:20px;width:min(760px,90vw);max-height:90vh;overflow:auto;border-radius:8px}#dw-diag-overlay textarea{width:100%;height:45vh;box-sizing:border-box}#dw-diag-overlay button,#dw-diag-overlay a{margin:8px}";
      (doc.head || doc.documentElement).appendChild(style);
    }
    const overlay = doc.createElement("div");
    overlay.id = "dw-diag-overlay";
    const panel = doc.createElement("section");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "CustomTiles diagnostics");
    const heading = doc.createElement("h2");
    heading.textContent = "Diagnostics / report a problem";
    const textarea = doc.createElement("textarea");
    textarea.readOnly = true;
    textarea.setAttribute("aria-label", "Redacted diagnostic report");
    textarea.value = text;
    const copy = doc.createElement("button");
    copy.textContent = "Copy";
    const fallback = () => {
      textarea.focus();
      textarea.select();
      try {
        copy.textContent = doc.execCommand("copy") ? "Copied" : "Select and copy manually";
      } catch (_) {
        copy.textContent = "Select and copy manually";
      }
    };
    copy.onclick = () => {
      try {
        if (!win.navigator.clipboard?.writeText) {
          fallback();
          return;
        }
        win.navigator.clipboard.writeText(text).then(() => {
          copy.textContent = "Copied";
        }, fallback);
      } catch (_) {
        fallback();
      }
    };
    const close = doc.createElement("button");
    close.textContent = "Close";
    const previousFocus = doc.activeElement;
    const onKey = (event) => {
      if (!overlay.isConnected) {
        doc.removeEventListener("keydown", onKey, true);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...panel.querySelectorAll("textarea,button,a[href]")].filter((item) => !item.disabled);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1], active = doc.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    const closeDialog = () => {
      doc.removeEventListener("keydown", onKey, true);
      overlay.remove();
      if (previousFocus?.isConnected !== false) previousFocus?.focus?.();
    };
    close.onclick = closeDialog;
    overlay._dwCleanup = () => doc.removeEventListener("keydown", onKey, true);
    doc.addEventListener("keydown", onKey, true);
    const link = doc.createElement("a");
    link.href = "https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/issues/new";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open a GitHub issue";
    panel.append(heading, textarea, copy, close, link);
    overlay.appendChild(panel);
    (doc.body || doc.documentElement).appendChild(overlay);
    textarea.focus();
    textarea.select();
  }
  function defaultGm() {
    return {
      GM_registerMenuCommand: typeof GM_registerMenuCommand === "function" ? GM_registerMenuCommand : null,
      GM_getValue: typeof GM_getValue === "function" ? GM_getValue : (_, fallback) => fallback,
      GM_setValue: typeof GM_setValue === "function" ? GM_setValue : () => {
      },
      GM_info: typeof GM_info !== "undefined" ? GM_info : {}
    };
  }
  function registerUserscriptMenu({ app, gm = defaultGm(), win = window }) {
    if (!/(^|\.)dynamic\.watch$/i.test(win.location.hostname)) return;
    const logs = captureUserscriptLogs(win.console);
    if (!gm.GM_registerMenuCommand) return;
    const register = (name, cb) => gm.GM_registerMenuCommand(name, cb);
    register("Vexcel: change login…", () => vexcelChangeLogin((ok, reason) => {
      if (ok) app?.layers?.[CFG.LAYER_VEXCEL]?._dwRefreshAuth?.();
      else if (reason && reason !== "cancelled") win.alert(LOGIN_FAILURES[reason] || LOGIN_FAILURES.badcreds);
    }));
    register("Vexcel: sign out on this device", () => {
      if (win.confirm("Sign out of Vexcel on this device and remove the saved login?")) vexcelSignOut(gm);
    });
    register("Reset layer & panel preferences", () => {
      if (!win.confirm("Reset CustomTiles layer and panel preferences? Saved logins and dynamic.watch data will not change.")) return;
      for (const key of LOCAL_PREFERENCE_KEYS) {
        try {
          win.localStorage.removeItem(key);
        } catch (_) {
        }
      }
      for (const [key, value] of Object.entries(GM_PREFERENCE_DEFAULTS)) gm.GM_setValue(key, value);
      if (win.confirm("Preferences reset. Reload this page now to apply them?")) win.location.reload();
    });
    register("Diagnostics / report a problem", () => {
      const ctrl = app?._ctrl;
      const active = (ctrl?._layers || []).filter((entry) => ctrl._map?.hasLayer(entry.layer));
      const get = (key, fallback = "") => gm.GM_getValue(key, fallback);
      const info = gm.GM_info || {};
      showDiagnostics(win, buildDiagnostics({
        version: info.script?.version,
        manager: [info.scriptHandler, info.version].filter(Boolean).join(" "),
        userAgent: win.navigator.userAgent,
        base: active.find((entry) => !entry.overlay)?.name,
        overlays: active.filter((entry) => entry.overlay).map((entry) => entry.name),
        mode3D: app?._mode3DController?.isActive(),
        health: {
          qldValid: app?.qldToken?.isValid(),
          appleValid: app?.appleToken?.isValid(),
          vexcelValid: _vexcelTokenValid(get(CFG.VEXCEL_TOKEN_KEY)),
          loginStored: !!(get(CFG.VEXCEL_USER_KEY) && get(CFG.VEXCEL_PASS_KEY)),
          loginRejected: !!get(CFG.VEXCEL_REJECTED_KEY, false)
        },
        logs: logs.read()
      }));
    });
  }

  // src/app.js
  function bootUserscript() {
    if (isWazeTokenFrame()) {
      startWazeTokenBroker();
      return;
    }
    captureUserscriptLogs(console);
    const SCRIPT_VERSION = typeof GM_info !== "undefined" && GM_info.script?.version || "?";
    console.info(
      `%c[CustomTiles] v${SCRIPT_VERSION} loaded`,
      "color:#fff;background:#0277bd;padding:2px 6px;border-radius:3px;"
    );
    if (globalThis.__DW_TEST_EXPORTS__) {
      globalThis.__dw = {
        CFG,
        DW_LAYER_GROUPS,
        DW_OVERLAY_GROUPS,
        QldTokenManager,
        _formatSurveyMark,
        _surveyReportUrl,
        _surveyYear,
        surveyDynamicLayers,
        _formatTrack,
        tracksDynamicLayers,
        TRACK_KINDS,
        _formatDose,
        gaDoseInfoUrl,
        gaDoseTileUrl,
        gaDoseValue,
        _formatGaGeology,
        _formatQldGeology,
        geologyAgeYears,
        _formatEasement,
        _formatPastoral,
        _formatPipeline,
        destroyedMarksDynamicLayers,
        pastoralDynamicLayers,
        _formatOldRailway,
        parseRailways,
        railQuery,
        railTileBox,
        railTilesFor,
        UXO_KINDS,
        _formatUxo,
        polygonContains,
        uxoToElements,
        _formatToilet,
        toiletClosed,
        toiletFacts,
        toiletHours,
        toiletPageUrl,
        toiletQueryUrl,
        _formatPostcode,
        postcodeDynamicLayers,
        _formatSuburb,
        suburbDynamicLayers,
        exportTileBBox,
        _fireMonth,
        _formatFireScar,
        _formatParkFire,
        fireScarDynamicLayers,
        fireScarLayerId,
        parkFireDynamicLayers,
        tileToBBox4326,
        tileToBBox3857,
        utfGridCellToLatLng,
        _overzoomPlacement,
        mvtDecode,
        parseLayer,
        parseValue,
        parseFeature,
        decodeGeometry,
        zig,
        readVarint,
        skipField,
        utf8,
        hexAlpha,
        pointInRing,
        prepareLayers,
        intvlActivityTime,
        intvlAgo,
        intvlArea,
        intvlOwnerKey,
        intvlOwnerStats,
        intvlRunLine,
        intvlSharedNames,
        intvlTooltipHtml,
        intvlTrustedActivityTime,
        intvlLeaderboard,
        intvlLeaderboardHtml,
        allTrailsExploreUrl,
        allTrailsViewAround,
        allTrailsChunkUrls,
        allTrailsTokenIn,
        atAccess,
        atPopupHtml,
        atRouteHtml,
        atSegmentHtml,
        atToElements,
        _cadVal,
        _escHtml,
        esc,
        _safeColor,
        _fmtPrice,
        _fmtDate,
        _slugify,
        _othStreetTypeSlug,
        _othCanonicalUrlFromLocation,
        _formatCadastreTooltip,
        _formatAddressLine,
        _parseAuStreetAddress,
        _pickJurisdiction,
        _formatMineTooltip,
        _formatShaftTooltip,
        _formatLeaseTooltip,
        _mineYear,
        _miningSectionHtml,
        _formatLandUseTooltip,
        _formatStateLandTooltip,
        _landArea,
        _landUseClass,
        stateLandDynamicLayers,
        STATE_LAND_TENURES,
        _quadToMatrix3d,
        _triAffine,
        _histMapSheet,
        _histMapsSectionHtml,
        _deviAppUrl,
        _fmtSccDate,
        _formatSccTooltip,
        _formatSccPopup,
        _sccDefaultState,
        _sccLoadState,
        _deviDetailUrl,
        _parseSccDetailHtml,
        _renderSccDetail,
        _deviAppByIdUrl,
        _deviFilterBody,
        _dedupeDeviFeatures,
        _formatNotifTooltip,
        _notifPopupProps,
        _deviKindFromCategory,
        _histFromFilterResults,
        _decisionClass,
        _histRowHtml,
        _renderSccPropertyHistory,
        _deviReportUrl,
        _sccDocsSearchUrl,
        _sccDocDownloadUrl,
        _parseSccDocs,
        _sccFeatureKey,
        _vexcelParseToken,
        _vexcelTokenExp,
        _vexcelTokenValid,
        _vexcelSigninToken,
        _vexcelTileTpl,
        _vexcelCollectionYear,
        _vexcelParseObliques,
        _vexcelObliqueExtractUrl,
        _vexcelObliqueTileBase,
        _vexcelMaxDownsample,
        _vexcelBand,
        _vexcelFootprint,
        _vexcelBilinear,
        _vexcelInvBilinear,
        _vexcelClipPathToQuad,
        _vexcelClipPathToRect,
        _vexcelDensifyPath,
        _vexcelIsCredString,
        LayerProvider,
        tileProvider,
        tokenTileProvider,
        arcgisExportProvider,
        pollingDataLayer,
        oimIcon
      };
    }
    if (!globalThis.__DW_DISABLE_BOOT__) {
      const app = new CustomTilesApp();
      registerUserscriptMenu({ app });
      app.boot();
    }
  }

  // src/main.js
  bootUserscript();
})();
