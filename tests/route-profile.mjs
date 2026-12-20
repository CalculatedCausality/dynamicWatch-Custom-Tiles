// Run with `node --test tests/route-profile.mjs`; source modules only, no network.
// The route's sampled elevation profile, and how POI waypoints are named.
import test from "node:test";
import assert from "node:assert/strict";
import { measureRoute, routeParts } from "../src/utils/route-geometry.js";
import { resampleRoute, smoothElevations } from "../src/utils/route-profile.js";
import {
	decodeTerrarium, fetchRouteElevations, sampleTile, tilePosition,
} from "../src/providers/route-elevation.js";
import { findClimbs } from "../src/utils/route-features.js";
import { RoutePoiController, waypointLabel } from "../src/providers/route-pois.js";

const north = (km) => [0, km / 111.195];
const route = (...km) => measureRoute(routeParts([km.map(north)]));
const near = (actual, expected, tolerance, label) =>
	assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected} (±${tolerance})`);

test("routes resample every 50 m, continuing distance across separate parts", () => {
	const samples = resampleRoute(route(0, 1));
	assert.equal(samples.length, 21);
	near(samples[20].along, 1000, 1, "last sample at the end");
	near(samples[10].lat, north(0.5)[1], 1e-7, "interpolated position");
	assert.deepEqual(samples.filter((s) => s.partStart).length, 1);
	const split = resampleRoute(measureRoute(routeParts([[north(0), north(0.12)], [[1, 0], [1, north(0.1)[1]]]])));
	assert.deepEqual(split.map((s) => Math.round(s.along)), [0, 50, 100, 120, 120, 170, 220]);
	assert.deepEqual(split.map((s) => s.partStart), [true, false, false, false, true, false, false]);
});

test("elevations are smoothed with a centred average that skips gaps", () => {
	assert.deepEqual([...smoothElevations([0, 10, NaN, 30, 40], 3)], [5, 5, 20, 35, 35]);
	assert.deepEqual([...smoothElevations([NaN, NaN, NaN], 3)].map(Number.isNaN), [true, true, true]);
});

test("Terrarium tiles decode and sample bilinearly", () => {
	const rgba = new Uint8ClampedArray([128, 0, 0, 255, 128, 100, 128, 255, 0, 0, 0, 255]);
	assert.deepEqual([...decodeTerrarium(rgba)], [0, 100.5, -32768]);
	assert.deepEqual(tilePosition(0, 0, 1), [1, 1]);
	const [x, y] = tilePosition(153.041, -26.6886, 12);
	assert.deepEqual([Math.floor(x), Math.floor(y)], [3789, 2363]);
	const ramp = new Float32Array(256 * 256).map((_, i) => i % 256);
	near(sampleTile(ramp, 10.5, 99), 10, 1e-6, "pixel centre");
	near(sampleTile(ramp, 11, 99), 10.5, 1e-6, "between pixels");
	near(sampleTile(ramp, 300, 99), 255, 0.01, "clamped at the edge");
});

test("route elevations fetch each tile once, cache it and tolerate a few failures", async () => {
	const fetched = [];
	const fetchTile = (url, cb) => { fetched.push(url); setTimeout(() => cb(null, url), 0); return { abort() {} }; };
	const decode = async () => new Float32Array(256 * 256).fill(42);
	const run = (samples, opts) => new Promise((resolve) => fetchRouteElevations(samples, opts,
		(err, values, info) => resolve({ err, values, info })));
	// About 9 km per tile at this latitude: a 20 km line spans three tiles.
	const samples = resampleRoute(measureRoute(routeParts([[[150, -30], [150, -30 + 20 / 111.195]]])), 500);
	const first = await run(samples, { fetchTile, decode });
	assert.equal(first.err, null);
	assert.ok(first.values.every((v) => v === 42));
	assert.equal(new Set(fetched).size, fetched.length, "one request per tile");
	assert.ok(fetched.length >= 2 && fetched.every((u) => /terrarium\/12\/\d+\/\d+\.png$/.test(u)));
	const again = fetched.length;
	await run(samples, { fetchTile, decode });
	assert.equal(fetched.length, again, "second run served from the cache");

	// One tile of several failing leaves NaN there; most failing is an error.
	const elsewhere = resampleRoute(measureRoute(routeParts([[[140, -20], [140 + 40 / 104.5, -20]]])), 500);
	let n = 0;
	const flaky = (url, cb) => { const fail = n++ === 0; setTimeout(() => cb(fail ? new Error("x") : null, url), 0); return { abort() {} }; };
	const partial = await run(elsewhere, { fetchTile: flaky, decode });
	assert.equal(partial.err, null);
	assert.ok(partial.values.some(Number.isNaN) && partial.values.some((v) => v === 42));
	assert.ok(partial.info.failed >= 1 && partial.info.total >= 2, "partial tile failures are reported");
	const broken = await run(resampleRoute(route(500, 520), 500), { fetchTile: (u, cb) => { cb(new Error("down")); return {}; }, decode });
	assert.match(broken.err.message, /unavailable/);
	const far = resampleRoute(measureRoute(routeParts([[[100, 0], [110, 0]]])), 5000);
	assert.match((await run(far, { fetchTile, decode })).err.message, /too many/);
});

test("terrain tile voids stay gaps instead of becoming 32 km climbs", async () => {
	// Flat 100 m ground with a block of all-zero (no data) Terrarium pixels.
	const rgba = new Uint8ClampedArray(256 * 256 * 4);
	for (let i = 0; i < 256 * 256; i++) {
		const x = i % 256;
		if (x < 100 || x >= 120) rgba.set([128, 100, 0, 255], i * 4);
	}
	const heights = decodeTerrarium(rgba);
	assert.equal(sampleTile(heights, 99.5, 50), 100, "a pixel centre beside a void keeps its height");
	assert.ok(Number.isNaN(sampleTile(heights, 99.75, 50)), "no blending into a void");
	assert.ok(Number.isNaN(sampleTile(heights, 110, 50)), "inside a void");
	const edge = new Float32Array(256 * 256).fill(-32768);
	edge[edge.length - 1] = 42;
	assert.equal(sampleTile(edge, 255.5, 255.5), 42, "the last pixel centre has no neighbours contributing");
	assert.equal(sampleTile(new Float32Array(256 * 256).fill(-10900), 8, 8), -10900, "deep sea floor is genuine");

	const width = 360 / 4096, tileX = 3700;
	const line = [[(tileX + 0.1) * width - 180, -0.02], [(tileX + 0.9) * width - 180, -0.02]];
	const samples = resampleRoute(measureRoute(routeParts([line])));
	const { err, values, info } = await new Promise((resolve) => fetchRouteElevations(samples, {
		fetchTile: (url, cb) => { setTimeout(() => cb(null, url), 0); return { abort() {} }; },
		decode: async () => heights,
	}, (err, values, info) => resolve({ err, values, info })));
	assert.equal(err, null);
	assert.deepEqual(findClimbs(samples, values), [], "flat ground has no climbs");
	assert.ok(values.some(Number.isNaN) && values.every((v) => Number.isNaN(v) || v === 100));
	assert.equal(info.uncovered, values.filter(Number.isNaN).length);
	assert.equal(info.failed, 0);
});

test("cancelling an elevation fetch aborts requests and never calls back", async () => {
	const aborted = [];
	let called = false;
	const job = fetchRouteElevations(resampleRoute(route(900, 930), 500), {
		fetchTile: (url, cb) => ({ abort: () => aborted.push(url) }),
		decode: async () => new Float32Array(256 * 256),
	}, () => { called = true; });
	job.cancel();
	await new Promise((r) => setTimeout(r, 5));
	assert.ok(aborted.length > 0);
	assert.equal(called, false);
});

test("waypoint names can lead with the distance and still fit the limit", () => {
	const poi = { name: "Kiosk", type: "cafe", category: "food", along: 4200 };
	assert.equal(waypointLabel(poi), "Kiosk");
	assert.equal(waypointLabel(poi, { mode: "km" }), "4.2k Kiosk");
	assert.equal(waypointLabel({ ...poi, along: 12600 }, { mode: "km" }), "13k Kiosk");
	assert.equal(waypointLabel(poi, { mode: "km", metric: false }), "2.6mi Kiosk");
	assert.equal(waypointLabel({ name: "", type: "toilets", category: "toilets", along: 900 }, { mode: "km" }), "0.9k Toilets");
	assert.equal(waypointLabel({ name: "Mapleton  Falls lookout", type: "viewpoint", category: "views", along: 0 },
		{ mode: "name", maxLength: 12 }), "Mapleton Fal");
});

test("POI waypoints use the chosen name mode; a saved distance-and-time mode falls back to distance", () => {
	const added = [];
	const plan = {
		waypoints: [], waypointNameLength: 16, waypointCountMax: 50, unitsMetric: true,
		addWaypoint(latLng, name) { added.push(name); const wp = { marker: { getLatLng: () => ({ lat: latLng[0], lng: latLng[1] }) }, name }; this.waypoints.push(wp); return wp; },
	};
	const store = { dw_route_poi_prefs: JSON.stringify({ nameMode: "km-time", pace: 300, start: "2026-11-09T06:00" }) };
	globalThis.GM_getValue = (key, fallback) => (key in store ? store[key] : fallback);
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		// Survey marks start hidden; `known` records the categories seen.
		assert.deepEqual({ ...ctl._prefs, known: undefined }, { radius: 100, hidden: ["marks"], nameMode: "km", known: undefined });
		assert.ok(ctl._prefs.known.includes("water") && ctl._prefs.known.includes("marks"));
		const poi = (id, km) => ({ id, name: "Tap", type: "drinking_water", category: "water",
			lat: north(km)[1], lng: 0, passes: [{ along: km * 1000, offset: 0 }], along: km * 1000, offset: 0 });
		ctl._addWaypoint(poi("a", 5));
		ctl._prefs.nameMode = "name";
		ctl._addWaypoint(poi("b", 9));
		assert.deepEqual(added, ["5.0k Tap", "Tap"]);
		assert.equal(ctl._passesText(poi("c", 2.5)), "2.5 km");
	} finally { delete globalThis.window; delete globalThis.GM_getValue; }
});


test("route elevation cache refreshes recency on hits and holds a full route", async () => {
	const mod = await import("../src/providers/route-elevation.js?lru=1");
	const fetched = [];
	const fetchTile = (url, cb) => { fetched.push(url); setTimeout(() => cb(null, url), 0); return { abort() {} }; };
	const decode = async () => new Float32Array(256 * 256).fill(7);
	const run = (samples) => new Promise((resolve, reject) => mod.fetchRouteElevations(samples,
		{ fetchTile, decode }, (err, values) => err ? reject(err) : resolve(values)));
	const width = 360 / 4096;
	const make = (i) => ({ lng: (i + 0.5) * width - 180, lat: -0.1 });
	const samples = Array.from({ length: 80 }, (_, i) => make(i));
	const values = await run(samples);
	assert.equal(values.length, 80);
	assert.equal(fetched.length, 80, "eighty tiles fit the route cache");
	// Touch tile 0, then add tile 80: the least-recently-used tile 1 must go, not tile 0.
	await run([samples[0], make(80)]);
	assert.equal(fetched.length, 81);
	const beforeHit = fetched.length;
	await run([samples[0]]);
	assert.equal(fetched.length, beforeHit, "the touched tile stayed cached");
	await run([samples[1]]);
	assert.equal(fetched.length, beforeHit + 1, "the untouched oldest tile was evicted");
});
