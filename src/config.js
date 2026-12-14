/* -- Configuration ----------------------------------------------------- */

export const CFG = {
	LAYER_QLD: "QLD Globe",
	LAYER_GOOGLE: "Google Hybrid",
	LAYER_APPLE: "Apple Maps",
	LAYER_STAMEN_TERRAIN: "Stamen Terrain",
	LAYER_WAYBACK: "Esri Wayback",

	WAYBACK_CONFIG_URL:
		"https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json",

	// Apple MapKit raster tile endpoint (ti/tile). The vector endpoint
	// (md/v1/vtile) returns protobuf and won't render in plain Leaflet.
	// style=0 = road map; tint=dark gives the dark colour scheme.
	// accessKey and `v` build number are injected at runtime by
	// AppleTokenManager (acquired via DuckDuckGo's bootstrap flow).
	APPLE_TILE_BASE:
		"https://cdn.apple-mapkit.com/ti/tile?x={x}&y={y}&z={z}" +
		"&style=0&size=1&scale=2&lang=en&poi=1&labels=1&tint=dark&emphasis=standard",
	APPLE_DDG_TOKEN_URL: "https://duckduckgo.com/local.js?get_mk_token=1",
	APPLE_BOOTSTRAP_URL:
		"https://cdn.apple-mapkit.com/ma/bootstrap?apiVersion=2&mkjsVersion=5.79.95&poi=1",
	APPLE_DDG_ORIGIN: "https://duckduckgo.com",
	APPLE_TOKEN_TTL: 30 * 60 * 1000,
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
	ESRI_PLACES_TILE:
		"https://server.arcgisonline.com/ArcGIS/rest/services/Reference/" +
		"World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
	ESRI_TRANSPORT_TILE:
		"https://server.arcgisonline.com/ArcGIS/rest/services/Reference/" +
		"World_Transportation/MapServer/tile/{z}/{y}/{x}",
	LAYER_STRAVA: "Strava Heatmap",
	LAYER_GARMIN: "Garmin Heatmap",

	QLD_ORIGIN: "https://qldglobe.information.qld.gov.au",
	QLD_TOKEN_EP:
		"https://qldglobe.information.qld.gov.au/api/qldglobe/public/token",
	QLD_SERVICE:
		"https://spatial-img.information.qld.gov.au/arcgis/rest/services/" +
		"Basemaps/LatestStateProgram_QGovSISPUsers/ImageServer",
	QLD_TILE_TPL:
		"https://spatial-img.information.qld.gov.au/arcgis/rest/services/" +
		"Basemaps/LatestStateProgram_QGovSISPUsers/ImageServer/tile/{z}/{y}/{x}",
	QLD_LABELS_TILE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Basemaps/QldImageryLabel/MapServer/tile/{z}/{y}/{x}",
	QLD_ROADS_EXPORT:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Transportation/RoadsAndTracks/MapServer/export",

	MAPTYPE_COOKIE: "leafletgl_maptype",
	ARCHIVE_KEY: "dw_archived_layers",

	REFRESH_MARGIN: 5 * 60 * 1000,
	DEFAULT_TTL: 60 * 60 * 1000,
	RETRY_DELAY: 2 * 60 * 1000,
	RETRY_MAX_DELAY: 30 * 60 * 1000,

	LAYER_HIST: "QLD Historical",
	QLD_HIST_SERVICE:
		"https://spatial-img.information.qld.gov.au/arcgis/rest/services/" +
		"TimeSeries/AerialOrtho_AllUsers/ImageServer",
	QLD_HIST_PHOTOS_SERVICE:
		"https://spatial-img.information.qld.gov.au/arcgis/rest/services/" +
		"QImagery/HistoricalAerialPhoto_AllUsers/ImageServer",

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
	QLD_PASTORAL_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Biota/PastoralDistricts/MapServer",
	LAYER_GEOLOGY_QLD: "Geology (QLD detailed)",
	GA_GEOLOGY_SERVICE: "https://services.ga.gov.au/gis/rest/services/GA_Surface_Geology/MapServer",
	QLD_GEOLOGY_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"GeoscientificInformation/GeologyDetailed/MapServer",
	// Geoscience Australia National Geophysical Grids WMS (CORS-open).
	GA_GEOPHYS_WMS: "https://services.ga.gov.au/gis/geophysical-grids/ows",
	SAFECAST_TILES: "https://s3-ap-northeast-1.amazonaws.com/te512jp.safecast.org/{z}/{x}/{y}.png",
	LAYER_INFRA: "Power Infrastructure",
	LAYER_TELECOM: "Telecoms",
	LAYER_LIGHTPOL: "Light Pollution",
	LAYER_CADASTRE: "Australia Cadastre",
	LAYER_QPWS:    "QPWS Estate",
	LAYER_RELIEF:  "QLD Relief",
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
	LAYER_TOPO:    "QLD Topo",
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
	GEOCACHING_PUBLIC_INFO:
		"https://tiles{s}.geocaching.com/map.info?x={x}&y={y}&z={z}",
	// The PNG tile is the legacy map's VISUAL render. We don't draw it
	// (custom markers instead), but requesting it triggers the server
	// to generate the tile, which is what populates the map.info
	// UTFGrid. Cold tiles (never recently rendered) return HTTP 204 on
	// map.info until a map.png request warms them. The warming is
	// shared across the tiles01..04 edges and persists server-side, so
	// we only pay it once per tile per cache-eviction cycle. Verified
	// empirically: map.png works with any Referer; map.info needs the
	// geocaching.com Referer; HEAD does NOT warm (must be a full GET).
	GEOCACHING_PUBLIC_PNG:
		"https://tiles{s}.geocaching.com/map.png?x={x}&y={y}&z={z}",
	GEOCACHING_PUBLIC_DETAILS:
		"https://tiles01.geocaching.com/map.details?i=",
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
	INTVL_TILES_BASE:
		"https://d1yalngj9nsyl4.cloudfront.net/single-player/run",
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
	QLD_TOPO_TILE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Basemaps/QldMap_Topo/MapServer/tile/{z}/{y}/{x}",
	QLD_RELIEF_TILE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Basemaps/QldMap_Relief/MapServer/tile/{z}/{y}/{x}",

	// Minimum zoom for QPWS hover-identify (below this, polygons too small).
	QLD_QPWS_HOVER_MIN_ZOOM: 11,

	OIM_WATER_TILES: "https://openinframap.org/map/water",

	// QLD Digital Cadastral Database via Planning Cadastre MapServer.
	// Layer 1 is the parent "Land Parcels" group — service handles
	// scale-dependent sub-layer selection (full parcels close-in,
	// generalised >10ha groupings further out).
	QLD_CADASTRE_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"PlanningCadastre/LandParcelPropertyFramework/MapServer",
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
	NATIONAL_CADASTRE_SERVICE:
		"https://gis.environment.gov.au/gispub/rest/services/" +
		"national_basemap_v2/national_base_map_V2/MapServer",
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
	SCC_APPS_SERVICE:
		"https://geopublic.scc.qld.gov.au/arcgis/rest/services/" +
		"PlanningCadastre/Applications_SCRC/MapServer",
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
	SCC_SUBMISSION_URL:
		"https://haveyoursay.sunshinecoast.qld.gov.au/submissions-and-comments-development-applications",

	// QPWS estate: protected-area polygons + tracks/trails of all kinds.
	// Layer IDs in the source service:
	//   10 = Protected areas and forests   5 = Walking track
	//    6 = Great walk                    7 = Horse trail
	//    8 = Mountain bike trail           9 = Trail bike trail
	// Rendered server-side so we inherit official QPWS symbology.
	QLD_QPWS_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Environment/ParksTerrestrialProtectedAreas/MapServer",
	QLD_QPWS_LAYER_IDS: "10,5,6,7,8,9",

	// GSQ MiningResources (GeoResGlobe). Public, CORS-open, token-free —
	// same host as the cadastre, so already in @connect. Layer 16 =
	// "Historical workings" (~15k named old mine sites), 102 = "Historical
	// coal workings". Point features with commodity/status/size attributes.
	QLD_MINING_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"GeoscientificInformation/MiningResources/MapServer",
	QLD_MINING_LAYER_IDS: "16,102",
	QLD_MINING_HOVER_MIN_ZOOM: 10,

	// GSQ Abandoned Mine Lands — the shaft-precise dataset. Note the
	// public service is plain "AbandonedMines"; the "_GeoResGlobePublic"
	// sibling is token-gated (499). Layer 45 = "Mine openings" (~10.4k
	// shafts/adits with feature_type "Vertical shaft" + remediation
	// status), 75 = "Shallow working (point)", 65 = "Pit (point)".
	QLD_SHAFTS_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"GeoscientificInformation/AbandonedMines/MapServer",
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
	QLD_LEASES_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Economy/MinesPermitsHistoric/MapServer",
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
	QLD_LAND_USE_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"PlanningCadastre/LandUse/MapServer",
	QLD_LAND_USE_HOVER_MIN_ZOOM: 11,
	// State-owned land = the cadastre's Tenure layer (13), filtered to the
	// State's tenures. The server only draws it below 1:500,000.
	QLD_STATE_LAND_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"PlanningCadastre/LandParcelPropertyFramework/MapServer",
	QLD_STATE_LAND_LAYER_ID: 13,
	QLD_STATE_LAND_MIN_ZOOM: 11,

	// Survey control marks (plaques, pickets, trig stations). The server
	// draws them below 1:144,400, i.e. from zoom 13.
	QLD_SURVEY_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Location/SurveyControl/MapServer",
	QLD_SURVEY_MIN_ZOOM: 13,
	// Tracks and walkways from the state road network (layer 10).
	QLD_TRACKS_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Transportation/RoadsAndTracks/MapServer",
	QLD_TRACKS_LAYER_ID: 10,
	QLD_TRACKS_MIN_ZOOM: 12,
	// Fire: QPWS planned burns and wildfires; statewide satellite fire scars.
	QLD_PARK_FIRE_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Environment/ParksFireHistory/MapServer",
	QLD_FIRE_SCAR_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Environment/FireScarMapping/MapServer",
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
	QLD_HIST_MAPS_SERVICE:
		"https://spatial-gis.information.qld.gov.au/arcgis/rest/services/" +
		"Imagery/HistoricalPrintedMapExtents/MapServer",
	QLD_HIST_MAPS_LAYER_IDS:
		"100,101,102,103,104,105,106,107,108,200,201,202,300,301,302,303,304," +
		"400,401,402,500,501,502,503,504,505,506,507,508,600,601,602,603,604,605," +
		"700,701,702,703,704,705,800,801,802,803,804,900,901,902,903,904,905,906",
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
	GOOGLE_HYBRID_TILE:
		"https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}",
	// Strava's logged-out map currently serves 512px tiles through URL z11.
	// (content-a.strava.com/anon returned CloudFront 502s from Sept 2026.)
	STRAVA_HEATMAP_TILE:
		"https://heatmap-external-a.strava.com/tiles/all/blue/{z}/{x}/{y}.png",
	STRAVA_HEATMAP_MAX_NATIVE_Z: 11,
	OPENSEAMAP_TILE:
		"https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png",
	ACCC_MOBILE_COVERAGE_SERVICE:
		"https://spatial.infrastructure.gov.au/server/rest/services/ACCC_Mobile_Sites_and_Coverages/MapServer",

	// lightpollutionmap.info public tokenized WMS proxy (GeoServer direct is 403).
	// LAYERS=PostGIS:SB_2025 = sky brightness, latest published edition.
	// STYLES=WA = "World Atlas" colour ramp matching the official site.
	LIGHTPOL_WMS_BASE:
		"https://www.lightpollutionmap.info/tiles/wms",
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
	ALLTRAILS_TILES:
		"https://api.mapbox.com/v4/alltrails.at_ways_production",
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
	ROUTE_ELEVATION_MAX_TILES: 80,
};

