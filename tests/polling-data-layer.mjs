// Run directly with `node --test tests/polling-data-layer.mjs`; no bundle or network.
import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = {};
globalThis.GM_getValue = (key, fallback) =>
	key === "dw_waze_token_manual" ? "test-token" : fallback;

const requests = [];
globalThis.GM_xmlhttpRequest = (opts) => {
	requests.push(opts);
	return { abort() {} };
};

class TestGroup {
	constructor() { this.layers = new Set(); this._map = null; }
	addTo(map) { this._map = map; return this; }
	addLayer(layer) { this.layers.add(layer); return this; }
	removeLayer(layer) { this.layers.delete(layer); return this; }
	hasLayer(layer) { return this.layers.has(layer); }
	clearLayers() { this.layers.clear(); return this; }
	once(type, handler) { if (type === "remove") this.cleanup = handler; }
	remove() { this._map = null; this.clearLayers(); this.cleanup?.(); }
}

class TestMarker {
	constructor(latlng, options = {}) { this.latlng = latlng; this.options = options; }
	bindTooltip(tip) { this.tip = tip; return this; }
	setTooltipContent(tip) { this.tip = tip; return this; }
	setLatLng(latlng) { this.latlng = latlng; return this; }
	setLatLngs(points) { this.latlng = points; return this; }
	setStyle(style) { Object.assign(this.options, style); return this; }
	setIcon(icon) { this.icon = icon; return this; }
	setOpacity(opacity) { this.options.opacity = opacity; return this; }
	addTo(group) { group.addLayer(this); return this; }
	on() { return this; }
}

globalThis.L = {
	Layer: {},
	layerGroup: () => new TestGroup(),
	marker: (latlng, options) => new TestMarker(latlng, options),
	divIcon: (opts) => opts,
	polyline: (latlng) => new TestMarker(latlng),
};
// Leaflet's extend copies methods onto the layer prototype.
L.Layer.extend = (methods) => {
	class Layer { constructor() { this.initialize(); } }
	Object.assign(Layer.prototype, methods);
	return Layer;
};

const { pollingDataLayer } = await import("../src/layers/polling-data-layer.js");
const { FlightsLayerProvider, WazeLayerProvider, MarineTrafficLayerProvider } =
	await import("../src/providers/live-data.js");

function mapAt(zoom = 10) {
	return {
		zoom, west: 0.1, east: 0.2, south: 0.1, north: 0.2,
		panes: new Map(),
		getZoom() { return this.zoom; },
		getMaxZoom() { return 18; },
		getPane(name) { return this.panes.get(name); },
		createPane(name) { this.panes.set(name, { style: {} }); },
		getBounds() {
			return {
				getSouth: () => this.south, getWest: () => this.west,
				getNorth: () => this.north, getEast: () => this.east,
			};
		},
		getCenter() { return { lat: 0.15, lng: 0.15 }; },
		project([lat, lon]) { return { x: lon * 1000, y: lat * 1000 }; },
		on() {}, off() {}, fire() {},
	};
}

function add(layer, map) {
	layer._map = map;
	layer.onAdd(map);
	return layer._group;
}

function remove(layer, map) {
	layer.onRemove(map);
	layer._map = null;
}

function reply(req, data) {
	req.onload({ status: 200, responseText: JSON.stringify(data) });
}

function names(group) {
	return [...group.layers].map((layer) => layer.tip);
}

function flight(id) {
	const state = [];
	state[0] = id; state[1] = id;
	state[5] = 1; state[6] = 2;
	return state;
}

function ship(name, mmsi) {
	return { LAT: "0.15", LON: "0.15", SHIPNAME: name, MMSI: mmsi };
}

