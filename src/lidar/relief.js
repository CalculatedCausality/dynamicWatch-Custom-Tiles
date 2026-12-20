// Draws one 256px map tile from raw ground heights. Pure and worker-safe.
import { detectorScript, findBenches, TRACK_STEP } from "./analysis.js";

const SIZE = 256, PAD = 16, VERTS = SIZE + 1, RAD = Math.PI / 180;

/** Candidate benches are drawn in this colour and nothing else uses it. */
export const TRACK_COLOUR = Object.freeze([255, 0, 200]);

// Only the inner 256 × 256 samples can put a pixel on the map. Ground
// in the padding alone belongs to neighbouring tiles.
export function hasGround({ heights, width }) {
	for (let y = PAD; y < PAD + SIZE; y++) {
		for (let x = PAD; x < PAD + SIZE; x++) if (Number.isFinite(heights[y * width + x])) return true;
	}
	return false;
}

// Bilinear source heights show facets when zoomed past 1 m, so soften them by
// about half a metre. Samples beside a gap stay as measured.
function soften(h, n, passes) {
	let src = h;
	for (let p = 0; p < passes; p++) {
		const dst = new Float32Array(src);
		for (let y = 1; y < n - 1; y++) {
			for (let x = 1, i = y * n + 1; x < n - 1; x++, i++) {
				const v = (4 * src[i] + 2 * (src[i - 1] + src[i + 1] + src[i - n] + src[i + n])
					+ src[i - n - 1] + src[i - n + 1] + src[i + n - 1] + src[i + n + 1]) / 16;
				if (v === v) dst[i] = v;
			}
		}
		src = dst;
	}
	return src;
}

// Running box sum along rows, then down columns a whole row at a time.
function boxSum(src, n, r) {
	const rows = new Float64Array(n * n), out = new Float64Array(n * n), totals = new Float64Array(n);
	for (let o = 0; o < rows.length; o += n) {
		let total = 0;
		for (let k = 0; k < r; k++) total += src[o + k];
		for (let k = 0; k < n; k++) {
			if (k + r < n) total += src[o + k + r];
			if (k - r - 1 >= 0) total -= src[o + k - r - 1];
			rows[o + k] = total;
		}
	}
	for (let y = 0; y < r; y++) for (let x = 0, i = y * n; x < n; x++, i++) totals[x] += rows[i];
	for (let y = 0; y < n; y++) {
		const o = y * n, add = y + r < n ? o + r * n : -1, drop = y - r - 1 >= 0 ? o - (r + 1) * n : -1;
		for (let x = 0; x < n; x++) {
			let total = totals[x];
			if (add >= 0) total += rows[add + x];
			if (drop >= 0) total -= rows[drop + x];
			out[o + x] = totals[x] = total;
		}
	}
	return out;
}

// Height of each mesh vertex above the surrounding mean, ignoring gaps (two
// running box means). The radius never exceeds the padding.
function localRelief(h, n, radius) {
	let sum = new Float64Array(n * n), weight = null, base = 0;
	for (let i = 0; i < h.length; i++) if (h[i] === h[i]) { base = h[i]; break; }
	for (let i = 0; i < h.length; i++) {
		if (h[i] === h[i]) sum[i] = h[i] - base;
		else weight ??= new Float64Array(n * n);
	}
	if (weight) for (let i = 0; i < h.length; i++) if (h[i] === h[i]) weight[i] = 1;
	const a = Math.ceil(radius / 2), b = radius - a;
	for (const r of [a, b]) {
		sum = boxSum(sum, n, r);
		if (weight) weight = boxSum(weight, n, r);
	}
	// Without gaps every vertex has the same whole number of samples.
	const full = ((2 * a + 1) * (2 * b + 1)) ** 2;
	const out = new Float32Array(VERTS * VERTS);
	for (let y = 0, v = 0; y < VERTS; y++) {
		for (let x = 0, i = (y + PAD) * n + PAD; x < VERTS; x++, i++, v++) {
			out[v] = h[i] - base - sum[i] / (weight ? weight[i] : full);
		}
	}
	return out;
}

