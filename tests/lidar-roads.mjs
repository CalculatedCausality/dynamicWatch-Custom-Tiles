import assert from "node:assert/strict";
import { test } from "node:test";
import { loadRoadMask } from "../src/lidar/roads.js";

const WORLD = 20037508.342789244, N = 257;
const tile = { x: 121192, y: 75936, z: 17 }; // NW corner of a zoom 15 block
const cell = 2 * WORLD / 2 ** 17 / 256;
const latitude = (t, row) => Math.atan(Math.sinh(Math.PI * (1 - 2 * (t.y * 256 + row) / 256 / 2 ** t.z)));
// Sample position in `t` → Web Mercator metres.
const at = (t, col, row) => [-WORLD + (t.x * 256 + col) * cell, WORLD - (t.y * 256 + row) * cell];
const body = (paths, more) => JSON.stringify({
	spatialReference: { wkid: 102100, latestWkid: 3857 },
	features: paths.map(p => ({ attributes: {}, geometry: { paths: p } })), ...more,
});
// Each test uses its own blocks, because loaded blocks stay cached.
const away = (blocks) => ({ ...tile, x: tile.x + blocks * 4 });
function serve(reply) {
	const calls = [];
	globalThis.GM_xmlhttpRequest = req => {
		calls.push(new URL(req.url));
		assert.ok(req.anonymous);
		const r = reply(calls.length, calls.at(-1).searchParams);
		queueMicrotask(() => req.onload(typeof r === "string" ? { status: 200, responseText: r } : r));
	};
	return calls;
}

test("marks six ground metres around segments, not their vertices or extensions", async () => {
	const calls = serve(() => body([[[at(tile, 60, 100), at(tile, 200, 100)]], [[at(tile, 100, 200), at(tile, 100, 200)]]]));
	const mask = await loadRoadMask(tile);
	assert.ok(mask instanceof Uint8Array);
	assert.equal(mask.length, N * N);
	const step = cell * Math.cos(latitude(tile, 100));
	for (let row = 0; row < N; row++) for (let col = 0; col < N; col++) {
		const line = Math.hypot(Math.max(60 - col, 0, col - 200), row - 100);
		const metres = Math.min(line, Math.hypot(col - 100, row - 200)) * step;
		if (Math.abs(metres - 6) > 0.01) assert.equal(mask[row * N + col], metres < 6 ? 1 : 0, `${col},${row}`);
	}
	const q = calls[0].searchParams;
	assert.match(calls[0].pathname, /RoadsAndTracks\/MapServer\/10\/query$/);
	assert.match(q.get("where"), /<> 'Ferry'.*<> 'Proposed'/);
	const [west, south, east, north] = q.get("geometry").split(",").map(Number);
	const pad = 6 / Math.cos(latitude(tile, 0)), [x, y] = at(tile, 0, 0), span = 1024 * cell;
	assert.ok(west < x - pad && east > x + span + pad && north > y + pad && south < y - span - pad);
});

test("tiles in a block share one request and agree along their joins", async () => {
	const t = away(1);
	const calls = serve(() => body([[[at(t, 180, 150), at(t, 330, 300), at(t, 10, 259)]]]));
	const [a, right, below] = await Promise.all([t, { ...t, x: t.x + 1 }, { ...t, y: t.y + 1 }].map(v => loadRoadMask(v)));
	assert.equal(calls.length, 1);
	let edge = 0;
	for (let i = 0; i < N; i++) {
		assert.equal(a[i * N + 256], right[i * N]);
		assert.equal(a[256 * N + i], below[i]);
		edge += a[i * N + 256] && 1;
		edge += a[256 * N + i] && 1;
	}
	assert.ok(edge > 20);
	a.fill(1); // a caller's copy, not the cache
	assert.ok((await loadRoadMask(t)).includes(0));
	assert.equal(calls.length, 1);
});

test("follows pages and refuses partial results", async () => {
	const t = away(2), blank = Array.from({ length: 2000 }, () => [[at(t, -900, 0), at(t, -901, 0)]]);
	const calls = serve(n => n === 1 ? body(blank, { exceededTransferLimit: true }) : body([[[at(t, 0, 9), at(t, 256, 9)]]]));
	assert.equal((await loadRoadMask(t))[9 * N + 128], 1);
	assert.deepEqual(calls.map(c => c.searchParams.get("resultOffset")), ["0", "2000"]);
	serve(() => body(blank.slice(1), { exceededTransferLimit: true }));
	await assert.rejects(loadRoadMask(away(3)), /incomplete/);
	const endless = serve(() => body(blank, { exceededTransferLimit: true }));
	await assert.rejects(loadRoadMask(away(3)), /too many/);
	assert.equal(endless.length, 5);
});

