import assert from "node:assert/strict";
import { test } from "node:test";
import { createVexcelObliqueLayer } from "../src/providers/vexcel-oblique-layer.js";

function makeLayer(options) {
	globalThis.L = { Layer: { extend: (methods) => class {
		constructor() { Object.assign(this, methods); this.initialize(); }
	} } };
	try { return createVexcelObliqueLayer(options); }
	finally { delete globalThis.L; }
}

test("uncovered ground cannot pass a click through to the flat planner", () => {
	const layer = makeLayer({ transformPoints: () => assert.fail("no photograph") });
	layer._map = {};
	layer._frame = { w: 100, h: 100 };
	layer._eventPixel = () => [101, 50];
	for (const type of ["click", "contextmenu"]) {
		let stopped = false;
		layer._projectMapEvent({
			preventDefault() {},
			stopImmediatePropagation() { stopped = true; },
		}, type);
		assert.equal(stopped, true);
	}
});

test("evicted photo cancels pending and queued drops, preserves the next live tap", () => {
	const callbacks = [];
	const layer = makeLayer({
		transformPoints(frame, points, operation, done) {
			callbacks.push(done);
			return {};
		},
	});
	layer._frame = {};
	const other = {};
	layer._neighbours.set("other", { frame: other, state: "ready" });
	const events = [];
	for (const id of ["pending", "queued", "removed"]) {
		layer._projectPixel([1, 2], () => assert.fail("edited stale ground"),
			() => id !== "removed", () => events.push(id), other);
	}
	layer._projectPixel([3, 4], (point) => events.push(point));
	layer._neighbours.clear();
	callbacks.shift()([[10, 20]]);
	assert.deepEqual(events, ["pending", "queued"]);
	assert.equal(callbacks.length, 1);
	callbacks.shift()([[30, 40]]);
	assert.deepEqual(events, ["pending", "queued", [30, 40]]);
});
