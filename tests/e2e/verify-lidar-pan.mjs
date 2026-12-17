// Offline touch replay using Leaflet 1.9.4. LEAFLET_DIR points to its dist/.
import { chromium } from "playwright";
import { build } from "esbuild";
import { join } from "node:path";
import assert from "node:assert/strict";
import { terrainTiff } from "../lidar-fixture.mjs";

const { outputFiles } = await build({
	entryPoints: ["src/lidar/layer.js"], bundle: true, globalName: "terrain", write: false,
});
const browser = await chromium.launch();
try {
	const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 750 } });
	await page.route("**/*", route => route.abort());
	await page.setContent("<style>body{margin:0}#map{height:100vh}</style><div id=map></div>");
	await page.addStyleTag({ path: join(process.env.LEAFLET_DIR, "leaflet.css") });
	await page.addScriptTag({ path: join(process.env.LEAFLET_DIR, "leaflet.js") });
	await page.addScriptTag({ content: outputFiles[0].text });
	await page.addScriptTag({ content: terrainTiff.toString() });
	await page.evaluate(() => {
		window.m = L.map("map", { fadeAnimation: false }).setView([-26.629, 152.874], 17);
		window.replies = [];
		window.GM_xmlhttpRequest = req => {
			const response = terrainTiff(req.url);
			replies.push(() => req.onload({ status: 200, response }));
			return { abort() {} };
		};
		window.paints = [];
		const put = CanvasRenderingContext2D.prototype.putImageData;
		CanvasRenderingContext2D.prototype.putImageData = function (...args) {
			if (this.canvas.closest(".dw-lidar-grid")) paints.push(performance.now());
			return put.apply(this, args);
		};
		window.glides = [];
		const pan = m.panBy.bind(m);
		m.panBy = (offset, options) => {
			const distance = L.point(offset).distanceTo([0, 0]);
			glides.push(distance);
			// Record a runaway fling without asking Leaflet to load its destination.
			if (distance < 1000) return pan(offset, options);
		};
		window.touch = (type, x) => {
			const target = m.getContainer();
			const point = new Touch({ identifier: 1, target, clientX: x, clientY: 360 });
			const touches = type === "touchend" ? [] : [point];
			target.dispatchEvent(new TouchEvent(type, {
				touches, targetTouches: touches, changedTouches: [point], bubbles: true, cancelable: true,
			}));
		};
		window.overlay = new terrain.LidarProvider().create().addTo(m);
		window.frame = () => new Promise(resolve => requestAnimationFrame(resolve));
	});
	await page.waitForFunction(() => replies.length > 0);
	// Deliver two queued movements just 1 ms apart, regardless of runner load.
	const drag = () => page.evaluate(async () => {
		const before = m.project(m.getCenter());
		const count = paints.length;
		glides.length = 0;
		touch("touchstart", 80);
		touch("touchmove", 100);
		while (replies.length) replies.shift()();
		await frame();
		await frame();
		const during = paints.length - count;
		const RealDate = Date;
		let time = Date.now() + 100;
		try {
			window.Date = class extends RealDate { constructor() { super(time); } };
			touch("touchmove", 140);
			time++;
			touch("touchmove", 260);
			touch("touchend", 260);
		} finally { window.Date = RealDate; }
		const direct = m.project(m.getCenter()).distanceTo(before);
		await frame();
		return { direct, during, glide: glides[0] || 0 };
	});
	const cold = await drag();
	console.log("Loading (px, paints, px)", cold);
	assert.ok(Math.abs(cold.direct - 180) < 1);
	assert.equal(cold.glide, 0);
	assert.equal(cold.during, 0);
	await page.waitForFunction(() => {
		while (replies.length) replies.shift()();
		return paints.length && document.querySelector(".dw-lidar-panel").shadowRoot
			.getElementById("notice").textContent.includes("Grid spacing");
	});
	const warm = await drag();
	console.log("Loaded (px, paints, px)", warm);
	assert.ok(warm.glide > 0 && warm.glide <= 97);
	assert.equal(warm.during, 0);
	await page.evaluate(() => overlay.remove());
	assert.equal(await page.evaluate(() => m.options.inertiaMaxSpeed), Infinity);
	const plain = await drag();
	console.log("Removed (px, paints, px)", plain);
	assert.ok(plain.glide > 10000, "Unmodified Leaflet should reproduce the runaway fling");
} finally {
	await browser.close();
}
