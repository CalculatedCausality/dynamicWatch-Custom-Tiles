import { _dwGetRoutePaths } from "../utils/route-model.js";
import { haversine, routeParts, routeSignature } from "../utils/route-geometry.js";
import { esc } from "../utils/html.js";
import { sampleRouteHeights } from "./route-heights.js";

// The chart's evenly spaced samples can cut across bends. Retain every
// vertex and subdivide only the long edges, never the gaps between lines.
export function routeSamples(paths) {
	let remaining = 100000;
	return routeParts(paths, 0).map(points => {
		const samples = [points[0]];
		remaining--;
		for (let i = 1; i < points.length; i++) {
			const a = points[i - 1], b = points[i];
			const steps = Math.max(1, Math.ceil(haversine(a, b) / 5));
			if ((remaining -= steps) < 0) throw new RangeError("Route too long");
			for (let j = 1; j < steps; j++) {
				const t = j / steps;
				samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
			}
			samples.push(b);
		}
		return samples;
	});
}

export function routeGpx(parts, survey) {
	const name = survey === "latest" ? "Service mosaic" : survey;
	const lines = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<gpx version="1.1" creator="dynamicWatch – Map Layers &amp; Overlays" xmlns="http://www.topografix.com/GPX/1/1">',
		'<trk><name>Planned route</name>',
		esc`<src>Queensland DEM Time Series · ${name} · © State of Queensland · CC BY-NC</src>`,
	];
	let missing = 0, total = 0;
	for (const part of parts) {
		lines.push("<trkseg>");
		for (const [lng, lat, height] of part) {
			total++;
			const point = `<trkpt lat="${lat.toFixed(8)}" lon="${lng.toFixed(8)}"`;
			if (Number.isFinite(height)) lines.push(`${point}><ele>${height.toFixed(2)}</ele></trkpt>`);
			else { missing++; lines.push(`${point}/>`); }
		}
		lines.push("</trkseg>");
	}
	lines.push("</trk></gpx>");
	return { xml: lines.join("\n"), missing, total };
}

// A second, explicit tap keeps the download inside a user gesture on mobile
// and lets the rider see any gaps before saving the file.
export function bindGpx(root, settings, source) {
	const button = root.getElementById("gpx"), note = root.getElementById("gpxNote");
	let job, ready;
	function reset(message) {
		job?.abort();
		job = ready = null;
		button.textContent = "Export GPX";
		note.textContent = message || `Elevation · ${root.getElementById("survey").selectedOptions[0].textContent}`;
	}
	reset();
	button.onclick = async () => {
		if (job) return reset("Export cancelled.");
		const paths = _dwGetRoutePaths();
		const key = routeSignature(paths), survey = settings.survey;
		if (ready) {
			if (key !== ready.key || survey !== ready.survey) return reset("Route or survey changed. Export again.");
			const link = document.createElement("a");
			link.download = "route-lidar.gpx";
			link.href = URL.createObjectURL(new Blob([ready.xml], { type: "application/gpx+xml" }));
			root.appendChild(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(link.href), 60000);
			return reset();
		}
		job = new AbortController();
		const { signal } = job;
		try {
			const parts = routeSamples(paths);
			if (!parts.length) return reset("Draw or open a route first.");
			button.textContent = "Cancel";
			const sampled = await sampleRouteHeights(parts, source, survey, signal, (done, total) => {
				if (!signal.aborted) note.textContent = `Reading terrain · ${done} of ${total} tiles`;
			});
			if (signal.aborted) return;
			if (key !== routeSignature(_dwGetRoutePaths())) return reset("Route changed. Export again.");
			const { xml, missing, total } = routeGpx(sampled, survey);
			if (missing === total) return reset("No heights on this route. Try another survey.");
			job = null;
			ready = { xml, key, survey };
			button.textContent = "Download GPX";
			note.textContent = missing ? `${missing} of ${total} points have no elevation.` : `${total} points with elevation`;
		} catch (error) {
			if (!signal.aborted) reset(error instanceof RangeError
				? "Route too long. Export a shorter section." : "Couldn’t load route heights. Try again.");
		}
	};
	return reset;
}
