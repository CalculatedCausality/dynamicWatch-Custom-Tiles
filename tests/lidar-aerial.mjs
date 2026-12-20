import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { aerialsAt, loadAerial } from "../src/lidar/aerial.js";
import { clearComparison, comparisonStatus, syncComparison } from "../src/lidar/comparison.js";

const tile = { x: 121195, y: 75600, z: 17 };
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
const query = req => new URL(req.url).searchParams;
const list = rows => JSON.stringify({ features: rows.map(attributes => ({ attributes })) });
const turn = () => new Promise(resolve => setImmediate(resolve));

// Stand-in for the browser's PNG decoder.
let size = 257, decoded = 0, closed = 0;
const pixels = new Uint8ClampedArray(257 * 257 * 4);
globalThis.createImageBitmap = async () => {
	decoded++;
	return { width: size, height: size, close() { closed++; } };
};
globalThis.OffscreenCanvas = class {
	getContext() { return { drawImage() {}, getImageData: () => ({ data: pixels }) }; }
};
afterEach(() => { size = 257; delete globalThis.GM_xmlhttpRequest; });

test("projects at a point are listed once, newest first, with readable labels", async () => {
	let sent;
	globalThis.GM_xmlhttpRequest = req => {
		sent = req;
		req.onload({ status: 200, responseText: list([
			{ name: "Brisbane_1994_250cm_9543", year: 1994, capturestart: 769478400000, zorder: 499 },
			{ name: "Gold_Coast_1930_40cm_Historical", year: 1930, capturestart: -1242777600000, zorder: 0 },
			{ name: "Brisbane_LGA_2022_10cm_SISP", year: 2022, capturestart: 1658620800000, zorder: -19 },
			{ name: "Brisbane_CBD_2022_10cm_SISP", year: 2022, capturestart: 1658620800000, zorder: -20 },
			{ name: "Brisbane_2012_12p5cm_SISP_LGA_Aug_Dec", year: 2012, capturestart: 1344038400000, zorder: -10 },
			{ name: "Undated", year: 2015, capturestart: null, zorder: 0 },
			{ name: "Brisbane_1994_250cm_9543", year: 1994, capturestart: 769478400000, zorder: 499 },
		]) });
	};
	const found = await aerialsAt(-27.47, 153.02);
	assert.deepEqual(found.map(a => a.label), ["Brisbane CBD 2022 10 cm", "Brisbane 2022 10 cm", "Undated 2015",
		"Brisbane 2012 12.5 cm Aug Dec", "Brisbane 1994 250 cm", "Gold Coast 1930 40 cm"]);
	assert.equal(found[0].id, "Brisbane_CBD_2022_10cm_SISP");
	assert.equal(sent.anonymous, true);
	assert.deepEqual(JSON.parse(query(sent).get("geometry")), { x: 153.02, y: -27.47 });
	assert.equal(query(sent).get("spatialRel"), "esriSpatialRelIntersects");
	await assert.rejects(aerialsAt(NaN, 153), RangeError);
});

test("pixels are centred on mesh vertices and one project is selected", async () => {
	const sent = [];
	globalThis.GM_xmlhttpRequest = req => { sent.push(req); req.onload({ status: 200, response: png }); };
	closed = 0;
	assert.equal(await loadAerial(tile, "O'Brien_2012"), pixels);
	await loadAerial({ ...tile, x: tile.x + 1 }, "O'Brien_2012");
	await loadAerial({ ...tile, y: tile.y + 1 }, "O'Brien_2012");
	assert.equal(closed, 3);
	const cell = 2 * 20037508.342789244 / 2 ** 17 / 256;
	const [a, right, below] = sent.map(req => query(req).get("bbox").split(",").map(Number));
	const near = (p, q) => assert.ok(Math.abs(p - q) < 1e-5, `${p} != ${q}`);
	near(a[0] + cell / 2, -20037508.342789244 + tile.x * 256 * cell); // vertex 0
	near(a[3] - cell / 2, 20037508.342789244 - tile.y * 256 * cell);
	near(a[2] - a[0], 257 * cell);
	near(a[3] - a[1], 257 * cell);
	near(a[2] - cell / 2, right[0] + cell / 2); // vertex 256 is the neighbour's 0
	near(a[1] + cell / 2, below[3] - cell / 2);
	assert.equal(query(sent[0]).get("size"), "257,257");
	assert.equal(query(sent[0]).get("format"), "png32");
	assert.equal(JSON.parse(query(sent[0]).get("mosaicRule")).where, "name='O''Brien_2012'");
	assert.ok(sent.every(req => req.anonymous && req.responseType === "arraybuffer"));
	await assert.rejects(loadAerial(tile, ""), RangeError);
	await assert.rejects(loadAerial({ x: -1, y: 0, z: 3 }, "A"), RangeError);
});

