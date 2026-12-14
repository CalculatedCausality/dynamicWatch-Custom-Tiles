import { createTerrainSource, surveysAt } from "./source.js";
import { renderTerrain } from "./relief.js";
import { openExplorer } from "./explorer.js";
import { makePanel } from "./panel.js";
import { aerialsAt } from "./aerial.js";
import { hasSheet } from "./sheet.js";
import { syncComparison, clearComparison, comparisonStatus } from "./comparison.js";

// A single layer owns both views. In the explorer the flat grid is removed,
// so it cannot compete for requests or show a different survey underneath.
export class LidarProvider {
	create() {
		const settings = {
			survey: "latest", azimuth: 315, altitude: 35, exaggeration: 1,
			mode: "shade", tracks: false, opacity: 100,
			comparison: "none", aerial: "", reference: "", blend: 65, hideRoads: false, sheetVersion: 0,
		};
		const source = createTerrainSource();
		const bounds = L.latLngBounds([-29.25, 137.8], [-9, 154]);
		const tiles = new Map();
		let explorer, panel, lookup, photoLookup, observer, paintFrame, map;
		const pending = new Set();

		function status() {
			if (!map || explorer) return;
			const waiting = [...tiles.values()].filter(t => !t.data && !t.error).length;
			const failed = [...tiles.values()].some(t => t.error);
			const visible = [...tiles.values()].filter(t => t.covered);
			let text = "";
			if (blocked()) text = "Return to the flat map to explore LiDAR.";
			else if (!bounds.intersects(map.getBounds())) text = "Outside Queensland coverage.";
			else if (map.getZoom() < 12) text = "Zoom in to level 12 to load terrain.";
			else if (waiting) text = `Loading terrain · ${waiting} tiles left`;
			else if (failed) text = "Some tiles failed. Retry or choose another survey.";
			else if (tiles.size && !visible.length) text = "No heights here. Try another survey.";
			else if (settings.tracks && map.getZoom() < 17) text = "Zoom in to level 17 for possible benches.";
			else if (visible.length) text = `Grid spacing ≈ ${visible[0].data.step.toFixed(1)} m`;
			const extra = comparisonStatus(tiles.values());
			panel.status(extra || text, failed || extra.includes("failed"));
		}

		// Changing sunlight or relief should not reload a single height tile.
		// Budget the work over frames and discard tiles panned away since input.
		function paint() {
			paintFrame = null;
			const start = performance.now();
			for (const canvas of pending) {
				pending.delete(canvas);
				const tile = tiles.get(canvas);
				if (!tile?.data) continue;
				try {
					const rgba = renderTerrain(tile.data, settings, false, tile.resources);
					canvas.getContext("2d").putImageData(new ImageData(rgba, 256, 256), 0, 0);
					// Coverage depends on the height tile, never the lighting.
					tile.covered ??= rgba.some((v, i) => i % 4 === 3 && v);
					tile.done?.(null, canvas);
				} catch (err) {
					tile.error = true;
					tile.done?.(err, canvas);
				}
				tile.done = null;
				if (performance.now() - start >= 9) break;
			}
			if (pending.size) paintFrame ??= requestAnimationFrame(paint);
			status();
		}
		function enqueue(canvas) {
			pending.add(canvas);
			paintFrame ??= requestAnimationFrame(paint);
		}
		function forget(canvas) {
			const tile = tiles.get(canvas);
			if (tile) {
				tile.abort.abort();
				clearComparison(tile);
			}
			tiles.delete(canvas);
			pending.delete(canvas);
		}
		const Grid = L.GridLayer.extend({
			createTile(coords, done) {
				const canvas = document.createElement("canvas");
				canvas.width = canvas.height = 256;
				const tile = { x: coords.x, y: coords.y, z: coords.z, abort: new AbortController(), done };
				tiles.set(canvas, tile);
				source.load(coords, settings.survey, tile.abort.signal).then(data => {
					if (tile.abort.signal.aborted) return;
					tile.data = data;
					syncComparison(map, source, tile, settings, () => enqueue(canvas));
					enqueue(canvas);
				}).catch(err => {
					if (tile.abort.signal.aborted) return;
					tile.error = true;
					done(err, canvas);
					status();
				});
				return canvas;
			},
		});
		const grid = new Grid({
			bounds, noWrap: true, minZoom: 12, maxNativeZoom: 17,
			updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 1,
			className: "dw-lidar-grid", pane: "dwLidarPane",
		});
		grid.on("tileunload", e => forget(e.tile));
		grid.on("loading load", status);

		function blocked() {
			const classes = map.getContainer().classList;
			return classes.contains("dw-3d-active") || classes.contains("dw-vex-perspective-active");
		}
		function sync() {
			if (!map) return;
			const hidden = blocked();
			if (hidden && explorer) return close3d();
			map.getContainer().classList.toggle("dw-lidar-sheet", !hidden && settings.comparison === "sheet");
			map.getContainer().classList.toggle("dw-lidar-3d", !!explorer);
			panel.block(hidden);
			if (hidden || explorer) grid.remove();
			else if (!map.hasLayer(grid)) grid.addTo(map);
			status();
		}
		function close3d() {
			const old = explorer;
			explorer = null;
			old?.destroy(!blocked());
			panel.set3d(false);
			sync();
		}
		function toggle3d() {
			if (explorer) return close3d();
			if (blocked()) return;
			if (!bounds.contains(map.getCenter())) return panel.status("Centre the map in Queensland first.");
			grid.remove();
			try {
				panel.set3d(true);
				explorer = openExplorer({
					map, source, settings: { ...settings }, onClose: close3d,
					onStatus: (text, failed) => panel?.status(text, failed),
				});
				sync();
			} catch (err) {
				close3d();
				panel.status(`3D unavailable: ${err.message}`);
			}
		}
		function change(key, value) {
			settings[key] = value;
			if (key === "comparison") sync();
			if (key === "opacity") grid.setOpacity(value / 100);
			else if (explorer) explorer.update({ ...settings });
			else if (key === "survey") {
				if (map.hasLayer(grid)) grid.redraw();
			} else for (const [canvas, tile] of tiles) if (tile.data) {
				syncComparison(map, source, tile, settings, () => enqueue(canvas));
				enqueue(canvas);
			}
			status();
		}
		function sheetChanged() {
			panel.sheet(hasSheet(map));
			if (settings.comparison === "sheet") change("sheetVersion", settings.sheetVersion + 1);
		}
		async function listPhotos() {
			photoLookup?.abort();
			photoLookup = new AbortController();
			const { signal } = photoLookup;
			const centre = explorer?.getCenter() ?? map.getCenter();
			panel.photoBusy(true);
			try {
				const found = await aerialsAt(centre.lat, centre.lng, signal);
				if (!signal.aborted) panel.photos(found);
			} catch (_) {
				if (!signal.aborted) panel.photoError();
			} finally {
				if (!signal.aborted) panel.photoBusy(false);
			}
		}
		async function listSurveys() {
			lookup?.abort();
			lookup = new AbortController();
			const { signal } = lookup;
			const centre = explorer?.getCenter() ?? map.getCenter();
			panel.searching(true);
			try {
				const found = await surveysAt(centre.lat, centre.lng, signal);
				if (!signal.aborted) panel.surveys(found);
			} catch (_) {
				if (!signal.aborted) panel.searchError();
			} finally {
				if (!signal.aborted) panel.searching(false);
			}
		}
		const Layer = L.Layer.extend({
			onAdd(m) {
				map = m;
				// The layer picker raises basemaps inside tilePane (200). Keep
				// terrain above that whole pane but below routes and labels.
				if (!m.getPane("dwLidarPane")) {
					const pane = m.createPane("dwLidarPane");
					pane.style.zIndex = "210"; // below roads (225) and labels (250)
					pane.style.pointerEvents = "none";
				}
				m.getContainer().classList.add("dw-lidar-open");
				panel = makePanel(map, settings, {
					change, toggle3d, listSurveys, listPhotos, retry: () => explorer ? explorer.retry() : grid.redraw(),
					remove: () => this.remove(),
				});
				map.on("dw:sheetchange", sheetChanged);
				sheetChanged();
				observer = new MutationObserver(sync);
				observer.observe(map.getContainer(), { attributes: true, attributeFilter: ["class"] });
				map.on("moveend", status);
				sync();
			},
			onRemove(m) {
				observer.disconnect();
				m.getContainer().classList.remove("dw-lidar-open", "dw-lidar-sheet", "dw-lidar-3d");
				m.off("moveend", status);
				m.off("dw:sheetchange", sheetChanged);
				lookup?.abort();
				photoLookup?.abort();
				map = null;
				explorer?.destroy(false);
				explorer = null;
				grid.remove();
				for (const canvas of tiles.keys()) forget(canvas);
				cancelAnimationFrame(paintFrame);
				paintFrame = null;
				panel.remove();
				panel = null;
				source.clear();
			},
		});
		return new Layer();
	}
}
