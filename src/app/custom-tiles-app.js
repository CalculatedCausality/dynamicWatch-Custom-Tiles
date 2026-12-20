import { CFG, DW_LAYER_GROUPS, DW_OVERLAY_GROUPS } from "../config.js";
import { arcgisIdentify, makeHoverIdentify } from "../layers/hover-identify.js";
import { Mode3DButton, Mode3DController } from "../runtime/mode-3d.js";
import { LidarProvider } from "../lidar/layer.js";
import { mountMapBar } from "../ui/map-bar.js";
import { LayerManagerUI } from "../ui/layer-manager-ui.js";
import {
	AppleMapsLayerProvider,
	EsriReferenceLayerProvider,
	GoogleHybridLayerProvider,
	MobileCoverageLayerProvider,
	OpenSeaMapLayerProvider,
	SafecastLayerProvider,
	QldGlobeLayerProvider,
	QldLabelsLayerProvider,
	QldReliefLayerProvider,
	QldTopoLayerProvider,
	buildAppleTileUrl,
} from "../providers/raster-providers.js";
import { StamenTerrainLayerProvider } from "../providers/stamen-terrain.js";
import { VexcelLayerProvider, createVexcelControl } from "../providers/vexcel.js";
import { WaybackLayerProvider } from "../providers/wayback.js";
import {
	QldHistoricalLayerProvider,
	QldRoadsLayerProvider,
} from "../providers/qld-imagery.js";
import {
	FlightsLayerProvider,
	MarineTrafficLayerProvider,
	WazeLayerProvider,
} from "../providers/live-data.js";
import {
	GarminHeatmapLayerProvider,
	StravaHeatmapLayerProvider,
} from "../providers/heatmaps.js";
import { LightPollutionLayerProvider } from "../providers/light-pollution.js";
import {
	_ensureSalesHook,
	_formatCadastreTooltip,
	_renderSalesContent,
	fetchOthSales,
} from "../providers/qld-cadastre.js";
import {
	AustraliaCadastreLayerProvider,
	fetchCadastreParcel,
} from "../providers/cadastre-au.js";
import { IntvlGlobalTilesLayerProvider } from "../providers/intvl-global.js";
import {
	SccApplicationsLayerProvider,
	_renderSccPropertyHistory,
	fetchSccPropertyHistory,
} from "../providers/scc-applications.js";
import { GeocachingLayerProvider } from "../providers/geocaching.js";
import {
	PowerInfraLayerProvider,
	TelecomsLayerProvider,
	WaterLayerProvider,
} from "../providers/openinframap.js";
import { AussieBushwalkingLayerProvider } from "../providers/aussie-bushwalking.js";
import { createQldEnvironmentProviders, qpwsEstateHtml } from "../providers/qld-environment.js";
import { _miningSectionHtml, createQldMiningProviders, miningIdentifySources } from "../providers/qld-mining.js";
import { createQldLandProviders, landIdentifySources } from "../providers/qld-land.js";
import { createQldSurveyProvider, surveyIdentifySource } from "../providers/qld-survey.js";
import { createQldTracksProvider, tracksIdentifySource } from "../providers/qld-tracks.js";
import { createQldFireProviders, fireIdentifySources } from "../providers/qld-fire.js";
import { GaRadiometricsLayerProvider, gaDoseIdentify } from "../providers/ga-radiometrics.js";
import { createGeologyProviders, geologyIdentifySources } from "../providers/geology.js";
import { createExtraProviders, extraIdentifySources } from "../providers/extra-layers.js";
import { OldRailwaysLayerProvider } from "../providers/old-railways.js";
import { UxoLayerProvider } from "../providers/uxo.js";
import { ToiletsLayerProvider } from "../providers/toilets.js";
import { createPostcodeProvider, createSuburbProvider, postcodeIdentifySource, suburbIdentifySource } from "../providers/abs-postcodes.js";
import { allTrailsExploreUrl, allTrailsViewAround } from "../utils/alltrails.js";
import { AllTrailsLayerProvider } from "../providers/alltrails.js";
import { RoutePoiController } from "../providers/route-pois.js";
import {
	HistoricalMapsIndexProvider,
	fetchHistMapSheets,
	_histMapsSectionHtml,
} from "../providers/qld-historical-maps.js";
import { AppleTokenManager, QldTokenManager } from "../tokens.js";
import { gmJsonGet } from "../utils/http.js";
import { _escHtml } from "../utils/html.js";

const pageWin = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;

