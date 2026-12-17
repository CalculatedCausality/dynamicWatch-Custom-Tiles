import { requestQueue } from "./request.js";
import { share } from "./share.js";
import { decodeFloatTiff } from "./tiff.js";

/* -- Queensland bare-earth terrain heights -------------------------------
 * Raw float heights from the State's anonymous DEM time series, one Web
 * Mercator XYZ tile at a time. "latest" is the service's own default, which
 * falls back to coarser State data where there is no LiDAR; a named survey is
 * locked to that survey only, with NaN wherever it has no heights.
 * Web service licence: CC BY-NC, State of Queensland (attribution required).
 */

const SERVICE = "https://spatial-img.information.qld.gov.au/arcgis/rest/services/" +
	"Elevation/DEM_TimeSeries_AllUsers/ImageServer";
const WORLD = 20037508.342789244;
const TILE = 256;
export const TERRAIN_BOUNDS = [137.8, -29.25, 154, -9];
export const TERRAIN_ZOOM = 17;
export const TERRAIN_PAD = 16;
export const TERRAIN_WIDTH = TILE + 2 * TERRAIN_PAD;
const CACHE_MAX = 80; // about 330 kB each
const COMPARISON_MAX = 288; // about 96 MB of raw heights

// Allow roughly four shaded tiles per 256px screen cell on a tilt, for
// each survey, plus 32 coarser DEM tiles. At 60° Mapbox needed 147 heights
// at 1040 × 760 and 279 at 1920 × 1080. Only 3D comparisons get this budget.
function comparisonLimit(size) {
	const cells = size ? Math.ceil(size.x / TILE) * Math.ceil(size.y / TILE) : 0;
	return Math.min(COMPARISON_MAX, 2 * Math.max(CACHE_MAX, 4 * cells) + 32);
}

const abortError = () => {
	const error = new Error("Terrain request cancelled");
	error.name = "AbortError";
	return error;
};

// One queue for every terrain request, however many sources exist.
const queue = requestQueue({ name: "Queensland terrain", limit: 4, timeout: 30000, abortError });

// ArcGIS reports failures as JSON with HTTP 200.
function parseJson(text) {
	const data = JSON.parse(text);
	if (data.error) throw new Error("Queensland terrain: " + (data.error.message || "service error"));
	return data;
}

const readJson = (r) => parseJson(r.responseText);

function imageBytes({ response: buffer }) {
	if (!buffer || !buffer.byteLength) throw new Error("Queensland terrain: empty response");
	if (new Uint8Array(buffer)[0] === 0x7b) {
		parseJson(new TextDecoder().decode(buffer));
		throw new Error("Queensland terrain: no image returned");
	}
	return buffer;
}

// During rotation an edge tile can leave and re-enter the view within a few
// frames. Reuse its download, but never start a queued request after its last
// consumer has gone. Survey look-ups have their own signal, so they get none.
const grace = (jobSignal) => queue.sent(jobSignal) ? 300 : 0;

// Survey names are stable; the raster IDs needed to lock one are not, so they
// are looked up once per page and never stored.
const _rasterIds = new Map();
const _idJobs = new Map();
async function rasterIds(survey, signal) {
	if (!_rasterIds.has(survey)) {
		await share(_idJobs, survey, async (jobSignal) => {
			const data = await queue.get(SERVICE + "/query", {
				where: "name='" + survey.replace(/'/g, "''") + "'", returnIdsOnly: "true", f: "json",
			}, readJson, jobSignal);
			const ids = data.objectIds || [];
			if (!ids.length) throw new Error("Queensland terrain: survey not available: " + survey);
			_rasterIds.set(survey, ids);
		}, signal, abortError);
	}
	return _rasterIds.get(survey);
}

// Outer edges to request. The service samples cell centres, so shifting by
// half a cell puts sample [PAD, PAD] exactly on the tile's NW corner and
// gives neighbouring tiles identical sample positions along their join.
export function terrainTileFrame({ x, y, z }) {
	const tiles = 2 ** z;
	if (![x, y, z].every(Number.isInteger) || z < 0 || z > 24 || x < 0 || y < 0 || x >= tiles || y >= tiles) {
		throw new RangeError("Invalid terrain tile " + [z, x, y].join("/"));
	}
	const cell = 2 * WORLD / tiles / TILE;
	const west = -WORLD + (x * TILE - TERRAIN_PAD - 0.5) * cell;
	const north = WORLD - (y * TILE - TERRAIN_PAD - 0.5) * cell;
	const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / tiles)));
	return {
		west, north, cell, step: cell * Math.cos(latitude),
		bbox: [west, north - TERRAIN_WIDTH * cell, west + TERRAIN_WIDTH * cell, north],
	};
}

