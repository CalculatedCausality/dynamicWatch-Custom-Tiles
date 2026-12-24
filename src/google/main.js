import leafletCss from "leaflet/dist/leaflet.css";
import googleCss from "./google.css";
import { CustomTilesApp } from "../app/custom-tiles-app.js";
import { CFG } from "../config.js";
import { isWazeTokenFrame, startWazeTokenBroker } from "../providers/waze-token.js";
import { followGoogle } from "./follow.js";
import { createLayerMenu } from "./layer-menu.js";
import { watchContextMenu } from "./context-menu.js";

const BASE_KEY = "dw_google_base", OPACITY_KEY = "dw_google_opacity";
const saved = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

// The dynamic.watch layers, unchanged, on a map that follows Google's camera.
class GoogleMapsApp extends CustomTilesApp {
	constructor(map) {
		super();
		const ctrl = L.control.layers({}, {}).addTo(map);
		this.boot(); // styles and sign-in tokens; there is no planner to patch
		this._injectLayers(ctrl, map);
		map.on("dw:basechosen", ({ name }) => save(BASE_KEY, name));
	}
	_patchControlLayers() {}
	// Google owns the zoom. Every layer already stretches past its deepest tile.
	_syncZoomLevel() {}
	// dynamic.watch remembers its base in a cookie; keep out of Google's.
	_readPageCookie() { return saved(BASE_KEY, "") || null; }
}

function findScene() {
	for (const canvas of document.querySelectorAll('[role="application"] canvas, #scene canvas')) {
		if (canvas.closest(".dw-google")) continue;
		const scene = canvas.closest('[role="application"], #scene'), rect = canvas.getBoundingClientRect();
		if (scene.clientWidth >= 200 && scene.clientHeight >= 150 &&
			rect.width >= scene.clientWidth / 2 && rect.height >= scene.clientHeight / 2) return scene;
	}
	return null;
}

function mount(scene) {
	const follow = followGoogle(scene), { map } = follow;
	let app = null, opacity = Number(saved(OPACITY_KEY, 100)) || 100;
	const attribution = L.control.attribution({ prefix: false }).addTo(map);

	const applyOpacity = () => {
		if (!app) return;
		for (const { layer, overlay } of app._ctrl._layers)
			if (!overlay && map.hasLayer(layer)) layer.setOpacity?.(opacity / 100);
	};
	// Build on first use. A page visit with no layers chosen sends nothing.
	const layers = () => {
		if (!app) {
			app = new GoogleMapsApp(map);
			map.on("layeradd", applyOpacity);
			map.on("layeradd layerremove", () => menu.update());
			applyOpacity();
		}
		return { ctrl: app._ctrl, map };
	};
	const menu = createLayerMenu({
		layers, getOpacity: () => opacity,
		setOpacity(value) { opacity = value; save(OPACITY_KEY, value); applyOpacity(); },
	});
	const contextMenu = watchContextMenu(map, () => app);
	const wanted = saved(BASE_KEY, "") || saved(CFG.OVERLAY_STATE_KEY, "[]") !== "[]";

	return {
		scene, container: follow.container,
		tick() {
			follow.tick();
			if (!map._loaded) return; // Street View or a tilted scene at the start
			if (!app && wanted) layers();
			menu.tick();
			contextMenu.tick();
		},
		destroy() {
			menu.destroy();
			contextMenu.destroy();
			// First, or taking the layers off would count as the user's choice.
			app?._ctrl.remove();
			attribution.remove();
			follow.destroy();
		},
	};
}

export function start() {
	if (isWazeTokenFrame()) { startWazeTokenBroker(); return; }
	if (window.top !== window.self) return;
	let active = null;
	const tick = () => {
		if (!document.body) return;
		const scene = location.pathname.startsWith("/maps") ? findScene() : null;
		if (active && (active.scene !== scene || !active.container.isConnected)) {
			active.destroy();
			active = null;
		}
		if (scene && !active) {
			if (!document.getElementById("dw-google-styles")) {
				const style = document.createElement("style");
				style.id = "dw-google-styles";
				style.textContent = leafletCss + googleCss;
				document.head.append(style);
			}
			active = mount(scene);
		}
		active?.tick();
	};
	tick();
	setInterval(tick, 150);
}
