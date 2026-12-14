import assert from "node:assert/strict";
import { test } from "node:test";
import { QLD_BOUNDS, ROUTE_MAX_TILES, ROUTE_ZOOM, sampleRouteHeights } from "../src/lidar/route-heights.js";
import { TERRAIN_PAD as PAD, TERRAIN_WIDTH as WIDTH } from "../src/lidar/source.js";

const X = 121195, Y = 75600;
const turn = () => new Promise(resolve => setImmediate(resolve));
// The point at pixel (px, py) of tile (x, y).
const at = (px, py, x = X, y = Y) => {
	const n = 2 ** ROUTE_ZOOM;
	return {
		lng: (x + px / 256) / n * 360 - 180,
		lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + py / 256) / n))) * 180 / Math.PI,
	};
};
// A plane continuous across tiles: east 2 m and south 3 m per sample.
const plane = ({ x, y }) => ({
	width: WIDTH,
	heights: Float32Array.from({ length: WIDTH * WIDTH }, (_, i) =>
		2 * ((x - X) * 256 + i % WIDTH - PAD) + 3 * ((y - Y) * 256 + Math.floor(i / WIDTH) - PAD)),
});
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-3, `${actual} is not ${expected}`);

test("heights are interpolated in route order, up to and across tile joins", async () => {
	const calls = [], progress = [], { signal } = new AbortController();
	const source = { load: async (...args) => { calls.push(args); return plane(args[0]); } };
	const spots = [[0, 0], [300, 10.5], [10.25, 20.5], [255.75, 255.75], [256, 0]];
	const heights = await sampleRouteHeights(source, spots.map(([px, py]) => at(px, py)), "Survey", signal,
		(...args) => progress.push(args));
	assert.ok(heights instanceof Float64Array);
	spots.forEach(([px, py], i) => near(heights[i], 2 * px + 3 * py));
	assert.deepEqual(calls.map(([tile]) => tile), [{ x: X, y: Y, z: 17 }, { x: X + 1, y: Y, z: 17 }]);
	assert.ok(calls.every(([, survey, passed]) => survey === "Survey" && passed === signal));
	assert.deepEqual(progress, [[1, 2], [2, 2]]);
});

test("a missing sample is never filled in, and only matters where it has weight", async () => {
	const tile = plane({ x: X, y: Y });
	tile.heights[(PAD + 10) * WIDTH + PAD + 11] = NaN;
	const heights = await sampleRouteHeights({ load: async () => tile },
		[at(10, 10), at(10, 9.5), at(10.5, 10), at(11, 10), at(12, 10)]);
	near(heights[0], 50);
	near(heights[1], 48.5);
	assert.ok(Number.isNaN(heights[2]) && Number.isNaN(heights[3]));
	near(heights[4], 54);
});

test("invalid and out-of-Queensland points are NaN without a request", async () => {
	const [west, south, east, north] = QLD_BOUNDS, mid = { lat: -20, lng: 145 };
	const source = { load: () => assert.fail("nothing should load") };
	const points = [null, {}, { ...mid, lat: NaN }, { ...mid, lng: "145" }, { ...mid, lng: west - 0.01 },
		{ ...mid, lng: east + 0.01 }, { ...mid, lat: south - 0.01 }, { ...mid, lat: north + 0.01 }];
	const heights = await sampleRouteHeights(source, points);
	assert.equal(heights.length, points.length);
	assert.ok(heights.every(Number.isNaN));
	assert.equal((await sampleRouteHeights(source, [])).length, 0);
});

test("a failed tile loses only its own points", async () => {
	const progress = [];
	const heights = await sampleRouteHeights({
		load: async tile => { if (tile.x === X) throw new Error("HTTP 500"); return plane(tile); },
	}, [at(5, 5), at(261, 5)], "latest", undefined, (...args) => progress.push(args));
	assert.ok(Number.isNaN(heights[0]));
	near(heights[1], 537);
	assert.deepEqual(progress.at(-1), [2, 2]);
});

test("loads are bounded, and cancelling rejects and starts no more", async () => {
	const controller = new AbortController(), pending = [], progress = [];
	const source = { load: (tile, _survey, signal) => new Promise((resolve, reject) => {
		pending.push(() => resolve(plane(tile)));
		signal.addEventListener("abort", () => reject(signal.reason));
	}) };
	const result = sampleRouteHeights(source, Array.from({ length: 10 }, (_, i) => at(1, 1, X + i)), "latest",
		controller.signal, done => progress.push(done));
	assert.equal(pending.length, 3);
	pending[0]();
	await turn();
	assert.equal(pending.length, 4);
	controller.abort();
	await assert.rejects(result, { name: "AbortError" });
	await turn();
	assert.equal(pending.length, 4);
	assert.deepEqual(progress, [1]);
	await assert.rejects(sampleRouteHeights(source, [at(1, 1)], "latest", controller.signal), { name: "AbortError" });
	assert.equal(pending.length, 4);
});

test("a huge route is refused before anything loads", async () => {
	let loads = 0;
	const source = { load: async tile => { loads++; return plane(tile); } };
	const route = Array.from({ length: ROUTE_MAX_TILES + 1 }, (_, i) => at(1, 1, X - i));
	await assert.rejects(sampleRouteHeights(source, route), RangeError);
	assert.equal(loads, 0);
	await sampleRouteHeights(source, route.slice(1));
	assert.equal(loads, ROUTE_MAX_TILES);
});
