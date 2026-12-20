// Run directly with `node --test tests/overlay-toggles.mjs`; source modules only, no network.
// Replies that land after a zoom, pan or toggle in Old Railways, Geocaching and INTVL.
import test from "node:test";
import assert from "node:assert/strict";

const requests = [];
globalThis.window = {};
globalThis.GM_getValue = (_key, fallback) => fallback;
globalThis.GM_setValue = () => {};
globalThis.GM_xmlhttpRequest = (opts) => {
	const request = { ...opts, aborted: false };
	requests.push(request);
	return { abort() { request.aborted = true; } };
};
const answer = (request, status, body) => request.onload({
	status, responseText: typeof body === "string" ? body : JSON.stringify(body), response: body,
});

class Events {
	constructor() { this.handlers = {}; }
	on(names, fn, ctx) {
		for (const n of names.split(" ")) (this.handlers[n] ||= []).push({ fn, ctx });
		return this;
	}
	off(names, fn) {
		for (const n of names.split(" ")) this.handlers[n] = (this.handlers[n] || []).filter((h) => h.fn !== fn);
		return this;
	}
	fire(name, event = {}) {
		for (const h of [...(this.handlers[name] || [])]) h.fn.call(h.ctx || this, { type: name, ...event });
	}
}

class Group {
	constructor() { this.layers = new Set(); }
	addTo(target) { target.addLayer?.(this); return this; }
	addLayer(layer) { this.layers.add(layer); return this; }
	removeLayer(layer) { this.layers.delete(layer); return this; }
	clearLayers() { this.layers.clear(); return this; }
	remove() { this.clearLayers(); }
}

class Shape {
	constructor(at, options = {}) { this.at = at; this.options = options; }
	bindTooltip() { return this; }
	setTooltipContent() { return this; }
	setIcon(icon) { this.options.icon = icon; return this; }
	on() { return this; }
	remove() { return this; }
	addTo(target) { target.addLayer?.(this); return this; }
}

function element(tag, _className, parent) {
	const rows = { innerHTML: "" };
	const el = {
		tag, style: {}, innerHTML: "", textContent: "", classList: { toggle: () => false },
		addEventListener() {}, setAttribute() {}, querySelector: () => rows,
		remove() { if (parent?.children) parent.children = parent.children.filter((c) => c !== el); },
	};
	if (tag === "canvas") {
		el.fills = [];
		const ctx = {
			scale() {}, clearRect() { el.fills = []; }, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
			fill() { el.fills.push(this.fillStyle); },
		};
		el.getContext = () => ctx;
	}
	parent?.children?.push(el);
	return el;
}

const extend = (Base) => (methods) => {
	class Extended extends Base { constructor(...args) { super(); this.initialize?.(...args); } }
	Object.assign(Extended.prototype, methods);
	return Extended;
};

// Leaflet's GridLayer, reduced to one tile: adding creates it and removing
// unloads it, which is when an overlay can cancel its request.
class GridLayer extends Events {
	onAdd() {
		this.coords = { z: 11, x: 0, y: 0 };
		this.tile = this.createTile(this.coords, () => {});
	}
	onRemove() {
		const tile = this.tile;
		this.tile = null;
		this.fire("tileunload", { tile, coords: this.coords });
	}
}
GridLayer.extend = extend(GridLayer);

globalThis.L = {
	Browser: { mobile: false },
	Layer: { extend: extend(class {}) },
	GridLayer,
	DomUtil: { create: element },
	DomEvent: { on() {}, stopPropagation() {}, disableClickPropagation() {}, disableScrollPropagation() {} },
	layerGroup: () => new Group(),
	tileLayer: () => new Shape(),
	marker: (at, options) => new Shape(at, options),
	polyline: (at, options) => new Shape(at, options),
	divIcon: (options) => options,
	tooltip: () => ({
		_map: null, setLatLng() { return this; }, setContent() { return this; },
		addTo(map) { this._map = map; return this; }, remove() { this._map = null; return this; },
	}),
};

