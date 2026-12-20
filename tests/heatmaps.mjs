import assert from "node:assert/strict";
import { test } from "node:test";
import { GarminHeatmapLayerProvider } from "../src/providers/heatmaps.js";
import { dwUnregisterMbLayer } from "../src/bridge/mapbox-tile-bridge.js";

test("Garmin retries temporary failures and finishes cached misses after Leaflet registers the tile", async t => {
	const requests = [];
	globalThis.L = { GridLayer: { extend: proto => function () {
		return Object.assign({ on() {} }, proto);
	} } };
	globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
	globalThis.GM_xmlhttpRequest = req => { requests.push(req); };
	const grid = new GarminHeatmapLayerProvider().create();
	t.after(() => {
		dwUnregisterMbLayer(grid);
		delete globalThis.L;
		delete globalThis.document;
		delete globalThis.GM_xmlhttpRequest;
	});
	const load = () => new Promise(resolve => {
		let registered = false;
		grid.createTile({ z: 8, x: 122, y: 136 }, err => resolve({ err, registered }));
		registered = true;
	});
	const first = load();
	const [timeout, busy, ...missing] = requests.splice(0);
	timeout.ontimeout();
	busy.onload({ status: 503 });
	for (const req of missing) req.onload({ status: 404 });
	assert.ok((await first).err);
	const second = load();
	assert.deepEqual(requests.map(r => r.url), [timeout.url, busy.url]);
	for (const req of requests.splice(0)) req.onload({ status: 404 });
	assert.ok((await second).err);
	const cached = await load();
	assert.equal(requests.length, 0);
	assert.ok(cached.registered && cached.err);
});
