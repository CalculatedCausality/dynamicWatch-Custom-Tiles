const degrees = Math.PI / 180;

// Read just the camera segment. A place pin or directions endpoint elsewhere
// in the URL is not the centre. Ignore Street View, rotations and tilted scenes.
export function camera(path, height) {
	const match = path.match(/\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(z|m)(?:\/|$)/);
	if (!match || !(height > 0)) return null;
	const lat = Number(match[1]), lng = Number(match[2]), scale = Number(match[3]);
	if (Math.abs(lat) > 85.05112878 || Math.abs(lng) > 180) return null;
	// The flat satellite view reports the ground span of the viewport in metres.
	const zoom = match[4] === "z" ? scale :
		Math.log2(40075016.68557849 * Math.cos(lat * degrees) * height / (256 * scale));
	return zoom >= 1 && zoom <= 24 ? { lat, lng, zoom } : null;
}

// Render each source tile once at its own resolution, including beyond native
// zoom. Cut at the poles and wrap service columns across the date line.
export function placements({ lat, lng, zoom }, width, height, layer) {
	if (zoom < layer.minZoom) return [];
	const z = Math.min(Math.floor(zoom), layer.maxZoom);
	const n = 2 ** z, size = 256 * 2 ** (zoom - z);
	const x0 = (lng + 180) / 360 * n - width / (2 * size);
	const y0 = (1 - Math.asinh(Math.tan(lat * degrees)) / Math.PI) / 2 * n - height / (2 * size);
	const result = [];
	for (let y = Math.max(0, Math.floor(y0)); y < Math.min(n, y0 + height / size); y++) {
		for (let x = Math.floor(x0); x < x0 + width / size; x++) {
			const left = Math.round((x - x0) * size), top = Math.round((y - y0) * size);
			result.push({
				tile: { z, x: ((x % n) + n) % n, y },
				left, top, width: Math.round((x + 1 - x0) * size) - left,
				height: Math.round((y + 1 - y0) * size) - top,
			});
		}
	}
	return result;
}
