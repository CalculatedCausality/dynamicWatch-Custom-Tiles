// Bench detector for the Lost Tracks view. Pure and worker-safe.
//
// It looks only at local ground shape: a narrow flat strip across a steeper
// hillside, with a bank above AND below, that carries on sideways. It never
// joins gaps with a route finder, because that draws believable lines on ground
// with no earthwork. A match is a candidate bench, not a confirmed path.

/** Metres per sample between which benches can be judged from a padded tile. */
export const TRACK_STEP = Object.freeze({ min: 0.45, max: 1.6 });

/** Distances in metres, slopes as rise/run. */
export const TRACK_LIMITS = Object.freeze({
	minSlope: Math.tan(12 * Math.PI / 180), // hillside, else untestable
	maxSlope: Math.tan(50 * Math.PI / 180),
	maxBedRatio: 0.5,   // bed cross slope / gentler bank
	minBreak: 0.16,     // bank slope minus bed slope
	maxGrade: 0.25,     // climb along the line
	maxDish: 0.3,       // rise of both ends above the middle: a gully
	lineHalf: 6,        // sideways support, each way
	lineShare: 0.7,     // share of that line which must be bench
	minLength: 25,
	minEdgeLength: 10,  // piece running off the analysed area
	maxMeanWidth: 5,
});

const ANGLES = [-30, -20, -10, 0, 10, 20, 30].map(a => [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)]);

/** Least-squares plane gradient over a square window; any gap gives NaN. */
function planeGradient(h, n, r) {
	const size = n * n;
	const sum = new Float32Array(size), ramp = new Float32Array(size);
	const gx = new Float32Array(size).fill(NaN), gy = new Float32Array(size).fill(NaN);
	let norm = 0;
	for (let k = -r; k <= r; k++) norm += k * k;
	norm *= 2 * r + 1;
	for (let y = 0; y < n; y++) {
		for (let x = r; x < n - r; x++) {
			const i = y * n + x;
			let a = 0, b = 0;
			for (let k = -r; k <= r; k++) { const v = h[i + k]; a += v; b += k * v; }
			sum[i] = a; ramp[i] = b;
		}
	}
	for (let y = r; y < n - r; y++) {
		for (let x = r; x < n - r; x++) {
			const i = y * n + x;
			let a = 0, b = 0;
			for (let k = -r; k <= r; k++) { a += ramp[i + k * n]; b += k * sum[i + k * n]; }
			gx[i] = a / norm; gy[i] = b / norm;
		}
	}
	return { gx, gy };
}

/**
 * Candidate benches in a padded square height grid.
 * @param {Float32Array} h lightly smoothed heights in metres, NaN = missing
 * @param {number} n samples per side
 * @param {number} step metres per sample
 * @returns {Uint8Array} 1 where a sample belongs to a candidate
 */
export function findBenches(h, n, step) {
	if (!(step >= TRACK_STEP.min && step <= TRACK_STEP.max)) return new Uint8Array(n * n);
	return detect(h, n, step, TRACK_LIMITS, ANGLES);
}

// The single-file userscript runs exactly these functions in the worker and on
// browsers that block blob workers. Constants go in as arguments. The helpers
// are small and top level so a new worker compiles them early and keeps them:
// a closure made inside detect() throws its compiled code away on every tile.
export function detectorScript() {
	return `${[planeGradient, heightAt, isBed, detect].join("\n")}
		const limits = ${JSON.stringify(TRACK_LIMITS)}, angles = ${JSON.stringify(ANGLES)};
		self.onmessage = ({data}) => {
			const mask = ${detect.name}(data.h, data.n, data.step, limits, angles);
			self.postMessage(mask, [mask.buffer]);
		};`;
}

/** Bilinear height; callers stay inside the grid. */
function heightAt(h, n, x, y) {
	const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * n + x0;
	return (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + n] * (1 - fx) + h[i + n + 1] * fx) * fy;
}

