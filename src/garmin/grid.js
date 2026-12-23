// Garmin bundles Leaflet privately. Use the grid it has already positioned;
// no second map, React internals, route coordinates or page-world injection.
export function coordinates(src) {
	let url;
	try { url = new URL(src); } catch { return null; }
	if (url.protocol !== "https:") return null;
	const q = url.searchParams;
	let xyz;
	if (url.hostname === "maps.googleapis.com" && url.pathname === "/maps/vt") {
		xyz = q.get("pb")?.match(/!1i(\d+)!2i(\d+)!3i(\d+)(?:!|$)/)?.slice(1);
	}
	if (!xyz && ["z", "x", "y"].every(k => /^\d+$/.test(q.get(k))))
		xyz = ["z", "x", "y"].map(k => q.get(k));
	if (!xyz) {
		xyz = url.pathname.match(/\/(\d+)\/(\d+)\/(\d+)(?:\.(?:png|jpg|webp))?$/i)?.slice(1);
		if (xyz && /\/MapServer\/tile\//i.test(url.pathname)) [xyz[1], xyz[2]] = [xyz[2], xyz[1]];
	}
	if (!xyz) return null;
	const [z, x, y] = xyz.map(Number);
	return z <= 24 && x < 2 ** z && y < 2 ** z ? { z, x, y } : null;
}

export function parentTile({ z, x, y }, maxZoom) {
	const scale = 2 ** Math.max(0, z - maxZoom);
	const size = 256 / scale;
	return {
		tile: { z: Math.min(z, maxZoom), x: Math.floor(x / scale), y: Math.floor(y / scale) },
		crop: [(x % scale) * size, (y % scale) * size, size, size],
	};
}

export function visibleGrid(pane) {
	const view = pane.closest(".leaflet-container")?.getBoundingClientRect();
	if (!pane.isConnected || !view?.width || !view.height) return [];
	// Only mirror the first (base) layer. The popularity heatmap may have its
	// own tile grid and must remain above ours. Leaflet scales the entire level.
	const base = pane.querySelector(":scope > .leaflet-layer");
	const grid = [];
	for (const el of base?.querySelectorAll(".leaflet-tile-container > .leaflet-tile") || []) {
		const rect = el.getBoundingClientRect();
		if (!rect.width || !rect.height || rect.right <= view.left || rect.left >= view.right ||
			rect.bottom <= view.top || rect.top >= view.bottom) continue;
		const img = el.matches("img") ? el : el.querySelector("img");
		const coords = coordinates(img?.src);
		if (!coords) continue;
		const dx = (view.left + view.width / 2 - rect.left) / rect.width;
		const dy = (view.top + view.height / 2 - rect.top) / rect.height;
		const n = 2 ** coords.z;
		grid.push({
			el, coords, distance: Math.hypot(dx - 0.5, dy - 0.5),
			lng: (coords.x + dx) / n * 360 - 180,
			lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * (coords.y + dy) / n))) * 180 / Math.PI,
		});
	}
	return grid.sort((a, b) => a.distance - b.distance);
}
