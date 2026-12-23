import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { coordinates, parentTile } from "../src/garmin/grid.js";

test("only the course editor is matched; the installer has its own identity and restricted network access", () => {
	const read = suffix => readFileSync(new URL(`../garmin-connect-custom-tiles.${suffix}.js`, import.meta.url), "utf8");
	const meta = read("meta"), bundle = read("user");
	assert.ok(bundle.startsWith(meta));
	assert.match(meta, /^\/\/ @name +Garmin Connect Course Map Layers$/m);
	assert.match(meta, /@downloadURL +https:\/\/raw\.githubusercontent\.com\/CalculatedCausality\/dynamicWatch-Custom-Tiles\/main\/garmin-connect-custom-tiles\.user\.js/);
	const values = key => [...meta.matchAll(new RegExp(`^// @${key} +(\\S+)`, "gm"))].map(m => m[1]);
	assert.deepEqual(values("match"), ["https://connect.garmin.com/app/course/edit/*"]);
	assert.deepEqual(values("connect").sort(), ["server.arcgisonline.com", "spatial-gis.information.qld.gov.au", "spatial-img.information.qld.gov.au"]);
	assert.deepEqual(values("grant"), ["GM_xmlhttpRequest"]);
	assert.doesNotMatch(bundle, /vexcel|unsafeWindow|leafletPlan|document\.cookie|localStorage|GM_setValue/i);
});

test("Google course map grid, XYZ, ArcGIS row first and query strings", () => {
	const expected = { z: 14, x: 15155, y: 9463 };
	for (const url of [
		"https://maps.googleapis.com/maps/vt?pb=!1m5!1m4!1i14!2i15155!3i9463!4i256",
		"https://maps.googleapis.com/maps/vt?pb=%211m5%211m4%211i14%212i15155%213i9463%214i256",
		"https://example.org/14/15155/9463.png",
		"https://example.org/MapServer/tile/14/9463/15155",
		"https://example.org/?y=9463&x=15155&z=14",
	]) assert.deepEqual(coordinates(url), expected);
	for (const bad of [null, "", "blob:https://example.org/xyz", "https://example.org/?z=0&x=0",
		"https://example.org/4/16/0", "https://example.org/2/2/-1.png", "https://example.org/25/1/0",
		"https://example.org/maps/vt?pb=!1m5!1m4!1i14!2i15155!3i9463!4i256"]) assert.equal(coordinates(bad), null);
});

test("higher zoom crops the correct part of a source tile, including the last pixel", () => {
	const tile = { z: 16, x: 50, y: 60 };
	assert.deepEqual(parentTile(tile, 19), { tile, crop: [0, 0, 256, 256] });
	assert.deepEqual(parentTile({ z: 18, x: 203, y: 242 }, 16), { tile, crop: [192, 128, 64, 64] });
	assert.deepEqual(parentTile({ z: 24, x: 13055, y: 15615 }, 16), { tile, crop: [255, 255, 1, 1] });
});
