// Mapbox terrain and overlay tiles, encoded and decoded by offline Chromium.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";
import {
	_dwTileBlobs, cacheTileBlob, dwRegisterMbLayer, dwUnregisterMbLayer, prepareTerrainTiles,
} from "../src/bridge/mapbox-tile-bridge.js";

const skip = !existsSync(chromium.executablePath()) && "Chromium unavailable";
let browser, page;
before(async () => {
	if (skip) return;
	const { outputFiles: [{ text }] } = await build({
		stdin: {
			contents: `export * from "./src/lidar/mapbox.js";
				export { prepareTracks, renderTerrain } from "./src/lidar/relief.js";
				export { createTerrainSource } from "./src/lidar/source.js";
				export { terrainTiff } from "./tests/lidar-fixture.mjs";`,
			resolveDir: fileURLToPath(new URL("..", import.meta.url)),
		},
		bundle: true, write: false, format: "iife", globalName: "lidar",
	});
	browser = await chromium.launch();
	page = await browser.newPage();
	await page.route("**/*", r => r.abort());
	await page.evaluate(code => {
		(0, eval)(code + ";globalThis.lidar = lidar");
		globalThis.decode = async png => {
			const bitmap = await createImageBitmap(new Blob([png], { type: "image/png" }));
			const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
			ctx.drawImage(bitmap, 0, 0);
			return { width: bitmap.width, height: bitmap.height, px: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
		};
		globalThis.metres = (px, x, y) => {
			const o = (y * 256 + x) * 4;
			return -10000 + (px[o] * 65536 + px[o + 1] * 256 + px[o + 2]) * 0.1;
		};
		// Heights from a function of the pixel position; null is a gap.
		globalThis.ground = f => ({
			width: 288, step: 1,
			heights: Float32Array.from({ length: 288 * 288 }, (_, i) => f(i % 288 - 16, Math.floor(i / 288) - 16) ?? NaN),
		});
		globalThis.hill = (x, y) => 900 * Math.sin(x / 40) * Math.cos(y / 30) + 700;
		globalThis.same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
		globalThis.settings = { survey: "new", mode: "shade", comparison: "none", blend: 100 };
		globalThis.at = { x: 121195, y: 75600, z: 17 };
	}, text);
});
after(() => browser?.close());

test("Lost Tracks shares real worker results, skips abandoned tiles and preserves the mask", { skip }, async () => {
	const result = await page.evaluate(async () => {
		const Original = Worker;
		let sent = 0, returned = 0;
		window.Worker = class extends Original {
			postMessage(...args) {
				sent++;
				this.addEventListener("message", () => returned++, { once: true });
				super.postMessage(...args);
			}
		};
		try {
			const data = ground((x, y) => {
				const d = Math.abs(y - 100);
				return 300 - Math.sign(y - 100) * (d <= 2 ? 0 : Math.min((d - 2) * 0.8, d * 0.4));
			});
			const opts = { ...settings, tracks: true };
			const expected = lidar.renderTerrain(structuredClone(data), opts);
			const ctrl = new AbortController(), other = new AbortController();
			const first = lidar.prepareTracks(data, ctrl.signal);
			const abandoned = lidar.prepareTracks(structuredClone(data), other.signal);
			other.abort();
			await Promise.all([first, abandoned, lidar.prepareTracks(data, ctrl.signal)]);
			const png = await lidar.reliefPng(null, { load: async () => data }, at, opts, ctrl.signal, () => {});
			return { sent, returned, match: same((await decode(png)).px, expected),
				marked: expected.some((v, i) => i % 4 === 0 && v === 255 && expected[i + 1] === 0) };
		} finally { window.Worker = Original; }
	});
	assert.deepEqual(result, { sent: 1, returned: 1, match: true, marked: true });
});

test("the native loader never receives a placeholder DEM or a cancelled request", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] }); // delayed revocation must not hold node open
	const layer = {}, calls = [];
	const source = { loadTile(tile, done) { calls.push(tile.tileID.canonical.x); done(); } };
	const pending = new Map();
	const key = dwRegisterMbLayer(layer, (z, x, y, signal) =>
		new Promise(resolve => pending.set(x, { signal, resolve })));
	prepareTerrainTiles(source, key);
	const tile = x => ({ tileID: { canonical: { x, y: 1, z: 12 } } });
	const load = t => new Promise(resolve => source.loadTile(t, resolve));
	const cancelled = tile(1), removed = tile(2);
	const missing = load(tile(3)), loaded = load(tile(4));
	source.loadTile(cancelled, assert.fail);
	source.loadTile(removed, assert.fail);
	await Promise.resolve();
	assert.deepEqual(calls, []);
	cancelled.request.cancel();
	pending.get(3).resolve(null);
	pending.get(4).resolve(new Uint8Array([1]));
	assert.equal((await missing).status, 404);
	await loaded;
	await load(tile(4));
	source.onRemove();
	for (const x of [1, 2]) {
		assert.equal(pending.get(x).signal.aborted, true);
		pending.get(x).resolve(new Uint8Array([1]));
	}
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(calls, [4, 4]);
	dwUnregisterMbLayer(layer);
});

