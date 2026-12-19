import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { hasSheet, loadSheet } from "../src/lidar/sheet.js";
import { _HIST_TRIANGLES, _triAffine, makeDistortableMapOverlay } from "../src/providers/qld-historical-maps.js";

// A scan whose colour encodes its own position: red = column, green = row.
const W = 200, H = 100;
const scan = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) scan.data.set([x, y, 7, 255], (y * W + x) * 4);

const URL_A = "https://apps.information.qld.gov.au/a/original", URL_B = "https://apps.information.qld.gov.au/b/original";
const Z = 14, X = 15000, Y = 9400; // a sheet covering exactly tiles X..X+1, Y
const lng = x => x / 2 ** Z * 360 - 180;
const lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** Z))) * 180 / Math.PI;
const corners = [[lat(Y), lng(X)], [lat(Y), lng(X + 2)], [lat(Y + 1), lng(X + 2)], [lat(Y + 1), lng(X)]];
const tile = { x: X, y: Y, z: Z };
const px = (rgba, col, row) => [...rgba.slice((row * 257 + col) * 4, (row * 257 + col) * 4 + 4)];

let requests, store, canvases, markers, controls, overlay, broken;

// Just enough browser: box-averaging canvas, and the overlay's Leaflet calls.
function fakeCanvas() {
	const canvas = { width: 0, height: 0 };
	canvas.getContext = () => ({
		drawImage(from, _x, _y, w, h) {
			canvas.data = new Uint8ClampedArray(w * h * 4);
			const fw = from.naturalWidth ?? from.width, fh = from.naturalHeight ?? from.height;
			const kx = fw / w, ky = fh / h;
			for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) {
				let sum = 0, n = 0;
				for (let j = Math.floor(y * ky); j < (y + 1) * ky; j++) for (let i = Math.floor(x * kx); i < (x + 1) * kx; i++, n++) {
					sum += from.data[(j * fw + i) * 4 + k];
				}
				canvas.data[(y * w + x) * 4 + k] = sum / n;
			}
		},
		getImageData(x0, y0, w, h) {
			assert.ok(x0 >= 0 && y0 >= 0 && x0 + w <= canvas.width && y0 + h <= canvas.height, "reads stay on the scan");
			const data = new Uint8ClampedArray(w * h * 4);
			for (let y = 0; y < h; y++) {
				const from = ((y0 + y) * canvas.width + x0) * 4;
				data.set(canvas.data.subarray(from, from + w * 4), y * w * 4);
			}
			return { data };
		},
	});
	canvases.push(canvas);
	return canvas;
}
const element = () => {
	const parts = {}, handlers = {};
	return {
		style: {}, classList: { add() {}, remove() {}, toggle: () => true }, appendChild() {}, remove() {},
		setAttribute() {},
		addEventListener: (name, fn) => { handlers[name] = fn; },
		click: () => handlers.click(),
		querySelector: s => parts[s] ??= element(),
	};
};
globalThis.document = { createElement: () => fakeCanvas() };
globalThis.Image = class {
	naturalWidth = W; naturalHeight = H; data = scan.data;
	addEventListener() {}
	set src(url) { if (url.startsWith("blob:")) setImmediate(() => broken ? this.onerror() : this.onload()); }
};
globalThis.GM_getValue = (key, fallback) => store[key] ?? fallback;
globalThis.GM_setValue = (key, value) => { store[key] = value; };
globalThis.GM_xmlhttpRequest = req => {
	const entry = { ...req, aborted: false };
	requests.push(entry);
	return { abort() { entry.aborted = true; } };
};
globalThis.L = {
	DomUtil: { create: (_tag, name) => { const el = element(); if (name === "dw-histmap-ctl") controls = el; return el; } },
	DomEvent: { disableClickPropagation() {}, disableScrollPropagation() {} },
	divIcon: () => ({}),
	marker(ll) {
		const on = {};
		const m = {
			addTo: () => m, remove() {}, on: (name, fn) => { on[name] = fn; }, drop: () => on.dragend(),
			setLatLng: next => { ll = next; }, getLatLng: () => ({ lat: ll[0], lng: ll[1] }),
		};
		markers.push(m);
		return m;
	},
};
function makeMap() {
	const pane = element(), box = element(), events = [];
	const map = {
		events, getPane: () => pane, getContainer: () => box, on() {}, off() {},
		latLngToLayerPoint: p => ({ x: p.lng, y: p.lat }),
		fire: name => events.push([name, hasSheet(map)]),
	};
	return map;
}
function place(map, url = URL_A) {
	markers = [];
	overlay = makeDistortableMapOverlay(map, { url, corners });
	return overlay;
}
const reply = (i = requests.length - 1) => requests[i].onload({ status: 200, response: new ArrayBuffer(8) });

