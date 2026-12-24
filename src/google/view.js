const degrees = Math.PI / 180;
const EQUATOR = 40075016.68557849;

// Read just the camera segment. A place pin or directions endpoint elsewhere
// in the URL is not the centre. Street View, rotated and tilted scenes carry
// extra fields there and give null: a flat layer can't line up with them.
export function camera(path, height) {
	const match = path.match(/\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(z|m)(?:\/|$)/);
	if (!match || !(height > 0)) return null;
	const lat = Number(match[1]), lng = Number(match[2]), scale = Number(match[3]);
	if (Math.abs(lat) > 85.05112878 || Math.abs(lng) > 180) return null;
	let zoom = scale;
	if (match[4] === "m") {
		// The satellite view reports the ground height of the viewport in whole
		// metres. Close in, that rounding is worth several pixels, so prefer the
		// whole zoom level whenever the rounded figure allows it.
		zoom = Math.log2(EQUATOR * Math.cos(lat * degrees) * height / (256 * scale));
		const slack = 0.5 / scale / Math.LN2 + 0.002;
		if (Math.abs(zoom - Math.round(zoom)) <= slack) zoom = Math.round(zoom);
	}
	return zoom >= 1 && zoom <= 24 ? { lat, lng, zoom } : null;
}

// A Google Maps address for a view chosen by one of our layers.
export function viewPath(path, { lat, lng, zoom }) {
	const at = `@${lat.toFixed(7)},${lng.toFixed(7)},${+Math.min(21, zoom).toFixed(2)}z`;
	return /\/@[^/]*/.test(path) ? path.replace(/\/@[^/]*/, "/" + at) : "/maps/" + at;
}