test("unregistering retires only that layer's tiles and revokes them after in-flight reads", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const revoked = [];
	t.mock.method(URL, "revokeObjectURL", url => revoked.push(url));
	// Register until one key is a prefix of another, such as lyr1 and lyr10.
	const layers = [];
	let short, long;
	while (!long) {
		const layer = {};
		dwRegisterMbLayer(layer, () => null);
		layers.push(layer);
		short = layers.find(l => l !== layer && layer._dwMbKey.startsWith(l._dwMbKey));
		if (short) long = layer;
	}
	const gone = short._dwMbKey, kept = `${long._dwMbKey}/12/1/1`;
	const bytes = new Uint8Array([1]);
	for (const id of [`${gone}/12/1/1`, kept, `${gone}/12/2/1`]) cacheTileBlob(id, bytes);
	const urls = [1, 2].map(x => _dwTileBlobs.get(`${gone}/12/${x}/1`)), keptUrl = _dwTileBlobs.get(kept);
	dwUnregisterMbLayer(short);
	assert.deepEqual([..._dwTileBlobs], [[kept, keptUrl]]);
	cacheTileBlob(`${gone}/12/3/1`, bytes); // a late overlay fetch
	assert.deepEqual([..._dwTileBlobs.keys()], [kept]);
	t.mock.timers.tick(29_999);
	assert.deepEqual(revoked, []);
	t.mock.timers.tick(1);
	assert.deepEqual(revoked, urls);

	// 600 live tiles fit: the dead ones no longer take up room.
	for (let x = 2; x <= 600; x++) cacheTileBlob(`${long._dwMbKey}/12/${x}/1`, bytes);
	assert.equal(_dwTileBlobs.get(kept), keptUrl);
	cacheTileBlob(`${long._dwMbKey}/12/601/1`, bytes);
	assert.equal(_dwTileBlobs.has(kept), false);
	assert.equal(_dwTileBlobs.size, 600);
	for (const layer of layers) dwUnregisterMbLayer(layer);
	assert.equal(_dwTileBlobs.size, 0);
});

test("heights arriving after their layer is unregistered fail without reaching the loader", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const layer = {}, calls = [], pending = new Map();
	const source = { loadTile(tile, done) { calls.push(tile.tileID.canonical.x); done(); } };
	const key = dwRegisterMbLayer(layer, (z, x) => new Promise(resolve => pending.set(x, resolve)));
	prepareTerrainTiles(source, key);
	const tile = x => ({ tileID: { canonical: { x, y: 1, z: 12 } } });
	const load = x => new Promise(resolve => source.loadTile(tile(x), resolve));
	const cached = load(1), late = load(2), cancelled = tile(3);
	source.loadTile(cancelled, assert.fail);
	await Promise.resolve();
	pending.get(1)(new Uint8Array([1]));
	assert.equal(await cached, undefined);
	dwUnregisterMbLayer(layer);
	cancelled.request.cancel();
	for (const x of [2, 3]) pending.get(x)(new Uint8Array([1]));
	assert.equal((await late).status, 404);
	assert.equal((await load(1)).status, 404); // retired, so it cannot be read again
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(calls, [1]);
	assert.equal(_dwTileBlobs.size, 0);
});

test("heights decode to the decimetre, including below sea level", { skip }, async () => {
	const got = await page.evaluate(async () => {
		const data = ground(hill);
		const png = await lidar.elevationPng(data);
		const { width, height, px } = await decode(png);
		let worst = 0, opaque = true, low = Infinity;
		for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
			const h = metres(px, x, y);
			low = Math.min(low, h);
			worst = Math.max(worst, Math.abs(h - hill(x, y)));
			opaque &&= px[(y * 256 + x) * 4 + 3] === 255;
		}
		return { buffer: png instanceof ArrayBuffer, width, height, worst, opaque, low };
	});
	assert.ok(got.buffer && got.opaque);
	assert.deepEqual([got.width, got.height], [256, 256]);
	assert.ok(got.low < -100, `fixture never went below sea level: ${got.low}`);
	assert.ok(got.worst <= 0.0502, `worst error ${got.worst} m`);
});