test("failures reject, are not cached, and an empty area is all zero", async () => {
	const t = away(4);
	for (const [reply, reason] of [
		[{ status: 503, responseText: "" }, /HTTP 503/],
		['{"error":{"code":400,"message":"Broken"}}', /Broken/],
		["<html>", /unreadable/], ["null", /unexpected response/], ["{}", /unexpected response/],
		[JSON.stringify({ features: [{}], spatialReference: { wkid: 4326 } }), /projection/],
		[JSON.stringify({ features: [{}], spatialReference: { wkid: 102100 } }), /without a line/],
		[body([[[[1, 2], ["NaN", "NaN"]]]]), /damaged/],
	]) {
		serve(() => reply);
		await assert.rejects(loadRoadMask(t), reason);
	}
	globalThis.GM_xmlhttpRequest = req => { queueMicrotask(req.ontimeout); };
	await assert.rejects(loadRoadMask(t), /timeout/);
	serve(() => body([]));
	assert.ok((await loadRoadMask(t)).every(v => v === 0));
	await assert.rejects(loadRoadMask({ x: -1, y: 0, z: 17 }), RangeError);
});

test("cancelling detaches one caller; the last one stops the request", async () => {
	const requests = [];
	let aborted = 0;
	globalThis.GM_xmlhttpRequest = req => { requests.push(req); return { abort() { aborted++; } }; };
	const cancelled = { name: "AbortError" };
	await assert.rejects(loadRoadMask(away(5), AbortSignal.abort()), cancelled);
	assert.equal(requests.length, 0);
	const one = new AbortController(), all = new AbortController();
	const first = loadRoadMask(away(5), one.signal), second = loadRoadMask(away(5), all.signal);
	const others = [6, 7].map(n => loadRoadMask(away(n), all.signal)); // the second of these queues
	assert.equal(requests.length, 2);
	one.abort();
	await assert.rejects(first, cancelled);
	assert.equal(aborted, 0);
	requests[0].onload({ status: 200, responseText: body([]) });
	await second;
	assert.equal(requests.length, 3);
	all.abort();
	await Promise.all(others.map(p => assert.rejects(p, cancelled)));
	assert.equal(aborted, 2);
	serve(() => body([])); // slots were released and nothing cancelled was kept
	await Promise.all([6, 7].map(n => loadRoadMask(away(n))));
});

test("least recently used blocks expire", async () => {
	const calls = serve(() => body([]));
	const before = away(100);
	await loadRoadMask(before);
	for (let i = 1; i <= 63; i++) await loadRoadMask(away(100 + i));
	await loadRoadMask(before); // refreshed, so the next block evicts 101
	await loadRoadMask(away(164));
	await loadRoadMask(before);
	assert.equal(calls.length, 65);
	await loadRoadMask(away(101));
	assert.equal(calls.length, 66);
});

// Real anonymous State data: LIVE=1 node --test tests/lidar-roads.mjs
test("live: South Boundary Road is masked", { skip: !process.env.LIVE }, async () => {
	globalThis.GM_xmlhttpRequest = ({ url, headers, onload, onerror }) => {
		fetch(url, { headers, credentials: "omit" })
			.then(async r => onload({ status: r.status, responseText: await r.text() }), onerror);
	};
	const lat = -27.44556157 * Math.PI / 180, lng = 152.86264532;
	const px = (lng + 180) / 360 * 2 ** 25, py = (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * 2 ** 25;
	const t = { x: Math.floor(px / 256), y: Math.floor(py / 256), z: 17 };
	const mask = await loadRoadMask(t);
	const share = mask.reduce((a, b) => a + b) / mask.length;
	console.log(t, Math.round(px % 256), Math.round(py % 256), "share", share.toFixed(4));
	assert.equal(mask[Math.round(py % 256) * N + Math.round(px % 256)], 1);
	assert.ok(share > 0.005 && share < 0.5);
});
