// Run with `node --test tests/route-pois.mjs`; source modules only, no network.
import test from "node:test";
import assert from "node:assert/strict";
import {
	createRouteIndex, lngLatToTile, longestGap, measureRoute, routeParts, routePasses,
	routeSignature, routeTiles, sliceRoute,
} from "../src/utils/route-geometry.js";
import {
	RoutePoiController, SUPPLY_GAPS, classifyPoi, decodePoiTile, findRoutePois, formatRange, tileLines,
	formatRouteDistance, planUpAhead, selectRoutePois, supplyGap, waypointName,
	loadPrefs, parseSurveyMarks, routeBox, surveyMarkQueryUrls,
} from "../src/providers/route-pois.js";

// ~111 m per 0.001° of latitude; routes run north from the equator so
// longitude offsets are metric too.
const north = (km) => [0, km / 111.195];
const east = (m) => m / 111195;

test("nearby matching paths keep the next path's first vertex", () => {
	const a = [0, 0], b = [0, 0.0001], c = [0, 0.0002], d = [0.001, 0.0002];
	const joined = routeParts([[a, b], [c, d]]);
	assert.equal(joined.length, 1, "a small gap still joins");
	assert.deepEqual(joined[0], [a, b, c, d], "the connector starts at the second path's own first vertex");
});

test("planner segments join into continuous parts with cumulative distance", () => {
	const parts = routeParts([
		[north(0), north(1)],
		[north(1), north(2)],
		[[1, 0], [1, 0.009]], // a separate line, ~111 km away
		[[5, 5]], // single point: ignored
	]);
	assert.equal(parts.length, 2);
	assert.equal(parts[0].length, 3, "shared joint point not duplicated");
	const route = measureRoute(parts);
	assert.ok(Math.abs(route.parts[0].cum[2] - 2000) < 1);
	// The second line continues the running total without the 111 km jump.
	assert.ok(Math.abs(route.parts[1].cum[0] - 2000) < 1);
	assert.ok(Math.abs(route.total - 3000.7) < 2);
});

test("out-and-back routes report one pass per direction; distant points none", () => {
	const route = measureRoute(routeParts([[north(0), north(5), [east(30), north(0)[1]]]]));
	const index = createRouteIndex(route, 100);
	const passes = routePasses(index, east(20), north(1)[1]);
	assert.equal(passes.length, 2);
	assert.ok(Math.abs(passes[0].along - 1000) < 5, `outbound pass at ${passes[0].along}`);
	assert.ok(Math.abs(passes[1].along - 9000) < 5, `return pass at ${passes[1].along}`);
	assert.ok(passes[0].offset < 25 && passes[1].offset < 25);
	assert.deepEqual(routePasses(index, east(400), north(1)[1]), []);
	assert.deepEqual(routePasses(index, 40, 40), []);
	const back = measureRoute(routeParts([[north(0), north(5)], [north(5), north(0)]]));
	const turn = routePasses(createRouteIndex(back, 100), east(20), north(4.9)[1]);
	assert.equal(turn.length, 2, "both directions survive near the turnaround");
	assert.ok(turn[0].along < 5000 && turn[1].along > 5000);
});

// Metres east and north of the origin.
const spot = (x, y) => [east(x), y / 111195];
const passesOf = (paths, radius, x, y) => {
	const route = measureRoute(routeParts(paths.map((path) => path.map((p) => spot(...p)))));
	return { total: route.total, passes: routePasses(createRouteIndex(route, radius), ...spot(x, y)) };
};

test("every lap past a tap counts, so laps don't look like one long dry stretch", () => {
	const laps = (lap, count) => [...Array(count).fill(lap).flat(), lap[0]];
	const scaled = (k) => [[-90, 0], [-60, 0], [0, 0], [60, 0], [90, 0], [90, 50], [-90, 50]].map(([x, y]) => [x * k, y * k]);
	for (const [radius, k] of [[50, 0.5], [100, 1], [250, 2.5], [500, 5]]) {
		for (const lap of [scaled(k), scaled(k).reverse()]) {
			const { total, passes } = passesOf([laps(lap, 20)], radius, 0, -60 * k);
			assert.equal(passes.length, 20, `radius ${radius}`);
			const gap = supplyGap([{ category: "water", passes }], total, SUPPLY_GAPS.water);
			assert.ok(Math.abs(gap.length - 460 * k) < 1, `radius ${radius}: ${gap.length}`);
		}
	}
	// Starting beside the tap: the start, each return, and the finish.
	const lap = scaled(1);
	assert.equal(passesOf([laps([...lap.slice(2), ...lap.slice(0, 2)], 5)], 100, 0, -60).passes.length, 6);
	// A single straight edge past the tap, on a lap shorter than the corridor's gap.
	assert.equal(passesOf([laps([[-90, 0], [90, 0], [90, 50], [-90, 50]], 5)], 110, 0, -65).passes.length, 5);
});

test("one pass that strays outside the corridor stays one; separate lines don't merge", () => {
	const wavy = Array.from({ length: 41 }, (_, i) => [i * 10 - 200, 95 + 8 * Math.sin(i * 0.9)]);
	assert.equal(passesOf([wavy], 100, 0, 0).passes.length, 1, "wavy edge");
	const around = passesOf([[[-300, 80], [-50, 80], [-20, 140], [20, 140], [50, 80], [300, 80]]], 100, 0, 0);
	assert.equal(around.passes.length, 1, "a short detour ahead");
	const back = passesOf([[[0, -300], [0, 150], [0, -300]]], 100, 20, 0).passes;
	assert.deepEqual(back.map((p) => Math.round(p.along)), [300, 600], "turnaround just outside the corridor");
	const lines = passesOf([[[-150, 0], [20, 0]], [[-20, 60], [150, 60]]], 100, 0, 30).passes;
	assert.equal(lines.length, 2, "each unconnected line passes separately");
});

test("a single turn beside a POI is one pass, but coming back past it is two", () => {
	const alongs = (path, x, y, radius = 100) =>
		passesOf([path], radius, x, y).passes.map((p) => Math.round(p.along));
	const corner = [[-1000, 0], [0, 0], [0, 1000]];
	assert.deepEqual(alongs(corner, 20, -20), [1000], "outside a right-angle corner");
	assert.deepEqual(alongs(corner, 0, 10), [1010], "just past a corner");
	assert.deepEqual(alongs([[-1000, 0], [0, 0], [-500, 866]], 20, 0), [1000], "outside a sharp bend");
	assert.deepEqual(alongs([[-1000, 0], [0, 0], [-1000, 0]], 20, 0), [1000], "turning around short of the POI");
	assert.deepEqual(alongs([[-1000, 0], [0, 0], [-1000, 0]], -30, 20), [970, 1030], "turning around past the POI");
	// Passing the POI, then swinging back towards it: the second corner is
	// nearer than the road on either side of it, so it stays.
	assert.deepEqual(alongs([[-300, 0], [100, 0], [150, 200], [160, 50], [100, 300]], 0, 0, 250), [300, 756],
		"a corner that comes back towards the POI");
	// Passing the POI just after a sharp turn, moving away, then coming nearer.
	assert.deepEqual(alongs([[-400, 140], [1, 80], [-60, 80], [-80, -300]], 0, 0), [405, 543],
		"an approach just after the turn");
	assert.deepEqual(alongs([[-1500, 700], [1, 400], [-290, 400], [-390, -1500]], 0, 0, 500), [1531, 2206],
		"the same within a wide corridor");
	// Around a block whose nearest point is a corner: still one pass a lap.
	const block = [[0, 0], [80, 0], [80, 80], [0, 80]];
	const laps = [...Array(5).fill(block).flat(), block[0]];
	for (const radius of [100, 250, 500]) {
		const passes = passesOf([laps], radius, -20, -20).passes;
		const atCorner = passes.filter((p) => p.offset < 30).map((p) => Math.round(p.along));
		assert.deepEqual(atCorner, [0, 320, 640, 960, 1280, 1600], `radius ${radius}`);
	}
});

