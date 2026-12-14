import { _HIST_TRIANGLES, activeHistSheet } from "../providers/qld-historical-maps.js";
import { gmCancel, gmGet } from "../utils/http.js";

/* -- Historical sheet as terrain tiles -----------------------------------
 * Reads the map sheet placed and aligned in the flat view as RGBA samples on
 * the terrain mesh. The overlay bends the scan through triangles that are
 * affine in Web Mercator, so the same triangles give the same fit here.
 */

const TILE = 256, SIDE = TILE + 1;
// Scans run past 100 megapixels. 16 MP keeps the lettering readable in about
// 64 MB and stays inside the canvas limit on phones.
const MAX_PIXELS = 4096 * 4096;
const SOURCE = "Historical map: ";

function cancelled(message) {
	const error = new Error(message);
	error.name = "AbortError";
	return error;
}

const makeCanvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });

function shrink(image, width, height) {
	const canvas = makeCanvas(width, height);
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) throw new Error(SOURCE + "not enough memory to open the scan.");
	ctx.imageSmoothingQuality = "high";
	ctx.drawImage(image, 0, 0, width, height);
	return canvas;
}

// Downloaded bytes, unlike a plain cross-site <img>, leave the canvas readable.
function decode(bytes) {
	return new Promise((resolve, reject) => {
		const url = URL.createObjectURL(new Blob([bytes]));
		const image = new Image();
		image.onload = () => {
			try {
				const { naturalWidth: w, naturalHeight: h } = image;
				const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
				resolve(shrink(image, Math.max(1, Math.floor(w * scale)), Math.max(1, Math.floor(h * scale))));
			} catch (error) { reject(error); }
			URL.revokeObjectURL(url);
		};
		image.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error(SOURCE + "the scan is not a readable image."));
		};
		image.src = url;
	});
}

// One download per placed sheet, shared by every tile and kept until the sheet
// is removed. Moving the points reuses it. A failure is forgotten, so retryable.
const scans = new WeakMap(); // sheet → Promise<canvas[]>, each half the size of the last
function openScan(sheet) {
	let scan = scans.get(sheet);
	if (scan) return scan;
	scan = new Promise((resolve, reject) => {
		let levels = null, gone = false;
		const handle = gmGet(sheet.url, { responseType: "arraybuffer", timeout: 120000 }, async (err, r) => {
			try {
				if (err) throw new Error(SOURCE + "couldn't download the scan (" + err.message + ").");
				if (r.status !== 200) throw new Error(SOURCE + "couldn't download the scan (HTTP " + r.status + ").");
				if (!r.response || !r.response.byteLength) throw new Error(SOURCE + "the scan is empty.");
				const canvas = await decode(r.response);
				if (gone) canvas.width = canvas.height = 0;
				else resolve(levels = [canvas]);
			} catch (error) { reject(error); }
		});
		sheet.release = () => {
			gone = true;
			gmCancel(handle);
			// Free the pixels now rather than whenever the canvases are collected.
			if (levels) for (const canvas of levels) canvas.width = canvas.height = 0;
			reject(cancelled(SOURCE + "the sheet was removed."));
		};
	});
	scans.set(sheet, scan);
	scan.catch(() => { if (scans.get(sheet) === scan) scans.delete(sheet); });
	return scan;
}

// `promise`, or an AbortError as soon as `signal` fires.
function unlessAborted(promise, signal) {
	if (!signal) return promise;
	return new Promise((resolve, reject) => {
		const onAbort = () => reject(cancelled("Historical map request cancelled"));
		if (signal.aborted) { onAbort(); return; }
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
	});
}

// The sheet's triangles in world pixels at zoom z. Positions are relative to
// the first control point, not the tile, so neighbouring tiles do identical
// sums along their shared edge.
function project(points, z) {
	const world = TILE * 2 ** z;
	const all = points.map(([lat, lng]) => {
		const s = Math.sin(Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180);
		return [(lng + 180) / 360 * world, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world];
	});
	const origin = all[0], across = Math.sqrt(points.length);
	let area = 0;
	const triangles = [];
	for (const corners of _HIST_TRIANGLES) {
		const [a, b, c] = corners.map((i) => ({
			x: all[i][0] - origin[0], y: all[i][1] - origin[1],
			u: i % across / (across - 1), v: Math.floor(i / across) / (across - 1),
		}));
		const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
		if (Math.abs(det) < 1e-9) continue; // dragged flat: nothing to see
		area += Math.abs(det) / 2;
		triangles.push({ a, b, c, det });
	}
	return { origin, triangles, area };
}

