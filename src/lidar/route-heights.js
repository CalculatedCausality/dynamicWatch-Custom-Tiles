import { tilePosition } from "../providers/route-elevation.js";
import { TERRAIN_PAD } from "./source.js";

export const QLD_BOUNDS = [137.8, -29.25, 154, -9]; // west, south, east, north
export const ROUTE_ZOOM = 17;
export const ROUTE_MAX_TILES = 400; // roughly 100 km of route
const CONCURRENCY = 3; // leaves one of the source's four slots for the map
const TILE = 256;

// Rounding hides the float noise of tile maths, so a point on a grid line
// gives no weight to the far side. The tile's padding covers its edges.
const pixel = fraction => TERRAIN_PAD + Math.round(fraction * TILE * 1e6) / 1e6;

// Bilinear height, NaN if any sample that counts towards it is missing.
function heightAt({ heights, width }, px, py) {
	const x = Math.floor(px), y = Math.floor(py), fx = px - x, fy = py - y;
	let sum = 0;
	for (const [dx, dy, weight] of [
		[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy],
	]) if (weight) sum += weight * heights[(y + dy) * width + x + dx];
	return sum;
}

/**
 * Terrain heights in metres for [{lat, lng}], as a Float64Array in the same
 * order. NaN marks invalid points, points outside Queensland, missing heights
 * and tiles that failed to load. onProgress(done, total) counts tiles.
 * Rejects when `signal` aborts, or with a RangeError before loading anything
 * if the route needs more than ROUTE_MAX_TILES tiles.
 */
export async function sampleRouteHeights(source, points, survey, signal, onProgress) {
	signal?.throwIfAborted();
	const [west, south, east, north] = QLD_BOUNDS;
	const values = new Float64Array(points.length).fill(NaN), tiles = new Map();
	points.forEach((point, index) => {
		const { lat, lng } = point || {};
		if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
			lng < west || lng > east || lat < south || lat > north) return;
		const [fx, fy] = tilePosition(lng, lat, ROUTE_ZOOM);
		const x = Math.floor(fx), y = Math.floor(fy), key = x + "/" + y;
		if (!tiles.has(key)) tiles.set(key, { tile: { x, y, z: ROUTE_ZOOM }, samples: [] });
		tiles.get(key).samples.push([index, pixel(fx - x), pixel(fy - y)]);
	});
	const total = tiles.size;
	if (total > ROUTE_MAX_TILES) throw new RangeError("Route is too long for LiDAR heights");

	const queue = tiles.values(); // shared: each worker takes the next tile
	let done = 0;
	const worker = async () => {
		for (const { tile, samples } of queue) {
			const data = await source.load(tile, survey, signal).catch(() => null);
			signal?.throwIfAborted();
			if (data) for (const [index, px, py] of samples) values[index] = heightAt(data, px, py);
			onProgress?.(++done, total);
		}
	};
	await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));
	return values;
}