test("corridor tiles include points a full radius from the route", () => {
	const route = measureRoute(routeParts([[[153.0, -26.7], [153.03, -26.7]]]));
	const tiles = routeTiles(route, 250, 14);
	const has = (lng, lat) => {
		const [x, y] = lngLatToTile(lng, lat, 14);
		return tiles.some((t) => t[0] === x && t[1] === y);
	};
	const dLat = 250 / 111195;
	for (const lng of [153.0, 153.007, 153.015, 153.029]) {
		assert.ok(has(lng, -26.7 + dLat) && has(lng, -26.7 - dLat), `corridor edge at ${lng}`);
	}
	assert.ok(tiles.length < 20, `${tiles.length} tiles for a 3 km corridor`);
});

test("a long straight leg indexes just its corridor, including both edges and endpoints", () => {
	for (const dy of [-0.5, 0, 0.5]) for (const dx of [-0.5, 0, 0.5]) {
		if (!dx && !dy) continue;
		const route = measureRoute([[[152, -27], [152 + dx, -27 + dy]]]);
		const index = createRouteIndex(route, 100);
		assert.ok(index.grid.size < 2500, `${dx}, ${dy}: ${index.grid.size} cells for a single leg`);
		const angle = Math.atan2(dy * index.ky, dx * index.kx);
		for (let i = 0; i <= 500; i++) {
			for (const offset of [-99.99, 99.99, 100.01]) {
				const hits = routePasses(index, 152 + dx * i / 500 - offset * Math.sin(angle) / index.kx,
					-27 + dy * i / 500 + offset * Math.cos(angle) / index.ky);
				assert.equal(hits.length, offset > 100 ? 0 : 1);
				if (hits.length) assert.ok(Math.abs(hits[0].along - route.total * i / 500) < 0.01);
			}
		}
	}
});

test("OpenMapTiles classes map to POI categories", () => {
	assert.deepEqual(classifyPoi("poi", { class: "drinking_water", subclass: "drinking_water" }),
		{ category: "water", type: "drinking_water" });
	assert.deepEqual(classifyPoi("poi", { class: "grocery", subclass: "supermarket" }),
		{ category: "shop", type: "supermarket" });
	assert.deepEqual(classifyPoi("poi", { class: "attraction", subclass: "viewpoint" }),
		{ category: "views", type: "viewpoint" });
	assert.deepEqual(classifyPoi("mountain_peak", { class: "peak", ele: 210 }),
		{ category: "views", type: "peak" });
	assert.equal(classifyPoi("mountain_peak", { class: "saddle" }), null);
	assert.deepEqual(classifyPoi("poi", { class: "parking", subclass: "parking" }),
		{ category: "parking", type: "parking" });
	assert.equal(classifyPoi("poi", { class: "parking", subclass: "bicycle_parking" }), null);
	assert.equal(classifyPoi("poi", { class: "fuel", subclass: "charging_station" }), null);
	assert.equal(classifyPoi("transportation_name", { class: "toilets" }), null);
});

// -- Minimal MVT encoder for synthetic tiles --------------------------------
const varint = (n) => { const out = []; do { let b = n & 0x7f; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n); return out; };
const zig = (n) => (n << 1) ^ (n >> 31);
const bytes = (s) => [...Buffer.from(s, "utf8")];
const field = (num, wt, payload) => [...varint((num << 3) | wt), ...(wt === 2 ? [...varint(payload.length), ...payload] : payload)];
function encodeLayer(name, features) {
	const keys = [], values = [], keyIdx = new Map(), valIdx = new Map();
	const enc = [];
	for (const { props, x, y, line } of features) {
		const tags = [];
		for (const [k, v] of Object.entries(props)) {
			if (!keyIdx.has(k)) { keyIdx.set(k, keys.length); keys.push(k); }
			const vk = typeof v + ":" + v;
			if (!valIdx.has(vk)) { valIdx.set(vk, values.length); values.push(v); }
			tags.push(keyIdx.get(k), valIdx.get(vk));
		}
		// Points: MoveTo(1). Lines: MoveTo(1) then LineTo(n) with deltas.
		const geom = line
			? [9, zig(line[0][0]), zig(line[0][1]), ((line.length - 1) << 3) | 2,
				...line.slice(1).flatMap((p, i) => [zig(p[0] - line[i][0]), zig(p[1] - line[i][1])])]
			: [9, zig(x), zig(y)];
		enc.push(field(2, 2, [
			...field(2, 2, tags.flatMap(varint)),
			...field(3, 0, varint(line ? 2 : 1)),
			...field(4, 2, geom.flatMap(varint)),
		]));
	}
	return field(3, 2, [
		...field(15, 0, varint(2)),
		...field(1, 2, bytes(name)),
		...enc.flat(),
		...keys.flatMap((k) => field(3, 2, bytes(k))),
		...values.flatMap((v) => field(4, 2, typeof v === "number" ? field(4, 0, varint(v)) : field(1, 2, bytes(v)))),
		...field(5, 0, varint(4096)),
	]);
}

test("vector tiles decode to located POIs and bus stops", () => {
	const [x, y] = [15157, 9453];
	const buffer = new Uint8Array([
		...encodeLayer("poi", [
			{ props: { class: "drinking_water", subclass: "drinking_water", name: "Bubbler" }, x: 2048, y: 2048 },
			{ props: { class: "bus", subclass: "bus_stop", name: "Stop 1" }, x: 100, y: 100 },
			{ props: { class: "parking", subclass: "parking" }, x: 10, y: 10 },
		]),
		...encodeLayer("mountain_peak", [{ props: { class: "peak", name: "Mt Test", ele: 210 }, x: -50, y: 4100 }]),
		...encodeLayer("water", [{ props: { class: "lake" }, x: 1, y: 1 }]),
		...encodeLayer("waterway", [
			{ props: { class: "stream", name: "Test Creek" }, line: [[0, 2048], [4096, 2048]] },
			{ props: { class: "drain" }, line: [[0, 100], [4096, 100]] },
		]),
		...encodeLayer("transportation_name", [
			{ props: { class: "track", name: "Ridge Track" }, line: [[2048, 0], [2048, 1024], [2100, 4096]] },
			{ props: { class: "minor" }, line: [[0, 0], [10, 10]] },
		]),
	]).buffer;
	const tile = decodePoiTile(buffer, 14, x, y);
	const { pois, busStops } = tile;
	assert.equal(busStops.length, 1);
	assert.equal(pois.length, 3);
	assert.ok(pois.some((p) => p.category === "parking"));
	const lines = tileLines(tile);
	assert.deepEqual(lines.map((l) => [l.kind, l.name, l.cls, l.line.length]),
		[["water", "Test Creek", "stream", 2], ["road", "Ridge Track", "track", 3]], "drains and unnamed roads skipped");
	assert.ok(Math.abs(lines[0].line[0][0] - (x / 2 ** 14 * 360 - 180)) < 1e-9, "tile pixels → longitude");
	const water = pois.find((p) => p.type === "drinking_water");
	assert.equal(water.name, "Bubbler");
	const n = 2 ** 14;
	assert.ok(Math.abs(water.lng - ((x + 0.5) / n * 360 - 180)) < 1e-9);
	const peak = pois.find((p) => p.type === "peak");
	assert.equal(peak.ele, 210);
	assert.equal(peak.category, "views");
});