test("gaps take the nearest ground, shared heights stay untouched, empty tiles give null", { skip }, async () => {
	const got = await page.evaluate(async () => {
		// A hole between 100 m and 200 m ground, and a corner only the margin reaches.
		const data = ground((x, y) => x >= 50 && x < 70 && y >= 40 && y < 200 || x < 8 && y >= 0 && y < 8 ? null : x < 60 ? 100 : 200);
		const before = data.heights.slice();
		const { px } = await decode(await lidar.elevationPng(data));
		let low = Infinity;
		for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) low = Math.min(low, metres(px, x, y));
		return {
			low, left: metres(px, 52, 120), right: metres(px, 67, 120), corner: metres(px, 0, 0),
			untouched: data.heights.every((v, i) => Object.is(v, before[i])),
			empty: await lidar.elevationPng(ground(() => null)),
			margin: await lidar.elevationPng(ground(x => x < 0 ? 5 : null)),
		};
	});
	for (const key of ["low", "left", "corner"]) assert.ok(Math.abs(got[key] - 100) < 1e-6, `${key} ${got[key]}`);
	assert.ok(Math.abs(got.right - 200) < 1e-6);
	assert.ok(got.untouched);
	assert.equal(got.empty, null);
	assert.equal(got.margin, null);
});

test("the overlay matches the flat map and leaves gaps clear", { skip }, async () => {
	const got = await page.evaluate(async () => {
		const data = ground((x, y) => x >= 50 && x < 70 && y > 40 ? null : hill(x, y)), said = [];
		const source = { load: async () => data };
		const { width, height, px } = await decode(await lidar.reliefPng(null, source, at, settings, new AbortController().signal, (...s) => said.push(s)));
		return { width, height, said, same: same(px, lidar.renderTerrain(data, settings)),
			gap: px[(100 * 256 + 60) * 4 + 3] };
	});
	assert.deepEqual(got, { width: 256, height: 256, said: [], same: true, gap: 0 });
});

test("empty survey tiles skip Lost Tracks and share a transparent colour tile, never a DEM", { skip }, async () => {
	const got = await page.evaluate(async () => {
		const send = Worker.prototype.postMessage, encode = OffscreenCanvas.prototype.convertToBlob;
		let analyses = 0, encodes = 0;
		Worker.prototype.postMessage = function (...args) { analyses++; return send.apply(this, args); };
		OffscreenCanvas.prototype.convertToBlob = function (...args) { encodes++; return encode.apply(this, args); };
		try {
			const source = { load: async () => ground((x, y) => y >= 256 ? 100 : null) };
			const opts = { ...settings, tracks: true, mode: "relief", comparison: "sheet" };
			const leaving = new AbortController(), staying = new AbortController(), said = [];
			const load = (i, ctrl) => lidar.reliefPng(null, source, { ...at, x: at.x + i }, opts, ctrl.signal, text => said.push(text));
			const cancelled = load(0, leaving).catch(e => e.name);
			const other = load(1, staying);
			// Both loads have received the empty data and are awaiting the PNG.
			queueMicrotask(() => leaving.abort());
			const png = await other;
			const { width, height, px } = await decode(png);
			const again = await load(2, staying);
			return { analyses, encodes, said, width, height, clear: px.every(v => !v), cancelled: await cancelled,
				shared: png === again,
				dem: await lidar.elevationPng(await source.load()) };
		} finally {
			Worker.prototype.postMessage = send;
			OffscreenCanvas.prototype.convertToBlob = encode;
		}
	});
	assert.deepEqual(got, { analyses: 0, encodes: 1, said: [], width: 256, height: 256, clear: true,
		cancelled: "AbortError", shared: true, dem: null });
});

test("a slow comparison holds back only the overlay; failures still draw terrain", { skip }, async () => {
	const got = await page.evaluate(async () => {
		const data = ground(hill), old = ground((x, y) => hill(x, y) - 5), { signal } = new AbortController();
		const compare = { ...settings, comparison: "difference", reference: "old" };
		let release, done = false;
		const source = { load: (_, survey) => survey === "new" ? Promise.resolve(data) : new Promise((resolve, reject) => { release = { resolve, reject }; }) };
		const draw = async finish => {
			const said = [];
			done = false;
			const live = { ...compare };
			const job = lidar.reliefPng(null, source, at, live, signal, (...s) => said.push(s)).then(png => { done = true; return png; });
			const elevation = await lidar.elevationPng(await source.load(at, "new"));
			const early = done || !elevation;
			live.mode = "slope"; // the panel must not change a tile half drawn
			finish();
			return { early, said, px: (await decode(await job)).px };
		};
		const good = await draw(() => release.resolve(old));
		const bad = await draw(() => release.reject(new Error("down")));
		return {
			early: good.early || bad.early, said: [good.said, bad.said],
			compared: same(good.px, lidar.renderTerrain(data, compare, false, { reference: { data: old } })),
			plain: same(bad.px, lidar.renderTerrain(data, compare)), differ: !same(good.px, bad.px),
		};
	});
	assert.deepEqual(got, {
		early: false, said: [[], [["Comparison failed · terrain only on affected tiles", true]]],
		compared: true, plain: true, differ: true,
	});
});