test("at most four requests run; queued and active ones cancel", async () => {
	const sent = [], controllers = Array.from({ length: 7 }, () => new AbortController());
	let aborted = 0;
	globalThis.GM_xmlhttpRequest = req => { sent.push(req); return { abort() { aborted++; } }; };
	const loads = controllers.map((c, i) => loadAerial({ ...tile, x: tile.x + i }, "A", c.signal));
	assert.equal(sent.length, 4);
	controllers[5].abort(); // queued: never sent
	await assert.rejects(loads[5], { name: "AbortError" });
	assert.equal(aborted, 0);
	controllers[0].abort(); // active: frees its slot
	await assert.rejects(loads[0], { name: "AbortError" });
	assert.equal(aborted, 1);
	assert.equal(sent.length, 5);
	sent[0].onload({ status: 200, response: png }); // late reply must not free a slot twice
	await turn();
	assert.equal(sent.length, 5);
	sent[1].onload({ status: 200, response: png });
	controllers[1].abort(); // during decoding
	await assert.rejects(loads[1], { name: "AbortError" });
	assert.equal(sent.length, 6);
	for (const req of sent.slice(2)) req.onload({ status: 200, response: png });
	await Promise.all([2, 3, 4, 6].map(i => loads[i]));
	await assert.rejects(loadAerial(tile, "A", controllers[0].signal), { name: "AbortError" });
	assert.equal(sent.length, 6);
});

test("service errors and unexpected images reject without holding a slot", async () => {
	const error = JSON.stringify({ error: { message: "Bad rule" } });
	const reply = r => { globalThis.GM_xmlhttpRequest = req => { r === null ? req.onerror() : req.onload(r); }; };
	for (const [r, reason] of [
		[undefined, /Queensland aerials: empty response/],
		[null, /network/], [{ status: 503 }, /HTTP 503/], [{ status: 200, response: null }, /no image/],
		[{ status: 200, response: new TextEncoder().encode(error).buffer }, /Bad rule/],
	]) {
		reply(r);
		await assert.rejects(loadAerial(tile, "A"), reason);
	}
	reply({ status: 200, responseText: error });
	await assert.rejects(aerialsAt(-27, 153), /Bad rule/);
	reply({ status: 200, responseText: "{}" });
	await assert.rejects(aerialsAt(-27, 153), /unexpected project list/);
	reply({ status: 200, response: png });
	size = 256;
	await assert.rejects(loadAerial(tile, "A"), /wrong image size/);
	size = 257;
	assert.equal(await loadAerial(tile, "A"), pixels);
});