test("route selection merges tile duplicates, drops bus shelters and orders by distance", () => {
	const route = measureRoute(routeParts([[north(0), north(3)]]));
	const poi = (type, category, km, offM, name = "") =>
		({ type, category, name, ele: null, lat: north(km)[1], lng: east(offM) });
	const tiles = [
		{ pois: [poi("cafe", "food", 2, 30, "Cafe A"), poi("toilets", "toilets", 1, 50),
			poi("shelter", "shelter", 1.5, 10), poi("drinking_water", "water", 0.5, 400)],
		busStops: [[east(12), north(1.5)[1]]] },
		// The same cafe from a neighbouring tile's buffer, sub-metre apart.
		{ pois: [poi("cafe", "food", 2, 30.4, "Cafe A"), poi("shelter", "shelter", 2.5, 20, "Lookout hut")],
			busStops: [] },
	];
	const kept = selectRoutePois(tiles, route, 100);
	assert.deepEqual(kept.map((p) => p.type), ["toilets", "cafe", "shelter"]);
	assert.ok(Math.abs(kept[0].along - 1000) < 5 && Math.abs(kept[0].offset - 50) < 2);
	assert.equal(new Set(kept.map((p) => p.id)).size, 3);
	assert.equal(kept[2].name, "Lookout hut");
});

test("Build Up Ahead doesn't thin stops on separate lines against each other", () => {
	// Two unconnected lines 5 km apart: distance along the route runs straight
	// on from the end of the first to the start of the second.
	const line = (m) => [[east(m), north(0)[1]], [east(m), north(2)[1]]];
	const route = measureRoute(routeParts([line(0), line(5000)]));
	const poi = (type, category, km, m) => ({ type, category, name: "", ele: null, lat: north(km)[1], lng: east(m) });
	const pois = selectRoutePois([{ pois: [
		poi("drinking_water", "water", 1.97, 40), poi("parking", "parking", 1.93, -60),
		poi("toilets", "toilets", 0.03, 5040), poi("parking", "parking", 0.06, 4910),
	] }], route, 100);
	const wanted = planUpAhead(pois, []);
	assert.deepEqual(wanted.add.map((p) => p.type), ["drinking_water", "toilets"]);
	assert.equal(wanted.skipped, 2, "each car park still gives way to the stop beside it");
	// Your own waypoint on the first line's tap leaves the second line alone.
	const tap = pois.find((p) => p.type === "drinking_water");
	const yours = planUpAhead(pois, [{ id: "a", lat: tap.lat, lng: tap.lng, name: "Refill", mine: false }]);
	assert.deepEqual(yours.add.map((p) => p.type), ["toilets"]);
	assert.deepEqual(yours.remove, []);
});

test("waypoint names fit dynamic.watch's limit and fall back to the POI type", () => {
	assert.equal(waypointName({ name: "  Mooloolah   Valley General Store ", type: "convenience" }), "Mooloolah Valley");
	assert.equal(waypointName({ name: "", type: "drinking_water", category: "water" }), "Drinking water");
	assert.equal(waypointName({ name: "", type: "unknown", category: "water" }, 4), "Wate");
	assert.equal(formatRouteDistance(12345), "12.3 km");
	assert.equal(formatRouteDistance(1609.344, false), "1.0 mi");
});

test("route profile uses the active LiDAR survey and falls back when switched off", async () => {
	const X = 121195, Y = 75600, n = 2 ** 17;
	const point = (px, py) => [(X + px / 256) / n * 360 - 180,
		Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + py / 256) / n))) * 180 / Math.PI];
	const start = point(128, 256), end = point(128, -1300);
	const paths = [[start, end]];
	const template = "https://tiles.openfreemap.org/lidar-route-test/{z}/{x}/{y}.pbf";
	const tile = new Uint8Array(encodeLayer("poi", [])).buffer;
	const base = {
		resolveTemplate: (cb) => cb(null, template),
		fetchTile: (_url, cb) => { queueMicrotask(() => cb(null, tile)); return { abort() {} }; },
	};
	const queried = [];
	let aborted = false;
	const source = { async load({ z, x, y }, survey, signal) {
		assert.equal(z, 17);
		queried.push(survey);
		const heights = new Float32Array(288 * 288);
		for (let row = 0; row < 288; row++) {
			const gy = y * 256 + row - 16;
			const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * gy / (n * 256)))) * 180 / Math.PI;
			heights.fill(100 + 0.06 * 111195 * (lat - start[1]), row * 288, (row + 1) * 288);
		}
		signal.addEventListener("abort", () => { aborted = true; });
		return { width: 288, heights, step: 1.07 };
	} };
	const search = (lidarTerrain) => new Promise((resolve) => findRoutePois(paths, 100, {
		...base, lidarTerrain, fetchSurveyMarks: (_box, done) => { done([]); return { cancel() {} }; },
	}, (err, result) => resolve({ err, result })));
	const { err, result } = await search({ source, survey: "Forest_2022" });
	assert.equal(err, null);
	assert.ok(queried.length > 0 && queried.every((survey) => survey === "Forest_2022"));
	assert.ok(Math.abs(result.elevations[0] - 100) < 1.2);
	assert.ok(result.elevations.at(-1) > 160);
	assert.ok(result.pois.some((p) => p.type === "climb"), "climb from surveyed heights");
	const damaged = await search({ survey: "Forest_2022", source: { async load(coords, ...args) {
		if (coords.y === Y) throw new Error("503");
		return source.load(coords, ...args);
	} } });
	assert.equal(damaged.result.elevationMissing, 1);
	assert.ok(damaged.result.elevations.some(Number.isNaN));
	assert.ok(damaged.result.pois.some(p => p.type === "climb"), "a failed tile doesn't erase a measured climb elsewhere");
	const loads = queried.length;
	const previous = globalThis.GM_xmlhttpRequest;
	let awsUrl = "";
	globalThis.GM_xmlhttpRequest = (req) => {
		awsUrl = req.url;
		setTimeout(() => req.onload({ status: 500 }), 0);
		return { abort() {} };
	};
	try {
		const fallback = await search(undefined);
		assert.equal(fallback.err, null);
		assert.match(awsUrl, /elevation-tiles-prod\.s3\.amazonaws\.com/);
		assert.equal(queried.length, loads, "LiDAR source not used when switched off");
		assert.ok(fallback.result.elevationError, "falls back to the AWS terrain profile");
	} finally {
		if (previous === undefined) delete globalThis.GM_xmlhttpRequest;
		else globalThis.GM_xmlhttpRequest = previous;
	}
	const running = findRoutePois(paths, 100, { ...base, lidarTerrain: { source, survey: "Forest_2022" } },
		() => assert.fail("cancelled search called back"));
	running.cancel();
	await new Promise((resolve) => setTimeout(resolve, 10));
	assert.ok(aborted, "cancelling the search aborts its LiDAR height loads");
});

