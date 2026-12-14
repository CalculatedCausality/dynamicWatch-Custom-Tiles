// Terrain mesh drawing in offline Chromium: culling, settled clipping, coarse dragging, joins, gaps.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { chromium } from "playwright";

const code = readFileSync(new URL("../src/lidar/gl.js", import.meta.url), "utf8");
const skip = !existsSync(chromium.executablePath()) && "Chromium unavailable";

test("culling and settled clipping change no pixel, joins stay shut and gaps stay open while dragging", { skip }, async t => {
	const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
	try {
		const page = await browser.newPage();
		await page.route("**/*", r => r.abort());
		const { views, settled, join, gap } = await page.evaluate(async url => {
			const { terrainRenderer } = await import(url);
			const canvas = document.createElement("canvas");
			canvas.width = 240;
			canvas.height = 360;
			const renderer = terrainRenderer(canvas), gl = canvas.getContext("webgl2");
			const program = gl.getParameter(gl.CURRENT_PROGRAM), offset = gl.getUniformLocation(program, "offset");
			// Count tiles by their offset, not draw calls: a settled tile may take many draws.
			let stats, hold = false;
			const drawElements = gl.drawElements.bind(gl);
			gl.drawElements = (mode, count, type, start) => {
				if (hold) return;
				const [west, north] = gl.getUniform(program, offset);
				stats.tiles.add(`${west},${north}`);
				stats.indices += count;
				drawElements(mode, count, type, start);
			};
			// Uncropped reference: every tile, whole, in the original row-by-row strips.
			const ids = [];
			for (let y = 0; y < 256; y++) {
				for (let x = 0; x <= 256; x++) ids.push(y * 257 + x, (y + 1) * 257 + x);
				ids.push(0xffffffff);
			}
			const whole = gl.createBuffer(), wholeCount = ids.length;
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, whole);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ids), gl.STATIC_DRAW);
			// Steep 400 m relief, so tall ground reaches in from beyond the screen edge.
			const ground = (x, y) => 300 + 200 * Math.sin(x / 90) * Math.cos(y / 70);
			const make = (x, y, voids) => {
				const heights = new Float32Array(288 * 288), rgba = new Uint8Array(257 * 257 * 4);
				for (let i = 0; i < heights.length; i++) heights[i] = ground(x * 256 + i % 288 - 16, y * 256 + Math.floor(i / 288) - 16);
				for (let i = 0; i < rgba.length; i += 4) rgba.set([40 + (x + 2) * 40, 40 + (y + 2) * 40, i / 4 % 257 * 0.9, 255], i);
				if (voids) for (let sy = 0; sy <= 256; sy++) for (let sx = 0; sx <= 256; sx++) {
					// A block near the middle and a strip along the east edge.
					if (!(sx >= 100 && sx < 161 && sy >= 90 && sy < 131) && !(sx >= 247 && sy >= 30 && sy < 200)) continue;
					heights[(sy + 16) * 288 + sx + 16] = NaN;
					rgba[(sy * 257 + sx) * 4 + 3] = 0;
				}
				const tile = { x, y, data: { heights, width: 288 } };
				renderer.upload(tile, rgba);
				return tile;
			};
			const tiles = [];
			for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) tiles.push(make(x, y, false));
			const holes = tiles.map(t => (t.x === 0 && t.y === 0) || (t.x === -1 && t.y === 0) ? make(t.x, t.y, true) : t);
			const base = { centre: 300, bearing: 0, tilt: 0.785, span: 300, step: 1, x: 128, y: 128, lift: 1, moving: false };
			const read = () => {
				const pixels = new Uint8Array(240 * 360 * 4);
				gl.readPixels(0, 0, 240, 360, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
				return pixels;
			};
			const shot = (view, set = tiles) => {
				stats = { tiles: new Set(), indices: 0 };
				renderer.draw(set, { ...base, ...view });
				return read();
			};
			// The reference draws whole every tile the tile-level cull keeps (proven lossless
			// above), seen as its height map being bound, even if no patch of it is drawn.
			const bindTexture = gl.bindTexture.bind(gl);
			let kept, heightMaps;
			gl.bindTexture = (target, texture) => {
				if (kept && heightMaps.has(texture)) kept.add(heightMaps.get(texture));
				bindTexture(target, texture);
			};
			const reference = (view, set) => {
				const v = { ...base, ...view };
				heightMaps = new Map(set.map(t => [t.heightMap, t]));
				hold = true;
				kept = new Set();
				renderer.draw(set, v); // sets the view uniforms and clears
				hold = false;
				const keep = kept;
				kept = undefined;
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, whole);
				for (const tile of set) {
					if (!keep.has(tile)) continue;
					gl.uniform2f(offset, (tile.x * 256 - v.x) * v.step, (tile.y * 256 - v.y) * v.step);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, tile.heightMap);
					gl.activeTexture(gl.TEXTURE1);
					gl.bindTexture(gl.TEXTURE_2D, tile.tint);
					drawElements(gl.TRIANGLE_STRIP, wholeCount, gl.UNSIGNED_INT, 0);
				}
				return read();
			};
			const differ = (a, b) => {
				let n = 0;
				for (let i = 0; i < a.length; i += 4) n += a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3];
				return n;
			};
			const views = [];
			for (const moving of [false, true]) for (const tilt of [0, 1.12]) for (const bearing of [0.6, 4]) for (const lift of [1, 3]) {
				const view = { moving, tilt, bearing, lift };
				const culled = shot(view), drawn = stats.tiles.size;
				const all = shot(view, tiles.map(t => ({ ...t, low: -1e9, high: 1e9 })));
				views.push({ ...view, drawn, same: culled.every((v, i) => v === all[i]) });
			}
			// Settled frames against whole tiles: steep exaggeration, bearings, close zoom, voids.
			const settled = [];
			const angles = [{ bearing: 4, tilt: 0, lift: 1 }, { bearing: 0.6, tilt: 1.12, lift: 5 },
				{ bearing: 2.5, tilt: 0.785, lift: 3 }, { bearing: 5.5, tilt: 1.12, lift: 1 }];
			const frames = [{ span: 300 }, { span: 80, close: true }, { span: 80, x: 20, y: 236, close: true }];
			for (const [name, set] of [["steep", tiles], ["voids", holes]]) for (const { close, ...frame } of frames) for (const angle of angles) {
				if (name === "voids" && !close) continue;
				const view = { ...frame, ...angle };
				const clipped = shot(view, set);
				const { tiles: touched, indices } = stats;
				settled.push({ set: name, close: !!close, ...view, wrong: differ(clipped, reference(view, set)), share: indices / (touched.size * wholeCount) });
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
			gl.deleteBuffer(whole);
			renderer.destroy();
			return { views, settled, join, gap };
		}, "data:text/javascript," + encodeURIComponent(code));
		for (const view of views) assert.ok(view.same, `tile wrongly skipped: ${JSON.stringify(view)}`);
		assert.ok(views.some(v => v.drawn < 25), "no tile skipped");
		for (const view of settled) assert.equal(view.wrong, 0, `settled frame differs from whole tiles: ${JSON.stringify(view)}`);
		// Close up, most of each touched tile is off screen and must cost no indices.
		const close = settled.filter(v => v.close);
		const flat = close.filter(v => v.tilt === 0);
		for (const view of flat) assert.ok(view.share <= 0.6, `close straight-down view drew too much: ${JSON.stringify(view)}`);
		const mean = close.reduce((sum, v) => sum + v.share, 0) / close.length;
		t.diagnostic(`close views draw ${close.map(v => Math.round(v.share * 100)).join(" ")}% of whole tiles (mean ${Math.round(mean * 100)}%)`);
		assert.ok(mean <= 0.5, `close views drew ${Math.round(mean * 100)}% of whole tiles`);
		assert.deepEqual(join, [0, 0, 0]);
		assert.equal(gap[2], gap[1], "slow frames must not widen terrain gaps");
		const [still, moving] = gap; // in samples: two pixels each way per sample
		assert.ok(still >= 400 && still <= 530, `settled gap ${still}`);
		assert.ok(moving >= still - 1 && moving <= 30 * 30, `gap while dragging ${moving}`);
	} finally {
		await browser.close();
	}
});
