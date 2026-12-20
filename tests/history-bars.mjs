import assert from "node:assert/strict";
import { test } from "node:test";
import { WaybackLayerProvider } from "../src/providers/wayback.js";
import { QldHistoricalLayerProvider } from "../src/providers/qld-imagery.js";
import { TokenManagerBase } from "../src/tokens.js";

function events() {
	const map = {};
	return {
		on(name, fn) { (map[name] ||= []).push(fn); return this; },
		once(name, fn) { (map[name] ||= []).push(fn); return this; },
		fire(name) { for (const fn of map[name] || []) fn.call(this, { type: name }); return this; },
	};
}
function withGlobals(values, fn) {
	const olds = new Map();
	for (const key of Object.keys(values)) {
		olds.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
		Object.defineProperty(globalThis, key, { configurable: true, value: values[key] });
	}
	try { return fn(); } finally {
		for (const [key, old] of olds) {
			if (old) Object.defineProperty(globalThis, key, old);
			else delete globalThis[key];
		}
	}
}

test("Wayback reports loading, empty and ready releases", () => {
	const requests = [];
	const makeLayer = () => Object.assign(events(), {
		options: {}, setUrl(url) { this.url = url; },
	});
	const globals = {
		L: {
			tileLayer: () => makeLayer(),
			DomEvent: { on: () => {} }, Browser: {}, Util: { extend: () => ({}), template: () => "" },
		},
		GM_getValue: () => null,
		GM_setValue: () => {},
		GM_xmlhttpRequest: (req) => { requests.push(req); return { abort() {} }; },
	};
	withGlobals(globals, () => {
		const provider = new WaybackLayerProvider();
		const ready = provider.create();
		assert.equal(ready.getHistState(), "loading");
		assert.equal(ready.getHistCount(), 0);
		ready.fire("add");
		assert.equal(ready.getHistState(), "loading");
		requests.at(-1).onload({ status: 200, responseText: JSON.stringify({
			2024: { itemTitle: "World Imagery (Wayback 2024)" },
			2020: { itemTitle: "World Imagery (Wayback 2020)" },
		}) });
		assert.equal(ready.getHistState(), "ready");
		assert.equal(ready.getHistCount(), 2);
		assert.match(ready.url, /\/2024\/\{z\}\/\{y\}\/\{x\}$/);

		const empty = new WaybackLayerProvider().create();
		empty.fire("add");
		assert.equal(empty.getHistState(), "loading");
		requests.at(-1).onload({ status: 200, responseText: "{}" });
		assert.equal(empty.getHistState(), "empty");
		assert.equal(empty.getHistCount(), 0);

		const failed = new WaybackLayerProvider().create();
		failed.fire("add");
		requests.at(-1).onload({ status: 500, responseText: "" });
		assert.equal(failed.getHistState(), "empty", "a failed catalog is settled, not loading");
	});
});

test("Wayback shows loading while a failed catalog is retried", () => {
	const requests = [];
	withGlobals({
		L: { tileLayer: () => Object.assign(events(), { options: {}, setUrl() {} }) },
		GM_getValue: () => null,
		GM_setValue: () => {},
		GM_xmlhttpRequest: (req) => { requests.push(req); return { abort() {} }; },
	}, () => {
		const layer = new WaybackLayerProvider().create();
		layer.fire("add");
		requests.pop().onload({ status: 500, responseText: "" });
		assert.equal(layer.getHistState(), "empty");
		layer.fire("add");
		assert.equal(requests.length, 1, "re-adding retries the catalog");
		assert.equal(layer.getHistState(), "loading");
		requests.pop().onload({ status: 200, responseText:
			'{"9":{"itemTitle":"World Imagery (Wayback 2024-01-01)"}}' });
		assert.equal(layer.getHistState(), "ready");
	});
});