const { OldRailwaysLayerProvider, railTileBox } = await import("../src/providers/old-railways.js");
const { GeocachingLayerProvider } = await import("../src/providers/geocaching.js");
const { IntvlGlobalTilesLayerProvider } = await import("../src/providers/intvl-global.js");
const { intvlLeaderboard } = await import("../src/utils/intvl.js");

class TestMap extends Events {
	constructor(zoom, box) { super(); this.zoom = zoom; this.box = box; this.panes = {}; this.container = { children: [] }; }
	getZoom() { return this.zoom; }
	getBounds() {
		const b = this.box;
		return { getWest: () => b.west, getSouth: () => b.south, getEast: () => b.east, getNorth: () => b.north };
	}
	getPane(name) { return this.panes[name]; }
	createPane(name) { return (this.panes[name] = { style: {} }); }
	getContainer() { return this.container; }
	project() { return { x: 128, y: 128 }; }
	add(layer) { layer._map = this; layer.onAdd(this); }
	remove(layer) { layer.onRemove(this); layer._map = null; }
	view(zoom, box = this.box) {
		const zoomed = zoom !== this.zoom;
		this.zoom = zoom; this.box = box;
		if (zoomed) this.fire("zoomend");
		this.fire("moveend");
	}
}

function setUp(t) {
	requests.length = 0;
	t.mock.timers.enable({ apis: ["setTimeout"] });
}

/* -- Old Railways ---------------------------------------------------------- */

// A view well inside one zoom-10 square.
const inSquare = (x, y) => {
	const b = railTileBox(x, y), dx = (b.east - b.west) / 4, dy = (b.north - b.south) / 4;
	return { west: b.west + dx, east: b.east - dx, south: b.south + dy, north: b.north - dy };
};
const asksFor = (request, x, y) => {
	const b = railTileBox(x, y);
	return decodeURIComponent(request.data).includes([b.south, b.west, b.north, b.east].map((v) => v.toFixed(5)).join(","));
};
const rails = { elements: [{ type: "way", tags: { railway: "abandoned" }, geometry: [{ lat: -26, lon: 153 }, { lat: -26.1, lon: 153 }] }] };
function railways() {
	const map = new TestMap(12, inSquare(947, 590)), layer = new OldRailwaysLayerProvider().create();
	map.add(layer);
	return { map, layer };
}

test("Old Railways loads again when switched off and on during a retry wait", (t) => {
	setUp(t);
	const { map, layer } = railways();
	answer(requests[0], 429, "");
	map.remove(layer);
	map.add(layer);
	assert.equal(requests.length, 2, "asks at once after being switched on");
	answer(requests[1], 200, rails);
	assert.equal(layer._group.layers.size, 2);
	t.mock.timers.tick(100000);
	assert.equal(requests.length, 2, "the old wait starts nothing");
});

test("Old Railways does not ask again for the square it is loading", (t) => {
	setUp(t);
	const { map, layer } = railways();
	map.view(12);
	map.view(13);
	answer(requests[0], 200, rails);
	assert.equal(requests.length, 1);
	assert.equal(layer._group.layers.size, 2);
});

test("Old Railways asks for the current view next, not squares panned past", (t) => {
	setUp(t);
	const { map } = railways();
	map.view(12, inSquare(950, 590));
	map.view(12, inSquare(953, 590));
	assert.equal(requests.length, 1, "one request at a time");
	assert.equal(requests[0].aborted, false, "a running request is kept for the cache");
	answer(requests[0], 200, rails);
	assert.equal(requests.length, 2);
	assert.ok(asksFor(requests[1], 953, 590));
	answer(requests[1], 200, rails);
	assert.equal(requests.length, 2);
});

test("Old Railways waits after a failure, then asks only for squares in view", (t) => {
	setUp(t);
	const { map } = railways();
	map.view(12, inSquare(950, 590));
	answer(requests[0], 429, "");
	assert.equal(requests.length, 1, "still gives a busy server its wait");
	t.mock.timers.tick(30000);
	assert.equal(requests.length, 2);
	assert.ok(asksFor(requests[1], 950, 590));
	answer(requests[1], 200, rails);
	assert.equal(requests.length, 2, "the failed square is not retried out of view");
});

