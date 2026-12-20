import { createTerrainSource, surveysAt, TERRAIN_BOUNDS, TERRAIN_ZOOM } from "./source.js";
import { hasGround, prepareTracks, renderTerrain, showTracks } from "./relief.js";
import { elevationPng, reliefPng } from "./mapbox.js";
import { dwRegisterMbLayer, dwUnregisterMbLayer } from "../bridge/mapbox-tile-bridge.js";
import { makePanel } from "./panel.js";
import { aerialsAt } from "./aerial.js";
import { hasSheet } from "./sheet.js";
import { syncComparison, clearComparison, comparisonStatus, referenceSurvey } from "./comparison.js";

// The planner owns the camera. Both renderers share the same terrain source.
export class LidarProvider {
	create() {
		const settings = {
			survey: "latest", azimuth: 315, altitude: 35, exaggeration: 1,
			mode: "shade", tracks: false, opacity: 100,
			comparison: "none", aerial: "", reference: "", blend: 65, hideRoads: false, sheetVersion: 0,
		};
		const source = createTerrainSource();
		const terrain = { bounds: TERRAIN_BOUNDS, minzoom: 12, maxzoom: TERRAIN_ZOOM };
		const [west, south, east, north] = terrain.bounds;
		const bounds = L.latLngBounds([south, west], [north, east]);
		const tiles = new Map();
		let panel, lookup, photoLookup, observer, paintFrame, map, reload;
		let active = false;
		let warning = "";
		const in3d = () => map?.getContainer().classList.contains("dw-3d-active");
		const pending = new Set();
		const touch = L.Browser.mobile || globalThis.matchMedia?.("(pointer: coarse)").matches;
		let dragging = false, speedLimit;

		function startDrag() {
			if (!map.hasLayer(grid)) return;
			dragging = true;
			// Leaflet samples delivery time, not finger time. Events delivered
			// together after a stall can otherwise fling the map kilometres.
			// No coast during loading; once ready keep normal flicks up to 96px.
			// Leaflet distance = speed² / (2 * deceleration * ease).
			const opts = map.options;
			const distance = grid.isLoading() || pending.size ? 0 : 96;
			const cap = Math.sqrt(2 * distance * opts.inertiaDeceleration * opts.easeLinearity);
			if (opts.inertia && cap < opts.inertiaMaxSpeed) {
				speedLimit = { previous: opts.inertiaMaxSpeed, cap };
				opts.inertiaMaxSpeed = cap;
			}
		}
		function endDrag() {
			dragging = false;
			if (pending.size) paintFrame ??= requestAnimationFrame(paint);
		}
		function restoreSpeed() {
			if (speedLimit && map.options.inertiaMaxSpeed === speedLimit.cap)
				map.options.inertiaMaxSpeed = speedLimit.previous;
			speedLimit = null;
		}

		function status() {
			if (!map) return;
			// A downloaded tile is still loading until its first paint.
			const waiting = [...tiles.values()].filter(t => t.done && !t.error).length;
			const failed = [...tiles.values()].some(t => t.error);
			const visible = [...tiles.values()].filter(t => t.covered);
			let text = "";
			if (map.getContainer().classList.contains("dw-vex-perspective-active")) return panel.hint("Return to the flat map to explore LiDAR.");
			if (!bounds.intersects(map.getBounds())) return panel.hint("Outside Queensland coverage.");
			if (map.getZoom() < terrain.minzoom) return panel.hint(`Zoom in to level ${terrain.minzoom} to load terrain.`);
			else if (in3d() && warning) return panel.status(warning, warning.includes("failed"));
			else if (waiting) text = `Loading terrain · ${waiting} tiles left`;
			else if (failed) text = "Some tiles failed. Retry or choose another survey.";
			else if (tiles.size && !visible.length) return panel.hint("No heights here. Try another survey.");
			else if (settings.tracks && map.getZoom() < terrain.maxzoom) text = `Zoom in to level ${terrain.maxzoom} for possible benches.`;
			else if (visible.length) text = `Grid spacing ≈ ${visible[0].data.step.toFixed(1)} m`;
			const extra = comparisonStatus(tiles.values());
			panel.status(extra || text, failed || extra.includes("failed"));
		}

		// Changing sunlight or relief should not reload a single height tile.
		// Budget the work over frames and discard tiles panned away since input.
		function paint() {
			paintFrame = null;
			if (dragging) return;
			const start = performance.now();
			for (const canvas of pending) {
				pending.delete(canvas);
				const tile = tiles.get(canvas);
				if (!tile?.data) continue;
				try {
					// Show the ground immediately and add marks when ready.
					if (!tile.analysis && showTracks(settings, tile.resources, tile.data.step)) {
						tile.analysis = prepareTracks(tile.data, tile.abort.signal);
						tile.analysis?.then(() => {
							tile.analysis = null;
							if (!tile.abort.signal.aborted && settings.tracks) enqueue(canvas);
						});
					}
					const draw = tile.analysis ? { ...settings, tracks: false } : settings;
					const rgba = renderTerrain(tile.data, draw, false, tile.resources);
					canvas.getContext("2d").putImageData(new ImageData(rgba, 256, 256), 0, 0);
					tile.done?.(null, canvas);
				} catch (err) {
					tile.error = true;
					tile.done?.(err, canvas);
				}
				tile.done = null;
				if (touch || performance.now() - start >= 9) break;
			}
			if (pending.size) paintFrame ??= requestAnimationFrame(paint);
			status();
		}
		function enqueue(canvas) {
			pending.add(canvas);
			if (!dragging) paintFrame ??= requestAnimationFrame(paint);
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
					tile.covered = hasGround(data);
					if (!tile.covered) {
						// The new canvas is already clear. Finish Leaflet's tile
						// without starting comparisons, road lookups or analysis.
						tile.done = null;
						done(null, canvas);
						status();
						return;
					}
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
			bounds, noWrap: true, minZoom: terrain.minzoom, maxNativeZoom: terrain.maxzoom,
			updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 1,
			className: "dw-lidar-grid", pane: "dwLidarPane",
		});
		grid.on("tileunload", e => forget(e.tile));
		grid.on("loading load", status);

