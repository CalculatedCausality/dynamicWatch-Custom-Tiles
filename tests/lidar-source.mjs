import assert from "node:assert/strict";
import { test } from "node:test";
import { createTerrainSource, surveysAt } from "../src/lidar/source.js";
import { terrainTiff } from "./lidar-fixture.mjs";
import { renderTerrain } from "../src/lidar/relief.js";

const tile = { x: 121195, y: 75600, z: 17 };
test("survey lookup, locked heights, gaps and matching edges", async () => {
	const source = createTerrainSource();
	const calls = [];
	globalThis.GM_xmlhttpRequest = req => {
		assert.ok(req.anonymous);
		const query = new URL(req.url).searchParams;
		calls.push(query);
		if (query.has("bbox")) req.onload({ status: 200, response: terrainTiff(req.url) });
		else req.onload({ status: 200, responseText: JSON.stringify(query.has("returnIdsOnly")
			? { objectIds: [72, 88] }
			: { features: [2014, 2022, 2014].map(year => ({ attributes: { name: `Example_${year}_LGA`, year } })) }) });
	};
	const years = await surveysAt(-26.63, 152.87);
	assert.deepEqual(years.map(s => s.label), ["Example 2022", "Example 2014"]);
	const [a, b] = await Promise.all([tile, { ...tile, x: tile.x + 1 }].map(t => source.load(t, years[0].id)));
	assert.equal(calls.length, 4);
	assert.deepEqual(JSON.parse(calls.at(-1).get("mosaicRule")).lockRasterIds, [72, 88]);
	assert.equal(calls.at(-1).get("interpolation"), "RSP_BilinearInterpolation");
	assert.ok(Number.isNaN(a.heights[0]));
	for (let i = 16; i <= 272; i++) assert.equal(a.heights[i * 288 + 272], b.heights[i * 288 + 16]);
	for (const mode of ["shade", "relief", "slope"]) {
		const [left, right] = [a, b].map(t => renderTerrain(t, { mode }, true));
		for (let row = 0; row <= 256; row++) {
			const offset = row * 257 * 4;
			assert.deepEqual(left.slice(offset + 1024, offset + 1028), right.slice(offset, offset + 4));
		}
	}
	await source.load(tile);
	assert.equal(calls.at(-1).has("mosaicRule"), false);
});

test("shared requests detach independently; clear cancels queued and active work", async () => {
	const source = createTerrainSource(), signal = new AbortController(), requests = [];
	let aborted = 0;
	globalThis.GM_xmlhttpRequest = req => {
		requests.push(req);
		return { abort() { aborted++; } };
	};
	const first = source.load(tile, "latest", signal.signal), second = source.load(tile);
	signal.abort();
	await assert.rejects(first, { name: "AbortError" });
	assert.equal(aborted, 0);
	assert.equal(requests.length, 1);
	requests[0].onload({ status: 200, response: terrainTiff(requests[0].url) });
	assert.equal(await second, await source.load(tile));
	const more = Array.from({ length: 12 }, (_, i) => source.load({ ...tile, y: tile.y + i + 1 }));
	assert.equal(requests.length, 5);
	source.clear();
	await Promise.all(more.map(p => assert.rejects(p, { name: "AbortError" })));
	assert.equal(aborted, 4);
});

test("a returning edge tile reuses an active download; abandoned work still stops", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const source = createTerrainSource(), requests = [];
	let aborted = 0;
	globalThis.GM_xmlhttpRequest = req => {
		requests.push(req);
		return { abort() { aborted++; } };
	};
	const leave = async () => {
		const ctrl = new AbortController();
		const result = source.load(tile, "latest", ctrl.signal);
		ctrl.abort();
		await assert.rejects(result, { name: "AbortError" });
	};
	await leave();
	t.mock.timers.tick(100);
	const reused = source.load(tile);
	t.mock.timers.tick(400);
	assert.equal(aborted, 0);
	assert.equal(requests.length, 1);
	requests[0].onload({ status: 200, response: terrainTiff(requests[0].url) });
	await reused;
	source.clear();
	await leave();
	t.mock.timers.tick(400);
	assert.equal(aborted, 1);
});

test("bad heights are retried; least recently used tiles expire", async () => {
	const source = createTerrainSource();
	let calls = 0;
	globalThis.GM_xmlhttpRequest = req => {
		calls++;
		const bytes = terrainTiff(req.url);
		if (calls === 1) new Float64Array(bytes, 168)[3] += 1;
		req.onload({ status: 200, response: calls === 2 ? bytes.slice(0, 300) : bytes });
	};
	await assert.rejects(source.load(tile), /does not match/);
	await assert.rejects(source.load(tile), /truncated/);
	for (let i = 0; i < 81; i++) await source.load({ ...tile, x: tile.x + i });
	await source.load(tile);
	assert.equal(calls, 84);
});
