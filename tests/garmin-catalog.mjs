import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { bases, overlays } from "../src/garmin/catalog.js";
import { CFG } from "../src/config.js";
import { tracksDynamicLayers } from "../src/providers/qld-tracks.js";

const all = [...bases, ...overlays];
const tile = { z: 14, x: 15155, y: 9463 };
const urlOf = (id, t = tile) => new URL(all.find((l) => l.id === id).url(t));

test("layers have the agreed shape and public https addresses", () => {
	assert.equal(new Set(all.map((l) => l.id)).size, all.length);
	for (const l of all) {
		assert.deepEqual(Object.keys(l), ["id", "label", "credit", "minZoom", "maxZoom", "url"], l.id);
		assert.ok(l.label && l.credit && !l.credit.includes("<"), l.id);
		assert.ok(Number.isInteger(l.minZoom) && Number.isInteger(l.maxZoom) && l.minZoom < l.maxZoom, l.id);
		const url = new URL(l.url(tile));
		assert.equal(url.protocol, "https:", l.id);
		assert.ok(["server.arcgisonline.com", "spatial-gis.information.qld.gov.au"].includes(url.hostname), l.id);
		assert.doesNotMatch(url.href, /token|key=|\{|undefined|NaN/i, l.id);
	}
});

test("cached tile addresses match the desktop script", () => {
	const fill = (tpl) => tpl.replace("{z}", tile.z).replace("{x}", tile.x).replace("{y}", tile.y);
	for (const [id, tpl] of [
		["qld-topo", CFG.QLD_TOPO_TILE],
		["qld-relief", CFG.QLD_RELIEF_TILE],
		["qld-labels", CFG.QLD_LABELS_TILE],
		["esri-places", CFG.ESRI_PLACES_TILE],
		["esri-roads", CFG.ESRI_TRANSPORT_TILE],
	]) assert.equal(urlOf(id).href, fill(tpl), id);
	assert.match(urlOf("esri-imagery").pathname, /World_Imagery\/MapServer\/tile\/14\/9463\/15155$/);
	assert.match(urlOf("esri-topo").pathname, /World_Topo_Map\/MapServer\/tile\/14\/9463\/15155$/);
});

test("relief stops at the deepest zoom the desktop script asks for", () => {
	assert.equal(all.find((l) => l.id === "qld-relief").maxZoom, 14);
});

test("drawn layers use the desktop services and the tile's Mercator box", () => {
	const href = (id) => { const u = urlOf(id); return u.origin + u.pathname; };
	assert.equal(href("qld-roads"), CFG.QLD_ROADS_EXPORT);
	assert.equal(href("qld-tracks"), CFG.QLD_TRACKS_SERVICE + "/export");
	assert.equal(href("qld-parks"), CFG.QLD_QPWS_SERVICE + "/export");
	assert.equal(href("qld-cadastre"), CFG.QLD_CADASTRE_SERVICE + "/export");
	assert.equal(urlOf("qld-parks").searchParams.get("layers"), "show:" + CFG.QLD_QPWS_LAYER_IDS);
	assert.equal(urlOf("qld-cadastre").searchParams.get("layers"), "show:" + CFG.QLD_CADASTRE_LAYER_ID);
	assert.equal(urlOf("qld-tracks").searchParams.get("dynamicLayers"), tracksDynamicLayers());

	// The north-east quarter of the world at zoom 1.
	const box = urlOf("qld-cadastre", { z: 1, x: 1, y: 0 }).searchParams.get("bbox").split(",").map(Number);
	assert.deepEqual(box.map(Math.round), [0, 0, 20037508, 20037508]);
});

test("the module does not pull the desktop config into the bundle", async () => {
	const source = await readFile(new URL("../src/garmin/catalog.js", import.meta.url), "utf8");
	assert.deepEqual([...source.matchAll(/^import .* from "(.+)";$/gm)].map((m) => m[1]),
		["../utils/tile-geometry.js"]);
});