		function moved() {
			const enabled = bounds.contains(map.getCenter()) && map.getZoom() >= terrain.minzoom;
			if (terrain.enabled !== enabled) {
				terrain.enabled = enabled;
				if (in3d()) layer.fire("terrainchange");
			}
			status();
		}

		function updateCacheLimit() {
			source.set3dComparison(settings.survey, in3d() && referenceSurvey(settings), map.getSize());
		}
		function sync() {
			if (!map) return;
			const hidden = in3d() || map.getContainer().classList.contains("dw-vex-perspective-active");
			updateCacheLimit();
			map.getContainer().classList.toggle("dw-lidar-sheet", !hidden && settings.comparison === "sheet");
			if (hidden) grid.remove();
			else if (!map.hasLayer(grid)) grid.addTo(map);
			status();
		}
		function report(text) {
			if (!in3d() || warning.includes("failed")) return;
			warning = text;
			status();
		}
		function refresh(key) {
			const current = { ...settings };
			terrain.exaggeration = current.exaggeration;
			layer.options.opacity = current.opacity / 100;
			if (key !== "opacity") {
				warning = "";
				dwUnregisterMbLayer(layer);
				dwRegisterMbLayer(layer, (z, x, y, signal) =>
					reliefPng(map, source, { z, x, y }, current, signal, report));
			}
			if (!terrain._dwMbKey || key === "survey" || key === "retry") {
				dwUnregisterMbLayer(terrain);
				dwRegisterMbLayer(terrain, async (z, x, y, signal) => {
					try {
						const png = await elevationPng(await source.load({ z, x, y }, current.survey, signal));
						if (!png && !signal.aborted) report("Partial coverage · some heights unavailable");
						return png;
					} catch (err) {
						if (!signal.aborted) report("Terrain tile failed · retry or choose another survey");
						throw err;
					}
				});
			}
			if (in3d()) layer.fire("terrainchange");
		}
		function change(key, value) {
			if (key === "comparison" && value !== "aerial" && photoLookup) {
				photoLookup.abort();
				photoLookup = null;
				panel?.photoBusy(false);
			}
			settings[key] = value;
			if (key === "survey" && active) map?.fire("dw:lidar-elevation");
			if (key === "comparison" || key === "reference" || key === "survey") sync();
			if (key === "opacity") grid.setOpacity(value / 100);
			else if (key === "survey") {
				if (map.hasLayer(grid)) grid.redraw();
			} else for (const [canvas, tile] of tiles) if (tile.covered) {
				syncComparison(map, source, tile, settings, () => enqueue(canvas));
				enqueue(canvas);
			}
			if (key !== "opacity") clearTimeout(reload);
			// Coalesce slider input before invalidating Mapbox tiles.
			if (in3d() && ["blend", "azimuth", "altitude", "exaggeration"].includes(key))
				reload = setTimeout(() => refresh(key), 100);
			else refresh(key);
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
			const centre = map.getCenter();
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
			const centre = map.getCenter();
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
			options: { pane: grid.options.pane, maxNativeZoom: terrain.maxzoom },
			_dwMbTerrain: terrain,
			_dwMb3DReloadOn: ["terrainchange"],
			// Route tooling reads the survey shown on the map, not a hidden copy.
			getRouteTerrain() {
				if (!active) return null;
				return {
					source, survey: settings.survey,
					label: settings.survey === "latest" ? "Service mosaic" : settings.surveyLabel || settings.survey,
				};
			},
			onAdd(m) {
				map = m;
				active = true;
				// The layer picker raises basemaps inside tilePane (200). Keep
				// terrain above that whole pane but below routes and labels.
				if (!m.getPane("dwLidarPane")) {
					const pane = m.createPane("dwLidarPane");
					pane.style.zIndex = "210"; // below roads (225) and labels (250)
					pane.style.pointerEvents = "none";
				}
				m.getContainer().classList.add("dw-lidar-open");
				panel = makePanel(map, settings, {
					change, listSurveys, listPhotos, retry: () => in3d() ? refresh("retry") : grid.redraw(),
					remove: () => this.remove(),
				}, source);
				map.on("dw:sheetchange", sheetChanged);
				refresh("survey");
				sheetChanged();
				observer = new MutationObserver(sync);
				observer.observe(map.getContainer(), { attributes: true, attributeFilter: ["class"] });
				map.on("moveend", moved);
				if (touch) map.on({ dragstart: startDrag, dragend: endDrag, moveend: restoreSpeed });
				map.on("resize", updateCacheLimit);
				moved();
				sync();
				m.fire("dw:lidar-elevation");
			},
			onRemove(m) {
				active = false;
				observer.disconnect();
				m.getContainer().classList.remove("dw-lidar-open", "dw-lidar-sheet");
				m.off("moveend", moved);
				if (touch) m.off({ dragstart: startDrag, dragend: endDrag, moveend: restoreSpeed });
				restoreSpeed();
				dragging = false;
				m.off("resize", updateCacheLimit);
				m.off("dw:sheetchange", sheetChanged);
				lookup?.abort();
				photoLookup?.abort();
				map = null;
				clearTimeout(reload);
				dwUnregisterMbLayer(layer);
				dwUnregisterMbLayer(terrain);
				grid.remove();
				for (const canvas of tiles.keys()) forget(canvas);
				cancelAnimationFrame(paintFrame);
				paintFrame = null;
				panel.remove();
				panel = null;
				source.clear();
				m.fire("dw:lidar-elevation");
			},
		});
		const layer = new Layer();
		return layer;
	}
}