test("climb search shows height progress, warns about survey gaps and gives a specific length limit", async t => {
	globalThis.GM_getValue = (key, fallback) => key === "dw_cache_openfreemap_tiles_v1"
		? JSON.stringify({ e: 0, v: "https://tiles.openfreemap.org/gaps/{z}/{x}/{y}.pbf" }) : fallback;
	globalThis.GM_xmlhttpRequest = req => {
		queueMicrotask(() => req.onload({ status: 200, response: new ArrayBuffer(0), responseText: '{"features":[]}' }));
		return { abort() {} };
	};
	t.after(() => { delete globalThis.GM_getValue; delete globalThis.GM_xmlhttpRequest; });
	const run = async (end, missing) => {
		const updates = [];
		let calls = 0;
		const source = { async load() {
			const value = ++calls <= missing ? NaN : 10;
			await new Promise(resolve => setImmediate(resolve));
			return { width: 288, heights: new Float32Array(288 * 288).fill(value) };
		} };
		const ctl = new RoutePoiController({ off() {}, on() {}, fire() {} }, () => ({ source, survey: "locked" }));
		const finished = Promise.withResolvers();
		ctl._currentPaths = () => [[[153, -26.7], [153, end]]];
		ctl._panel = { classList: { contains: () => false } };
		ctl._ensurePanel = ctl._renderMarkers = ctl._startWatching = () => {};
		ctl._renderPanel = () => {
			updates.push(ctl._status.text);
			if (ctl._state === "active") finished.resolve();
		};
		ctl.search();
		await finished.promise;
		assert.ok(ctl._status.error);
		return { text: ctl._status.text, credited: ctl._hasElevation, updates, calls };
	};
	const empty = await run(-26.68, Infinity);
	assert.match(empty.text, /no heights on the route/);
	assert.equal(empty.credited, false);
	assert.ok(empty.updates.some(text => /Reading LiDAR heights… 0\/\d+ tiles/.test(text)));
	const partial = await run(-26.68, 1);
	assert.match(partial.text, /survey has gaps/);
	assert.equal(partial.credited, true);
	const long = await run(-24, 0);
	assert.match(long.text, /too long for LiDAR climbs/);
	assert.equal(long.calls, 0);
});

test("switching the LiDAR source refreshes active route results", () => {
	let terrain = null;
	const calls = [];
	const ctl = new RoutePoiController({}, () => terrain);
	ctl._state = "active";
	ctl.search = (auto, message) => {
		calls.push([auto, message]);
		ctl._terrainKey = terrain ? terrain.survey : null;
	};
	ctl._checkTerrain();
	assert.equal(calls.length, 0, "same source needs no refresh");
	terrain = { survey: "Forest_2022" };
	ctl._checkTerrain();
	ctl._checkTerrain();
	assert.deepEqual(calls, [[true, "Terrain source changed — updating POIs…"]]);
	terrain = null;
	ctl._checkTerrain();
	assert.equal(calls.length, 2, "turning LiDAR off refreshes again");
});

function fakeTransport(failures = new Map()) {
	const calls = [];
	let active = 0, maxActive = 0;
	const pending = [];
	const fetchTile = (url, cb) => {
		calls.push(url);
		active++; maxActive = Math.max(maxActive, active);
		const left = failures.get(url) || 0;
		pending.push(() => {
			active--;
			if (left) { failures.set(url, left - 1); cb(new Error("boom")); }
			else cb(null, new Uint8Array(encodeLayer("poi", [
				{ props: { class: "toilets", subclass: "toilets" }, x: 0, y: 0 }])).buffer);
		});
		return { abort() {} };
	};
	const flush = async () => { while (pending.length) { pending.shift()(); await null; } };
	return { calls, fetchTile, flush, get maxActive() { return maxActive; } };
}

test("tile loading is bounded, retries once, reports partial failure and reuses its cache", async () => {
	const template = "https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf";
	const paths = [[[153.0, -26.7], [153.12, -26.7]]];
	const firstBad = "https://tiles.openfreemap.org/test/14/";
	const transport = fakeTransport();
	let failedUrl = null;
	const wrapped = {
		...transport,
		fetchTile: (url, cb) => {
			if (!failedUrl && url.startsWith(firstBad)) failedUrl = url;
			if (url === failedUrl) { transport.calls.push(url); cb(new Error("down")); return { abort() {} }; }
			return transport.fetchTile(url, cb);
		},
	};
	let result = null;
	findRoutePois(paths, 100, { resolveTemplate: (cb) => cb(null, template), fetchTile: wrapped.fetchTile },
		(err, value) => { assert.equal(err, null); result = value; });
	for (let i = 0; i < 200 && !result; i++) await transport.flush();
	assert.ok(result, "search completed");
	assert.equal(result.failedTiles, 1, "one tile failed after its retry");
	assert.equal(transport.calls.filter((u) => u === failedUrl).length, 2, "failed tile retried once");
	assert.ok(transport.maxActive <= 6, `concurrency ${transport.maxActive}`);
	const firstCalls = transport.calls.length;
	let again = null;
	findRoutePois(paths, 100, { resolveTemplate: (cb) => cb(null, template), fetchTile: wrapped.fetchTile },
		(err, value) => { again = value; });
	for (let i = 0; i < 20 && !again; i++) await transport.flush();
	assert.ok(again);
	assert.equal(transport.calls.length - firstCalls, 2, "only the uncached failed tile is requested again");
});

test("searches fail clearly without a route, when too long, or when no tile loads", () => {
	const errors = [];
	findRoutePois([], 100, {}, (err) => errors.push(err.code));
	findRoutePois([[[0, 0], [12, 0]]], 500, {}, (err) => errors.push(err.code));
	findRoutePois([[[10, 10], [10.01, 10]]], 100, {
		resolveTemplate: (cb) => cb(null, "https://tiles.openfreemap.org/x/{z}/{x}/{y}.pbf"),
		fetchTile: (_url, cb) => { cb(new Error("offline")); return { abort() {} }; },
	}, (err) => errors.push(err.code));
	findRoutePois([[[10, 10], [10.01, 10]]], 100, { resolveTemplate: (cb) => cb(new Error("dns")) },
		(err) => errors.push(err.code));
	assert.deepEqual(errors, ["noroute", "toolong", "tiles", "tiles"]);
});

