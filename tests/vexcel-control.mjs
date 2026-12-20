import assert from "node:assert/strict";
import { test } from "node:test";
import { CFG } from "../src/config.js";
import { createVexcelControl, fetchVexcelOrthoDates, selectCaptureIndex, VexcelLayerProvider } from "../src/providers/vexcel.js";
import {
	_dwMbLayers, _dwTileBlobs, _dwTileFailed, _dwTileInflight,
	cacheTileBlob, dwRegisterMbLayer, dwUnregisterMbLayer,
} from "../src/bridge/mapbox-tile-bridge.js";

test("Vexcel capture choice follows the collection, then year, then newest", () => {
	const old = [
		{ collection: "2025", year: "2025" },
		{ collection: "2024", year: "2024" },
	];
	const elsewhere = [
		{ collection: "2025", year: "2025" },
		{ collection: "2023", year: "2023" },
	];
	assert.equal(selectCaptureIndex(old, 0, elsewhere), 0, "same collection stays current");
	assert.equal(selectCaptureIndex([old[0], { collection: "2024b", year: "2024" }], 1,
		[{ collection: "2026", year: "2026" }, { collection: "2024b", year: "2024" }]), 1);
	assert.equal(selectCaptureIndex(old, 1, elsewhere), 0, "missing old capture falls back to newest, not same ordinal");
	assert.equal(selectCaptureIndex(old, 1,
		[{ collection: "2026", year: "2026" }, { collection: "2024b", year: "2024" }]), 1, "same year is kept");
	assert.equal(selectCaptureIndex(old, 1, []), 0);
	assert.equal(selectCaptureIndex([], 0, elsewhere), 0);
});

test("Vexcel date and band changes refresh only the affected 3D tiles", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	globalThis.window = {};
	globalThis.L = { GridLayer: { extend: proto => function (options) {
		const events = new Map();
		return Object.assign({ options, redraw() {}, on(k, fn) { events.set(k, fn); },
			fire(k) { events.get(k)?.({ type: k }); } }, proto);
	} } };
	t.after(() => { delete globalThis.window; delete globalThis.L; });
	const { Mode3DController } = await import("../src/runtime/mode-3d.js");
	const layer = new VexcelLayerProvider().create(), other = {};
	const map = { eachLayer: fn => fn(layer) };
	const ctrl = Object.create(Mode3DController.prototype);
	const swaps = [];
	ctrl._mbMap = {};
	ctrl._fullResync = (m, mb, force) => {
		assert.ok(!force, "other overlays should remain loaded");
		swaps.push(ctrl._activeBaseTiles(m).tiles[0]);
	};
	ctrl._wireReloadEvents(map, ctrl._mbMap);
	const first = ctrl._activeBaseTiles(map).tiles[0], old = layer._dwMbKey;
	const fetcher = _dwMbLayers.get(old);
	const keep = dwRegisterMbLayer(other, () => null) + "/12/1/1";
	t.after(() => { dwUnregisterMbLayer(layer); dwUnregisterMbLayer(other); });
	cacheTileBlob(keep, new Uint8Array([1]));
	cacheTileBlob(`${old}/12/1/1`, new Uint8Array([2]));
	_dwTileFailed.set(`${old}/12/2/1`, Date.now());
	let finish;
	_dwMbLayers.set(old, () => new Promise(resolve => { finish = resolve; }));
	ctrl._dwWarmTile(old, 12, 3, 1, `${old}/12/3/1`);
	await Promise.resolve();
	_dwMbLayers.set(old, fetcher);
	layer._dwSetCollection("older");
	layer._dwSetCollection("older");
	layer._dwSetBand("irg");
	layer._dwSetBand("irg");
	assert.equal(swaps.length, 2);
	assert.equal(new Set([first, ...swaps]).size, 3);
	assert.ok(_dwMbLayers.has(layer._dwMbKey));
	assert.ok(!_dwMbLayers.has(old));
	assert.equal(_dwTileInflight.size, 0, "retired work must not block the next view");
	finish(new Uint8Array([3]));
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual([..._dwTileBlobs.keys()], [keep]);
	assert.equal(_dwTileFailed.size, 0);
	assert.ok(!ctrl._dwTilesDirty, "late results must not reload unrelated sources");
});

/* -- Date lookups that fail ------------------------------------------------ */

