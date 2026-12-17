import assert from "node:assert/strict";
import { test } from "node:test";
import { routeGpx, routeSamples } from "../src/lidar/gpx.js";
import { haversine } from "../src/utils/route-geometry.js";

test("keep sharp bends and the ends of separate lines, even a metre apart", () => {
	const a = [152, -26], b = [152.0002, -26], c = [152.0002, -26.00001];
	const d = [152.0002, -26.00002], e = [152.0002, -26.0003];
	const paths = [[a, b], [b, c], [d, e]];
	const [first, second] = routeSamples(paths);
	assert.deepEqual(first.slice(-2), [b, c]);
	assert.deepEqual(second[0], d);
	assert.deepEqual(second.at(-1), e);
	for (const part of [first, second]) {
		for (let i = 1; i < part.length; i++) {
			const metres = haversine(part[i - 1], part[i]);
			assert.ok(metres > 0 && metres <= 5.001);
		}
	}
	assert.deepEqual(routeSamples([]), []);
	assert.throws(() => routeSamples([[[150, -25], [150, -18]]]), RangeError);
});

test("GPX distinguishes absent heights from sea level and preserves track segments", () => {
	const { xml, total, missing } = routeGpx([
		[[152, -26, 0], [152.5, -26, -3.25]],
		[[153, -26, null], [153.5, -26, NaN]],
	], "A & B <2020>");
	assert.equal(total, 4);
	assert.equal(missing, 2);
	assert.match(xml, /A &amp; B &lt;2020&gt;/);
	assert.equal(xml.match(/<trkseg>/g).length, 2);
	assert.equal(xml.match(/<trkpt /g).length, total);
	assert.deepEqual(xml.match(/<ele>.*?<\/ele>/g), ["<ele>0.00</ele>", "<ele>-3.25</ele>"]);
	assert.doesNotMatch(xml, /NaN|null/);
});
