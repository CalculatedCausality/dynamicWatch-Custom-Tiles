import { gmCancel, gmGet } from "../utils/http.js";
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
export const TERRAIN_PAD = 16;
export const TERRAIN_WIDTH = TILE + 2 * TERRAIN_PAD;
const CACHE_MAX = 80; // about 330 kB each
const CONCURRENCY = 4;

const abortError = () => {
	const error = new Error("Terrain request cancelled");
	error.name = "AbortError";
	return error;
};

// One queue for every terrain request, however many sources exist.
let _active = 0;
const _waiting = [];
const activeTiles = new WeakSet();
function pump() {
	while (_active < CONCURRENCY && _waiting.length) _waiting.shift()();
}

// Queued GET → bytes or parsed JSON. `signal` cancels it queued or in flight.
function request(query, path, json, signal) {
	return new Promise((resolve, reject) => {
		let handle = null, running = false, settled = false;
		const settle = (fn, value) => {
			if (settled) return;
			settled = true;
			activeTiles.delete(signal);
			signal.removeEventListener("abort", onAbort);
			if (running) _active--;
			fn(value);
			pump();
		};
		const onAbort = () => {
			const at = _waiting.indexOf(start);
			if (at >= 0) _waiting.splice(at, 1);
			gmCancel(handle);
			settle(reject, abortError());
		};
		const start = () => {
			running = true;
			if (path === "/exportImage") activeTiles.add(signal);
			_active++;
			try {
				handle = gmGet(SERVICE + path + "?" + new URLSearchParams(query), {
					responseType: json ? undefined : "arraybuffer", timeout: 30000,
				}, (err, r) => {
					try {
						if (err) throw new Error("Queensland terrain: " + err.message);
						if (r.status !== 200) throw new Error("Queensland terrain: HTTP " + r.status);
						settle(resolve, json ? parseJson(r.responseText) : imageBytes(r.response));
					} catch (error) { settle(reject, error); }
				});
			} catch (error) { settle(reject, error); }
		};
		if (signal.aborted) { settled = true; reject(abortError()); return; }
		signal.addEventListener("abort", onAbort);
		_waiting.push(start);
		pump();
	});
}

// ArcGIS reports failures as JSON with HTTP 200.
function parseJson(text) {
	const data = JSON.parse(text);
	if (data.error) throw new Error("Queensland terrain: " + (data.error.message || "service error"));
	return data;
}

function imageBytes(buffer) {
	if (!buffer || !buffer.byteLength) throw new Error("Queensland terrain: empty response");
	if (new Uint8Array(buffer)[0] === 0x7b) {
		parseJson(new TextDecoder().decode(buffer));
		throw new Error("Queensland terrain: no image returned");
	}
	return buffer;
}

// Callers asking for the same thing share one job. Each caller's signal only
// detaches that caller; the job itself stops when nobody is left waiting.
function share(jobs, key, run, signal) {
	if (signal && signal.aborted) return Promise.reject(abortError());
	let job = jobs.get(key);
	if (!job) {
		const controller = new AbortController();
		job = { waiters: 0, controller };
		jobs.set(key, job);
		const forget = () => {
			clearTimeout(job.cancel);
			if (jobs.get(key) === job) jobs.delete(key);
		};
		controller.signal.addEventListener("abort", forget);
		job.promise = run(controller.signal);
		job.promise.then(forget, forget);
	}
	clearTimeout(job.cancel);
	job.waiters++;
	return new Promise((resolve, reject) => {
		let done = false;
		const leave = () => {
			done = true;
			job.waiters--;
			if (signal) signal.removeEventListener("abort", onAbort);
		};
		const onAbort = () => {
			if (done) return;
			leave();
			reject(abortError());
			if (job.waiters) return;
			// During rotation an edge tile can leave and re-enter the view
			// within a few frames. Reuse its download, but never start a
			// queued request after its last consumer has gone.
			if (activeTiles.has(job.controller.signal))
				job.cancel = setTimeout(() => job.controller.abort(), 300);
			else job.controller.abort();
		};
		if (signal) signal.addEventListener("abort", onAbort);
		job.promise.then(
			(value) => { if (!done) { leave(); resolve(value); } },
			(error) => { if (!done) { leave(); reject(error); } },
		);
	});
}

// Survey names are stable; the raster IDs needed to lock one are not, so they
// are looked up once per page and never stored.
const _rasterIds = new Map();
const _idJobs = new Map();
async function rasterIds(survey, signal) {
	if (!_rasterIds.has(survey)) {
		await share(_idJobs, survey, async (jobSignal) => {
			const data = await request({
				where: "name='" + survey.replace(/'/g, "''") + "'", returnIdsOnly: "true", f: "json",
			}, "/query", true, jobSignal);
			const ids = data.objectIds || [];
			if (!ids.length) throw new Error("Queensland terrain: survey not available: " + survey);
			_rasterIds.set(survey, ids);
		}, signal);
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
	const image = decodeFloatTiff(await request(query, "/exportImage", false, signal));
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
	return {
		async load({ x, y, z }, survey = "latest", signal) {
			if (signal && signal.aborted) throw abortError();
			const key = z + "/" + x + "/" + y + "/" + survey;
			const hit = cache.get(key);
			if (hit) {
				cache.delete(key);
				cache.set(key, hit);
				return hit;
			}
			return share(jobs, key, async (jobSignal) => {
				const tile = await fetchTile({ x, y, z }, survey, jobSignal);
				if (jobSignal.aborted) throw abortError();
				cache.set(key, tile);
				if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
				return tile;
			}, signal);
		},
		clear() {
			cache.clear();
			// Cancel queued work first: freeing an active slot pumps the queue.
			for (const job of [...jobs.values()].reverse()) job.controller.abort();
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
	const data = await request({
		where: "product_type=8 AND res_value<=1",
		geometry: JSON.stringify({ x: lng, y: lat }), geometryType: "esriGeometryPoint", inSR: "4326",
		spatialRel: "esriSpatialRelIntersects",
		groupByFieldsForStatistics: "name,year,zorder",
		outStatistics: JSON.stringify([{ statisticType: "count", onStatisticField: "objectid", outStatisticFieldName: "rasters" }]),
		f: "json",
	}, "/query", true, signal || new AbortController().signal);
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