function element() {
	const classes = new Set(), on = {};
	return {
		style: {}, dataset: {}, children: [], textContent: "",
		classList: {
			add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
			toggle(c, want = !classes.has(c)) { want ? classes.add(c) : classes.delete(c); return want; },
		},
		setAttribute() {}, focus() {}, remove() {},
		querySelector: () => null, querySelectorAll: () => [],
		appendChild(child) { this.children.push(child); },
		addEventListener(type, fn) { on[type] = fn; },
		click() { on.click?.({ type: "click", preventDefault() {} }); },
		input() { on.input?.(); },
	};
}

// The control is a singleton, so these steps share one harness and one map.
test("Vexcel date lookups", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const jwt = `h.${btoa(JSON.stringify({ exp: 4e9 }))}.synthetic`;
	const store = new Map([[CFG.VEXCEL_TOKEN_KEY, jwt]]);
	const requests = [];
	const grid = options => {
		const events = {};
		return { options, redraws: 0, redraw() { this.redraws++; },
			on(k, fn) { (events[k] ||= []).push(fn); }, off() {},
			setUrl() {}, fire(k) { for (const fn of events[k] || []) fn.call(this, { type: k, target: this }); } };
	};
	const globals = {
		window: {},
		document: { createElement: element, activeElement: null },
		MutationObserver: class { observe() {} disconnect() {} },
		L: {
			GridLayer: { extend: proto => function (options) { return Object.assign(grid(options), proto); } },
			tileLayer: (_url, options) => grid(options),
			Browser: {}, Util: {},
			DomEvent: { disableClickPropagation() {}, disableScrollPropagation() {},
				on: (el, type, fn) => el.addEventListener(type, fn), preventDefault() {} },
		},
		GM_getValue: (key, fallback) => store.get(key) ?? fallback,
		GM_setValue: (key, value) => store.set(key, value),
		GM_xmlhttpRequest: req => {
			if (req.url.startsWith(CFG.VEXCEL_INIT_URL)) {
				req.onload({ status: 200, responseText: '{"session":"synthetic"}' });
			} else requests.push(req);
			return { abort() {} };
		},
	};
	Object.assign(globalThis, globals);
	t.after(() => { for (const key of Object.keys(globals)) delete globalThis[key]; });

	// Mint the stub session once; every later lookup is then synchronous.
	const minted = new Promise(resolve => fetchVexcelOrthoDates(0, 0, resolve));
	while (!requests.length) await new Promise(resolve => setImmediate(resolve));
	const reply = (req, ...years) => req.onload({ status: 200, responseText: JSON.stringify({
		features: years.map(year => ({ properties: { collection: `au-x-${year}` } })) }) });
	reply(requests.pop());
	assert.deepEqual(await minted, [], "a confirmed empty list is not a failure");
	const invalid = new Promise(resolve => fetchVexcelOrthoDates(0, 0, resolve));
	requests.pop().onload({ status: 200, responseText: '{"features":[{}]}' });
	assert.equal(await invalid, null, "a list of unreadable records is not a confirmed empty place");

	// Take the bar adapters from the app's own wiring.
	const { CustomTilesApp } = await import("../src/app/custom-tiles-app.js");
	const app = Object.create(CustomTilesApp.prototype);
	const adapters = [], stop = new Error("wired");
	app.layers = {};
	app.appleToken = app.qldToken = { isValid: () => false, get() {} };
	app._makeHistoryBar = adapter => { adapters.push(adapter); return {}; };
	assert.throws(() => app._injectLayers({ addBaseLayer(_layer, name) {
		if (name === CFG.LAYER_QLD) throw stop;
	} }, {}), stop);
	const [adapter, wayback] = adapters;
	const layer = app.layers[CFG.LAYER_VEXCEL], ctl = createVexcelControl();
	t.after(() => dwUnregisterMbLayer(layer));

	const mapEvents = {};
	const container = Object.assign(element(), { querySelector: () => null });
	const map = {
		lng: 150,
		getCenter() { return { lat: -27, lng: this.lng }; },
		getContainer: () => container,
		on(k, fn) { (mapEvents[k] ||= []).push(fn); },
		off(k, fn) { mapEvents[k] = (mapEvents[k] || []).filter(f => f !== fn); },
		move(lng) {
			this.lng = lng;
			for (const fn of mapEvents.moveend || []) fn();
			t.mock.timers.tick(500);
		},
	};
	const bar = CustomTilesApp.prototype._makeHistoryBar.call(app, adapter);
	const take = () => { assert.equal(requests.length, 1); return requests.pop(); };
	const year = () => adapter.getLabel(adapter.getIdx());
	let label, retry;
	ctl.addTo(map);
	bar.addTo(map);
	{
		const el = container.children.at(-1).children[0];
		label = el.children.find(c => c.className === "dw-history-bar-label");
		retry = el.children.find(c => c.className?.includes("dw-history-retry"));
	}
	const pick2019 = lng => {
		map.move(lng);
		reply(take(), 2024, 2019);
		adapter.setIdx(1);
		assert.equal(year(), "2019");
		assert.equal(layer._dwVexColl, "au-x-2019");
	};

	await t.test("a failure keeps the chosen year without claiming it exists here", () => {
		reply(take(), 2024, 2019);
		pick2019(151);
		const redraws = layer.redraws;
		for (const fail of [r => r.onload({ status: 500, responseText: "" }), r => r.ontimeout(),
			r => r.onload({ status: 403, responseText: "" }), r => r.onload({ status: 200, responseText: "{}" })]) {
			map.move(map.lng + 1);
			fail(take());
			assert.equal(adapter.getCount(), 0, "the last place's dates are not offered here");
			assert.equal(label.textContent, "Dates unavailable");
			assert.equal(retry.hidden, false);
			assert.equal(layer._dwVexColl, "au-x-2019");
		}
		assert.equal(layer.redraws, redraws, "no tiles were thrown away");
		retry.click();
		retry.click();
		assert.equal(label.textContent, "Loading…");
		reply(take(), 2025, 2019, 2015);
		assert.equal(year(), "2019");
		assert.equal(layer.redraws, redraws);
		assert.equal(retry.hidden, true);
	});

	await t.test("dates from the last place are marked as unchecked while loading", () => {
		pick2019(160);
		map.move(161);
		assert.equal(label.textContent, "Checking 2019…");
		reply(take(), 2019);
		assert.equal(label.textContent, "2019");
	});

	await t.test("a real empty place has no Retry, and the year returns afterwards", () => {
		pick2019(162);
		map.move(163);
		reply(take());
		assert.equal(label.textContent, "No imagery here");
		assert.equal(retry.hidden, true);
		adapter.retry();
		assert.equal(requests.length, 0);
		map.move(164);
		reply(take(), 2024, 2019);
		assert.equal(year(), "2019");

		adapter.setIdx(0);
		map.move(165);
		take().onerror();
		map.move(165.5);
		reply(take());
		map.move(166);
		reply(take(), 2026, 2024);
		assert.equal(year(), "2026", "the newest view stays newest across a gap");
	});

	await t.test("a failure waits for the user, not for a resync or zoom", () => {
		pick2019(167);
		map.move(168);
		take().onerror();
		ctl._fire("capturechange");
		layer.fire("dw:tileschange");
		map.move(168);
		assert.equal(requests.length, 0);
		assert.equal(label.textContent, "Dates unavailable");
		map.move(169);
		reply(take(), 2024, 2019);
		assert.equal(year(), "2019", "a pan looks again by itself");
	});

	await t.test("returning to a failed place mid-lookup still offers Retry", () => {
		map.move(170);
		take().onerror();
		map.move(171);
		const late = take();
		map.move(170);
		assert.equal(label.textContent, "Dates unavailable");
		reply(late, 2001);
		assert.equal(adapter.getCount(), 0);
		assert.equal(retry.hidden, false);
	});

	await t.test("retries left behind by a pan, hide or re-add are ignored", () => {
		pick2019(172);
		map.move(173);
		take().onerror();
		adapter.retry();
		const panned = take();
		map.move(174);
		reply(take(), 2024, 2019);
		reply(panned, 2001);
		assert.equal(year(), "2019");

		map.move(175);
		take().onerror();
		adapter.retry();
		const hidden = take();
		ctl.remove();
		adapter.retry();
		assert.equal(requests.length, 0, "a hidden layer does not retry");
		ctl.addTo(map);
		const current = take();
		reply(hidden, 2001);
		assert.equal(adapter.getCount(), 0);
		map.move(175);
		assert.equal(requests.length, 0, "the late reply did not clear the new pending lookup");
		reply(current, 2024, 2019);
		assert.equal(year(), "2019", "the chosen year survives hiding the layer");
		assert.equal(layer._dwVexColl, "au-x-2019");
	});

	await t.test("the app gives Wayback the same Retry", () => {
		assert.equal(wayback.canRetry(), false);
		assert.equal(typeof wayback.retry, "function");
	});
	bar.remove();
	ctl.remove();
});
