// Offline: real Leaflet events and the GeoJSON sent to the planner's 3D renderer.
// LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-live-shapes.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const { outputFiles: [bundle] } = await build({
	stdin: {
		contents: `export { Mode3DController } from "./runtime/mode-3d.js";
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
		ctrl._active = true;
		ctrl._mbMap = {
			getStyle: () => ({}), isStyleLoaded: () => true, on() {},
			getLayer: id => layers.has(id), addLayer: layer => layers.add(layer.id),
			removeLayer: id => layers.delete(id),
			getSource: id => sources.get(id), removeSource: id => sources.delete(id),
			addSource: (id, { data }) => sources.set(id, { data, setData(d) { this.data = d; } }),
		};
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
		window.stopOverlays = () => { flights.remove(); group.remove(); };
		answer(153);
	});
	const points = () => page.evaluate(() => shapes("point-dwFlightsPane"));
	await page.clock.runFor(100);
	const initial = await points();
	const lines = await page.evaluate(() => shapes("line-dwTestPane").map(f => f.geometry));
	await page.clock.runFor(10000);
	await page.evaluate(() => answer(153.01));
	await page.clock.runFor(100);
	const moved = await points();
	await page.clock.runFor(10000);
	await page.evaluate(() => answer(null));
	await page.clock.runFor(100);
	const stale = await points();
	const faded = await page.locator(".dw-flight-icon").evaluate(el => el.style.opacity);
	await page.evaluate(() => stopOverlays());
	await page.clock.runFor(100);
	assert.deepEqual(errors, []);
	assert.equal(faded, "0.5");
	assert.deepEqual({ first: initial.length, moved: moved.map(f => f.geometry.coordinates[0]),
		stale: stale[0]?.properties.name.includes("Not updated"), removed: (await points()).length,
		lines: lines.map(l => l.coordinates.length) },
		{ first: 1, moved: [153.01], stale: true, removed: 0, lines: [2, 2] });
	console.log("Leaflet → 3D: one feature per marker, separate paths, same-ID flight move, stale status and removal passed");
} finally { await browser.close(); }
