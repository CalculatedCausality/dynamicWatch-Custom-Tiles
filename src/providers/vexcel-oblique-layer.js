import { gmCancel, gmGet } from "../utils/http.js";

const TILE_SIZE = 256;
const WARP_PANE = "dwVexcelObliquePane";
// Leaflet starts a wheel, double-click, pinch or arrow-key move shortly after the input.
const INPUT_WINDOW_MS = 400;
// Browsers ignore vector-effect for a transform on the SVG itself, so route
// widths are given in screen pixels and divided by the photo's scale here.
const screenPx = (width) => `calc(${width}px * var(--dw-vex-px, 1))`;
const latLngKey = ({ lat, lng }) => lat.toFixed(6) + "," + lng.toFixed(6);

export function _vexcelMaxDownsample(w, h) {
	const px = Math.max(Number(w) || TILE_SIZE, Number(h) || TILE_SIZE);
	return Math.max(0, Math.ceil(Math.log2(px / TILE_SIZE)));
}

export function _vexcelFootprint(geometry) {
	const ring = geometry && geometry.coordinates && geometry.coordinates[0];
	if (!Array.isArray(ring) || ring.length < 4) return null;
	const corners = ring.slice(0, 4).map((p) => [Number(p[0]), Number(p[1])]);
	return corners.every((p) => isFinite(p[0]) && isFinite(p[1])) ? corners : null;
}

export function _vexcelBilinear(corners, u, v) {
	const a = (1 - u) * (1 - v);
	const b = u * (1 - v);
	const d = u * v;
	const e = (1 - u) * v;
	return [
		a * corners[0][0] + b * corners[1][0] + d * corners[2][0] + e * corners[3][0],
		a * corners[0][1] + b * corners[1][1] + d * corners[2][1] + e * corners[3][1],
	];
}

export function _vexcelInvBilinear(corners, lng, lat) {
	let u = 0.5, v = 0.5;
	for (let i = 0; i < 15; i++) {
		const p = _vexcelBilinear(corners, u, v);
		const fx = p[0] - lng, fy = p[1] - lat;
		const du = 1e-4, dv = 1e-4;
		const pu = _vexcelBilinear(corners, u + du, v);
		const pv = _vexcelBilinear(corners, u, v + dv);
		const j00 = (pu[0] - p[0]) / du, j01 = (pv[0] - p[0]) / dv;
		const j10 = (pu[1] - p[1]) / du, j11 = (pv[1] - p[1]) / dv;
		const det = j00 * j11 - j01 * j10;
		if (!det) break;
		u -= (j11 * fx - j01 * fy) / det;
		v -= (-j10 * fx + j00 * fy) / det;
		u = Math.max(0, Math.min(1, u));
		v = Math.max(0, Math.min(1, v));
	}
	return [u, v];
}

function _pointInQuad(corners, lng, lat) {
	for (let i = 0; i < corners.length; i++) {
		const a = corners[i], b = corners[(i + 1) % corners.length];
		const dx = b[0] - a[0], dy = b[1] - a[1];
		const cross = (lng - a[0]) * dy - (lat - a[1]) * dx;
		const tolerance = 1e-10 * Math.max(1, Math.abs(dx), Math.abs(dy));
		if (Math.abs(cross) <= tolerance &&
			lng >= Math.min(a[0], b[0]) - tolerance && lng <= Math.max(a[0], b[0]) + tolerance &&
			lat >= Math.min(a[1], b[1]) - tolerance && lat <= Math.max(a[1], b[1]) + tolerance) {
			return true;
		}
	}
	let inside = false;
	for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
		const a = corners[i], b = corners[j];
		if (((a[1] > lat) !== (b[1] > lat)) &&
			lng < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]) {
			inside = !inside;
		}
	}
	return inside;
}

export function _vexcelClipPathToQuad(path, corners) {
	const segments = [];
	let current = [];
	const same = (a, b) => a && b && Math.abs(a[0] - b[0]) < 1e-10 &&
		Math.abs(a[1] - b[1]) < 1e-10;
	const flush = () => {
		if (current.length > 1) segments.push(current);
		current = [];
	};
	for (let i = 1; i < path.length; i++) {
		const a = path[i - 1], b = path[i];
		const rx = b[0] - a[0], ry = b[1] - a[1];
		const ts = [0, 1];
		for (let edge = 0; edge < corners.length; edge++) {
			const c = corners[edge], d = corners[(edge + 1) % corners.length];
			const sx = d[0] - c[0], sy = d[1] - c[1];
			const den = rx * sy - ry * sx;
			if (Math.abs(den) < 1e-14) continue;
			const qx = c[0] - a[0], qy = c[1] - a[1];
			const t = (qx * sy - qy * sx) / den;
			const u = (qx * ry - qy * rx) / den;
			if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
		}
		ts.sort((x, y) => x - y);
		for (let j = 1; j < ts.length; j++) {
			const t0 = ts[j - 1], t1 = ts[j];
			const mid = (t0 + t1) / 2;
			if (!_pointInQuad(corners, a[0] + rx * mid, a[1] + ry * mid)) {
				flush(); continue;
			}
			const p0 = [a[0] + rx * t0, a[1] + ry * t0];
			const p1 = [a[0] + rx * t1, a[1] + ry * t1];
			if (!same(current[current.length - 1], p0)) { flush(); current.push(p0); }
			current.push(p1);
		}
	}
	flush();
	return segments;
}

export function _vexcelClipPathToRect(path, width, height) {
	const segments = [];
	let current = [];
	const same = (a, b) => a && b && Math.abs(a[0] - b[0]) < 1e-7 &&
		Math.abs(a[1] - b[1]) < 1e-7;
	const flush = () => {
		if (current.length > 1) segments.push(current);
		current = [];
	};
	for (let i = 1; i < path.length; i++) {
		const a = path[i - 1], b = path[i];
		if (!a || !b || !Number.isFinite(a[0]) || !Number.isFinite(a[1]) ||
			!Number.isFinite(b[0]) || !Number.isFinite(b[1])) {
			flush(); continue;
		}
		const dx = b[0] - a[0], dy = b[1] - a[1];
		let t0 = 0, t1 = 1, visible = true;
		for (const [p, q] of [[-dx, a[0]], [dx, width - a[0]],
			[-dy, a[1]], [dy, height - a[1]]]) {
			if (Math.abs(p) < 1e-12) {
				if (q < 0) { visible = false; break; }
				continue;
			}
			const r = q / p;
			if (p < 0) t0 = Math.max(t0, r);
			else t1 = Math.min(t1, r);
			if (t0 > t1) { visible = false; break; }
		}
		if (!visible) { flush(); continue; }
		const p0 = [a[0] + dx * t0, a[1] + dy * t0];
		const p1 = [a[0] + dx * t1, a[1] + dy * t1];
		if (!same(current[current.length - 1], p0)) { flush(); current.push(p0); }
		current.push(p1);
	}
	flush();
	return segments;
}

function _vexcelPathLengthMeters(path) {
	let total = 0;
	for (let i = 1; i < path.length; i++) {
		const a = path[i - 1], b = path[i];
		const meanLat = (a[1] + b[1]) * Math.PI / 360;
		const dx = (b[0] - a[0]) * 111320 * Math.cos(meanLat);
		const dy = (b[1] - a[1]) * 110540;
		total += Math.hypot(dx, dy);
	}
	return total;
}

export function _vexcelDensifyPath(path, maxSegmentMeters) {
	if (!Array.isArray(path) || path.length < 2) return Array.isArray(path) ? path.slice() : [];
	const spacing = Math.max(1, Number(maxSegmentMeters) || 5);
	const result = [path[0].slice()];
	for (let i = 1; i < path.length; i++) {
		const a = path[i - 1], b = path[i];
		const meanLat = (a[1] + b[1]) * Math.PI / 360;
		const dx = (b[0] - a[0]) * 111320 * Math.cos(meanLat);
		const dy = (b[1] - a[1]) * 110540;
		const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / spacing));
		for (let step = 1; step <= steps; step++) {
			const t = step / steps;
			result.push([
				a[0] + (b[0] - a[0]) * t,
				a[1] + (b[1] - a[1]) * t,
			]);
		}
	}
	return result;
}

// Plane-to-plane perspective mapping (3x3, row-major, last entry 1) fitted to
// matching pixels of two photographs of the same ground. Least squares on
// normalised coordinates; null when the points cannot define one.
export function _vexcelFitHomography(src, dst) {
	const n = Math.min(src.length, dst.length);
	if (n < 4) return null;
	const norm = (points) => {
		let cx = 0, cy = 0;
		for (const p of points) { cx += p[0]; cy += p[1]; }
		cx /= points.length; cy /= points.length;
		let spread = 0;
		for (const p of points) spread += Math.hypot(p[0] - cx, p[1] - cy);
		const s = spread ? Math.SQRT2 * points.length / spread : 1;
		return { s, cx, cy, points: points.map((p) => [(p[0] - cx) * s, (p[1] - cy) * s]) };
	};
	const a = norm(src.slice(0, n)), b = norm(dst.slice(0, n));
	const ata = Array.from({ length: 8 }, () => new Array(8).fill(0));
	const atb = new Array(8).fill(0);
	const add = (row, value) => {
		for (let i = 0; i < 8; i++) {
			atb[i] += row[i] * value;
			for (let j = 0; j < 8; j++) ata[i][j] += row[i] * row[j];
		}
	};
	for (let i = 0; i < n; i++) {
		const [x, y] = a.points[i], [u, v] = b.points[i];
		add([x, y, 1, 0, 0, 0, -x * u, -y * u], u);
		add([0, 0, 0, x, y, 1, -x * v, -y * v], v);
	}
	// Gaussian elimination with partial pivoting.
	for (let col = 0; col < 8; col++) {
		let pivot = col;
		for (let row = col + 1; row < 8; row++) {
			if (Math.abs(ata[row][col]) > Math.abs(ata[pivot][col])) pivot = row;
		}
		if (Math.abs(ata[pivot][col]) < 1e-12) return null;
		[ata[col], ata[pivot]] = [ata[pivot], ata[col]];
		[atb[col], atb[pivot]] = [atb[pivot], atb[col]];
		for (let row = col + 1; row < 8; row++) {
			const f = ata[row][col] / ata[col][col];
			if (!f) continue;
			for (let k = col; k < 8; k++) ata[row][k] -= f * ata[col][k];
			atb[row] -= f * atb[col];
		}
	}
	const h = new Array(8).fill(0);
	for (let row = 7; row >= 0; row--) {
		let sum = atb[row];
		for (let k = row + 1; k < 8; k++) sum -= ata[row][k] * h[k];
		h[row] = sum / ata[row][row];
	}
	const hn = [...h, 1];
	const ts = [a.s, 0, -a.s * a.cx, 0, a.s, -a.s * a.cy, 0, 0, 1];
	const tdInv = [1 / b.s, 0, b.cx, 0, 1 / b.s, b.cy, 0, 0, 1];
	return _vexcelComposeHomography(tdInv, _vexcelComposeHomography(hn, ts));
}

function _normaliseHomography(h) {
	if (!h || !h.every(Number.isFinite) || Math.abs(h[8]) < 1e-15) return null;
	return h.map((value) => value / h[8]);
}

// a after b: the result maps a point through b first.
export function _vexcelComposeHomography(a, b) {
	if (!a || !b) return null;
	const out = new Array(9);
	for (let r = 0; r < 3; r++) {
		for (let c = 0; c < 3; c++) {
			out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
		}
	}
	return _normaliseHomography(out);
}

export function _vexcelInvertHomography(h) {
	if (!h) return null;
	const [a, b, c, d, e, f, g, i, k] = h;
	const det = a * (e * k - f * i) - b * (d * k - f * g) + c * (d * i - e * g);
	if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return null;
	return _normaliseHomography([
		(e * k - f * i) / det, (c * i - b * k) / det, (b * f - c * e) / det,
		(f * g - d * k) / det, (a * k - c * g) / det, (c * d - a * f) / det,
		(d * i - e * g) / det, (b * g - a * i) / det, (a * e - b * d) / det,
	]);
}

// Null when the point lies on or behind the mapping's horizon.
export function _vexcelApplyHomography(h, p) {
	if (!h || !p) return null;
	const w = h[6] * p[0] + h[7] * p[1] + h[8];
	if (!(w > 1e-9)) return null;
	return [(h[0] * p[0] + h[1] * p[1] + h[2]) / w, (h[3] * p[0] + h[4] * p[1] + h[5]) / w];
}

// Area scale of the mapping at a point (output pixels per input pixel, squared).
function _homographyAreaScale(h, p) {
	const o = _vexcelApplyHomography(h, p);
	const x = _vexcelApplyHomography(h, [p[0] + 1, p[1]]);
	const y = _vexcelApplyHomography(h, [p[0], p[1] + 1]);
	if (!o || !x || !y) return 0;
	return Math.abs((x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0]));
}

function _homographyCss(h) {
	return `matrix3d(${h[0]},${h[3]},0,${h[6]},${h[1]},${h[4]},0,${h[7]},0,0,1,0,${h[2]},${h[5]},0,${h[8]})`;
}

const NEIGHBOUR_LIMIT = 4;
const NEIGHBOUR_LOOKUP_LIMIT = 10;
// Photo pixels of fit error accepted between two photographs of the same ground.
const NEIGHBOUR_FIT_LIMIT = 0.004;
const RELAX_MS = 450;