test("hidden tab pauses live layers and resumes once with the latest viewport", () => {
	const doc = globalThis.document = new EventTarget();
	const guards = [];
	const Layer = pollingDataLayer({
		pane: "test", minZoom: 6, pollMs: 10000,
		fetch: (_map, _group, _layer, current) => guards.push(current),
	});
	const layer = new Layer(), map = mapAt();
	try {
		add(layer, map);
		doc.hidden = true;
		doc.dispatchEvent(new Event("visibilitychange"));
		assert.equal(guards[0](), false);
		assert.equal(layer._timer, null);
		layer._onViewChange();
		assert.equal(guards.length, 1);
		doc.hidden = false;
		doc.dispatchEvent(new Event("visibilitychange"));
		assert.equal(guards.length, 2);
		assert.ok(guards[1]());
		remove(layer, map);
		doc.dispatchEvent(new Event("visibilitychange"));
		assert.equal(guards.length, 2);
	} finally {
		if (layer._map) remove(layer, map);
		delete globalThis.document;
	}
});

test("poll guard invalidates immediately on view change, low zoom, newer poll and removal/re-add", () => {
	const guards = [];
	const Layer = pollingDataLayer({
		pane: "test", minZoom: 6, pollMs: 0, debounceMs: 10000,
		fetch: (_map, _group, _layer, isCurrent) => guards.push(isCurrent),
	});
	const layer = new Layer(), map = mapAt();
	try {
		const group = add(layer, map);
		assert.equal(guards[0](), true);
		layer._onViewChange();
		assert.equal(guards[0](), false, "view invalidates before debounce");
		layer._fetchGuarded();
		assert.equal(guards[1](), true);
		layer._fetchGuarded();
		assert.equal(guards[1](), false, "newer poll wins");
		group.addLayer({});
		map.zoom = 5;
		assert.equal(guards[2](), false, "zoom check works before zoomend");
		layer._onViewChange();
		assert.equal(group.layers.size, 0, "zooming out clears existing markers");
		layer._fetchGuarded();
		assert.equal(guards.length, 3, "no fetch below minZoom");
		map.zoom = 10;
		layer._fetchGuarded();
		assert.equal(guards[3](), true);
		remove(layer, map);
		assert.equal(guards[3](), false);
		add(layer, map);
		assert.equal(guards[3](), false, "old attachment never becomes current again");
		assert.equal(guards[4](), true);
	} finally {
		if (layer._group) remove(layer, map);
	}
});

test("Flights ignores old responses after a newer poll, view change and re-add", () => {
	requests.length = 0;
	const layer = new FlightsLayerProvider().create(), map = mapAt();
	try {
		const group = add(layer, map);
		const old = requests[0];
		layer._fetchGuarded();
		const latest = requests[1];
		reply(latest, { states: [flight("new")] });
		reply(old, { states: [flight("old")] });
		assert.match(names(group)[0], /new/);
		assert.equal(group.layers.size, 1);

		layer._fetchGuarded();
		const beforePan = requests[2];
		layer._onViewChange();
		reply(beforePan, { states: [flight("pan-stale")] });
		assert.match(names(group)[0], /new/);

		layer._fetchGuarded();
		const beforeRemove = requests[3];
		remove(layer, map);
		const newGroup = add(layer, map);
		reply(beforeRemove, { states: [flight("removed")] });
		assert.equal(newGroup.layers.size, 0);
		reply(requests[4], { states: [flight("re-added")] });
		assert.match(names(newGroup)[0], /re-added/);
	} finally {
		if (layer._group) remove(layer, map);
	}
});

test("Waze skips stale tokens before request and stale georss responses after request", async () => {
	requests.length = 0;
	const layer = new WazeLayerProvider().create(), map = mapAt();
	try {
		const group = add(layer, map);
		layer._onViewChange(); // first token resolves after a view change
		await Promise.resolve();
		assert.equal(requests.length, 0, "view change during token mint skips georss");
		layer._fetchGuarded();
		layer._fetchGuarded(); // previous token resolves after a newer poll has started
		await Promise.resolve();
		assert.equal(requests.length, 1, "stale token must not launch georss");
		const previous = requests[0];
		layer._fetchGuarded();
		await Promise.resolve();
		const current = requests[1];
		reply(current, { alerts: [{ id: 2, type: "HAZARD", location: { x: 1, y: 2 } }] });
		reply(previous, { alerts: [{ id: 1, type: "POLICE", location: { x: 1, y: 2 } }] });
		assert.equal(group.layers.size, 1);
		assert.match(names(group)[0], /Hazard/);

		layer._fetchGuarded();
		await Promise.resolve();
		map.zoom = 8;
		reply(requests[2], { alerts: [{ id: 3, type: "POLICE", location: { x: 1, y: 2 } }] });
		assert.match(names(group)[0], /Hazard/, "zoom below minimum blocks response");
		layer._onViewChange();
		assert.equal(group.layers.size, 0);
		map.zoom = 10;
		layer._fetchGuarded();
		remove(layer, map);
		await Promise.resolve();
		assert.equal(requests.length, 3, "removal during token mint skips georss");
	} finally {
		if (layer._group) remove(layer, map);
	}
});

