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
		for (const h of [...(this.handlers[name] || [])]) h.fn.call(h.ctx || this, event);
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