export function createVexcelObliqueLayer(options) {
	options = options || {};
	const PerspectiveLayer = L.Layer.extend({
		initialize() {
			this._frame = null;
			this._tiles = new Map();
			this._queue = [];
			this._inflight = 0;
			this._generation = 0;
			this._nativeScale = 0;
			this._baseZoom = 0;
			this._centerPixel = null;
			this._centerPixelKey = "";
			this._centerLatLng = null;
			this._centerRequestKey = "";
			this._centerHandle = null;
			this._panHandle = null;
			// True while the user is moving the photograph itself. The photo then
			// stays where they put it and the map centre is corrected to match.
			this._gesture = false;
			this._inputAt = 0;
			this._correcting = false;
			this._fitFrame = false;
			this._zoomOutStopped = false;
			this._panRequestId = 0;
			this._routeHandle = null;
			this._routeGeneration = 0;
			this._routeKey = "";
			this._photoPixels = new Map();
			this._routeTimer = null;
			this._routeRetryTimer = null;
			this._routeRetryCount = 0;
			this._routeExact = false;
			this._routeError = false;
			this._routeProgressive = false;
			this._routeProgressFrame = null;
			this._routeSources = [];
			this._routeMarkers = [];
			this._interactionQueue = [];
			this._interactionHandle = null;
			this._drag = null;
			this._routeTouch = null;
			this._suppressRouteTouchClick = null;
			this._transitionContainer = null;
			this._transitionRouteSvg = null;
			this._transitionView = null;
			// Adjacent photographs of the same direction, date and band, keyed by
			// image name. Each is drawn behind the current photo through a
			// perspective mapping fitted to camera control points.
			this._neighbours = new Map();
			this._lookups = new Map();
			this._lookupHandle = null;
			this._neighbourRouteHandle = null;
			this._currentRoot = null;
			this._relax = null;
			this._relaxFrame = null;
			this._moveUpdateAt = 0;
		},

		onAdd(map) {
			if (!map.getPane(WARP_PANE)) {
				const pane = map.createPane(WARP_PANE);
				pane.style.zIndex = "220";
				pane.style.pointerEvents = "none";
			}
			if (!map.getPane("dwVexcelRoutePane")) {
				const pane = map.createPane("dwVexcelRoutePane");
				pane.style.zIndex = "420";
				pane.style.pointerEvents = "none";
			}
			this._container = L.DomUtil.create(
				"div", "leaflet-layer leaflet-zoom-animated dw-vex-warp",
				map.getPane(WARP_PANE));
			this._container.style.cssText =
				"position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none";
			this._currentRoot = this._createPhotoRoot();
			this._routeSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
			this._routeSvg.classList.add("dw-vex-route", "leaflet-zoom-animated");
			this._routeSvg.style.cssText =
				"position:absolute;left:0;top:0;overflow:visible;transform-origin:0 0;pointer-events:none";
			map.getPane("dwVexcelRoutePane").appendChild(this._routeSvg);
			this._onRouteSvgPointerDown = (event) => this._routePointerDown(event);
			this._onRouteSvgPointerMove = (event) => this._routePointerMove(event);
			this._onRouteSvgPointerUp = (event) => this._routePointerUp(event);
			this._onRouteSvgPointerCancel = (event) => this._routePointerCancel(event);
			// Leaflet starts panning on touchstart, independent of pointerdown.
			this._onRouteTouchStart = (event) => {
				if (this._drag && event.touches.length === 1) event.stopPropagation();
			};
			this._onRouteSvgClick = (event) => this._routeClick(event);
			this._onRouteSvgDblClick = (event) => this._routeMarkerEvent(event, "dblclick");
			this._onRouteSvgContextMenu = (event) => this._routeMarkerEvent(event, "contextmenu");
			this._routeSvg.addEventListener("pointerdown", this._onRouteSvgPointerDown);
			this._routeSvg.addEventListener("pointermove", this._onRouteSvgPointerMove);
			this._routeSvg.addEventListener("pointerup", this._onRouteSvgPointerUp);
			this._routeSvg.addEventListener("pointercancel", this._onRouteSvgPointerCancel);
			this._routeSvg.addEventListener("lostpointercapture", this._onRouteSvgPointerCancel);
			this._routeSvg.addEventListener("touchstart", this._onRouteTouchStart);
			this._routeSvg.addEventListener("click", this._onRouteSvgClick);
			this._routeSvg.addEventListener("dblclick", this._onRouteSvgDblClick);
			this._routeSvg.addEventListener("contextmenu", this._onRouteSvgContextMenu);
			this._onMapClickCapture = (event) => this._projectMapEvent(event, "click");
			this._onMapContextCapture = (event) => this._projectMapEvent(event, "contextmenu");
			map.getContainer().addEventListener("click", this._onMapClickCapture, true);
			map.getContainer().addEventListener("contextmenu", this._onMapContextCapture, true);
			this._onUserInput = (event) => {
				if (event.type === "touchmove" && event.touches.length < 2) return;
				this._inputAt = Date.now();
				if (event.type === "wheel" && event.deltaY > 0 && this._map &&
					this._map.getZoom() <= this._map.getMinZoom()) {
					this._zoomOutStopped = true;
					this._notify();
				}
			};
			for (const type of ["wheel", "dblclick", "touchmove", "keydown"]) {
				map.getContainer().addEventListener(type, this._onUserInput, { capture: true, passive: true });
			}
			this._previousMinZoom = map.options.minZoom;
			map.getContainer().classList.add("dw-vex-perspective-active");
			this._hiddenReferencePanes = [];
			for (const name of ["dwRoadsPane", "dwLabelsPane"]) {
				const pane = map.getPane(name);
				if (!pane) continue;
				this._hiddenReferencePanes.push([pane, pane.style.opacity]);
				pane.style.opacity = "0";
			}
			const overlayPane = map.getPane("overlayPane");
			if (overlayPane && (options.getRouteModel || options.getRoutePaths)) {
				this._routeObserver = new MutationObserver((records) => {
					if (records.some((record) => this._isRouteMutation(record))) this._scheduleRoute();
				});
				this._routeObserver.observe(overlayPane, {
					subtree: true, childList: true, attributes: true,
					attributeFilter: ["d"],
				});
			}
			this._onPlannerLayerChange = (event) => {
				if (this._isPlannerLayer(event && event.layer)) this._scheduleRoute();
			};
			map.on("layeradd layerremove", this._onPlannerLayerChange);
			this._limitZoom();
			this._update();
			this._requestRoute();
		},

		onRemove() {
			this._generation++;
			this._cancelInteractionRequests();
			this._cancelProjectionRequests();
			this._clearNeighbours();
			this._clearTiles();
			this._clearFrameTransition();
			if (this._routeSvg) this._routeSvg.replaceChildren();
			clearTimeout(this._moveTimer);
			this._moveTimer = null;
			clearTimeout(this._routeTimer);
			clearTimeout(this._routeRetryTimer);
			this._cancelProgressiveRouteDraw();
			if (this._routeObserver) { this._routeObserver.disconnect(); this._routeObserver = null; }
			if (this._map && this._onPlannerLayerChange) {
				this._map.off("layeradd layerremove", this._onPlannerLayerChange);
			}
			if (this._map && this._onUserInput) {
				for (const type of ["wheel", "dblclick", "touchmove", "keydown"]) {
					this._map.getContainer().removeEventListener(type, this._onUserInput, true);
				}
			}
			this._gesture = false;
			if (this._map) this._map.setMinZoom(this._previousMinZoom);
			if (this._map && this._onMapClickCapture) {
				this._map.getContainer().removeEventListener("click", this._onMapClickCapture, true);
				this._map.getContainer().removeEventListener("contextmenu", this._onMapContextCapture, true);
			}
			if (this._routeSvg) {
				this._routeSvg.removeEventListener("pointerdown", this._onRouteSvgPointerDown);
				this._routeSvg.removeEventListener("pointermove", this._onRouteSvgPointerMove);
				this._routeSvg.removeEventListener("pointerup", this._onRouteSvgPointerUp);
				this._routeSvg.removeEventListener("pointercancel", this._onRouteSvgPointerCancel);
				this._routeSvg.removeEventListener("lostpointercapture", this._onRouteSvgPointerCancel);
				this._routeSvg.removeEventListener("touchstart", this._onRouteTouchStart);
				this._routeSvg.removeEventListener("click", this._onRouteSvgClick);
				this._routeSvg.removeEventListener("dblclick", this._onRouteSvgDblClick);
				this._routeSvg.removeEventListener("contextmenu", this._onRouteSvgContextMenu);
			}
			if (this._container && this._container.parentNode) {
				this._container.parentNode.removeChild(this._container);
			}
			if (this._routeSvg && this._routeSvg.parentNode) {
				this._routeSvg.parentNode.removeChild(this._routeSvg);
			}
			if (this._map) this._map.getContainer().classList.remove("dw-vex-perspective-active");
			for (const [pane, opacity] of this._hiddenReferencePanes || []) pane.style.opacity = opacity;
			this._hiddenReferencePanes = [];
			this._container = null;
			this._currentRoot = null;
			this._routeSvg = null;
			this._drag = null;
		},

		getEvents() {
			return {
				movestart: this._onMapMoveStart,
				move: this._onMapMove,
				moveend: this._onMapMoveEnd,
				dragstart: this._beginGesture,
				zoomstart: this._onMapMoveStart,
				zoomanim: this._onMapZoomAnim,
				zoom: this._onMapZoom,
				zoomend: this._onMapZoomEnd,
				viewreset: this._update,
				resize: this._onMapResize,
			};
		},

		_isPlannerLayer(layer) {
			if (!layer) return false;
			if (typeof layer.getLatLngs === "function") {
				const className = String(layer.options && layer.options.className || "");
				return /(?:^|\s)route-polyline(?:\s|$)/.test(className);
			}
			if (typeof layer.getLatLng === "function") {
				const className = String(layer.options && layer.options.icon &&
					layer.options.icon.options && layer.options.icon.options.className || "");
				return /(?:^|\s)circle(?:\s|$)/.test(className);
			}
			return false;
		},

		_isRouteMutation(record) {
			const hasRoute = (node) => !!(node && node.nodeType === 1 &&
				(node.matches && node.matches(".route-polyline") ||
					node.querySelector && node.querySelector(".route-polyline")));
			if (record.type === "attributes") return hasRoute(record.target);
			return [...record.addedNodes, ...record.removedNodes].some(hasRoute);
		},

		_scheduleRoute() {
			if (!this._map || !this._frame) return;
			// Leaflet rewrites every route path when the map moves or zooms. Only a
			// real edit needs projecting again; otherwise the drawn line stays put.
			if (!this._routeError && this._routeKey === this._currentRouteKey()) return;
			this._routeProgress = 0;
			this._routeGeneration++;
			if (this._routeHandle && typeof this._routeHandle.abort === "function") {
				this._routeHandle.abort();
			}
			this._routeHandle = null;
			this._pendingRouteDraw = null;
			this._routeExact = false;
			this._routeError = false;
			this._routeProgressive = false;
			this._routeRetryCount = 0;
			clearTimeout(this._routeRetryTimer);
			this._cancelProgressiveRouteDraw();
			for (const hit of this._routeSvg.querySelectorAll(".dw-vex-route-hit")) {
				hit.classList.remove("dw-vex-route-hit");
			}
			for (const handle of this._routeSvg.querySelectorAll(".dw-vex-route-handle")) {
				handle.classList.add("dw-vex-route-handle--stale");
			}
			this._notify();
			clearTimeout(this._routeTimer);
			clearTimeout(this._routeRetryTimer);
			this._routeTimer = setTimeout(() => this._requestRoute(), 100);
		},

		_readRouteModel() {
			return options.getRouteModel ? options.getRouteModel() : {
				paths: options.getRoutePaths().map((points) => ({ points })), markers: [],
			};
		},

		_currentRouteKey(model = this._readRouteModel()) {
			const id = (layer) => layer ? L.Util.stamp(layer) : 0;
			const style = ({ color, weight, opacity, dashArray } = {}) => [color, weight, opacity, dashArray];
			return JSON.stringify([
				(model && model.paths || []).map((path) =>
					[id(path.polyline), style(path.polyline && path.polyline.options), path.points]),
				(model && model.markers || []).map((entry) => [id(entry.marker), entry.type, entry.point]),
			]);
		},

		setFrame(frame) {
			if (!frame || !frame.name || !frame.tileBase || !frame.corners ||
				frame.corners.length !== 4) return false;
			if (this._frame && this._frame.name === frame.name &&
				this._frame.tileBase === frame.tileBase) return true;
			this._beginFrameTransition();
			this._generation++;
			this._cancelInteractionRequests();
			clearTimeout(this._routeTimer);
			clearTimeout(this._routeRetryTimer);
			this._cancelProgressiveRouteDraw();
			this._cancelProjectionRequests();
			this._clearNeighbours();
			this._clearTiles();
			if (this._routeSvg) this._routeSvg.replaceChildren();
			this._frame = Object.assign({}, frame, {
				w: Number(frame.w) || 10560,
				h: Number(frame.h) || 14144,
			});
			if (!frame.preserveScale) this._nativeScale = 0;
			this._gesture = false;
			this._fitFrame = true;
			this._zoomOutStopped = false;
			this._centerPixel = null;
			this._centerPixelKey = "";
			this._centerLatLng = null;
			this._centerRequestKey = "";
			this._routeExact = false;
			this._routeError = false;
			this._routeProgressive = false;
			this._routeRetryCount = 0;
			if (this._map) {
				this._limitZoom();
				this._update();
				this._requestRoute();
			}
			return true;
		},

		clearFrame() {
			this._generation++;
			this._clearFrameTransition();
			this._cancelInteractionRequests();
			clearTimeout(this._routeTimer);
			clearTimeout(this._routeRetryTimer);
			this._cancelProgressiveRouteDraw();
			this._frame = null;
			this._nativeScale = 0;
			this._gesture = false;
			this._centerPixel = null;
			this._centerPixelKey = "";
			this._centerLatLng = null;
			this._centerRequestKey = "";
			this._cancelProjectionRequests();
			this._clearNeighbours();
			this._clearTiles();
			if (this._routeSvg) this._routeSvg.replaceChildren();
			this._routeSources = [];
			this._routeMarkers = [];
			this._routeRetryCount = 0;
			this._routeProgressive = false;
		},

		getFrame() { return this._frame; },
		_cancelProgressiveRouteDraw() {
			if (this._routeProgressFrame != null) {
				L.Util.cancelAnimFrame(this._routeProgressFrame);
				this._routeProgressFrame = null;
			}
		},
		_beginFrameTransition() {
			this._clearFrameTransition();
			if (this._container && this.getLoadedTileCount() > 0 && this._container.parentNode) {
				this._transitionContainer = this._container.cloneNode(true);
				this._transitionContainer.classList.add("dw-vex-frame-transition");
				this._container.parentNode.insertBefore(this._transitionContainer, this._container);
			}
			if (this._routeSvg && this._routeSvg.children.length && this._routeSvg.parentNode) {
				this._transitionRouteSvg = this._routeSvg.cloneNode(true);
				this._transitionRouteSvg.classList.remove("dw-vex-route--exact");
				this._transitionRouteSvg.classList.add("dw-vex-route-transition");
				for (const node of this._transitionRouteSvg.querySelectorAll(
					".dw-vex-route-hit,.dw-vex-route-handle")) node.remove();
				this._routeSvg.parentNode.insertBefore(this._transitionRouteSvg, this._routeSvg);
			}
			if (this._map && this._centerPixel) {
				this._transitionView = { pixel: this._centerPixel, latlng: this._centerLatLng,
					nativeScale: this._nativeScale, baseZoom: this._baseZoom };
			}
		},
		_clearFrameTransition(imageryOnly) {
			if (this._transitionContainer) {
				this._transitionContainer.remove();
				this._transitionContainer = null;
			}
			if (!imageryOnly && this._transitionRouteSvg) {
				this._transitionRouteSvg.remove();
				this._transitionRouteSvg = null;
			}
			if (!this._transitionContainer && !this._transitionRouteSvg) this._transitionView = null;
		},
		_estimatedCenterPixel(at) {
			if (!this._map || !this._frame) return null;
			const center = at || this._map.getCenter();
			if (this._centerPixelKey === latLngKey(center) && this._centerPixel) return this._centerPixel;
			if (!this._centerPixel || !this._centerLatLng) return this._fallbackPixel(center);
			return this._movedPixel(this._centerPixel, this._centerLatLng, center, this._scale());
		},

		// Moving the map by N screen pixels moves the photograph by N screen pixels.
		_movedPixel(pixel, from, to, scale) {
			const zoom = this._map.getZoom();
			const moved = this._map.project(to, zoom).subtract(this._map.project(from, zoom));
			return [pixel[0] + moved.x / scale, pixel[1] + moved.y / scale];
		},

		// Nearest centre that keeps the screen filled by the photograph.
		_coveredPixel(pixel, scale) {
			const size = this._map.getSize();
			return [[size.x, this._frame.w], [size.y, this._frame.h]].map(([view, photo], axis) => {
				const half = view / (2 * scale);
				return half * 2 >= photo ? photo / 2 : Math.max(half, Math.min(photo - half, pixel[axis]));
			});
		},

		// Share of the screen's width or height, whichever is worse, with no photograph.
		getViewGap() {
			const pixel = this._estimatedCenterPixel();
			if (!pixel) return 0;
			const scale = this._scale(), size = this._map.getSize();
			if (this._viewCovered(pixel, scale)) return 0;
			const covered = this._coveredPixel(pixel, scale);
			return Math.max(Math.abs(covered[0] - pixel[0]) * scale / size.x,
				Math.abs(covered[1] - pixel[1]) * scale / size.y);
		},

		// Slide the photograph until it fills the screen again.
		fitView() {
			if (!this._map || !this._frame || this._isMoving()) return;
			const pixel = this._estimatedCenterPixel(), scale = this._scale();
			if (this._viewCovered(pixel, scale)) return;
			const covered = this._coveredPixel(pixel, scale);
			const offset = L.point((covered[0] - pixel[0]) * scale, (covered[1] - pixel[1]) * scale);
			if (Math.abs(offset.x) < 1 && Math.abs(offset.y) < 1) return;
			this._beginGesture();
			this._map.panBy(offset, { animate: true });
		},

		_isMoving() {
			const { dragging, _animatingZoom: zooming, _panAnim: pan } = this._map;
			return !!(zooming || pan && pan._inProgress || dragging && dragging.moving && dragging.moving());
		},
		getLoadedTileCount() {
			let count = 0;
			for (const tile of this._tiles.values()) if (tile.loaded) count++;
			return count;
		},
		refresh() { if (this._map) { this._update(); this._requestRoute(); } },

		_ensureScale() {
			if (this._nativeScale || !this._map || !this._frame) return;
			const size = this._map.getSize();
			this._nativeScale = Math.max(size.x / this._frame.w, size.y / this._frame.h);
			this._baseZoom = this._map.getZoom();
		},

		_scale(zoom = this._map.getZoom()) {
			this._ensureScale();
			return this._nativeScale * (2 ** (zoom - this._baseZoom));
		},

		// Zooming out past the whole photograph would only add empty space.
		_limitZoom(keepZoom) {
			if (!this._map || !this._frame) return;
			this._ensureScale();
			const size = this._map.getSize();
			const cover = Math.max(size.x / this._frame.w, size.y / this._frame.h);
			// After moving into the next photo its scale differs by a few per
			// cent; that must not cost a whole zoom level.
			let zoom = Math.ceil(this._baseZoom + Math.log2(cover / this._nativeScale) -
				(keepZoom || this._neighbours.size ? 0.07 : 1e-6));
			// Moving into the next photo must never zoom the map by itself.
			if (keepZoom) zoom = Math.min(zoom, this._map.getZoom());
			this._map.setMinZoom(Math.min(Math.max(zoom, this._previousMinZoom || 0), this._map.getMaxZoom()));
		},

		_onMapResize() {
			this._limitZoom();
			this._update();
		},

		_cancelPan() {
			this._panRequestId++;
			if (this._panHandle && typeof this._panHandle.abort === "function") this._panHandle.abort();
			this._panHandle = null;
		},

		_beginGesture() {
			this._cancelPan();
			if (!this._map || !this._frame) return;
			if (!this._centerPixel) {
				const center = this._map.getCenter();
				this._centerPixel = this._fallbackPixel(center);
				this._centerLatLng = L.latLng(center);
			}
			// A late exact centre would move the photograph under the user's finger.
			if (this._centerHandle && typeof this._centerHandle.abort === "function") this._centerHandle.abort();
			this._centerHandle = null;
			this._centerRequestKey = "";
			this._gesture = true;
		},

		_onMapMoveStart() {
			if (this._correcting) return;
			if (Date.now() - this._inputAt < INPUT_WINDOW_MS) this._beginGesture();
			else this._cancelPan();
		},

		// Keep the photograph filling the screen through a zoom.
		_coverZoom(center, zoom) {
			if (!this._frame || !this._centerPixel) return;
			const pixel = this._estimatedCenterPixel(center);
			if (!this._gesture && Math.hypot(pixel[0] - this._centerPixel[0],
				pixel[1] - this._centerPixel[1]) * this._scale() > 1) return;
			// Adjacent photographs fill the screen beyond this one's edge.
			if (this._viewCovered(pixel, this._scale(zoom))) return;
			const covered = this._coveredPixel(pixel, this._scale(zoom));
			if (Math.hypot(covered[0] - pixel[0], covered[1] - pixel[1]) < 1e-6) return;
			this._beginGesture();
			this._centerPixel = covered;
			this._centerLatLng = L.latLng(center);
			this._centerPixelKey = "";
		},

		_onMapZoomAnim(event) {
			this._coverZoom(event.center, event.zoom);
			this._layout(event.center, event.zoom);
		},

		_onMapZoom() {
			this._coverZoom(this._map.getCenter(), this._map.getZoom());
			this._layout();
		},

		_onMapZoomEnd() {
			this._zoomOutStopped = this._map.getZoom() <= this._map.getMinZoom();
			this._update();
		},

		_onMapMoveEnd() {
			if (this._correcting) return;
			if (this._gesture && !this._isMoving()) {
				this._promoteNeighbour();
				this._settleGesture();
			} else this._update();
		},

		// While the map moves, keep fetching tiles of this photo and the
		// adjacent ones so a pan runs on into the next photograph.
		_onMapMove() {
			if (this._correcting || !this._map || !this._frame || this._map._animatingZoom) return;
			const wait = 120 - (Date.now() - this._moveUpdateAt);
			if (wait > 0) {
				// Always catch up with where the move stopped.
				if (!this._moveTimer) {
					this._moveTimer = setTimeout(() => { this._moveTimer = null; this._onMapMove(); }, wait);
				}
				return;
			}
			this._moveUpdateAt = Date.now();
			this._update(true);
		},

		// The photograph stays still; the map centre moves to the ground it shows.
		_settleGesture() {
			this._gesture = false;
			if (!this._map || !this._frame) return;
			const center = this._map.getCenter();
			const target = this._estimatedCenterPixel(center);
			if (this._centerPixelKey === latLngKey(center) || !options.transformPoints) {
				this._update();
				return;
			}
			if (target[0] < 0 || target[1] < 0 || target[0] > this._frame.w || target[1] > this._frame.h) {
				this._centerPixelKey = "";
				this._update();
				return;
			}
			const hold = () => {
				const at = this._map.getCenter();
				this._centerPixel = target;
				this._centerLatLng = L.latLng(at);
				this._centerPixelKey = latLngKey(at);
				this._update();
			};
			this._cancelPan();
			hold();
			const generation = this._generation, frame = this._frame;
			const requestId = this._panRequestId, zoom = this._map.getZoom();
			let handle = null;
			handle = options.transformPoints(frame, [target], "pixel-2-world", (points) => {
				if (generation !== this._generation || frame !== this._frame ||
					requestId !== this._panRequestId || !this._map || this._map.getZoom() !== zoom ||
					this._isMoving()) return;
				const point = points && points[0];
				if (point && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
					this._correcting = true;
					try { this._map.setView(L.latLng(point[1], point[0]), zoom, { animate: false }); }
					finally { this._correcting = false; }
					hold();
				} else {
					this._centerPixelKey = "";
					this._update();
				}
				if (this._panHandle === handle) this._panHandle = null;
			});
			this._panHandle = handle && !handle.completed ? handle : null;
		},

		_fallbackPixel(latlng) {
			const uv = _vexcelInvBilinear(
				this._frame.corners, Number(latlng.lng), Number(latlng.lat));
			return [uv[0] * this._frame.w, uv[1] * this._frame.h];
		},

		// Place the photograph for a map view. During an animated zoom the view is
		// the one being zoomed to, and Leaflet's CSS transition moves it there.
		_layout(center, zoom) {
			if (!this._map || !this._frame || !this._container || !this._routeSvg) return null;
			const size = this._map.getSize();
			const layerCenter = this._map.containerPointToLayerPoint([size.x / 2, size.y / 2]);
			const place = (pixel, scale, nodes, warp) => {
				const left = layerCenter.x - pixel[0] * scale;
				const top = layerCenter.y - pixel[1] * scale;
				const base = `translate3d(${left}px,${top}px,0) scale(${scale})`;
				for (const node of nodes) {
					if (node) node.style.transform = warp ? base + " " + _homographyCss(warp) : base;
				}
				return { scale, left, top, base };
			};
			const old = this._transitionView;
			if (old) {
				const scaleAt = (z) => old.nativeScale * (2 ** (z - old.baseZoom));
				const pixel = this._movedPixel(old.pixel, old.latlng, center || this._map.getCenter(),
					scaleAt(this._map.getZoom()));
				place(pixel, scaleAt(zoom ?? this._map.getZoom()),
					[this._transitionContainer, this._transitionRouteSvg]);
			}
			const pixel = this._estimatedCenterPixel(center);
			if (!pixel) return null;
			const scale = this._scale(zoom);
			const warp = this._relaxWarp();
			const layout = place(pixel, scale, [this._container, this._routeSvg], warp);
			layout.warp = warp;
			for (const neighbour of this._neighbours.values()) {
				if (!neighbour.routeSvg || !neighbour.toCurrent) continue;
				const toScreen = warp ? _vexcelComposeHomography(warp, neighbour.toCurrent) : neighbour.toCurrent;
				neighbour.routeSvg.style.transform = layout.base + " " + _homographyCss(toScreen);
				if (center) continue;
				const at = _vexcelApplyHomography(neighbour.fromCurrent, pixel) ||
					[neighbour.frame.w / 2, neighbour.frame.h / 2];
				const local = Math.sqrt(_homographyAreaScale(neighbour.toCurrent, at)) || 1;
				neighbour.routeSvg.style.setProperty("--dw-vex-px", String(1 / (scale * local)));
			}
			if (center) return layout;
			this._lastLayout = layout;
			this._sizePhotoRoot(this._currentRoot, this._frame);
			this._routeSvg.style.setProperty("--dw-vex-px", String(1 / scale));
			this._routeSvg.setAttribute("width", String(this._frame.w));
			this._routeSvg.setAttribute("height", String(this._frame.h));
			this._routeSvg.setAttribute("viewBox", `0 0 ${this._frame.w} ${this._frame.h}`);
			for (const handle of this._routeSvg.querySelectorAll(".dw-vex-route-handle")) {
				handle.setAttribute("r", String(7 / scale));
			}
			return layout;
		},

		_eventPixel(event, unbounded) {
			if (!this._routeSvg || !this._frame) return null;
			let point;
			const layout = this._lastLayout;
			if (layout && layout.warp && this._map) {
				// A settling photo is drawn through a perspective warp, which
				// getScreenCTM cannot describe.
				const rect = this._map.getContainer().getBoundingClientRect();
				const at = this._map.containerPointToLayerPoint(
					L.point(event.clientX - rect.left, event.clientY - rect.top));
				const p = _vexcelApplyHomography(_vexcelInvertHomography(layout.warp),
					[(at.x - layout.left) / layout.scale, (at.y - layout.top) / layout.scale]);
				if (!p) return null;
				point = { x: p[0], y: p[1] };
			} else {
				const matrix = this._routeSvg.getScreenCTM();
				if (!matrix) return null;
				try {
					point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
				} catch (_) { return null; }
			}
			if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
			if (!unbounded && (point.x < 0 || point.y < 0 ||
				point.x > this._frame.w || point.y > this._frame.h)) {
				return null;
			}
			return [point.x, point.y];
		},

		// The adjacent photograph, and its pixel, under a point beyond this photo.
		_neighbourAt(pixel) {
			if (!pixel) return null;
			for (const neighbour of this._neighbours.values()) {
				if (neighbour.state !== "ready") continue;
				const p = _vexcelApplyHomography(neighbour.fromCurrent, pixel);
				if (p && p[0] >= 0 && p[1] >= 0 && p[0] <= neighbour.frame.w && p[1] <= neighbour.frame.h) {
					return { frame: neighbour.frame, pixel: p };
				}
			}
			return null;
		},

		_photoAt(pixel) {
			if (!pixel || !this._frame) return null;
			if (pixel[0] >= 0 && pixel[1] >= 0 && pixel[0] <= this._frame.w && pixel[1] <= this._frame.h) {
				return { frame: this._frame, pixel };
			}
			return this._neighbourAt(pixel);
		},

		_frameIsLive(frame) {
			if (frame === this._frame) return true;
			for (const neighbour of this._neighbours.values()) {
				if (neighbour.frame === frame && neighbour.state === "ready") return true;
			}
			return false;
		},

		_projectPixel(pixel, callback, isCurrent, onError, frame) {
			if (!pixel || !this._frame || !options.transformPoints) return;
			this._interactionQueue.push({
				pixel: pixel.slice(), callback, isCurrent, onError,
				generation: this._generation, frame: frame || this._frame,
			});
			this._pumpPixelProjection();
		},

		_queueInteractionAction(callback, isCurrent) {
			this._interactionQueue.push({
				action: callback, isCurrent,
				generation: this._generation, frame: this._frame,
			});
			this._pumpPixelProjection();
		},

		_pumpPixelProjection() {
			if (this._interactionHandle || !this._interactionQueue.length) return;
			const request = this._interactionQueue.shift();
			if (request.generation !== this._generation || !this._frameIsLive(request.frame)) {
				// A neighbour may disappear during a drag. Restore the handle
				// only if its route still belongs to this view.
				if (request.generation === this._generation && request.onError &&
					(!request.isCurrent || request.isCurrent())) request.onError();
				this._pumpPixelProjection();
				return;
			}
			if (request.action) {
				if (!request.isCurrent || request.isCurrent()) request.action();
				this._pumpPixelProjection();
				return;
			}
			let handle = null, settled = false;
			const pending = { abort() { if (handle && typeof handle.abort === "function") handle.abort(); } };
			this._interactionHandle = pending;
			const finish = (points) => {
				settled = true;
				if (this._interactionHandle === handle || this._interactionHandle === pending) {
					this._interactionHandle = null;
				}
				const active = request.generation === this._generation &&
					(!request.isCurrent || request.isCurrent());
				if (active) {
					const exact = this._frameIsLive(request.frame) && points && points[0];
					if (exact && Number.isFinite(exact[0]) && Number.isFinite(exact[1])) {
						request.callback(exact);
					} else if (request.onError) request.onError();
				}
				if (handle !== null) this._pumpPixelProjection();
			};
			handle = options.transformPoints(request.frame, [request.pixel], "pixel-2-world", finish);
			if (settled || handle && handle.completed) {
				this._interactionHandle = null;
				this._pumpPixelProjection();
			} else {
				this._interactionHandle = handle || pending;
			}
		},

		_projectMapEvent(event, type) {
			const suppressed = type === "click" && this._suppressRouteTouchClick;
			if (suppressed && Date.now() <= suppressed.until &&
				Math.hypot(event.clientX - suppressed.x, event.clientY - suppressed.y) <= 12) {
				this._suppressRouteTouchClick = null;
				event.preventDefault();
				event.stopImmediatePropagation();
				return;
			}
			if (suppressed && Date.now() > suppressed.until) this._suppressRouteTouchClick = null;
			if (!this._map || !this._frame || event.defaultPrevented ||
				this._map.dragging && this._map.dragging.moved && this._map.dragging.moved()) return;
			const target = event.target;
			if (target && target.closest && target.closest(
				".leaflet-control,.leaflet-popup,.dw-vex-ctl,.leaflet-interactive,.leaflet-marker-icon," +
				".leaflet-tooltip,.dw-vex-route-hit,.dw-vex-route-handle")) return;
			const photo = this._photoAt(this._eventPixel(event, true));
			// Even a gap must consume the event: otherwise Leaflet edits the
			// hidden flat map at a different ground position.
			event.preventDefault();
			event.stopImmediatePropagation();
			if (!photo) return;
			const { pixel, frame } = photo;
			const containerRect = this._map.getContainer().getBoundingClientRect();
			const containerPoint = L.point(event.clientX - containerRect.left,
				event.clientY - containerRect.top);
			this._projectPixel(pixel, ([lng, lat]) => {
				const latlng = L.latLng(lat, lng);
				const data = {
					latlng,
					containerPoint,
					layerPoint: this._map.containerPointToLayerPoint(containerPoint),
					originalEvent: event,
				};
				if (type === "click") this._map.fire("preclick", data);
				this._map.fire(type, data);
			}, null, null, frame);
		},

		_routeClick(event) {
			const handle = event.target && event.target.closest &&
				event.target.closest(".dw-vex-route-handle");
			if (handle) {
				event.preventDefault();
				event.stopPropagation();
				if (Date.now() < (this._suppressMarkerClickUntil || 0)) return;
				const markerEntry = this._routeMarkers[Number(handle.dataset.markerIndex)];
				if (markerEntry && markerEntry.marker && typeof markerEntry.marker.fire === "function") {
					const marker = markerEntry.marker;
					this._queueInteractionAction(() => {
						this._map.fire("preclick", { latlng: marker.getLatLng(), originalEvent: event });
						marker.fire("click", { latlng: marker.getLatLng(), originalEvent: event });
						this._anchorPopup(event);
					}, () => this._map && this._map.hasLayer(marker) &&
						this._routeMarkers.some((entry) => entry.marker === marker));
				}
				return;
			}
			const hit = event.target && event.target.closest && event.target.closest(".dw-vex-route-hit");
			if (!hit) return;
			event.preventDefault();
			event.stopPropagation();
			this._activateRouteHit(hit, event);
		},

		_activateRouteHit(hit, event) {
			const source = this._routeSources[Number(hit.dataset.sourceIndex)];
			const pixel = this._eventPixel(event);
			if (!source || !source.polyline || !pixel) return;
			this._projectPixel(pixel, ([lng, lat]) => {
				const latlng = L.latLng(lat, lng);
				const containerRect = this._map.getContainer().getBoundingClientRect();
				const containerPoint = L.point(event.clientX - containerRect.left,
					event.clientY - containerRect.top);
				const data = {
					latlng,
					containerPoint,
					layerPoint: this._map.containerPointToLayerPoint(containerPoint),
					originalEvent: event,
				};
				this._map.fire("preclick", data);
				source.polyline.fire("click", data);
			}, () => this._map && this._map.hasLayer(source.polyline) &&
				this._routeSources.some((entry) => entry.polyline === source.polyline));
		},

		_routeMarkerEvent(event, type) {
			const handle = event.target && event.target.closest &&
				event.target.closest(".dw-vex-route-handle");
			if (!handle) return;
			event.preventDefault();
			event.stopPropagation();
			const markerEntry = this._routeMarkers[Number(handle.dataset.markerIndex)];
			if (!markerEntry || !markerEntry.marker || typeof markerEntry.marker.fire !== "function") return;
			const marker = markerEntry.marker;
			this._queueInteractionAction(() => {
				marker.fire(type, { latlng: marker.getLatLng(), originalEvent: event });
				this._anchorPopup(event);
			}, () => this._map && this._map.hasLayer(marker) &&
				this._routeMarkers.some((entry) => entry.marker === marker));
		},

		_anchorPopup(event) {
			const popup = this._map && this._map._popup;
			if (!popup || !popup._container) return;
			const rect = this._map.getContainer().getBoundingClientRect();
			const point = this._map.containerPointToLayerPoint(
				L.point(event.clientX - rect.left, event.clientY - rect.top));
			L.DomUtil.setPosition(popup._container, point);
		},

		_routePointerDown(event) {
			const hit = event.target && event.target.closest &&
				event.target.closest(".dw-vex-route-hit");
			if (event.pointerType === "touch" && hit && event.isPrimary !== false) {
				this._routeTouch = {
					pointerId: event.pointerId, hit,
					startX: event.clientX, startY: event.clientY, moved: false,
				};
				return;
			}
			if (event.pointerType === "touch" && this._routeTouch) this._routeTouch = null;
			const handle = event.target && event.target.closest &&
				event.target.closest(".dw-vex-route-handle");
			if (!handle || event.button !== 0 || this._drag ||
				handle.classList.contains("dw-vex-route-handle--stale")) return;
			const markerIndex = Number(handle.dataset.markerIndex);
			const markerEntry = this._routeMarkers[markerIndex];
			if (!markerEntry || !markerEntry.marker) return;
			if (markerEntry.marker.dragging && typeof markerEntry.marker.dragging.enabled === "function" &&
				!markerEntry.marker.dragging.enabled()) return;
			event.preventDefault();
			event.stopPropagation();
			handle.setPointerCapture(event.pointerId);
			this._drag = {
				handle, markerEntry, pointerId: event.pointerId,
				startX: event.clientX, startY: event.clientY, moved: false,
			};
		},

		_routePointerMove(event) {
			const touch = this._routeTouch;
			if (touch && touch.pointerId === event.pointerId &&
				Math.hypot(event.clientX - touch.startX, event.clientY - touch.startY) > 8) {
				touch.moved = true;
			}
			const drag = this._drag;
			if (!drag || drag.pointerId !== event.pointerId) return;
			event.preventDefault();
			event.stopPropagation();
			if (!drag.moved && Math.hypot(event.clientX - drag.startX,
				event.clientY - drag.startY) >= 3) {
				drag.moved = true;
				drag.handle.classList.add("dw-vex-route-handle--dragging");
			}
			if (!drag.moved) return;
			// Keep drawing in the current SVG's coordinates, even over a neighbour.
			const pixel = this._eventPixel(event, true);
			drag.handle.classList.toggle("dw-vex-route-handle--outside", !this._photoAt(pixel));
			if (!pixel) return;
			drag.handle.setAttribute("cx", String(pixel[0]));
			drag.handle.setAttribute("cy", String(pixel[1]));
		},

		_routePointerUp(event) {
			const touch = this._routeTouch;
			if (touch && touch.pointerId === event.pointerId) {
				this._routeTouch = null;
				const mapMoved = this._map && this._map.dragging && this._map.dragging.moved &&
					this._map.dragging.moved();
				if (!touch.moved && !mapMoved && touch.hit.isConnected) {
					this._suppressRouteTouchClick = {
						x: event.clientX, y: event.clientY, until: Date.now() + 700,
					};
					this._activateRouteHit(touch.hit, event);
				}
			}
			const drag = this._drag;
			if (!drag || drag.pointerId !== event.pointerId) return;
			this._drag = null;
			if (drag.handle.hasPointerCapture && drag.handle.hasPointerCapture(event.pointerId)) {
				drag.handle.releasePointerCapture(event.pointerId);
			}
			event.preventDefault();
			event.stopPropagation();
			drag.handle.classList.remove("dw-vex-route-handle--dragging", "dw-vex-route-handle--outside");
			if (!drag.moved) {
				setTimeout(() => this._applyPendingRouteDraw(), 0);
				return;
			}
			this._suppressMarkerClickUntil = Date.now() + 500;
			// Recheck at release: the last move may be on a different photograph.
			const drop = this._photoAt(this._eventPixel(event, true));
			if (!drop) {
				if (!this._applyPendingRouteDraw()) this._requestRoute();
				return;
			}
			this._routeGeneration++;
			if (this._routeHandle && typeof this._routeHandle.abort === "function") {
				this._routeHandle.abort();
			}
			this._routeHandle = null;
			this._pendingRouteDraw = null;
			this._projectPixel(drop.pixel, ([lng, lat]) => {
				const marker = drag.markerEntry.marker;
				if (!marker || typeof marker.setLatLng !== "function") return;
				marker.fire("dragstart", { originalEvent: event });
				marker.setLatLng(L.latLng(lat, lng));
				marker.fire("dragend", { originalEvent: event });
				this._scheduleRoute();
			}, () => this._map && this._map.hasLayer(drag.markerEntry.marker) &&
				this._routeMarkers.some((entry) => entry.marker === drag.markerEntry.marker),
				() => this._requestRoute(), drop.frame);
		},

		_routePointerCancel(event) {
			if (this._routeTouch && this._routeTouch.pointerId === event.pointerId) {
				this._routeTouch = null;
			}
			const drag = this._drag;
			if (!drag || drag.pointerId !== event.pointerId) return;
			this._drag = null;
			if (drag.handle.hasPointerCapture && drag.handle.hasPointerCapture(event.pointerId)) {
				drag.handle.releasePointerCapture(event.pointerId);
			}
			drag.handle.classList.remove("dw-vex-route-handle--dragging", "dw-vex-route-handle--outside");
			if (!this._applyPendingRouteDraw()) this._requestRoute();
		},

		_applyPendingRouteDraw() {
			const pending = this._pendingRouteDraw;
			if (!pending || this._drag) return false;
			this._pendingRouteDraw = null;
			this._routeExact = pending.exact;
			this._routeError = !pending.exact;
			this._drawRoute(pending.paths, pending.markers);
			this._notify();
			return true;
		},

		_visibleTiles(downsample, layout) {
			const frame = this._frame;
			const sourceScale = 2 ** downsample;
			const span = TILE_SIZE * sourceScale;
			const topLeft = this._map.containerPointToLayerPoint([-96, -96]);
			const size = this._map.getSize();
			const bottomRight = this._map.containerPointToLayerPoint([size.x + 96, size.y + 96]);
			const minX = Math.max(0, (Math.min(topLeft.x, bottomRight.x) - layout.left) / layout.scale);
			const minY = Math.max(0, (Math.min(topLeft.y, bottomRight.y) - layout.top) / layout.scale);
			const maxX = Math.min(frame.w, (Math.max(topLeft.x, bottomRight.x) - layout.left) / layout.scale);
			const maxY = Math.min(frame.h, (Math.max(topLeft.y, bottomRight.y) - layout.top) / layout.scale);
			if (maxX <= minX || maxY <= minY) return [];
			const x0 = Math.max(0, Math.floor(minX / span));
			const y0 = Math.max(0, Math.floor(minY / span));
			const x1 = Math.min(Math.ceil(frame.w / span) - 1, Math.floor(maxX / span));
			const y1 = Math.min(Math.ceil(frame.h / span) - 1, Math.floor(maxY / span));
			const tiles = [];
			const centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2;
			for (let y = y0; y <= y1; y++) {
				for (let x = x0; x <= x1; x++) {
					const tx0 = x * span, ty0 = y * span;
					const tx1 = Math.min(frame.w, tx0 + span);
					const ty1 = Math.min(frame.h, ty0 + span);
					const dx = (tx0 + tx1) / 2 - centerX;
					const dy = (ty0 + ty1) / 2 - centerY;
					tiles.push({
						x, y, x0: tx0, y0: ty0, x1: tx1, y1: ty1,
						downsample, sourceScale, distance: dx * dx + dy * dy,
					});
				}
			}
			return tiles.sort((a, b) => a.distance - b.distance);
		},

		_chooseTiles(layout) {
			const dpr = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
			let downsample = Math.max(0, Math.min(3,
				Math.ceil(Math.log2(Math.max(1, 1 / (layout.scale * dpr))))));
			let tiles = this._visibleTiles(downsample, layout);
			const budget = L.Browser && L.Browser.mobile ? 48 : 96;
			const coarsest = _vexcelMaxDownsample(this._frame.w, this._frame.h);
			while (tiles.length > budget && downsample < coarsest) {
				tiles = this._visibleTiles(++downsample, layout);
			}
			return tiles.slice(0, budget);
		},

		_update(moving) {
			if (!this._map || !this._container || !this._frame) return;
			const layout = this._layout();
			if (!layout) return;
			if (!moving) this._requestCenterPixel();
			const required = new Set();
			const tiles = this._chooseTiles(layout);
			for (const tile of tiles) required.add(tile.downsample + "/" + tile.x + "/" + tile.y);
			this._requiredTiles = required;
			for (const [key, tile] of this._tiles) {
				// Keep painted tiles until their replacements have painted. This
				// prevents checkerboard flashes during rapid pans and zooms.
				if (!required.has(key) && !tile.loaded) this._removeTile(key, tile);
			}
			const currentBase = options.tileBase
				? options.tileBase(this._frame) : this._frame.tileBase;
			for (const tile of tiles) {
				const key = tile.downsample + "/" + tile.x + "/" + tile.y;
				let record = this._tiles.get(key);
				if (record && record.failed && currentBase &&
					record.lastTileBase && currentBase !== record.lastTileBase) {
					record.tries = 0;
					record.retryAt = 0;
				}
				if (record && record.failed && record.tries < 3 &&
					Date.now() >= record.retryAt) {
					record.failed = false;
					this._queue.push(record);
				}
				if (!record) {
					record = this._createTile(key, tile);
					this._tiles.set(key, record);
					this._queue.push(record);
				}
			}
			this._updateNeighbours(layout);
			this._pump();
			this._pruneStaleTiles();
			this._notify();
		},

		_pruneStaleTiles(owner) {
			if (owner) {
				// A neighbour keeps a bounded number of painted tiles beyond the
				// screen so panning back shows them again at once.
				const required = owner.required || new Set();
				let settled = true;
				for (const key of required) {
					const tile = owner.tiles.get(key);
					if (!tile || (!tile.loaded && !(tile.failed && tile.tries >= 3))) { settled = false; break; }
				}
				const stale = [...owner.tiles].filter(([key, tile]) => !required.has(key) && tile.loaded);
				const keep = settled && required.size ? 0 : (L.Browser && L.Browser.mobile ? 24 : 48);
				for (let i = 0; i < stale.length - keep; i++) this._removeTile(stale[i][0], stale[i][1], owner.tiles);
				return;
			}
			if (!this._requiredTiles) return;
			if (!this._requiredTiles.size) {
				for (const [key, tile] of [...this._tiles]) this._removeTile(key, tile);
				return;
			}
			let settled = true;
			for (const key of this._requiredTiles) {
				const tile = this._tiles.get(key);
				if (!tile || (!tile.loaded && !(tile.failed && tile.tries >= 3))) {
					settled = false;
					break;
				}
			}
			const stale = [...this._tiles].filter(([key, tile]) =>
				!this._requiredTiles.has(key) && tile.loaded);
			const staleLimit = L.Browser && L.Browser.mobile ? 48 : 96;
			const removeCount = settled ? stale.length : Math.max(0, stale.length - staleLimit);
			for (let i = 0; i < removeCount; i++) {
				const [key, tile] = stale[i];
				this._removeTile(key, tile);
			}
		},

		_createPhotoRoot(neighbour) {
			const root = document.createElement("div");
			root.className = neighbour ? "dw-vex-neighbour" : "dw-vex-photo";
			root.style.cssText = "position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none";
			// Neighbours are drawn first, so the current photo covers them.
			if (neighbour && this._currentRoot) this._container.insertBefore(root, this._currentRoot);
			else this._container.appendChild(root);
			return root;
		},

		// A wrapper without the photo's size gets its tiles culled from paint
		// when the map pane moves them into view.
		_sizePhotoRoot(root, frame) {
			if (!root || !frame) return;
			const width = frame.w + "px", height = frame.h + "px";
			if (root.style.width !== width) root.style.width = width;
			if (root.style.height !== height) root.style.height = height;
			if (root.dataset.imageName !== frame.name) root.dataset.imageName = frame.name;
		},

		_createTile(key, tile, owner) {
			const root = document.createElement("div");
			root.className = "dw-vex-warp-tile";
			root.dataset.tile = key;
			if (owner) root.className = "dw-vex-neighbour-tile";
			root.dataset.imageName = owner ? owner.frame.name : this._frame.name;
			root.style.cssText = "position:absolute;pointer-events:none;overflow:hidden";
			root.style.left = tile.x0 + "px";
			root.style.top = tile.y0 + "px";
			root.style.width = (tile.x1 - tile.x0) + "px";
			root.style.height = (tile.y1 - tile.y0) + "px";
			(owner ? owner.root : this._currentRoot || this._container).appendChild(root);
			const img = document.createElement("img");
			img.alt = "";
			img.setAttribute("role", "presentation");
			const fullSpan = TILE_SIZE * tile.sourceScale;
			img.style.cssText = "display:block;max-width:none;opacity:0;width:" +
				fullSpan + "px;height:" + fullSpan + "px";
			root.appendChild(img);
			return Object.assign({
				key, root, img, loaded: false, removed: false, tries: 0, retryAt: 0,
				owner: owner || null,
			}, tile);
		},

		_requestCenterPixel() {
			if (!options.transformPoints || !this._map || !this._frame || this._gesture) return;
			const center = this._map.getCenter();
			const key = latLngKey(center);
			if (key === this._centerPixelKey || key === this._centerRequestKey) return;
			if (this._centerHandle && typeof this._centerHandle.abort === "function") {
				this._centerHandle.abort();
			}
			this._centerHandle = null;
			this._centerRequestKey = key;
			const generation = this._generation, frame = this._frame;
			let handle = null;
			handle = options.transformPoints(frame, [[center.lng, center.lat]],
				"world-2-pixel", (pixels) => {
					if (generation !== this._generation || frame !== this._frame) return;
					if (pixels && pixels[0] && isFinite(pixels[0][0]) && isFinite(pixels[0][1])) {
						this._centerPixel = pixels[0];
						this._centerPixelKey = key;
						this._centerLatLng = L.latLng(center);
						this._update();
					}
					if (this._centerRequestKey === key) this._centerRequestKey = "";
					if (this._centerHandle === handle) this._centerHandle = null;
					if (this._fitFrame) {
						this._fitFrame = false;
						this.fitView();
					}
				});
			this._centerHandle = handle && !handle.completed ? handle : null;
		},

		// The route as ground samples inside one photograph's footprint. The
		// same samples are used whichever photo is current, so their exact
		// camera pixels can be reused.
		_routePlan(frame, rawModel) {
			const sources = Array.isArray(rawModel && rawModel.paths) ? rawModel.paths
				.filter((entry) => entry && Array.isArray(entry.points)) : [];
			const clippedPaths = [];
			for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
				for (const points of _vexcelClipPathToQuad(
					sources[sourceIndex].points, frame.corners)) {
					clippedPaths.push({ points, sourceIndex });
				}
			}
			const totalMeters = clippedPaths.reduce((total, entry) =>
				total + _vexcelPathLengthMeters(entry.points), 0);
			// Three-metre ground samples follow terrain/lens curvature closely;
			// very long routes are relaxed enough to keep API batches bounded.
			const routeSpacing = Math.max(3, totalMeters / 1800);
			const paths = clippedPaths.map((entry) => ({
				sourceIndex: entry.sourceIndex,
				points: _vexcelDensifyPath(entry.points, routeSpacing),
			}));
			const markers = (Array.isArray(rawModel && rawModel.markers) ? rawModel.markers : [])
				.filter((entry) => entry && Array.isArray(entry.point) &&
					Number.isFinite(entry.point[0]) && Number.isFinite(entry.point[1]) &&
					_pointInQuad(frame.corners, entry.point[0], entry.point[1]));
			return { sources, paths, markers };
		},

		// Pixel coordinates belong to one camera image, not to the current
		// zoom or the route. Keep a bounded, memory-only cache for revisits.
		_pixelCache(photo) {
			const cache = this._photoPixels.get(photo) || new Map();
			this._photoPixels.delete(photo);
			this._photoPixels.set(photo, cache);
			if (this._photoPixels.size > 4 + NEIGHBOUR_LIMIT) {
				this._photoPixels.delete(this._photoPixels.keys().next().value);
			}
			return cache;
		},

		_requestRoute() {
			if (!this._map || !this._frame || !this._routeSvg ||
				(!options.getRouteModel && !options.getRoutePaths)) return;
			clearTimeout(this._routeTimer);
			this._routeGeneration++;
			if (this._routeHandle && typeof this._routeHandle.abort === "function") {
				this._routeHandle.abort();
			}
			this._routeHandle = null;
			this._routeProgress = 0;
			const rawModel = this._readRouteModel();
			this._routeKey = this._currentRouteKey(rawModel);
			const { sources, paths, markers } = this._routePlan(this._frame, rawModel);
			this._routeSources = sources;
			this._routeMarkers = markers;
			if (!paths.length && !markers.length) {
				this._routeExact = true;
				this._routeError = false;
				this._drawRoute([], []);
				this._notify();
				return;
			}
			const cache = this._pixelCache(this._frame.name);
			const flat = [], targets = [], missing = new Map();
			const place = (point, array, index) => {
				const key = point[0] + "," + point[1];
				const hit = cache.get(key);
				if (hit) { array[index] = hit; return; }
				if (!missing.has(key)) {
					missing.set(key, flat.length);
					flat.push(point);
					targets.push({ key, slots: [] });
				}
				targets[missing.get(key)].slots.push({ array, index });
			};
			const projected = paths.map((entry) => ({
				sourceIndex: entry.sourceIndex,
				points: entry.points.map(() => null),
			}));
			const projectedMarkers = markers.map((entry) => ({ entry, point: null }));
			for (let pathIdx = 0; pathIdx < paths.length; pathIdx++) {
				for (let pointIdx = 0; pointIdx < paths[pathIdx].points.length; pointIdx++) {
					place(paths[pathIdx].points[pointIdx], projected[pathIdx].points, pointIdx);
				}
			}
			for (let markerIdx = 0; markerIdx < markers.length; markerIdx++) {
				place(markers[markerIdx].point, projectedMarkers[markerIdx], "point");
			}
			this._routeExact = false;
			this._routeError = false;
			this._routeProgressive = false;
			if (flat.length) this._notify();
			if (!options.transformPoints) {
				this._routeError = true;
				this._drawRoute([], []);
				this._notify();
				return;
			}
			const generation = this._generation, routeGeneration = this._routeGeneration;
			const frame = this._frame;
			const applyPixels = (pixels, start) => {
				let valid = false;
				for (let i = 0; i < pixels.length; i++) {
					const pixel = pixels[i];
					if (!pixel || !isFinite(pixel[0]) || !isFinite(pixel[1])) continue;
					valid = true;
					const target = targets[start + i];
					if (!target) continue;
					for (const slot of target.slots) slot.array[slot.index] = pixel;
					cache.set(target.key, pixel);
					if (cache.size > 4096) cache.delete(cache.keys().next().value);
				}
				return valid;
			};
			let handle = null;
			const finish = (pixels, transformStatus) => {
				if (generation !== this._generation || routeGeneration !== this._routeGeneration ||
					frame !== this._frame) return;
				if (transformStatus && transformStatus.failedChunks > 0 &&
					transformStatus.successfulChunks === 0) {
					if (this._routeRetryCount < 2) {
						this._routeRetryCount++;
						const retryGeneration = this._generation;
						this._routeRetryTimer = setTimeout(() => {
							if (retryGeneration === this._generation && frame === this._frame) {
								this._requestRoute();
							}
						}, 300 * this._routeRetryCount);
						if (this._routeHandle === handle) this._routeHandle = null;
						return;
					}
					this._routeError = true;
					this._notify();
					if (this._routeHandle === handle) this._routeHandle = null;
					return;
				}
				if (!pixels || pixels.length !== flat.length) {
					this._routeError = true;
					this._drawRoute([], []);
					this._notify();
					if (this._routeHandle === handle) this._routeHandle = null;
					return;
				}
				this._routeRetryCount = 0;
				clearTimeout(this._routeRetryTimer);
				applyPixels(pixels, 0);
				this._cancelProgressiveRouteDraw();
				this._routeProgressive = false;
				if (this._drag) {
					this._pendingRouteDraw = {
						paths: projected, markers: projectedMarkers, exact: true,
					};
				} else {
					// Footprint boundaries and off-frame route portions may not
					// have camera pixels. Draw only contiguous exact samples; an
					// empty off-frame route is a valid state, not a projection error.
					this._routeExact = true;
					this._routeError = false;
					this._drawRoute(projected, projectedMarkers);
					this._notify();
				}
				if (this._routeHandle === handle) this._routeHandle = null;
				this._requestNeighbourRoutes();
			};
			if (!flat.length) { finish([]); return; }
			let received = 0;
			handle = options.transformPoints(frame, flat, "world-2-pixel", finish, (chunkPixels, start) => {
				if (generation !== this._generation || routeGeneration !== this._routeGeneration ||
					frame !== this._frame || this._drag || !applyPixels(chunkPixels, start)) return;
				this._routeProgressive = true;
				received += chunkPixels.length;
				this._routeProgress = Math.floor(100 * received / flat.length);
				if (this._routeProgressFrame == null) {
					this._routeProgressFrame = L.Util.requestAnimFrame(() => {
						this._routeProgressFrame = null;
						if (generation !== this._generation || routeGeneration !== this._routeGeneration ||
							frame !== this._frame || this._drag) return;
						// While an edited route is projected, the previous line stays whole.
						if (!this._routeSvg.querySelector(".dw-vex-route-visual:not([data-partial])")) {
							this._drawRoute(projected, [], false);
						}
						this._notify();
					}, this);
				}
			}, this._map.getCenter());
			this._routeHandle = handle && !handle.completed ? handle : null;
		},

		_drawRoute(paths, markers, interactive = true, svg = this._routeSvg, frame = this._frame) {
			if (!svg || !frame) return;
			if (svg === this._routeSvg && this._transitionRouteSvg) {
				this._transitionRouteSvg.remove();
				this._transitionRouteSvg = null;
			}
			svg.replaceChildren();
			const rendered = [];
			for (const entry of paths) {
				const points = entry.points || entry;
				const source = this._routeSources[entry.sourceIndex];
				const options = source && source.polyline && source.polyline.options || {};
				const sourceWeight = Number.isFinite(Number(options.weight)) ? Number(options.weight) : 8;
				const sourceOpacity = Number.isFinite(Number(options.opacity)) ? Number(options.opacity) : 0.4;
				for (const segment of _vexcelClipPathToRect(points, frame.w, frame.h)) {
					rendered.push({
						d: segment.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" "),
						sourceIndex: entry.sourceIndex == null ? -1 : entry.sourceIndex,
						color: String(options.color || "#9400D3"),
						weight: Math.max(8, sourceWeight),
						opacity: Math.max(0.9, sourceOpacity),
						lineCap: String(options.lineCap || "round"),
						lineJoin: String(options.lineJoin || "round"),
						dashArray: options.dashArray == null ? "" : String(options.dashArray),
						dashOffset: options.dashOffset == null ? "" : String(options.dashOffset),
					});
				}
			}
			for (const item of rendered) {
				const casing = document.createElementNS("http://www.w3.org/2000/svg", "path");
				casing.classList.add("dw-vex-route-casing");
				casing.dataset.sourceIndex = String(item.sourceIndex);
				casing.setAttribute("d", item.d);
				casing.setAttribute("fill", "none");
				casing.setAttribute("stroke", "#fff");
				casing.setAttribute("stroke-width", String(item.weight + 5));
				casing.style.strokeWidth = screenPx(item.weight + 5);
				casing.setAttribute("stroke-opacity", "0.9");
				casing.setAttribute("stroke-linecap", "round");
				casing.setAttribute("stroke-linejoin", "round");
				svg.appendChild(casing);
			}
			for (const item of rendered) {
				const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
				path.classList.add("dw-vex-route-visual");
				path.dataset.sourceIndex = String(item.sourceIndex);
				if (!interactive) path.dataset.partial = "true";
				path.setAttribute("d", item.d);
				path.setAttribute("fill", "none");
				path.setAttribute("stroke", item.color);
				path.setAttribute("stroke-width", String(item.weight));
				path.style.strokeWidth = screenPx(item.weight);
				path.setAttribute("stroke-opacity", String(item.opacity));
				path.setAttribute("stroke-linecap", item.lineCap);
				path.setAttribute("stroke-linejoin", item.lineJoin);
				if (item.dashArray) path.setAttribute("stroke-dasharray", item.dashArray);
				if (item.dashArray) path.style.strokeDasharray = item.dashArray.split(/[\s,]+/).map(
					(dash) => Number.isFinite(Number(dash)) ? screenPx(dash) : dash).join(" ");
				if (item.dashOffset) path.setAttribute("stroke-dashoffset", item.dashOffset);
				svg.appendChild(path);
			}
			if (interactive) for (const item of rendered) {
				const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
				hit.classList.add("dw-vex-route-hit");
				hit.dataset.sourceIndex = String(item.sourceIndex);
				hit.setAttribute("d", item.d);
				hit.setAttribute("fill", "none");
				hit.setAttribute("stroke", "transparent");
				hit.style.strokeWidth = screenPx(Math.max(20, item.weight + 12));
				hit.setAttribute("stroke-linecap", "round");
				hit.setAttribute("stroke-linejoin", "round");
				svg.appendChild(hit);
			}
			const scale = this._scale() || 1;
			if (interactive) for (let markerIdx = 0; markerIdx < (markers || []).length; markerIdx++) {
				const marker = markers[markerIdx];
				const point = marker && marker.point;
				if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
					point[0] < 0 || point[1] < 0 || point[0] > this._frame.w || point[1] > this._frame.h) {
					continue;
				}
				const type = marker.entry && marker.entry.type || "via";
				const colors = {
					start: "#7ac943", end: "#ef2929", via: "#fff", waypoint: "#2684ff",
				};
				const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
				circle.classList.add("dw-vex-route-handle", "dw-vex-route-handle--" + type);
				const sourceMarker = marker.entry && marker.entry.marker;
				if (sourceMarker && sourceMarker.dragging &&
					typeof sourceMarker.dragging.enabled === "function" && !sourceMarker.dragging.enabled()) {
					circle.classList.add("dw-vex-route-handle--disabled");
				}
				circle.dataset.markerIndex = String(markerIdx);
				circle.setAttribute("cx", String(point[0]));
				circle.setAttribute("cy", String(point[1]));
				circle.setAttribute("r", String(7 / scale));
				circle.setAttribute("fill", colors[type] || colors.via);
				circle.setAttribute("stroke", "#333");
				circle.style.strokeWidth = screenPx(2);
				svg.appendChild(circle);
			}
		},

		// ---- Adjacent photographs ------------------------------------------
		// Near an edge the next photograph of the same direction, date and band
		// is fetched and drawn behind this one, mapped onto its ground through
		// camera control points. A pan therefore runs on into it; when the pan
		// ends with the centre in that photo it becomes the current one without
		// the picture moving, and then eases into its own undistorted view.

		addNeighbour(frame) {
			if (!this._map || !this._frame || !frame || !frame.name || !Array.isArray(frame.corners) ||
				frame.corners.length !== 4 || frame.name === this._frame.name) return false;
			const existing = this._neighbours.get(frame.name);
			if (existing) return existing.state !== "failed";
			if (!this._footprintsOverlap(this._frame.corners, frame.corners)) return false;
			if (this._neighbours.size >= NEIGHBOUR_LIMIT && !this._evictNeighbour()) return false;
			const neighbour = {
				frame: Object.assign({}, frame, {
					w: Number(frame.w) || 10560, h: Number(frame.h) || 14144,
				}),
				state: "fitting", tiles: new Map(), required: new Set(), root: null, routeSvg: null,
				toCurrent: null, fromCurrent: null, routeKey: "", seenAt: Date.now(), visible: true,
				handles: [],
			};
			this._neighbours.set(frame.name, neighbour);
			this._fitNeighbour(neighbour);
			return true;
		},

		getNeighbours() {
			return [...this._neighbours.values()].map((neighbour) => ({
				name: neighbour.frame.name, state: neighbour.state, fitError: neighbour.fitError,
				tiles: neighbour.tiles.size,
			}));
		},

		_footprintsOverlap(a, b) {
			for (const [one, other] of [[a, b], [b, a]]) {
				for (let i = 0; i <= 4; i++) {
					for (let j = 0; j <= 4; j++) {
						const g = _vexcelBilinear(one, i / 4, j / 4);
						if (_pointInQuad(other, g[0], g[1])) return true;
					}
				}
			}
			return false;
		},

		_evictNeighbour() {
			let victim = null;
			const rank = (neighbour) => [neighbour.state === "failed" ? 0 : 1, neighbour.seenAt];
			for (const neighbour of this._neighbours.values()) {
				if (neighbour.visible && neighbour.state !== "failed") continue;
				const [a, b] = rank(neighbour), [c, d] = victim ? rank(victim) : [Infinity, Infinity];
				if (a < c || (a === c && b < d)) victim = neighbour;
			}
			if (victim) this._removeNeighbour(victim);
			return !!victim;
		},

		_removeNeighbour(neighbour) {
			for (const handle of neighbour.handles) {
				if (handle && typeof handle.abort === "function") handle.abort();
			}
			neighbour.handles = [];
			for (const [key, tile] of [...neighbour.tiles]) this._removeTile(key, tile, neighbour.tiles);
			if (neighbour.root) neighbour.root.remove();
			if (neighbour.routeSvg) neighbour.routeSvg.remove();
			neighbour.root = null;
			neighbour.routeSvg = null;
			if (this._neighbours.get(neighbour.frame.name) === neighbour) {
				this._neighbours.delete(neighbour.frame.name);
			}
		},

		_clearNeighbours() {
			this._stopRelax();
			if (this._lookupHandle) this._lookupHandle.cancelled = true;
			this._lookupHandle = null;
			this._lookups.clear();
			const routeRequest = this._neighbourRouteHandle;
			this._neighbourRouteHandle = null;
			if (routeRequest && routeRequest.handle && typeof routeRequest.handle.abort === "function") {
				routeRequest.handle.abort();
			}
			for (const neighbour of [...this._neighbours.values()]) this._removeNeighbour(neighbour);
		},

		// Fit the mapping from the neighbour's pixels to this photo's pixels on
		// ground points both photographs show, through Vexcel's camera model.
		_fitNeighbour(neighbour) {
			const current = this._frame, generation = this._generation;
			if (!options.transformPoints || !current) { neighbour.state = "failed"; return; }
			const grid = (corners, steps) => {
				const points = [];
				for (let i = 0; i < steps; i++) {
					for (let j = 0; j < steps; j++) {
						points.push(_vexcelBilinear(corners, 0.04 + 0.92 * i / (steps - 1),
							0.04 + 0.92 * j / (steps - 1)));
					}
				}
				return points;
			};
			let ground = grid(neighbour.frame.corners, 7).concat(grid(current.corners, 7))
				.filter((g) => _pointInQuad(current.corners, g[0], g[1]) &&
					_pointInQuad(neighbour.frame.corners, g[0], g[1]));
			if (ground.length < 6) ground = grid(neighbour.frame.corners, 4);
			if (ground.length > 16) {
				const step = ground.length / 16;
				ground = Array.from({ length: 16 }, (_, i) => ground[Math.floor(i * step)]);
			}
			const answers = new Map();
			const settle = () => {
				if (answers.size < 2) return;
				neighbour.handles = [];
				if (generation !== this._generation || this._neighbours.get(neighbour.frame.name) !== neighbour) return;
				// The current photo changed while asking: ask again against it.
				if (current !== this._frame) { this._fitNeighbour(neighbour); return; }
				const own = answers.get("current"), theirs = answers.get("neighbour");
				const src = [], dst = [];
				for (let i = 0; i < ground.length; i++) {
					const a = theirs[i], b = own[i];
					if (a && b && [a[0], a[1], b[0], b[1]].every(Number.isFinite)) { src.push(a); dst.push(b); }
				}
				const toCurrent = src.length >= 5 ? _vexcelFitHomography(src, dst) : null;
				const fromCurrent = _vexcelInvertHomography(toCurrent);
				let error = Infinity;
				if (toCurrent && fromCurrent) {
					let sum = 0;
					for (let i = 0; i < src.length; i++) {
						const p = _vexcelApplyHomography(toCurrent, src[i]);
						sum += p ? (p[0] - dst[i][0]) ** 2 + (p[1] - dst[i][1]) ** 2 : Infinity;
					}
					error = Math.sqrt(sum / src.length);
				}
				neighbour.fitError = error;
				if (!(error <= NEIGHBOUR_FIT_LIMIT * Math.max(current.w, current.h))) {
					neighbour.state = "failed";
					this._neighbourFailed();
					return;
				}
				neighbour.state = "ready";
				neighbour.toCurrent = toCurrent;
				neighbour.fromCurrent = fromCurrent;
				neighbour.root = this._createPhotoRoot(true);
				neighbour.root.dataset.imageName = neighbour.frame.name;
				this._sizePhotoRoot(neighbour.root, neighbour.frame);
				neighbour.root.style.transform = _homographyCss(toCurrent);
				neighbour.routeSvg = this._createNeighbourRouteSvg(neighbour.frame);
				this._update(this._isMoving());
				this._promoteIfIdle();
			};
			const ask = (frame, name) => {
				let done = false;
				const handle = options.transformPoints(frame, ground, "world-2-pixel", (pixels) => {
					done = true;
					answers.set(name, Array.isArray(pixels) ? pixels : []);
					settle();
				});
				if (!done && handle) neighbour.handles.push(handle);
			};
			ask(current, "current");
			ask(neighbour.frame, "neighbour");
		},

		_createNeighbourRouteSvg(frame) {
			if (!this._routeSvg || !this._routeSvg.parentNode) return null;
			const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
			svg.classList.add("dw-vex-route-neighbour", "leaflet-zoom-animated");
			svg.dataset.imageName = frame.name;
			svg.style.cssText = "position:absolute;left:0;top:0;overflow:visible;" +
				"transform-origin:0 0;pointer-events:none;will-change:transform";
			svg.setAttribute("width", String(frame.w));
			svg.setAttribute("height", String(frame.h));
			svg.setAttribute("viewBox", `0 0 ${frame.w} ${frame.h}`);
			this._routeSvg.parentNode.insertBefore(svg, this._routeSvg);
			return svg;
		},

		// No adjacent photograph after all: slide this one back over the gap.
		_neighbourFailed() {
			if (!this._map || this._gesture || this._isMoving()) return;
			if (this.getViewGap() > 0.1) this.fitView();
		},

		_viewRect(layout, margin) {
			const size = this._map.getSize();
			const mx = size.x * margin, my = size.y * margin;
			const a = this._map.containerPointToLayerPoint([-mx, -my]);
			const b = this._map.containerPointToLayerPoint([size.x + mx, size.y + my]);
			return [
				(Math.min(a.x, b.x) - layout.left) / layout.scale, (Math.min(a.y, b.y) - layout.top) / layout.scale,
				(Math.max(a.x, b.x) - layout.left) / layout.scale, (Math.max(a.y, b.y) - layout.top) / layout.scale,
			];
		},

		_insideCurrent(p) {
			return p[0] >= 0 && p[1] >= 0 && p[0] <= this._frame.w && p[1] <= this._frame.h;
		},

		_neighbourCovers(p) {
			let ground = null;
			for (const neighbour of this._neighbours.values()) {
				if (neighbour.state === "ready") {
					const q = _vexcelApplyHomography(neighbour.fromCurrent, p);
					if (q && q[0] >= 0 && q[1] >= 0 && q[0] <= neighbour.frame.w && q[1] <= neighbour.frame.h) {
						return true;
					}
				} else if (neighbour.state === "fitting") {
					ground = ground || this._approxGround(p);
					if (_pointInQuad(neighbour.frame.corners, ground[0], ground[1])) return true;
				}
			}
			return false;
		},

		// Whether this photo and its adjacent ones fill the screen for a view.
		_viewCovered(pixel, scale) {
			if (!this._neighbours.size || !this._map || !this._frame || !pixel) return false;
			const size = this._map.getSize();
			for (let i = 0; i <= 4; i++) {
				for (let j = 0; j <= 4; j++) {
					const p = [pixel[0] + (i / 4 - 0.5) * size.x / scale,
						pixel[1] + (j / 4 - 0.5) * size.y / scale];
					if (!this._insideCurrent(p) && !this._neighbourCovers(p)) return false;
				}
			}
			return true;
		},

		// Rough ground beyond this photo's edge, only to choose where to look
		// for the next photograph.
		_approxGround(p) {
			return _vexcelBilinear(this._frame.corners, p[0] / this._frame.w, p[1] / this._frame.h);
		},

		_updateNeighbours(layout) {
			if (!this._frame || !this._map) return;
			const view = this._viewRect(layout, 0.35);
			for (const neighbour of this._neighbours.values()) {
				if (neighbour.state === "ready") this._updateNeighbourTiles(neighbour, layout, view);
			}
			this._discoverNeighbours(view);
			this._requestNeighbourRoutes();
		},

		_discoverNeighbours(view) {
			if (!options.findNeighbour || this._lookupHandle ||
				this._lookups.size >= NEIGHBOUR_LOOKUP_LIMIT) return;
			const frame = this._frame;
			const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2;
			let best = null;
			for (let i = 0; i <= 4; i++) {
				for (let j = 0; j <= 4; j++) {
					const p = [view[0] + (view[2] - view[0]) * i / 4, view[1] + (view[3] - view[1]) * j / 4];
					if (this._insideCurrent(p) || this._neighbourCovers(p)) continue;
					// One lookup per ninth of the photo's size beyond each edge.
					const key = Math.floor(3 * p[0] / frame.w) + "," + Math.floor(3 * p[1] / frame.h);
					if (this._lookups.has(key)) continue;
					const distance = (p[0] - cx) ** 2 + (p[1] - cy) ** 2;
					if (!best || distance < best.distance) best = { key, p, distance };
				}
			}
			if (!best) return;
			const ground = this._approxGround(best.p);
			if (!ground.every(Number.isFinite)) { this._lookups.set(best.key, "none"); return; }
			const generation = this._generation, request = { cancelled: false };
			this._lookups.set(best.key, "pending");
			this._lookupHandle = request;
			options.findNeighbour(frame, ground[0], ground[1], (found) => {
				if (request.cancelled || generation !== this._generation || frame !== this._frame) return;
				this._lookupHandle = null;
				this._lookups.set(best.key, found ? "found" : "none");
				if (found) this.addNeighbour(found);
				if (this._map) this._update(this._isMoving());
			});
		},

		_updateNeighbourTiles(neighbour, layout, view) {
			const { frame } = neighbour;
			const corners = [];
			for (let i = 0; i <= 2; i++) {
				for (let j = 0; j <= 2; j++) {
					corners.push(_vexcelApplyHomography(neighbour.fromCurrent,
						[view[0] + (view[2] - view[0]) * i / 2, view[1] + (view[3] - view[1]) * j / 2]));
				}
			}
			let minX = 0, minY = 0, maxX = frame.w, maxY = frame.h;
			if (corners.every(Boolean)) {
				minX = Math.max(0, Math.min(...corners.map((p) => p[0])));
				minY = Math.max(0, Math.min(...corners.map((p) => p[1])));
				maxX = Math.min(frame.w, Math.max(...corners.map((p) => p[0])));
				maxY = Math.min(frame.h, Math.max(...corners.map((p) => p[1])));
			}
			const required = new Set();
			neighbour.required = required;
			neighbour.visible = maxX > minX && maxY > minY;
			if (!neighbour.visible) { this._pruneStaleTiles(neighbour); return; }
			neighbour.seenAt = Date.now();
			const middle = [(minX + maxX) / 2, (minY + maxY) / 2];
			const scale = layout.scale * Math.sqrt(_homographyAreaScale(neighbour.toCurrent, middle) || 1);
			const dpr = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
			const coarsest = _vexcelMaxDownsample(frame.w, frame.h);
			let downsample = Math.max(0, Math.min(coarsest,
				Math.ceil(Math.log2(Math.max(1, 1 / (scale * dpr))))));
			const budget = L.Browser && L.Browser.mobile ? 24 : 48;
			let tiles = this._neighbourTileList(neighbour, downsample, [minX, minY, maxX, maxY], view);
			while (tiles.length > budget && downsample < coarsest) {
				tiles = this._neighbourTileList(neighbour, ++downsample, [minX, minY, maxX, maxY], view);
			}
			tiles = tiles.slice(0, budget).filter(Boolean);
			for (const tile of tiles) required.add(tile.downsample + "/" + tile.x + "/" + tile.y);
			for (const [key, record] of [...neighbour.tiles]) {
				if (!required.has(key) && !record.loaded) this._removeTile(key, record, neighbour.tiles);
			}
			for (const tile of tiles) {
				const key = tile.downsample + "/" + tile.x + "/" + tile.y;
				let record = neighbour.tiles.get(key);
				if (record && record.failed && record.tries < 3 && Date.now() >= record.retryAt) {
					record.failed = false;
					this._queue.push(record);
				}
				if (!record) {
					record = this._createTile(key, tile, neighbour);
					neighbour.tiles.set(key, record);
					this._queue.push(record);
				}
			}
			this._pruneStaleTiles(neighbour);
		},

		// Neighbour tiles that show on screen (with a prefetch margin) and are
		// not hidden behind the current photograph.
		_neighbourTileList(neighbour, downsample, bounds, view) {
			const { frame, toCurrent } = neighbour;
			const span = TILE_SIZE * 2 ** downsample;
			const tiles = [];
			const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2;
			const x0 = Math.floor(bounds[0] / span), y0 = Math.floor(bounds[1] / span);
			const x1 = Math.min(Math.ceil(frame.w / span) - 1, Math.floor(bounds[2] / span));
			const y1 = Math.min(Math.ceil(frame.h / span) - 1, Math.floor(bounds[3] / span));
			if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4096) return new Array(4097);
			for (let y = y0; y <= y1; y++) {
				for (let x = x0; x <= x1; x++) {
					const tx0 = x * span, ty0 = y * span;
					const tx1 = Math.min(frame.w, tx0 + span), ty1 = Math.min(frame.h, ty0 + span);
					const quad = [[tx0, ty0], [tx1, ty0], [tx1, ty1], [tx0, ty1]]
						.map((p) => _vexcelApplyHomography(toCurrent, p));
					// Behind the camera horizon CSS cannot draw it the right way up.
					if (!quad.every(Boolean)) continue;
					if (quad.every((p) => this._insideCurrent(p))) continue;
					const qx0 = Math.min(...quad.map((p) => p[0])), qx1 = Math.max(...quad.map((p) => p[0]));
					const qy0 = Math.min(...quad.map((p) => p[1])), qy1 = Math.max(...quad.map((p) => p[1]));
					if (qx1 < view[0] || qx0 > view[2] || qy1 < view[1] || qy0 > view[3]) continue;
					const dx = (qx0 + qx1) / 2 - cx, dy = (qy0 + qy1) / 2 - cy;
					tiles.push({
						x, y, x0: tx0, y0: ty0, x1: tx1, y1: ty1,
						downsample, sourceScale: 2 ** downsample, distance: dx * dx + dy * dy,
					});
				}
			}
			return tiles.sort((a, b) => a.distance - b.distance);
		},

		// Project the route into each visible neighbour, one request at a time.
		_requestNeighbourRoutes() {
			if (this._neighbourRouteHandle || !this._map || !this._frame || !options.transformPoints ||
				(!options.getRouteModel && !options.getRoutePaths)) return;
			const rawModel = this._readRouteModel();
			const key = this._currentRouteKey(rawModel);
			for (const neighbour of this._neighbours.values()) {
				if (neighbour.state !== "ready" || !neighbour.routeSvg || !neighbour.visible ||
					neighbour.routeKey === key) continue;
				const plan = this._routePlan(neighbour.frame, rawModel);
				const cache = this._pixelCache(neighbour.frame.name);
				const projected = plan.paths.map((entry) => ({
					sourceIndex: entry.sourceIndex, points: entry.points.map(() => null),
				}));
				const flat = [], slots = [];
				plan.paths.forEach((entry, pathIdx) => entry.points.forEach((point, pointIdx) => {
					const cacheKey = point[0] + "," + point[1];
					const hit = cache.get(cacheKey);
					if (hit) projected[pathIdx].points[pointIdx] = hit;
					else { flat.push(point); slots.push([pathIdx, pointIdx, cacheKey]); }
				}));
				const draw = () => {
					neighbour.routeKey = key;
					this._drawRoute(projected, [], false, neighbour.routeSvg, neighbour.frame);
					this._updateNeighbourClips();
				};
				if (!flat.length) { draw(); continue; }
				const generation = this._generation, request = { handle: null };
				this._neighbourRouteHandle = request;
				request.handle = options.transformPoints(neighbour.frame, flat, "world-2-pixel", (pixels) => {
					if (this._neighbourRouteHandle === request) this._neighbourRouteHandle = null;
					if (generation !== this._generation || !neighbour.routeSvg ||
						this._neighbours.get(neighbour.frame.name) !== neighbour) return;
					if (key !== this._currentRouteKey()) { this._requestNeighbourRoutes(); return; }
					if (Array.isArray(pixels) && pixels.length === flat.length) {
						pixels.forEach((pixel, i) => {
							if (!pixel || !Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) return;
							const [pathIdx, pointIdx, cacheKey] = slots[i];
							projected[pathIdx].points[pointIdx] = pixel;
							cache.set(cacheKey, pixel);
							if (cache.size > 4096) cache.delete(cache.keys().next().value);
						});
						draw();
					} else neighbour.routeKey = key;
					this._requestNeighbourRoutes();
				});
				return;
			}
		},

		// Where this photo's own exact route is drawn, hide a neighbour's copy.
		_updateNeighbourClips() {
			for (const neighbour of this._neighbours.values()) {
				if (!neighbour.routeSvg || neighbour.state !== "ready") continue;
				const quad = this._routeExact && this._frame ? [[0, 0], [this._frame.w, 0],
					[this._frame.w, this._frame.h], [0, this._frame.h]]
					.map((p) => _vexcelApplyHomography(neighbour.fromCurrent, p)) : [];
				const clip = quad.length && quad.every(Boolean)
					? `path(evenodd, "M-100000 -100000H100000V100000H-100000Z M${
						quad.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L")}Z")`
					: "";
				if (neighbour.clip === clip) continue;
				neighbour.clip = clip;
				neighbour.routeSvg.style.clipPath = clip;
			}
		},

		// A neighbour that holds the screen centre better than this photo.
		_bestNeighbour(p) {
			const inside = (frame, q) => q ? Math.min(q[0] / frame.w, 1 - q[0] / frame.w,
				q[1] / frame.h, 1 - q[1] / frame.h) : -Infinity;
			const own = inside(this._frame, p);
			if (own >= 0.15) return null;
			let best = null, score = own + 0.05;
			for (const neighbour of this._neighbours.values()) {
				if (neighbour.state !== "ready") continue;
				const q = _vexcelApplyHomography(neighbour.fromCurrent, p);
				const value = inside(neighbour.frame, q);
				if (value > score && value > 0.02) { best = { neighbour, q }; score = value; }
			}
			return best;
		},

		_promoteIfIdle() {
			if (!this._map || !this._frame || this._drag || this._gesture || this._isMoving()) return;
			if (!this._bestNeighbour(this._estimatedCenterPixel())) return;
			this._beginGesture();
			this._promoteNeighbour();
			this._settleGesture();
		},

		// Make the neighbour under the screen centre the current photograph.
		// Nothing on screen moves: the new photo starts drawn through the same
		// mapping it was shown with and then eases to its own view.
		_promoteNeighbour() {
			if (!this._map || !this._frame || !this._neighbours.size || this._drag || !this._container) return false;
			const center = this._map.getCenter();
			const p = this._estimatedCenterPixel(center);
			const best = p && this._bestNeighbour(p);
			if (!best) return false;
			const { neighbour: next, q } = best;
			const toNext = next.fromCurrent, toOld = next.toCurrent;
			const area = _homographyAreaScale(toNext, p);
			if (!(area > 0)) return false;
			const old = this._frame;
			const k = Math.sqrt(area);
			const settle = [k, 0, q[0] - k * p[0], 0, k, q[1] - k * p[1], 0, 0, 1];
			const warp = _vexcelComposeHomography(settle,
				_vexcelComposeHomography(this._relaxWarp() || [1, 0, 0, 0, 1, 0, 0, 0, 1], toOld));
			if (!warp) return false;
			const previous = {
				frame: old, state: "ready", tiles: this._tiles, required: new Set(),
				root: this._currentRoot, routeSvg: null, toCurrent: toNext, fromCurrent: toOld,
				routeKey: "", seenAt: Date.now(), visible: true, handles: [], fitError: 0,
			};
			// Every other neighbour is re-expressed against the new photo.
			for (const neighbour of [...this._neighbours.values()]) {
				if (neighbour === next || neighbour.state !== "ready") continue;
				neighbour.toCurrent = _vexcelComposeHomography(toNext, neighbour.toCurrent);
				neighbour.fromCurrent = _vexcelInvertHomography(neighbour.toCurrent);
				if (!neighbour.toCurrent || !neighbour.fromCurrent) { this._removeNeighbour(neighbour); continue; }
				neighbour.root.style.transform = _homographyCss(neighbour.toCurrent);
			}
			this._neighbours.delete(next.frame.name);
			this._neighbours.set(old.name, previous);
			for (const tile of previous.tiles.values()) this._setTileOwner(tile, previous);
			previous.root.className = "dw-vex-neighbour";
			previous.root.dataset.imageName = old.name;
			previous.root.style.transform = _homographyCss(toNext);
			this._frame = next.frame;
			this._tiles = next.tiles;
			this._requiredTiles = null;
			this._currentRoot = next.root;
			next.root.className = "dw-vex-photo";
			next.root.style.transform = "";
			this._container.appendChild(next.root);
			for (const tile of next.tiles.values()) this._setTileOwner(tile, null);
			// The route already projected into the new photo stays up while the
			// exact, interactive one is drawn.
			this._routeGeneration++;
			if (this._routeHandle && typeof this._routeHandle.abort === "function") this._routeHandle.abort();
			this._routeHandle = null;
			this._pendingRouteDraw = null;
			clearTimeout(this._routeTimer);
			clearTimeout(this._routeRetryTimer);
			this._cancelProgressiveRouteDraw();
			this._routeSvg.replaceChildren(...(next.routeSvg ? [...next.routeSvg.children] : []));
			if (next.routeSvg) next.routeSvg.remove();
			previous.routeSvg = this._createNeighbourRouteSvg(old);
			this._routeExact = false;
			this._routeError = false;
			this._routeKey = "";
			// The view: same map centre, same ground under it.
			this._nativeScale = this._nativeScale / k;
			this._centerPixel = q;
			this._centerLatLng = L.latLng(center);
			this._centerPixelKey = "";
			this._centerRequestKey = "";
			if (this._centerHandle && typeof this._centerHandle.abort === "function") this._centerHandle.abort();
			this._centerHandle = null;
			this._cancelPan();
			if (this._lookupHandle) this._lookupHandle.cancelled = true;
			this._lookupHandle = null;
			this._lookups.clear();
			this._clearFrameTransition();
			this._startRelax(warp);
			this._limitZoom(true);
			if (options.onFrameChange) options.onFrameChange(this._frame);
			this._requestRoute();
			this._update(this._isMoving());
			return true;
		},

		_relaxWarp() {
			const relax = this._relax;
			if (!relax) return null;
			const t = Math.min(1, relax.elapsed / RELAX_MS);
			if (t >= 1) return null;
			const e = t * t * (3 - 2 * t);
			return _normaliseHomography(relax.from.map((value, i) => value * (1 - e) + (i % 4 === 0 ? e : 0)));
		},

		// The ease runs on drawn frames: a slow frame (tiles decoding) must not
		// skip most of it in one step.
		_startRelax(from) {
			this._stopRelax();
			this._relax = { from, elapsed: 0, last: 0 };
			const step = () => {
				this._relaxFrame = null;
				const relax = this._relax;
				if (!relax || !this._map) return;
				const now = Date.now();
				if (relax.last) relax.elapsed += Math.min(34, now - relax.last);
				relax.last = now;
				if (relax.elapsed >= RELAX_MS) this._relax = null;
				if (!this._map._animatingZoom) this._layout();
				if (this._relax) this._relaxFrame = L.Util.requestAnimFrame(step, this);
			};
			this._relaxFrame = L.Util.requestAnimFrame(step, this);
		},

		_stopRelax() {
			if (this._relaxFrame != null) L.Util.cancelAnimFrame(this._relaxFrame);
			this._relaxFrame = null;
			this._relax = null;
		},

		_pump() {
			const max = L.Browser && L.Browser.mobile ? 4 : 8;
			if (this._neighbours.size) {
				// The current photo's tiles go before any adjacent photo's.
				const waiting = this._queue.filter((tile) => tile && !tile.removed && !tile.loaded && !tile.loading);
				this._queue = [...new Set(waiting.filter((tile) => !tile.owner)
					.concat(waiting.filter((tile) => tile.owner)))];
			}
			while (this._inflight < max && this._queue.length) {
				const tile = this._queue.shift();
				if (!tile || tile.removed || tile.loaded || tile.loading) continue;
				this._loadTile(tile);
			}
		},

		_loadTile(tile) {
			tile.loading = true;
			tile.tries++;
			this._inflight++;
			const generation = this._generation;
			const owner = tile.owner, photo = owner ? owner.frame : this._frame;
			const tileBase = options.tileBase
				? options.tileBase(photo) : photo.tileBase;
			tile.lastTileBase = tileBase;
			if (!tileBase) {
				tile.loading = false;
				tile.failed = true;
				tile.retryAt = Date.now() + Math.min(30000, 1000 * (2 ** tile.tries));
				this._inflight = Math.max(0, this._inflight - 1);
				const retryGeneration = this._generation;
				if (tile.tries < 3) setTimeout(() => {
					if (retryGeneration === this._generation && this._map) this._update();
				}, tile.retryAt - Date.now());
				if (tile.owner) this._notify();
				else this._notify(new Error("Vexcel session unavailable"));
				this._pump();
				return;
			}
			const url = tileBase + "&downsample=" + tile.downsample +
				"&tile-x=" + tile.x + "&tile-y=" + tile.y;
			tile.handle = gmGet(url, {
				responseType: "arraybuffer",
				headers: options.headers || {},
			}, (err, response) => {
				tile.handle = null;
				tile.loading = false;
				this._inflight = Math.max(0, this._inflight - 1);
				this._pump();
				if (tile.removed || generation !== this._generation) return;
				if (err || !response || response.status !== 200) {
					tile.failed = true;
					tile.retryAt = Date.now() + Math.min(30000, 1000 * (2 ** tile.tries));
					const retryGeneration = this._generation;
					const status = response && response.status;
					const retryable = !status || status === 429 || status >= 500;
					if (retryable && tile.tries < 3) setTimeout(() => {
						if (retryGeneration === this._generation && this._map) this._update();
					}, tile.retryAt - Date.now());
					else if (!retryable) tile.tries = 3;
					if (tile.owner) { this._pruneStaleTiles(tile.owner); return; }
					this._pruneStaleTiles();
					this._notify(err || new Error("Vexcel HTTP " + (response && response.status)));
					return;
				}
				const blob = new Blob([response.response], { type: "image/jpeg" });
				tile.objectUrl = URL.createObjectURL(blob);
				tile.img.onload = () => {
					if (tile.removed) return;
					tile.loaded = true;
					this._setTileOwner(tile, tile.owner);
					tile.img.style.opacity = "1";
					if (tile.owner) { this._pruneStaleTiles(tile.owner); return; }
					this._clearFrameTransition(true);
					this._pruneStaleTiles();
					this._notify();
				};
				tile.img.onerror = () => {
					if (tile.removed) return;
						tile.failed = true;
						tile.retryAt = Date.now() + Math.min(30000, 1000 * (2 ** tile.tries));
						if (tile.objectUrl) { URL.revokeObjectURL(tile.objectUrl); tile.objectUrl = null; }
					tile.tries = 3;
					if (tile.owner) { this._pruneStaleTiles(tile.owner); return; }
					this._pruneStaleTiles();
					this._notify(new Error("Vexcel decode failed"));
				};
				tile.img.src = tile.objectUrl;
			});
		},

		_setTileOwner(tile, owner) {
			tile.owner = owner || null;
			const prefix = owner ? "dw-vex-neighbour-tile" : "dw-vex-warp-tile";
			tile.root.className = prefix + (tile.loaded ? " " + prefix + "-loaded" : "");
		},

		_removeTile(key, tile, tiles = this._tiles) {
			tile.removed = true;
			if (tile.handle) {
				gmCancel(tile.handle);
				tile.handle = null;
				if (tile.loading) this._inflight = Math.max(0, this._inflight - 1);
			}
			if (tile.objectUrl) URL.revokeObjectURL(tile.objectUrl);
			if (tile.root && tile.root.parentNode) tile.root.parentNode.removeChild(tile.root);
			tiles.delete(key);
		},

		_clearTiles() {
			this._queue = [];
			this._requiredTiles = null;
			for (const [key, tile] of [...this._tiles]) this._removeTile(key, tile);
			this._inflight = 0;
		},

		_cancelProjectionRequests() {
			for (const handle of [this._centerHandle, this._panHandle, this._routeHandle]) {
				if (handle && typeof handle.abort === "function") handle.abort();
				else gmCancel(handle);
			}
			this._centerHandle = null;
			this._panHandle = null;
			this._routeHandle = null;
		},

		_cancelInteractionRequests() {
			this._interactionQueue = [];
			this._routeTouch = null;
			this._suppressRouteTouchClick = null;
			if (this._interactionHandle && typeof this._interactionHandle.abort === "function") {
				this._interactionHandle.abort();
			}
			this._interactionHandle = null;
			this._pendingRouteDraw = null;
			if (this._drag && this._drag.handle) {
				this._drag.handle.classList.remove("dw-vex-route-handle--dragging");
			}
			this._drag = null;
		},

		_notify(error) {
			let loaded = 0, pending = 0;
			const currentTiles = this._requiredTiles
				? [...this._requiredTiles].map((key) => this._tiles.get(key)).filter(Boolean)
				: [...this._tiles.values()];
			for (const tile of currentTiles) {
				if (tile.loaded) loaded++;
				else if (!tile.failed) pending++;
			}
			if (this._routeSvg) this._routeSvg.classList.toggle("dw-vex-route--exact", this._routeExact);
			if (this._routeSvg) this._routeSvg.classList.toggle(
				"dw-vex-route--progressive", this._routeProgressive);
			if (this._neighbours.size) this._updateNeighbourClips();
			if (!options.onStatus) return;
			options.onStatus({
				loaded, pending, error: error || null, frame: this._frame,
				painted: this.getLoadedTileCount(), zoomOutStopped: this._zoomOutStopped,
				routeExact: this._routeExact, routeError: this._routeError,
				routeProgress: this._routeProgress,
			});
		},
	});

	return new PerspectiveLayer();
}
