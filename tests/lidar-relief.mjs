// Terrain tiles and the candidate-bench detector, on made-up ground. No network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { detectorScript, findBenches, TRACK_STEP } from "../src/lidar/analysis.js";
import { renderTerrain, TRACK_COLOUR } from "../src/lidar/relief.js";

const N = 288, TAN = d => Math.tan(d * Math.PI / 180);
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const rough = (x, y, size) => (hash(x, y) + hash(x + 9e3, y) + hash(x, y + 9e3) - 1.5) * size * 2; // sd about = size

/** Heights from f(east, south) in metres, origin at the tile's NW pixel. */
function tile(f, step = 1.06, noise = 0.04, ox = 0, oy = 0) {
	const heights = new Float32Array(N * N);
	for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
		const gx = x - 16 + ox, gy = y - 16 + oy;
		heights[y * N + x] = f(gx * step, gy * step) + rough(gx, gy, noise);
	}
	return { heights, width: N, step };
}
const isTrack = (px, o) => TRACK_COLOUR.every((v, c) => px[o + c] === v);
const marked = px => { let n = 0; for (let o = 0; o < px.length; o += 4) n += isTrack(px, o); return n; };
const tracks = t => renderTerrain(t, { tracks: true });

/** Cut-and-fill bench of a given bed width along south = line(east), falling south. */
const bench = (deg, width, line) => (x, y) => {
	const s = TAN(deg), u = y - line(x), half = width / 2, batter = 0.8;
	const hill = 300 - s * y, bed = 300 - s * line(x);
	const reach = half * batter / (batter - s); // 1-in-1.25 batters back to the hill
	if (Math.abs(u) >= reach) return hill;
	if (Math.abs(u) <= half) return bed;
	return u < 0 ? bed + (-u - half) * batter : bed - (u - half) * batter;
};
// Centre on both the 136 m and 271 m test grids.
const wavy = x => 68 + 14 * Math.sin(x / 45);

/** Share of columns marked within 4 m of the line, and marks elsewhere. */
function score(px, line, step) {
	let hit = 0, stray = 0;
	for (let x = 0; x < 256; x++) {
		let on = false;
		for (let y = 0; y < 256; y++) if (isTrack(px, (y * 256 + x) * 4)) {
			if (Math.abs(y * step - line(x * step)) <= 4) on = true; else stray++;
		}
		hit += on;
	}
	return { found: hit / 256, stray };
}

test("flat and evenly sloping ground shade correctly", () => {
	const flat = tile(() => 50, 1, 0);
	const px = renderTerrain(flat, { survey: "a" });
	assert.equal(px.length, 256 * 256 * 4);
	assert.ok(px instanceof Uint8ClampedArray);
	assert.deepEqual([...px.slice(0, 4)], [146, 146, 146, 255]); // 255 sin 35
	const faceNW = renderTerrain(tile((x, y) => 0.4 * (x + y), 1, 0))[0];
	const faceSE = renderTerrain(tile((x, y) => -0.4 * (x + y), 1, 0))[0];
	assert.ok(faceNW > 200 && faceSE < 60, `${faceNW} ${faceSE}`);
	const lifted = renderTerrain(tile((x, y) => -0.1 * (x + y), 1, 0), { exaggeration: 3 })[0];
	assert.ok(lifted < renderTerrain(tile((x, y) => -0.1 * (x + y), 1, 0))[0]);
	const turned = renderTerrain(tile((x, y) => -0.4 * (x + y), 1, 0), { azimuth: 135 })[0];
	assert.equal(turned, faceNW);
});

test("terrain differences compare unscaled heights, leave gaps alone and keep the direction", () => {
	const surface = tile(() => 50, 1, 0);
	const reference = tile(() => 50, 1, 0);
	const row = 16 * N + 16;
	reference.heights.set([48, 52, NaN, 50.2], row);
	const result = renderTerrain(surface, { blend: 100, exaggeration: 4 }, false, { reference: { data: reference } });
	assert.deepEqual([...result.slice(0, 16)], [245,125,20,255, 15,125,240,255, 146,146,146,255, 146,146,146,255]);
});

