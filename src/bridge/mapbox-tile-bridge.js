import { gmGet } from "../utils/http.js";

export const _dwMbLayers = new Map();
let _dwMbNextId = 1;
let _dwMbHasProtocol = false;

export function hasDwMbProtocol() {
	return _dwMbHasProtocol;
}

export function setDwMbHasProtocol(value) {
	_dwMbHasProtocol = !!value;
}

export function dwRegisterMbLayer(lyr, fetchTile) {
	const key = "lyr" + (_dwMbNextId++);
	_dwMbLayers.set(key, fetchTile);
	lyr._dwMbKey = key;
	return key;
}

export function dwUnregisterMbLayer(lyr) {
	if (lyr && lyr._dwMbKey) {
		const prefix = lyr._dwMbKey + "/";
		_dwMbLayers.delete(lyr._dwMbKey);
		lyr._dwMbKey = null;
		// Dead tiles must not push useful ones out of the shared cache.
		for (const id of _dwTileBlobs.keys()) if (id.startsWith(prefix)) _dwTileRetire(id);
		// Old downloads must not hold up a replacement layer's first paint.
		for (const id of _dwTileInflight) if (id.startsWith(prefix)) _dwTileInflight.delete(id);
		for (const id of _dwTileFailed.keys()) if (id.startsWith(prefix)) _dwTileFailed.delete(id);
	}
}

export function dwMbProtocolHandler(params) {
	const m = (params.url || "").match(/^dw:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)\b/);
	if (!m) return Promise.reject(new Error("dw://: bad url " + params.url));
	const [, key, z, x, y] = m;
	const fetchTile = _dwMbLayers.get(key);
	if (!fetchTile) return Promise.reject(new Error("dw://: no layer " + key));
	return Promise.resolve()
		.then(() => fetchTile(+z, +x, +y))
		.then((data) => ({ data }));
}

export function dwMbFetchAB(url) {
	return fetch(url, { credentials: "omit" }).then((r) => {
		if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
		return r.arrayBuffer();
	});
}

export function dwMbGmFetchAB(url, opts) {
	return new Promise((resolve, reject) => {
		gmGet(url, { responseType: "arraybuffer", ...(opts || {}) }, (err, r) => {
			if (err) return reject(err);
			if (!r || r.status >= 400) return reject(new Error("HTTP " + (r?.status || "?") + " " + url));
			resolve(r.response);
		});
	});
}

export const DW_TILE_PREFIX = "https://dwtile.local/";
export const DW_TRANSPARENT_PNG =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

export function dwTileSentinel(key) {
	return `${DW_TILE_PREFIX}${key}/{z}/{x}/{y}.png`;
}

// Mapbox GL 3.7's transformRequest is synchronous. Its normal transparent
// placeholder would decode as -10,000 m in Terrain-RGB. Prepare both kinds
// of terrain tiles before handing off to Mapbox's native raster loader, so
// it still owns decoding, stitching, overzoom, GPU resources and eviction.
export function prepareTerrainTiles(source, key) {
	if (!source?.loadTile) return;
	source._dwPrepared = true;
	const load = source.loadTile, remove = source.onRemove;
	const pending = new Set();
	source.onRemove = function (...args) {
		for (const controller of pending) controller.abort();
		return remove?.apply(this, args);
	};
	source.loadTile = function (tile, done) {
		const { z, x, y } = tile.tileID.canonical;
		const id = `${key}/${z}/${x}/${y}`;
		if (_dwTileBlobs.has(id)) return load.call(this, tile, done);
		const controller = new AbortController();
		pending.add(controller);
		tile.request = { cancel: () => controller.abort() };
		const fetchTile = _dwMbLayers.get(key);
		Promise.resolve().then(() => fetchTile(z, x, y, controller.signal)).then(bytes => {
			if (controller.signal.aborted || tile.aborted) return;
			if (!bytes) throw new Error("No terrain here");
			// The cache refuses retired layers. Loading anyway would decode
			// the transparent placeholder as heights.
			if (!_dwMbLayers.has(key)) throw new Error("Layer removed");
			cacheTileBlob(id, bytes);
			load.call(this, tile, done);
		}).catch(err => {
			if (controller.signal.aborted || tile.aborted) return;
			tile.state = "errored";
			done(Object.assign(new Error(err.message), { status: 404 }));
		}).finally(() => pending.delete(controller));
	};
}

export function cacheTileBlob(key, bytes) {
	// A fetch can finish after its layer was unregistered.
	if (_dwTileBlobs.has(key) || !_dwMbLayers.has(key.split("/")[0])) return;
	_dwTileBlobs.set(key, URL.createObjectURL(new Blob([bytes], { type: "image/png" })));
	_dwTileEvict();
}

export const _dwTileBlobs    = new Map();
export const _dwTileInflight = new Set();
export const _dwTileFailed   = new Map();

const DW_TILE_FAIL_RETRY_MS = 60 * 1000;
const DW_TILE_BLOB_MAX = 600;

export function _dwTileFailedRecently(cacheKey) {
	const at = _dwTileFailed.get(cacheKey);
	return at != null && (Date.now() - at) < DW_TILE_FAIL_RETRY_MS;
}

// Mapbox may still be reading the URL, so revoke it later.
function _dwTileRetire(id) {
	const url = _dwTileBlobs.get(id);
	_dwTileBlobs.delete(id);
	setTimeout(() => {
		try { URL.revokeObjectURL(url); } catch (_) {}
	}, 30 * 1000);
}

export function _dwTileEvict() {
	while (_dwTileBlobs.size > DW_TILE_BLOB_MAX) _dwTileRetire(_dwTileBlobs.keys().next().value);
}