test("adding POIs creates named planner waypoints once, without duplicates or overflow", () => {
	const added = [];
	const marker = (lat, lng) => ({ getLatLng: () => ({ lat, lng }) });
	const plan = {
		waypoints: [{ marker: marker(north(2)[1], 0) }],
		waypointNameLength: 16, waypointCountMax: 3, unitsMetric: true,
		addWaypoint(latLng, name, interactive) {
			added.push({ latLng, name, interactive });
			const wp = { marker: marker(latLng[0], latLng[1]), name };
			this.waypoints.push(wp);
			return wp;
		},
	};
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		const ctl = new RoutePoiController({});
		const poi = (id, km, name) => ({ id, name, type: "drinking_water", category: "water",
			lat: north(km)[1], lng: 0, passes: [{ along: km * 1000, offset: 0 }], along: km * 1000, offset: 0 });
		const pois = [poi("a", 1, "Tank at the old school"), poi("b", 2, ""), poi("c", 3, ""), poi("d", 4, "")];
		assert.equal(ctl._addWaypoint(pois[0]), true);
		assert.deepEqual(added[0], { latLng: [pois[0].lat, 0], name: "Tank at the old", interactive: false });
		assert.equal(ctl._addWaypoint(pois[0]), false, "already added");
		assert.equal(ctl._addWaypoint(pois[1]), false, "existing waypoint at the same spot");
		ctl._pois = pois;
		ctl._buildUpAhead();
		assert.deepEqual(added.map((a) => a.name), ["Tank at the old", "Drinking water"]);
		assert.equal(plan.waypoints.length, 3);
		assert.match(ctl._status.text, /maximum of 3 waypoints/);
	} finally { delete globalThis.window; }
});

test("an added row's tick removes that waypoint and never another one", () => {
	const marker = (lat, lng) => ({ getLatLng: () => ({ lat, lng }) });
	const asked = [];
	const plan = {
		waypoints: [
			{ marker: marker(north(1)[1], 0), name: "Tap", markerId: "a" },
			{ marker: marker(north(2)[1], 0), name: "My own waypoint", markerId: "b" },
		],
		waypointNameLength: 16, waypointCountMax: 50, unitsMetric: true,
		// As on dynamic.watch: an id it doesn't know removes the last waypoint.
		removeWaypoint(id) {
			asked.push(id);
			this.waypoints.splice(this.waypoints.findIndex((w) => w.markerId == id), 1);
		},
	};
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		const poi = (id, km) => ({ id, name: "", type: "drinking_water", category: "water",
			lat: north(km)[1], lng: 0, passes: [{ along: km * 1000, offset: 0 }], along: km * 1000, offset: 0 });
		ctl._pois = [poi("at-1km", 1), poi("at-3km", 3)];
		ctl._refreshAdded();
		assert.deepEqual([...ctl._added], ["at-1km"]);

		assert.equal(ctl._removeWaypoint(ctl._pois[1]), false, "no waypoint on this POI");
		assert.deepEqual(asked, [], "the planner is never asked about a waypoint it doesn't have");
		assert.equal(plan.waypoints.length, 2);

		assert.equal(ctl._removeWaypoint(ctl._pois[0]), true);
		assert.deepEqual(asked, ["a"]);
		assert.deepEqual(plan.waypoints.map((w) => w.name), ["My own waypoint"]);
		assert.equal(ctl._added.size, 0, "the row is no longer ticked");
		assert.equal(ctl._status.text, "Removed “Tap” — Undo brings it back.");

		// A waypoint dragged away or deleted on the map since the list was drawn.
		ctl._added.add("at-3km");
		assert.equal(ctl._removeWaypoint(ctl._pois[1]), false);
		assert.equal(ctl._added.size, 0, "a stale tick is cleared instead");
		assert.equal(plan.waypoints.length, 1);

		// An older planner without removeWaypoint leaves waypoints alone.
		delete plan.removeWaypoint;
		ctl._pois = [poi("at-2km", 2)];
		ctl._refreshAdded();
		assert.equal(ctl._canRemoveWaypoints(), false);
		assert.equal(ctl._removeWaypoint(ctl._pois[0]), false);
		assert.equal(plan.waypoints.length, 1);
	} finally { delete globalThis.window; }
});

test("longest gap is bounded by the route's start and end", () => {
	assert.deepEqual(longestGap([], 10000), { from: 0, to: 10000, length: 10000 });
	assert.deepEqual(longestGap([2000, 9000, 3000], 10000), { from: 3000, to: 9000, length: 6000 });
	assert.deepEqual(longestGap([1000], 10000), { from: 1000, to: 10000, length: 9000 });
	assert.deepEqual(longestGap([-50, 12000, 9500], 10000), { from: 0, to: 9500, length: 9500 });
	assert.equal(longestGap([1], 0), null);
	assert.equal(formatRange(3100, 17300), "3.1–17.3 km");
	assert.equal(formatRange(1609.344, 3218.688, false), "1.0–2.0 mi");
});

test("water gaps count every pass and cafés/shops only for resupply", () => {
	const poi = (category, ...km) => ({ category, passes: km.map((k) => ({ along: k * 1000, offset: 0 })) });
	// Out-and-back: the tap at 2 km is passed again at 18 km.
	const pois = [poi("water", 2, 18), poi("food", 10), poi("toilets", 6), poi("shop", 14)];
	const water = supplyGap(pois, 20000, SUPPLY_GAPS.water);
	assert.deepEqual(water, { from: 2000, to: 18000, length: 16000, count: 1 });
	const resupply = supplyGap(pois, 20000, SUPPLY_GAPS.resupply);
	assert.deepEqual(resupply, { from: 2000, to: 10000, length: 8000, count: 3 });
	assert.deepEqual(supplyGap([poi("toilets", 5)], 20000, SUPPLY_GAPS.water),
		{ from: 0, to: 20000, length: 20000, count: 0 });
});

test("route slices interpolate the stretch, including across separate parts", () => {
	const route = measureRoute(routeParts([[north(0), north(4)], [[1, 0], [1, north(2)[1]]]]));
	const one = sliceRoute(route, 1000, 3000);
	assert.equal(one.length, 1);
	assert.ok(Math.abs(one[0][0][1] - north(1)[1]) < 1e-7 && Math.abs(one[0].at(-1)[1] - north(3)[1]) < 1e-7);
	const across = sliceRoute(route, 3000, 5000);
	assert.equal(across.length, 2, "one polyline per route part");
	assert.ok(Math.abs(across[1][0][1]) < 1e-9 && Math.abs(across[1].at(-1)[1] - north(1)[1]) < 1e-7);
	assert.deepEqual(sliceRoute(route, 7000, 9000), []);
	const boundary = route.parts[0].cum.at(-1);
	const ending = sliceRoute(route, 1000, boundary);
	assert.equal(ending.length, 1, "no empty piece at a part boundary");
	assert.equal(ending[0].length, 2);
	const starting = sliceRoute(route, boundary, 5000);
	assert.equal(starting.length, 1, "starts in the next part without a degenerate prior piece");
	assert.deepEqual(starting[0][0], [1, 0]);
	assert.deepEqual(sliceRoute(route, 1000, 1000), []);
});

