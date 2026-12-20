import assert from "node:assert/strict";
import { test } from "node:test";
import { WaybackLayerProvider } from "../src/providers/wayback.js";
import { QldHistoricalLayerProvider } from "../src/providers/qld-imagery.js";

function events() {
	const map = {};
	return {
		on(name, fn) { (map[name] ||= []).push(fn); return this; },
		once(name, fn) { (map[name] ||= []).push(fn); return this; },
		fire(name) { for (const fn of map[name] || []) fn.call(this); return this; },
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