test("decoded tiles are reused per project and position, least recently used dropped first", async () => {
	let sent = 0;
	globalThis.GM_xmlhttpRequest = req => { sent++; req.onload({ status: 200, response: png }); };
	const at = (i, id = "LRU", z = 17) => loadAerial({ x: i, y: 1, z }, id);
	const fetches = async (load, count, why) => {
		const before = sent;
		assert.equal(await load(), pixels);
		assert.equal(sent - before, count, why);
	};
	await fetches(() => at(0), 1, "first load");
	await fetches(() => at(0), 0, "repeat");
	await fetches(() => at(0, "Other"), 1, "another project");
	await fetches(() => at(0, "LRU", 16), 1, "another zoom");
	await fetches(() => loadAerial({ x: 0, y: 2, z: 17 }, "LRU"), 1, "another row");

	const cancelled = AbortSignal.abort();
	await assert.rejects(loadAerial({ x: 0, y: 1, z: 17 }, "LRU", cancelled), { name: "AbortError" });

	for (let i = 0; i < 80; i++) await at(i); // fills the cache
	await fetches(() => at(0), 0, "oldest tile still held, now newest");
	await fetches(() => at(80), 1, "one over the limit");
	await fetches(() => at(0), 0, "recently used tile kept");
	await fetches(() => at(2), 0, "only one tile dropped");
	await fetches(() => at(1), 1, "least recently used tile dropped");
});

test("failed and cancelled loads are not cached", async () => {
	const load = signal => loadAerial(tile, "Uncached", signal);
	let sent = 0, response = null;
	globalThis.GM_xmlhttpRequest = req => { sent++; req.onload({ status: 200, response }); };
	await assert.rejects(load(), /no image/);
	response = png;
	size = 256;
	await assert.rejects(load(), /wrong image size/);
	size = 257;
	const controller = new AbortController();
	const decoding = load(controller.signal);
	controller.abort();
	await assert.rejects(decoding, { name: "AbortError" });
	assert.equal(await load(), pixels);
	assert.equal(sent, 4);
	await load();
	assert.equal(sent, 4);
});

test("concurrent loads of one project and tile share a request and a decode", async () => {
	const sent = [];
	globalThis.GM_xmlhttpRequest = req => { sent.push(req); return { abort() {} }; };
	decoded = 0;
	const loads = [loadAerial(tile, "Shared"), loadAerial({ ...tile }, "Shared"), loadAerial(tile, "Shared")];
	const others = [loadAerial(tile, "Shared too"), loadAerial({ ...tile, x: tile.x + 1 }, "Shared")];
	assert.equal(sent.length, 3); // one shared, two that differ
	sent[0].onload({ status: 200, response: png });
	const late = loadAerial(tile, "Shared"); // joins while decoding
	assert.deepEqual(await Promise.all([...loads, late]), [pixels, pixels, pixels, pixels]);
	assert.equal(decoded, 1);
	for (const req of sent.slice(1)) req.onload({ status: 200, response: png });
	await Promise.all(others);
	assert.equal(sent.length, 3);
	assert.equal(decoded, 3);
});

test("a shared load cancels per caller and stops at once with its last one", async () => {
	const sent = [];
	let aborted = 0;
	globalThis.GM_xmlhttpRequest = req => { sent.push(req); return { abort() { aborted++; } }; };
	const load = (c, id = "Cancel") => loadAerial(tile, id, c?.signal);
	const [a, b, c, d] = Array.from({ length: 4 }, () => new AbortController());

	const first = load(a), second = load(b);
	a.abort(); // the caller that started the request leaves
	await assert.rejects(first, { name: "AbortError" });
	assert.equal(aborted, 0);
	const third = load(c); // still joins the running request
	assert.equal(sent.length, 1);
	c.abort();
	await assert.rejects(third, { name: "AbortError" });
	assert.equal(aborted, 0);
	b.abort(); // last one: no delay
	assert.equal(aborted, 1);
	await assert.rejects(second, { name: "AbortError" });

	const fresh = load(d), steady = load();
	assert.equal(sent.length, 2); // never joins the cancelled request
	sent[0].onload({ status: 200, response: png }); // late reply is ignored
	sent[1].onload({ status: 200, response: png });
	d.abort(); // during decoding, with one caller left
	await assert.rejects(fresh, { name: "AbortError" });
	assert.equal(await steady, pixels);
	assert.equal(await load(), pixels); // cached for the next caller
	assert.equal(sent.length, 2);
});