test("Marine waits for all tiles and rejects interleaved old batches", () => {
	requests.length = 0;
	const layer = new MarineTrafficLayerProvider().create(), map = mapAt(6);
	map.east = 6.1; // two adjacent z6 tiles
	try {
		const group = add(layer, map);
		assert.equal(requests.length, 2);
		layer._fetchGuarded();
		assert.equal(requests.length, 4);
		reply(requests[2], { data: { rows: [ship("current", "1")] } });
		assert.equal(group.layers.size, 0, "partial batch is not rendered");
		reply(requests[0], { data: { rows: [ship("stale", "2")] } });
		reply(requests[1], { data: { rows: [] } });
		assert.equal(group.layers.size, 0, "old batch completion cannot render");
		reply(requests[3], { data: { rows: [] } });
		assert.match(names(group)[0], /current/);

		layer._fetchGuarded();
		layer._onViewChange();
		reply(requests[4], { data: { rows: [ship("panned", "3")] } });
		reply(requests[5], { data: { rows: [] } });
		assert.match(names(group)[0], /current/);

		layer._fetchGuarded();
		remove(layer, map);
		const newGroup = add(layer, map);
		reply(requests[6], { data: { rows: [ship("removed", "4")] } });
		reply(requests[7], { data: { rows: [] } });
		assert.equal(newGroup.layers.size, 0);
		reply(requests[8], { data: { rows: [ship("re-added", "5")] } });
		reply(requests[9], { data: { rows: [] } });
		assert.match(names(newGroup)[0], /re-added/);
	} finally {
		if (layer._group) remove(layer, map);
	}
});

function fail(req, status = 429) {
	req.onload({ status, responseText: "" });
}

function useTimers(t) {
	t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1_700_000_000_000 });
	return t.mock.timers;
}

test("interval polls let a slow Flights request finish, then resume", (t) => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new FlightsLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	try {
		timers.tick(20000); // two 10s ticks while the first request is pending
		assert.equal(requests.length, 1, "ticks do not replace a pending request");
		reply(requests[0], { states: [flight("slow")] });
		assert.match(names(group)[0], /slow/);
		timers.tick(10000);
		assert.equal(requests.length, 2, "polling resumes after success");
		requests[1].ontimeout();
		assert.match(names(group)[0], /slow/, "a failed poll keeps aircraft");
		timers.tick(10000);
		assert.equal(requests.length, 3, "polling resumes after failure");
	} finally {
		remove(layer, map);
	}
});

test("Flights marks failed refreshes, recovers on the same marker and expires without another reply", t => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new FlightsLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	try {
		const state = flight("ABC");
		reply(requests.shift(), { states: [state] });
		const [marker] = group.layers;
		timers.tick(10000);
		fail(requests.shift());
		assert.match(marker.tip, /Not updated since/);
		assert.match(marker._dwData.name, /ABC: Not updated since/);
		assert.equal(marker._dwData.label, undefined);
		assert.ok(marker.options.opacity < 1);
		const note = marker.tip;
		timers.tick(10000);
		reply(requests.shift(), { error: "rate limited" });
		assert.equal(marker.tip, note);
		state[5] = 0;
		timers.tick(10000);
		reply(requests.shift(), { states: [state] });
		assert.equal([...group.layers][0], marker);
		assert.deepEqual(marker.latlng, [2, 0]);
		assert.equal(marker.options.opacity, 1);
		assert.equal(marker._dwData.name, "ABC");
		assert.doesNotMatch(marker.tip, /Not updated/);
		timers.tick(59999);
		assert.equal(group.layers.size, 1, "old expiry was cancelled");
		timers.tick(1);
		assert.equal(group.layers.size, 0, "even a hung poll cannot keep a minute-old position");
	} finally { remove(layer, map); }
});