async function fetchTile(tile, survey, signal) {
	const frame = terrainTileFrame(tile);
	const query = {
		bbox: frame.bbox.join(","), bboxSR: "3857", imageSR: "3857",
		size: TERRAIN_WIDTH + "," + TERRAIN_WIDTH,
		format: "tiff", pixelType: "F32", noData: "-9999",
		interpolation: "RSP_BilinearInterpolation", f: "image",
	};
	if (survey !== "latest") {
		query.mosaicRule = JSON.stringify({
			mosaicMethod: "esriMosaicLockRaster", lockRasterIds: await rasterIds(survey, signal),
		});
	}
	const image = decodeFloatTiff(await queue.get(SERVICE + "/exportImage", query, imageBytes, signal, "arraybuffer"));
	const { origin } = image, tolerance = frame.cell * 0.01;
	// The service can quietly adjust an extent; misplaced heights are worse than none.
	if (image.width !== TERRAIN_WIDTH || image.height !== TERRAIN_WIDTH || !origin ||
		Math.abs(origin.west - frame.west) > tolerance || Math.abs(origin.north - frame.north) > tolerance ||
		Math.abs(origin.cellX - frame.cell) * TERRAIN_WIDTH > tolerance ||
		Math.abs(origin.cellY - frame.cell) * TERRAIN_WIDTH > tolerance) {
		throw new Error("Queensland terrain: image does not match the requested tile");
	}
	return { heights: image.heights, width: TERRAIN_WIDTH, step: frame.step };
}

/**
 * load({x, y, z}, survey = "latest", signal) → Promise<{heights, width, step}>
 *   heights  288 x 288 row-major metres, north row first, NaN where missing.
 *            Index [16, 16] is the tile's NW corner, [272, 272] its SE corner.
 *            Cached and shared between callers: treat it as read-only.
 *   step     ground metres between samples at the tile centre.
 * Rejects with an AbortError on cancellation, otherwise with the reason.
 * Failures are not cached. clear() empties the cache and cancels pending loads.
 */
export function createTerrainSource() {
	const cache = new Map(), jobs = new Map();
	let limit = CACHE_MAX;
	function trim() {
		while (cache.size > limit) cache.delete(cache.keys().next().value);
	}
	return {
		// size: the map's Leaflet getSize() in CSS pixels.
		set3dComparison(survey, reference, size) {
			limit = reference ? comparisonLimit(size) : CACHE_MAX;
			if (cache.size <= limit) return;
			// While comparing, keep the most recently used tiles of both
			// surveys. When the comparison ends, keep the ground still on
			// screen ahead of the reference tiles, which usually arrived last.
			if (!reference) {
				for (const [key, entry] of cache) {
					if (entry.survey !== survey) cache.delete(key);
					if (cache.size <= limit) return;
				}
			}
			trim();
		},
		async load({ x, y, z }, survey = "latest", signal) {
			if (signal && signal.aborted) throw abortError();
			const key = z + "/" + x + "/" + y + "/" + survey;
			const hit = cache.get(key);
			if (hit) {
				cache.delete(key);
				cache.set(key, hit);
				return hit.tile;
			}
			return share(jobs, key, async (jobSignal) => {
				const tile = await fetchTile({ x, y, z }, survey, jobSignal);
				if (jobSignal.aborted) throw abortError();
				cache.set(key, { tile, survey });
				trim();
				return tile;
			}, signal, abortError, grace);
		},
		clear() {
			cache.clear();
			limit = CACHE_MAX;
			for (const job of jobs.values()) job.controller.abort();
		},
	};
}

/**
 * Named LiDAR surveys covering a point, newest first: [{id, label}]. Pass `id`
 * to load(). Uses the terrain service's own footprints, so every survey listed
 * can be loaded; the separate State extents map also lists unpublished ones.
 */
export async function surveysAt(lat, lng, signal) {
	if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new RangeError("Invalid survey position");
	// Grouped statistics avoid the megabytes of outlines a normal query returns.
	const data = await queue.get(SERVICE + "/query", {
		where: "product_type=8 AND res_value<=1",
		geometry: JSON.stringify({ x: lng, y: lat }), geometryType: "esriGeometryPoint", inSR: "4326",
		spatialRel: "esriSpatialRelIntersects",
		groupByFieldsForStatistics: "name,year,zorder",
		outStatistics: JSON.stringify([{ statisticType: "count", onStatisticField: "objectid", outStatisticFieldName: "rasters" }]),
		f: "json",
	}, readJson, signal);
	if (!Array.isArray(data.features)) throw new Error("Queensland terrain: unexpected survey list");
	const surveys = new Map();
	for (const { attributes: a } of data.features) if (a.name && !surveys.has(a.name)) surveys.set(a.name, a);
	return [...surveys.values()]
		.sort((a, b) => (b.year || 0) - (a.year || 0) || (a.zorder || 0) - (b.zorder || 0))
		.map((a) => ({ id: a.name, label: surveyLabel(a.name, a.year) }));
}

// "Sunshine_Coast_2022_LGA" → "Sunshine Coast 2022".
export function surveyLabel(name, year) {
	const label = name.replace(/_(LGA|Prj|Twn|Rgn|Ctl|GA|ComGov)(?=_|$)/gi, "").replace(/_/g, " ").trim();
	return year && !label.includes(String(year)) ? label + " " + year : label;
}