// Vertices to mark: one sample wider than the detected bed, so it reads at map
// scale. Null when there are none.
function benchMarks(benches, n) {
	const out = new Uint8Array(VERTS * VERTS);
	let any = 0;
	for (let y = 0, v = 0; y < VERTS; y++) {
		for (let x = 0, i = (y + PAD) * n + PAD; x < VERTS; x++, i++, v++) {
			any |= out[v] = benches[i] | benches[i - 1] | benches[i + 1] | benches[i - n] | benches[i + n];
		}
	}
	return any ? out : null;
}

// Work that depends only on the ground, kept for as long as its height array
// is. Loaded heights are never changed, so light and blend edits reuse it.
const grounds = new WeakMap();
// Use a second worker only for overlapping tiles on larger machines.
// Keep the queue here so a pan can discard work before copying heights.
const slots = Array.from({ length: globalThis.navigator?.hardwareConcurrency >= 4 ? 2 : 1 }, () => ({}));
const waiting = [];
let unavailable = false;

function stopWorker(slot) {
	slot.worker?.terminate();
	slot.worker = null;
}

async function analyse(slot, ground, n, step) {
	clearTimeout(slot.idle);
	let timeout;
	try {
		if (!slot.worker) {
			const url = URL.createObjectURL(new Blob([detectorScript()], { type: "text/javascript" }));
			try { slot.worker = new Worker(url, { name: "Lost Tracks" }); }
			finally { URL.revokeObjectURL(url); }
		}
		const { worker } = slot;
		const mask = await new Promise((resolve, reject) => {
			timeout = setTimeout(reject, 10000);
			worker.onmessage = e => resolve(e.data);
			worker.onerror = worker.onmessageerror = reject;
			worker.postMessage({ h: ground.h, n, step });
		});
		ground.marks = benchMarks(mask, n);
		slot.idle = setTimeout(stopWorker, 15000, slot);
	} catch {
		stopWorker(slot);
		unavailable = true; // renderTerrain falls back to the same local detector
	} finally {
		clearTimeout(timeout);
	}
}

async function drain(slot) {
	slot.busy = true;
	while (waiting.length) {
		const job = waiting.shift();
		const { ground, width, step } = job;
		if (!unavailable && job.waiters.some(w => !w.signal.aborted) && ground.marks === undefined)
			await analyse(slot, ground, width, step);
		ground.job = null;
		for (const waiter of job.waiters.slice()) waiter.settle();
	}
	slot.busy = false;
}

function canAnalyse(step) {
	return step >= TRACK_STEP.min && step <= TRACK_STEP.max;
}

export function showTracks(settings, resources, step) {
	return settings.tracks && canAnalyse(step) && (!settings.hideRoads || resources?.roads?.data);
}

// One caller may leave while the shared job stays useful to others: its
// promise settles at once and its signal is dropped from the job.
function waitForJob(job, signal) {
	return new Promise((resolve) => {
		const waiter = { signal, settle: null, done: false };
		waiter.settle = () => {
			if (waiter.done) return;
			waiter.done = true;
			signal.removeEventListener("abort", waiter.settle);
			const at = job.waiters.indexOf(waiter);
			if (at >= 0) job.waiters.splice(at, 1);
			resolve();
		};
		job.waiters.push(waiter);
		if (signal.aborted) waiter.settle();
		else signal.addEventListener("abort", waiter.settle, { once: true });
	});
}

export function prepareTracks({ heights, width, step }, signal) {
	if (unavailable || signal.aborted || !canAnalyse(step)) return;
	const ground = groundOf(heights, width, step);
	if (ground.marks !== undefined) return;
	if (ground.job) return waitForJob(ground.job, signal);
	const job = ground.job = { ground, width, step, waiters: [] };
	const promise = waitForJob(job, signal);
	waiting.push(job);
	queueMicrotask(() => {
		const slot = slots.find(s => !s.busy);
		if (slot && waiting.length) drain(slot);
	});
	return promise;
}

