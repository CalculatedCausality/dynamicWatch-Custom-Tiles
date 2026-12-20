// Run directly against source modules: no userscript bundle or live network needed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { makeArcgisQueryLayer, qpwsEstateHtml } from "../src/providers/qld-environment.js";
import { makeVectorTileLayer } from "../src/layers/vector-tile-layer.js";
import { OldRailwaysLayerProvider } from "../src/providers/old-railways.js";
import { ToiletsLayerProvider } from "../src/providers/toilets.js";

test("QPWS identify aliases and raw fields give the same safe park details", () => {
	const expected = "<b>Dularcha National Park</b><br>NP";
	assert.equal(qpwsEstateHtml({ "Estate name": "Dularcha National Park", "Estate type": "NP" }), expected);
	assert.equal(qpwsEstateHtml({ estatename: "Dularcha National Park", esttype: "NP" }), expected);
	assert.equal(qpwsEstateHtml({ PARK_NAME: "A & B", FEAT_TYPE: "<park>" }), "<b>A &amp; B</b><br>&lt;park&gt;");
	assert.equal(qpwsEstateHtml({}), "");
});

class Group {
	constructor() { this.layers = []; }
	addTo() { return this; }
	addLayer(layer) { this.layers.push(layer); return this; }
	removeLayer(layer) { this.layers.splice(this.layers.indexOf(layer), 1); }
	clearLayers() { this.layers.length = 0; }
	remove() { this.clearLayers(); }
}

globalThis.L = {
	Layer: { extend: (methods) => class {
		constructor() { Object.assign(this, methods); this.initialize?.(); }
	} },
	layerGroup: () => new Group(),
	divIcon: options => options,
	marker: latlng => ({
		latlng, bindTooltip() { return this; }, bindPopup() { return this; },
		addTo(group) { group.addLayer(this); },
	}),
	geoJSON: (data) => ({ data, addTo(group) { group.addLayer(this); } }),
};

function bounds(west, south, east, north) {
	return {
		pad() { return this; },
		getWest: () => west, getSouth: () => south,
		getEast: () => east, getNorth: () => north,
	};
}

function mapAt(zoom, view) {
	return {
		zoom, view,
		getZoom() { return this.zoom; },
		getBounds() { return this.view; },
		getPane() { return {}; },
		on() {}, off() {},
	};
}

function add(layer, map) {
	layer._map = map; // Leaflet sets this before onAdd.
	layer.onAdd(map);
	return layer._group;
}

const featureCollection = { type: "FeatureCollection", features: [] };
const a = bounds(-170, 10, -100, 60); // z2 tile 0/1
const b = bounds(-80, 10, -10, 60);   // z2 tile 1/1
const tooWide = bounds(-170, 10, -10, 60); // two z2 tiles

function toilets() {
	const requests = [];
	globalThis.GM_xmlhttpRequest = req => {
		const handle = {
			query: new URL(req.url).searchParams,
			abort() { this.cancelled = true; },
			reply(ids, more = false) {
				const features = ids.map(objectid => ({ attributes: { objectid }, geometry: { x: 151, y: -34 } }));
				req.onload({ status: 200, responseText: JSON.stringify({ features, exceededTransferLimit: more }) });
			},
		};
		requests.push(handle);
		return handle;
	};
	const map = mapAt(11, bounds(150, -35, 152, -33));
	const layer = new ToiletsLayerProvider().create();
	return { requests, map, layer, group: add(layer, map) };
}

test("Public Toilets follows transfer limits even across sparse pages and keeps one pin per record", () => {
	const { requests, layer, group } = toilets();
	requests[0].reply([1, 2], true);
	assert.equal(requests.length, 2);
	requests[1].reply([], true);
	requests[2].reply([2, 3]);
	assert.deepEqual(requests.map(r => r.query.get("resultOffset")), ["0", "2000", "4000"]);
	assert.ok(requests.every(r => r.query.get("orderByFields") === "objectid"));
	assert.deepEqual([...layer._seen.keys()], [1, 2, 3]);
	assert.equal(group.layers.length, 3);
});