test("route signature changes on edits but not when the same route is redrawn", () => {
	const a = [[north(0), north(1)], [north(1), north(2)]];
	const redrawn = a.map((path) => path.map((p) => [p[0], p[1]]));
	assert.equal(routeSignature(a), routeSignature(redrawn));
	assert.notEqual(routeSignature(a), routeSignature([[north(0), north(1)], [north(1), north(2.01)]]));
	assert.notEqual(routeSignature(a), routeSignature([a.flat()]), "segmenting is part of the route");
	assert.notEqual(routeSignature(a), routeSignature([a[1], a[0]]), "segment order matters");
	assert.equal(routeSignature([[]]), routeSignature([[[NaN, 1]]]), "invalid points are ignored");
});

test("an edited route re-runs the search once it has settled, not while it is changing", () => {
	const ctl = new RoutePoiController({});
	let paths = [[north(0), north(1)]];
	const searches = [];
	ctl._currentPaths = () => paths;
	ctl.search = (auto) => { searches.push(auto); ctl._searchedSig = routeSignature(paths); ctl._pendingSig = null; };
	ctl._state = "active";
	ctl._searchedSig = routeSignature(paths);
	ctl._checkRoute();
	assert.deepEqual(searches, [], "unchanged route");
	paths = [[north(0), north(1.5)]];
	ctl._checkRoute();
	paths = [[north(0), north(2)]];
	ctl._checkRoute();
	assert.deepEqual(searches, [], "still changing");
	ctl._checkRoute();
	assert.deepEqual(searches, [true], "settled for two polls");
	ctl._checkRoute();
	assert.deepEqual(searches, [true], "no repeat after the update");
	paths = [[north(0), north(3)]];
	ctl._state = "idle";
	ctl._checkRoute();
	ctl._checkRoute();
	assert.deepEqual(searches, [true], "cleared POIs stop following the route");
});

test("planner unit changes update course labels and summary wording", () => {
	const plan = { unitsMetric: true, waypoints: [], waypointNameLength: 16 };
	globalThis.window = { leafletPlan: plan };
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		ctl._currentPaths = () => [];
		ctl._state = "active";
		ctl._searchedSig = routeSignature([]);
		ctl._waypointSig = ctl._waypointSignature();
		ctl._metricShown = true;
		const climb = { gain: 171.4, length: 3712 };
		const at = (id, category, type, name, along) => ({ id, category, type, name, climb,
			lat: 0, lng: 0, passes: [{ along, offset: 0 }], along, offset: 0 });
		ctl._pois = [at("c", "climb", "climb", "Climb 171m 3.7k", 1000),
			at("t", "climbtop", "climb_top", "Top 171m climb", 4000)];
		ctl._summary = { found: "2 course points", radius: 250, total: 1600, failed: "", error: false };
		ctl._summary.text = ctl._summaryText(true);
		ctl._status = { text: ctl._summary.text, error: false, note: false };
		plan.unitsMetric = false;
		ctl._checkRoute();
		assert.deepEqual(ctl._pois.map((p) => p.name), ["Climb 562ft", "Top 562ft climb"]);
		assert.equal(ctl._summary.text, "2 course points within 820 ft of the 1.0 mi route");
		assert.equal(ctl._status.text, ctl._summary.text);
		plan.unitsMetric = true;
		ctl._checkRoute();
		assert.deepEqual(ctl._pois.map((p) => p.name), ["Climb 171m 3.7k", "Top 171m climb"]);
		assert.equal(ctl._status.text, "2 course points within 250 m of the 1.6 km route");
	} finally { delete globalThis.window; }
});

test("POI rows are buttons and keyboard focus survives a panel re-render", () => {
	const focused = [];
	const open = { dataset: { poiOpen: "tap" }, disabled: false, hasAttribute: () => false,
		focus: (opts) => focused.push(opts) };
	const panel = {
		classList: { contains: () => false, toggle: () => {} },
		querySelector: () => null,
		querySelectorAll: () => [open],
		contains: (node) => node === open,
		innerHTML: "",
	};
	const map = { getContainer: () => ({ classList: { toggle: () => {} } }) };
	const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
	Object.defineProperty(globalThis, "document", { configurable: true, value: { activeElement: open } });
	try {
		const ctl = new RoutePoiController(map);
		ctl._panel = panel;
		ctl._state = "active";
		ctl._metricShown = true;
		ctl._pois = [{ id: "tap", category: "water", type: "drinking_water", name: "Tap",
			lat: 0, lng: 0, passes: [{ along: 1000, offset: 0 }], along: 1000, offset: 0 }];
		ctl._renderPanel();
		assert.match(panel.innerHTML, /<button type="button" class="dw-poi-open" data-poi-open="tap"/);
		assert.match(panel.innerHTML, /data-poi-add="tap"/);
		assert.deepEqual(focused, [{ preventScroll: true }]);
	} finally {
		if (oldDocument) Object.defineProperty(globalThis, "document", oldDocument);
		else delete globalThis.document;
	}
});

test("a partially failed Build Up Ahead keeps its error explanation", () => {
	const store = {};
	globalThis.GM_getValue = (key, fallback) => (key in store ? store[key] : fallback);
	globalThis.GM_setValue = (key, value) => { store[key] = value; };
	const marker = (lat, lng) => ({ getLatLng: () => ({ lat, lng }) });
	const poi = (id, category, type, m) => ({ id, category, type, name: "", along: m, offset: 0,
		lat: north(m / 1000)[1], lng: 0, passes: [{ along: m, offset: 0 }] });
	const gone = poi("gone", "water", "drinking_water", 1000);
	const a = poi("a", "toilets", "toilets", 2000), b = poi("b", "creek", "creek_crossing", 3000);
	const plan = {
		routeId: "partial-build", waypoints: [{ marker: marker(gone.lat, gone.lng), name: "Gone", markerId: "old" }],
		undoStack: [], waypointNameLength: 16, waypointCountMax: 1, unitsMetric: true,
		setUndoPoint() { this.undoStack.push(this.waypoints.map((w) => w.name)); },
		addWaypoint(latLng, name) {
			const wp = { marker: marker(latLng[0], latLng[1]), markerId: "m" + this.waypoints.length, name };
			this.waypoints.push(wp);
			return wp;
		},
		removeWaypoint(id) {
			this.waypoints.splice(this.waypoints.findIndex((w) => w.markerId === id), 1);
		},
	};
	store.dw_route_poi_added = JSON.stringify({ "partial-build": [[gone.lat, gone.lng, "Gone"]] });
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		ctl._prefs.hidden = ["water"];
		ctl._added = new Set(["gone"]);
		ctl._pois = [gone, a, b];
		ctl._buildUpAhead();
		assert.deepEqual(plan.waypoints.map((w) => w.name), ["Toilets"]);
		assert.equal(ctl._status.error, true);
		assert.match(ctl._status.text, /maximum of 1 waypoints/);
		assert.equal(ctl._added.size, 1);
	} finally { delete globalThis.window; delete globalThis.GM_getValue; delete globalThis.GM_setValue; }
});