test("both terrain views use the same image vertices, preserving transparent gaps", () => {
	const surface = tile(() => 50, 1, 0);
	const photo = new Uint8ClampedArray(257 * 257 * 4);
	photo.set([23, 89, 108, 255], 257 * 4);
	for (const mesh of [false, true]) {
		const result = renderTerrain(surface, { blend: 100 }, mesh, { photo: { data: photo } });
		const at = (mesh ? 257 : 256) * 4;
		assert.deepEqual([...result.slice(at, at + 8)], [23,89,108,255, 146,146,146,255]);
	}
});

test("road filtering withholds marks on failure and excludes only mapped samples on success", () => {
	const surface = tile(bench(22, 4, wavy));
	const settings = { tracks: true, hideRoads: true };
	const roads = new Uint8Array(257 * 257);
	for (let y = 0; y < 257; y++) roads.fill(1, y * 257, y * 257 + 128);
	assert.equal(marked(renderTerrain(surface, settings, false, { roads: { failed: true } })), 0);
	const result = renderTerrain(surface, settings, false, { roads: { data: roads } });
	assert.ok(marked(result) > 0);
	for (let i = 0; i < result.length; i += 4) if (isTrack(result, i)) assert.ok((i / 4) % 256 >= 128);
});

test("slope colours follow metres, whatever the zoom", () => {
	for (const step of [0.53, 1.06, 4.2]) {
		const t = tile(x => TAN(20) * x, step, 0);
		assert.deepEqual([...renderTerrain(t, { mode: "slope" }).slice(0, 4)], [254, 196, 79, 255]);
	}
});

test("local relief tints banks warm and hollows blue, and ignores the hillside", () => {
	const px = renderTerrain(tile((x, y) => 0.3 * x + (Math.hypot(x - 60, y - 60) < 4 ? 1 : 0) - (Math.hypot(x - 180, y - 60) < 4 ? 1 : 0), 1, 0), { mode: "relief" });
	const at = (x, y) => px.slice((y * 256 + x) * 4, (y * 256 + x) * 4 + 3);
	const [up, down, plain] = [at(60, 60), at(180, 60), at(120, 180)];
	assert.ok(up[0] > up[2] + 50 && down[2] > down[0] + 50, `${up} ${down}`);
	assert.ok(Math.abs(plain[0] - plain[2]) < 12, `${plain}`);
});

test("missing heights are transparent and do not spread or leave dark rims", () => {
	const solid = tile(x => 100 + 0.2 * x, 1, 0);
	const whole = renderTerrain(solid);
	const t = { ...solid, heights: solid.heights.slice() }; // drawn heights must not change
	for (let y = 60; y < 80; y++) for (let x = 60; x < 80; x++) t.heights[y * N + x] = NaN;
	for (const mode of ["shade", "relief", "slope"]) {
		const px = renderTerrain(t, { mode, tracks: true });
		let clear = 0;
		for (let o = 3; o < px.length; o += 4) clear += px[o] === 0;
		assert.equal(clear, 400, mode);
	}
	const px = renderTerrain(t), o = (50 * 256 + 43) * 4; // just west of the gap
	assert.ok(Math.abs(px[o] - whole[o]) <= 1);
	const empty = renderTerrain({ heights: new Float32Array(N * N).fill(NaN), width: N, step: 1 }, { mode: "relief", tracks: true });
	assert.ok(empty.every(v => v === 0));
});

test("neighbouring tiles join exactly in every drawing mode", () => {
	const ground = (x, y) => 200 - 0.3 * y + 3 * Math.sin(x / 23) + 2 * Math.cos(y / 17);
	// The neighbour's column -1 is this tile's column 255: shift by 255 and compare.
	for (const step of [0.27, 0.53, 1.06, 8.5]) for (const mode of ["shade", "relief", "slope"]) {
		const a = renderTerrain(tile(ground, step, 0.04, 0), { mode });
		const b = renderTerrain(tile(ground, step, 0.04, 255), { mode });
		for (let y = 0; y < 256; y++) for (let c = 0; c < 3; c++) {
			assert.ok(Math.abs(a[(y * 256 + 255) * 4 + c] - b[y * 256 * 4 + c]) <= 1, `${mode} ${step} row ${y}`);
		}
	}
});