/* -- Hover-identify factory ------------------------------------------
 *
 * Both Cadastre and QPWS overlays share the same hover-identify shape:
 * debounced mousemove → ArcGIS /identify call → render attrs into a
 * Leaflet tooltip, drop stale callbacks via a generation counter, and
 * clear on map mouseout. This factory captures that pattern and lets
 * each layer plug in a custom tolerance, sublayer filter, formatter,
 * and (optionally) an `afterRender` hook for async enrichment (e.g.
 * Cadastre's address + Sales link).
 *
 * Returns: install(layer, map). Cleans up via layer._dwHoverOff.
 */
const { QpwsLayerProvider, NationalParksLayerProvider } =
	createQldEnvironmentProviders({ makeHoverIdentify, gmJsonGet });
const { HistoricMinesLayerProvider, MineShaftsLayerProvider, HistoricLeasesLayerProvider, LeasePointsLayerProvider } =
	createQldMiningProviders({ makeHoverIdentify });
const { StateLandLayerProvider, LandUseLayerProvider } =
	createQldLandProviders({ makeHoverIdentify });
const SurveyMarksLayerProvider = createQldSurveyProvider({ makeHoverIdentify });
const QldTracksLayerProvider = createQldTracksProvider({ makeHoverIdentify });
const { ParkFireLayerProvider, FireScarLayerProvider } = createQldFireProviders({ makeHoverIdentify });
const PostcodeLayerProvider = createPostcodeProvider({ makeHoverIdentify });
const SuburbLayerProvider = createSuburbProvider({ makeHoverIdentify });
const { GeologyAustraliaProvider, GeologyQldProvider } = createGeologyProviders({ makeHoverIdentify });
const { PipelinesProvider, EasementsProvider, PastoralProvider, OldMarksProvider } = createExtraProviders({ makeHoverIdentify });

/* -- Application ------------------------------------------------------- */