test("open POI popup buttons follow waypoint add and remove state", () => {
	const btn = { disabled: false, textContent: "Add as waypoint" };
	const popup = { getElement: () => ({ querySelector: (sel) => sel === ".dw-poi-add-btn" ? btn : null }) };
	const icons = [];
	const marker = { isPopupOpen: () => true, getPopup: () => popup, setIcon: (icon) => icons.push(icon) };
	const oldL = Object.getOwnPropertyDescriptor(globalThis, "L");
	Object.defineProperty(globalThis, "L", { configurable: true, value: { divIcon: (opts) => opts } });
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		const tap = { id: "tap", category: "water", type: "drinking_water", name: "Tap",
			lat: 0, lng: 0, passes: [{ along: 1000, offset: 0 }], along: 1000, offset: 0 };
		ctl._pois = [tap];
		ctl._markers = new Map([["tap", marker]]);
		ctl._added = new Set();
		ctl._refreshPopups();
		assert.equal(btn.disabled, false);
		ctl._markAdded(tap);
		assert.deepEqual([btn.disabled, btn.textContent], [true, "Waypoint added"]);
		assert.equal(icons.length, 1, "marker icon refreshed too");
		// Simulate Undo removing the waypoint while the popup stays open.
		ctl._added = new Set(["tap"]);
		ctl._syncAdded();
		assert.deepEqual([btn.disabled, btn.textContent], [false, "Add as waypoint"]);
	} finally {
		if (oldL) Object.defineProperty(globalThis, "L", oldL);
		else delete globalThis.L;
	}
});

// A controller on a searched route with one added and one free POI, plus every
// click that changes waypoints.
function clickHarness(fn) {
	const oldL = Object.getOwnPropertyDescriptor(globalThis, "L");
	const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
	let popupClick = null;
	Object.defineProperty(globalThis, "L", { configurable: true, value: {
		divIcon: (opts) => opts,
		DomEvent: { on: (_el, _type, handler) => { popupClick = handler; }, stop() {} },
	} });
	const calls = [];
	const marker = (lat) => ({ getLatLng: () => ({ lat, lng: 0 }) });
	const plan = {
		waypoints: [{ markerId: "a", name: "Old", marker: marker(north(1)[1]) }], unitsMetric: true,
		addWaypoint(latLng, name) {
			calls.push("add");
			const wp = { markerId: "n", name, marker: marker(latLng[0]) };
			this.waypoints.push(wp);
			return wp;
		},
		removeWaypoint(id) { calls.push("remove"); this.waypoints = this.waypoints.filter((w) => w.markerId !== id); },
		setUndoPoint() { calls.push("undo point"); },
	};
	Object.defineProperty(globalThis, "window", { configurable: true, value: { leafletPlan: plan, confirm: () => true } });
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		const poi = (id, km) => ({ id, category: "water", type: "drinking_water", name: "Tap",
			lat: north(km)[1], lng: 0, passes: [{ along: km * 1000, offset: 0 }], along: km * 1000, offset: 0 });
		ctl._pois = [poi("one", 1), poi("two", 2)];
		ctl._ledger = { key: "new", list: [[north(1)[1], 0, "Old"]] };
		const route = { paths: [[north(0), north(3)]] };
		ctl._currentPaths = () => route.paths.map((path) => path.map((p) => [...p]));
		ctl._searchedPaths = ctl._currentPaths();
		ctl._state = "active";
		const searches = [];
		ctl.search = (auto) => searches.push(auto);
		ctl._onPopupOpen({ popup: { getElement: () => ({}) } });
		const panel = (selector, dataset) => () => ctl._onPanelClick({
			target: { closest: (s) => (s === selector ? { dataset } : null) } });
		const popupBtn = { dataset: { poiId: "two" }, disabled: false, textContent: "Add as waypoint" };
		const clicks = {
			add: panel("[data-poi-add]", { poiAdd: "two" }),
			remove: panel("[data-poi-remove]", { poiRemove: "one" }),
			build: panel("[data-poi-act]", { poiAct: "build" }),
			names: panel("[data-poi-act]", { poiAct: "update-names" }),
			popup: () => popupClick({ target: { closest: () => popupBtn } }),
		};
		fn({ ctl, plan, route, searches, calls, clicks, popupBtn });
	} finally {
		if (oldL) Object.defineProperty(globalThis, "L", oldL); else delete globalThis.L;
		if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow); else delete globalThis.window;
	}
}

const CLICKS = ["add", "remove", "build", "names", "popup"];

test("no click changes waypoints for a route that has changed or is loading", () => {
	for (const name of CLICKS) clickHarness(({ ctl, plan, route, searches, calls, clicks, popupBtn }) => {
		route.paths = [[north(0), north(3.01)]];
		clicks[name]();
		assert.deepEqual(calls, [], `${name}: planner untouched`);
		assert.deepEqual(plan.waypoints.map((w) => w.name), ["Old"], name);
		assert.deepEqual(searches, [true], `${name}: refreshes the list instead`);
		assert.equal(popupBtn.textContent, "Add as waypoint");
		ctl._state = "loading";
		clicks[name]();
		assert.deepEqual(calls, [], `${name}: nothing while loading`);
		assert.deepEqual(searches, [true], `${name}: the running search isn't restarted`);
	});
});

test("waypoint clicks work on an unchanged route, including points rounded by Undo", () => {
	const after = { add: ["Old", "Tap"], remove: [], build: ["Tap", "Tap"], names: ["Tap"], popup: ["Old", "Tap"] };
	for (const name of CLICKS) clickHarness(({ plan, route, searches, clicks }) => {
		route.paths = route.paths.map((path) => path.map((p) => p.map((v) => Number(v.toFixed(5)))));
		clicks[name]();
		assert.deepEqual(plan.waypoints.map((w) => w.name), after[name], name);
		assert.deepEqual(searches, [], name);
	});
});

