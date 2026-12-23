// LEAFLET_DIR=.../leaflet/dist node tests/e2e/verify-garmin.mjs
// Offline Firefox. Use the public grid DOM seen in Connect, with no global L
// available to the installed script and no Garmin account or course data.
import { firefox } from "playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { terrainTiff } from "../lidar-fixture.mjs";

const browser = await firefox.launch({ executablePath: process.env.FIREFOX_PATH });
try {
	const page = await browser.newPage({ viewport: { width: 390, height: 740 }, hasTouch: true });
	const errors = [];
	page.on("pageerror", e => errors.push(e.message));
	page.setDefaultTimeout(7000);
	await page.route("**/*", route => route.request().isNavigationRequest()
		? route.fulfill({ contentType: "text/html", body: `<!doctype html><style>body{margin:0}#map{height:100vh}</style>
			<div class="courseMapMainContainer"><div id="map"></div></div>` })
		: route.fulfill({ contentType: "image/gif", body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64") }));
	await page.goto("https://connect.garmin.com/app/course/edit/123");
	await page.addStyleTag({ path: join(process.env.LEAFLET_DIR, "leaflet.css") });
	await page.addScriptTag({ path: join(process.env.LEAFLET_DIR, "leaflet.js") });
	await page.evaluate(async tiff => {
		const terrain = (0, eval)(`(${tiff})`);
		const sample = document.createElement("canvas");
		sample.width = sample.height = 256;
		const ctx = sample.getContext("2d");
		ctx.fillStyle = "#d1e7c4";
		ctx.fillRect(0, 0, 256, 256);
		const image = await (await new Promise(r => sample.toBlob(r))).arrayBuffer();
		window.requests = [];
		window.pending = [];
		window.GM_xmlhttpRequest = req => {
			requests.push({ url: req.url, anonymous: req.anonymous, method: req.method });
			const reply = () => {
				if (window.fail) return req.onload({ status: 503 });
				if (req.url.includes("/query?")) {
					const data = req.url.includes("returnIdsOnly") ? { objectIds: [41] } :
						{ features: [{ attributes: { name: "Test_2022", year: 2022 } }] };
					return req.onload({ status: 200, responseText: JSON.stringify(data) });
				}
				req.onload({ status: 200, response: req.url.includes("exportImage") ? terrain(req.url) : image });
			};
			if (window.hold) pending.push(reply);
			else queueMicrotask(reply);
			return { abort() { window.aborts = (window.aborts || 0) + 1; } };
		};
		const Leaf = window.L.noConflict();
		window.start = () => {
			const m = window.planner = Leaf.map("map", { zoomControl: false, zoomAnimation: false, inertia: false })
				.setView([-27.47, 153.02], 17);
			Leaf.control.zoom({ position: "topright" }).addTo(m);
			// The editor uses div tiles with nested images.
			const Grid = Leaf.GridLayer.extend({
				createTile({ z, x, y }) {
					const box = document.createElement("div"), img = new Image();
					img.src = `https://maps.googleapis.com/maps/vt?pb=!1m5!1m4!1i${z}!2i${x}!3i${y}!4i256`;
					box.append(img);
					return box;
				},
			});
			new Grid().addTo(m);
			m.createPane("coursePolylines").style.zIndex = 430;
			window.routeLine = Leaf.polyline([[-27.471, 153.018], [-27.47, 153.02], [-27.469, 153.022]],
				{ weight: 6, pane: "coursePolylines" }).addTo(m);
			window.handle = Leaf.marker(m.getCenter(), { draggable: true,
				icon: Leaf.divIcon({ html: "●", iconSize: [20, 20] }) }).addTo(m);
			window.taps = 0;
			m.on("click", () => window.taps++);
		};
	}, terrainTiff.toString());
	await page.addScriptTag({ content: readFileSync(new URL("../../garmin-connect-custom-tiles.user.js", import.meta.url), "utf8") });
	await page.evaluate(() => start());
	const toggle = page.locator(".gc-course-layers #toggle"), base = page.locator("#base");
	const click = selector => page.locator(selector).tap();
	const loaded = () => page.waitForFunction(() => {
		const nodes = [...document.querySelectorAll(".gc-custom-tile")];
		return nodes.length && nodes.every(el => el.getContext("2d").getImageData(100, 100, 1, 1).data[3] > 0);
	});
	const geometry = () => page.evaluate(() => JSON.stringify(routeLine.getLatLngs()));
	const before = await geometry();
	await toggle.tap();
	assert.equal(await page.evaluate(() => requests.length), 0);
	await base.selectOption("esri-imagery");
	await loaded();
	await page.screenshot({ path: "test-results/garmin-phone.png" });
	await click("#overlays label:nth-child(4)");
	await loaded();
	await toggle.tap();
	assert.equal(await page.evaluate(() => taps), 0);
	await page.touchscreen.tap(43, 210);
	assert.equal(await page.evaluate(() => taps), 1);
	const marker = page.locator(".leaflet-marker-draggable");
	const box = await marker.boundingBox();
	await page.mouse.move(box.x + 10, box.y + 10);
	await page.mouse.down();
	await page.mouse.move(box.x + 55, box.y + 60, { steps: 8 });
	await page.mouse.up();
	assert.ok(await page.evaluate(() => planner.distance(handle.getLatLng(), planner.getCenter()) > 10));
	await page.evaluate(() => planner.panBy([285, 0], { animate: false }));
	await page.waitForFunction(() => document.querySelectorAll(".gc-custom-tile").length &&
		[...document.querySelectorAll(".gc-custom-tile")].every(c =>
			[...c.parentNode.querySelectorAll(".leaflet-tile")].some(t => t.style.transform === c.style.transform)));
	await toggle.tap();
	await base.selectOption("lidar");
	await click("#find");
	await page.locator("#survey").selectOption("Test_2022");
	await page.waitForFunction(() => requests.some(r => r.url.includes("mosaicRule")));
	await loaded();
	await page.locator("#mode").selectOption("slope");
	await click("#tracks");
	await loaded();
	assert.equal(await geometry(), before);
	for (const [width, height] of [[740, 320], [320, 568], [1440, 900]]) {
		await page.setViewportSize({ width, height });
		await page.evaluate(() => planner.invalidateSize());
		const rect = await toggle.boundingBox();
		assert.ok(rect.height >= 44 && rect.x >= 0 && rect.x + rect.width <= width);
		await page.locator("#reset").scrollIntoViewIfNeeded();
		const end = await page.locator("#reset").boundingBox();
		assert.ok(end.y >= rect.y + rect.height - 1 && end.y + end.height <= height);
	}
	await loaded();
	await page.screenshot({ path: "test-results/garmin-desktop.png" });
	await click("#reset");
	assert.equal(await page.locator(".gc-custom-tile").count(), 0);
	await toggle.tap();
	await page.evaluate(() => window.fail = true);
	await base.selectOption("esri-topo");
	await page.locator("#retry").waitFor();
	await page.evaluate(() => window.fail = false);
	await click("#retry");
	await loaded();
	await page.evaluate(() => window.hold = true);
	await base.selectOption("qld-topo");
	await page.waitForFunction(() => pending.length);
	await click("#reset");
	assert.ok(await page.evaluate(() => { pending.forEach(reply => reply()); return window.aborts > 0; }));
	assert.equal(await page.locator(".gc-custom-tile").count(), 0);
	assert.ok(await page.evaluate(() => requests.every(r => r.anonymous && r.method === "GET" &&
		!r.url.includes("garmin.com") && !r.url.includes("googleapis"))));
	await toggle.tap();
	await toggle.press("Escape");
	assert.equal(await toggle.getAttribute("aria-expanded"), "false");
	await page.evaluate(() => history.pushState({}, "", "/app/dashboard"));
	await toggle.waitFor({ state: "detached" });
	await page.evaluate(() => { planner.remove(); start(); history.back(); });
	await toggle.waitFor();
	assert.equal(await toggle.count(), 1);
	assert.equal(await geometry(), before);
	assert.deepEqual(errors, []);
	console.log("Firefox: map taps, marker drag, pan, survey lock, relief, rotation, reset, retry, late tiles and navigation passed.");
} finally {
	await browser.close();
}