export class CustomTilesApp {
	constructor() {
		this.qldToken = new QldTokenManager({
			serviceUrl: CFG.QLD_SERVICE,
			storageKey: "qld_token",
			label: "QLD Globe",
		});
		// Separate manager scoped to the QImagery service; the public-token
		// endpoint scopes by the `url` it's POSTed with, and the Globe token
		// gets 403s on QImagery (historical aerial photos).
		this.qldPhotosToken = new QldTokenManager({
			serviceUrl: CFG.QLD_HIST_PHOTOS_SERVICE,
			storageKey: "qld_photos_token",
			label: "QLD Photos",
		});
		this.appleToken = new AppleTokenManager();
		this.layers = {};
		this.injected = false;
		this.histCompass = null;
		this.waybackHistControl = null;

		// Wire token refresh callbacks so the managers don't need layer references.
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
						err.message,
					);
			});
		}

		this._patchControlLayers();
	}

	// -- Leaflet interception -----------------------------------------

	_patchControlLayers() {
		if (
			typeof pageWin.L !== "undefined" &&
			pageWin.L.control &&
			pageWin.L.tileLayer
		) {
			this._applyPatch();
		} else {
			try {
				Object.defineProperty(pageWin, "L", {
					configurable: true,
					enumerable: true,
					set: (val) => {
						Object.defineProperty(pageWin, "L", {
							value: val,
							writable: true,
							configurable: true,
							enumerable: true,
						});
						if (val && val.control && val.tileLayer) this._applyPatch();
					},
				});
			} catch (e) {
				console.warn("[CustomTiles] defineProperty fallback:", e.message);
				const poll = () => {
					if (
						typeof pageWin.L !== "undefined" &&
						pageWin.L.control &&
						pageWin.L.tileLayer
					) {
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
		L.control.layers = function (baseLayers, overlays, opts) {
			const ctrl = orig.apply(this, arguments);
			const isMain = baseLayers && Object.keys(baseLayers).length >= 1;
			if (isMain) {
				const _addTo = ctrl.addTo.bind(ctrl);
				ctrl.addTo = function (m) {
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
		// Mode3DController reads `this._app._ctrl` to decide which
		// layers are bases vs overlays (the L.Control.Layers
		// internal registry has the authoritative `overlay`
		// boolean — needed to correctly classify overlays that
		// LIVE in tilePane like Strava Heatmap). Set here so the
		// `_layerToMbSpec` path doesn't fall back to the pane
		// heuristic, which would misclassify Strava as a base.
		this._ctrl = ctrl;
		// Expose for the e2e harness (Playwright) so it can flip
		// overlays directly via Leaflet's control registry without
		// fighting the DOM layer-panel that's covered by modals at
		// boot. Harmless in production.
		try { pageWin._dwLayerCtrl = ctrl; } catch (_) {}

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
			// Vexcel dates ride the SAME shared history bar every other
			// time-series base uses. The compass (direction) is Vexcel-only
			// and stays separate; this bar just scrubs the capture dates.
			const vexCtl = this._vexCtl = createVexcelControl();
			this.vexcelHistControl = this._makeHistoryBar({
				layer: vexCtl, event: "capturechange",
				getCount: () => vexCtl.getCaptureCount(),
				getIdx:   () => vexCtl.getCaptureIdx(),
				setIdx:   (i) => vexCtl.setCapture(i),
				getLabel: (i) => vexCtl.getCaptureDate(i),
				getState: () => vexCtl.getCaptureState(),
				// Until a new place answers, the bar still holds the last one's dates.
				isUnchecked: () => vexCtl.getCaptureState() === "loading",
				canRetry: vexCtl.canRetryCaptures,
				retry: vexCtl.retryCaptures,
			});
			// The flat Vexcel base is itself date-aware now (scrubbing swaps
			// the ortho collection), so the date bar shows whenever the base
			// is active — driven by _syncVexcelHistControl on base change.
			const wayLyr = addBase(CFG.LAYER_WAYBACK, new WaybackLayerProvider());
			this.waybackHistControl = this._makeHistoryBar({
				layer: wayLyr, event: "histchange",
				getCount: () => wayLyr.getHistCount(),
				getIdx:   () => wayLyr.getHistIdx(),
				setIdx:   (i) => wayLyr.setHistIdx(i),
				getLabel: (i) => wayLyr.getHistLabel(i),
				getState: () => wayLyr.getHistState(),
				canRetry: wayLyr.canRetryHist,
				retry: wayLyr.retryHist,
			});

			addBase(CFG.LAYER_QLD, new QldGlobeLayerProvider(this.qldToken));
			const qldLyr = addBase(CFG.LAYER_HIST,
				new QldHistoricalLayerProvider(this.qldPhotosToken));
			this.qldPhotosToken.onRefresh = () => {
				if (qldLyr._map) qldLyr.fire("capturechange");
			};
			this.histCompass = this._makeHistoryBar({
				layer: qldLyr, event: "capturechange",
				getCount: () => qldLyr.getCaptureCount(),
				getIdx:   () => qldLyr.getCaptureIdx(),
				setIdx:   (i) => qldLyr.setCapture(i),
				getLabel: (i) => qldLyr.getCaptureDate(i),
				getState: () => qldLyr.getCaptureState(),
				canRetry: qldLyr.canRetryCaptures,
				retry: qldLyr.retryCaptures,
			});
			addBase(CFG.LAYER_TOPO, new QldTopoLayerProvider());

			const manager = new LayerManagerUI(ctrl);
			this._injectGroupHeaders(ctrl, manager);

			addOverlay(CFG.LAYER_STRAVA,     new StravaHeatmapLayerProvider());
			addOverlay(CFG.LAYER_GARMIN,     new GarminHeatmapLayerProvider());
			addOverlay(CFG.LAYER_WATER,      new WaterLayerProvider());
			addOverlay(CFG.LAYER_FLIGHTS,    new FlightsLayerProvider());
			addOverlay(CFG.LAYER_MARINE,     new MarineTrafficLayerProvider());
			addOverlay(CFG.LAYER_WAZE,       new WazeLayerProvider());
			addOverlay(CFG.LAYER_GEOCACHING, new GeocachingLayerProvider());
			addOverlay(CFG.LAYER_ABW,        new AussieBushwalkingLayerProvider());
			addOverlay(CFG.LAYER_ALLTRAILS,  new AllTrailsLayerProvider());
			addOverlay(CFG.LAYER_QLD_TRACKS, new QldTracksLayerProvider());
			addOverlay(CFG.LAYER_MOBILE,     new MobileCoverageLayerProvider());
			addOverlay(CFG.LAYER_SEAMARKS,   new OpenSeaMapLayerProvider());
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
			addOverlay(CFG.LAYER_SAFECAST,   new SafecastLayerProvider());
			addOverlay(CFG.LAYER_INFRA,      new PowerInfraLayerProvider());
			addOverlay(CFG.LAYER_TELECOM,    new TelecomsLayerProvider());
			addOverlay(CFG.LAYER_LIGHTPOL,   new LightPollutionLayerProvider());
			addOverlay(CFG.LAYER_CADASTRE,   new AustraliaCadastreLayerProvider());
			addOverlay(CFG.LAYER_SCC_APPS,   new SccApplicationsLayerProvider());
			addOverlay(CFG.LAYER_QPWS,       new QpwsLayerProvider());
			addOverlay(CFG.LAYER_RELIEF,     new QldReliefLayerProvider());
			addOverlay(CFG.LAYER_LIDAR, new LidarProvider());
			addOverlay(CFG.LAYER_NATIONAL_PARKS,
				new NationalParksLayerProvider());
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
			addOverlay(CFG.LAYER_INTVL_GLOBAL,
				new IntvlGlobalTilesLayerProvider());

			this._mode3DController = new Mode3DController(this);
			Mode3DButton.attach(map, this._mode3DController);
			this._routePois = new RoutePoiController(map,
				() => this.layers[CFG.LAYER_LIDAR].getRouteTerrain());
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
				this.qldToken,
			).create();
			this.layers[CFG.LAYER_LABELS] = new QldLabelsLayerProvider().create();
			this.layers[CFG.LAYER_ESRI_REF] =
				new EsriReferenceLayerProvider().create();

			map.on("baselayerchange", () => {
				this._syncLabelsLayer(map);
				this._syncHistCompass(map);
				this._syncWaybackHistControl(map);
				this._syncVexcelHistControl(map);
				this._syncZoomLevel(map);
			});
			map.on("layeradd", (e) => {
				if (
					e.layer === this.layers[CFG.LAYER_QLD]    ||
					e.layer === this.layers[CFG.LAYER_GOOGLE]  ||
					e.layer === this.layers[CFG.LAYER_HIST]    ||
					e.layer === this.layers[CFG.LAYER_TOPO]    ||
					e.layer === this.layers[CFG.LAYER_WAYBACK] ||
					e.layer === this.layers[CFG.LAYER_VEXCEL]
				) {
					this._syncLabelsLayer(map);
					this._syncHistCompass(map);
					this._syncWaybackHistControl(map);
					this._syncVexcelHistControl(map);
					this._syncZoomLevel(map);
				}
			});

			// Defensive try/catch wrap on every injected layer's
			// onAdd/onRemove so a thrown error during async setup
			// (e.g. token bootstrap fails, in-flight fetch aborts
			// mid-decode) doesn't break Leaflet's L.Control.Layers
			// state. Without this, if `removeLayer` throws inside
			// the control's _onInputClick loop, the rest of the
			// loop never runs and the checkbox / map.hasLayer
			// state can desync — the user sees the toggle move
			// but the layer doesn't actually add or remove,
			// and the layer becomes "stuck".
			for (const [name, layer] of Object.entries(this.layers || {})) {
				if (!layer) continue;
				const origOnAdd    = layer.onAdd;
				const origOnRemove = layer.onRemove;
				if (typeof origOnAdd === "function") {
					layer.onAdd = function (m) {
						try { return origOnAdd.call(this, m); }
						catch (e) { console.warn(`[CustomTiles] onAdd '${name}':`, e); }
					};
				}
				if (typeof origOnRemove === "function") {
					layer.onRemove = function (m) {
						try { return origOnRemove.call(this, m); }
						catch (e) { console.warn(`[CustomTiles] onRemove '${name}':`, e); }
					};
				}
			}

			this._restoreLayer(map);
			this._restoreOverlays(map, ctrl);
			this._normalizeBaseZoom(map);
			// Re-normalise when the base SET changes (rare) — catches the
			// site's own bases and any added after init. On zoomend (frequent)
			// we skip the O(bases) lift pass (idempotent once lifted) and only
			// re-clear the zoom-disable, which Leaflet re-applies via its own
			// captured _checkDisabledLayers reference on every zoomend.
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
		const isQld =
			map.hasLayer(this.layers[CFG.LAYER_QLD]) ||
			map.hasLayer(this.layers[CFG.LAYER_HIST]);
		for (const lyr of [
			this.layers[CFG.LAYER_ROADS],
			this.layers[CFG.LAYER_LABELS],
		]) {
			if (!lyr) continue;
			if (isQld) {
				if (!map.hasLayer(lyr)) map.addLayer(lyr);
			} else {
				if (map.hasLayer(lyr)) map.removeLayer(lyr);
			}
		}
		// Esri's reference tiles (roads + street labels) pair with any
		// unlabelled aerial base: Wayback (Esri World Imagery) AND Vexcel
		// (which has no raster label layer — its /v2/osm labels are
		// vector-only). Same raster overlay the QLD bases get, so Vexcel
		// gets street/suburb labels in both 2D and 3D.
		const esriRef = this.layers[CFG.LAYER_ESRI_REF];
		if (esriRef) {
			const wantEsri =
				map.hasLayer(this.layers[CFG.LAYER_WAYBACK]) ||
				map.hasLayer(this.layers[CFG.LAYER_VEXCEL]);
			if (wantEsri && !map.hasLayer(esriRef)) map.addLayer(esriRef);
			else if (!wantEsri && map.hasLayer(esriRef)) map.removeLayer(esriRef);
		}
	}

	_syncHistCompass(map) {
		const hist = this.histCompass;
		if (!hist) return;
		const isHist = !!(
			this.layers[CFG.LAYER_HIST] && map.hasLayer(this.layers[CFG.LAYER_HIST])
		);
		if (isHist && !hist._map) hist.addTo(map);
		else if (!isHist && hist._map) hist.remove();
	}

	_syncWaybackHistControl(map) {
		const ctrl = this.waybackHistControl;
		if (!ctrl) return;
		const active = !!(
			this.layers[CFG.LAYER_WAYBACK] &&
			map.hasLayer(this.layers[CFG.LAYER_WAYBACK])
		);
		if (active && !ctrl._map) ctrl.addTo(map);
		else if (!active && ctrl._map) ctrl.remove();
	}

	_syncVexcelHistControl(map) {
		const ctrl = this.vexcelHistControl;
		if (!ctrl) return;
		// Show the date bar whenever the Vexcel base is active. It controls the
		// flat mosaic and updates the selected oblique when one is active.
		const active = !!(
			this.layers[CFG.LAYER_VEXCEL] &&
			map.hasLayer(this.layers[CFG.LAYER_VEXCEL])
		);
		if (active && !ctrl._map) ctrl.addTo(map);
		else if (!active && ctrl._map) ctrl.remove();
	}

	_syncZoomLevel(map) {
		// Every one of OUR bases now overzooms (stretches its deepest
		// tile) to z25, so allow the deep range whenever any is active
		// — not just the original four. This is what lets the user
		// keep zooming in (and keeps every base in-range/selectable);
		// the layers stretch rather than blank. Only when the site's
		// OWN default base is active (none of ours) do we leave the
		// conservative 22 cap, since we don't control its tile depth.
		const ours = [
			CFG.LAYER_QLD, CFG.LAYER_HIST, CFG.LAYER_TOPO, CFG.LAYER_WAYBACK,
			CFG.LAYER_GOOGLE, CFG.LAYER_APPLE, CFG.LAYER_STAMEN_TERRAIN,
			CFG.LAYER_VEXCEL,
		];
		const isDeep = ours.some(
			(name) => this.layers[name] && map.hasLayer(this.layers[name]));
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
					try { lyr.redraw(); } catch (_) {}
				}
			}
		}
		// Override the control's zoom-disable check once: every base
		// overzooms now, so none should ever be disabled by zoom.
		if (!ctrl._dwSelectablePatched &&
			typeof ctrl._checkDisabledLayers === "function") {
			ctrl._dwSelectablePatched = true;
			ctrl._checkDisabledLayers = function () {
				for (const inp of (this._layerControlInputs || [])) {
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
			try { ctrl._checkDisabledLayers(); } catch (_) {}
		}
	}

	// -- Layer restore ------------------------------------------------

	// Save which overlays are active to localStorage so they survive page
	// reloads. Restore is called once after all overlays are registered;
	// saving happens on every overlayadd/overlayremove event.
	_restoreOverlays(map, ctrl) {
		const overlayNames = new Set(
			ctrl._layers.filter(l => l.overlay).map(l => l.name)
		);
		const read = () => {
			try {
				const saved = JSON.parse(localStorage.getItem(CFG.OVERLAY_STATE_KEY) || "[]");
				return new Set(saved.filter(name => overlayNames.has(name) && this.layers[name]));
			} catch (_) { return new Set(); }
		};
		for (const name of read()) {
			const lyr = this.layers[name];
			try { if (!map.hasLayer(lyr)) map.addLayer(lyr); }
			catch (_) { console.warn("[CustomTiles] Could not restore overlay:", name); }
		}

		// Apply only this toggle. A reset (or a change in another tab) may
		// have replaced the saved choices while this page stayed open.
		const save = ({ name, layer, type }) => {
			if (!overlayNames.has(name) || this.layers[name] !== layer) return;
			const active = read();
			if (type === "overlayadd") active.add(name);
			else active.delete(name);
			try { localStorage.setItem(CFG.OVERLAY_STATE_KEY, JSON.stringify([...active])); } catch (_) {}
		};
		map.on("overlayadd overlayremove", save);
	}

	_restoreLayer(map) {
		const saved = this._readPageCookie(CFG.MAPTYPE_COOKIE);
		const target = saved ? this.layers[saved] : null;
		if (!target) return;
		const baseLayers = new Set(
			((this._ctrl && this._ctrl._layers) || [])
				.filter((entry) => !entry.overlay)
				.map((entry) => entry.layer),
		);

		// map.whenReady fires immediately if the map already loaded,
		// or once on the next `load` event otherwise — exact and
		// event-driven, vs. the prior 7.5-second poll budget that
		// silently gave up.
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
				"(?:^|;\\s*)" +
					name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
					"=([^;]*)",
			),
		);
		return m ? decodeURIComponent(m[1]) : null;
	}

	// -- Street View popup injection --------------------------------

	_hookSitePopup(map) {
		// A location popup can stay open while the user switches overlays.
		// Retire just the removed layer, including its pending replies.
		const open = new Map();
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
			const el = e.popup.getElement
				? e.popup.getElement()
				: e.popup._container;
			if (!el) return;
			const pod = el.querySelector(".popup-on-location");
			if (!pod) return;

			// Reused markup must not keep links or details for the previous
			// position, even when the new title can't be parsed.
			pod.querySelectorAll(".dw-popup-ident,.dw-sv-btn").forEach(n => n.remove());
			delete pod.dataset.dwLat;
			delete pod.dataset.dwLng;
			const titleEl = pod.querySelector("#waypoint-popup-title");
			if (!titleEl) return;
			if (titleEl.dataset.dwCopyHooked) {
				titleEl.classList.remove("dw-popup-coords", "dw-popup-coords--copied");
				for (const attr of ["title", "tabindex", "role", "aria-label"]) titleEl.removeAttribute(attr);
			}
			// Parse "lat, lng" robustly. A naive split(",") corrupts
			// silently under decimal-comma locales: "-27,47, 153,03"
			// splits into 4 parts and yields lat=-27, lng=47 — WRONG
			// coordinates, not a caught NaN. Require EXACTLY two
			// dot-decimal numbers and sane lat/lng ranges; bail
			// otherwise (the site renders dot-decimals, so a 4-part
			// split means we misread and must not act on it).
			const txt = (titleEl.textContent || "").trim();
			const cm = txt.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
			if (!cm) return;
			const lat = parseFloat(cm[1]);
			const lng = parseFloat(cm[2]);
			if (isNaN(lat) || isNaN(lng) ||
				lat < -90 || lat > 90 || lng < -180 || lng > 180) return;

			const sections = new Map();
			open.set(e.popup, sections);
			pod.dataset.dwLat = lat.toFixed(6);
			pod.dataset.dwLng = lng.toFixed(6);
			this._injectIdentifyIntoPopup(map, lat, lng, pod, sections);

			// Give the coordinate title a class we can style, and make it
			// click-to-copy so "lat,lng" lands on the clipboard instantly.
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
					}).catch(() => {});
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

			// "Google Maps" button — opens a dropped pin at the
			// coordinates. (Was a direct Street View panorama deep-link
			// `@lat,lng,3a,…!1e1`, but that load is glitchy/unreliable;
			// landing on the Maps pin is solid and Street View is one
			// click away from there via the pegman.) Pin marker icon.
			const btn = document.createElement("button");
			btn.className = "dw-sv-btn";
			btn.type = "button";
			btn.setAttribute("aria-label", "Open current coordinates in Google Maps");
			btn.innerHTML =
				'<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
				'<path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/>' +
				"</svg>" +
				"<span>Google Maps</span>";
			btn.addEventListener("click", () => {
				const curLat = Number(pod.dataset.dwLat);
				const curLng = Number(pod.dataset.dwLng);
				if (!isFinite(curLat) || !isFinite(curLng)) return;
				const url = "https://www.google.com/maps?q=" +
					curLat.toFixed(6) + "," + curLng.toFixed(6);
				window.open(url, "_blank", "noopener,noreferrer");
			});
			pod.appendChild(btn);

			// "AllTrails" button — opens AllTrails' own Explore page on the
			// area around this spot. A plain link; nothing is read from AllTrails.
			const at = document.createElement("button");
			at.className = "dw-sv-btn dw-at-btn";
			at.type = "button";
			at.setAttribute("aria-label", "Find trails around here on AllTrails");
			at.innerHTML =
				'<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
				'<path d="M9.5 4 2 20h5l2.5-5.5L12 20h10L14.5 6l-2.4 4.6z"/></svg>' +
				"<span>AllTrails</span>";
			at.addEventListener("click", () => {
				const curLat = Number(pod.dataset.dwLat);
				const curLng = Number(pod.dataset.dwLng);
				if (!isFinite(curLat) || !isFinite(curLng)) return;
				// Search the map view when it is a sensible size (2–60 km
				// across); otherwise about 10 km around the spot.
				const b = map.getBounds();
				const acrossKm = b.getNorthWest().distanceTo(b.getNorthEast()) / 1000;
				const view = acrossKm >= 2 && acrossKm <= 60 && b.contains([curLat, curLng])
					? { north: b.getNorth(), south: b.getSouth(), west: b.getWest(), east: b.getEast() }
					: allTrailsViewAround(curLat, curLng, 10);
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
		const noHover = L.Browser.mobile ||
			(window.matchMedia && window.matchMedia("(hover: none)").matches);
		const active = (layer, minZoom = 0) => {
			if (!layer || !map.hasLayer(layer) || map.getZoom() < minZoom) return false;
			if (!sections.has(layer)) sections.set(layer, []);
			return true;
		};
		const isCurrent = layer => pod.isConnected && sections.has(layer);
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

		// CADASTRE — always (desktop + touch), across every Australian
		// jurisdiction. The hover tooltip is disabled, so this popup is the
		// sole surface; sales auto-load + embed inline where a street
		// address resolves (no separate "Sales ↗" click).
		const cad = this.layers[CFG.LAYER_CADASTRE];
		if (active(cad, CFG.CADASTRE_MIN_ZOOM)) {
			_ensureSalesHook(map);
			let cadSec = null, salesStarted = false;
			// fetchCadastreParcel routes to the jurisdiction under the click
			// and may call back twice — parcel attrs first, then again with
			// an addressInfo once its (often separate) address query lands.
			fetchCadastreParcel(map, latlng, (res) => {
				if (!isCurrent(cad) || !res || !res.attrs) return;
				// omitSalesLink=true — we embed sales below instead.
				const html = _formatCadastreTooltip(res.attrs, res.addressInfo || null, true);
				if (!cadSec) cadSec = section(cad, "dw-popup-ident-cad", html);
				else setSection(cadSec, html);
				const info = res.addressInfo;
				if (!salesStarted && info && isFinite(info.lat) && isFinite(info.lon) &&
					info.streetName && info.streetNumber) {
					salesStarted = true;
					const salesSec = section(cad, "dw-popup-ident-sales",
						`<div class="dw-sales-pop"><div class="dw-sales-loading">Loading sales…</div></div>`);
					fetchOthSales(info, (result) => {
						if (!isCurrent(cad)) return;
						setSection(salesSec, _renderSalesContent(result));
					});
				}
			});
		}

		// SCC APPLICATIONS — property history for ANY parcel (with or
		// without visible markers) whenever the overlay is on. LatLng →
		// Development.i property lookup → every application ever lodged
		// on that land number, each deep-linking into Development.i.
		const scc = this.layers[CFG.LAYER_SCC_APPS];
		if (active(scc, 12)) {
			fetchSccPropertyHistory(lat, lng, (res) => {
				if (!isCurrent(scc) || !res) return;
				const html = _renderSccPropertyHistory(res);
				if (html) section(scc, "dw-popup-ident-scc", html);
			});
		}

		// QPWS — touch only; on desktop QPWS keeps its hover tooltip.
		const qpws = this.layers[CFG.LAYER_QPWS];
		if (noHover && active(qpws, CFG.QLD_QPWS_HOVER_MIN_ZOOM)) {
			arcgisIdentify(map, latlng, {
				baseUrl: CFG.QLD_QPWS_SERVICE,
				layers:  "all:10",
				tolerance: 5,
			}, (err, feat) => {
				if (!isCurrent(qpws)) return;
				if (err || !feat) return;
				const html = qpwsEstateHtml(feat.attributes || {});
				if (html) section(qpws, "dw-popup-ident-qpws", html);
			});
		}

		// MINING and LAND — everything these overlays hold at this point.
		// The hover tooltip shows one feature and needs a mouse; this lists
		// them all (a goldfield has leases, workings and shafts stacked) and
		// is the only way to read them on a phone.
		for (const src of [...miningIdentifySources(), ...landIdentifySources(), surveyIdentifySource(),
			tracksIdentifySource(), ...fireIdentifySources(new Date().getFullYear()), postcodeIdentifySource(), suburbIdentifySource(), ...geologyIdentifySources(), ...extraIdentifySources()]) {
			const lyr = this.layers[src.layerName];
			if (!active(lyr, src.minZoom)) continue;
			arcgisIdentify(map, latlng, {
				baseUrl: src.baseUrl, layers: src.layers, layerDefs: src.layerDefs, unformatted: src.unformatted,
				tolerance: noHover ? src.tolerance * 2 : src.tolerance,
			}, (err, _feat, raw) => {
				if (err || !isCurrent(lyr)) return;
				const html = _miningSectionHtml(src, (raw && raw.results) || []);
				if (html) section(lyr, "dw-popup-ident-mining", html);
			});
		}

		// NATURAL RADIATION — the dose rate at the point (a WMS, not ArcGIS).
		const ga = this.layers[CFG.LAYER_GA_RADIATION];
		if (active(ga)) {
			gaDoseIdentify(map, latlng, (html) => { if (html) section(ga, "dw-popup-ident-mining", html); });
		}

		// HISTORIC MAP SHEETS — in the right-click / long-press location popup
		// (a plain left-click just drops a waypoint, and a hover panel got in
		// the way of panning). Lists the scanned sheets covering this point,
		// each with a scan link and an "Overlay ▦" action that warps it.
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
		// Guard the parse: a corrupt dw_collapsed_groups value would
		// otherwise throw here and abort the whole layer-panel
		// injection (custom groups + archive UI), leaving the user
		// with the bare Leaflet control.
		const readGroups = () => {
			try {
				const saved = JSON.parse(GM_getValue("dw_collapsed_groups", "[]"));
				return new Set(Array.isArray(saved) ? saved : []);
			} catch (_) { return new Set(); }
		};
		let collapsedGroups = readGroups();

		// Render one set of groups (base or overlay) into its section.
		const injectSection = (sectionEl, groups) => {
			if (!sectionEl) return;
			const labelMap = new Map();
			for (const lbl of sectionEl.querySelectorAll(":scope > label")) {
				const span = lbl.querySelector("span");
				if (!span) continue;
				const name = span.textContent.trim();
				lbl.dataset.dwName = name;
				labelMap.set(name, lbl);
			}
			for (const group of groups) {
				const labels = group.names
					.map((n) => labelMap.get(n))
					.filter(Boolean);
				if (!labels.length) continue;
				const grpDiv = document.createElement("div");
				grpDiv.className = "dw-layer-group";
				if (collapsedGroups.has(group.header))
					grpDiv.classList.add("dw-layer-group--closed");
				const hdr = document.createElement("div");
				hdr.className = "dw-layer-group-header";
				hdr.textContent = group.header;
				// a11y: it's a div used as a toggle button — make it
				// keyboard-focusable + operable and announce its state.
				hdr.setAttribute("role", "button");
				hdr.setAttribute("tabindex", "0");
				hdr.setAttribute("aria-expanded",
					String(!collapsedGroups.has(group.header)));
				const toggleGroup = () => {
					const nowClosed = grpDiv.classList.toggle("dw-layer-group--closed");
					hdr.setAttribute("aria-expanded", String(!nowClosed));
					collapsedGroups = readGroups();
					if (nowClosed) collapsedGroups.add(group.header);
					else collapsedGroups.delete(group.header);
					// Guard the persist: GM_setValue can throw on quota.
					try {
						GM_setValue("dw_collapsed_groups",
							JSON.stringify([...collapsedGroups]));
					} catch (_) {}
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
				DW_LAYER_GROUPS,
			);
			injectSection(
				container.querySelector(".leaflet-control-layers-overlays"),
				DW_OVERLAY_GROUPS,
			);
		};
		const origUpdate = ctrl._update.bind(ctrl);
		ctrl._update = function () {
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
				// If the adapter reports a resolved-but-empty state, say so
				// instead of spinning "Loading\u2026" forever (e.g. no Vexcel
				// imagery at this point, or the account is quota-capped).
				const state = adapter.getState ? adapter.getState() : "loading";
				if (state === "loading") return "Loading\u2026";
				return adapter.canRetry?.() ? "Dates unavailable" : "No imagery here";
			}
			const s = lab ? String(lab) : "?";
			const trimmed =
				s.length > 10 && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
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
				count,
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
			// A replacement catalogue may put another image at the pending index.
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
			},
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
			".dw-layer-group:not(.dw-layer-group--closed) > .dw-layer-group-header::before { content: '\u25be  '; }",
			".dw-layer-group--closed > .dw-layer-group-header::before { content: '\u25b8  '; }",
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
			".dw-histmap-handle::after { content: \"\"; position: absolute; inset: -8px; border-radius: 50%; }",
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
			".dw-poi-opts select:hover, .dw-poi-opts button:hover:not(:disabled):not([aria-disabled=\"true\"]), .dw-poi-ft button:hover:not(:disabled) { background: #e6e6e6; border-color: #adadad; }",
			".dw-poi-opts button:disabled, .dw-poi-opts button[aria-disabled=\"true\"] { opacity: .55; cursor: default; }",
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
			".dw-sales-pop .dw-sales-source:hover { text-decoration: underline; }",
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
}