test("an open popup shows that POIs are updating without dropping focus", () => {
	clickHarness(({ ctl }) => {
		const attrs = {};
		const btn = { disabled: false, textContent: "Add as waypoint",
			setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
		ctl._markers = new Map([["two", { isPopupOpen: () => true,
			getPopup: () => ({ getElement: () => ({ querySelector: () => btn }) }) }]]);
		ctl._setState("loading");
		assert.deepEqual([btn.disabled, btn.textContent, attrs["aria-disabled"]], [false, "Updating POIs…", "true"]);
		assert.match(ctl._popupHtml(ctl._pois[1]), /aria-disabled="true">Updating POIs…/, "and when opened meanwhile");
		ctl._setState("active");
		assert.deepEqual([btn.disabled, btn.textContent, "aria-disabled" in attrs], [false, "Add as waypoint", false]);
	});
});

test("a detached popup cannot add a POI missing from the refreshed results", () => {
	clickHarness(({ ctl, clicks, calls }) => {
		ctl._pois = [];
		clicks.popup();
		assert.deepEqual(calls, []);
	});
});

test("loading search disables waypoint mutations and keeps control focus", () => {
	const focusCalls = [];
	const make = (dataset, attrs = {}, disabled = false) => ({
		dataset, disabled, attrs,
		hasAttribute: (name) => name in attrs,
		getAttribute: (name) => attrs[name] ?? null,
		focus: (opts) => focusCalls.push({ dataset, opts }),
	});
	const refresh = make({ poiAct: "refresh" }, { "aria-disabled": "true" });
	const collapse = make({ poiAct: "collapse" });
	const add = make({ poiAdd: "tap" });
	const remove = make({ poiRemove: "other" });
	const panel = {
		classList: { contains: () => false, toggle: () => {} },
		querySelector: () => null,
		querySelectorAll: (sel) => sel === "[data-poi-row]" ? [{
			dataset: { poiRow: "other" },
			querySelectorAll: () => [remove],
		}] : [refresh, collapse, add, remove],
		contains: () => false,
		innerHTML: "",
	};
	const map = { getContainer: () => ({ classList: { toggle: () => {} } }) };
	const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
	const oldDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
	Object.defineProperty(globalThis, "window", { configurable: true, value: {
		leafletPlan: { waypoints: [], removeWaypoint() {} } } });
	try {
		const ctl = new RoutePoiController(map);
		ctl._panel = panel;
		ctl._state = "loading";
		ctl._added = new Set(["tap"]);
		const poi = (id, along) => ({ id, category: "water", type: "drinking_water", name: id,
			lat: 0, lng: 0, passes: [{ along, offset: 0 }], along, offset: 0 });
		ctl._pois = [poi("tap", 1000), poi("other", 1100)];
		ctl._renderPanel();
		assert.match(panel.innerHTML, /data-poi-act="refresh" aria-disabled="true"/);
		assert.match(panel.innerHTML, /data-poi-act="build" disabled/);
		assert.match(panel.innerHTML, /data-poi-remove="tap" disabled/);
		assert.match(panel.innerHTML, /data-poi-add="other" disabled/);
		ctl._restorePanelFocus(panel, { poiAct: "update-names" });
		assert.equal(focusCalls.at(-1).dataset.poiAct, "refresh", "removed Update names button falls back to refresh");
		Object.defineProperty(globalThis, "document", { configurable: true, value: { activeElement: add } });
		panel.contains = (node) => node === add;
		assert.deepEqual(ctl._capturePanelFocus(panel), { poiAdd: "tap" });
		ctl._restorePanelFocus(panel, { poiRemove: "tap" });
		assert.equal(focusCalls.at(-1).dataset.poiAdd, "tap", "add/remove toggle keeps focus on the same row");
	} finally {
		if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow);
		else delete globalThis.window;
		if (oldDoc) Object.defineProperty(globalThis, "document", oldDoc);
		else delete globalThis.document;
	}
});

test("survey marks: Queensland-only query for named good marks, without a record limit", () => {
	const urls = surveyMarkQueryUrls([152.8, -26.75, 153.0, -26.55]);
	assert.equal(urls.length, 3, "the three GDA sublayers");
	for (const u of urls) {
		const q = new URL(u).searchParams;
		assert.match(q.get("where"), /alt1_nm IS NOT NULL AND .*mrkcnd_de = 'Good'/);
		assert.equal(q.get("geometry"), "152.80000,-26.75000,153.00000,-26.55000");
		// With resultRecordCount this server returns only a couple of matches.
		assert.equal(q.get("resultRecordCount"), null);
	}
	assert.deepEqual(surveyMarkQueryUrls([150.9, -34, 151.3, -33.7]), [], "Sydney is outside Queensland");
});

test("survey marks: answers become named POIs with heights", () => {
	const S = "sirpub.prop.qld_surveycontrol_scdb.";
	const marks = parseSurveyMarks({ features: [
		{ attributes: { [S + "mrk_id"]: "104392", [S + "alt1_nm"]: "BIG PINEAPPLE", [S + "ahdheight"]: 302.772 }, geometry: { x: 152.911, y: -26.646 } },
		{ attributes: { [S + "mrk_id"]: "37398", [S + "alt1_nm"]: "SEAQ 322", [S + "ahdheight"]: null }, geometry: { x: 152.938, y: -26.706 } },
		{ attributes: { [S + "alt1_nm"]: "" }, geometry: { x: 1, y: 1 } },
		{ attributes: { [S + "alt1_nm"]: "NOWHERE" }, geometry: {} },
	] });
	assert.deepEqual(marks.map((m) => [m.name, m.ele, m.category, m.type]),
		[["Big Pineapple", 303, "marks", "survey_mark"], ["Seaq 322", null, "marks", "survey_mark"]]);
	assert.deepEqual(parseSurveyMarks(null), []);
	const box = routeBox([[[153, -26.7], [153.1, -26.6]]], 1000);
	assert.ok(box[0] < 153 && box[2] > 153.1 && box[1] < -26.7 && box[3] > -26.6, "padded around the route");
});

test("survey marks along the route join the results; a failed query leaves them out", async () => {
	const template = "https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf";
	const paths = [[[153.0, -26.7], [153.12, -26.7]]];
	const base = { resolveTemplate: (cb) => cb(null, template), fetchElevations: (_p, cb) => { cb(new Error("no dem")); return { cancel() {} }; } };
	const run = (fetchSurveyMarks) => new Promise((resolve) => {
		const transport = fakeTransport();
		let out = null;
		findRoutePois(paths, 100, { ...base, fetchTile: transport.fetchTile, fetchSurveyMarks }, (err, value) => { out = { err, value }; });
		(async () => { for (let i = 0; i < 200 && !out; i++) await transport.flush(); resolve(out); })();
	});
	const near = { category: "marks", type: "survey_mark", name: "Baroon", ele: 412, lng: 153.05, lat: -26.7004, markId: "1" };
	const far = { ...near, name: "Faraway", lat: -26.65, markId: "2" };
	const ok = await run((box, cb) => { assert.ok(box[0] < 153 && box[2] > 153.12); cb([near, far]); return { cancel() {} }; });
	assert.equal(ok.err, null);
	assert.deepEqual(ok.value.pois.filter((p) => p.category === "marks").map((p) => p.name), ["Baroon"], "only marks within reach of the route");
	const failed = await run((_box, cb) => { cb(null); return { cancel() {} }; });
	assert.equal(failed.err, null);
	assert.equal(failed.value.pois.filter((p) => p.category === "marks").length, 0);
});

test("survey marks start hidden until the user has seen the category", () => {
	const store = {};
	globalThis.GM_getValue = (k, d) => (k in store ? store[k] : d);
	globalThis.GM_setValue = (k, v) => { store[k] = v; };
	try {
		assert.ok(loadPrefs().hidden.includes("marks"), "new users: hidden");
		store.dw_route_poi_prefs = JSON.stringify({ hidden: ["food"] });
		assert.deepEqual(loadPrefs().hidden.sort(), ["food", "marks"], "existing users who never saw it: hidden too");
		const p = loadPrefs();
		p.hidden = p.hidden.filter((id) => id !== "marks");
		store.dw_route_poi_prefs = JSON.stringify(p);
		assert.deepEqual(loadPrefs().hidden, ["food"], "once switched on it stays on");
	} finally { delete globalThis.GM_getValue; delete globalThis.GM_setValue; }
});
