// Draws one 256px map tile from raw ground heights. Pure and worker-safe.
import { findBenches } from "./analysis.js";

const SIZE = 256, PAD = 16, RAD = Math.PI / 180;

/** Candidate benches are drawn in this colour and nothing else uses it. */
export const TRACK_COLOUR = Object.freeze([255, 0, 200]);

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

// Height above the surrounding mean, ignoring gaps (two running box means).
function localRelief(h, n, radius) {
	let sum = new Float64Array(n * n), weight = new Float64Array(n * n);
	let base = 0;
	for (let i = 0; i < h.length; i++) if (h[i] === h[i]) { base = h[i]; break; }
	for (let i = 0; i < h.length; i++) if (h[i] === h[i]) { sum[i] = h[i] - base; weight[i] = 1; }
	const blur = (src, r, stride, across) => {
		const dst = new Float64Array(src.length);
		for (let line = 0; line < n; line++) {
			const o = line * across;
			let total = 0;
			for (let k = 0; k < r; k++) total += src[o + k * stride];
			for (let k = 0; k < n; k++) {
				if (k + r < n) total += src[o + (k + r) * stride];
				if (k - r - 1 >= 0) total -= src[o + (k - r - 1) * stride];
				dst[o + k * stride] = total;
			}
		}
		return dst;
	};
	const a = Math.ceil(radius / 2), b = radius - a;
	for (const r of b ? [a, b] : [a]) {
		sum = blur(blur(sum, r, 1, n), r, n, 1);
		weight = blur(blur(weight, r, 1, n), r, n, 1);
	}
	const out = new Float32Array(n * n);
	for (let i = 0; i < out.length; i++) out[i] = h[i] - base - sum[i] / weight[i];
	return out;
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

const finite = (v, fallback) => v != null && Number.isFinite(+v) ? +v : fallback;

/**
 * @param {{heights: Float32Array, width: number, step: number}} tile 256 px tile
 *   with 16 extra samples on every side; sample [16,16] is the north-west pixel,
 *   `step` is true ground metres per sample, NaN is missing.
 * @param {{survey?: string, azimuth?: number, altitude?: number, exaggeration?: number,
 *   mode?: "shade"|"relief"|"slope", tracks?: boolean}} [settings] `survey` is the
 *   caller's cache key and does not affect drawing.
 * @returns {Uint8ClampedArray} 256x256 RGBA, or 257x257 for the shared mesh edges
 */
export function renderTerrain({ heights, width, step }, settings = {}, mesh = false, resources = {}) {
	if (width !== SIZE + 2 * PAD || heights?.length !== width * width || !(step > 0)) {
		throw new RangeError("renderTerrain needs 288x288 heights and a positive step");
	}
	const size = mesh ? SIZE + 1 : SIZE;
	const n = width, out = new Uint8ClampedArray(size * size * 4);
	const { mode = "shade", tracks = false } = settings;
	const azimuth = finite(settings.azimuth, 315) * RAD;
	const altitude = Math.min(90, Math.max(0, finite(settings.altitude, 35))) * RAD;
	const lift = Math.max(0, finite(settings.exaggeration, 1));
	const h = soften(heights, n, step < 0.2 ? 6 : step < 0.35 ? 3 : step < 0.75 ? 1 : 0);

	const relief = mode === "relief" ? localRelief(h, n, Math.min(PAD - 1, Math.max(2, Math.round(10 / step)))) : null;
	const reliefScale = lift / Math.max(1, step / 2);
	const roads = resources?.roads?.data;
	const photo = resources?.photo?.data;
	const reference = resources?.reference?.data?.heights;
	const mix = (settings.blend ?? 65) / 100;
	const benches = tracks && (!settings.hideRoads || roads) ? findBenches(h, n, step) : null;

	// Light vectors: the chosen one, plus one each side for relief so that
	// features lying along the light still show.
	const lights = (relief ? [[0, 0.5], [-60, 0.25], [60, 0.25]] : [[0, 1]]).map(([turn, share]) => [
		Math.sin(azimuth + turn * RAD) * Math.cos(altitude) * share,
		-Math.cos(azimuth + turn * RAD) * Math.cos(altitude) * share, // y runs south
		Math.sin(altitude) * share,
	]);
	const div = 1 / (8 * step);

	for (let y = 0, o = 0; y < size; y++) {
		for (let x = 0, i = (y + PAD) * n + PAD; x < size; x++, i++, o += 4) {
			const e = h[i];
			if (e !== e) continue; // missing: transparent
			let a = h[i - n - 1], b = h[i - n], c = h[i - n + 1], d = h[i - 1], f = h[i + 1];
			let g = h[i + n - 1], k = h[i + n], l = h[i + n + 1];
			let gx = c + 2 * f + l - a - 2 * d - g, gy = g + 2 * k + l - a - 2 * b - c;
			if (gx !== gx || gy !== gy) { // beside a gap: one-sided slope
				const pair = (p, q) => p === p ? (q === q ? q - p : 2 * (e - p)) : (q === q ? 2 * (q - e) : 0);
				gx = 4 * pair(d, f); gy = 4 * pair(b, k);
			}
			gx *= div; gy *= div;
			let red, green, blue;
			if (mode === "slope") {
				const s = Math.round(Math.atan(Math.hypot(gx, gy)) / RAD) * 3;
				red = SLOPE_LUT[s]; green = SLOPE_LUT[s + 1]; blue = SLOPE_LUT[s + 2];
			} else {
				const ex = gx * lift, ey = gy * lift, len = 1 / Math.sqrt(1 + ex * ex + ey * ey);
				let light = 0;
				for (const [lx, ly, lz] of lights) light += Math.max(0, lz - ex * lx - ey * ly);
				light = Math.min(1, light * len);
				if (relief) {
					// Raised ground warm, sunken ground blue, +/-1 m full colour.
					const t = Math.max(-1, Math.min(1, relief[i] * reliefScale)), s = Math.sqrt(Math.abs(t));
					const tone = 70 + 185 * Math.min(1, light * 1.25);
					red = tone * (t < 0 ? 1 - 0.75 * s : 1);
					green = tone * (1 - (t < 0 ? 0.4 : 0.45) * s);
					blue = tone * (t < 0 ? 1 : 1 - 0.85 * s);
				} else red = green = blue = 255 * light;
			}
			const vertex = y * 257 + x;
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
			// One sample wider than the detected bed, so it reads at map scale.
			if (benches && !roads?.[vertex] && (benches[i] || benches[i - 1] || benches[i + 1] || benches[i - n] || benches[i + n])) {
				[red, green, blue] = TRACK_COLOUR;
			}
			out[o] = red; out[o + 1] = green; out[o + 2] = blue; out[o + 3] = 255;
		}
	}
	return out;
}
