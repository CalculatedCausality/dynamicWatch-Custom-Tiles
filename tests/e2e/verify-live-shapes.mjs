// Offline: real Leaflet events and the GeoJSON sent to the planner's 3D renderer.
// LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-live-shapes.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const { outputFiles: [bundle] } = await build({
	stdin: {
		contents: `export { Mode3DController } from "./runtime/mode-3d.js";
			export { IntvlGlobalTilesLayerProvider } from "./providers/intvl-global.js";
			export { ToiletsLayerProvider } from "./providers/toilets.js";
			export { FlightsLayerProvider } from "./providers/live-data.js";`,
		resolveDir: new URL("../../src/", import.meta.url).pathname,
	},
	bundle: true, globalName: "probe", write: false,
});
const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	const errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.route("**/*", r => r.abort());
	await page.setContent("<div id=map style='height:400px'></div>");
	await page.addStyleTag({ path: join(process.env.LEAFLET_DIR, "leaflet.css") });
	await page.addScriptTag({ path: join(process.env.LEAFLET_DIR, "leaflet.js") });
	await page.addScriptTag({ content: bundle.text });
	await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
	await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
	await page.evaluate(() => {
		const requests = [];
		window.GM_xmlhttpRequest = req => { requests.push(req); return { abort() {} }; };
		window.answer = x => requests.shift().onload({ status: x == null ? 429 : 200,
			responseText: JSON.stringify({ states: [["abc", "ABC", "", null, null, x, -27]] }) });
		const map = L.map("map").setView([-27, 153], 10);
		const sources = new Map(), layers = new Set();
		const ctrl = new probe.Mode3DController({});
		window.hit = () => {
			const el = document.querySelector(".dw-flight-icon"), r = el.getBoundingClientRect();
			return el.contains(document.elementFromPoint(r.x + 10, r.y + 10));
		};
		window.hideFlat = () => ctrl._hideHiddenable(map);
		window.showFlat = () => ctrl._unmount(map);
		const handlers = new Map(), canvas = { style: {} };
		window.tip = null;
		const gl = { Popup: class {
			setLngLat() { return this; }
			setHTML(html) { window.tip = html; return this; }
			addTo() {}
			remove() { window.tip = null; }
		} };
		ctrl._active = true;
		ctrl._mbMap = {
			getStyle: () => ({}), isStyleLoaded: () => true,
			on(type, fn) { handlers.set(type, fn); },
			queryRenderedFeatures: (_, { layers }) => layers.flatMap(id =>
				(sources.get(id)?.data.features || []).map(f => ({ ...f, layer: { id } }))),
			getCanvas: () => canvas,
			project: ([lng, lat]) => map.latLngToContainerPoint([lat, lng]),
			getLayer: id => layers.has(id), addLayer: layer => layers.add(layer.id),
			removeLayer: id => layers.delete(id),
			getSource: id => sources.get(id), removeSource: id => sources.delete(id),
			addSource: (id, { data }) => sources.set(id, { data, setData(d) { this.data = d; } }),
		};
		ctrl._wireHoverPopups(gl, ctrl._mbMap);
		ctrl._renderRoute = () => {};
		ctrl._fullResync = () => { throw new Error("live changes reloaded the basemap"); };
		ctrl._wireBasemapTracker(map);
		const group = L.layerGroup().addTo(map);
		const line = L.polyline([[[-27, 153], [-27, 153.01]], [[-27, 153.1], [-27, 153.11]]],
			{ pane: "dwTestPane" });
		map.createPane("dwTestPane");
		line.addTo(group);
		const flights = new probe.FlightsLayerProvider().create().addTo(map);
		window.shapes = id => sources.get(`dw-shapes-${id}`)?.data.features || [];
		window.hoverAircraft = () => {
			const features = shapes("point-dwFlightsPane");
			const point = ctrl._mbMap.project(features[0].geometry.coordinates);
			handlers.get("mousemove")({ point });
		};
		window.stopOverlays = () => { flights.remove(); group.remove(); };
		window.addToilets = () => {
			map.setZoom(11, { animate: false });
			window.toilets = new probe.ToiletsLayerProvider().create().addTo(map);
			const features = ["Currently closed", "OPEN: 24 hours"].map((openinghours, i) => ({
				attributes: { objectid: i, facilityid: 4546 + i, name: "WC & <test>", openinghours, accessible: true },
				geometry: { x: 153 + i * 0.01, y: -27 },
			}));
			requests.shift().onload({ status: 200, responseText: JSON.stringify({ features }) });
		};
		window.checkToilets = () => {
			const features = shapes("point-dwToiletPane");
			let clicked, routeClicks = 0;
			window.open = url => { clicked = url; };
			const target = document.createElement("div");
			map.getContainer().appendChild(target);
			map.on("click", () => routeClicks++);
			const point = ctrl._mbMap.project(features[0].geometry.coordinates);
			target.addEventListener("click", originalEvent => handlers.get("click")({ point, originalEvent }));
			target.click();
			handlers.get("mousemove")({ point });
			const listingClicks = routeClicks;
			map.getContainer().click();
			target.remove();
			return { clicked, listingClicks, routeClicks, tip, colors: features.map(f => f.properties.color) };
		};
		answer(153);
	});
	const points = () => page.evaluate(() => shapes("point-dwFlightsPane"));
	await page.clock.runFor(100);
	const initial = await points();
	// The 3D tracker hid the custom pane as soon as the marker was added.
	assert.equal(await page.evaluate(() => hit()), false, "invisible 2D aircraft must not intercept 3D hover");
	await page.evaluate(() => showFlat());
	assert.ok(await page.evaluate(() => hit()), "returning to 2D restores hover");
	await page.evaluate(() => hideFlat());
	assert.equal(await page.evaluate(() => hit()), false, "re-entering 3D hides the original marker");
	const lines = await page.evaluate(() => shapes("line-dwTestPane").map(f => f.geometry));
	await page.evaluate(() => hoverAircraft());
	assert.equal(await page.evaluate(() => tip), "ABC");
	await page.clock.runFor(10000);
	await page.evaluate(() => answer(153.01));
	await page.clock.runFor(100);
	const moved = await points();
	assert.equal(await page.evaluate(() => tip), null, "no popup at the old aircraft position");
	await page.evaluate(() => hoverAircraft());
	await page.clock.runFor(10000);
	await page.evaluate(() => answer(null));
	await page.clock.runFor(100);
	const stale = await points();
	assert.match(await page.evaluate(() => tip), /Not updated since/, "stationary hover follows a failed poll");
	const faded = await page.locator(".dw-flight-icon").evaluate(el => el.style.opacity);
	await page.evaluate(() => stopOverlays());
	await page.clock.runFor(100);
	assert.equal(await page.evaluate(() => tip), null, "removing the layer closes its popup");
	await page.evaluate(() => addToilets());
	await page.clock.runFor(100);
	const wc = await page.evaluate(() => checkToilets());
	assert.deepEqual(wc.colors, ["#9ca3af", "#0369a1"]);
	assert.equal(wc.clicked, "https://toiletmap.gov.au/facility/4546");
	assert.equal(wc.listingClicks, 0, "opening a listing must not place a route point");
	assert.equal(wc.routeClicks, 1, "an ordinary map click still reaches the planner");
	assert.match(wc.tip, /WC &amp; &lt;test&gt;.*Currently closed.*accessible/);
	await page.evaluate(() => toilets.remove());
	await page.clock.runFor(100);
	assert.equal(await page.evaluate(() => tip), null);
	assert.deepEqual(errors, []);
	assert.equal(faded, "0.5");
	assert.deepEqual({ first: initial.length, moved: moved.map(f => f.geometry.coordinates[0]),
		stale: stale[0]?.properties.name.includes("Not updated"), removed: (await points()).length,
		lines: lines.map(l => l.coordinates.length) },
		{ first: 1, moved: [153.01], stale: true, removed: 0, lines: [2, 2] });
	console.log("Leaflet → 3D: one feature per marker, separate paths, flight move, stale status, removal and toilet details passed");
	if (process.env.MAPLIBRE_GL_JS) {
		// Local MapLibre GL JS and two synthetic territories, no remote style,
		// terrain or tiles. Inspect the composited colours over a white base.
		const view = await browser.newPage({ viewport: { width: 540, height: 360 } });
		await view.route("**/*", r => r.abort());
		await view.setContent("<style>body{margin:0}#scene{height:360px}</style><div id=scene></div>");
		await view.addScriptTag({ path: join(process.env.LEAFLET_DIR, "leaflet.js") });
		await view.addScriptTag({ path: process.env.MAPLIBRE_GL_JS });
		await view.addScriptTag({ content: bundle.text });
		await view.evaluate(async () => {
			const layer = new probe.IntvlGlobalTilesLayerProvider().create();
			const style = layer._dwMb3DStyle;
			const features = ["a", "b"].map((userHash, i) => {
				const x = i ? 0.02 : -0.32;
				return { type: "Feature", properties: { userHash, colour: "#ff0000" },
					geometry: { type: "Polygon", coordinates: [[[x,-0.2],[x+0.3,-0.2],[x+0.3,0.2],[x,0.2],[x,-0.2]]] } };
			});
			style.sources.src = { type: "geojson", data: { type: "FeatureCollection", features } };
			delete style.layers[0]["source-layer"];
			delete style.layers[0].paint["fill-emissive-strength"]; // Mapbox lighting only
			const mb = new maplibregl.Map({ container: "scene", center: [0, 0], zoom: 9, pitch: 45,
				canvasContextAttributes: { preserveDrawingBuffer: true }, attributionControl: false, style: { version: 8, sources: {},
					transition: { duration: 0 }, layers: [{ id: "bg", type: "background", paint: { "background-color": "#fff" } }] } });
			await mb.once("load");
			const ctrl = new probe.Mode3DController({});
			ctrl._mbMap = mb;
			ctrl._extractOverlayLayers = () => [];
			ctrl._hideHiddenable = ctrl._syncTerrain = () => {};
			ctrl._syncOverlays({ eachLayer: fn => fn(layer) }, mb);
			await mb.once("idle");
			const source = mb.getSource("dw-cust-0-src");
			window.changePin = async key => {
				layer._pin(key);
				await mb.once("idle");
				if (source !== mb.getSource("dw-cust-0-src")) throw new Error("Source replaced");
				const canvas = document.createElement("canvas");
				canvas.width = 540; canvas.height = 360;
				const ctx = canvas.getContext("2d");
				ctx.drawImage(mb.getCanvas(), 0, 0);
				return [160, 380].map(x => ctx.getImageData(x, 180, 1, 1).data[1]);
			};
		});
		for (const key of ["a", "b", ""]) {
			const [left, right] = await view.evaluate(k => changePin(k), key);
			if (process.env.SHOTS) await view.screenshot({ path: join(process.env.SHOTS, `pin-${key || "clear"}.png`) });
			if (key) assert.ok((key === "a" ? right - left : left - right) > 100, `pin ${key}: ${left},${right}`);
			else assert.ok(Math.abs(left - right) <= 1 && left > 50 && left < 180, `clear: ${left},${right}`);
		}
		console.log("MapLibre GL: both INTVL pins and clearing checked on the tilted map");
	}
} finally { await browser.close(); }
