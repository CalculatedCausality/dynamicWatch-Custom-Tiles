// A request whose callback is lost must not stop polling for good. This is
// longer than Waze's 15s token wait plus the 25s HTTP timeout.
const MAX_PENDING_MS = 60000;

// Shared L.Layer scaffold for view-driven data overlays that refresh on a timer.
// opts.fetch(map, group, layer, isCurrent, done) must call done() once its work
// has settled, whether it succeeded, failed or became stale.
export function pollingDataLayer(opts) {
	return L.Layer.extend({
		initialize() {
			this._group = null;
			this._timer = null;
			this._debounce = null;
			this._generation = 0;
			this._pending = 0; // generation still in flight, or 0
			this._skippedMs = 0;
		},
		onAdd(map) {
			if (!map.getPane(opts.pane)) {
				map.createPane(opts.pane);
				map.getPane(opts.pane).style.zIndex = String(opts.paneZIndex);
			}
			this._group = L.layerGroup().addTo(map);
			this._onVisibility = () => {
				this._generation++;
				clearTimeout(this._debounce);
				this._startPoll();
			};
			globalThis.document?.addEventListener?.("visibilitychange", this._onVisibility);
			this._startPoll();
			map.on("moveend zoomend", this._onViewChange, this);
		},
		onRemove(map) {
			this._generation++;
			globalThis.document?.removeEventListener?.("visibilitychange", this._onVisibility);
			clearInterval(this._timer);
			clearTimeout(this._debounce);
			this._timer = this._debounce = null;
			map.off("moveend zoomend", this._onViewChange, this);
			if (this._group) { this._group.remove(); this._group = null; }
		},
		_startPoll() {
			clearInterval(this._timer);
			this._timer = null;
			if (globalThis.document?.hidden || !this._group) return;
			this._fetchGuarded();
			if (opts.pollMs) {
				this._timer = setInterval(() => this._pollTick(), opts.pollMs);
			}
		},
		_pollTick() {
			// Let a slow request for this view finish instead of replacing it.
			if (this._pending && this._pending === this._generation) {
				this._skippedMs += opts.pollMs;
				if (this._skippedMs < MAX_PENDING_MS) return;
			}
			this._fetchGuarded();
		},
		_onViewChange() {
			this._generation++;
			clearInterval(this._timer);
			clearTimeout(this._debounce);
			this._timer = null;
			if (this._map.getZoom() < opts.minZoom) this._group.clearLayers();
			if (!globalThis.document?.hidden) {
				this._debounce = setTimeout(() => this._startPoll(), opts.debounceMs || 400);
			}
		},
		_fetchGuarded() {
			const generation = ++this._generation;
			const map = this._map;
			if (!map || !this._group) return;
			if (map.getZoom() < opts.minZoom) {
				this._group.clearLayers();
				return;
			}
			const group = this._group;
			const isCurrent = () => this._generation === generation &&
				this._map === map && this._group === group &&
				map.getZoom() >= opts.minZoom;
			this._pending = generation;
			this._skippedMs = 0;
			const done = () => {
				if (this._pending === generation) this._pending = 0;
			};
			opts.fetch(map, group, this, isCurrent, done);
		},
		getAttribution() { return opts.attribution; },
	});
}
