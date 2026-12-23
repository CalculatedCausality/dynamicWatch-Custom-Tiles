// Local synthetic Google Maps canvas. No real locations or account required.
import { firefox } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { terrainTiff } from "../lidar-fixture.mjs";

const browser = await firefox.launch({ executablePath: process.env.FIREFOX_PATH });
try {
	for (const extension of [false, true]) {
		const page = await browser.newPage({ viewport: { width: 390, height: 740 }, hasTouch: true });
		const errors = [];
		page.on("pageerror", e => errors.push(e.message));
		page.setDefaultTimeout(7000);
		await page.route("**/*", route => route.request().isNavigationRequest()
			? route.fulfill({ contentType: "text/html", body: `<!doctype html>
				<style>body{margin:0}#map{position:relative;width:100vw;height:100vh}
				#native{background:#e8e5df;width:100%;height:100%}</style>
				<div role="application" id="map"><canvas id="native"></canvas></div>` })
			: route.abort());
		await page.goto("https://www.google.com/maps/@-27.47,153.02,17z");
		await page.evaluate(async tiff => {
			const terrain = (0, eval)(`(${tiff})`);
			const c = document.createElement("canvas");
			c.width = c.height = 256;
			const ctx = c.getContext("2d");
			ctx.fillStyle = "#8fb6c2";
			ctx.fillRect(0, 0, 256, 256);
			const image = await (await new Promise(r => c.toBlob(r))).arrayBuffer();
			window.calls = [];
			function reply(url) {
				calls.push(url);
				if (url.includes("exportImage")) return terrain(url);
				if (url.includes("/query")) return JSON.stringify(url.includes("returnIdsOnly")
					? { objectIds: [41] } : { features: [{ attributes: { name: "Test_2022", year: 2022 } }] });
				return image;
			}
			window.GM_xmlhttpRequest = req => {
				const body = reply(req.url);
				queueMicrotask(() => req.onload({ status: 200, response: body, responseText: body }));
				return { abort() {} };
			};
			window.fetch = async url => new Response(reply(String(url)));
			window.taps = 0;
			document.getElementById("native").onclick = () => window.taps++;
		}, terrainTiff.toString());
		if (extension) await page.evaluate(() => delete window.GM_xmlhttpRequest);
		const file = extension ? "test-results/google-maps-extension/content.js" : "google-maps-custom-tiles.user.js";
		await page.addScriptTag({ content: readFileSync(file, "utf8") });
		const toggle = page.locator("#toggle"), base = page.locator("#base");
		const loaded = () => page.waitForFunction(() => {
			const canvas = document.querySelector(".custom-google-surface canvas");
			return canvas && canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3];
		});
		await toggle.tap();
		assert.equal(await page.evaluate(() => calls.length), 0);
		await base.selectOption("qld-topo");
		await loaded();
		await page.locator("#blend").fill("42");
		assert.equal(await page.locator(".custom-google-surface").evaluate(el => el.style.opacity), "0.42");
		await page.locator("#options label:nth-child(4)").tap();
		await loaded();
		if (!extension) await page.screenshot({ path: "test-results/google-phone.png" });
		await toggle.tap();
		await page.touchscreen.tap(50, 330);
		assert.equal(await page.evaluate(() => taps), 1);
		await page.mouse.move(70, 350);
		await page.mouse.down();
		await page.mouse.move(180, 350);
		await page.mouse.up();
		const tiles = page.locator(".custom-google-surface canvas");
		assert.equal(await tiles.count(), 0);
		await page.evaluate(() => history.replaceState({}, "", "/maps/@-27.48,153.02,17.2z"));
		await loaded();
		assert.equal(await tiles.count(), 2);
		await page.evaluate(() => history.pushState({}, "", "/maps/@-27.48,153.02,3a,20y"));
		await tiles.first().waitFor({ state: "detached" });
		await page.evaluate(() => history.back());
		await loaded();
		await toggle.tap();
		await base.selectOption("lidar");
		await page.locator("#find").tap();
		await page.locator("#survey").selectOption("Test_2022");
		await page.waitForFunction(() => calls.some(url => url.includes("mosaicRule")));
		await loaded();
		await page.setViewportSize({ width: 740, height: 320 });
		await page.locator("#clear").scrollIntoViewIfNeeded();
		const close = await toggle.boundingBox();
		assert.ok(close.y >= 0 && close.y + close.height < 320 && close.height >= 44);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.waitForFunction(() => document.querySelector(".custom-google-surface canvas")?.width === 1440);
		await loaded();
		await page.locator("#panel").evaluate(el => el.scrollTop = 0);
		if (!extension) await page.screenshot({ path: "test-results/google-desktop.png" });
		await page.locator("#clear").tap();
		assert.equal(await tiles.count(), 0);
		await page.evaluate(() => history.replaceState({}, "", "/search?q=fixture"));
		await toggle.waitFor({ state: "detached" });
		assert.equal(await page.locator(".custom-google-surface").count(), 0);
		assert.deepEqual(errors, []);
		console.log(file, "passed: initial privacy, gestures, opacity, camera refresh, Street View, surveys, resize and cleanup");
		await page.close();
	}
} finally {
	await browser.close();
}
