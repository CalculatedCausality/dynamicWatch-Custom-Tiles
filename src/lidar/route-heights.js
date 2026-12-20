import { tilePosition } from "../providers/route-elevation.js";
import { TERRAIN_BOUNDS, TERRAIN_PAD, TERRAIN_ZOOM as ZOOM } from "./source.js";

const SIZE = 256;
const MAX_TILES = 1000;

// Remove projection round-off at exact grid lines, where even a tiny
// non-zero weight would otherwise make a missing neighbour count.
function pixel(position) {
	const p = position * SIZE, nearest = Math.round(p);
	return Math.abs(p - nearest) < 1e-8 ? nearest : p;
}

function sample({ heights, width }, x, y) {
	const col = Math.floor(x), row = Math.floor(y);
	const i = (row + TERRAIN_PAD) * width + col + TERRAIN_PAD;
	const fx = x - col, fy = y - row;
	const across = j => fx === 0 ? heights[j] : (1 - fx) * heights[j] + fx * heights[j + 1];
	const metres = fy === 0 ? across(i) : (1 - fy) * across(i) + fy * across(i + width);
	return Number.isFinite(metres) ? metres : null;
}

// Planner profile samples → the same length with metres, NaN where missing.
// Each part starts at `partStart`, matching the route seen by climb detection.
export async function sampleProfileHeights(samples, source, survey, signal, progress, onTileFailure) {
	const parts = [];
	for (const sample of samples) {
		if (sample.partStart || !parts.length) parts.push([]);
		parts[parts.length - 1].push([sample.lng, sample.lat]);
	}
	const values = new Float64Array(samples.length).fill(NaN);
	if (!samples.length) return values;
	const grouped = await sampleRouteHeights(parts, source, survey, signal, progress, onTileFailure);
	let i = 0;
	for (const part of grouped)
		for (const point of part) values[i++] = point[2] ?? NaN;
	return values;
}

// Only climb detection can use a partial download. Coverage and GPX must
// never mistake a network failure for a hole in the survey.
export async function sampleClimbProfile(samples, source, survey, signal, progress) {
	let failed = 0, failedSamples = 0, total = 0;
	const values = await sampleProfileHeights(samples, source, survey, signal, (done, count) => {
		total = count;
		progress?.(done, count);
	}, count => {
		failed++;
		failedSamples += count;
	});
	const missing = values.reduce((n, h) => n + Number(!Number.isFinite(h)), 0);
	return { values, failed, total, uncovered: missing - failedSamples };
}

export async function sampleRouteHeights(parts, source, survey, signal, progress, onTileFailure) {
	signal?.throwIfAborted();
	const [west, south, east, north] = TERRAIN_BOUNDS;
	const jobs = new Map();
	const result = parts.map(part => part.map(([lng, lat]) => {
		const point = [lng, lat, null];
		if (!(lng >= west && lng <= east && lat >= south && lat <= north)) return point;
		const [px, py] = tilePosition(lng, lat, ZOOM).map(pixel);
		const x = Math.floor(px / SIZE), y = Math.floor(py / SIZE);
		const key = x + "/" + y;
		if (!jobs.has(key)) {
			if (jobs.size >= MAX_TILES) throw new RangeError("Route exceeds 1000 terrain tiles");
			jobs.set(key, { tile: { x, y, z: ZOOM }, samples: [] });
		}
		jobs.get(key).samples.push([point, px - x * SIZE, py - y * SIZE]);
		return point;
	}));

	const pending = jobs.values();
	let done = 0, failed = false, consecutiveFailures = 0;
	progress?.(0, jobs.size);
	async function worker() {
		try {
			for (const { tile, samples } of pending) {
				if (failed) return;
				signal?.throwIfAborted();
				let data;
				try {
					data = await source.load(tile, survey, signal);
					consecutiveFailures = 0;
				} catch (error) {
					signal?.throwIfAborted();
					if (failed) return;
					// Stop promptly during an outage, even for a partial profile.
					if (!onTileFailure || error?.name === "AbortError" || ++consecutiveFailures >= 4) throw error;
					onTileFailure(samples.length);
					progress?.(++done, jobs.size);
					continue;
				}
				if (failed) return;
				signal?.throwIfAborted();
				for (const [point, x, y] of samples) point[2] = sample(data, x, y);
				progress?.(++done, jobs.size);
			}
		} catch (error) {
			failed = true;
			throw error;
		}
	}
	await Promise.all([worker(), worker()]);
	signal?.throwIfAborted();
	return result;
}