test("Public Toilets cancels paging on pan, zoom out or removal and ignores late replies", () => {
	const { requests, layer, map, group } = toilets();
	requests[0].reply([1], true);
	map.view = bounds(144, -39, 146, -37);
	layer._update();
	assert.ok(requests[1].cancelled);
	requests[1].reply([2], true);
	assert.equal(requests.length, 3);
	assert.equal(requests[2].query.get("resultOffset"), "0");
	requests[2].reply([3], true);
	map.zoom = 10;
	layer._update();
	assert.ok(requests[3].cancelled);
	requests[3].reply([4], true);
	assert.equal(group.layers.length, 0);
	map.zoom = 11;
	layer._update();
	requests[4].reply([1], true);
	assert.equal(group.layers.length, 1);
	layer.onRemove(map);
	assert.ok(requests[5].cancelled);
	requests[5].reply([5], true);
	assert.equal(requests.length, 6);
	assert.equal(group.layers.length, 0);
});

test("ArcGIS retries a failed bbox and a transform failure, then caches success", () => {
	const requests = [];
	const map = mapAt(8, a);
	const layer = makeArcgisQueryLayer({
		pane: "parks", minZoom: 8, label: "parks", queryUrl: "/query",
		where: "1=1", outFields: "*", transform(raw) {
			if (raw.bad) throw new Error("bad transform");
			return raw;
		},
	}, (url, opts, cb) => requests.push({ url, cb }));
	const group = add(layer, map);
	assert.equal(requests.length, 1);
	requests[0].cb(new Error("network"));
	layer._fetch();
	assert.equal(requests.length, 2);
	assert.equal(requests[1].url, requests[0].url);
	requests[1].cb(null, { error: { message: "service unavailable" } });
	layer._fetch();
	assert.equal(requests.length, 3);
	requests[2].cb(null, { bad: true });
	layer._fetch();
	assert.equal(requests.length, 4);
	requests[3].cb(null, featureCollection);
	assert.equal(group.layers.length, 1);
	layer._fetch();
	assert.equal(requests.length, 4);
});

test("ArcGIS zooming below minimum immediately invalidates an in-flight response", () => {
	const requests = [];
	const map = mapAt(8, a);
	const layer = makeArcgisQueryLayer({
		pane: "parks", minZoom: 8, label: "parks", queryUrl: "/query",
		where: "1=1", outFields: "*",
	}, (_url, _opts, cb) => requests.push(cb));
	const group = add(layer, map);
	map.zoom = 7;
	layer._onViewChange();
	requests[0](null, featureCollection);
	assert.equal(group.layers.length, 0);
	map.zoom = 8;
	layer._fetch();
	assert.equal(requests.length, 2);
	requests[1](null, featureCollection);
	assert.equal(group.layers.length, 1);
});

function vectorLayer(maxTiles = 1) {
	return makeVectorTileLayer({
		pane: "vectors", minZoom: 2, maxTiles, label: "vectors",
		tileUrl: (z, x, y) => `${z}/${x}/${y}`,
		toElements: () => [],
		render: (group, elements) => group.addLayer(elements.map((el) => el._id)),
	});
}

test("panning keeps overlapping vector requests and only paints the latest view", () => {
	const requests = [];
	globalThis.GM_xmlhttpRequest = req => {
		const handle = { req, abort() { this.cancelled = true; } };
		requests.push(handle);
		return handle;
	};
	const map = mapAt(2, tooWide);
	const layer = vectorLayer(2);
	const group = add(layer, map);
	map.view = bounds(-80, 10, 80, 60);
	layer._fetch();
	assert.deepEqual(requests.map(h => h.req.url), ["2/0/1", "2/1/1", "2/2/1"]);
	assert.ok(requests[0].cancelled);
	assert.ok(!requests[1].cancelled);
	const success = { status: 200, response: new ArrayBuffer(0) };
	requests[2].req.onload(success);
	requests[0].req.onload(success);
	assert.deepEqual(group.layers, []);
	requests[1].req.onload(success);
	assert.deepEqual(group.layers, [[]]);
	assert.deepEqual([...layer._tileEls.keys()].sort(), ["2/1/1", "2/2/1"]);
});