test("Wayback retries in place, once at a time, and only while it is on the map", () => {
	const requests = [];
	withGlobals({
		L: { tileLayer: () => Object.assign(events(), { options: {}, setUrl(url) { this.url = url; } }) },
		GM_getValue: () => null,
		GM_setValue: () => {},
		GM_xmlhttpRequest: (req) => { requests.push(req); return { abort() {} }; },
	}, () => {
		const layer = new WaybackLayerProvider().create();
		layer._map = {};
		layer.fire("add");
		assert.equal(layer.canRetryHist(), false, "the first load is not a retry");
		requests.pop().onload({ status: 500, responseText: "" });
		assert.equal(layer.canRetryHist(), true);

		const states = [];
		// A 3D resync reads the layer on every change; it must not fetch.
		layer.on("histchange", () => states.push(layer.getHistState()));
		layer.fire("histchange");
		assert.equal(requests.length, 0);
		layer._map = null;
		layer.retryHist();
		assert.equal(requests.length, 0, "a hidden layer does not retry");
		layer._map = {};
		layer.retryHist();
		layer.retryHist();
		assert.equal(requests.length, 1);
		assert.equal(states.at(-1), "loading");
		assert.equal(layer.canRetryHist(), true, "Retry stays in place while it runs");
		requests.pop().onerror();
		assert.equal(states.at(-1), "empty");
		assert.equal(requests.length, 0, "a failed retry waits for the user");

		layer.retryHist();
		requests.pop().onload({ status: 200, responseText: '{"error":{"code":503}}' });
		assert.equal(layer.canRetryHist(), true, "an error body is not an empty catalogue");

		layer.retryHist();
		layer._map = null;
		layer.fire("remove");
		layer._map = {};
		layer.fire("add");
		assert.equal(requests.length, 1, "re-adding joins the retry already running");
		requests.pop().onload({ status: 200, responseText:
			'{"9":{"itemTitle":"World Imagery (Wayback 2024-01-01)"}}' });
		assert.equal(layer.getHistState(), "ready");
		assert.match(layer.url, /\/9\/\{z\}/);
		assert.equal(layer.canRetryHist(), false);

		const empty = new WaybackLayerProvider().create();
		empty._map = {};
		empty.fire("add");
		requests.pop().onload({ status: 200, responseText: "{}" });
		assert.equal(empty.getHistState(), "empty");
		assert.equal(empty.canRetryHist(), false, "a real empty list has nothing to retry");
	});
});