/** Is the sample on a flat strip with a steeper bank above and below? */
function isBed(h, n, x, y, gx, gy, step, L) {
	const slope = Math.hypot(gx, gy) / step;
	if (!(slope >= L.minSlope && slope <= L.maxSlope)) return false;
	const dx = -gx / (slope * step), dy = -gy / (slope * step); // downhill
	const halfBed = 0.95;
	const inner = halfBed / step, near = 1.8 / step, far = 4.5 / step;
	const across = (heightAt(h, n, x - dx * inner, y - dy * inner) - heightAt(h, n, x + dx * inner, y + dy * inner)) / (2 * halfBed);
	if (Math.abs(across) > slope * L.maxBedRatio) return false;
	const bank = (far - near) * step;
	const up = (heightAt(h, n, x - dx * far, y - dy * far) - heightAt(h, n, x - dx * near, y - dy * near)) / bank;
	const down = (heightAt(h, n, x + dx * near, y + dy * near) - heightAt(h, n, x + dx * far, y + dy * far)) / bank;
	const side = Math.min(up, down);
	if (!(Math.abs(across) <= side * L.maxBedRatio && side - Math.abs(across) >= L.minBreak)) return false;
	// An abrupt step on an otherwise uniform hillside also flattens
	// the centre. Require steeper flanks, not just that single break.
	const outer = Math.min(11 / step, 14);
	if (x < outer || y < outer || x + outer >= n - 1 || y + outer >= n - 1) return false;
	const background = (heightAt(h, n, x - dx * outer, y - dy * outer) - heightAt(h, n, x + dx * outer, y + dy * outer)) / (2 * outer * step);
	return (up + down) / 2 > background + 0.07;
}

function detect(h, n, step, L, angles) {
	const out = new Uint8Array(n * n);
	const r = Math.min(Math.round(7 / step), 12);
	const { gx, gy } = planeGradient(h, n, r);
	const bed = new Uint8Array(n * n);
	for (let y = r; y < n - r; y++) {
		for (let x = r; x < n - r; x++) {
			const i = y * n + x;
			if (isBed(h, n, x, y, gx[i], gy[i], step, L)) bed[i] = 1;
		}
	}

	// Keep bed that continues sideways, along a gentle and undished line.
	const steps = Math.max(3, Math.round(L.lineHalf / step));
	const reach = Math.min(steps, Math.round(5 / step));
	const line = new Uint8Array(n * n);
	for (let y = r; y < n - r; y++) {
		for (let x = r; x < n - r; x++) {
			const i = y * n + x;
			if (!bed[i]) continue;
			const g = Math.hypot(gx[i], gy[i]);
			const cx = -gy[i] / g, cy = gx[i] / g; // along the contour
			for (const [c, s] of angles) {
				const tx = cx * c - cy * s, ty = cx * s + cy * c;
				let hit = 1, seen = 1, left = 0, right = 0;
				for (let k = 1; k <= steps; k++) {
					for (const way of [-k, k]) {
						const px = Math.round(x + tx * way), py = Math.round(y + ty * way);
						if (px < r || py < r || px >= n - r || py >= n - r) continue;
						seen++;
						if (bed[py * n + px]) { hit++; if (way < 0) left++; else right++; }
					}
				}
				if (hit < seen * L.lineShare || seen < steps || (left < 2 && right < 2)) continue;
				const ax = x - tx * reach, ay = y - ty * reach, bx = x + tx * reach, by = y + ty * reach;
				if (Math.min(ax, ay, bx, by) < 0 || Math.max(ax, ay, bx, by) >= n - 1) continue;
				const a = heightAt(h, n, ax, ay), b = heightAt(h, n, bx, by);
				if (!Number.isFinite(a + b)) continue;
				if (Math.abs(b - a) > L.maxGrade * 2 * reach * step) continue;
				if ((a + b) / 2 - h[i] > L.maxDish) continue;
				line[i] = 1;
				break;
			}
		}
	}

	// Drop specks, short runs and broad terraces.
	const stack = new Int32Array(n * n), done = new Uint8Array(n * n);
	for (let start = 0; start < line.length; start++) {
		if (!line[start] || done[start]) continue;
		let count = 1, read = 0, edge = false, sx = 0, sy = 0;
		stack[0] = start; done[start] = 1;
		while (read < count) {
			const i = stack[read++], x = i % n, y = (i - x) / n;
			sx += x; sy += y;
			if (x <= r + 1 || y <= r + 1 || x >= n - r - 2 || y >= n - r - 2) edge = true;
			// A two-sample reach bridges pinholes only.
			for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
				const j = i + v * n + u;
				if (line[j] && !done[j]) { done[j] = 1; stack[count++] = j; }
			}
		}
		const farthest = (x0, y0) => {
			let best = -1, pick = 0;
			for (let k = 0; k < count; k++) {
				const x = stack[k] % n, y = (stack[k] - x) / n, d = (x - x0) ** 2 + (y - y0) ** 2;
				if (d > best) { best = d; pick = k; }
			}
			return [stack[pick] % n, Math.floor(stack[pick] / n), Math.sqrt(best)];
		};
		const end = farthest(sx / count, sy / count);
		const length = (farthest(end[0], end[1])[2] + 1) * step;
		if (length < (edge ? L.minEdgeLength : L.minLength) || count * step * step > length * L.maxMeanWidth) continue;
		for (let k = 0; k < count; k++) out[stack[k]] = 1;
	}
	return out;
}
