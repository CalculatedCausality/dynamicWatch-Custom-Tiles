import { TERRAIN_PAD as PAD } from "./source.js";
import { hasGround, prepareTracks, renderTerrain, showTracks } from "./relief.js";
import { syncComparison, clearComparison, comparisonStatus } from "./comparison.js";

// PNG tiles for the standard (Mapbox GL) 3D view.
const SIZE = 256;

async function encodePng(rgba) {
	const canvas = new OffscreenCanvas(SIZE, SIZE);
	// Written once and read straight back: keep the pixels off the GPU.
	canvas.getContext("2d", { willReadFrequently: true }).putImageData(new ImageData(rgba, SIZE, SIZE), 0, 0);
	return (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer();
}

// Blank colour tiles share one PNG. A missing DEM must instead return null.
let blankRelief;

// A copy with every gap taking the height of the nearest ground, in grid
// steps. The margin takes part so that neighbouring tiles fill alike.
function fillGaps({ heights, width }) {
	// Complete tiles need neither a working copy nor a flood-fill queue.
	if (!heights.includes(NaN)) return heights;
	const filled = heights.slice(), queue = new Int32Array(heights.length);
	let end = 0;
	for (let i = 0; i < filled.length; i++) {
		if (Number.isFinite(filled[i])) queue[end++] = i;
		else filled[i] = NaN;
	}
	if (end === filled.length) return filled;
	for (let at = 0; at < end; at++) {
		const i = queue[at], x = i % width;
		const spread = j => {
			if (filled[j] === filled[j]) return;
			filled[j] = filled[i];
			queue[end++] = j;
		};
		if (x) spread(i - 1);
		if (x < width - 1) spread(i + 1);
		if (i >= width) spread(i - width);
		if (i < filled.length - width) spread(i + width);
	}
	return filled;
}

/**
 * A tile from source.load() as a 256x256 Mapbox Terrain-RGB PNG, to the
 * nearest 0.1 m, or null where the tile has no ground at all. Small gaps are
 * filled so the mesh has no trenches; reliefPng() leaves them transparent.
 * Mapbox reads pixel [0, 0] as the tile's NW corner, as our samples are.
 * @returns {Promise<ArrayBuffer|null>}
 */
export async function elevationPng(data) {
	if (!hasGround(data)) return null;
	const filled = fillGaps(data), rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
	for (let y = 0, o = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++, o += 4) {
			const v = Math.round((filled[(y + PAD) * data.width + x + PAD] + 10000) * 10);
			rgba[o] = v >> 16; rgba[o + 1] = v >> 8 & 255; rgba[o + 2] = v & 255; rgba[o + 3] = 255;
		}
	}
	return encodePng(rgba);
}

// Each Mapbox tile is drawn once, so wait until every optional layer has
// loaded or failed. Cancelled layers never repaint, hence the abort listener.
function loadComparison(map, source, tile, settings, signal) {
	return new Promise((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		const check = () => {
			if (Object.values(tile.resources).some(item => item.pending)) return;
			signal.removeEventListener("abort", onAbort);
			resolve();
		};
		signal.addEventListener("abort", onAbort, { once: true });
		syncComparison(map, source, tile, settings, check);
		check();
	});
}

/**
 * The shaded overlay for one XYZ tile as a 256x256 PNG, transparent where
 * there is no ground. Slow comparison layers delay only this picture, never
 * elevationPng(); if they fail the terrain is drawn without them.
 * onStatus(text, failed) is called only when there is something to report.
 * Rejects if cancelled (silently) or if the heights could not be loaded.
 * @returns {Promise<ArrayBuffer>}
 */
export async function reliefPng(map, source, { x, y, z }, settings, signal, onStatus) {
	const tile = { x, y, z }, chosen = { ...settings }; // the panel edits its own copy
	try {
		const data = await source.load(tile, chosen.survey, signal);
		signal.throwIfAborted();
		if (!hasGround(data)) {
			blankRelief ??= encodePng(new Uint8ClampedArray(SIZE * SIZE * 4)).catch(err => {
				blankRelief = null;
				throw err;
			});
			const png = await blankRelief;
			signal.throwIfAborted();
			return png;
		}
		tile.data = data; // Check comparison gaps against the same grid we draw.
		await loadComparison(map, source, tile, chosen, signal);
		const text = comparisonStatus([tile]);
		if (text) onStatus(text, text.includes("failed"));
		if (showTracks(chosen, tile.resources, data.step)) {
			await prepareTracks(data, signal);
			signal.throwIfAborted();
		}
		const png = await encodePng(renderTerrain(data, chosen, false, tile.resources));
		signal.throwIfAborted();
		return png;
	} catch (err) {
		if (!signal.aborted) onStatus("LiDAR tile failed · retry or choose another survey", true);
		throw err;
	} finally {
		clearComparison(tile);
	}
}
