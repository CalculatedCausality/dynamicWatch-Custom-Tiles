import { loadAerial } from "./aerial.js";
import { loadRoadMask } from "./roads.js";
import { loadSheet } from "./sheet.js";
import { TERRAIN_PAD as PAD, TERRAIN_WIDTH as WIDTH } from "./source.js";

const SIZE = WIDTH - 2 * PAD;

// Whether any terrain drawn in the tile has no comparison over it. Such ground
// looks like plain terrain, so even a small gap must not pass for "no change".
function hasGap(name, data, ground) {
	for (let y = 0; y < SIZE; y++) {
		for (let x = 0, i = (y + PAD) * WIDTH + PAD; x < SIZE; x++, i++) {
			if (ground && !Number.isFinite(ground.heights[i])) continue;
			if (name === "photo" ? !data[(y * (SIZE + 1) + x) * 4 + 3] : !Number.isFinite(data.heights[i])) return true;
		}
	}
	return false;
}

export function referenceSurvey({ comparison, survey, reference }) {
	return comparison === "difference" && reference && survey !== "latest" && survey !== reference ? reference : null;
}

// Optional layers belong to a displayed tile, never the cached height array.
// Change a capture without starting another height request, or vice versa.
export function syncComparison(map, source, tile, settings, repaint) {
	const resources = tile.resources ??= {};
	function use(name, key, load) {
		const old = resources[name];
		if (old?.key === key) return;
		old?.controller.abort();
		delete resources[name];
		if (!key) return;
		const controller = new AbortController();
		const item = resources[name] = { key, controller, pending: true };
		// 3D tiles do not carry their heights. The caller has just loaded them,
		// so ask now, while they are still cached.
		const ground = name === "roads" ? null : tile.data ??
			source.load(tile, settings.survey, controller.signal).catch(() => null);
		Promise.resolve().then(() => load(controller.signal)).then(async data => {
			const terrain = await ground;
			if (controller.signal.aborted) return;
			item.data = data;
			item.missing = name !== "roads" && hasGap(name, data, terrain);
		}).catch(() => {
			item.failed = true;
		}).finally(() => {
			item.pending = false;
			if (!controller.signal.aborted) repaint();
		});
	}
	const { comparison, aerial } = settings;
	const reference = referenceSurvey(settings);
	const photo = comparison === "sheet" ? `sheet:${settings.sheetVersion}` :
		comparison === "aerial" && aerial ? `aerial:${aerial}` : null;
	use("photo", photo, signal => comparison === "sheet"
		? loadSheet(map, tile, signal) : loadAerial(tile, aerial, signal));
	use("reference", reference, signal => source.load(tile, reference, signal));
	use("roads", settings.tracks && settings.hideRoads && tile.z === 17 ? "roads" : null,
		signal => loadRoadMask(tile, signal));
}

export function clearComparison(tile) {
	for (const item of Object.values(tile.resources || {})) item.controller.abort();
	tile.resources = null;
}

export function comparisonStatus(tiles) {
	let pending = false, missing = false;
	for (const tile of tiles) {
		for (const [name, item] of Object.entries(tile.resources || {})) {
			if (item.failed) return name === "roads" ? "Road filter failed · marks withheld on affected tiles" :
				"Comparison failed · terrain only on affected tiles";
			pending ||= item.pending;
			missing ||= item.missing;
		}
	}
	return pending ? "Loading comparison…" : missing ? "Partial coverage · gaps show terrain only" : "";
}