beforeEach(() => {
	overlay?.remove();
	requests = []; store = {}; canvases = []; broken = false;
});

test("without a sheet on this map, loading explains what to do", async () => {
	const map = makeMap();
	assert.equal(hasSheet(map), false);
	await assert.rejects(loadSheet(map, tile), /No historical map is placed.*line it up/);
	place(makeMap());
	assert.equal(hasSheet(map), false, "a sheet on another map does not count");
	await assert.rejects(loadSheet(map, tile), /No historical map/);
	assert.equal(requests.length, 0);
});

test("samples sit on tile vertices, joins match, and off-sheet tiles need no download", async () => {
	const map = makeMap();
	place(map);
	const off = await loadSheet(map, { ...tile, x: X + 3 });
	assert.equal(off.length, 257 * 257 * 4);
	assert.ok(off.every(v => v === 0));
	assert.equal(requests.length, 0);
	const both = [tile, { ...tile, x: X + 1 }].map(t => loadSheet(map, t));
	assert.equal(requests.length, 1, "tiles share one download");
	assert.ok(requests[0].anonymous);
	assert.equal(requests[0].url, URL_A);
	reply();
	const [a, b] = await Promise.all(both);
	assert.ok(a instanceof Uint8ClampedArray && a.length === 257 * 257 * 4);
	assert.deepEqual(px(a, 0, 0), [0, 0, 7, 255]);
	assert.deepEqual(px(b, 256, 256), [199, 99, 7, 255]);
	for (const [col, row] of [[64, 64], [128, 200], [250, 10]]) {
		const [red, green] = px(a, col, row);
		assert.ok(Math.abs(red - (col / 512 * W - 0.5)) <= 0.51 && Math.abs(green - (row / 256 * H - 0.5)) <= 0.51);
	}
	for (let row = 0; row <= 256; row++) assert.deepEqual(px(a, 256, row), px(b, 0, row));
	// The tile above touches the sheet only along its bottom row of vertices.
	const above = await loadSheet(map, { ...tile, y: Y - 1 });
	assert.equal(px(above, 100, 256)[3], 255);
	assert.equal(px(above, 100, 255)[3], 0);
});

test("zoomed out, it reads a smaller averaged copy and leaves the rest transparent", async () => {
	const map = makeMap();
	place(map);
	const load = loadSheet(map, { x: X >> 3, y: Y >> 3, z: Z - 3 });
	reply();
	const rgba = await load;
	assert.ok(canvases.length > 1 && canvases.at(-1).width < W);
	const filled = Array.from({ length: 257 * 257 }, (_, i) => rgba[i * 4 + 3]).filter(Boolean).length;
	assert.equal(filled, 65 * 33);
});

