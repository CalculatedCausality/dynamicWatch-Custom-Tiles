// Terrain mesh drawing in offline Chromium: culling, coarse dragging, joins, gaps.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { chromium } from "playwright";

const code = readFileSync(new URL("../src/lidar/gl.js", import.meta.url), "utf8");
const skip = !existsSync(chromium.executablePath()) && "Chromium unavailable";

test("culling changes no pixel, joins stay shut and gaps stay open while dragging", { skip }, async () => {
	const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
	try {
		const page = await browser.newPage();
		await page.route("**/*", r => r.abort());
		const { views, join, gap } = await page.evaluate(async url => {
			const { terrainRenderer } = await import(url);
			const canvas = document.createElement("canvas");
			canvas.width = 240;
			canvas.height = 360;
			const renderer = terrainRenderer(canvas), gl = canvas.getContext("webgl2");
			let calls = 0;
			const drawElements = gl.drawElements.bind(gl);
			gl.drawElements = (...args) => { calls++; drawElements(...args); };
			// Steep 400 m relief, so tall ground reaches in from beyond the screen edge.
			const ground = (x, y) => 300 + 200 * Math.sin(x / 90) * Math.cos(y / 70);
			const tiles = [];
			for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
				const heights = new Float32Array(288 * 288), rgba = new Uint8Array(257 * 257 * 4);
				for (let i = 0; i < heights.length; i++) heights[i] = ground(x * 256 + i % 288 - 16, y * 256 + Math.floor(i / 288) - 16);
				for (let i = 0; i < rgba.length; i += 4) rgba.set([40 + (x + 2) * 40, 40 + (y + 2) * 40, i / 4 % 257 * 0.9, 255], i);
				const tile = { x, y, data: { heights, width: 288 } };
				renderer.upload(tile, rgba);
				tiles.push(tile);
			}
			const shot = (view, set = tiles) => {
				renderer.draw(set, { centre: 300, bearing: 0, tilt: 0.785, span: 300, step: 1, x: 128, y: 128, lift: 1, moving: false, ...view });
				const pixels = new Uint8Array(240 * 360 * 4);
				gl.readPixels(0, 0, 240, 360, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
				return pixels;
			};
			const views = [];
			for (const moving of [false, true]) for (const tilt of [0, 1.12]) for (const bearing of [0.6, 4]) for (const lift of [1, 3]) {
				const view = { moving, tilt, bearing, lift };
				calls = 0;
				const culled = shot(view), drawn = calls;
				const all = shot(view, tiles.map(t => ({ ...t, low: -1e9, high: 1e9 })));
				views.push({ ...view, drawn, same: culled.every((v, i) => v === all[i]) });
			}
			// Straight down over a four-tile corner: any crack shows the pale background.
			const bare = pixels => {
				let n = 0;
				for (let i = 0; i < pixels.length; i += 4) n += pixels[i] === 209 && pixels[i + 1] === 219 && pixels[i + 2] === 217;
				return n;
			};
			const modes = [{}, { moving: true }, { moving: true, preview: true }];
			const join = modes.map(mode => bare(shot({ tilt: 0, bearing: 0.6, x: 0, y: 0, span: 120, ...mode })));
			const holed = { x: 0, y: 0, data: { heights: new Float32Array(288 * 288).fill(300), width: 288 } };
			const rgba = new Uint8Array(257 * 257 * 4).fill(100);
			for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
			// 21 x 21 samples, edges off the coarse vertices.
			for (let y = 118; y < 139; y++) for (let x = 118; x < 139; x++) {
				holed.data.heights[(y + 16) * 288 + x + 16] = NaN;
				rgba[(y * 257 + x) * 4 + 3] = 0;
			}
			renderer.upload(holed, rgba);
			const gap = modes.map(mode => bare(shot({ tilt: 0, span: 120, ...mode }, [holed])) / 4);
			renderer.destroy();
			return { views, join, gap };
		}, "data:text/javascript," + encodeURIComponent(code));
		for (const view of views) assert.ok(view.same, `tile wrongly skipped: ${JSON.stringify(view)}`);
		assert.ok(views.some(v => v.drawn < 25), "nothing skipped");
		assert.deepEqual(join, [0, 0, 0]);
		assert.equal(gap[2], gap[1], "slow frames must not widen terrain gaps");
		const [settled, moving] = gap; // in samples: two pixels each way per sample
		assert.ok(settled >= 400 && settled <= 530, `settled gap ${settled}`);
		assert.ok(moving >= settled - 1 && moving <= 30 * 30, `gap while dragging ${moving}`);
	} finally {
		await browser.close();
	}
});
