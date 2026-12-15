import { CFG } from "../config.js";
import { gmCancel, gmGet } from "../utils/http.js";
import { share } from "./share.js";
import { TERRAIN_PAD, terrainTileFrame } from "./source.js";

/* -- Queensland historical orthophotos for the terrain mesh ---------------
 * One capture project at a time from the State's public aerial time series
 * (1930 onward), anonymously. The separate HistoricalAerialPhoto service
 * needs a token and is not used here.
 * Attribution required: State of Queensland.
 */

const SIZE = 257;
const CONCURRENCY = 4;
const CACHE_MAX = 80; // 264 kB each, about 21 MB in all

const abortError = () => Object.assign(new Error("Aerial request cancelled"), { name: "AbortError" });

let _active = 0;
const _waiting = [];
function pump() {
	while (_active < CONCURRENCY && _waiting.length) _waiting.shift()();
}

// Queued anonymous GET. `signal` cancels it whether queued or in flight.
function request(path, query, responseType, signal) {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) { reject(abortError()); return; }
		let handle, running = false, settled = false;
		const settle = (fn, value) => {
			if (settled) return;
			settled = true;
			signal?.removeEventListener("abort", onAbort);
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
				handle = gmGet(CFG.QLD_HIST_SERVICE + path + "?" + new URLSearchParams(query),
					{ responseType, timeout: 45000 }, (err, r) => {
						if (err) settle(reject, new Error("Queensland aerials: " + err.message));
						else if (r.status !== 200) settle(reject, new Error("Queensland aerials: HTTP " + r.status));
						else settle(resolve, r);
					});
			} catch (error) { settle(reject, error); }
		};
		signal?.addEventListener("abort", onAbort);
		_waiting.push(start);
		pump();
	});
}

// ArcGIS reports failures as JSON with HTTP 200.
function parseJson(text) {
	const data = JSON.parse(text);
	if (data.error) throw new Error("Queensland aerials: " + (data.error.message || "service error"));
	return data;
}

// "Brisbane_2012_10cm_SISP_LGA_Aug_Dec" → "Brisbane 2012 10 cm Aug Dec".
function aerialLabel(name, year) {
	const label = name
		.replace(/_(SISP|LGA|Urban|PeriUrban|Historical|RHAP)(?=_|$)/g, "")
		.replace(/(cm)_\d{4}$/, "$1") // map sheet number
		.replace(/(\d)p(\d+cm)/, "$1.$2")
		.replace(/(\d)cm(?=_|$)/, "$1 cm")
		.replace(/_/g, " ").trim();
	return year && !label.includes(String(year)) ? label + " " + year : label;
}

/**
 * Orthophoto projects whose footprint covers a point, newest capture first:
 * [{id, label}]. Pass `id` to loadAerial(). It is the project name, because
 * the service can renumber its raster IDs.
 */
export async function aerialsAt(lat, lng, signal) {
	if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new RangeError("Invalid aerial position");
	const { responseText } = await request("/query", {
		where: "category=1",
		geometry: JSON.stringify({ x: lng, y: lat }), geometryType: "esriGeometryPoint", inSR: "4326",
		spatialRel: "esriSpatialRelIntersects", // without it the service ignores the point
		outFields: "name,year,capturestart,zorder", returnGeometry: "false", f: "json",
	}, undefined, signal);
	const data = parseJson(responseText);
	if (!Array.isArray(data.features)) throw new Error("Queensland aerials: unexpected project list");
	const projects = new Map();
	for (const { attributes: a } of data.features) if (a.name && !projects.has(a.name)) projects.set(a.name, a);
	const taken = (a) => a.capturestart ?? Date.UTC(a.year || 0, 0);
	return [...projects.values()]
		.sort((a, b) => taken(b) - taken(a) || (a.zorder || 0) - (b.zorder || 0))
		.map((a) => ({ id: a.name, label: aerialLabel(a.name, a.year) }));
}

// Bytes from GM_xmlhttpRequest never taint the canvas.
async function decode(buffer) {
	const bytes = new Uint8Array(buffer || 0);
	if (bytes[0] === 0x7b) parseJson(new TextDecoder().decode(bytes));
	if (bytes[0] !== 0x89 || bytes[1] !== 0x50) throw new Error("Queensland aerials: no image returned");
	const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
	try {
		if (bitmap.width !== SIZE || bitmap.height !== SIZE) throw new Error("Queensland aerials: wrong image size");
		const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(SIZE, SIZE)
			: Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		ctx.drawImage(bitmap, 0, 0);
		return ctx.getImageData(0, 0, SIZE, SIZE).data;
	} finally { bitmap.close(); }
}

async function fetchAerial(frame, id, signal) {
	const west = frame.west + TERRAIN_PAD * frame.cell, north = frame.north - TERRAIN_PAD * frame.cell;
	const { response } = await request("/exportImage", {
		bbox: [west, north - SIZE * frame.cell, west + SIZE * frame.cell, north].join(","),
		bboxSR: "3857", imageSR: "3857", size: SIZE + "," + SIZE,
		// Lossless: separately compressed JPEGs would differ along shared edges.
		format: "png32", interpolation: "RSP_BilinearInterpolation",
		mosaicRule: JSON.stringify({
			mosaicMethod: "esriMosaicAttribute", sortField: "ZOrder", sortValue: 0, ascending: true,
			where: "name='" + id.replace(/'/g, "''") + "'",
		}),
		f: "image",
	}, "arraybuffer", signal);
	return decode(response);
}

// Decoded tiles, least recently used first. Shared by the 2D map and 3D view.
const _tiles = new Map();
const _jobs = new Map();

/**
 * One project's photo over an XYZ tile → 257x257 RGBA, north row first, with
 * one pixel centred on each mesh vertex 0..256. Neighbouring tiles therefore
 * share identical edge pixels. Ground the project does not cover has alpha 0.
 * Recent tiles are cached and shared between callers: treat them as read-only.
 * Callers wanting the same tile at once share one request and one decode, which
 * stop when the last of them cancels.
 * Rejects with an AbortError on cancellation, else the reason; neither is cached.
 */
export async function loadAerial(tile, id, signal) {
	if (!id || typeof id !== "string") throw new RangeError("Invalid aerial project");
	const frame = terrainTileFrame(tile); // starts PAD samples outside the tile
	if (signal?.aborted) throw abortError();
	const key = [tile.z, tile.x, tile.y, id].join("/");
	const hit = _tiles.get(key);
	if (hit) {
		_tiles.delete(key);
		_tiles.set(key, hit);
		return hit;
	}
	return share(_jobs, key, async (jobSignal) => {
		const rgba = await fetchAerial(frame, id, jobSignal);
		if (jobSignal.aborted) throw abortError();
		_tiles.set(key, rgba);
		if (_tiles.size > CACHE_MAX) _tiles.delete(_tiles.keys().next().value);
		return rgba;
	}, signal, abortError);
}
