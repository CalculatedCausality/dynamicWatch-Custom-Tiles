import assert from "node:assert/strict";
import { test } from "node:test";
import { selectCaptureIndex } from "../src/providers/vexcel.js";

test("Vexcel capture choice follows the collection, then year, then newest", () => {
	const old = [
		{ collection: "2025", year: "2025" },
		{ collection: "2024", year: "2024" },
	];
	const elsewhere = [
		{ collection: "2025", year: "2025" },
		{ collection: "2023", year: "2023" },
	];
	assert.equal(selectCaptureIndex(old, 0, elsewhere), 0, "same collection stays current");
	assert.equal(selectCaptureIndex([old[0], { collection: "2024b", year: "2024" }], 1,
		[{ collection: "2026", year: "2026" }, { collection: "2024b", year: "2024" }]), 1);
	assert.equal(selectCaptureIndex(old, 1, elsewhere), 0, "missing old capture falls back to newest, not same ordinal");
	assert.equal(selectCaptureIndex(old, 1,
		[{ collection: "2026", year: "2026" }, { collection: "2024b", year: "2024" }]), 1, "same year is kept");
	assert.equal(selectCaptureIndex(old, 1, []), 0);
	assert.equal(selectCaptureIndex([], 0, elsewhere), 0);
});
