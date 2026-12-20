// Run with `node --test tests/hover-stack.mjs`; source module only, no network.
import test from "node:test";
import assert from "node:assert/strict";

// Minimal Leaflet tooltip stand-in: records what the shared box shows.
const shown = [];
globalThis.L = {
	tooltip: (options) => ({
		options, _map: null, _html: "", _latlng: null,
		setLatLng(ll) { this._latlng = ll; return this; },
		writes: 0,
		setContent(h) { this.writes++; this._html = h; return this; },
		addTo(map) { this._map = map; shown.push(this); return this; },
		remove() { this._map = null; return this; },
	}),
};
const { hoverSlot, hoverStackHtml } = await import("../src/ui/hover-stack.js");

test("moving across the same features only moves the shared tooltip", () => {
	const map = {};
	const slots = Array.from({ length: 8 }, (_, i) =>
		hoverSlot().setLatLng([0, 0]).setContent(`Feature ${i}`).addTo(map));
	const tip = shown.at(-1);
	const start = tip.writes;
	for (let i = 1; i <= 120; i++) {
		for (const slot of slots) slot.setLatLng([0, i]);
	}
	assert.deepEqual(tip._latlng, [0, 120]);
	assert.equal(tip.writes - start, 0);
	slots[0].setContent("New feature");
	assert.match(tip._html, /New feature/);
});

test("several overlays share one hover box, in a fixed order", () => {
	const map = {};
	const runner = hoverSlot({ className: "dw-intvl-tip", order: 10 });
	const suburb = hoverSlot({ className: "dw-qpws-tip" });
	const postcode = hoverSlot({ className: "dw-qpws-tip" });
	postcode.setLatLng([1, 2]).setContent("<b>Postcode 4558</b>"); postcode.addTo(map);
	suburb.setLatLng([1, 2]).setContent("<b>Maroochydore</b>"); suburb.addTo(map);
	runner.setLatLng([1, 2]).setContent("<b>Clayton</b>"); runner.addTo(map);
	assert.equal(shown.filter(t => t._map === map).length, 1, "one real tooltip");
	const tip = shown.at(-1);
	assert.ok(tip.options.className.includes("dw-hover-stack"));
	assert.deepEqual([...tip._html.matchAll(/<b>([^<]+)<\/b>/g)].map((m) => m[1]), ["Clayton", "Maroochydore", "Postcode 4558"],
		"runner first, then the others in the order their layers were set up, whatever order the answers came in");
	assert.equal(tip._html.split("dw-hover-sep").length - 1, 2, "a rule between each part");
	assert.ok(tip._html.includes('class="dw-hover-part dw-intvl-tip"'), "each part keeps its class");
	runner.remove();
	assert.ok(!tip._html.includes("Clayton") && tip._map, "a cleared slot leaves the rest showing");
	postcode.setContent("<b>Postcode 4560</b>");
	assert.ok(tip._html.includes("4560") && !tip._html.includes("4558"), "updates in place");
	postcode.remove(); suburb.remove();
	assert.equal(tip._map, null, "box closes when every slot is cleared");
	assert.equal(suburb._map, null);
});

test("empty slots add nothing; slot bookkeeping is per map", () => {
	const a = hoverSlot(), b = hoverSlot();
	b.setContent("x");
	assert.equal(hoverStackHtml([a]), "");
	assert.equal(hoverStackHtml([a, b]), '<div class="dw-hover-part">x</div>');
	const m1 = {}, m2 = {};
	const before = shown.length;
	hoverSlot().setLatLng([0, 0]).setContent("one").addTo(m1);
	hoverSlot().setLatLng([0, 0]).setContent("two").addTo(m2);
	assert.equal(shown.length - before, 2, "each map has its own box");
});

function identifyHarness(t) {
	const events = new Map(), requests = [], layer = {};
	const map = {
		on: (name, fn) => events.set(name, fn),
		off: name => events.delete(name),
		getZoom: () => 16, getSize: () => ({ x: 800, y: 600 }),
		getBounds: () => ({ getWest: () => 0, getSouth: () => 0, getEast: () => 1, getNorth: () => 1 }),
	};
	globalThis.GM_xmlhttpRequest = options => {
		const req = { ...options, abort() { this.aborted = true; } };
		requests.push(req);
		return req;
	};
	t.after(() => { delete globalThis.GM_xmlhttpRequest; });
	t.mock.timers.enable({ apis: ["setTimeout"] });
	return { events, requests, layer, map };
}

test("exact polygon lookups request only the point, while nearby searches keep their radius", async t => {
	const { arcgisIdentify } = await import("../src/layers/hover-identify.js");
	const { postcodeIdentifySource } = await import("../src/providers/abs-postcodes.js");
	const { map, requests } = identifyHarness(t);
	const source = postcodeIdentifySource();
	for (const tolerance of [source.tolerance, 6, undefined]) {
		arcgisIdentify(map, { lat: -27.45248, lng: 153.02525 }, { ...source, tolerance }, () => {});
	}
	assert.deepEqual(requests.map(r => new URL(r.url).searchParams.get("tolerance")), ["0", "6", "3"]);
});

test("a previous location cannot supply details during debounce or after a failed lookup", async t => {
	const { makeHoverIdentify } = await import("../src/layers/hover-identify.js");
	const { events, requests, layer, map } = identifyHarness(t);
	const move = lng => events.get("mousemove")({ latlng: { lat: 0, lng } });
	const respond = (index, name) => requests[index].onload({
		status: 200, responseText: JSON.stringify({ results: [{ attributes: { name } }] }),
	});
	makeHoverIdentify({ baseUrl: "https://example.invalid", formatTooltip: a => a.name })(layer, map);
	move(0);
	t.mock.timers.tick(200);
	respond(0, "First area");
	const tip = shown.at(-1);
	assert.equal(tip._map, map);
	move(0);
	t.mock.timers.tick(200);
	assert.equal(requests.length, 1, "duplicate events at the same point leave the tooltip alone");
	const other = hoverSlot().setLatLng([0, 0]).setContent("Other layer").addTo(map);
	move(1);
	other.setLatLng([0, 1]);
	assert.match(tip._html, /Other layer/);
	assert.doesNotMatch(tip._html, /First area/);
	t.mock.timers.tick(200);
	requests[1].onerror();
	other.remove();
	assert.equal(tip._map, null, "clear the previous area's details if the next lookup fails");
	move(2);
	t.mock.timers.tick(200);
	move(3);
	respond(2, "Late result");
	assert.equal(tip._map, null, "discard a late reply before starting the next request");
	t.mock.timers.tick(200);
	respond(3, "Current area");
	assert.match(tip._html, /Current area/);
	assert.equal(tip._latlng.lng, 3);
	layer._dwHoverOff();
});

test("panning cancels obsolete identifies and waits for the next stationary hover", async (t) => {
	const { makeHoverIdentify } = await import("../src/layers/hover-identify.js");
	const { events, requests, layer, map } = identifyHarness(t);
	makeHoverIdentify({ baseUrl: "https://example.invalid", debounceMs: 1 })(layer, map);
	const hover = () => {
		events.get("mousemove")({ latlng: { lat: 0, lng: 0 } });
		t.mock.timers.tick(1);
	};
	hover();
	events.get("movestart")?.();
	hover();
	assert.equal(requests.length, 1);
	assert.ok(requests[0].aborted);
	events.get("moveend")();
	hover();
	assert.equal(requests.length, 2);
	layer._dwHoverOff();
	assert.ok(requests[1].aborted);
	assert.equal(events.size, 0);
});
