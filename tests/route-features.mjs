// Run with `node --test tests/route-features.mjs`; source modules only, no network.
// Course features for Up Ahead: creek crossings, track sections and climbs.
import test from "node:test";
import assert from "node:assert/strict";
import { measureRoute, routeParts, routeSignature } from "../src/utils/route-geometry.js";
import { resampleRoute } from "../src/utils/route-profile.js";
import {
	abbreviate, climbLabel, climbTopLabel, creekCrossings, findClimbs, trackSections,
} from "../src/utils/route-features.js";
import {
	RoutePoiController, courseFeatures, findRoutePois, looksGenerated, planUpAhead, thinClusters, waypointLabel, waypointPriority,
} from "../src/providers/route-pois.js";

// Routes run north from the equator, so offsets in both axes are metric.
const north = (km) => [0, km / 111.195];
const east = (m) => m / 111195;
const at = (km, m = 0) => [east(m), north(km)[1]];
const route = (...km) => measureRoute(routeParts([km.map(north)]));
const near = (actual, expected, tolerance, label) =>
	assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected} (±${tolerance})`);

test("creek crossings merge tile duplicates and wandering creeks, and share repeat passes", () => {
	const r = route(0, 3);
	const creek = { name: "Test Creek", cls: "stream", line: [at(1.003, -200), at(0.997, 200)] };
	const zigzag = { name: "", cls: "stream", line: [at(2.0, -30), at(2.02, 30), at(2.04, -30), at(2.06, 30), at(2.08, -30)] };
	const found = creekCrossings(r, [creek, { ...creek }, zigzag]);
	assert.equal(found.length, 2, "tile copy and zig-zag crossings merge");
	near(found[0].passes[0], 1000, 5, "named crossing along the route");
	assert.equal(found[0].name, "Test Creek");
	near(found[1].passes[0], 2010, 15, "first crossing of the wandering creek");
	assert.equal(found[1].passes.length, 1);

	const outAndBack = measureRoute(routeParts([[north(0), north(2)], [north(2), north(0)]]));
	const both = creekCrossings(outAndBack, [creek]);
	assert.equal(both.length, 1, "one feature for the same spot");
	assert.equal(both[0].passes.length, 2);
	near(both[0].passes[1], 3000, 5, "return pass");
	assert.deepEqual(creekCrossings(r, [{ name: "Far Creek", line: [at(1, 500), at(1, 900)] }]), []);
	const twoCreeks = creekCrossings(r, [
		{ name: "Creek A", cls: "stream", line: [at(1.0, -200), at(1.0, 200)] },
		{ name: "Creek B", cls: "stream", line: [at(1.05, -200), at(1.05, 200)] },
	]);
	assert.deepEqual(twoCreeks.map((c) => c.name), ["Creek A", "Creek B"], "different creeks stay separate");
});

test("track sections start where the route moves onto a differently named way", () => {
	const samples = resampleRoute(route(0, 3));
	const road = (name, fromKm, toKm, m = 5, cls = "track") => ({ name, cls, line: [at(fromKm, m), at(toKm, m)] });
	const sections = trackSections(samples, [
		road("Alpha Road", 0, 1.2, 5, "minor"),
		road("Beta Track", 1.2, 2.0), road("Beta Track", 2.06, 3.0), // an unmapped 60 m gap
		{ name: "Gamma Lane", cls: "minor", line: [at(2.5, -80), at(2.5, 80)] }, // crossing side road
		road("Far Track", 0, 3, 200),
	]);
	assert.deepEqual(sections.map((s) => s.name), ["Beta Track"], "starts at 0 km, spurs and gaps don't count");
	near(sections[0].along, 1200, 60, "section start");
	near(sections[0].to, 3000, 60, "section end");
	assert.equal(sections[0].cls, "track");

	const back = trackSections(samples, [road("Alpha Road", 0.2, 1), road("Beta Track", 1, 2), road("Alpha Road", 2, 3)]);
	assert.deepEqual(back.map((s) => s.name), ["Alpha Road", "Beta Track", "Alpha Road"], "a name can return");
	[200, 1000, 2000].forEach((m, i) => near(back[i].along, m, 60, back[i].name + " start"));
	assert.deepEqual(trackSections(samples, [road("Short Way", 1, 1.2)]), [], "under 300 m");
	assert.deepEqual(trackSections(samples, []), []);
	const far = trackSections(samples, [road("Beta Track", 0.2, 1), road("Beta Track", 1.8, 2.8)]);
	assert.deepEqual(far.map((s) => [s.name, Math.round(s.along), Math.round(s.to)]),
		[["Beta Track", 200, 1000], ["Beta Track", 1800, 2800]], "a gap over gapM keeps two sections");
	const twoParts = measureRoute(routeParts([[north(0), north(1)], [[east(1000), 0], [east(1000), north(1)[1]]]]));
	const roads = [
		{ name: "Loop Track", cls: "track", line: [north(0), north(1)] },
		{ name: "Loop Track", cls: "track", line: [[east(1000), 0], [east(1000), north(1)[1]]] },
	];
	assert.equal(trackSections(resampleRoute(twoParts), roads, { skipStartM: 0 }).length, 2,
		"separate parts do not merge track sections");
});

test("a side road at the far end of a gap doesn't join the track either side of it", () => {
	const samples = resampleRoute(route(0, 3));
	const line = (name, a, b) => ({ name, cls: "track", line: [a, b] });
	const cross = (km) => line("Cross Road", at(km, -80), at(km, 80));
	const sections = (from, resume, ...more) => trackSections(samples,
		[line("Alpha Track", at(from, 5), at(1, 5)), line("Alpha Track", at(resume, 5), at(3, 5)), ...more])
		.map((s) => [Math.round(s.along), Math.round(s.to)]);
	assert.deepEqual(sections(0.2, 1.8, cross(1.8)), [[200, 1000], [1850, 3000]]);
	assert.deepEqual(sections(0, 1.8, cross(1.8)), [[1850, 3000]], "the later section survives one at the start");
	assert.deepEqual(sections(0.2, 1.8, cross(1.7), cross(1.8)), [[200, 1000], [1850, 3000]], "several side roads");
	assert.deepEqual(sections(0.2, 1, cross(1.8)), [[200, 3000]], "a side road without a gap still doesn't split it");
	assert.deepEqual(sections(0.2, 1.06, cross(1.05)), [[200, 3000]], "nor does one in a short unmapped link");
});

const profile = (samples, fn) => Float64Array.from(samples, (s) => fn(s.along));

test("climbs follow ClimbPro-style rules: enough gain, steep enough, small dips ignored", () => {
	const samples = resampleRoute(route(0, 6));
	const climbing = profile(samples, (m) => {
		let h = 100;
		if (m > 1000) h += Math.min(m - 1000, 2000) * 0.05; // 100 m over 2 km
		if (Math.abs(m - 2000) < 100) h -= 8; // a dip inside the climb
		if (m > 4000 && m <= 4500) h += (m - 4000) * 0.06; // a 30 m bump
		if (m > 4500 && m <= 5000) h += 30 - (m - 4500) * 0.06;
		return h;
	});
	const climbs = findClimbs(samples, climbing);
	assert.equal(climbs.length, 1, "the dip doesn't split it and the bump is too small");
	const [c] = climbs;
	near(c.from, 1000, 150, "base");
	near(c.to, 3000, 150, "top");
	near(c.gain, 100, 4, "gain");
	near(c.grade, 0.05, 0.01, "average grade");
	assert.ok(c.steepest >= c.grade, "steepest stretch");
	assert.equal(samples[c.startIndex].along, c.from);

	const gentle = profile(samples, (m) => 100 + m * 0.01); // 60 m at 1%
	assert.deepEqual(findClimbs(samples, gentle), [], "too gentle");
	assert.equal(findClimbs(samples, gentle, { minGrade: 0.005 }).length, 1);

	const seventy = profile(samples, (m) => 100 + Math.max(0, Math.min(m - 1000, 2000)) * 0.035);
	assert.equal(findClimbs(samples, seventy).length, 1, "70 m climb");
	const holed = seventy.map((v, i) => (samples[i].along > 1700 && samples[i].along < 2300 ? NaN : v));
	assert.deepEqual(findClimbs(samples, holed), [], "a missing tile splits it into halves too small to count");
	const pinhole = seventy.map((v, i) => (samples[i].along === 2000 ? NaN : v));
	assert.equal(findClimbs(samples, pinhole).length, 1, "smoothing bridges a single missing sample");
	const longClimb = profile(samples, (m) => 100 + Math.max(0, Math.min(m - 500, 5000)) * 0.05);
	const doubleHole = longClimb.map((v, i) => (samples[i].along === 3000 || samples[i].along === 3050 ? NaN : v));
	assert.equal(findClimbs(samples, doubleHole).length, 2, "a two-sample gap splits the climb");
	const split = samples.map((s) => ({ ...s, partStart: s.along === 2000 }));
	assert.deepEqual(findClimbs(split, seventy), [], "a gap between route parts splits it too");
	assert.deepEqual(findClimbs(samples, null), []);
	assert.deepEqual(findClimbs(samples, seventy.slice(1)), [], "length mismatch");
});

test("a climb keeps its full gain when the route or its known heights start or end on it", () => {
	// 45 m at 10%: the same hill, wherever the route is cut.
	const hill = (from) => (m) => 100 + Math.max(0, Math.min(m - from, 450)) * 0.1;
	const check = (samples, elevations, label) => {
		const climbs = findClimbs(samples, elevations);
		assert.equal(climbs.length, 1, label);
		near(climbs[0].gain, 45, 0.5, label + " gain");
	};
	const long = resampleRoute(route(0, 3));
	check(long, profile(long, hill(1000)), "mid-route");
	check(long, profile(long, hill(0)), "starts at the foot");
	const summit = resampleRoute(route(0, 1.45));
	check(summit, profile(summit, hill(1000)), "finishes at the top");
	const only = resampleRoute(route(0, 0.45));
	check(only, profile(only, hill(0)), "nothing but the climb");
	// Two or more unknown heights just past the top end the known profile there.
	check(long, profile(long, hill(1000)).map((v, i) => (long[i].along > 1460 && long[i].along < 1660 ? NaN : v)), "missing past the top");
	// One unknown height at the very end is not guessed at.
	const tail = resampleRoute(route(0, 1.5));
	check(tail, profile(tail, hill(1000)).map((v, i) => (i === tail.length - 1 ? NaN : v)), "last height missing");
});

test("a gentle rise between two climbs neither duplicates nor hides them", () => {
	for (const flat of [800, 2000]) for (const grade of [0.005, 0]) for (const noise of [0, 0.3]) {
		const label = `${flat} m at ${grade}, noise ${noise}`;
		const samples = resampleRoute(route(0, (2000 + flat) / 1000));
		const climbs = findClimbs(samples, profile(samples, (m) => 100 + Math.min(m, 1000) * 0.05 +
			Math.max(0, Math.min(m - 1000, flat)) * grade + Math.max(0, m - 1000 - flat) * 0.05 +
			noise * Math.sin(m * 1.7)));
		assert.equal(climbs.length, 2, label);
		for (const c of climbs) near(c.gain, 49, 3, label + " gain");
		near(climbs[0].to, 1000, 150, label + " first top");
		near(climbs[1].from, 1000 + flat, 150, label + " second base");
	}
	// Steps under 1% inside a climb, too short to be level ground, don't split it.
	const samples = resampleRoute(route(0, 3));
	const steps = findClimbs(samples, profile(samples, (m) =>
		100 + Math.floor(m / 500) * 25 + Math.min(m % 500, 300) / 12));
	assert.equal(steps.length, 1, "a stepped climb stays whole");
	near(steps[0].gain, 150, 6, "stepped gain");
});

test("climb names fit the watch, shortening rather than truncating", () => {
	const climb = { gain: 171.4, length: 3712 };
	assert.equal(climbLabel(climb), "Climb 171m 3.7k");
	assert.equal(climbLabel(climb, false), "Climb 562ft", "imperial full form is 17 characters");
	assert.equal(climbLabel(climb, true, 6), "+171m");
	assert.equal(climbTopLabel(climb), "Top 171m climb");
	assert.equal(climbTopLabel(climb, true, 8), "Top 171m");
	assert.equal(climbTopLabel(climb, true, 4), "Top");
	assert.equal(abbreviate("East Cedar Creek"), "East Cedar Ck");
	assert.equal(abbreviate("Mount Coot-tha Road"), "Mt Coot-tha Rd");
	assert.equal(abbreviate("Mountain Creek Track"), "Mtn Ck Trk");
	assert.equal(abbreviate("Creekside Drive"), "Creekside Dr", "whole words only");

	const item = { type: "climb", climb, name: "Climb 171m 3.7k", along: 13100 };
	assert.equal(waypointLabel(item), "Climb 171m 3.7k");
	assert.equal(waypointLabel(item, { mode: "km" }), "13k Climb 171m");
	assert.equal(waypointLabel(item, { mode: "km", maxLength: 10 }), "13k +171m", "very short name limits keep the gain");
	const top = { type: "climb_top", climb, name: "Top 171m climb", along: 16800 };
	assert.equal(waypointLabel(top, { mode: "km" }), "17k Top 171m");
	const creek = { type: "creek_crossing", name: "East Cedar Creek", along: 13040 };
	assert.equal(waypointLabel(creek), "East Cedar Creek", "fits without shortening");
	assert.equal(waypointLabel(creek, { mode: "km" }), "13k East Cedar C");
	assert.equal(waypointLabel({ type: "track_section", name: "Turpentine Track", along: 16800 }, { mode: "km" }),
		"17k Turpentine T");
	assert.equal(waypointLabel({ type: "track_section", name: "Python Break Track", along: 900 }), "Python Break Trk");
});

// One synthetic z14 tile per request: a creek across the route at 0.5 km.
const varint = (n) => { const out = []; do { let b = n & 0x7f; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n); return out; };
const zig = (n) => (n << 1) ^ (n >> 31);
const bytes = (s) => [...Buffer.from(s, "utf8")];
const field = (num, wt, payload) => [...varint((num << 3) | wt), ...(wt === 2 ? [...varint(payload.length), ...payload] : payload)];
function creekTile(url, lat) {
	const [, z, x, y] = /\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(url).map(Number);
	const n = 2 ** z, r = lat * Math.PI / 180;
	const py = Math.round(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n - y) * 4096);
	const feature = field(2, 2, [
		...field(2, 2, [0, 0, 1, 1].flatMap(varint)),
		...field(3, 0, varint(2)),
		...field(4, 2, [9, zig(0), zig(py), (1 << 3) | 2, zig(4096), zig(0)].flatMap(varint)),
	]);
	void x;
	return new Uint8Array(field(3, 2, [
		...field(15, 0, varint(2)), ...field(1, 2, bytes("waterway")), ...feature,
		...field(3, 2, bytes("class")), ...field(3, 2, bytes("name")),
		...field(4, 2, field(1, 2, bytes("stream"))), ...field(4, 2, field(1, 2, bytes("Sample Creek"))),
		...field(5, 0, varint(4096)),
	])).buffer;
}

test("a search returns POIs, creek crossings and climbs in route order, and survives missing elevations", async () => {
	const lng = 153.01, lat0 = -26.7;
	const paths = [[[lng, lat0], [lng, lat0 + 3 / 111.195]]];
	const creekLat = lat0 + 0.5 / 111.195;
	const opts = (fetchElevations) => ({
		resolveTemplate: (cb) => cb(null, "https://tiles.openfreemap.org/features/{z}/{x}/{y}.pbf"),
		fetchTile: (url, cb) => { setTimeout(() => cb(null, creekTile(url, creekLat)), 0); return { abort() {} }; },
		fetchElevations,
	});
	const search = (fetchElevations) => new Promise((resolve) => findRoutePois(paths, 100, opts(fetchElevations),
		(err, result) => resolve({ err, result })));
	const climbProfile = (samples, cb) => { cb(null, Float64Array.from(samples, (s) => 50 + Math.max(0, Math.min(s.along - 1000, 1500)) * 0.06)); return { cancel() {} }; };

	const { err, result } = await search(climbProfile);
	assert.equal(err, null);
	assert.deepEqual(result.pois.map((p) => p.type), ["creek_crossing", "climb", "climb_top"]);
	const [creek, climb, top] = result.pois;
	assert.equal(creek.name, "Sample Creek");
	near(creek.along, 500, 10, "creek");
	assert.equal(creek.offset, 0);
	near(climb.along, 1000, 150, "climb base");
	assert.equal(climb.name, "Climb 90m 1.5k");
	near(top.along, 2500, 150, "climb top");
	assert.equal(top.ele, 140);
	assert.equal(result.elevations.length, result.samples.length);
	assert.equal(result.elevationError, null);

	const partial = await search((samples, cb) => {
		cb(null, Float64Array.from(samples, (s) => 50 + Math.max(0, Math.min(s.along - 1000, 1500)) * 0.06), { failed: 1, total: 3 });
		return { cancel() {} };
	});
	assert.equal(partial.err, null);
	assert.equal(partial.result.elevationError, null);
	assert.equal(partial.result.elevationMissing, 1);
	assert.equal(partial.result.elevationTileCount, 3);
	const failed = await search((samples, cb) => { cb(new Error("offline")); return { cancel() {} }; });
	assert.deepEqual(failed.result.pois.map((p) => p.type), ["creek_crossing"], "no climbs without elevations");
	assert.match(failed.result.elevationError.message, /offline/);
	assert.equal(failed.result.elevations, null);
	const thrown = await search(() => { throw new Error("no GM_xmlhttpRequest"); });
	assert.equal(thrown.err, null, "a throwing elevation fetch doesn't break the search");
});

const item = (id, category, type, along, km = along / 1000) => ({
	id, category, type, name: "", along, offset: 0, lat: north(km)[1], lng: 0, passes: [{ along, offset: 0 }],
});

test("bulk adding keeps only the most useful item per 100 m stretch", () => {
	const cluster = [
		item("wc", "toilets", "toilets", 19800), item("p", "parking", "parking", 19810),
		item("picnic", "parking", "picnic_site", 19850), item("top", "climbtop", "climb_top", 19900),
	];
	const creekThenClimb = [item("creek", "creek", "creek_crossing", 23900), item("climb", "climb", "climb", 23920)];
	const covered = [item("track", "track", "track_section", 30250)];
	const takenCreek = item("creek2", "creek", "creek_crossing", 30200);
	const kept = thinClusters([...cluster, ...creekThenClimb, ...covered], [takenCreek]);
	assert.deepEqual(kept.map((p) => p.id), ["wc", "climb"], "toilets beat the car park, picnic area and climb top");
	assert.ok(waypointPriority({ category: "water" }) < waypointPriority({ category: "toilets" }));
	assert.ok(waypointPriority({ category: "parking", type: "picnic_site" }) < waypointPriority({ category: "parking", type: "parking" }));
	const ties = thinClusters([item("a", "creek", "creek_crossing", 1000), item("b", "creek", "creek_crossing", 1050)]);
	assert.deepEqual(ties.map((p) => p.id), ["a"], "ties go to the first along the route");
	assert.deepEqual(thinClusters([item("x", "food", "cafe", 0), item("y", "food", "cafe", 101)]).map((p) => p.id), ["x", "y"]);
	assert.deepEqual(thinClusters([]), []);

	// Spacing is checked against the item actually kept, not just a window start.
	const close = [item("food", "food", "cafe", 0), item("water", "water", "drinking_water", 95),
		item("wc", "toilets", "toilets", 105)];
	assert.deepEqual(thinClusters(close).map((p) => p.id), ["water"], "95 m and 105 m items cannot both be kept");
	const userStop = item("stop", "creek", "creek_crossing", 150);
	assert.deepEqual(thinClusters(close, [userStop]).map((p) => p.id), ["food"],
		"items near the user's waypoint are left out; one 150 m away stays");
});

test("Build Up Ahead skips clustered items and says how many it left out", () => {
	const added = [];
	const plan = {
		waypoints: [], waypointNameLength: 16, waypointCountMax: 999999, unitsMetric: true,
		addWaypoint(latLng, name) {
			added.push(name);
			const wp = { marker: { getLatLng: () => ({ lat: latLng[0], lng: latLng[1] }) }, name };
			this.waypoints.push(wp);
			return wp;
		},
	};
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		ctl._pois = [
			{ ...item("wc", "toilets", "toilets", 19800), name: "Toilets" },
			{ ...item("p", "parking", "parking", 19810), name: "" },
			{ ...item("picnic", "parking", "picnic_site", 19850), name: "Day Use Area" },
			{ ...item("climb", "climb", "climb", 23920), name: "Climb 72m 0.7k" },
		];
		ctl._buildUpAhead();
		assert.deepEqual(added, ["Toilets", "Climb 72m 0.7k"]);
		assert.match(ctl._status.text, /^Up Ahead built: 2 added \(2 next to a more useful one left out\)/);
		ctl._buildUpAhead();
		assert.equal(ctl._status.text, "Up Ahead already matches what's shown.", "the covered stretches get nothing more");
		assert.equal(added.length, 2);
	} finally { delete globalThis.window; }
});

test("bulk adding spaces stops on every pass of an out-and-back or lapped route", () => {
	// 10 km out and back: what is beside the road at 2 km is passed again at 18.
	const both = (id, category, type, km) => ({ ...item(id, category, type, km * 1000),
		passes: [{ along: km * 1000, offset: 0 }, { along: 20000 - km * 1000, offset: 0 }] });
	const tap = both("tap", "water", "drinking_water", 2);
	const returnClimb = item("climb", "climb", "climb", 17960, 2.04);
	assert.deepEqual(thinClusters([tap, returnClimb]).map((p) => p.id), ["tap"], "a climb on the way back, 40 m from the tap");
	assert.deepEqual(thinClusters([returnClimb], [tap]), [], "nor beside your own waypoint");
	const clear = item("clear", "climb", "climb", 17850, 2.15);
	assert.deepEqual(thinClusters([tap, clear]).map((p) => p.id), ["tap", "clear"], "150 m away stays");

	// Only one waypoint is added per spot, so the more useful one must go there.
	withPlanner("return-leg", (ctl, plan) => {
		ctl._pois = [{ ...both("creek", "creek", "creek_crossing", 2), name: "Creek" },
			{ ...item("climb", "climb", "climb", 18000, 2), name: "Climb 90m" }];
		ctl._buildUpAhead();
		assert.deepEqual(plan.waypoints.map((w) => w.name), ["Climb 90m"]);
		ctl._buildUpAhead();
		assert.equal(ctl._status.text, "Up Ahead already matches what's shown.");
	});

	// The same climb on each of three laps is one spot.
	withPlanner("laps", (ctl, plan) => {
		ctl._pois = [1000, 6000, 11000].map((along, i) => ({ ...item("lap" + i, "climb", "climb", along, 1), name: "Climb 90m" }));
		ctl._buildUpAhead();
		assert.equal(plan.waypoints.length, 1);
		const undo = plan.undoStack.length;
		ctl._buildUpAhead();
		assert.equal(ctl._status.text, "Up Ahead already matches what's shown.");
		assert.equal(plan.undoStack.length, undo, "no empty Undo step");
	});
});

test("a repeated climb between sample points needs one pair of waypoints but keeps every climb in the list", () => {
	// Three 4.02 km laps: the 50 m sample grid shifts between passes.
	const lap = [at(0), at(1.005), at(1.005, 1005), at(0, 1005)];
	const r = measureRoute([[...lap, ...lap, ...lap, at(0)]]);
	const samples = resampleRoute(r);
	const elevations = samples.map(p => Math.max(0, Math.min(60, (p.lat * 111195 - 200) / 10)));
	const features = courseFeatures({ route: r, samples, elevations, lines: [] });
	assert.equal(features.length, 6);
	assert.ok(features.every(p => p.passes.length === 1 && p.passes[0].along === p.along));
	assert.deepEqual(thinClusters(features).map(p => p.type), ["climb", "climb_top"]);

	// A different path nearby is not another lap of this one.
	const parallel = measureRoute([[at(0), at(1)], [at(0, 30), at(1, 30)]]);
	const points = resampleRoute(parallel);
	const hills = courseFeatures({ route: parallel, samples: points, lines: [],
		elevations: points.map(p => p.lat * 111195 * 0.08) });
	assert.equal(thinClusters(hills).length, 4);
});

test("generated names are recognised in either mode and at any distance", () => {
	const kiosk = { name: "Kiosk", type: "cafe", category: "food", along: 4200 };
	assert.equal(looksGenerated("Kiosk", kiosk), true);
	assert.equal(looksGenerated("4.2k Kiosk", kiosk), true);
	assert.equal(looksGenerated("17k Kiosk", kiosk), true, "an old distance still counts");
	assert.equal(looksGenerated("2.6mi Kiosk", kiosk), true);
	assert.equal(looksGenerated("Kiosk (coffee!)", kiosk), false, "your own wording is yours");
	assert.equal(looksGenerated("4.2k Coffee", kiosk), false);
	assert.equal(looksGenerated("", kiosk), false);
	const creek = { name: "East Cedar Creek", type: "creek_crossing", category: "creek", along: 13040 };
	assert.equal(looksGenerated("13k East Cedar C", creek), true, "shortened to fit beside the distance");
	assert.equal(looksGenerated("9.9k East Cedar", creek), true);
	assert.equal(looksGenerated(waypointLabel(creek, { mode: "km" }), creek), true);
	assert.equal(looksGenerated("Toilets", { name: "", type: "toilets", category: "toilets", along: 0 }), true);
});

const wp = (id, km, name, mine, offM = 0) => ({ id, lat: north(km)[1], lng: east(offM), name, mine });

test("Build Up Ahead replaces only its own waypoints and leaves yours alone", () => {
	const pois = [
		item("wc", "toilets", "toilets", 1000), item("park", "parking", "parking", 1050),
		item("creek", "creek", "creek_crossing", 5000), item("climb", "climb", "climb", 9000),
	];
	// Nothing on the plan yet: one per 100 m stretch.
	const fresh = planUpAhead(pois, []);
	assert.deepEqual(fresh.add.map((p) => p.id), ["wc", "creek", "climb"]);
	assert.deepEqual([fresh.remove.length, fresh.kept, fresh.skipped], [0, 0, 1]);

	// Its own from last time: one still wanted, one whose POI has gone
	// (the route moved), and one of yours that sits on no POI at all.
	const second = planUpAhead(pois, [
		wp("a", 1, "Toilets", true), wp("b", 7, "Climb 60m 1.0k", true), wp("c", 3, "Car drop", false),
	]);
	assert.deepEqual(second.add.map((p) => p.id), ["creek", "climb"]);
	assert.deepEqual(second.remove.map((w) => w.id), ["b"], "its own stale waypoint goes");
	assert.equal(second.kept, 1);

	// Your waypoint on the car park keeps that stretch: the toilets beside it
	// are not added, and the script's own toilets waypoint is taken away.
	const yours = planUpAhead(pois, [wp("a", 1, "Toilets", true), wp("mine", 1.05, "Meet crew", false)]);
	assert.deepEqual(yours.add.map((p) => p.id), ["creek", "climb"]);
	assert.deepEqual(yours.remove.map((w) => w.id), ["a"]);
	const never = planUpAhead(pois, [wp("x", 5, "My creek", false), wp("y", 20, "Elsewhere", false)]);
	assert.deepEqual(never.remove, [], "waypoints that aren't the script's are never removed");
	assert.deepEqual(never.add.map((p) => p.id), ["wc", "climb"]);

	// A hidden kind (not in the shown list) loses the script's waypoint.
	const hidden = planUpAhead(pois.filter((p) => p.category !== "creek"), [wp("k", 5, "Creek crossing", true)]);
	assert.deepEqual(hidden.remove.map((w) => w.id), ["k"]);
	assert.deepEqual(planUpAhead([], []), { add: [], remove: [], kept: 0, skipped: 0 });
});

// A planner stand-in with markers, undo points and removal, as on dynamic.watch.
function fakePlanner(routeId) {
	let seq = 0;
	const plan = {
		routeId, waypoints: [], undoStack: [], waypointNameLength: 16, waypointCountMax: 999999, unitsMetric: true,
		setUndoPoint() {
			this.undoStack.push({ waypoints: this.waypoints.map(w => {
				const { lat, lng } = w.marker.getLatLng();
				return { name: w.name, location: [lat, lng] };
			}) });
		},
		undo({ replay = true } = {}) {
			const { waypoints } = this.undoStack.pop();
			for (const w of this.waypoints) this.map?.fire("layerremove", { layer: w.marker });
			this.waypoints = [];
			for (const { location, name } of waypoints) {
				// Native Undo calls addWaypoint, recording each partial restore.
				if (replay) this.addWaypoint(location, name);
				else this.waypoints.push(this.makeWaypoint(location, name));
			}
		},
		makeWaypoint(latLng, name) {
			let tip = name;
			return {
				markerId: "m" + (++seq), name,
				marker: {
					getLatLng: () => ({ lat: latLng[0], lng: latLng[1] }),
					getTooltip: () => ({}), setTooltipContent: (text) => { tip = text; },
				},
				tooltip: () => tip,
			};
		},
		addWaypoint(latLng, name) {
			const w = this.makeWaypoint(latLng, name);
			this.setUndoPoint();
			this.waypoints.push(w);
			this.map?.fire("layeradd", { layer: w.marker });
			return w;
		},
		removeWaypoint(id) {
			this.setUndoPoint();
			this.waypoints.splice(this.waypoints.findIndex((w) => w.markerId == id), 1);
		},
	};
	return plan;
}

test("names follow the route, and a rebuilt Up Ahead is one Undo step", () => {
	const store = {};
	globalThis.GM_getValue = (key, fallback) => (key in store ? store[key] : fallback);
	globalThis.GM_setValue = (key, value) => { store[key] = value; };
	const plan = fakePlanner(777);
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		// `km` fixes where the POI is; `along` is how far along the route it falls.
		const named = (id, category, type, along, name, km) => ({ ...item(id, category, type, along, km), name });
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		ctl._prefs.nameMode = "km";
		ctl._pois = [named("tap", "water", "drinking_water", 4200, "Tap", 4.2), named("kiosk", "food", "cafe", 9000, "Kiosk", 9)];
		plan.addWaypoint([north(6)[1], 0], "My own spot");
		ctl._buildUpAhead();
		assert.deepEqual(plan.waypoints.map((w) => w.name), ["My own spot", "4.2k Tap", "9.0k Kiosk"]);
		assert.equal(ctl._staleNames().length, 0);

		// The route gains 1.3 km before both: same places, new distances.
		ctl._pois = [named("tap", "water", "drinking_water", 5500, "Tap", 4.2), named("kiosk", "food", "cafe", 10300, "Kiosk", 9)];
		assert.deepEqual(ctl._staleNames().map((s) => [s.rec.name, s.name]), [["4.2k Tap", "5.5k Tap"], ["9.0k Kiosk", "10k Kiosk"]]);
		const undoBefore = plan.undoStack.length;
		ctl._updateNames();
		assert.deepEqual(plan.waypoints.map((w) => w.name), ["My own spot", "5.5k Tap", "10k Kiosk"]);
		assert.equal(plan.waypoints[1].tooltip(), "5.5k Tap", "the marker's label is updated too");
		assert.equal(plan.undoStack.length, undoBefore + 1, "one undo point for the whole rename");
		assert.equal(ctl._status.text, "Updated 2 waypoint names — save the route to keep them.");
		assert.equal(ctl._staleNames().length, 0);

		// A later visit (new controller) still knows which waypoints are its own.
		const later = new RoutePoiController({});
		later._renderPanel = () => {};
		later._prefs.nameMode = "km";
		// The route no longer passes the kiosk; a toilet block appears instead.
		later._pois = [named("tap", "water", "drinking_water", 5500, "Tap", 4.2), item("wc", "toilets", "toilets", 12000, 15)];
		const undoAt = plan.undoStack.length;
		later._buildUpAhead();
		assert.deepEqual(plan.waypoints.map((w) => w.name), ["My own spot", "5.5k Tap", "12k Toilets"]);
		assert.equal(later._status.text, "Up Ahead built: 1 added, 1 removed — one Undo reverts it; save the route to keep it.");
		assert.equal(plan.undoStack.length, undoAt + 1, "one undo point for the whole rebuild");
		assert.deepEqual(plan.undoStack.at(-1).waypoints.map(w => w.name), ["My own spot", "5.5k Tap", "10k Kiosk"], "and it is the state before the rebuild");

		// A waypoint you renamed is yours from then on.
		plan.waypoints[1].name = "Tap (slow)";
		later._ledger = null;
		later._pois = [];
		later._buildUpAhead();
		assert.ok(plan.waypoints.some((w) => w.name === "Tap (slow)"), "not removed, though nothing is shown there now");
		assert.ok(!plan.waypoints.some((w) => w.name === "12k Toilets"), "its own waypoint with nothing shown is removed");
		assert.ok(plan.waypoints.some((w) => w.name === "My own spot"));
	} finally { delete globalThis.window; delete globalThis.GM_getValue; delete globalThis.GM_setValue; }
});

// Run `fn(ctl, plan, store)` with a fake planner and an in-memory GM store.
function withPlanner(routeId, fn) {
	const store = {};
	globalThis.GM_getValue = (key, fallback) => (key in store ? store[key] : fallback);
	globalThis.GM_setValue = (key, value) => { store[key] = value; };
	const plan = fakePlanner(routeId);
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		ctl._prefs.hidden = [];
		fn(ctl, plan, store);
	} finally { delete globalThis.window; delete globalThis.GM_getValue; delete globalThis.GM_setValue; }
}

// The planner fires Leaflet events synchronously, then returns to the browser
// before the next press of Undo, even for a rapid double click.
async function withMapUndo(fn) {
	const plan = fakePlanner("native");
	const events = new Map();
	const map = plan.map = {
		on(names, f) {
			for (const name of names.split(" ")) {
				if (!events.has(name)) events.set(name, new Set());
				events.get(name).add(f);
			}
		},
		off(names, f) { for (const name of names.split(" ")) events.get(name)?.delete(f); },
		fire(name, e) { for (const f of events.get(name) || []) f(e); },
	};
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		const ctl = new RoutePoiController(map);
		ctl._renderPanel = () => {};
		ctl._prefs.hidden = [];
		ctl._pois = [item("wc", "toilets", "toilets", 1000), item("park", "parking", "parking", 3000)];
		await fn(ctl, plan);
	} finally { delete globalThis.window; }
}

test("consecutive native Undos reverse whole script edits, preserving earlier planner history", async () => {
	await withMapUndo(async (ctl, plan) => {
		plan.addWaypoint([0, 0], "My stop");
		const older = plan.undoStack[0];
		ctl._buildUpAhead();
		const built = plan.waypoints.map(w => w.name);
		const buildStep = plan.undoStack[1];
		ctl._prefs.hidden = ["toilets"];
		ctl._buildUpAhead();
		plan.undo();
		await Promise.resolve();
		assert.deepEqual(plan.waypoints.map(w => w.name), built);
		assert.equal(plan.undoStack.length, 2);
		assert.equal(plan.undoStack[1], buildStep);
		plan.undo();
		await Promise.resolve();
		assert.deepEqual(plan.waypoints.map(w => w.name), ["My stop"]);
		assert.equal(plan.undoStack.length, 1);
		assert.equal(plan.undoStack[0], older);
		assert.deepEqual(ctl._mine(), []);
	});
});

test("keep history for native edits, unexpected snapshots and changes following Undo", async () => {
	for (const change of ["native edit", "different stop", "different location", "new edit", "route switch", "other history"]) {
		await withMapUndo(async (ctl, plan) => {
			plan.addWaypoint([0, 0], "My stop");
			ctl._buildUpAhead();
			if (change === "native edit") plan.addWaypoint([1, 1], "Later");
			else ctl._removeWaypoint(ctl._pois[0]);
			plan.undo();
			if (change === "different stop") plan.undoStack.at(-1).waypoints[0].name = "Other";
			if (change === "different location") plan.undoStack.at(-1).waypoints[0].location[1] += 0.001;
			if (change === "new edit") plan.addWaypoint([1, 1], "Later");
			if (change === "route switch") plan.routeId = "another";
			if (change === "other history") plan.undoStack[1] = { waypoints: [] };
			const history = plan.undoStack.slice();
			await Promise.resolve();
			assert.deepEqual(plan.undoStack, history, change);
		});
	}
});

test("undoing the first script edit does not leave a partial plan to undo", async () => {
	await withMapUndo(async (ctl, plan) => {
		plan.waypoints.push(plan.makeWaypoint([0, 0], "Original"));
		ctl._buildUpAhead();
		plan.undo();
		await Promise.resolve();
		assert.equal(plan.undoStack.length, 0);
		assert.deepEqual(plan.waypoints.map(w => w.name), ["Original"]);
	});
});

test("Undo of a rebuild restores which stops belong to Up Ahead, including after reopening", () => {
	withPlanner("rebuild", (ctl, plan) => {
		const tap = { ...item("tap", "water", "drinking_water", 4200), name: "Tap" };
		plan.addWaypoint([north(1)[1], 0], "Tap");
		ctl._pois = [tap, item("wc", "toilets", "toilets", 9000)];
		ctl._buildUpAhead();
		const before = plan.undoStack.length;
		ctl._prefs.hidden = ["water"];
		ctl._buildUpAhead();
		assert.deepEqual(plan.waypoints.map(w => w.name), ["Tap", "Toilets"]);
		plan.undo();
		assert.deepEqual(plan.undoStack.slice(before).map(s => s.waypoints.length), [0, 1, 2]);
		assert.deepEqual(ctl._waypointRecords().map(w => w.mine), [false, true, true]);
		const later = new RoutePoiController({});
		later._renderPanel = () => {};
		later._prefs.hidden = ["water"];
		later._pois = ctl._pois;
		later._buildUpAhead();
		assert.deepEqual(plan.waypoints.map(w => w.name), ["Tap", "Toilets"]);
		near(plan.waypoints[0].marker.getLatLng().lat * 111195, 1000, 1, "personal stop");
		assert.equal(plan.undoStack.length, before + 3 + 1);
	});
});

test("Undo of an addition leaves a new identical waypoint alone, even before marker refresh", () => {
	for (const bulk of [true, false]) for (const refresh of [true, false]) withPlanner("replace", (ctl, plan) => {
		const wc = item("wc", "toilets", "toilets", 4200);
		ctl._pois = [wc, item("park", "parking", "parking", 9000)];
		if (bulk) ctl._buildUpAhead();
		else ctl._addWaypoint(wc);
		plan.undo();
		if (refresh) ctl._syncAdded();
		plan.addWaypoint([wc.lat, wc.lng], "Toilets");
		ctl._prefs.hidden = ["toilets"];
		ctl._buildUpAhead();
		assert.equal(plan.waypoints.length, 2);
		assert.equal(plan.waypoints[0].name, "Toilets");
	});
});

test("Undo of a row removal restores the original stop, but not a hand-made replacement", () => {
	withPlanner("row", (ctl, plan) => {
		const wc = item("wc", "toilets", "toilets", 1000);
		ctl._pois = [wc];
		ctl._addWaypoint(wc);
		ctl._removeWaypoint(wc);
		plan.undo();
		assert.equal(ctl._waypointRecords()[0].mine, true);
		ctl._removeWaypoint(wc);
		plan.addWaypoint([wc.lat, wc.lng], "Toilets");
		assert.equal(ctl._waypointRecords()[0].mine, false);
	});
});

test("Undo cannot transfer ownership to another route, an edited stop or unrelated history", () => {
	for (const change of ["route", "name", "stack", "position", "history"]) withPlanner("first", (ctl, plan) => {
		ctl._pois = [item("wc", "toilets", "toilets", 1000)];
		ctl._buildUpAhead();
		ctl._prefs.hidden = ["toilets"];
		ctl._buildUpAhead();
		plan.undo();
		if (change === "route") plan.routeId = "second";
		if (change === "name") plan.waypoints[0].name = "My stop";
		if (change === "stack") plan.undoStack = plan.undoStack.slice();
		if (change === "position") plan.waypoints[0].marker.getLatLng = () => ({ lat: north(1.001)[1], lng: 0 });
		if (change === "history") plan.undoStack[plan.undoStack.length - 1] = { waypoints: [{ name: "Other" }] };
		ctl._buildUpAhead();
		assert.deepEqual(plan.waypoints.map(w => w.name), [change === "name" ? "My stop" : "Toilets"]);
		assert.deepEqual(ctl._mine(), []);
	});
});

test("two plain stack pops at a shared spot restore the earlier choice without claiming a personal stop", () => {
	withPlanner("swap", (ctl, plan) => {
		plan.addWaypoint([0, 0], "Toilets");
		ctl._pois = [item("wc", "toilets", "toilets", 1000), item("park", "parking", "parking", 1000)];
		ctl._buildUpAhead();
		ctl._prefs.hidden = ["toilets"];
		ctl._buildUpAhead();
		assert.notEqual(plan.waypoints[1].name, "Toilets");
		ctl._pois = [item("park", "parking", "parking", 1000), item("tap", "water", "drinking_water", 3000)];
		ctl._buildUpAhead();
		assert.equal(plan.waypoints.length, 3);
		plan.undo({ replay: false });
		plan.undo({ replay: false });
		assert.deepEqual(ctl._waypointRecords().map(w => [w.name, w.mine]), [["Toilets", false], ["Toilets", true]]);
	});
});

test("Undo after a waypoint limit interrupts a rebuild restores the original ownership", () => {
	withPlanner("limit", (ctl, plan) => {
		const wc = item("wc", "toilets", "toilets", 1000);
		plan.waypointCountMax = 1;
		ctl._pois = [wc];
		ctl._buildUpAhead();
		ctl._pois = [item("tap", "water", "drinking_water", 2000), item("park", "parking", "parking", 3000)];
		ctl._buildUpAhead();
		assert.match(ctl._status.text, /maximum of 1 waypoint/);
		plan.undo();
		ctl._syncAdded();
		assert.deepEqual(ctl._waypointRecords().map(w => [w.name, w.mine]), [["Toilets", true]]);
	});
});

test("a name you typed is yours even when it looks like one of the script's", () => {
	for (const typed of ["Tap", "5.0k Tap"]) withPlanner("typed", (ctl, plan, store) => {
		ctl._prefs.nameMode = "km";
		const tap = { ...item("tap", "water", "drinking_water", 4200), name: "Tap" };
		ctl._pois = [tap, item("wc", "toilets", "toilets", 9000)];
		assert.equal(ctl._addWaypoint(tap), true);
		const ledger = store.dw_route_poi_added;
		plan.waypoints[0].name = typed;
		assert.equal(ctl._waypointRecords()[0].mine, false, typed);
		assert.equal(store.dw_route_poi_added, ledger, "the ledger doesn't adopt it");
		assert.deepEqual(ctl._staleNames(), [], "no offer to rename it");
		ctl._prefs.hidden = ["water"];
		ctl._buildUpAhead();
		assert.deepEqual(plan.waypoints.map((w) => w.name), [typed, "9.0k Toilets"], "not removed with its kind hidden");
	});
});

test("Undo of Update names restores the old name, but typing it by hand does not give up ownership", () => {
	withPlanner("undo-names", (first, plan) => {
		const tap = { ...item("tap", "water", "drinking_water", 4200), name: "Tap" };
		first._pois = [tap];
		first._addWaypoint(tap);
		// A later visit renames a waypoint known only from the saved ledger.
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		ctl._prefs.nameMode = "km";
		ctl._pois = [tap];
		ctl._updateNames();
		const mineAs = (name) => { plan.waypoints[0].name = name; return ctl._waypointRecords()[0].mine; };
		assert.equal(mineAs("4.2k Tap"), true);
		assert.equal(mineAs("9.9k Tap"), false, "typed, never written");
		assert.equal(mineAs("Tap"), false, "typed the earlier name without Undo");
		plan.undo();
		assert.equal(plan.waypoints[0].name, "Tap");
		assert.equal(ctl._waypointRecords()[0].mine, true, "Undo");
		ctl._updateNames();
		assert.equal(plan.waypoints[0].name, "4.2k Tap");
		assert.equal(ctl._waypointRecords()[0].mine, true, "renamed again");
		// Your own second waypoint there isn't adopted while the script's remains.
		plan.addWaypoint([tap.lat, tap.lng], "Tap");
		assert.deepEqual(ctl._waypointRecords().map((r) => r.mine), [true, false]);
	});
});

test("removing through a neighbouring POI forgets the waypoint that went", () => {
	withPlanner("neighbour", (ctl, plan) => {
		const wc = item("wc", "toilets", "toilets", 1000), park = item("park", "parking", "parking", 1010);
		ctl._pois = [wc, park];
		ctl._addWaypoint(wc);
		assert.equal(ctl._removeWaypoint(park), true);
		plan.addWaypoint([wc.lat, wc.lng], "Toilets");
		assert.equal(ctl._waypointRecords()[0].mine, false, "a new one there is yours");
	});
});

test("one ledger entry cannot identify two identical waypoints for bulk removal", () => {
	withPlanner("ambiguous", (ctl, plan) => {
		const tap = { ...item("tap", "water", "drinking_water", 4200), name: "Tap" };
		ctl._pois = [tap];
		ctl._addWaypoint(tap);
		plan.addWaypoint([tap.lat, tap.lng], plan.waypoints[0].name);
		ctl._prefs.hidden = ["water"];
		ctl._buildUpAhead();
		assert.equal(plan.waypoints.length, 2);
	});
});

test("a climb and a track starting at one spot keep their own waypoint names", () => {
	withPlanner("shared-spot", (ctl, plan) => {
		const climb = (gain, length) => ({ gain, length });
		const track = { ...item("track", "track", "track_section", 1000), name: "Turpentine Track" };
		const hill = { ...item("climb", "climb", "climb", 1000), name: "Climb 171m 3.7k", climb: climb(171, 3700) };
		ctl._pois = [track, hill];
		ctl._buildUpAhead();
		const names = () => plan.waypoints.map((w) => w.name);
		assert.deepEqual(names(), ["Climb 171m 3.7k"]);
		assert.deepEqual(ctl._staleNames(), [], "no offer to call the climb after the track");
		ctl._buildUpAhead();
		assert.equal(ctl._status.text, "Up Ahead already matches what's shown.");

		// New figures, then other units: still the climb's.
		ctl._pois = [track, { ...hill, climb: climb(169, 3600) }];
		assert.deepEqual(ctl._staleNames().map((s) => s.name), ["Climb 169m 3.6k"]);
		plan.unitsMetric = false;
		assert.deepEqual(ctl._staleNames().map((s) => s.poi.id), ["climb"]);
		plan.unitsMetric = true;

		// Hiding climbs swaps the climb's waypoint for the track's.
		ctl._prefs.hidden = ["climb"];
		ctl._buildUpAhead();
		assert.deepEqual(names(), ["Turpentine Track"]);
		assert.deepEqual(ctl._staleNames(), []);
	});
});

test("planner Undo of a renamed waypoint keeps script ownership and the refresh prompt", () => {
	const store = {};
	globalThis.GM_getValue = (key, fallback) => (key in store ? store[key] : fallback);
	globalThis.GM_setValue = (key, value) => { store[key] = value; };
	const plan = fakePlanner("undo-route");
	globalThis.window = { leafletPlan: plan, confirm: () => true };
	try {
		const ctl = new RoutePoiController({});
		ctl._renderPanel = () => {};
		ctl._prefs.nameMode = "name";
		const poi = { ...item("tap", "water", "drinking_water", 1200), name: "Tap" };
		ctl._pois = [poi];
		assert.equal(ctl._addWaypoint(poi), true);
		assert.equal(ctl._waypointRecords()[0].mine, true);
		ctl._prefs.nameMode = "km";
		assert.deepEqual(ctl._staleNames().map((s) => s.name), ["1.2k Tap"]);
		ctl._updateNames();
		assert.equal(plan.waypoints[0].name, "1.2k Tap");
		assert.equal(ctl._staleNames().length, 0);

		plan.undo();
		assert.equal(plan.waypoints[0].name, "Tap");
		assert.equal(ctl._waypointRecords()[0].mine, true, "still the script's waypoint");
		assert.deepEqual(ctl._mine()[0], [Number(poi.lat.toFixed(6)), 0, "Tap"], "ledger follows the undone name");
		assert.deepEqual(ctl._staleNames().map((s) => s.name), ["1.2k Tap"], "Update names is offered again");

		let renders = 0;
		ctl._renderPanel = () => { renders++; };
		ctl._currentPaths = () => [];
		ctl._searchedSig = routeSignature([]);
		ctl._pendingSig = null;
		ctl._waypointSig = "old";
		ctl._state = "active";
		ctl._checkRoute();
		assert.ok(renders > 0, "a planner-side name change refreshes the panel");
	} finally { delete globalThis.window; delete globalThis.GM_getValue; delete globalThis.GM_setValue; }
});