test("a moved point bends the sheet as on the flat map, without downloading again", async () => {
	const map = makeMap();
	place(map);
	const first = loadSheet(map, tile);
	reply();
	const before = await first;
	const to = [lat(Y + 0.6), lng(X + 0.8)];
	markers[4].setLatLng(to);
	map.events.length = 0;
	assert.deepEqual(await loadSheet(map, tile), before, "a drag in progress is not used");
	markers[4].drop();
	assert.deepEqual(map.events, [["dw:sheetchange", true]]);
	const after = await loadSheet(map, tile);
	assert.equal(requests.length, 1);
	// Expected position from the overlay's own CSS transform for each triangle.
	const at = i => i === 4 ? [0.8 * 256, 0.6 * 256] : [i % 3 * 256, Math.floor(i / 3) * 128];
	const inside = ([x, y], t) => {
		const side = (p, q) => Math.sign((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]));
		const s = [side(t[0], t[1]), side(t[1], t[2]), side(t[2], t[0])];
		return s.every(v => v > 0) || s.every(v => v < 0);
	};
	let checked = 0;
	for (let row = 5; row < 256; row += 31) for (let col = 5; col < 256; col += 29) {
		const tri = _HIST_TRIANGLES.find(t => inside([col, row], t.map(at)));
		if (!tri) continue;
		const [a, b, c, d, e, f] = _triAffine(tri.map(at), tri.map(i => [i % 3 * W / 2, Math.floor(i / 3) * H / 2]));
		const [red, green] = px(after, col, row);
		assert.ok(Math.abs(red - (a * col + c * row + e - 0.5)) <= 0.51, `${col},${row}`);
		assert.ok(Math.abs(green - (b * col + d * row + f - 0.5)) <= 0.51, `${col},${row}`);
		checked++;
	}
	assert.ok(checked > 50);
	// Placing the sheet again uses the saved alignment; Reset forgets it.
	place(map);
	const restored = loadSheet(map, tile);
	reply();
	const again = await restored; // saved to six decimals, so the outermost vertices may fall just outside
	for (let row = 1; row < 256; row++) for (let col = 1; col < 256; col++) {
		px(again, col, row).forEach((v, k) => assert.ok(Math.abs(v - px(after, col, row)[k]) <= 1));
	}
	controls.querySelector(".dw-histmap-fit").click();
	assert.deepEqual(await loadSheet(map, tile), before);
});

test("placing, swapping, resetting and removing each announce one change", () => {
	const map = makeMap();
	place(map);
	place(map, URL_B);
	controls.querySelector(".dw-histmap-fit").click();
	overlay.remove();
	overlay.remove();
	const sheetEvents = map.events.filter(e => e[0] === "dw:sheetchange");
	assert.deepEqual(sheetEvents.map(e => e[1]), [true, true, true, false]);
	assert.ok(map.events.some(e => e[0] === "dw:panel-opened"), "opening a sheet announces the panel");
	place(map);
	const other = makeMap();
	place(other);
	assert.deepEqual(sheetEvents.at(-1), ["dw:sheetchange", false], "moved to another map");
	assert.equal(hasSheet(other), true);
});

test("cancelling one tile leaves others loading; removing the sheet stops the download", async () => {
	const map = makeMap(), stop = new AbortController();
	place(map);
	const first = loadSheet(map, tile, stop.signal), second = loadSheet(map, tile);
	stop.abort();
	await assert.rejects(first, { name: "AbortError" });
	assert.equal(requests[0].aborted, false);
	await assert.rejects(loadSheet(map, tile, stop.signal), { name: "AbortError" });
	overlay.remove();
	await assert.rejects(second, { name: "AbortError" });
	assert.equal(requests[0].aborted, true);
	place(map);
	const third = loadSheet(map, tile);
	reply();
	await third;
	overlay.remove();
	assert.ok(canvases.every(c => c.width === 0), "pixels are freed");
});

test("failures are explained and can be retried", async () => {
	const map = makeMap();
	place(map);
	for (const [answer, message] of [
		[r => r.onload({ status: 503 }), /couldn't download the scan \(HTTP 503\)/],
		[r => r.ontimeout(), /couldn't download the scan \(timeout\)/],
		[r => r.onload({ status: 200, response: new ArrayBuffer(0) }), /empty/],
		[r => { broken = true; r.onload({ status: 200, response: new ArrayBuffer(8) }); }, /not a readable image/],
	]) {
		const load = loadSheet(map, tile);
		answer(requests.at(-1));
		await assert.rejects(load, message);
	}
	broken = false;
	const load = loadSheet(map, tile);
	assert.equal(requests.length, 5);
	reply();
	assert.equal(px(await load, 9, 9)[3], 255);
	await assert.rejects(loadSheet(map, { x: 0, y: 2, z: 1 }), RangeError);
});
