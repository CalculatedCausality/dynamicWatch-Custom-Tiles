import { _dwGetRoutePaths } from "../utils/route-model.js";
import { measureRoute, routeParts, routeSignature } from "../utils/route-geometry.js";
import { resampleRoute } from "../utils/route-profile.js";
import { sampleProfileHeights } from "./route-heights.js";

export const COVERAGE_STEP_M = 5;
export const MAX_COVERAGE_SAMPLES = 100000;

export function summarizeCoverage(samples, heights) {
	if (!samples || !heights || samples.length !== heights.length)
		throw new RangeError("Coverage samples do not match heights");
	let total = 0, covered = 0;
	const gaps = [];
	let start = 0;
	const finishPart = (end) => {
		let gapFrom = null;
		for (let j = start + 1; j < end; j++) {
			const a = samples[j - 1], b = samples[j];
			const distance = b.along - a.along;
			if (!(distance > 0)) continue;
			total += distance;
			const ground = Number.isFinite(heights[j - 1]) && Number.isFinite(heights[j]);
			if (ground) {
				covered += distance;
				if (gapFrom != null) {
					gaps.push({ from: gapFrom, to: a.along, length: a.along - gapFrom });
					gapFrom = null;
				}
			} else if (gapFrom == null) gapFrom = a.along;
		}
		if (gapFrom != null) gaps.push({ from: gapFrom, to: samples[end - 1].along, length: samples[end - 1].along - gapFrom });
		start = end;
	};
	for (let i = 1; i <= samples.length; i++) {
		if (i === samples.length || samples[i].partStart) finishPart(i);
	}
	const missing = Math.max(0, total - covered);
	const raw = total > 0 ? covered / total * 100 : 0;
	const percent = total > 0 && missing === 0 ? 100
		: Math.max(0, Math.min(99.9, Math.round(raw * 10) / 10));
	return { total, covered, missing, percent, gaps: gaps.filter((g) => g.length > 0) };
}

export async function checkRouteCoverage(paths, source, survey, signal, progress) {
	const route = measureRoute(routeParts(paths, 0));
	if (!(route.total > 0)) throw new RangeError("No route to check");
	let maxSamples = 0;
	for (const { cum } of route.parts) maxSamples += Math.floor((cum[cum.length - 1] - cum[0]) / COVERAGE_STEP_M) + 2;
	if (maxSamples > MAX_COVERAGE_SAMPLES) throw new RangeError("Route exceeds coverage limit");
	const samples = resampleRoute(route, COVERAGE_STEP_M);
	if (samples.length > MAX_COVERAGE_SAMPLES) throw new RangeError("Route exceeds coverage limit");
	const heights = await sampleProfileHeights(samples, source, survey, signal, progress);
	return summarizeCoverage(samples, heights);
}

export function formatCoverage(result, metric = true) {
	if (!result || !(result.total > 0)) return "No route to check.";
	const unit = metric ? 1000 : 1609.344;
	const units = metric ? ["km", "m"] : ["mi", "ft"];
	const distance = (metres) => {
		const value = metres / unit;
		if (value >= 1) return `${value.toFixed(1)} ${units[0]}`;
		const rounded = Math.round(metric ? metres : metres * 3.28084);
		return `${rounded || (metres > 0 ? "<1" : 0)} ${units[1]}`;
	};
	const range = (gap) => {
		const long = gap.to >= unit;
		const scale = long ? 1 / unit : metric ? 1 : 3.28084;
		const digits = long ? (gap.to - gap.from < 0.02 * unit ? 3 : 2) : 0;
		const from = (gap.from * scale).toFixed(digits), to = (gap.to * scale).toFixed(digits);
		// A part can end less than a metre after the last sample. Give
		// one location rather than a range with identical ends.
		return `${from === to ? from : `${from}–${to}`} ${units[long ? 0 : 1]}`;
	};
	const percent = result.covered > 0 && result.percent === 0 ? "<0.1" : result.percent;
	const text = [`${percent}% covered`];
	if (!result.gaps.length) text.push(distance(result.total));
	else if (!(result.covered > 0)) text.push("no LiDAR heights on this route");
	else {
		const ranges = result.gaps.slice(0, 2).map(range);
		const more = result.gaps.length > 2 ? ` +${result.gaps.length - 2} more` : "";
		text.push(`${distance(result.missing)} missing at ${ranges.join(", ")}${more}`);
	}
	return text.join(" · ");
}

function plannerMetric() {
	try {
		const page = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
		const plan = page.leafletPlan;
		return !plan || plan.unitsMetric !== false;
	} catch (_) {
		return true;
	}
}

// Uses the same route and survey as the LiDAR panel. Results are discarded
// if the route changes while the check is running.
export function bindCoverage(root, settings, source) {
	const button = root.getElementById("coverage"), note = root.getElementById("coverageNote");
	let job = null, result = null, resultKey = null, watch = null;
	const stopWatch = () => {
		if (watch != null) clearInterval(watch);
		watch = null;
	};
	const reset = (message) => {
		job?.abort();
		job = null;
		stopWatch();
		result = resultKey = null;
		button.textContent = "Check coverage";
		note.textContent = message || `Coverage · ${root.getElementById("survey").selectedOptions[0].textContent}`;
	};
	const watchResult = () => {
		stopWatch();
		watch = setInterval(() => {
			if (typeof document !== "undefined" && document.hidden) return;
			if (root.getElementById("body").hidden) return;
			if (resultKey != null && routeSignature(_dwGetRoutePaths()) !== resultKey)
				return reset("Route changed. Check again.");
			if (!result) return;
			const text = formatCoverage(result, plannerMetric());
			if (note.textContent !== text) note.textContent = text;
		}, 1500);
	};
	reset();
	button.onclick = async () => {
		if (job) return reset("Coverage check cancelled.");
		stopWatch();
		result = resultKey = null;
		const paths = _dwGetRoutePaths();
		const key = routeSignature(paths);
		const controller = job = new AbortController();
		const { signal } = controller;
		button.textContent = "Cancel";
		try {
			if (!routeParts(paths, 0).length) return reset("Draw or open a route first.");
			note.textContent = "Checking coverage…";
			const checked = await checkRouteCoverage(paths, source, settings.survey, signal, (done, total) => {
				if (!signal.aborted) note.textContent = total ? `Checking coverage · ${done} of ${total} tiles` : "Checking coverage…";
			});
			if (signal.aborted) return;
			if (job === controller) job = null;
			if (key !== routeSignature(_dwGetRoutePaths())) return reset("Route changed. Check coverage again.");
			result = checked;
			resultKey = key;
			note.textContent = formatCoverage(result, plannerMetric());
			button.textContent = "Check again";
			watchResult();
		} catch (error) {
			if (!signal.aborted) reset(error instanceof RangeError
				? "Route too long. Check a shorter section." : "Couldn’t check coverage. Try again.");
		}
	};
	return reset;
}
