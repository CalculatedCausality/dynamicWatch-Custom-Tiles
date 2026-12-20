import assert from "node:assert/strict";
import { test } from "node:test";

for (const cores of [2, 8]) test(`Lost Tracks schedules bursts on ${cores} logical cores`, async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const workers = [], sent = [];
	class ControlledWorker {
		constructor() { workers.push(this); }
		postMessage({ h }) {
			assert.equal(this.busy, undefined);
			this.busy = h[0];
			sent.push(this.busy);
		}
		finish() {
			delete this.busy;
			this.onmessage({ data: new Uint8Array(288 * 288) });
		}
		terminate() { this.stopped = true; }
	}
	for (const [name, value] of Object.entries({ navigator: { hardwareConcurrency: cores }, Worker: ControlledWorker })) {
		const old = Object.getOwnPropertyDescriptor(globalThis, name);
		Object.defineProperty(globalThis, name, { configurable: true, value });
		t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
	}
	const { prepareTracks } = await import(`../src/lidar/relief.js?cores=${cores}`);
	const tiles = [1, 2, 3, 4].map(id => ({ heights: new Float32Array(288 * 288).fill(id), width: 288, step: 1 }));
	const controllers = tiles.map(() => new AbortController());
	const jobs = tiles.map((data, i) => prepareTracks(data, controllers[i].signal));
	const active = new AbortController();
	jobs.push(prepareTracks(tiles[3], active.signal));
	controllers[2].abort();
	controllers[3].abort();
	await Promise.resolve();
	assert.equal(workers.length, cores === 2 ? 1 : 2);
	// Finish the second worker first: it should take the next live tile.
	const next = workers.at(-1);
	next.finish();
	await jobs[workers.length - 1];
	if (cores === 2) {
		next.finish();
		await jobs[1];
	}
	assert.equal(next.busy, 4);
	assert.deepEqual(sent, [1, 2, 4]);
	for (const worker of workers) worker.finish();
	await Promise.all(jobs);
	t.mock.timers.tick(16000);
	assert.ok(workers.every(w => w.stopped));
});

test("aborting a queued track job settles at once and never dispatches", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	let made = 0, sent = 0;
	class IdleWorker {
		constructor() { made++; }
		postMessage() { sent++; }
		terminate() {}
	}
	for (const [name, value] of Object.entries({ navigator: { hardwareConcurrency: 2 }, Worker: IdleWorker })) {
		const old = Object.getOwnPropertyDescriptor(globalThis, name);
		Object.defineProperty(globalThis, name, { configurable: true, value });
		t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
	}
	const { prepareTracks } = await import("../src/lidar/relief.js?abort=queued");
	const data = { heights: new Float32Array(288 * 288).fill(1), width: 288, step: 1 };
	const ctrl = new AbortController();
	let done = false;
	prepareTracks(data, ctrl.signal).then(() => { done = true; });
	ctrl.abort();
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(done, true, "the caller does not wait for the worker");
	assert.equal(made, 0, "a job nobody still wants never starts a worker");
	assert.equal(sent, 0);
});

test("aborting one caller keeps a shared track job running for another", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const workers = [], sent = [];
	class ControlledWorker {
		constructor() { workers.push(this); }
		postMessage(message) { this.busy = true; sent.push(message.h[0]); }
		finish() { this.busy = false; this.onmessage({ data: new Uint8Array(288 * 288) }); }
		terminate() { this.stopped = true; }
	}
	for (const [name, value] of Object.entries({ navigator: { hardwareConcurrency: 2 }, Worker: ControlledWorker })) {
		const old = Object.getOwnPropertyDescriptor(globalThis, name);
		Object.defineProperty(globalThis, name, { configurable: true, value });
		t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
	}
	const { prepareTracks } = await import("../src/lidar/relief.js?abort=shared");
	const data = { heights: new Float32Array(288 * 288).fill(1), width: 288, step: 1 };
	const first = new AbortController(), second = new AbortController();
	let firstDone = false;
	const leaving = prepareTracks(data, first.signal).then(() => { firstDone = true; });
	const staying = prepareTracks(data, second.signal);
	first.abort();
	await leaving;
	assert.equal(firstDone, true);
	await Promise.resolve();
	assert.equal(workers.length, 1);
	assert.equal(sent.length, 1, "the shared analysis still runs once");
	workers[0].finish();
	await staying;
	t.mock.timers.tick(16000);
	assert.ok(workers.every((w) => w.stopped));
});