test("Old Railways still retries a failed square that stays in view, three times", (t) => {
	setUp(t);
	railways();
	for (const [i, wait] of [30000, 60000, 90000].entries()) {
		answer(requests[i], 429, "");
		t.mock.timers.tick(wait - 1);
		assert.equal(requests.length, i + 1);
		t.mock.timers.tick(1);
		assert.equal(requests.length, i + 2);
		assert.ok(asksFor(requests[i + 1], 947, 590));
	}
	answer(requests[3], 429, "");
	t.mock.timers.tick(200000);
	assert.equal(requests.length, 4);
});

test("Old Railways draws nothing below its minimum zoom and uses the answer on return", (t) => {
	setUp(t);
	const { map, layer } = railways();
	map.view(10);
	answer(requests[0], 200, rails);
	assert.equal(layer._group.layers.size, 0);
	assert.equal(requests.length, 1);
	map.view(12);
	assert.equal(layer._group.layers.size, 2, "drawn from what was loaded");
	assert.equal(requests.length, 1);
});

/* -- Geocaching ------------------------------------------------------------ */

const cacheGrid = { keys: ["", "(32, 32)"], data: { "(32, 32)": [{ i: "GC60ZN7", n: "Test cache" }] } };
const infoRequests = () => requests.filter((r) => r.url.includes("map.info"));
function geocaches(zoom) {
	// A view inside one zoom-13 tile.
	const map = new TestMap(zoom, { west: 153.001, east: 153.002, south: -27.002, north: -27.001 });
	const layer = new GeocachingLayerProvider().create();
	map.add(layer);
	const icons = () => [...layer._group.layers].flatMap((g) => [...g.layers]).map((m) => m.options.icon.html);
	return { map, layer, icons };
}
const isPin = (html) => /border-radius:50%/.test(html);

test("Geocaching drops a reply that lands after zooming out, and shows pins on return", (t) => {
	setUp(t);
	const { map, icons } = geocaches(14);
	t.mock.timers.tick(500);
	assert.equal(infoRequests().length, 1);
	map.view(9);
	t.mock.timers.tick(500);
	assert.equal(requests[0].aborted, true);
	answer(requests[0], 200, cacheGrid);
	assert.deepEqual(icons(), [], "no invisible click areas below the minimum zoom");
	map.view(14);
	t.mock.timers.tick(500);
	if (infoRequests().length > 1) answer(infoRequests()[1], 200, cacheGrid);
	assert.equal(icons().length, 1);
	assert.ok(isPin(icons()[0]), "visible pin");
});

for (const [from, via, name] of [[14, 13, "visible pins"], [13, 14, "click areas"], [14, 9, "visible pins"]]) {
	test(`Geocaching shows ${name} when a reply lands during a quick ${from} → ${via} → ${from}`, (t) => {
		setUp(t);
		const { map, icons } = geocaches(from);
		t.mock.timers.tick(500);
		map.view(via);
		t.mock.timers.tick(100);
		answer(requests[0], 200, cacheGrid);
		map.view(from);
		t.mock.timers.tick(500);
		assert.equal(infoRequests().length, 1, "the reply is reused");
		assert.equal(icons().length, 1);
		assert.equal(isPin(icons()[0]), from > 13);
	});
}

/* -- INTVL ----------------------------------------------------------------- */

// A one-square vector tile owned by runner "r1".
function territoryTile() {
	const varint = (n) => { const out = []; while (n > 127) { out.push((n & 127) | 128); n >>>= 7; } out.push(n); return out; };
	const field = (n, bytes) => [...varint(n << 3 | 2), ...varint(bytes.length), ...bytes];
	const text = (n, s) => field(n, [...Buffer.from(s)]);
	const zz = (n) => (n << 1) ^ (n >> 31);
	const geometry = [9, zz(0), zz(0), 26, zz(4096), zz(0), zz(0), zz(4096), zz(-4096), zz(0), 15].flatMap(varint);
	const feature = [...field(2, [0, 0, 1, 1, 2, 2]), ...varint(3 << 3), 3, ...field(4, geometry)];
	const layer = [
		...varint(15 << 3), 2, ...text(1, "territories"), ...field(2, feature),
		...["userHash", "colour", "runId"].flatMap((k) => text(3, k)),
		...["r1", "#ff0000", "run1"].flatMap((v) => field(4, text(1, v))),
		...varint(5 << 3), ...varint(4096),
	];
	return new Uint8Array(field(3, layer)).buffer;
}