// Where each mesh vertex falls on the scan, as fractions; NaN off the sheet.
function locate({ origin, triangles }, x, y) {
	const west = x * TILE - origin[0], north = y * TILE - origin[1];
	const uv = new Float64Array(SIDE * SIDE * 2).fill(NaN);
	let hit = false;
	for (const { a, b, c, det } of triangles) { // later triangles paint over earlier ones
		const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x) - west));
		const x1 = Math.min(TILE, Math.ceil(Math.max(a.x, b.x, c.x) - west));
		const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y) - north));
		const y1 = Math.min(TILE, Math.ceil(Math.max(a.y, b.y, c.y) - north));
		for (let row = y0; row <= y1; row++) {
			const py = y * TILE + row - origin[1] - a.y;
			for (let col = x0; col <= x1; col++) {
				const px = x * TILE + col - origin[0] - a.x;
				const s = (px * (c.y - a.y) - (c.x - a.x) * py) / det;
				const t = ((b.x - a.x) * py - px * (b.y - a.y)) / det;
				if (s < -1e-9 || t < -1e-9 || s + t > 1 + 1e-9) continue;
				const i = (row * SIDE + col) * 2;
				uv[i] = a.u + s * (b.u - a.u) + t * (c.u - a.u);
				uv[i + 1] = a.v + s * (b.v - a.v) + t * (c.v - a.v);
				hit = true;
			}
		}
	}
	return hit ? uv : null;
}

// A copy of the scan with one to two pixels per sample, so that small writing
// does not shimmer when zoomed out. One choice per zoom keeps tile joins equal.
function levelFor(levels, area) {
	const [full] = levels;
	const wanted = Math.max(0, Math.floor(Math.log2(full.width * full.height / area) / 2));
	while (levels.length <= wanted) {
		const last = levels[levels.length - 1];
		if (last.width < 2 || last.height < 2) break;
		levels.push(shrink(last, last.width >> 1, last.height >> 1));
	}
	return levels[Math.min(wanted, levels.length - 1)];
}

function sample(canvas, uv, out) {
	const { width, height } = canvas;
	const at = (fraction, size) => Math.max(0, Math.min(size - 1, fraction * size - 0.5));
	let left = width, top = height, right = 0, bottom = 0;
	for (let i = 0; i < uv.length; i += 2) {
		if (uv[i] !== uv[i]) continue;
		const sx = at(uv[i], width), sy = at(uv[i + 1], height);
		left = Math.min(left, sx); right = Math.max(right, sx);
		top = Math.min(top, sy); bottom = Math.max(bottom, sy);
	}
	left = Math.floor(left); top = Math.floor(top);
	const w = Math.ceil(right) - left + 1, h = Math.ceil(bottom) - top + 1;
	const { data } = canvas.getContext("2d").getImageData(left, top, w, h);
	for (let i = 0; i < uv.length; i += 2) {
		if (uv[i] !== uv[i]) continue;
		const sx = at(uv[i], width), sy = at(uv[i + 1], height);
		const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
		const p = ((iy - top) * w + ix - left) * 4;
		const dx = fx ? 4 : 0, dy = fy ? w * 4 : 0;
		for (let k = 0; k < 4; k++) {
			out[i * 2 + k] = (data[p + k] * (1 - fx) + data[p + dx + k] * fx) * (1 - fy) +
				(data[p + dy + k] * (1 - fx) + data[p + dy + dx + k] * fx) * fy;
		}
	}
	return out;
}

/** Whether a historical sheet is placed on `map`. Changes fire `dw:sheetchange` on the map. */
export function hasSheet(map) {
	return !!activeHistSheet(map);
}

/**
 * loadSheet(map, {x, y, z}, signal) → Promise<Uint8ClampedArray>
 *   257 x 257 RGBA, north row first: sample [0, 0] is the XYZ tile's NW corner
 *   and [256, 256] its SE corner, as renderTerrain(..., true). Transparent off
 *   the sheet. Uses the sheet's current points, saved or as first placed.
 * Rejects with an AbortError when cancelled or the sheet is removed, otherwise
 * with a message fit to show. After `dw:sheetchange`, load the tiles again.
 */
export async function loadSheet(map, { x, y, z }, signal) {
	if (signal && signal.aborted) throw cancelled("Historical map request cancelled");
	const tiles = 2 ** z;
	if (![x, y, z].every(Number.isInteger) || z < 0 || z > 24 || x < 0 || y < 0 || x >= tiles || y >= tiles) {
		throw new RangeError("Invalid historical map tile " + [z, x, y].join("/"));
	}
	const sheet = activeHistSheet(map);
	if (!sheet) throw new Error("No historical map is placed. Overlay a map sheet in the flat view and line it up first.");
	const out = new Uint8ClampedArray(SIDE * SIDE * 4);
	if (!locate(project(sheet.points, z), x, y)) return out; // no need for the scan
	const levels = await unlessAborted(openScan(sheet), signal);
	if (activeHistSheet(map) !== sheet) throw cancelled(SOURCE + "the sheet was removed.");
	// The points may have moved while the scan was downloading.
	const mesh = project(sheet.points, z), uv = locate(mesh, x, y);
	return uv ? sample(levelFor(levels, mesh.area), uv, out) : out;
}
