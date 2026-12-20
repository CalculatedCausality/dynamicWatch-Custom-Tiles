import assert from "node:assert/strict";
import { test } from "node:test";
import { selectCaptureIndex, VexcelLayerProvider } from "../src/providers/vexcel.js";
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