test("planted benches are found where the report says they can be", () => {
	for (const step of [0.53, 1.06]) for (const deg of [20, 28]) for (const width of [3, 4]) {
		const r = score(tracks(tile(bench(deg, width, wavy), step)), wavy, step);
		console.log(`  bench ${width} m on ${deg} deg at ${step} m: ${(r.found * 100).toFixed(0)}% found, ${r.stray} stray px`);
		assert.ok(r.found > 0.7 && r.stray === 0, JSON.stringify({ step, deg, width, r }));
	}
});

test("works in every direction", () => {
	for (let turn = 0; turn < 360; turn += 30) {
		const c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180), b = bench(22, 4, () => 0);
		const px = tracks(tile((x, y) => b((x - 135) * c + (y - 135) * s, -(x - 135) * s + (y - 135) * c)));
		assert.ok(marked(px) > 400, `${turn}: ${marked(px)}`);
	}
});

test("ground that only resembles a track stays unmarked", () => {
	const hill = (x, y) => 300 - TAN(22) * y;
	const negatives = {
		"flat ground": () => 20,
		"flat ground with a raised bank": (x, y) => 20 + (Math.abs(y - 130) < 2 ? 0.6 : 0),
		"plain hillside": hill,
		"gully down the hillside": (x, y) => hill(x, y) - 4 * Math.exp(-(((x - 130) / 5) ** 2)),
		"gully slanting down the hillside": (x, y) => hill(x, y) - 4 * Math.exp(-(((x - 0.8 * y - 30) / 5) ** 2)),
		"V-shaped valley": (x, y) => 100 + 0.5 * Math.abs(x - 130) - 0.1 * y,
		"rounded ridge": (x, y) => 100 - 0.5 * Math.hypot(x - 130, 8),
		"broad terrace": bench(22, 16, wavy),
		"single change of slope": (x, y) => 300 - (y < 130 ? 0.6 : 0.3) * y - (y < 130 ? 0 : 39),
		"short ledge, 12 m": (x, y) => (Math.abs(x - 130) < 6 ? bench(22, 3, () => 130)(x, y) : hill(x, y)),
		"isolated pits and mounds": (x, y) => hill(x, y) + (hash(Math.round(x / 9), Math.round(y / 9)) > 0.8 ? 0.7 : 0),
		"blurred bench": (x, y) => hill(x, y) + 0.12 * Math.sin((y - 130) / 5) * Math.exp(-(((y - 130) / 12) ** 2)),
	};
	for (const [name, f] of Object.entries(negatives)) for (const step of [0.53, 1.06]) {
		assert.equal(marked(tracks(tile(f, step))), 0, `${name} at ${step} m`);
	}
	const spike = tile(hill, 1.06, 0);
	spike.heights[140 * N + 140] += 2;
	assert.equal(marked(tracks(spike)), 0, "single sample");
});

test("random rough hillsides give few false marks", () => {
	for (const noise of [0.08, 0.15]) {
		const n = marked(tracks(tile((x, y) => 300 - TAN(25) * y, 1.06, noise)));
		console.log(`  white noise ${noise} m: ${n} px`);
		assert.ok(n < 100, String(n));
	}
});

test("no candidates are drawn where the resolution cannot support them", () => {
	for (const step of [0.27, 2.1, 8.5]) {
		assert.ok(step < TRACK_STEP.min || step > TRACK_STEP.max);
		assert.equal(marked(tracks(tile(bench(25, 4 * Math.max(1, step), () => 130 * step), step))), 0);
	}
	assert.equal(marked(renderTerrain(tile(bench(22, 4, wavy)), {})), 0, "off unless asked for");
});