test("Flights skips malformed rows, keeps valid zero coordinates and honours an empty sky", () => {
	requests.length = 0;
	const layer = new FlightsLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	try {
		const invalid = flight("bad"), valid = flight("valid");
		invalid[6] = 91;
		valid[6] = 0;
		reply(requests.shift(), { states: [invalid, null, valid] });
		assert.equal(group.layers.size, 1);
		assert.match(names(group)[0], /valid/);
		layer._fetchGuarded();
		reply(requests.shift(), { states: [null, invalid] });
		assert.match(names(group)[0], /valid.*Not updated/);
		layer._fetchGuarded();
		reply(requests.shift(), { states: null });
		assert.equal(group.layers.size, 0);
	} finally { remove(layer, map); }
});

test("Waze refreshes a changed alert and driver, including their 3D details", async () => {
	requests.length = 0;
	const layer = new WazeLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	const send = async (x, type, street, userName) => {
		await Promise.resolve();
		const location = { x, y: 1 };
		reply(requests.shift(), { alerts: [{ id: 1, type, street, location }],
			users: [{ id: 2, userName, location }] });
	};
	try {
		await send(2, "HAZARD", "A", "driver");
		layer._fetchGuarded();
		await send(0, "ROAD_CLOSED", "B", "guest");
		const [alert, driver] = group.layers;
		assert.deepEqual(alert.latlng, [1, 0]);
		assert.match(alert.tip, /Road Closed/);
		assert.match((alert.icon || alert.options.icon).html, /⛔/);
		assert.equal(alert._dwData.name, "Road Closed — B");
		assert.equal(driver._dwData.name, "Active Waze driver");
	} finally { remove(layer, map); }
});

function traffic(x = 1) {
	const location = { x, y: 2 };
	return {
		alerts: [{ id: 1, type: "HAZARD", street: "<road>", location, pubMillis: Date.now() }],
		jams: [{ id: 1, level: 4, speed: 5, line: [location, { x, y: 3 }] }],
		users: [{ id: 1, location, userName: "guest", speed: 10 }],
	};
}

test("Waze marks a failed refresh once, then restores the same markers and traffic line", async t => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new WazeLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	try {
		await Promise.resolve();
		reply(requests.shift(), traffic());
		const [alert, jam, driver] = group.layers;
		const received = new Date().toLocaleTimeString();
		timers.tick(30000);
		await Promise.resolve();
		fail(requests.shift(), 503);
		const faded = names(group);
		assert.equal(faded.length, 3);
		for (const tip of faded) {
			assert.ok(tip.includes(`Not updated since ${received}`), tip);
			assert.doesNotMatch(tip, /Active Waze|km\/h|ago|<road>/);
		}
		for (const m of [alert, driver]) {
			assert.ok(m.options.opacity < 1);
			assert.match(m._dwData.name, /Not updated since/);
			assert.equal(m._dwData.color, "#9E9E9E");
		}
		assert.ok(jam.options.opacity < 0.8);
		assert.equal(jam.options.color, "#9E9E9E");
		timers.tick(30000);
		await Promise.resolve();
		reply(requests.shift(), { error: "failed" });
		assert.deepEqual(names(group), faded);
		layer._fetchGuarded();
		await Promise.resolve();
		reply(requests.shift(), traffic(0));
		assert.deepEqual([...group.layers], [alert, jam, driver]);
		for (const m of [alert, driver]) {
			assert.deepEqual(m.latlng, [2, 0]);
			assert.equal(m.options.opacity, 1);
		}
		assert.equal(alert._dwData.color, "#F0A500");
		assert.equal(driver._dwData.color, "#33ccff");
		assert.equal(driver._dwData.name, "Active Waze driver");
		assert.equal(jam.options.opacity, 0.8);
		assert.equal(jam.options.color, "#D9534F");
		assert.deepEqual(jam.latlng, [[2, 0], [3, 0]]);
		assert.doesNotMatch(names(group).join(), /Not updated/);
		timers.tick(30001);
		assert.equal(group.layers.size, 3, "previous expiry cancelled");
	} finally { remove(layer, map); }
});