test("loading new vector tiles never evicts older cached tiles still in view", () => {
	const requests = [];
	globalThis.GM_xmlhttpRequest = (req) => { requests.push(req); return { abort() {} }; };
	const map = mapAt(2, a);
	const layer = vectorLayer(2);
	layer._cacheTile("2/0/1", [{ type: "node", _id: "A" }]);
	// A long session elsewhere fills the cache, leaving this tile the oldest.
	for (let i = 0; i < 255; i++) layer._cacheTile(`9/${i}/0`, []);
	const group = add(layer, map);
	assert.deepEqual(group.layers, [["A"]]);
	map.view = tooWide;
	layer._fetch();
	assert.deepEqual(requests.map(r => r.url), ["2/1/1"]);
	requests[0].onload({ status: 200, response: new ArrayBuffer(0) });
	assert.deepEqual(group.layers, [["A"]], "the cached half of the view stays drawn");
	assert.equal(layer._tileEls.size, 256, "the cache stays bounded");
	assert.ok(!layer._tileEls.has("9/0/0"), "the least recently viewed tile goes instead");
});

function failingTiles(t) {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const requests = [];
	globalThis.GM_xmlhttpRequest = (req) => { requests.push(req); return { abort() {} }; };
	return requests;
}

test("a vector tile that fails is asked for again while the map stays still", (t) => {
	const requests = failingTiles(t);
	const layer = vectorLayer(2);
	const map = mapAt(2, tooWide);
	const group = add(layer, map);
	requests[0].onload({ status: 200, response: new ArrayBuffer(0) });
	layer._tileEls.set("2/0/1", [{ type: "node", _id: "A" }]);
	requests[1].ontimeout();
	const firstDrawing = group.layers[0];
	assert.deepEqual(firstDrawing, ["A"]);
	t.mock.timers.tick(3000);
	assert.deepEqual(requests.map(r => r.url), ["2/0/1", "2/1/1", "2/1/1"], "only the missing tile is asked for");
	requests[2].onload({ status: 503 });
	assert.equal(group.layers[0], firstDrawing, "another failure leaves the drawing and its popups alone");
	t.mock.timers.tick(10000);
	assert.equal(requests.length, 4);
	requests[3].onload({ status: 200, response: new ArrayBuffer(0) });
	assert.notEqual(group.layers[0], firstDrawing, "the recovered tile is drawn");
	assert.ok(layer._tileEls.has("2/1/1"));
	t.mock.timers.tick(120000);
	assert.equal(requests.length, 4);
});

test("vector tile retries are limited and skip refused or missing tiles", (t) => {
	const requests = failingTiles(t);
	add(vectorLayer(), mapAt(2, a));
	for (let i = 0; i < 4; i++) {
		assert.equal(requests.length, i + 1);
		requests[i].onerror();
		t.mock.timers.tick(30000);
	}
	t.mock.timers.tick(300000);
	assert.equal(requests.length, 4, "three retries, then wait for the map to move");
	for (const status of [403, 404, 429, 503]) {
		requests.length = 0;
		add(vectorLayer(), mapAt(2, a));
		requests[0].onload({ status, responseHeaders: status === 503 ? "Retry-After: 120" : "" });
		t.mock.timers.tick(300000);
		assert.equal(requests.length, 1);
	}
});

test("a timed-out tile does not retry other refused or missing tiles in the same view", t => {
	const requests = failingTiles(t);
	for (const status of [403, 404]) {
		requests.length = 0;
		add(vectorLayer(2), mapAt(2, tooWide));
		requests[0].onload({ status });
		requests[1].ontimeout();
		t.mock.timers.tick(3000);
		assert.deepEqual(requests.slice(2).map(r => r.url), ["2/1/1"]);
		requests[2].onload({ status: 200, response: new ArrayBuffer(0) });
		t.mock.timers.tick(60000);
		assert.equal(requests.length, 3);
	}
});

test("moving, zooming out or removing a vector layer drops its waiting retry", (t) => {
	const requests = failingTiles(t);
	const map = mapAt(2, a);
	const layer = vectorLayer();
	add(layer, map);
	requests[0].onerror();
	t.mock.timers.tick(2900);
	map.view = b;
	layer._onViewChange();
	t.mock.timers.tick(200);
	assert.equal(requests.length, 1, "the move's own request replaces the retry");
	t.mock.timers.tick(200);
	assert.deepEqual(requests.map(r => r.url), ["2/0/1", "2/1/1"]);
	requests[1].onerror();
	map.zoom = 1;
	layer._onViewChange();
	t.mock.timers.tick(60000);
	assert.equal(requests.length, 2);
	map.zoom = 2;
	layer._fetch();
	requests[2].onerror();
	layer.onRemove(map);
	add(layer, map);
	t.mock.timers.tick(60000);
	assert.equal(requests.length, 4, "re-adding asks once, with no retry left over");
});