test("redrawing kept ground matches a first drawing exactly", () => {
	const ground = bench(22, 4, wavy);
	const photo = { data: Uint8ClampedArray.from({ length: 257 * 257 * 4 }, (_, i) => i * 37 % 256) };
	const roads = { data: Uint8Array.from({ length: 257 * 257 }, (_, i) => i % 257 < 90 ? 1 : 0) };
	const draws = [];
	for (const mode of ["shade", "relief", "slope"]) for (const mesh of [false, true]) draws.push(
		[{ mode, azimuth: 20, altitude: 60 }, mesh, {}],
		[{ mode, tracks: true, exaggeration: 3 }, mesh, {}],
		[{ mode, tracks: true, hideRoads: true, blend: 30 }, mesh, { photo, roads }],
		[{ mode, tracks: true, hideRoads: true }, mesh, { roads: { failed: true } }],
		[{ mode, blend: 80 }, mesh, { reference: { data: tile(ground, 1.06, 0.3) } }],
	);
	for (const step of [0.27, 0.53, 1.06, 8.5]) for (const gaps of [false, true]) {
		const t = tile(ground, step);
		if (gaps) for (let i = 0; i < N * N; i++) if (hash(i % N >> 3, i / N >> 3) > 0.9) t.heights[i] = NaN;
		for (const draw of [...draws, ...draws]) {
			const fresh = renderTerrain({ ...t, heights: t.heights.slice() }, ...draw);
			const kept = renderTerrain(t, ...draw);
			assert.ok(Buffer.from(kept.buffer).equals(Buffer.from(fresh.buffer)), JSON.stringify({ step, gaps, draw: draw[0] }));
			kept.fill(7); // the caller owns what it is given
		}
	}
	// The same heights at another spacing are different ground.
	const t = tile(ground, 1.06);
	renderTerrain(t, { mode: "slope", tracks: true });
	assert.deepEqual(renderTerrain({ ...t, step: 0.53 }, { mode: "slope", tracks: true }),
		renderTerrain({ ...t, heights: t.heights.slice(), step: 0.53 }, { mode: "slope", tracks: true }));
});

test("the worker script needs nothing from outside and matches the direct detector", () => {
	for (const step of [0.53, 1.06]) {
		const { heights } = tile(bench(22, 4, wavy), step);
		for (let y = 60; y < 80; y++) heights.fill(NaN, y * N + 60, y * N + 80);
		let mask;
		const self = { postMessage: m => { mask = m; } };
		new Function("self", detectorScript())(self);
		self.onmessage({ data: { h: heights, n: N, step } });
		assert.ok(mask.some(Boolean));
		assert.deepEqual(mask, findBenches(heights, N, step));
	}
});

test("bad input is refused and source heights are untouched", () => {
	assert.throws(() => renderTerrain({ heights: new Float32Array(4), width: 2, step: 1 }), RangeError);
	assert.throws(() => renderTerrain({ heights: new Float32Array(N * N), width: N, step: 0 }), RangeError);
	const t = tile(bench(22, 4, wavy), 0.53), copy = t.heights.slice();
	renderTerrain(t, { mode: "relief", tracks: true });
	assert.deepEqual(t.heights, copy);
	assert.equal(findBenches(t.heights, N, 5).some(Boolean), false);
});

test("timing", () => {
	const t = tile(bench(25, 4, wavy));
	for (const s of [{}, { mode: "relief" }, { mode: "slope" }, { tracks: true }]) for (const redraw of [false, true]) {
		const ms = [];
		for (let i = 0; i < 12; i++) {
			const ground = redraw ? t : { ...t, heights: t.heights.slice() };
			const a = performance.now();
			renderTerrain(ground, s);
			ms.push(performance.now() - a);
		}
		ms.sort((a, b) => a - b);
		console.log(`  ${JSON.stringify(s)} ${redraw ? "redraw" : "first"}: median ${ms[6].toFixed(1)} ms`);
		assert.ok(ms[0] < 400); // generous: shared machine
	}
});
