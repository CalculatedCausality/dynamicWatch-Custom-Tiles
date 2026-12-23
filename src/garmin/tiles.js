import { requestQueue } from "../lidar/request.js";
import { createTerrainSource, TERRAIN_BOUNDS, TERRAIN_ZOOM } from "../lidar/source.js";
import { hasGround, prepareTracks, renderTerrain } from "../lidar/relief.js";
import { tileToBBox4326 } from "../utils/tile-geometry.js";
import { parentTile, visibleGrid } from "./grid.js";

export const lidar = {
	id: "lidar", label: "QLD LiDAR", minZoom: 12, maxZoom: TERRAIN_ZOOM,
	credit: "State of Queensland (CC BY-NC)",
};

const rasters = requestQueue({
	name: "Map tile", limit: 5, timeout: 20000, abortError: () => new DOMException("Cancelled", "AbortError"),
});

export async function raster(layer, tile, signal) {
	const url = new URL(layer.url(tile));
	const bytes = await rasters.get(url.origin + url.pathname, url.searchParams, r => r.response, signal, "arraybuffer");
	const image = await createImageBitmap(new Blob([bytes]));
	if (image.width !== 256 || image.height !== 256) {
		image.close();
		throw new Error("Unexpected tile dimensions");
	}
	return image;
}

export async function terrain(source, tile, settings, signal) {
	const { minLon, minLat, maxLon, maxLat } = tileToBBox4326(tile.z, tile.x, tile.y);
	const [west, south, east, north] = TERRAIN_BOUNDS;
	if (maxLon < west || minLon > east || maxLat < south || minLat > north) return null;
	const data = await source.load(tile, settings.survey, signal);
	if (signal.aborted || !hasGround(data)) return null;
	if (settings.tracks) await prepareTracks(data, signal);
	if (signal.aborted) return null;
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 256;
	canvas.getContext("2d").putImageData(new ImageData(renderTerrain(data, settings), 256, 256), 0, 0);
	return canvas;
}

// A native tile may be removed before its image finishes. Track destinations by
// element, and requests by source tile so overzoomed siblings share a download.
export function makeTiles(pane, report) {
	const source = createTerrainSource();
	const jobs = new Map();
	let layers = [], settings, frame, grid = [];

	function status() {
		const states = [...jobs.values()].map(j => j.state);
		const zoom = grid[0]?.coords.z;
		const min = Math.max(...layers.map(l => l.minZoom));
		let note = "";
		if (layers.length && !grid.length) note = "No map tiles found. Try Garmin’s Google map.";
		else if (states.includes("error")) note = "Some tiles didn’t load.";
		else if (zoom < min) note = `Zoom in to level ${min} to see all selected layers.`;
		else if (states.includes("loading")) note = "Loading tiles…";
		else if (states.includes("gap")) note = "No survey heights in parts of this view.";
		else if (layers.includes(lidar) && settings.tracks && zoom < TERRAIN_ZOOM)
			note = `Zoom in to level ${TERRAIN_ZOOM} for Lost Tracks.`;
		report(note, states.includes("error"));
	}

	function paint(job) {
		for (const [canvas, crop] of job.targets) {
			if (!job.image || !canvas.isConnected) continue;
			canvas.getContext("2d").drawImage(job.image, ...crop, 0, 0, 256, 256);
		}
		job.targets.clear();
	}

	async function start(job, layer, tile) {
		const signal = job.controller.signal;
		try {
			const image = await (layer === lidar ? terrain(source, tile, settings, signal) : raster(layer, tile, signal));
			if (signal.aborted) { image?.close?.(); return; }
			job.image = image;
			job.state = image ? "ready" : "gap";
			paint(job);
		} catch {
			if (signal.aborted) return;
			job.state = "error";
		}
		status();
	}

	function discard(job) {
		job.controller.abort();
		job.image?.close?.();
		for (const canvas of job.canvases.values()) canvas.remove();
	}

	function sync() {
		frame = null;
		grid = layers.length ? visibleGrid(pane) : [];
		const needed = new Map();
		for (const { el, coords } of grid) layers.forEach((layer, index) => {
			if (coords.z < layer.minZoom) return;
			const { tile, crop } = parentTile(coords, layer.maxZoom);
			const key = `${layer.id}/${tile.z}/${tile.x}/${tile.y}` +
				(layer === lidar ? JSON.stringify(settings) : "");
			if (!needed.has(key)) needed.set(key, { layer, index, tile, rows: new Map() });
			needed.get(key).rows.set(el, crop);
		});
		for (const [key, job] of jobs) {
			if (needed.has(key)) continue;
			discard(job);
			jobs.delete(key);
		}
		for (const [key, { layer, index, tile, rows }] of needed) {
			let job = jobs.get(key);
			if (!job) {
				job = { controller: new AbortController(), canvases: new Map(), targets: new Map(), state: "loading" };
				jobs.set(key, job);
				start(job, layer, tile);
			}
			for (const [el, canvas] of job.canvases) {
				if (rows.has(el)) continue;
				canvas.remove();
				job.targets.delete(canvas);
				job.canvases.delete(el);
			}
			for (const [el, crop] of rows) {
				let canvas = job.canvases.get(el);
				if (!canvas) {
					canvas = document.createElement("canvas");
					canvas.className = "gc-custom-tile";
					canvas.width = canvas.height = 256;
					canvas.setAttribute("aria-hidden", "true");
					canvas.style.cssText = "position:absolute;pointer-events:none;left:0;top:0;max-width:none";
					job.canvases.set(el, canvas);
				}
				const style = el.style;
				Object.assign(canvas.style, {
					width: style.width, height: style.height, transform: style.transform,
					left: style.left || "0px", top: style.top || "0px", zIndex: String(index + 1),
					opacity: layer.id === "qld-parks" ? "0.5" : "1",
				});
				if (canvas.parentNode !== el.parentNode) el.parentNode.append(canvas);
				const area = crop.join(",");
				if (canvas.dataset.area !== area) {
					canvas.dataset.area = area;
					job.targets.set(canvas, crop);
				}
			}
			if (job.image) paint(job);
		}
		status();
	}
	const schedule = () => { if (layers.length) frame ??= requestAnimationFrame(sync); };
	const changes = new MutationObserver(records => {
		if (records.some(r => !r.target.matches(".gc-custom-tile"))) schedule();
	});
	changes.observe(pane, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "style"] });
	changes.observe(pane.parentElement, { attributes: true, attributeFilter: ["style"] });
	const resize = new ResizeObserver(schedule);
	resize.observe(pane.closest(".leaflet-container"));
	return {
		update(selected, options) {
			layers = selected;
			settings = options;
			cancelAnimationFrame(frame);
			sync();
		},
		retry() {
			for (const [key, job] of jobs) if (job.state === "error") { discard(job); jobs.delete(key); }
			schedule();
		},
		destroy() {
			changes.disconnect();
			resize.disconnect();
			cancelAnimationFrame(frame);
			for (const job of jobs.values()) discard(job);
			jobs.clear();
			source.clear();
		},
	};
}
