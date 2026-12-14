import { CFG } from "../config.js";
import { gmCancel, gmGet } from "../utils/http.js";

/* -- Known roads and tracks ----------------------------------------------
 * Marks the ground beside every road and track in Queensland's state road
 * network, so a bench that is already mapped can be told from a lost one.
 * Line work is fetched for zoom 15 blocks and kept, so the sixteen zoom 17
 * tiles in a block cost one request. Ferries and proposed roads are left out:
 * neither has an earthwork. Closed roads stay in.
 */

const URL_BASE = CFG.QLD_TRACKS_SERVICE + "/" + CFG.QLD_TRACKS_LAYER_ID + "/query";
const WHERE = "(class IS NULL OR class <> 'Ferry') AND (op_status_ind IS NULL OR op_status_ind <> 'Proposed')";
const WORLD = 20037508.342789244;
const SIZE = 257;
const REACH = 6; // ground metres
const BLOCK_ZOOM = 15;
const PAGE = 2000; // the layer's own limit
const MAX_PAGES = 5;
const CACHE_MAX = 64;
const CONCURRENCY = 2;

const abortError = () => {
	const error = new Error("Road request cancelled");
	error.name = "AbortError";
	return error;
};
const fail = (reason) => new Error("Queensland roads: " + reason);

let _active = 0;
const _waiting = [];
function pump() {
	while (_active < CONCURRENCY && _waiting.length) _waiting.shift()();
}

