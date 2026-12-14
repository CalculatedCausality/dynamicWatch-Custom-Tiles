// LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-lidar.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { terrainTiff } from "../lidar-fixture.mjs";

const { outputFiles: [bundle] } = await build({
	stdin: {
		contents: `export { LidarProvider } from "./lidar/layer.js";
			export { makeDistortableMapOverlay } from "./providers/qld-historical-maps.js";`,
		resolveDir: process.env.LIDAR_SRC || new URL("../../src/", import.meta.url).pathname,
	},
	bundle: true, globalName: "terrain", write: false,
});
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
	const page = await browser.newPage({ viewport: { width: 820, height: 550 } });
	const errors = [];
	page.on("pageerror", e => errors.push(e.message));
	page.setDefaultTimeout(15000);
	await page.route("**/*", r => r.abort());
	await page.setContent("<style>body{margin:0}#map{height:100vh}</style><div id=map></div>");
	await page.addStyleTag({ path: join(process.env.LEAFLET_DIR, "leaflet.css") });
	await page.addScriptTag({ path: join(process.env.LEAFLET_DIR, "leaflet.js") });
	await page.addScriptTag({ content: bundle.text });
	await page.addScriptTag({ content: terrainTiff.toString() });
	await page.evaluate(() => {
		window.calls = [];
		window.stats = { paints: 0, uploads: 0, indices: 0 };
		const put = CanvasRenderingContext2D.prototype.putImageData;
		CanvasRenderingContext2D.prototype.putImageData = function (...args) {
			if (this.canvas.closest(".dw-lidar-grid")) stats.paints++;
			return put.apply(this, args);
		};
		const upload = WebGL2RenderingContext.prototype.texImage2D;
		WebGL2RenderingContext.prototype.texImage2D = function (...args) {
			if (args[2] === this.RGBA8) stats.uploads++;
			return upload.apply(this, args);
		};
		const image = document.createElement("canvas");
		image.width = image.height = 32;
		const pen = image.getContext("2d");
		pen.fillStyle = "#2277bb";
		pen.fillRect(0, 0, 32, 32);
		const png = Uint8Array.from(atob(image.toDataURL().split(",")[1]), c => c.charCodeAt(0)).buffer;
		window.GM_xmlhttpRequest = req => {
			const q = new URL(req.url).searchParams;
			calls.push(q);
			const timer = setTimeout(() => req.onload(req.url.includes("apps.information.qld.gov.au")
				? { status: 200, response: png }
				: req.url.includes("/RoadsAndTracks/")
				? { status: 200, responseText: JSON.stringify({ features: [] }) }
				: q.has("bbox")
				? { status: 200, response: terrainTiff(req.url) }
				: { status: 200, responseText: JSON.stringify(q.has("returnIdsOnly") ? { objectIds: [q.get("where").includes("2014") ? 41 : 42] }
					: { features: [2022, 2014].map(year => ({ attributes: { name: `Forest_${year}`, year } })) }) }), 5);
			return { abort: () => clearTimeout(timer) };
		};
		window.m = L.map("map", { zoomAnimation: false, fadeAnimation: false }).setView([-26.63, 152.87], 17);
		// The planner assigns increasing z-indices to its basemaps. An empty
		// Leaflet map can't expose a working grid hidden behind one of them.
		const Base = L.GridLayer.extend({
			createTile() {
				const tile = document.createElement("div");
				tile.style.background = "#ff0000";
				return tile;
			},
		});
		window.base = new Base({ zIndex: 15 }).addTo(m);
		window.clicks = 0;
		m.on("click", () => clicks++);
		window.overlay = new terrain.LidarProvider().create().addTo(m);
		window.panel = document.querySelector(".dw-lidar-panel").shadowRoot;
		window.statusText = () => panel.getElementById("notice").textContent;
		// Read the actual framebuffer before the compositor clears it.
		const draw = WebGL2RenderingContext.prototype.drawElements;
		WebGL2RenderingContext.prototype.drawElements = function (...args) {
			stats.indices += args[1];
			// Full-detail draws may submit only a visible subset of the grid.
			stats.lastGrid = this.getParameter(this.ELEMENT_ARRAY_BUFFER_BINDING);
			draw.apply(this, args);
			if (window.painted) return;
			const pixels = new Uint8Array(64 * 64 * 4);
			this.readPixels(378, 243, 64, 64, this.RGBA, this.UNSIGNED_BYTE, pixels);
			window.painted = new Set(pixels.filter((_, i) => i % 4 === 0)).size > 5;
		};
	});
	const flat = () => page.waitForFunction(() => statusText().includes("Grid spacing"));
	const ready = () => page.waitForFunction(() => statusText().includes("Centre "));
	const count = () => page.evaluate(() => calls.length);
	async function checkStack(opacity, route = false) {
		// Sample the composited screen, not the underlying LiDAR canvas.
		const png = await page.screenshot({ clip: { x: 200, y: 250, width: 1, height: 1 } });
		const [r, g, b] = await page.evaluate(async bytes => {
			const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
			const ctx = document.createElement("canvas").getContext("2d");
			ctx.drawImage(image, 0, 0);
			image.close();
			return [...ctx.getImageData(0, 0, 1, 1).data];
		}, [...png]);
		if (route) return assert.deepEqual([r, g, b], [0, 255, 0]);
		assert.ok(g === b && Math.abs(r - g - 255 * (1 - opacity)) <= 2,
			`Expected grey terrain over red basemap at opacity ${opacity}, saw ${r},${g},${b}`);
	}
	// Same cached heights and slider sequence in both views. Report timing,
	// but assert work counts rather than machine-dependent frame rates.
	async function relight(counter) {
		const result = await page.evaluate(async counter => {
			const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
			const slider = panel.getElementById("azimuth");
			const requests = calls.length;
			async function settle() {
				const deadline = performance.now() + 30000;
				do {
					const n = stats[counter];
					await frame();
					if (n === stats[counter]) return;
				} while (performance.now() < deadline);
				throw Error("Relighting did not settle");
			}
			await settle();
			const tiles = counter === "paints" ? document.querySelectorAll(".dw-lidar-grid canvas").length : stats.uploads;
			const before = { ...stats };
			const start = performance.now();
			for (let i = 1; i <= 8; i++) {
				slider.value = i * 15;
				slider.dispatchEvent(new Event("input"));
				await frame();
			}
			await settle();
			const ms = Math.round(performance.now() - start);
			if (counter === "uploads") {
				const deadline = performance.now() + 5000;
				while (stats.lastGrid !== before.lastGrid) {
					if (performance.now() > deadline) throw Error("Full terrain detail did not return");
					await frame();
				}
			}
			return { tiles, updates: stats[counter] - before[counter], requests: calls.length - requests,
				indices: stats.indices - before.indices, ms };
		}, counter);
		console.log(counter, result);
		assert.equal(result.requests, 0);
		assert.ok(result.tiles > 0 && result.updates >= result.tiles && result.updates <= 8 * result.tiles);
	}
	await flat();
	await page.waitForFunction(() => !m._animatingZoom && !base.isLoading() &&
		document.querySelectorAll(".dw-lidar-grid .leaflet-tile-loaded").length ===
		document.querySelectorAll(".dw-lidar-grid canvas").length);
	await checkStack(1);
	await page.setViewportSize({ width: 320, height: 360 });
	await page.evaluate(() => m.invalidateSize({ animate: false }));
	assert.ok(await page.evaluate(() => {
		const body = panel.getElementById("body");
		return body.clientHeight > 0 && body.scrollWidth <= body.clientWidth &&
			panel.querySelector("section").getBoundingClientRect().left >= 0;
	}));
	await page.locator("#fold").click();
	assert.ok(await page.locator("#body").isHidden());
	await page.locator("#fold").click();
	await page.setViewportSize({ width: 820, height: 550 });
	await page.evaluate(() => m.invalidateSize({ animate: false }));
	await flat();
	await page.evaluate(() => {
		window.line = L.polyline([150, 250].map(x => m.containerPointToLatLng([x, 250])),
			{ color: "#00ff00", opacity: 1, weight: 12 }).addTo(m);
	});
	await checkStack(1, true);
	await page.evaluate(() => line.remove());
	await page.evaluate(() => {
		base.remove();
		base = new base.constructor({ zIndex: 90 }).addTo(m);
	});
	await page.waitForFunction(() => !base.isLoading());
	await checkStack(1);
	for (const opacity of [50, 100]) {
		await page.evaluate(value => {
			const slider = panel.getElementById("opacity");
			slider.value = value;
			slider.dispatchEvent(new Event("input"));
		}, opacity);
		await checkStack(opacity / 100);
	}
	const initial = await count();
	await page.evaluate(() => m.panBy([1150, 0], { animate: false }));
	await flat();
	const moved = await count();
	assert.ok(moved > initial);
	// Revisiting both views and zooming beyond native resolution must reuse
	// the same ground samples, including tiles Leaflet has already unloaded.
	for (const dx of [-1150, 1150]) {
		await page.evaluate(x => m.panBy([x, 0], { animate: false }), dx);
		await flat();
	}
	for (const z of [18, 17]) {
		await page.evaluate(z => m.setZoom(z, { animate: false }), z);
		await flat();
	}
	assert.equal(await count(), moved);
	const sample = () => document.querySelector(".dw-lidar-grid canvas").toDataURL();
	const before = await page.evaluate(sample);
	await page.locator("#azimuth").press("Home");
	await page.waitForFunction(old => document.querySelector(".dw-lidar-grid canvas").toDataURL() !== old, before);
	await page.locator("#tracks").check();
	await relight("paints");
	assert.equal(await count(), moved);
	await page.locator("#find").click();
	await page.locator("#survey").selectOption("Forest_2022");
	await flat();
	assert.ok(await page.evaluate(() => calls.at(-1).has("mosaicRule")));
	await page.locator("#comparison").selectOption("difference");
	await page.locator("#reference").selectOption("Forest_2014");
	await page.locator("#blend").press("End");
	await page.waitForFunction(() => document.querySelector(".dw-lidar-grid canvas").getContext("2d")
		.getImageData(127, 127, 1, 1).data.join() === "245,125,20,255");
	await page.locator("#hideRoads").check();
	await page.waitForFunction(() => calls.some(q => q.has("resultRecordCount")));
	await flat();
	await page.locator("#comparison").selectOption("none");
	await page.locator("#hideRoads").uncheck();
	await page.evaluate(() => {
		const b = m.getBounds().pad(1);
		window.sheet = terrain.makeDistortableMapOverlay(m, {
			url: "https://apps.information.qld.gov.au/data/v2/HistoricalMaps/StaticMap/test/original",
			corners: [b.getNorthWest(), b.getNorthEast(), b.getSouthEast(), b.getSouthWest()].map(p => [p.lat, p.lng]),
		});
	});
	await page.locator("#comparison").selectOption("sheet");
	await page.waitForFunction(() => document.querySelector(".dw-lidar-grid canvas").getContext("2d")
		.getImageData(127, 127, 1, 1).data.join() === "34,119,187,255");
	await page.evaluate(() => sheet.remove());
	assert.equal(await page.locator("#comparison").inputValue(), "none");
	const start = await page.evaluate(() => m.getCenter().lng);
	await page.locator("#view").click();
	await ready();
	assert.ok(await page.evaluate(() => window.painted));
	assert.equal(await page.locator(".dw-lidar-grid").count(), 0);
	await relight("uploads");
	// Feed the explorer 50 ms frames however fast this machine is. Its clock
	// only advances when it draws, so waiting between events can't skew it.
	async function slowOrbit() {
		const full = await page.evaluate(() => {
			const canvas = document.querySelector(".dw-lidar-explorer");
			const size = () => [canvas.width, canvas.height, canvas.clientWidth, canvas.clientHeight].join();
			const ratio = Math.min(2, devicePixelRatio);
			const native = window.requestAnimationFrame;
			let clock = performance.now();
			window.slow = { frames: [], grid: stats.lastGrid, requests: calls.length, native,
				full: [canvas.clientWidth * ratio, canvas.clientHeight * ratio, canvas.clientWidth, canvas.clientHeight].map(Math.round).join() };
			window.requestAnimationFrame = callback => native.call(window, () => {
				callback(clock += 50);
				slow.frames.push({ size: size(), grid: stats.lastGrid });
			});
			return size() === slow.full && slow.full;
		});
		assert.ok(full, "Explorer should start at full resolution");
		await page.mouse.move(460, 240);
		await page.mouse.down();
		for (let i = 1; i <= 30; i++) {
			await page.mouse.move(460 + (i % 4 < 2 ? 3 : -3) + i % 2, 240);
			await page.evaluate(() => new Promise(resolve => slow.native.call(window, resolve)));
		}
		const gesture = await page.evaluate(() => slow.frames.slice());
		await page.mouse.up();
		// Full size alone isn't enough: resizing clears the canvas, so the
		// last frame must also have been drawn at full size and mesh detail.
		await page.waitForFunction(() => {
			const last = slow.frames.at(-1);
			return last.size === slow.full && last.grid === slow.grid;
		}, null, { polling: 50 });
		const requests = await page.evaluate(() => {
			window.requestAnimationFrame = slow.native;
			return calls.length - slow.requests;
		});
		const [width, height, ...css] = full.split(",").map(Number);
		const sizes = gesture.map(f => f.size.split(",").map(Number));
		const smallest = sizes.reduce((a, b) => b[0] * b[1] < a[0] * a[1] ? b : a);
		console.log("slow orbit", { frames: gesture.length, full: [width, height], smallest: smallest.slice(0, 2), requests });
		assert.ok(gesture.length >= 25, `Expected a sustained gesture, saw ${gesture.length} frames`);
		assert.ok(smallest[0] < width && smallest[1] < height, "Slow frames should shrink the drawing buffer");
		for (const size of sizes) assert.deepEqual(size.slice(2), css, "CSS size must not change");
		assert.equal(requests, 0, "A small orbit must not request tiles");
	}
	await slowOrbit();
	const drag = async button => {
		await page.mouse.move(460, 240);
		await page.mouse.down({ button });
		await page.mouse.move(50, 290, { steps: 4 });
		await page.mouse.up({ button });
	};
	await drag("left");
	await page.waitForFunction(() => !statusText().includes("· 0°"));
	await page.keyboard.press("n");
	await drag("right");
	await page.locator("#find").click();
	await page.waitForFunction(lng => JSON.parse(calls.filter(q => q.has("geometry")).at(-1).get("geometry")).x !== lng, start);
	await page.mouse.move(180, 200);
	await page.mouse.wheel(0, 650);
	await page.waitForFunction(() => statusText().includes("Zoom in for benches"));
	const cdp = await page.context().newCDPSession(page);
	const touch = (type, xs) => cdp.send("Input.dispatchTouchEvent", {
		type, touchPoints: xs.map((x, id) => ({ x, y: 250, id })),
	});
	await touch("touchStart", [220, 285]);
	await touch("touchMove", [100, 395]);
	await touch("touchEnd", []);
	await ready();
	assert.match(await page.locator("#notice").innerText(), /Centre [45]\d\d\./);
	await page.locator("#survey").selectOption("latest");
	// Cached mosaic heights may switch in without a new request.
	await page.waitForFunction(() => /Centre 3\d\d\./.test(statusText()));
	await page.keyboard.press("Escape");
	await page.locator(".dw-lidar-grid canvas.leaflet-tile-loaded").first().waitFor();
	await page.locator("#tracks").uncheck();
	await page.waitForFunction(() => !base.isLoading() && !document.querySelector(".dw-lidar-grid canvas:not(.leaflet-tile-loaded)"));
	await checkStack(1);
	assert.notEqual(await page.evaluate(() => m.getCenter().lng), start);
	assert.equal(await page.evaluate(() => clicks), 0);
	for (const mode of ["dw-3d-active", "dw-vex-perspective-active"]) {
		await page.locator("#view").click();
		await page.locator(".dw-lidar-explorer").waitFor();
		await page.evaluate(name => m.getContainer().classList.add(name), mode);
		await page.locator(".dw-lidar-explorer").waitFor({ state: "detached" });
		assert.equal(await page.locator(".dw-lidar-grid").count(), 0);
		await page.evaluate(name => m.getContainer().classList.remove(name), mode);
		await page.locator(".dw-lidar-grid canvas.leaflet-tile-loaded").first().waitFor();
	}
	await page.locator("#close").click();
	assert.equal(await page.locator(".dw-lidar-panel,.dw-lidar-grid,.dw-lidar-explorer").count(), 0);
	assert.deepEqual(errors, []);
	console.log("PASS: Leaflet streaming, relighting, surveys, Lost Tracks, WebGL, orbit, pan, zoom, isolation and teardown");
} finally {
	await browser.close();
}