test("over-cap vector views clear old features and do not freeze the previous key", () => {
	const map = mapAt(2, a);
	const layer = vectorLayer();
	layer._tileEls.set("2/0/1", [{ type: "node", _id: "A" }]);
	const group = add(layer, map);
	assert.deepEqual(group.layers, [["A"]]);
	map.view = tooWide;
	layer._fetch();
	assert.deepEqual(group.layers, []);
	assert.equal(layer._lastKey, null);
	map.view = a;
	layer._fetch();
	assert.deepEqual(group.layers, [["A"]]);
});

test("over-cap and below-min views invalidate pending vector tiles", () => {
	const requests = [];
	globalThis.GM_xmlhttpRequest = (req) => {
		const handle = { aborted: false, abort() { this.aborted = true; } };
		requests.push({ req, handle });
		return handle;
	};
	const map = mapAt(2, b);
	const layer = vectorLayer();
	const group = add(layer, map);
	assert.equal(requests.length, 1);
	map.view = tooWide;
	layer._fetch();
	assert.equal(requests[0].handle.aborted, true);
	// Even a late callback delivered after abort must not cache or paint the old tile.
	requests[0].req.onload({ status: 200, response: new ArrayBuffer(0) });
	assert.deepEqual(group.layers, []);
	assert.equal(layer._tileEls.size, 0);
	map.view = b;
	layer._fetch();
	assert.equal(requests.length, 2);
	map.zoom = 1;
	layer._onViewChange();
	assert.equal(requests[1].handle.aborted, true);
	requests[1].req.onload({ status: 200, response: new ArrayBuffer(0) });
	assert.deepEqual(group.layers, []);
	map.zoom = 2;
	layer._fetch();
	assert.equal(requests.length, 3);
	requests[2].req.onload({ status: 200, response: new ArrayBuffer(0) });
	assert.deepEqual(group.layers, [[]]);
});

// Overpass reports a query that ran out of time or memory as HTTP 200 with a
// "remark" and whatever it had found so far, often nothing.
test("an Overpass answer cut short is retried, not kept for a month as the whole square", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const requests = [], saved = [], notes = [];
	globalThis.GM_getValue = (_key, fallback) => fallback;
	globalThis.GM_setValue = (_key, value) => saved.push(JSON.parse(value));
	globalThis.GM_xmlhttpRequest = (req) => { requests.push(req); return { abort() {} }; };
	L.DomUtil = { create: () => { const el = { remove() {} }; notes.push(el); return el; } };
	L.polyline = (g) => ({ g, bindTooltip() { return this; }, addTo(group) { group.addLayer(this); return this; } });
	const answer = (body) => requests.at(-1).onload({ status: 200, responseText: JSON.stringify(body) });
	const way = (lat) => ({ type: "way", tags: { railway: "abandoned" }, geometry: [{ lat, lon: 152.9 }, { lat, lon: 152.95 }] });

	const map = { ...mapAt(12, bounds(152.9, -26.7, 152.95, -26.65)), getContainer: () => ({}) };
	const layer = new OldRailwaysLayerProvider().create();
	const group = add(layer, map);
	assert.equal(requests.length, 1);

	const remark = 'runtime error: Query timed out in "query" at line 1 after 61 seconds.';
	const cutShort = [{ elements: [], remark }, { elements: [way(-26.66)], remark }, {}];
	cutShort.forEach((body, i) => {
		answer(body);
		assert.equal(saved.length, 0, "an incomplete answer is never stored");
		assert.equal(group.layers.length, 0);
		assert.match(notes.at(-1).textContent, /trying the old railways again/);
		t.mock.timers.tick(30000 * (i + 1));
		assert.equal(requests.length, i + 2, "the square is asked for again");
	});

	answer({ elements: [way(-26.66), way(-26.67)] });
	assert.equal(Object.values(saved.at(-1))[0].r.length, 2);
	assert.equal(group.layers.length, 4, "a casing and a line for each railway");
	layer.onRemove(map);

	// A square with no old railways is a complete answer and is kept.
	const empty = new OldRailwaysLayerProvider().create();
	add(empty, map);
	answer({ elements: [] });
	assert.deepEqual(Object.values(saved.at(-1))[0].r, []);
	empty.onRemove(map);
});