export const BLANK_TILE =
	"data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

// Base-layer groups for the picker and Manage Layers panel.
// shortLabels strip the state prefix so labels are concise inside their group.
export const DW_LAYER_GROUPS = [
	{
		header: "Global",
		names: [
			CFG.LAYER_GOOGLE,
			CFG.LAYER_APPLE,
			CFG.LAYER_STAMEN_TERRAIN,
			CFG.LAYER_WAYBACK,
			CFG.LAYER_VEXCEL,
		],
	},
	{
		header: "Queensland",
		names: [CFG.LAYER_QLD, CFG.LAYER_HIST, CFG.LAYER_TOPO],
		shortLabels: {
			[CFG.LAYER_QLD]:   "Current Imagery",
			[CFG.LAYER_HIST]:  "Historical",
			[CFG.LAYER_TOPO]:  "Topographic",
		},
	},
];

// Overlay groups, organised by what the user is *trying to see* rather
// than by data provider. Any overlay not listed here falls through to
// an "Other" group at the bottom (currently empty).
export const DW_OVERLAY_GROUPS = [
	{
		header: "Property",
		names:  [CFG.LAYER_CADASTRE, CFG.LAYER_POSTCODES, CFG.LAYER_SUBURBS, CFG.LAYER_EASEMENTS, CFG.LAYER_PASTORAL, CFG.LAYER_STATE_LAND, CFG.LAYER_LAND_USE, CFG.LAYER_SCC_APPS,
		         CFG.LAYER_QPWS, CFG.LAYER_RELIEF, CFG.LAYER_LIDAR],
	},
	{
		header: "Infrastructure",
		names:  [CFG.LAYER_INFRA, CFG.LAYER_PIPELINES, CFG.LAYER_TELECOM, CFG.LAYER_WATER, CFG.LAYER_MOBILE],
	},
	{
		header: "Environment",
		names:  [CFG.LAYER_NATIONAL_PARKS, CFG.LAYER_PARK_FIRES, CFG.LAYER_FIRE_SCARS, CFG.LAYER_GA_RADIATION, CFG.LAYER_GEOLOGY_AU, CFG.LAYER_GEOLOGY_QLD, CFG.LAYER_SAFECAST, CFG.LAYER_LIGHTPOL, CFG.LAYER_SEAMARKS],
	},
	{
		header: "Walks",
		names:  [CFG.LAYER_ABW, CFG.LAYER_ALLTRAILS, CFG.LAYER_QLD_TRACKS, CFG.LAYER_TOILETS],
	},
	{
		header: "Mining",
		names:  [CFG.LAYER_MINE_SHAFTS, CFG.LAYER_HIST_MINES, CFG.LAYER_MINE_LEASES, CFG.LAYER_LEASE_POINTS],
	},
	{
		header: "Reference",
		names:  [CFG.LAYER_HIST_MAPS, CFG.LAYER_UXO, CFG.LAYER_OLD_RAIL, CFG.LAYER_SURVEY_MARKS, CFG.LAYER_OLD_MARKS],
	},
	{
		header: "Live data",
		names:  [CFG.LAYER_FLIGHTS, CFG.LAYER_MARINE, CFG.LAYER_WAZE,
		         CFG.LAYER_INTVL_GLOBAL, CFG.LAYER_GEOCACHING],
	},
	{
		header: "Heatmaps",
		names:  [CFG.LAYER_STRAVA, CFG.LAYER_GARMIN],
	},
];
