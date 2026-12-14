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