test("Waze expires the last good view even if refreshes fail or never return", async t => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new WazeLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	try {
		await Promise.resolve();
		reply(requests.shift(), traffic());
		timers.tick(30000);
		await Promise.resolve();
		requests.shift().ontimeout();
		timers.tick(59999);
		assert.equal(group.layers.size, 3);
		timers.tick(1);
		assert.equal(group.layers.size, 0);
	} finally { remove(layer, map); }
});

test("Waze distinguishes bad replies from an empty view and ignores late failures", async t => {
	useTimers(t);
	requests.length = 0;
	const layer = new WazeLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	const poll = async () => {
		layer._fetchGuarded();
		await Promise.resolve();
		return requests.shift();
	};
	try {
		await Promise.resolve();
		const old = requests.shift();
		reply(await poll(), traffic());
		fail(old);
		assert.doesNotMatch(names(group).join(), /Not updated/);
		for (const bad of [{}, { error: "failed", alerts: [] }, { alerts: {} }, { users: [null] }, { jams: [{ id: 2, line: [] }] }]) {
			reply(await poll(), bad);
			assert.equal(group.layers.size, 3);
			assert.match(names(group)[0], /Not updated/);
			reply(await poll(), traffic());
		}
		reply(await poll(), { alerts: [], users: [], jams: [] });
		assert.equal(group.layers.size, 0);
	} finally { remove(layer, map); }
});

test("a view change or tab return refreshes at once despite a pending request", (t) => {
	const timers = useTimers(t);
	const doc = globalThis.document = new EventTarget();
	requests.length = 0;
	const layer = new FlightsLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	try {
		layer._onViewChange();
		timers.tick(400);
		assert.equal(requests.length, 2, "view change refreshes after its debounce");
		reply(requests[0], { states: [flight("old-view")] });
		assert.equal(group.layers.size, 0);
		timers.tick(10000);
		assert.equal(requests.length, 2, "old reply does not release the newer request");
		doc.hidden = true;
		doc.dispatchEvent(new Event("visibilitychange"));
		doc.hidden = false;
		doc.dispatchEvent(new Event("visibilitychange"));
		assert.equal(requests.length, 3, "tab return refreshes immediately");
		reply(requests[1], { states: [flight("hidden")] });
		assert.equal(group.layers.size, 0);
		reply(requests[2], { states: [flight("latest")] });
		assert.match(names(group)[0], /latest/);
	} finally {
		remove(layer, map);
		delete globalThis.document;
	}
});

test("a request that never settles cannot stop polling for good", (t) => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new FlightsLayerProvider().create(), map = mapAt();
	add(layer, map);
	try {
		timers.tick(50000);
		assert.equal(requests.length, 1);
		timers.tick(10000);
		assert.equal(requests.length, 2, "a lost request is replaced after a minute");
		timers.tick(50000);
		assert.equal(requests.length, 2, "the replacement gets its own full wait");
	} finally {
		remove(layer, map);
	}
});

test("Waze holds its poll through the token and traffic requests", async (t) => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new WazeLayerProvider().create(), map = mapAt();
	const group = add(layer, map);
	try {
		await Promise.resolve();
		timers.tick(30000);
		await Promise.resolve();
		assert.equal(requests.length, 1);
		reply(requests[0], { alerts: [{ id: 1, type: "HAZARD", location: { x: 1, y: 2 } }] });
		assert.equal(group.layers.size, 1);
		timers.tick(30000);
		await Promise.resolve();
		assert.equal(requests.length, 2);
	} finally {
		remove(layer, map);
	}
});