test("INTVL highlights the visible tile after a quick off and on", (t) => {
	setUp(t);
	const map = new TestMap(11, { west: 152, south: -28, east: 154, north: -26 });
	const layer = new IntvlGlobalTilesLayerProvider().create();
	map.add(layer);
	map.remove(layer);
	assert.equal(requests[0].aborted, true, "switching off cancels the tile request");
	map.add(layer);
	answer(requests[1], 200, territoryTile());
	answer(requests[0], 200, territoryTile()); // the old reply lands last
	const visible = layer.tile;
	assert.deepEqual(visible.fills, ["rgba(255,0,0,0.55)"]);
	map.fire("mousemove", { latlng: { lat: -27, lng: 153 } });
	t.mock.timers.tick(60);
	assert.deepEqual(visible.fills, ["rgba(255,0,0,0.85)"], "the tile on screen is the one repainted");
	map.remove(layer);
	assert.equal(layer._tileCtx.size, 0);
	assert.equal(layer._tileFeatures.size, 0);
});

test("INTVL 3D uses the saved pin and changes the fill without replacing the vector source", async t => {
	setUp(t);
	const { Mode3DController } = await import("../src/runtime/mode-3d.js");
	const map = new TestMap(11, boardView);
	const layer = new IntvlGlobalTilesLayerProvider().create();
	const original = globalThis.GM_getValue;
	globalThis.GM_getValue = () => "r1";
	t.after(() => { globalThis.GM_getValue = original; });
	map.add(layer);
	layer._renderBoard = () => {};
	map.eachLayer = fn => fn(layer);
	let opacity, adds = 0;
	const mb = {
		getStyle: () => ({}), setTerrain() {}, getLayer: id => id === "dw-cust-0-fill",
		addSource() { adds++; }, addLayer(spec) { opacity = spec.paint["fill-opacity"]; },
		setPaintProperty(id, key, value) {
			assert.equal(id, "dw-cust-0-fill");
			assert.equal(key, "fill-opacity");
			opacity = value;
		},
	};
	const ctrl = new Mode3DController({});
	ctrl._mbMap = mb;
	ctrl._hideHiddenable = () => {};
	ctrl._extractOverlayLayers = () => [];
	ctrl._fullResync = () => assert.fail("pinning should not reload any sources");
	ctrl._syncOverlays(map, mb);
	const want = id => ["case", ["==", ["get", "userHash"], id], 0.85, 0.16];
	assert.deepEqual(opacity, want("r1"));
	layer._pin("r2");
	assert.deepEqual(opacity, want("r2"));
	layer._setHighlight("r3");
	assert.deepEqual(opacity, want("r2"), "flat-map hover cannot obscure a 3D pin");
	layer._pin("");
	assert.equal(opacity, 0.55);
	ctrl._syncOverlays(map, mb);
	assert.equal(adds, 1);
	map.remove(layer);
});

