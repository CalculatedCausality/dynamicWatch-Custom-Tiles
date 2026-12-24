import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { camera, viewPath } from "../src/google/view.js";

test("flat map zoom and satellite ground height use CSS pixels", () => {
	assert.deepEqual(camera("/maps/place/abc/@-27.47,153.02,15.75z/data=abc", 600),
		{ lat: -27.47, lng: 153.02, zoom: 15.75 });
	for (const path of ["/maps", "/maps/place/-27.4,153.1", "/maps/@1,2,3a,70y", "/maps/@1,2,13z,45t",
		"/maps/@1,2,800m,40h", "/maps/@1,2,0m", "/maps/@88,45,3z", "/maps/@0,181,5z"])
		assert.equal(camera(path, 500), null, path);
});

test("whole-metre rounding doesn't shift a close satellite view", () => {
	// Addresses Google wrote for a 721 and a 760 px high map.
	assert.equal(camera("/maps/@-27.4698,153.0251,1526m/data=!3m1!1e3", 721).zoom, 16);
	assert.equal(camera("/maps/@-27.4698,153.0251,1609m/data=!3m1!1e3", 760).zoom, 16);
	assert.equal(camera("/maps/@-27.4698,153.0251,201m/data=!3m1!1e3", 760).zoom, 19);
	// A genuinely fractional zoom stays fractional.
	assert.ok(Math.abs(camera("/maps/@-27.4698,153.0251,1150m", 760).zoom - 16.484) < 0.01);
});

test("a layer's own view keeps the place and options in the address", () => {
	const view = { lat: -27.5, lng: 153, zoom: 12.345 };
	assert.equal(viewPath("/maps/place/X/@1,2,3z/data=!3m1", view), "/maps/place/X/@-27.5000000,153.0000000,12.35z/data=!3m1");
	assert.equal(viewPath("/maps", { ...view, zoom: 25 }), "/maps/@-27.5000000,153.0000000,21z");
	assert.equal(camera(viewPath("/maps", view), 500).zoom, 12.35);
});

test("the userscript carries every dynamic.watch layer service, its own pages and its update address", () => {
	const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
	const values = (text, key) => [...text.matchAll(new RegExp(`^// @${key}\\s+(\\S+)$`, "gm"))].map(m => m[1]);
	const google = read("../google-maps-custom-tiles.user.js"), planner = read("../src/userscript-header.txt");
	assert.deepEqual(values(google, "connect"), values(planner, "connect"));
	assert.deepEqual(values(google, "match"), ["https://www.google.com/maps*", "https://www.google.com.au/maps*", "https://embed.waze.com/*"]);
	assert.deepEqual(values(google, "grant"), ["GM_xmlhttpRequest", "GM_getValue", "GM_setValue", "unsafeWindow"]);
	assert.deepEqual(values(google, "version"), [JSON.parse(read("../src/google/manifest.json")).version]);
	const raw = "https://raw.githubusercontent.com/CalculatedCausality/dynamicWatch-Custom-Tiles/main/google-maps-custom-tiles.";
	assert.deepEqual([...values(google, "updateURL"), ...values(google, "downloadURL")], [raw + "meta.js", raw + "user.js"]);
	assert.ok(google.startsWith(read("../google-maps-custom-tiles.meta.js")));
	assert.deepEqual(values(google, "require"), []);
	assert.match(google, /Leaflet 1\.9\.4/, "licence notice");
});