test("Marine waits for a slow batch across interval ticks", (t) => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new MarineTrafficLayerProvider().create(), map = mapAt(6);
	map.east = 6.1;
	const group = add(layer, map);
	try {
		reply(requests[0], { data: { rows: [ship("slow", "1")] } });
		timers.tick(20000);
		assert.equal(requests.length, 2, "one unanswered tile keeps the batch pending");
		requests[1].ontimeout();
		assert.match(names(group)[0], /slow/, "successful tile still renders");
		timers.tick(20000);
		assert.equal(requests.length, 4);
	} finally {
		remove(layer, map);
	}
});

test("Marine keeps and marks ships when every tile fails, but a real empty reply clears them", (t) => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new MarineTrafficLayerProvider().create(), map = mapAt(6);
	const group = add(layer, map);
	const next = () => { timers.tick(20000); return requests.at(-1); };
	try {
		reply(requests[0], { data: { rows: [ship("Kestrel", "1")] } });
		assert.doesNotMatch(names(group)[0], /Not updated/);
		for (const bad of [(q) => fail(q), (q) => q.onerror(), (q) => q.ontimeout(),
			(q) => reply(q, null), (q) => reply(q, { error: "rate limited" }),
			(q) => reply(q, [{ error: "rate limited" }])]) {
			bad(next());
			assert.equal(group.layers.size, 1);
			assert.match(names(group)[0], /Kestrel/);
			assert.match(names(group)[0], /Not updated since/);
			assert.ok([...group.layers][0].options.opacity < 1);
			assert.match([...group.layers][0]._dwData.name, /Kestrel: Not updated since/, "3D hover");
			assert.ok(![...group.layers][0]._dwData.label, "no long text over the 3D dot");
		}
		map.zoom = 7; // tile grid changes, the ship is still inside the failed tile
		fail(next());
		assert.match(names(group)[0], /Kestrel/);
		reply(next(), { data: { rows: [ship("Kestrel", "1")] } });
		assert.doesNotMatch(names(group)[0], /Not updated/, "fresh reply clears the mark");
		assert.equal([...group.layers][0].options.opacity, 1);
		reply(next(), { data: { rows: [] } });
		assert.equal(group.layers.size, 0);
		fail(next());
		assert.equal(group.layers.size, 0, "a later failure does not bring cleared ships back");
	} finally {
		remove(layer, map);
	}
});

test("Marine combines fresh tiles with old ships from failed tiles only", (t) => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new MarineTrafficLayerProvider().create(), map = mapAt(6);
	map.east = 6.1;
	const group = add(layer, map);
	const east = (name, id) => ({ LAT: "0.15", LON: "6", SHIPNAME: name, SHIP_ID: id });
	const tip = (name) => names(group).find((x) => x.includes(name));
	try {
		reply(requests[0], { data: { rows: [ship("West", "1")] } });
		reply(requests[1], { data: { rows: [east("Mover", "2"), { ...east("East", "3"), LON: "6.08" }] } });
		timers.tick(20000);
		reply(requests[2], { data: { rows: [{ ...east("Mover", "2"), LON: "5" }] } });
		fail(requests[3]);
		assert.equal(tip("West"), undefined, "successful tile drops a departed ship");
		assert.match(tip("East"), /Not updated/);
		assert.doesNotMatch(tip("Mover"), /Not updated/);
		assert.equal(names(group).length, 2, "a ship that changed tile appears once");

		map.west = 20.1; map.east = 20.2; // failed tile elsewhere keeps nothing from here
		timers.tick(20000);
		fail(requests[4]);
		assert.equal(group.layers.size, 0);
		assert.equal(group._dwMarine.size, 0, "ships outside the view are not retained");
	} finally {
		remove(layer, map);
	}
});