test("overlapping 3D markers show details for the top dot, regardless of listener order", async (t) => {
	const { Mode3DController } = await import("../src/runtime/mode-3d.js");
	const ctrl = new Mode3DController({});
	const dot = (pane, name) => ({
		layer: { id: "dw-shapes-point-" + pane }, properties: { name, url: `https://example.org/${name}` },
	});
	const walk = dot("dwAbwPane", "Walk"), wc = dot("dwToiletPane", "WC");
	let hits = [walk, walk, wc], html;
	const calls = [], listeners = [], canvas = { style: {} };
	window.open = url => calls.push(url);
	t.after(() => { delete window.open; });
	const mb = {
		getLayer: id => hits.some(f => f.layer.id === id), getCanvas: () => canvas,
		unproject: () => ({ lng: 153, lat: -27 }),
		queryRenderedFeatures: (_, { layers }) => hits.filter(f => layers.includes(f.layer.id)),
		on(type, fn) { listeners.push({ type, fn }); },
	};
	const emit = type => {
		ctrl._shapeSources = new Map(hits.map(f => [f.layer.id, ""]));
		for (const listener of listeners) if (listener.type === type) listener.fn({ point: { x: 10, y: 20 } });
	};
	const gl = { Popup: class {
		setLngLat() { return this; }
		setHTML(text) { html = text; return this; }
		addTo() {}
		remove() { html = null; }
	} };
	ctrl._wireHoverPopups(gl, mb);
	ctrl._wireHoverPopups(gl, mb);
	for (const order of [[walk, walk, wc], [wc, walk], [walk, wc]]) {
		hits = order;
		emit("mousemove");
		assert.equal(html, hits[0].properties.name);
		emit("click");
		assert.deepEqual(calls.splice(0), [hits[0].properties.url]);
	}
	hits = [wc, walk];
	emit("idle");
	assert.equal(html, "WC", "a newly drawn pin covers the previous one under a still pointer");
	hits = [dot("dwFlightsPane", "Flight"), wc];
	delete hits[0].properties.url;
	emit("mousemove");
	assert.equal(html, "Flight");
	emit("click");
	assert.deepEqual(calls, [], "do not open the listing underneath a flight");
	hits = [{ layer: { id: "dw-shapes-point-dwInfraPane" }, properties: {} }, wc];
	emit("mousemove");
	assert.equal(html, null, "a power marker without a tooltip hides the toilet underneath");
	emit("click");
	assert.deepEqual(calls, [], "a marker without details still covers other listings");
	hits = [walk];
	emit("click");
	assert.deepEqual(calls.splice(0), [walk.properties.url], "a tap needs no preceding mouse move");
	walk.properties.url = "http://example.org/Walk";
	emit("click");
	assert.deepEqual(calls, [], "only HTTPS listings can be opened");
	emit("mouseout");
	assert.equal(html, null);
	emit("mousemove");
	assert.equal(html, "Walk");
	hits = [];
	emit("mousemove");
	assert.equal(html, null);
	assert.equal(canvas.style.cursor, "");
});

test("INTVL 3D hover checks an activity ID against the capture day", async () => {
	const { Mode3DController } = await import("../src/runtime/mode-3d.js");
	const { CFG } = await import("../src/config.js");
	const ctrl = new Mode3DController({});
	let hover, html;
	const gl = { Popup: class {
		setLngLat() { return this; }
		setHTML(s) { html = s; return this; }
		addTo() {}
	} };
	ctrl._wireHoverPopups(gl, {
		getLayer: id => id === "dw-cust-0-fill", getCanvas: () => ({ style: {} }),
		queryRenderedFeatures: () => [{ layer: { id: "dw-cust-0-fill" }, properties }],
		on(type, fn) { if (type === "mousemove") hover = fn; },
	});
	const properties = { activityId: "c" + Date.UTC(2023, 1, 1).toString(36),
		startTime: Date.UTC(2025, 3, 20) / 864e5 - CFG.INTVL_START_TIME_EPOCH_OFFSET_DAYS,
		currentArea: 20, username: "a & b" };
	hover({ point: { x: 5, y: 10 } });
	assert.match(html, /Captured .*2025/);
	assert.match(html, /a &amp; b/);
});

// Loaded territories: runner n holds (100 - n) m², so runner n is in place n.
const boardView = { west: 153, south: -28, east: 154, north: -27 };
const territory = (key, area, west = 153.1, runId = key) => ({ colour: "#123456", props: {
	runId, userHash: key, username: key, currentArea: area, minLng: west, maxLng: west + 0.1, minLat: -27.5, maxLat: -27.4,
} });
const tileOf = (...features) => [{ features }];
const runners = (n) => Array.from({ length: n }, (_, i) => territory(`runner${i + 1}`, 99 - i));