function groundOf(heights, n, step) {
	let ground = grounds.get(heights);
	if (ground?.step !== step) {
		ground = {
			step, h: soften(heights, n, step < 0.2 ? 6 : step < 0.35 ? 3 : step < 0.75 ? 1 : 0),
			relief: undefined, marks: undefined, slopes: undefined, // made when first drawn
		};
		grounds.set(heights, ground);
	}
	return ground;
}

// Slope in degrees -> white, yellow, orange, dark brown.
const SLOPE_STOPS = [[0, 255, 255, 255], [10, 255, 243, 178], [20, 254, 196, 79], [32, 204, 92, 20], [50, 92, 36, 8], [90, 40, 14, 4]];
const SLOPE_LUT = (() => {
	const lut = new Uint8Array(91 * 3);
	for (let d = 0; d <= 90; d++) {
		let k = 1;
		while (SLOPE_STOPS[k][0] < d) k++;
		const a = SLOPE_STOPS[k - 1], b = SLOPE_STOPS[k], t = (d - a[0]) / (b[0] - a[0]);
		for (let c = 0; c < 3; c++) lut[d * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
	}
	return lut;
})();

// Whole degrees. Math.hypot is slow, so it only settles near-ties in rounding.
function slopeDegrees(gx, gy) {
	const s = Math.atan(Math.sqrt(gx * gx + gy * gy)) / RAD;
	return Math.abs(s - Math.floor(s) - 0.5) > 1e-9 ? Math.round(s) : Math.round(Math.atan(Math.hypot(gx, gy)) / RAD);
}

// Rise across a sample beside a gap, from whichever neighbours exist.
function gapRise(p, e, q) {
	return p === p ? (q === q ? q - p : 2 * (e - p)) : (q === q ? 2 * (q - e) : 0);
}

const finite = (v, fallback) => v != null && Number.isFinite(+v) ? +v : fallback;

/**
 * @param {{heights: Float32Array, width: number, step: number}} tile 256 px tile
 *   with 16 extra samples on every side; sample [16,16] is the north-west pixel,
 *   `step` is true ground metres per sample, NaN is missing. Results are kept
 *   per height array, so never change one after drawing it.
 * @param {{survey?: string, azimuth?: number, altitude?: number, exaggeration?: number,
 *   mode?: "shade"|"relief"|"slope", tracks?: boolean}} [settings] `survey` is the
 *   caller's cache key and does not affect drawing.
 * @returns {Uint8ClampedArray} 256x256 RGBA, or 257x257 for the shared mesh edges
 */
export function renderTerrain({ heights, width, step }, settings = {}, mesh = false, resources = {}) {
	if (width !== SIZE + 2 * PAD || heights?.length !== width * width || !(step > 0)) {
		throw new RangeError("renderTerrain needs 288x288 heights and a positive step");
	}
	const size = mesh ? VERTS : SIZE;
	const n = width, out = new Uint8ClampedArray(size * size * 4);
	const { mode = "shade" } = settings;
	const azimuth = finite(settings.azimuth, 315) * RAD;
	const altitude = Math.min(90, Math.max(0, finite(settings.altitude, 35))) * RAD;
	const lift = Math.max(0, finite(settings.exaggeration, 1));
	const ground = groundOf(heights, n, step), { h } = ground;

	const relief = mode === "relief"
		? ground.relief ??= localRelief(h, n, Math.min(PAD - 1, Math.max(2, Math.round(10 / step)))) : null;
	const reliefScale = lift / Math.max(1, step / 2);
	const roads = resources?.roads?.data;
	const photo = resources?.photo?.data;
	const reference = resources?.reference?.data?.heights;
	const mix = (settings.blend ?? 65) / 100;
	let marks = null;
	if (showTracks(settings, resources, step)) {
		if (ground.marks === undefined) ground.marks = benchMarks(findBenches(h, n, step), n);
		marks = ground.marks;
	}
	// Whole degrees plus one, filled in as vertices are drawn; 0 is not yet known.
	const slopes = mode === "slope" ? ground.slopes ??= new Uint8Array(VERTS * VERTS) : null;

	// Light vectors: the chosen one, plus one each side for relief so that
	// features lying along the light still show.
	const [[lx, ly, lz], [mx, my, mz], [nx, ny, nz]] = [[0, relief ? 0.5 : 1], [-60, 0.25], [60, 0.25]].map(([turn, share]) => [
		Math.sin(azimuth + turn * RAD) * Math.cos(altitude) * share,
		-Math.cos(azimuth + turn * RAD) * Math.cos(altitude) * share, // y runs south
		Math.sin(altitude) * share,
	]);
	const div = 1 / (8 * step);

	for (let y = 0, o = 0; y < size; y++) {
		for (let x = 0, i = (y + PAD) * n + PAD, vertex = y * VERTS; x < size; x++, i++, vertex++, o += 4) {
			const e = h[i];
			if (e !== e) continue; // missing: transparent
			if (marks && marks[vertex] && !roads?.[vertex]) {
				out[o] = TRACK_COLOUR[0]; out[o + 1] = TRACK_COLOUR[1]; out[o + 2] = TRACK_COLOUR[2]; out[o + 3] = 255;
				continue;
			}
			const a = h[i - n - 1], b = h[i - n], c = h[i - n + 1], d = h[i - 1], f = h[i + 1];
			const g = h[i + n - 1], k = h[i + n], l = h[i + n + 1];
			let gx = c + 2 * f + l - a - 2 * d - g, gy = g + 2 * k + l - a - 2 * b - c;
			if (gx !== gx || gy !== gy) { // beside a gap: one-sided slope
				gx = 4 * gapRise(d, e, f); gy = 4 * gapRise(b, e, k);
			}
			gx *= div; gy *= div;
			let red, green, blue;
			if (slopes) {
				const s = ((slopes[vertex] ||= slopeDegrees(gx, gy) + 1) - 1) * 3;
				red = SLOPE_LUT[s]; green = SLOPE_LUT[s + 1]; blue = SLOPE_LUT[s + 2];
			} else {
				const ex = gx * lift, ey = gy * lift, len = 1 / Math.sqrt(1 + ex * ex + ey * ey);
				let light = Math.max(0, lz - ex * lx - ey * ly);
				if (relief) light = light + Math.max(0, mz - ex * mx - ey * my) + Math.max(0, nz - ex * nx - ey * ny);
				light = Math.min(1, light * len);
				if (relief) {
					// Raised ground warm, sunken ground blue, +/-1 m full colour.
					const t = Math.max(-1, Math.min(1, relief[vertex] * reliefScale)), s = Math.sqrt(Math.abs(t));
					const tone = 70 + 185 * Math.min(1, light * 1.25);
					red = tone * (t < 0 ? 1 - 0.75 * s : 1);
					green = tone * (1 - (t < 0 ? 0.4 : 0.45) * s);
					blue = tone * (t < 0 ? 1 : 1 - 0.85 * s);
				} else red = green = blue = 255 * light;
			}
			if (photo) {
				const j = vertex * 4, alpha = mix * photo[j + 3] / 255;
				red += (photo[j] - red) * alpha;
				green += (photo[j + 1] - green) * alpha;
				blue += (photo[j + 2] - blue) * alpha;
			} else if (reference && Number.isFinite(reference[i])) {
				// Compare raw metres, independent of display exaggeration.
				const difference = heights[i] - reference[i];
				const strength = mix * Math.min(1, Math.max(0, Math.abs(difference) - 0.25) / 1.75);
				red += ((difference > 0 ? 245 : 15) - red) * strength;
				green += (125 - green) * strength;
				blue += ((difference > 0 ? 20 : 240) - blue) * strength;
			}
			out[o] = red; out[o + 1] = green; out[o + 2] = blue; out[o + 3] = 255;
		}
	}
	return out;
}