test("Marine drops unrefreshed ships after ten minutes and labels mixed clusters", (t) => {
	const timers = useTimers(t);
	requests.length = 0;
	const layer = new MarineTrafficLayerProvider().create(), map = mapAt(6);
	const group = add(layer, map);
	try {
		reply(requests[0], { data: { rows: [ship("A", "1"), ship("B", "2")] } });
		assert.doesNotMatch(names(group)[0], /not updated/);
		for (let i = 1; i <= 30; i++) {
			timers.tick(20000);
			fail(requests[i]);
			assert.match(names(group)[0], /2 vessels.*2 not updated/);
			assert.equal([...group.layers][0]._dwData.name, "2 vessels, 2 not updated");
		}
		timers.tick(20000);
		fail(requests[31]);
		assert.equal(group.layers.size, 0);
		assert.equal(group._dwMarine.size, 0);
	} finally {
		remove(layer, map);
	}
});

test("Marine requests both sides of the date line and draws ships in the visible world", () => {
	for (const [west, east, center] of [[179, 181, 180], [-181, -179, -180], [179, -179, 180], [539, 541, 540]]) {
		requests.length = 0;
		const map = Object.assign(mapAt(8), { west, east, getCenter: () => ({ lat: 0.15, lng: center }) });
		const layer = new MarineTrafficLayerProvider().create(), group = add(layer, map);
		try {
			const columns = () => requests.map(req => Number(req.url.match(/\/X:(\d+)/)[1])).sort((a, b) => a - b);
			assert.deepEqual(columns(), [0, 255], `longitude ${west} to ${east}`);
			const answer = stale => {
				for (const req of requests.splice(0)) {
					const first = req.url.includes("/X:0/");
					if (first && stale) fail(req);
					else reply(req, [{ ...ship(first ? "E" : "W", first ? "1" : "2"), LON: first ? -179.5 : 179.5 }]);
				}
			};
			const positions = () => [...group.layers].map(m => m.latlng[1]).sort((a, b) => a - b);
			answer(false);
			assert.deepEqual(positions(), [center - 0.5, center + 0.5]);
			layer._fetchGuarded();
			answer(true);
			assert.deepEqual(positions(), [center - 0.5, center + 0.5]);
			assert.equal(names(group).filter(tip => tip.includes("Not updated")).length, 1);
		} finally { remove(layer, map); }
	}
});

test("Marine covers the whole of a large view within its request limit", () => {
	// 1920 x 1080 around Brisbane at each zoom Marine fetches at full detail.
	for (const zoom of [6, 6.5, 7, 8]) {
		requests.length = 0;
		const layer = new MarineTrafficLayerProvider().create(), map = mapAt(zoom);
		const scale = 2 ** (8 - zoom);
		Object.assign(map, { west: 153 - 5.3 * scale, east: 153 + 5.3 * scale,
			south: -27 - 2.6 * scale, north: -27 + 2.6 * scale });
		const group = add(layer, map);
		try {
			const inset = 0.1;
			const ships = [["NW", map.north - inset, map.west + inset], ["NE", map.north - inset, map.east - inset],
				["Middle", -27, 153],
				["SW", map.south + inset, map.west + inset], ["SE", map.south + inset, map.east - inset]]
				.map(([name, LAT, LON], i) => ({ LAT, LON, SHIPNAME: name, MMSI: String(i + 1) }));
			assert.ok(requests.length <= 25, `zoom ${zoom}: ${requests.length} requests`);
			for (const req of [...requests]) {
				assert.match(req.url, /z:\d+\/X:\d+\/Y:\d+\//, "tiles require whole zooms and indices");
				const [, apiZ, x, y] = req.url.match(/z:(\d+)\/X:(\d+)\/Y:(\d+)/).map(Number);
				const n = 2 ** (apiZ - 1); // MarineTraffic numbers its tiles one zoom lower
				const rows = ships.filter(({ LAT, LON }) =>
					Math.floor((LON + 180) / 360 * n) === x &&
					Math.floor((1 - Math.asinh(Math.tan(LAT * Math.PI / 180)) / Math.PI) / 2 * n) === y);
				reply(req, { data: { rows } });
			}
			for (const { SHIPNAME } of ships) {
				assert.ok(names(group).some(tip => tip.includes(`<b>${SHIPNAME}</b>`)),
					`zoom ${zoom}: ship at ${SHIPNAME} is missing`);
			}
		} finally { remove(layer, map); }
	}
});