test("3D comparison reports gaps over drawn ground without loading the main survey twice", { skip }, async () => {
	const got = await page.evaluate(async () => {
		const rows = [];
		for (const start of [100, 200]) {
			const reads = [], said = [];
			const source = { load: async (_, survey) => {
				reads.push(survey);
				return ground((x, y) => x >= (survey === "old" ? start : 200) ? null : hill(x, y));
			} };
			await lidar.reliefPng(null, source, at, { ...settings, comparison: "difference", reference: "old" },
				new AbortController().signal, (...s) => said.push(s));
			rows.push({ reads, said });
		}
		return rows;
	});
	assert.deepEqual(got, [
		{ reads: ["new", "old"], said: [["Partial coverage · gaps show terrain only", false]] },
		{ reads: ["new", "old"], said: [] },
	]);
});

test("failed heights are reported; cancelling is quiet and stops the comparison", { skip }, async () => {
	const got = await page.evaluate(async () => {
		const said = [], status = (...s) => said.push(s);
		const failed = await lidar.reliefPng(null, { load: async () => { throw new Error("HTTP 500"); } }, at, settings,
			new AbortController().signal, status).catch(e => e.message);
		const reports = said.splice(0);
		const abort = new AbortController();
		let inner;
		const source = { load: async (_, survey, signal) => {
			if (survey === "new") return ground(hill);
			inner = signal;
			setTimeout(() => abort.abort());
			return new Promise(() => {});
		} };
		const cancelled = await lidar.reliefPng(null, source, at, { ...settings, comparison: "difference", reference: "old" },
			abort.signal, status).catch(e => e.name);
		return { failed, reports, cancelled, stopped: inner.aborted, quiet: !said.length };
	});
	assert.deepEqual(got, {
		failed: "HTTP 500", reports: [["LiDAR tile failed · retry or choose another survey", true]], cancelled: "AbortError", stopped: true, quiet: true,
	});
});

test("discarding a 3D view cancels its photo and road queues without dispatching them", { skip }, async () => {
	const got = await page.evaluate(async () => {
		const sent = [], stopped = [], said = [];
		const original = window.GM_xmlhttpRequest;
		window.GM_xmlhttpRequest = req => {
			const kind = req.url.includes("/RoadsAndTracks/") ? "roads" : "photo";
			sent.push(kind);
			return { abort: () => stopped.push(kind) };
		};
		try {
			const opts = { ...settings, tracks: true, hideRoads: true, comparison: "aerial", aerial: "photo" };
			const data = ground(hill), source = { load: async () => data };
			const controllers = Array.from({ length: 12 }, () => new AbortController());
			const loads = controllers.map(({ signal }, i) => lidar.reliefPng(null, source,
				{ ...at, x: at.x + i * 4 }, opts, signal, text => said.push(text)).catch(e => e.name));
			await new Promise(resolve => setTimeout(resolve, 0));
			const active = sent.slice();
			for (const c of controllers) c.abort();
			const cancelled = (await Promise.all(loads)).filter(v => v === "AbortError").length;
			return { active, sent, stopped, cancelled, said };
		} finally { window.GM_xmlhttpRequest = original; }
	});
	assert.deepEqual(got.active.sort(), ["photo", "photo", "photo", "photo", "roads", "roads"]);
	assert.deepEqual(got.sent.sort(), got.active);
	assert.deepEqual(got.stopped.sort(), got.active);
	assert.equal(got.cancelled, 12);
	assert.deepEqual(got.said, []);
});

test("real source tiles share heights along their join", { skip }, async () => {
	const worst = await page.evaluate(async () => {
		globalThis.GM_xmlhttpRequest = req => { req.onload({ status: 200, response: lidar.terrainTiff(req.url) }); };
		const source = lidar.createTerrainSource();
		const [a, b] = await Promise.all([at, { ...at, x: at.x + 1 }].map(t => source.load(t)));
		const { px } = await decode(await lidar.elevationPng(b));
		// The sample just past a's last pixel is b's first.
		return Math.max(...Array.from({ length: 256 }, (_, y) => Math.abs(metres(px, 0, y) - a.heights[(y + 16) * 288 + 272])));
	});
	assert.ok(worst <= 0.0502, `join error ${worst} m`);
});
