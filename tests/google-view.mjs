import assert from "node:assert/strict";
import test from "node:test";
import { camera, placements } from "../src/google/view.js";

test("flat map zoom and satellite ground span use CSS pixels", () => {
	assert.deepEqual(camera("/maps/place/abc/@-27.47,153.02,15.75z/data=abc", 600),
		{ lat: -27.47, lng: 153.02, zoom: 15.75 });
	const satellite = camera("/maps/@-27.4698,153.0251,1526m/data=!3m1!1e3", 721);
	assert.ok(Math.abs(satellite.zoom - 16) < 0.005);
	for (const path of ["/maps", "/maps/place/-27.4,153.1", "/maps/@1,2,3a,70y", "/maps/@1,2,13z,45t",
		"/maps/@1,2,800m,40h", "/maps/@1,2,0m", "/maps/@88,45,3z", "/maps/@0,181,5z"])
		assert.equal(camera(path, 500), null);
});

test("the viewport centre maps to the correct tile after a fractional zoom and overzoom", () => {
	for (const zoom of [14, 15.5, 18]) {
		const view = { lat: 0, lng: 0, zoom };
		const cells = placements(view, 390, 740, { minZoom: 12, maxZoom: 16 });
		const mid = cells.find(c => c.left === 195 && c.top === 370);
		const z = Math.min(16, Math.floor(zoom));
		assert.deepEqual(mid.tile, { z, x: 2 ** (z - 1), y: 2 ** (z - 1) });
		const row = cells.filter(c => c.top === mid.top);
		for (let i = 1; i < row.length; i++) assert.equal(row[i].left, row[i-1].left + row[i-1].width);
		assert.ok(row[0].left <= 0 && row.at(-1).left + row.at(-1).width >= 390);
	}
});

test("minimum zoom, date line and pole bounds", () => {
	const view = { lat: 85, lng: 179.99, zoom: 3 };
	assert.deepEqual(placements(view, 600, 600, { minZoom: 12, maxZoom: 17 }), []);
	const cells = placements(view, 600, 600, { minZoom: 1, maxZoom: 17 });
	assert.ok(cells.every(c => c.tile.y >= 0 && c.tile.y < 8));
	assert.deepEqual(cells.slice(0, 4).map(c => c.tile.x), [6, 7, 0, 1]);
});