test("a queued shared load is dropped only when every caller has gone", async () => {
	const sent = [];
	globalThis.GM_xmlhttpRequest = req => { sent.push(req); return { abort() {} }; };
	const busy = [1, 2, 3, 4].map(i => loadAerial({ ...tile, x: tile.x + i }, "Queue"));
	const controllers = Array.from({ length: 4 }, () => new AbortController());
	const [goneA, goneB, left, kept] = controllers.map((c, i) => loadAerial(tile, i < 2 ? "Gone" : "Kept", c.signal));
	assert.equal(sent.length, 4);
	controllers.slice(0, 3).forEach(c => c.abort());
	for (const load of [goneA, goneB, left]) await assert.rejects(load, { name: "AbortError" });
	for (const req of sent.slice()) req.onload({ status: 200, response: png });
	await Promise.all(busy);
	assert.equal(sent.length, 5);
	assert.match(query(sent[4]).get("mosaicRule"), /Kept/);
	sent[4].onload({ status: 200, response: png });
	assert.equal(await kept, pixels);
});

test("a shared failure reaches every caller and the next load tries again", async () => {
	const sent = [];
	globalThis.GM_xmlhttpRequest = req => { sent.push(req); return { abort() {} }; };
	const pair = () => [loadAerial(tile, "Failing"), loadAerial(tile, "Failing")];
	const network = pair();
	assert.equal(sent.length, 1);
	sent[0].onload({ status: 503 });
	for (const load of network) await assert.rejects(load, /HTTP 503/);
	const decoding = pair();
	assert.equal(sent.length, 2);
	size = 256;
	sent[1].onload({ status: 200, response: png });
	for (const load of decoding) await assert.rejects(load, /wrong image size/);
	size = 257;
	const retry = pair();
	assert.equal(sent.length, 3);
	sent[2].onload({ status: 200, response: png });
	assert.deepEqual(await Promise.all(retry), [pixels, pixels]);
});

test("a photo or survey covering only part of a tile's terrain is reported in 2D and 3D", async () => {
	const PARTIAL = "Partial coverage · gaps show terrain only";
	globalThis.GM_xmlhttpRequest = req => req.onload({ status: 200, response: png });
	const heights = gap => {
		const data = { width: 288, step: 1, heights: new Float32Array(288 * 288).fill(100) };
		for (let i = 0; i < data.heights.length; i++) if (gap(i % 288 - 16, Math.floor(i / 288) - 16)) data.heights[i] = NaN;
		return data;
	};
	const none = () => false, one = (x, y) => x === 255 && y === 255, margin = (x, y) => x < 0 || y > 255;
	let id = 0;
	async function status(comparison, terrain, gap, flat) {
		for (let i = 0; i < 257 * 257; i++) pixels[i * 4 + 3] = gap(i % 257, Math.floor(i / 257)) ? 0 : 255;
		const ground = heights(terrain), old = heights(gap);
		const source = { load: async (_, survey) => survey === "old" ? old : ground };
		const at = flat ? { ...tile, data: ground } : { ...tile };
		await new Promise(resolve => syncComparison(null, source, at,
			{ comparison, survey: "new", reference: "old", aerial: "Edge " + id++ }, resolve));
		const text = comparisonStatus([at]);
		clearComparison(at);
		return text;
	}
	try {
		for (const comparison of ["aerial", "difference"]) for (const flat of [true, false]) {
			const why = `${comparison} ${flat ? "2D" : "3D"}`;
			assert.equal(await status(comparison, none, none, flat), "", why + " complete");
			assert.equal(await status(comparison, none, (x) => x > 100, flat), PARTIAL, why + " half covered");
			assert.equal(await status(comparison, none, one, flat), PARTIAL, why + " last drawn pixel");
			assert.equal(await status(comparison, none, () => true, flat), PARTIAL, why + " uncovered");
			assert.equal(await status(comparison, none, margin, flat), "", why + " gap outside the drawn tile");
			assert.equal(await status(comparison, one, one, flat), "", why + " no terrain there either");
		}
	} finally { pixels.fill(0); }
});