function board(t, pinned, tiles) {
	setUp(t);
	const list = { innerHTML: "", contains: () => false };
	const layer = new IntvlGlobalTilesLayerProvider().create();
	globalThis.document = {};
	t.after(() => { delete globalThis.document; });
	layer._map = new TestMap(11, boardView);
	layer._lb = { querySelector: () => list };
	layer._pinned = pinned;
	layer._tileFeatures = new Map(tiles.map((tile, i) => [String(i), tile]));
	const places = () => {
		layer._renderBoard();
		return [...list.innerHTML.matchAll(/data-key="([^"]+)".*?dw-intvl-lb-n"[^>]*>(\d+)</g)].map((m) => [m[1], Number(m[2])]);
	};
	return { layer, list, places };
}

test("INTVL shows a pinned runner's real place below the top ten", (t) => {
	const { layer, places } = board(t, "runner37", [tileOf(...runners(40))]);
	assert.deepEqual(places().slice(-2), [["runner10", 10], ["runner37", 37]]);
	assert.equal(places().length, 11);
	layer._pinned = "runner11";
	assert.deepEqual(places().at(-1), ["runner11", 11]);
	layer._pinned = "runner4";
	assert.deepEqual(places().map((p) => p[1]), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], "listed once when in the top ten");
});

test("INTVL place counts only runners in view, and a territory in two tiles once", (t) => {
	// Off screen, "far" would lead. Counted twice, runner20 would lead.
	const { places } = board(t, "runner20", [
		tileOf(...runners(20), territory("far", 5000, 160)), tileOf(territory("runner20", 80)),
	]);
	assert.deepEqual(places().at(-1), ["runner20", 20]);
});

test("INTVL gives no place to a pinned runner with nothing in view", (t) => {
	const { list, places } = board(t, "far", [tileOf(...runners(12), territory("far", 5000, 160))]);
	assert.equal(places().length, 10);
	assert.match(list.innerHTML, /data-key="far">Clear pinned runner</);
});

test("INTVL runners level on area and count share a place in a steady order", () => {
	const tied = [territory("a", 50), territory("c", 30), territory("b", 30), territory("d", 20)];
	const order = (features) => intvlLeaderboard([tileOf(...features)], boardView, 10).map((r) => `${r.rank}${r.key}`);
	assert.deepEqual(order(tied), ["1a", "2b", "2c", "4d"]);
	assert.deepEqual(order([...tied].reverse()), ["1a", "2b", "2c", "4d"]);
	const split = [territory("e", 15, 153.1, "e1"), territory("e", 15, 153.1, "e2")];
	assert.deepEqual(order([...tied, ...split]), ["1a", "2e", "3b", "3c", "5d"], "more territories goes first");
});

/* -- Layer manager --------------------------------------------------------- */

test("a base hidden in another tab leaves Map Type when the user switches away", async (t) => {
	setUp(t);
	const { LayerManagerUI } = await import("../src/ui/layer-manager-ui.js");
	const { CFG } = await import("../src/config.js");
	globalThis.localStorage = { getItem: (key) => key === CFG.ARCHIVE_KEY ? '["A"]' : null };
	t.after(() => { delete globalThis.localStorage; });
	const items = ["A", "B"].map((name) => ({ name, layer: {} }));
	const labels = items.map(({ name }) => ({ dataset: { dwName: name }, style: {}, querySelector: () => ({ textContent: name }) }));
	const base = {
		querySelector: () => ({}),
		querySelectorAll: (selector) => selector === "label" ? labels : [],
	};
	const map = new TestMap(11, boardView);
	let active = items[0].layer;
	map.hasLayer = (layer) => layer === active;
	const manager = new LayerManagerUI({
		_layers: items, _map: map,
		getContainer: () => ({ querySelector: (s) => s === ".leaflet-control-layers-base" ? base : null }),
	});
	manager.setup();
	t.mock.timers.tick(0);
	const displays = () => labels.map((label) => label.style.display);
	assert.deepEqual(displays(), ["", ""], "the base in use stays listed");
	// Leaflet does not rebuild its list when the change came from a click on it.
	active = items[1].layer;
	map.fire("baselayerchange", items[1]);
	assert.deepEqual(displays(), ["none", ""]);
});
