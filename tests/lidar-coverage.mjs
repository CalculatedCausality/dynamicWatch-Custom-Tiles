import assert from "node:assert/strict";
import { test } from "node:test";
import {
	checkRouteCoverage, formatCoverage, summarizeCoverage,
} from "../src/lidar/coverage.js";

test("coverage measures each part and reports missing stretches", () => {
	const samples = [
		{ along: 0, partStart: true }, { along: 5 }, { along: 10 }, { along: 15 }, { along: 20 },
		{ along: 20, partStart: true }, { along: 25 }, { along: 30 },
	];
	const heights = [10, NaN, NaN, 10, 10, 10, NaN, 10];
	const result = summarizeCoverage(samples, heights);
	assert.equal(result.total, 30);
	assert.equal(result.covered, 5);
	assert.equal(result.missing, 25);
	assert.equal(result.percent, 16.7);
	assert.deepEqual(result.gaps, [
		{ from: 0, to: 15, length: 15 },
		{ from: 20, to: 30, length: 10 },
	]);
	assert.deepEqual(summarizeCoverage([], []), { total: 0, covered: 0, missing: 0, percent: 0, gaps: [] });
	assert.throws(() => summarizeCoverage([{ along: 0 }], []), RangeError);
});

test("coverage check samples selected survey and stops oversized routes before loading", async () => {
	const calls = [];
	const { signal } = new AbortController();
	const source = { async load(tile, survey, received) {
		calls.push({ tile, survey });
		assert.equal(received, signal);
		return { width: 288, heights: new Float32Array(288 * 288).fill(80) };
	} };
	const updates = [];
	const result = await checkRouteCoverage([[[153.01, -26.7], [153.01, -26.69]]], source, "Forest_2022", signal,
		(...args) => updates.push(args));
	assert.equal(result.percent, 100);
	assert.equal(result.gaps.length, 0);
	assert.ok(result.covered > 1000);
	assert.ok(calls.length > 0 && calls.every((call) => call.survey === "Forest_2022"));
	assert.ok(updates.length > 0 && updates.at(-1)[0] === updates.at(-1)[1]);
	await assert.rejects(checkRouteCoverage([], source, "Forest_2022"), RangeError);
	const untouched = [];
	await assert.rejects(checkRouteCoverage([[[150, -25], [150, -18]]], { load: (tile) => untouched.push(tile) },
		"Forest_2022"), RangeError);
	assert.equal(untouched.length, 0, "oversized routes fail before requesting terrain");
});

test("coverage wording reports all, gaps and unknown in metric or imperial units", () => {
	assert.equal(formatCoverage({ total: 2000, covered: 2000, missing: 0, percent: 100, gaps: [] }),
		"100% covered · 2.0 km");
	assert.equal(formatCoverage({ total: 1609.344, covered: 1609.344, missing: 0, percent: 100, gaps: [] }, false),
		"100% covered · 1.0 mi");
	assert.equal(formatCoverage({ total: 1000, covered: 750, missing: 250, percent: 75,
		gaps: [{ from: 200, to: 450, length: 250 }] }),
	"75% covered · 250 m missing at 200–450 m");
	assert.equal(formatCoverage({ total: 1000, covered: 500, missing: 500, percent: 50,
		gaps: [{ from: 100, to: 200, length: 100 }, { from: 400, to: 600, length: 200 }, { from: 900, to: 1000, length: 100 }] }),
	"50% covered · 500 m missing at 100–200 m, 400–600 m +1 more");
	assert.equal(formatCoverage({ total: 1620, covered: 1560, missing: 60, percent: 96.3,
		gaps: [{ from: 1560, to: 1620, length: 60 }] }),
	"96.3% covered · 60 m missing at 1.56–1.62 km");
	assert.equal(formatCoverage({ total: 1609.344, covered: 1520, missing: 89.344, percent: 94.4,
		gaps: [{ from: 1520, to: 1609.344, length: 89.344 }] }, false),
	"94.4% covered · 293 ft missing at 0.94–1.00 mi");
	assert.equal(formatCoverage({ total: 1000, covered: 0, missing: 1000, percent: 0,
		gaps: [{ from: 0, to: 1000, length: 1000 }] }), "0% covered · no LiDAR heights on this route");
	assert.equal(formatCoverage(null), "No route to check.");
});