test("Wayback's late catalog and date changes reach the 3D base", async (t) => {
	const requests = [];
	class TileLayer {
		constructor(url, options) { Object.assign(this, events(), { _url: url, options }); }
		setUrl(url) { this._url = url; return this; }
	}
	const globals = {
		window: {},
		L: { TileLayer, tileLayer: (url, options) => new TileLayer(url, options) },
		GM_getValue: () => null,
		GM_setValue: () => {},
		GM_xmlhttpRequest: (req) => { requests.push(req); return { abort() {} }; },
	};
	Object.assign(globalThis, globals);
	t.after(() => { for (const key of Object.keys(globals)) delete globalThis[key]; });
	const { Mode3DController } = await import("../src/runtime/mode-3d.js");

	const layer = new WaybackLayerProvider().create();
	const map = { eachLayer: (fn) => fn(layer) };
	const sources = new Map(), layers = new Set(["bg"]);
	const mb = {
		getSource: (id) => sources.get(id), getLayer: (id) => layers.has(id),
		addSource: (id, source) => sources.set(id, source), removeSource: (id) => sources.delete(id),
		addLayer: ({ id }) => layers.add(id), removeLayer: (id) => layers.delete(id),
		getStyle: () => ({ layers: [...layers].map((id) => ({ id })) }), moveLayer() {},
	};
	const ctrl = Object.create(Mode3DController.prototype);
	Object.assign(ctrl, { _mbMap: mb, _baseKey: "", _syncOverlays() {}, _renderLeafletShapes() {}, _renderRoute() {} });
	const shown = () => sources.get("active-base")?.tiles[0].match(/\/tile\/(\d+)\//)?.[1];

	layer.fire("add");
	ctrl._wireReloadEvents(map, mb);
	ctrl._fullResync(map, mb);
	assert.equal(shown(), undefined, "nothing to mirror before the catalog");
	requests.pop().onload({ status: 200, responseText: JSON.stringify({
		22: { itemTitle: "World Imagery (Wayback 2024-01-01)" },
		11: { itemTitle: "World Imagery (Wayback 2020-01-01)" },
	}) });
	assert.equal(shown(), "22", "the late catalog adds the base");
	layer.setHistIdx(1);
	assert.equal(shown(), "11", "the older date replaces it");
});

// Enough of Leaflet to follow tiles through moves, removal and re-adding.
function qldHarness(t, fn) {
	// setCapture waits 300 ms before it redraws.
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const requests = [];
	const emitter = () => {
		const map = new Map();
		return {
			on(name, f) { map.set(name, [...(map.get(name) || []), f]); return this; },
			off(name, f) { map.set(name, (map.get(name) || []).filter((g) => g !== f)); return this; },
			once(name, f) {
				const g = (e) => { this.off(name, g); f.call(this, e); };
				return this.on(name, g);
			},
			fire(name) { for (const f of map.get(name) || []) f.call(this, { type: name }); return this; },
		};
	};
	class GridLayer {
		constructor(options) { Object.assign(this, emitter(), { options, tiles: [], redraws: 0 }); }
		onAdd() { this.addTile(); this.addTile(); }
		addTile() {
			const tile = { done: false };
			this.tiles.push(tile);
			tile.img = this.createTile({ z: 14, x: 1, y: 1 }, () => { tile.done = true; });
			return tile;
		}
		redraw() {
			if (!this._map) return this;
			this.redraws++;
			this.tiles = [];
			GridLayer.prototype.onAdd.call(this);
			return this;
		}
		static extend(proto) {
			class Child extends this {}
			Object.assign(Child.prototype, proto);
			return Child;
		}
	}
	const at = (lng) => ({ lat: -26.7, lng });
	const map = Object.assign(emitter(), {
		center: at(150),
		getCenter() { return this.center; },
		move(lng) { this.center = at(lng); this.fire("moveend"); },
		add(layer) { layer._map = this; layer.onAdd(this); layer.fire("add"); },
		remove(layer) { layer.tiles = []; layer._map = null; layer.fire("remove"); },
	});
	// Answer one location's two queries; its raster IDs start at `oid`.
	const reply = (pair, oid) => {
		assert.equal(pair.length, 2);
		for (const req of pair) {
			const ortho = req.url.includes("/AerialOrtho_AllUsers/");
			req.onload(oid == null ? { status: 500, responseText: "" } : {
				status: 200, responseText: JSON.stringify({ features: [{ attributes: {
					objectid: ortho ? oid : oid + 1, capturestart: Date.UTC(ortho ? 2020 : 1960, 0, 1),
				} }] }),
			});
		}
	};
	withGlobals({
		L: { GridLayer },
		document: { createElement: () => ({ setAttribute() {} }) },
		GM_getValue: () => null,
		GM_setValue: () => {},
		GM_xmlhttpRequest: (req) => { requests.push(req); return { abort() {} }; },
	}, () => fn({
		layer: new QldHistoricalLayerProvider(null).create(), map, reply, requests,
		take: () => requests.splice(0),
	}));
}
const rasterIds = (layer) => layer.tiles.map(({ img }) =>
	img.src ? JSON.parse(new URL(img.src).searchParams.get("mosaicRule")).lockRasterIds[0] : null);

function dates(req, ...years) {
	req.onload({ status: 200, responseText: JSON.stringify({ features: years.map((year, i) =>
		({ attributes: { objectid: i + 1, year } })) }) });
}

for (const failedIndex of [0, 1]) {
	test(`Queensland retries only missing dates after source ${failedIndex} fails`, t => {
		qldHarness(t, ({ layer, map, take }) => {
			map.add(layer);
			const pair = take();
			const failed = pair[failedIndex], good = pair[1 - failedIndex];
			if (!failedIndex) failed.onload({ status: 200, responseText: '{"error":{"code":500}}' });
			dates(good, 2000, 1990);
			if (failedIndex) failed.ontimeout();
			assert.equal(layer.getCaptureCount(), 2);
			map.remove(layer);
			map.add(layer);
			const retry = take();
			assert.equal(retry.length, 1, "reopening a partial catalog retries the failed source");
			assert.equal(retry[0].url, failed.url);
			layer.retryCaptures();
			assert.equal(take().length, 0);
			layer.setCapture(1);
			t.mock.timers.tick(300);
			const selected = layer._dwMb3DGetUrl();
			dates(retry[0], 2025, 2010);
			assert.equal(layer.getCaptureCount(), 4);
			assert.equal(layer.getCaptureDate(), "1990");
			assert.equal(layer._dwMb3DGetUrl(), selected, "raster IDs can collide across services");
			assert.equal(layer.getCaptureIdx(), 3);
			assert.equal(layer.canRetryCaptures(), false);
			assert.equal(take().length, 0);
		});
	});
}

test("Queensland distinguishes failed lookups from an empty place and ignores stale retries", t => {
	qldHarness(t, ({ layer, map, take, reply }) => {
		map.add(layer);
		reply(take());
		assert.equal(layer.canRetryCaptures(), true);
		layer.retryCaptures();
		for (const req of take()) dates(req);
		assert.equal(layer.canRetryCaptures(), false);
		map.move(152);
		const [ortho, photos] = take();
		dates(ortho, 2020);
		photos.onerror();
		layer.retryCaptures();
		const [old] = take();
		map.move(154);
		reply(take(), 50);
		dates(old, 1980);
		assert.equal(layer.getCaptureCount(), 2);
		assert.deepEqual(rasterIds(layer), [50, 50]);
		assert.equal(layer.canRetryCaptures(), false);
	});
});

for (const oldFirst of [true, false]) {
	test(`Queensland ignores the old place's reply when it lands ${oldFirst ? "first" : "last"}`, (t) => {
		qldHarness(t, ({ layer, map, reply, take }) => {
			map.add(layer);
			const old = take();
			map.move(152);
			const current = take();
			assert.match(decodeURIComponent(current[0].url), /"x":152/);
			if (oldFirst) {
				reply(old, 10);
				assert.equal(layer.getCaptureState(), "loading");
				layer.addTile();
				assert.equal(take().length, 0, "the current query is still the one in flight");
				reply(current, 20);
			} else {
				reply(current, 20);
				reply(old, 10);
			}
			assert.ok(rasterIds(layer).every((id) => id === 20), String(rasterIds(layer)));
			assert.equal(layer.getCaptureDate(), "2020-01-01");
			layer.setCapture(1);
			t.mock.timers.tick(300);
			assert.deepEqual(rasterIds(layer), [21, 21], "scrubbing uses the new place's rasters");
		});
	});
}

test("Queensland starts again when re-added somewhere else, and keeps the date nearby", (t) => {
	qldHarness(t, ({ layer, map, reply, take }) => {
		map.add(layer);
		reply(take(), 10);
		layer.setCapture(1);
		t.mock.timers.tick(300);
		const redraws = layer.redraws;
		map.remove(layer);
		map.move(150.05);
		map.add(layer);
		assert.equal(take().length, 0);
		assert.deepEqual(rasterIds(layer), [11, 11], "a short move keeps the chosen date");

		map.remove(layer);
		map.move(152);
		map.add(layer);
		assert.equal(layer.getCaptureState(), "loading");
		assert.deepEqual(rasterIds(layer), [null, null], "nothing from the old place is drawn");
		reply(take(), 20);
		assert.deepEqual(rasterIds(layer), [20, 20]);
		assert.equal(layer.redraws, redraws);

		// Moving while off, with a query still running.
		map.move(154);
		const old = take();
		map.remove(layer);
		map.move(156);
		map.add(layer);
		const current = take();
		reply(old, 30);
		reply(current, 40);
		assert.deepEqual(rasterIds(layer), [40, 40]);
	});
});

test("Queensland repaints its blank tiles once when a later lookup succeeds", (t) => {
	qldHarness(t, ({ layer, map, reply, take }) => {
		map.add(layer);
		reply(take());
		assert.equal(layer.getCaptureState(), "empty");
		assert.ok(layer.tiles.every((tile) => tile.done));
		map.move(150.02);
		layer.addTile();
		reply(take());
		assert.equal(layer.redraws, 0, "another failure must not start a redraw loop");
		const edge = layer.addTile();
		reply(take(), 10);
		assert.equal(layer.getCaptureState(), "ready");
		assert.equal(layer.redraws, 1);
		assert.equal(edge.img.src, undefined, "a tile about to be replaced is not downloaded");
		assert.deepEqual(rasterIds(layer), [10, 10]);
		layer.addTile();
		assert.equal(layer.redraws, 1);
		assert.equal(take().length, 0);
	});
});

test("Queensland checks the current view when an empty answer is for where the map was", (t) => {
	qldHarness(t, ({ layer, map, reply, take }) => {
		map.add(layer);
		const old = take();
		map.move(150.05);
		layer.addTile();
		assert.equal(take().length, 0, "one lookup at a time");
		for (const req of old) dates(req);
		const current = take();
		assert.equal(current.length, 2, "the old centre's answer must not settle the new view");
		assert.match(decodeURIComponent(current[0].url), /"x":150\.05/);
		assert.equal(layer.getCaptureState(), "loading");
		reply(current, 10);
		assert.deepEqual(rasterIds(layer), [10, 10, 10]);
		assert.equal(layer.redraws, 0, "the waiting tiles are filled in place");
	});
});

test("Queensland rechecks an empty place after a pan too short to need new tiles", (t) => {
	qldHarness(t, ({ layer, map, reply, take }) => {
		map.add(layer);
		for (const req of take()) dates(req);
		assert.equal(layer.getCaptureState(), "empty");
		map.fire("moveend");
		assert.equal(take().length, 0, "a still map has its answer");
		map.move(150.01);
		for (const req of take()) dates(req);
		assert.equal(layer.getCaptureState(), "empty");
		assert.equal(take().length, 0, "a second empty answer settles");
		map.move(150.02);
		reply(take(), 10);
		assert.equal(layer.redraws, 1);
		assert.deepEqual(rasterIds(layer), [10, 10]);

		// Off the map, an empty answer waits for the layer to come back.
		map.move(152);
		const old = take();
		map.remove(layer);
		map.move(152.05);
		for (const req of old) dates(req);
		assert.equal(take().length, 0);
		map.add(layer);
		reply(take(), 20);
		assert.deepEqual(rasterIds(layer), [20, 20]);
	});
});

test("an empty 3D catalog settles until a new tile needs a lookup", t => {
	qldHarness(t, ({ layer, map, reply, take }) => {
		map.add(layer);
		layer.on("capturechange", () => layer._dwMb3DGetUrl());
		reply(take());
		assert.equal(layer._dwMb3DGetUrl(), null);
		assert.equal(take().length, 0, "resync must not trigger another empty catalog");
		layer.addTile();
		assert.equal(layer.getCaptureState(), "loading");
		reply(take(), 100);
		assert.equal(layer.getCaptureState(), "ready");
		assert.ok(layer._dwMb3DGetUrl());
	});
});

test("a saved public imagery access period schedules one renewal on first use", t => {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
	const manager = new TokenManagerBase({ refreshMarginMs: 60000 });
	manager.expires = 360000;
	manager.isValid = () => true;
	let renewals = 0;
	manager._fetch = () => { renewals++; };
	manager.get(assert.ifError);
	manager.get(assert.ifError);
	t.mock.timers.tick(299999);
	assert.equal(renewals, 0);
	t.mock.timers.tick(1);
	assert.equal(renewals, 1);
});

test("Queensland historical tiles report loading, empty and ready captures", () => {
	const requests = [];
	const gridStub = () => {
		const layer = Object.assign(events(), { options: {} });
		layer.redraw = () => {};
		return layer;
	};
	withGlobals({
		L: {
			GridLayer: {
				extend(proto) {
					return function (options) { return Object.assign(gridStub(), proto, { options }); };
				},
			},
		},
		GM_getValue: () => null,
		GM_setValue: () => {},
		GM_xmlhttpRequest: (req) => { requests.push(req); return { abort() {} }; },
	}, () => {
		const map = { getCenter: () => ({ lat: -26.7, lng: 152.9 }) };
		const empty = new QldHistoricalLayerProvider(null);
		const emptyGrid = empty.create();
		assert.equal(emptyGrid.getCaptureState(), "loading");
		empty._queryCatalog(map, () => {});
		assert.equal(requests.length, 2, "ortho and photos queries both run");
		for (const req of requests.splice(0)) req.onload({ status: 200, responseText: "{}" });
		assert.equal(emptyGrid.getCaptureState(), "empty");
		assert.equal(emptyGrid.getCaptureCount(), 0);

		const ready = new QldHistoricalLayerProvider(null);
		const readyGrid = ready.create();
		ready._queryCatalog(map, () => {});
		for (const req of requests.splice(0)) {
			const ortho = req.url.includes("/AerialOrtho_AllUsers/");
			req.onload({ status: 200, responseText: JSON.stringify(ortho ? { features: [
				{ attributes: { objectid: 7, name: "Aerial", year: 2022, capturestart: 1 } },
			] } : { features: [] }) });
		}
		assert.equal(readyGrid.getCaptureState(), "ready");
		assert.equal(readyGrid.getCaptureCount(), 1);
	});
});