// Queued GET → parsed page. `signal` cancels it queued or in flight.
function request(query, signal) {
	return new Promise((resolve, reject) => {
		let handle = null, running = false, settled = false;
		const settle = (fn, value) => {
			if (settled) return;
			settled = true;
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
			_active++;
			try {
				handle = gmGet(URL_BASE + "?" + new URLSearchParams(query), { timeout: 30000 }, (err, r) => {
					try {
						if (err) throw fail(err.message);
						if (r.status !== 200) throw fail("HTTP " + r.status);
						settle(resolve, parsePage(r.responseText));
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
function parsePage(text) {
	let data;
	try { data = JSON.parse(text); } catch (_) { throw fail("unreadable response"); }
	if (data?.error) throw fail(data.error.message || "service error");
	if (!Array.isArray(data?.features)) throw fail("unexpected response");
	const sr = data.spatialReference;
	if (data.features.length && sr?.latestWkid !== 3857 && sr?.wkid !== 3857 && sr?.wkid !== 102100) {
		throw fail("unexpected projection");
	}
	return data;
}

const latitudeAt = (y) => Math.atan(Math.sinh(y / WORLD * Math.PI));

// → flat [x0, y0, x1, y1, ...] in Web Mercator metres, clipped to the block's
// surroundings so that one long highway does not fill the cache.
async function fetchBlock({ x, y, z }, signal) {
	const span = 2 * WORLD / 2 ** z;
	const west = -WORLD + x * span, north = WORLD - y * span;
	// Mercator metres stretch towards the poles; one more covers rounding.
	const stretch = 1 / Math.cos(Math.max(Math.abs(latitudeAt(north)), Math.abs(latitudeAt(north - span))));
	const pad = REACH * stretch + 1;
	const box = [west - pad, north - span - pad, west + span + pad, north + pad];
	const segments = [];
	for (let page = 0; page < MAX_PAGES; page++) {
		const data = await request({
			where: WHERE, geometry: box.join(","), geometryType: "esriGeometryEnvelope",
			inSR: "3857", outSR: "3857", spatialRel: "esriSpatialRelIntersects",
			outFields: "objectid", orderByFields: "objectid", returnGeometry: "true", geometryPrecision: "2",
			resultOffset: String(page * PAGE), resultRecordCount: String(PAGE), f: "json",
		}, signal);
		for (const feature of data.features) {
			const paths = feature?.geometry?.paths;
			if (!Array.isArray(paths)) throw fail("road without a line");
			for (const path of paths) {
				if (!Array.isArray(path) || !path.every(p => Number.isFinite(p?.[0]) && Number.isFinite(p[1]))) {
					throw fail("damaged road line");
				}
				for (let i = 1; i < path.length; i++) {
					const [ax, ay] = path[i - 1], [bx, by] = path[i];
					if (Math.max(ax, bx) >= box[0] && Math.min(ax, bx) <= box[2] &&
						Math.max(ay, by) >= box[1] && Math.min(ay, by) <= box[3]) segments.push(ax, ay, bx, by);
				}
			}
		}
		if (!data.exceededTransferLimit) return new Float64Array(segments);
		// Offsets assume full pages; a short one would silently skip roads.
		if (data.features.length !== PAGE) throw fail("incomplete response");
	}
	throw fail("too many roads for one tile");
}

// Callers wanting the same block share one job, which stops once all of them
// have cancelled. Failures are not kept.
const _blocks = new Map();
const _jobs = new Map();
function loadBlock(block, signal) {
	const key = block.z + "/" + block.x + "/" + block.y;
	const hit = _blocks.get(key);
	if (hit) {
		_blocks.delete(key);
		_blocks.set(key, hit);
		return Promise.resolve(hit);
	}
	let job = _jobs.get(key);
	if (!job) {
		const controller = new AbortController();
		job = { waiters: 0, controller };
		_jobs.set(key, job);
		const forget = () => { if (_jobs.get(key) === job) _jobs.delete(key); };
		controller.signal.addEventListener("abort", forget);
		job.promise = fetchBlock(block, controller.signal).then((segments) => {
			if (controller.signal.aborted) throw abortError();
			_blocks.set(key, segments);
			if (_blocks.size > CACHE_MAX) _blocks.delete(_blocks.keys().next().value);
			return segments;
		});
		job.promise.then(forget, forget);
	}
	job.waiters++;
	return new Promise((resolve, reject) => {
		let done = false;
		const finish = (fn, value) => {
			if (done) return;
			done = true;
			job.waiters--;
			signal?.removeEventListener("abort", onAbort);
			fn(value);
		};
		const onAbort = () => {
			finish(reject, abortError());
			if (!job.waiters) job.controller.abort();
		};
		signal?.addEventListener("abort", onAbort);
		job.promise.then(value => finish(resolve, value), error => finish(reject, error));
	});
}

function drawMask({ x, y, z }, segments) {
	const mask = new Uint8Array(SIZE * SIZE);
	const cell = 2 * WORLD / 2 ** z / 256;
	// Reach in samples, per row, so tiles above and below agree on their join.
	const reach = new Float64Array(SIZE);
	for (let row = 0; row < SIZE; row++) {
		reach[row] = REACH / Math.cos(latitudeAt(WORLD - (y * 256 + row) * cell)) / cell;
	}
	const widest = Math.max(reach[0], reach[SIZE - 1]);
	const left = x * 256, top = y * 256;
	for (let s = 0; s < segments.length; s += 4) {
		const ax = (segments[s] + WORLD) / cell - left, ay = (WORLD - segments[s + 1]) / cell - top;
		const dx = (segments[s + 2] + WORLD) / cell - left - ax, dy = (WORLD - segments[s + 3]) / cell - top - ay;
		const x0 = Math.max(0, Math.ceil(Math.min(ax, ax + dx) - widest));
		const x1 = Math.min(SIZE - 1, Math.floor(Math.max(ax, ax + dx) + widest));
		const y0 = Math.max(0, Math.ceil(Math.min(ay, ay + dy) - widest));
		const y1 = Math.min(SIZE - 1, Math.floor(Math.max(ay, ay + dy) + widest));
		const length2 = dx * dx + dy * dy;
		for (let row = y0; row <= y1; row++) {
			const limit = reach[row] ** 2;
			for (let col = x0; col <= x1; col++) {
				const px = col - ax, py = row - ay;
				const t = length2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2)) : 0;
				if ((px - t * dx) ** 2 + (py - t * dy) ** 2 <= limit) mask[row * SIZE + col] = 1;
			}
		}
	}
	return mask;
}

/**
 * Where a terrain tile lies within 6 ground metres of a known road or track.
 * Samples line up with renderTerrain's 257 x 257 mesh: index 0 is the tile's
 * NW corner and the last is its SE corner, north row first.
 * Rejects with an AbortError on cancellation, and with the reason if the roads
 * could not all be read, so "no roads" is never reported by mistake.
 * @param {{x: number, y: number, z: number}} tile
 * @param {AbortSignal} [signal]
 * @returns {Promise<Uint8Array>} the caller's own copy, 1 beside a road, else 0
 */
export async function loadRoadMask({ x, y, z }, signal) {
	if (signal?.aborted) throw abortError();
	if (![x, y, z].every(Number.isInteger) || z < 0 || z > 24 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) {
		throw new RangeError("Invalid road tile " + [z, x, y].join("/"));
	}
	const up = 2 ** Math.max(0, z - BLOCK_ZOOM);
	const block = { x: Math.floor(x / up), y: Math.floor(y / up), z: Math.min(z, BLOCK_ZOOM) };
	const segments = await loadBlock(block, signal);
	if (signal?.aborted) throw abortError();
	return drawMask({ x, y, z }, segments);
}
