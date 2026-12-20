import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleClimbProfile, sampleProfileHeights, sampleRouteHeights } from "../src/lidar/route-heights.js";

const X = 121195, Y = 75600;
function point(x, y) {
	const n = 2 ** 17;
	return [(X + x / 256) / n * 360 - 180,
		Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + y / 256) / n))) * 180 / Math.PI];
}

function terrain(value) {
	return { width: 288, heights: new Float32Array(288 * 288).fill(value) };
}

test("corner-aligned slope across padded edges; reuses tiles across parts", async () => {
	const parts = [[point(0, 0), point(255.75, 255.5)], [], [point(256, 256), point(3.25, 4.75)]];
	const original = structuredClone(parts);
	const calls = [], updates = [];
	const { signal } = new AbortController();
	const source = { async load(tile, survey, received) {
		assert.equal(received, signal);
		assert.equal(survey, "locked");
		calls.push(tile);
		const data = terrain(NaN);
		for (let y = 0; y <= 256; y++) for (let x = 0; x <= 256; x++) {
			data.heights[(y + 16) * 288 + x + 16] =
				2 * (x + 256 * (tile.x - X)) - 3 * (y + 256 * (tile.y - Y)) + 0.125;
		}
		return data;
	} };
	const result = await sampleRouteHeights(parts, source, "locked", signal, (...args) => updates.push(args));
	assert.deepEqual(parts, original);
	assert.deepEqual(result, [
		[[...parts[0][0], 0.125], [...parts[0][1], -254.875]], [],
		[[...parts[2][0], -255.875], [...parts[2][1], -7.625]],
	]);
	assert.deepEqual(calls, [{ x: X, y: Y, z: 17 }, { x: X + 1, y: Y + 1, z: 17 }]);
	assert.deepEqual(updates, [[0, 2], [1, 2], [2, 2]]);
});

test("profile samples preserve part starts, gaps and order", async () => {
	const sample = (x, y, partStart = false) => {
		const [lng, lat] = point(x, y), along = Math.hypot(x, y);
		return { lng, lat, partStart, along };
	};
	const samples = [sample(0, 0, true), sample(1, 0), sample(0, 1, true), { lng: 137.7, lat: -26 }];
	const source = { async load(tile) {
		const data = terrain(NaN);
		for (let y = 0; y <= 256; y++) for (let x = 0; x <= 256; x++) {
			data.heights[(y + 16) * 288 + x + 16] =
				2 * (x + 256 * (tile.x - X)) - 3 * (y + 256 * (tile.y - Y)) + 0.125;
		}
		return data;
	} };
	const values = await sampleProfileHeights(samples, source, "locked");
	assert.ok(values instanceof Float64Array);
	assert.equal(values.length, samples.length);
	assert.ok(Math.abs(values[0] - 0.125) < 1e-5);
	assert.ok(Math.abs(values[1] - 2.125) < 1e-5);
	assert.ok(Math.abs(values[2] + 2.875) < 1e-5);
	assert.ok(Number.isNaN(values[3]));
	assert.deepEqual(await sampleProfileHeights([], source, "locked"), new Float64Array());
});

test("only missing samples with positive weight create gaps", async () => {
	const data = terrain(NaN);
	data.heights[16 * 288 + 16] = 0;
	data.heights[16 * 288 + 17] = 4;
	data.heights[17 * 288 + 16] = 8;
	const points = [point(0, 0), point(0.5, 0), point(0, 0.25), point(0.5, 0.5), point(1, 1)];
	const [out] = await sampleRouteHeights([points], { load: async () => data });
	assert.deepEqual(out.map(p => p[2]), [0, 2, 2, null, null]);
});

test("outside bounds needs no tiles; oversized routes fail before loading", async () => {
	const outside = [[137.79, -26], [154.01, -26], [152, -29.26], [152, -8.99]];
	const source = { load: () => assert.fail("unexpected load") };
	const updates = [];
	const [out] = await sampleRouteHeights([outside], source, "latest", undefined, (...args) => updates.push(args));
	assert.deepEqual(out, outside.map(p => [...p, null]));
	assert.deepEqual(updates, [[0, 0]]);
	const long = Array.from({ length: 1001 }, (_, i) => point(-256 * i, 0));
	await assert.rejects(sampleRouteHeights([long], source), RangeError);
});

const route = [[0, 256, 512, 768].map(x => point(x, 0))];

test("climbs keep measured heights and distinguish coverage gaps from failed downloads", async () => {
	const samples = route[0].map(([lng, lat]) => ({ lng, lat }));
	samples.push({ lng: 137.7, lat: -26 });
	const source = { async load({ x }, survey) {
		assert.equal(survey, "locked");
		if (x === X + 1) throw new Error("503");
		return terrain(x === X + 2 ? NaN : x - X);
	} };
	const updates = [];
	const profile = await sampleClimbProfile(samples, source, "locked", undefined,
		(...args) => updates.push(args));
	assert.deepEqual([...profile.values], [0, NaN, NaN, 3, NaN]);
	assert.equal(profile.failed, 1);
	assert.equal(profile.total, 4);
	assert.equal(profile.uncovered, 2);
	assert.deepEqual(updates, [[0, 4], [1, 4], [2, 4], [3, 4], [4, 4]]);
	await assert.rejects(sampleProfileHeights(samples, source, "locked"), /503/,
		"coverage must still distinguish a failed download from a gap");
});

test("climbs stop on cancellation or sustained failure rather than requesting the whole route", async () => {
	const samples = Array.from({ length: 30 }, (_, i) => {
		const [lng, lat] = point(256 * i, 0);
		return { lng, lat };
	});
	let calls = 0;
	await assert.rejects(sampleClimbProfile(samples, { async load() {
		calls++;
		throw new Error("offline");
	} }), /offline/);
	assert.ok(calls < 10);
	const ctrl = new AbortController();
	await assert.rejects(sampleClimbProfile(samples, { async load() {
		ctrl.abort();
		throw new Error("transport stopped");
	} }, "locked", ctrl.signal), { name: "AbortError" });
});

test("a download failure stops the other worker from refilling the queue", async () => {
	const requests = [];
	const source = { load() {
		const request = Promise.withResolvers();
		requests.push(request);
		return request.promise;
	} };
	const result = sampleRouteHeights(route, source);
	assert.equal(requests.length, 2);
	requests[0].reject(new Error("download failed"));
	requests[1].resolve(terrain(10));
	await assert.rejects(result, /download failed/);
	assert.equal(requests.length, 2);
});

test("cancellation reaches both active loads and prevents new requests", async () => {
	const controller = new AbortController();
	let started = 0, aborted = 0;
	const source = { load(tile, survey, signal) {
		started++;
		return new Promise((resolve, reject) => signal.addEventListener("abort", () => {
			aborted++;
			reject(signal.reason);
		}));
	} };
	const run = () => sampleRouteHeights(route, source, "latest", controller.signal);
	const result = run();
	controller.abort();
	await assert.rejects(result, { name: "AbortError" });
	await assert.rejects(run(), { name: "AbortError" });
	assert.equal(started, 2);
	assert.equal(aborted, 2);
});
