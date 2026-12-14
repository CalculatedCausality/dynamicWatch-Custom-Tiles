import { terrainRenderer } from "./gl.js";
import { renderTerrain } from "./relief.js";
import { syncComparison, clearComparison, comparisonStatus } from "./comparison.js";

const DETAIL = 17;
const clamp = (x, low, high) => Math.max(low, Math.min(x, high));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Keep the camera in projected pixels at z17. Only change the sample
// spacing when zooming, never the ground under the centre of the screen.
export function openExplorer({ map, source, settings, onClose, onStatus }) {
	const container = map.getContainer();
	const canvas = document.createElement("canvas");
	canvas.className = "dw-lidar-explorer";
	canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:1000;touch-action:none;cursor:grab;outline:none";
	canvas.tabIndex = 0;
	canvas.setAttribute("aria-label", "LiDAR terrain. Drag to orbit, right-drag or arrow keys to pan, plus or minus to zoom, Escape to return.");
	const renderer = terrainRenderer(canvas);
	const camera = map.project(map.getCenter(), DETAIL);
	const extent = L.bounds(map.project([-9, 137.8], DETAIL), map.project([-29.25, 154], DETAIL));
	let span = clamp(440 * 2 ** (DETAIL - map.getZoom()), 80, 16384);
	let bearing = 0, tilt = Math.PI / 4, centre = null;
	let raf, idle, moving = false, closed = false, dirty = true;
	let lastFrame, slowFrames = 0, preview = false, settleDelay = 160;
	let width, height;
	let zoom, tiles = new Map(), previous = null;
	const fingers = new Map();
	const scale = z => 2 ** (DETAIL - z);
	const step = () => 40075016.68557849 / (256 * 2 ** DETAIL) *
		Math.cos(map.unproject(camera, DETAIL).lat * Math.PI / 180);
	const aspect = () => height / width;
	function dispose(tile) {
		tile.abort.abort();
		clearComparison(tile);
		renderer.release(tile);
	}
	function discardPrevious() {
		previous?.tiles.forEach(dispose);
		previous = null;
	}
	function requestDraw() {
		if (!closed) raf ??= requestAnimationFrame(draw);
	}
	function compare(tile) {
		syncComparison(map, source, tile, settings, () => {
			tile.repaint = true;
			requestDraw();
		});
	}
	function request(tile) {
		source.load(tile, settings.survey, tile.abort.signal).then(data => {
			if (tile.abort.signal.aborted) return;
			tile.data = data;
			tile.empty = !data.heights.some(Number.isFinite);
			if (!tile.empty) compare(tile);
			tile.repaint = !tile.empty;
			requestDraw();
		}).catch(() => {
			if (!tile.abort.signal.aborted) {
				tile.error = true;
				requestDraw();
			}
		});
	}
	function refresh() {
		dirty = false;
		const cos = Math.abs(Math.cos(bearing)), sin = Math.abs(Math.sin(bearing));
		const height = span * aspect() / Math.cos(tilt);
		const w = span * cos + height * sin, h = span * sin + height * cos;
		// Use coarser tiles when looking far across a hillside. Hysteresis
		// keeps orbiting near a level boundary from thrashing the network.
		const width = Math.max(w, h);
		const ratio = width / (256 * scale(zoom));
		const z = ratio >= 1.45 && ratio <= 3.65 ? zoom :
			clamp(DETAIL - Math.ceil(Math.log2(width / 800)), 12, DETAIL);
		if (zoom !== z) {
			if ([...tiles.values()].some(t => t.tint)) {
				discardPrevious();
				previous = { tiles, zoom };
				for (const t of tiles.values()) if (!t.tint) t.abort.abort();
			} else tiles.forEach(dispose);
			zoom = z;
			tiles = new Map();
		}
		const size = 256 * scale(z), cx = camera.x / size, cy = camera.y / size;
		const dx = Math.min(2, w / size / 2 + 0.24), dy = Math.min(2, h / size / 2 + 0.24);
		const next = new Map(), visible = [];
		for (let y = Math.floor(cy - dy); y <= cy + dy; y++) {
			for (let x = Math.floor(cx - dx); x <= cx + dx; x++) {
				const key = `${x}/${y}`;
				const tile = tiles.get(key) || { x, y, z, abort: new AbortController() };
				tiles.delete(key);
				visible.push(tile);
			}
		}
		tiles.forEach(dispose);
		// Paint from the centre out, even when all heights arrive together
		// from cache. Preserve the request order for newly exposed ground.
		const dist = t => Math.hypot(t.x + 0.5 - cx, t.y + 0.5 - cy);
		for (const tile of visible.sort((a, b) => dist(a) - dist(b))) {
			next.set(`${tile.x}/${tile.y}`, tile);
			if (!tile.requested) {
				tile.requested = true;
				request(tile);
			}
		}
		tiles = next;
	}
	function centreSample(set, level) {
		const x = camera.x / scale(level), y = camera.y / scale(level);
		const tile = set.get(`${Math.floor(x / 256)}/${Math.floor(y / 256)}`);
		if (!tile?.tint) return null;
		const { heights, width } = tile.data;
		const value = heights[(16 + Math.round(y % 256)) * width + 16 + Math.round(x % 256)];
		return Number.isFinite(value) ? value : null;
	}
	// Only trade resolution for speed during sustained slow gestures. Keep
	// CSS pixels, camera coordinates and tile selection at the original size.
	function motionQuality(time) {
		if (moving) {
			const elapsed = time - lastFrame;
			// Keep a longer grace period during stutters. Shorten it gradually
			// as the preview catches up, without switching meshes mid-gesture.
			if (elapsed > 0) settleDelay = clamp(Math.max(elapsed * 3, settleDelay - 10), 90, 160);
			slowFrames = elapsed > 25 && elapsed < 160 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
			lastFrame = time;
			if (slowFrames >= 2) preview = true;
		} else if (!moving) {
			lastFrame = undefined;
			settleDelay = 160;
			slowFrames = 0;
			preview = false;
		}
		const ratio = preview ? 0.5 : 1;
		const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
		if (canvas.width !== w) canvas.width = w;
		if (canvas.height !== h) canvas.height = h;
	}
	function draw(time) {
		raf = null;
		if (closed) return;
		motionQuality(time);
		if (dirty) refresh();
		const start = performance.now();
		let pending = 0, failed = 0, ready = 0;
		for (const tile of tiles.values()) {
			if (tile.repaint && performance.now() - start < (moving ? 5 : 9)) {
				tile.repaint = false;
				renderer.upload(tile, renderTerrain(tile.data, settings, true, tile.resources));
			}
			if (tile.repaint) requestDraw();
			if (tile.error) failed++;
			else if (tile.tint) ready++;
			else if (!tile.empty) pending++;
		}
		if (!pending) discardPrevious();
		const active = previous ?? { tiles, zoom };
		const unit = step(), factor = scale(active.zoom);
		const h = centreSample(active.tiles, active.zoom);
		if (h != null) centre = h;
		else if (centre == null) {
			for (const t of active.tiles.values()) if (t.tint) {
				centre = t.data.heights.find(Number.isFinite);
				break;
			}
		}
		renderer.draw(active.tiles.values(), {
			x: camera.x / factor, y: camera.y / factor, step: unit * factor,
			span: span * unit, bearing, tilt, centre: centre ?? 0, lift: settings.exaggeration,
			// A queued repaint guarantees a later frame at full resolution.
			moving: moving || raf != null, preview,
		});
		const metres = Math.round(span * unit);
		const info = `${metres >= 1000 ? (metres / 1000).toFixed(1) + " km" : metres + " m"} across` +
			` · ${Math.round((bearing * 180 / Math.PI % 360 + 360) % 360)}°`;
		const state = pending ? `Loading ${pending} tiles` : failed ? `${failed} failed · R to retry` :
			!ready ? "No heights for this area" : settings.tracks && zoom < DETAIL ? "Zoom in for benches" :
				h == null ? "No centre height" : `Centre ${h.toFixed(1)} m`;
		const extra = comparisonStatus(tiles.values());
		onStatus(`${info} · ${extra || state}`, !!failed || extra.includes("failed"));
	}
	function retry() {
		for (const t of tiles.values()) {
			if (t.error) { t.error = false; request(t); }
			else if (t.resources && Object.values(t.resources).some(r => r.failed)) {
				clearComparison(t);
				compare(t);
				t.repaint = true;
			}
		}
		requestDraw();
	}
	function changed(cameraChanged = true) {
		dirty ||= cameraChanged;
		moving = true;
		clearTimeout(idle);
		idle = setTimeout(() => { moving = false; requestDraw(); }, settleDelay);
		requestDraw();
	}
	function pan(dx, dy) {
		const metresPerScreenPixel = span / canvas.clientWidth;
		const x = dx * metresPerScreenPixel, y = dy * metresPerScreenPixel / Math.cos(tilt);
		camera.x = clamp(camera.x - x * Math.cos(bearing) + y * Math.sin(bearing), extent.min.x, extent.max.x);
		camera.y = clamp(camera.y - x * Math.sin(bearing) - y * Math.cos(bearing), extent.min.y, extent.max.y);
	}
	function magnify(ratio) { span = clamp(span * ratio, 40, 16384); }
	function resize() {
		const ratio = Math.min(2, window.devicePixelRatio || 1);
		width = Math.max(1, Math.round(canvas.clientWidth * ratio));
		height = Math.max(1, Math.round(canvas.clientHeight * ratio));
		dirty = true;
		requestDraw();
	}
	function key(event) {
		if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); return; }
		if (event.target !== canvas) return;
		switch (event.key) {
			case "ArrowUp": pan(0, 50); break;
			case "ArrowDown": pan(0, -50); break;
			case "ArrowLeft": pan(50, 0); break;
			case "ArrowRight": pan(-50, 0); break;
			case "+": case "=": magnify(0.75); break;
			case "-": magnify(1.33); break;
			case "n": case "N": bearing = 0; break;
			case "r": case "R": retry(); break;
			default: return;
		}
		event.preventDefault();
		changed();
	}
	canvas.onpointerdown = e => {
		canvas.focus({ preventScroll: true });
		canvas.setPointerCapture(e.pointerId);
		fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		canvas.style.cursor = "grabbing";
	};
	canvas.onpointermove = e => {
		const old = fingers.get(e.pointerId);
		if (!old) return;
		const next = { x: e.clientX, y: e.clientY };
		const dx = next.x - old.x, dy = next.y - old.y;
		fingers.set(e.pointerId, next);
		if (fingers.size === 2) {
			const other = [...fingers.values()].find(p => p !== next);
			pan(dx / 2, dy / 2);
			magnify(Math.max(1, distance(old, other)) / Math.max(1, distance(next, other)));
		} else if (e.buttons & 6 || e.shiftKey) pan(dx, dy);
		else {
			bearing -= dx * 0.007;
			tilt = clamp(tilt + dy * 0.005, 0, 1.12);
		}
		changed();
	};
	canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = e => {
		fingers.delete(e.pointerId);
		if (!fingers.size) canvas.style.cursor = "grab";
	};
	canvas.onwheel = e => {
		e.preventDefault();
		magnify(Math.exp(clamp(e.deltaY * (e.deltaMode ? 0.04 : 0.0015), -1, 1)));
		changed();
	};
	canvas.oncontextmenu = e => e.preventDefault();
	for (const type of ["click", "dblclick", "mousedown", "pointerdown", "pointermove", "touchstart",
		"touchmove", "touchend", "contextmenu", "wheel", "keydown"]) canvas.addEventListener(type, e => e.stopPropagation());
	canvas.onwebglcontextlost = () => { if (!closed) onClose(); };
	document.addEventListener("keydown", key, true);
	container.appendChild(canvas);
	canvas.focus({ preventScroll: true });
	map.on("resize", resize);
	resize();
	return {
		retry,
		getCenter: () => map.unproject(camera, DETAIL),
		update(next) {
			if (next.survey !== settings.survey) {
				discardPrevious();
				tiles.forEach(dispose);
				tiles.clear();
				centre = null;
				dirty = true;
			} else {
				settings = next;
				discardPrevious();
				for (const tile of tiles.values()) if (tile.data && !tile.empty) {
					compare(tile);
					tile.repaint = true;
				}
			}
			settings = next;
			// Sliders can send dozens of updates per second. Use the motion
			// mesh until input settles without rebuilding the viewport.
			changed(false);
		},
		destroy(recentre = true) {
			if (closed) return;
			closed = true;
			cancelAnimationFrame(raf);
			clearTimeout(idle);
			document.removeEventListener("keydown", key, true);
			map.off("resize", resize);
			tiles.forEach(dispose);
			discardPrevious();
			renderer.destroy();
			canvas.remove();
			if (recentre && map._loaded) map.setView(map.unproject(camera, DETAIL),
				clamp(Math.round(DETAIL + Math.log2(440 / span)), 12, 20), { animate: false });
		},
	};
}
