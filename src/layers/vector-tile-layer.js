import { gmCancel, gmGet } from "../utils/http.js";
import { decodeGeometry, mvtDecode } from "../utils/mvt.js";

// Waits before asking again for tiles that failed while the map stays still.
const RETRY_MS = [3000, 10000, 30000];
// Don't retry refusals, rate limits or a server's explicit request to wait.
const isTemporary = (err, r) => !/^retry-after:/im.test(r?.responseHeaders || "") &&
	(r?.status ? r.status === 408 || r.status >= 500 : !!err);

// Vector-tile overlay: fetches visible MVT tiles, decodes them, projects each
// feature into lat/lon, and passes OSM/Overpass-shaped elements to opts.render.
export function makeVectorTileLayer(opts) {
	const debounceMs = opts.debounceMs || 400;
	const timeoutMs = opts.timeoutMs || 20000;
	const padBounds = opts.padBounds || 0;
	const maxNativeZoom = opts.maxNativeZoom || 16;
	const maxTiles = opts.maxTiles || 60;

	const Layer = L.Layer.extend({
		initialize() {
			this._group = null;
			this._debounce = null;
			this._retryTimer = null;
			this._lastKey = null;
			this._gen = 0;
			this._inflight = new Map();
			this._tileEls = new Map();
		},

		onAdd(map) {
			if (!map.getPane(opts.pane)) {
				map.createPane(opts.pane);
				map.getPane(opts.pane).style.zIndex = String(opts.paneZIndex);
			}
			this._group = L.layerGroup().addTo(map);
			if (opts.onAdd) opts.onAdd(this, map);
			this._fetch();
			map.on("moveend zoomend", this._onViewChange, this);
		},

		onRemove(map) {
			clearTimeout(this._debounce);
			this._debounce = null;
			this._gen++;
			this._lastKey = null;
			this._cancel();
			map.off("moveend zoomend", this._onViewChange, this);
			if (opts.onRemove) opts.onRemove(this, map);
			if (this._group) { this._group.remove(); this._group = null; }
			this._tileEls.clear();
		},

		_cacheTile(tk, els) {
			const TILE_EL_MAX = 256;
			this._tileEls.set(tk, els);
			if (this._tileEls.size > TILE_EL_MAX) {
				const oldest = this._tileEls.keys().next().value;
				this._tileEls.delete(oldest);
			}
		},

		_onViewChange() {
			clearTimeout(this._debounce);
			clearTimeout(this._retryTimer);
			if (this._map && this._map.getZoom() < opts.minZoom) {
				this._fetch();
				return;
			}
			this._debounce = setTimeout(() => this._fetch(), debounceMs);
		},

		// Fetch again from scratch, e.g. once a source that was not ready is.
		refresh() {
			this._cancel();
			this._lastKey = null;
			this._fetch();
		},

		_cancel(keep) {
			clearTimeout(this._retryTimer);
			for (const [key, request] of this._inflight) {
				if (keep?.has(key)) continue;
				this._inflight.delete(key);
				gmCancel(request.handle);
			}
		},

		_fetch(retries = 0, only = null) {
			const map = this._map;
			if (!map || !this._group) return;
			// A source that needs something first (a key) asks for it in
			// onAdd and calls refresh() when it has it.
			if (opts.isReady && !opts.isReady()) return;
			const vz = map.getZoom();
			if (vz < opts.minZoom) {
				this._gen++;
				this._group.clearLayers();
				this._lastKey = null;
				this._cancel();
				return;
			}

			const tz = Math.min(Math.floor(vz), maxNativeZoom);
			const n = Math.pow(2, tz);
			const b = padBounds ? map.getBounds().pad(padBounds) : map.getBounds();
			const lon2t = (lon) => Math.floor((lon + 180) / 360 * n);
			const lat2t = (lat) => {
				const r = lat * Math.PI / 180;
				return Math.floor(
					(1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
			};
			const x0 = Math.max(0, lon2t(b.getWest()));
			const x1 = Math.min(n - 1, lon2t(b.getEast()));
			const y0 = Math.max(0, lat2t(b.getNorth()));
			const y1 = Math.min(n - 1, lat2t(b.getSouth()));

			const key = `${tz}:${x0},${y0},${x1},${y1}`;
			if (key === this._lastKey) return;

			const coords = [];
			for (let x = x0; x <= x1; x++)
				for (let y = y0; y <= y1; y++) coords.push([x, y]);
			if (coords.length > maxTiles) {
				this._gen++;
				this._cancel();
				this._group.clearLayers();
				this._lastKey = null;
				console.warn(`[CustomTiles] ${opts.label}: ${coords.length} ` +
					`tiles exceeds cap ${maxTiles}, skipping`);
				return;
			}

			const myGen = ++this._gen;
			this._lastKey = key;

			const need = [];
			for (const [x, y] of coords) {
				const tk = `${tz}/${x}/${y}`;
				const cached = this._tileEls.get(tk);
				if (!cached) {
					if (!only || only.has(tk)) need.push([x, y, tk]);
					continue;
				}
				// Move it to the newest end, or the tiles about to load could
				// evict it before this view is drawn.
				this._tileEls.delete(tk);
				this._tileEls.set(tk, cached);
			}
			this._cancel(new Set(need.map(([, , tk]) => tk)));
			let pending = need.length;
			let failedCount = 0;
			const retryable = new Set();

			const finish = () => {
				if (myGen !== this._gen || !this._group) return;
				if (failedCount || coords.some(([x, y]) => !this._tileEls.has(`${tz}/${x}/${y}`))) this._lastKey = null;
				if (retryable.size && retries < RETRY_MS.length)
					this._retryTimer = setTimeout(() => this._fetch(retries + 1, retryable), RETRY_MS[retries]);
				// Nothing new arrived, so keep the drawing and any open popup.
				if (retries && failedCount === need.length) return;
				const elements = [];
				for (const [x, y] of coords) {
					const arr = this._tileEls.get(`${tz}/${x}/${y}`);
					if (arr) for (const e of arr) elements.push(e);
				}
				const wayIds = new Set();
				for (const el of elements)
					if (el.type === "way" && el._id) wayIds.add(el._id);
				const seenNode = new Set();
				const out = elements.filter((el) => {
					if (el.type === "node" && el._id) {
						if (wayIds.has(el._id) || seenNode.has(el._id)) return false;
						seenNode.add(el._id);
					}
					return true;
				});
				this._group.clearLayers();
				opts.render(this._group, out, tz);
			};

			if (!pending) { finish(); return; }

			const complete = (failed, retryKey) => {
				if (failed) failedCount++;
				if (retryKey) retryable.add(retryKey);
				if (--pending === 0) finish();
			};
			for (const [x, y, tk] of need) {
				// Tile coordinates belong to a fixed zoom. A pan only changes
				// which viewport should receive the pending tile's completion.
				const previous = this._inflight.get(tk);
				if (previous) {
					previous.complete = complete;
					continue;
				}
				const request = { complete };
				this._inflight.set(tk, request);
				// A source can supply its own tile fetch (e.g. ranges of one big
				// PMTiles file); it answers like gmGet with { status, response }.
				const fetchTile = opts.fetchTile || ((z, tx, ty, cb) => gmGet(opts.tileUrl(z, tx, ty),
					{ responseType: "arraybuffer", timeout: timeoutMs }, cb));
				request.handle = fetchTile(tz, x, y,
					(err, r) => {
						if (this._inflight.get(tk) !== request || !this._group) return;
						this._inflight.delete(tk);
						let failed = false;
						if (!err && r && r.status === 200 && r.response) {
							const tileEls = [];
							try {
								const layers = mvtDecode(r.response);
								for (const layer of layers) {
									const ext = layer.extent || 4096;
									for (const f of layer.features) {
										const props = {};
										for (let i = 0; i < f.tags.length; i += 2)
											props[layer.keys[f.tags[i]]] =
												layer.values[f.tags[i + 1]];
										const rings = decodeGeometry(f.geom).map((ring) =>
											ring.map((p) => ({
												lon: (x + p[0] / ext) / n * 360 - 180,
												lat: Math.atan(Math.sinh(Math.PI *
													(1 - 2 * (y + p[1] / ext) / n))) *
													180 / Math.PI,
											})));
										const els =
											opts.toElements(layer.name, props, f.type, rings);
										if (els) for (const e of els) tileEls.push(e);
									}
								}
								this._cacheTile(tk, tileEls);
							} catch (e) { failed = true; }
						} else if (opts.missingIsEmpty && !err && r && (r.status === 404 || r.status === 204)) {
							// This source answers "not found" for a tile with
							// nothing in it: remember it as empty, don't re-ask.
							this._cacheTile(tk, []);
						} else {
							failed = true;
							if (opts.onTileError && !err && r) opts.onTileError(r.status);
						}
						request.complete(failed, failed && isTemporary(err, r) ? tk : null);
					});
			}
		},

		getAttribution() { return opts.attribution; },
	});

	return new Layer();
}
