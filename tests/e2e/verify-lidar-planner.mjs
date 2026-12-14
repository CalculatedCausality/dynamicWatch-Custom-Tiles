// Opt-in live smoke test. A disposable tab, a blank planner, no saves.
// DW_STATE can point to a pre-existing Playwright storage state.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const script = readFileSync(new URL("../../dynamicwatch-custom-tiles.user.js", import.meta.url), "utf8");
const bootstrap = readFileSync(new URL("lib/bootstrap.js", import.meta.url), "utf8");
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
	const context = await browser.newContext({
		storageState: process.env.DW_STATE, serviceWorkers: "block", viewport: { width: 1040, height: 760 },
	});
	const page = await context.newPage();
	page.on("pageerror", error => console.log("Planner page error:", error.name));
	await page.routeWebSocket("**/*", socket => socket.close());
	let downloads = 0;
	const times = new Map();
	await page.route("**/*", async route => {
		const req = route.request();
		const url = new URL(req.url());
		if (req.method() !== "GET") return route.abort();
		if (["spatial-img.information.qld.gov.au", "spatial-gis.information.qld.gov.au"].includes(url.hostname) &&
			/\/(DEM_TimeSeries_AllUsers|AerialOrtho_AllUsers|RoadsAndTracks)\//.test(url.pathname)) {
			if (++downloads > 85) return route.abort();
			// Emulate GM's cross-origin read permission only on the public services.
			try {
				const start = performance.now();
				const response = await route.fetch({ maxRedirects: 0, headers: { cookie: "", authorization: "" } });
				if (url.pathname.endsWith("/exportImage") && response.ok()) {
					const kind = url.pathname.includes("AerialOrtho") ? "aerial" : "terrain";
					if (!times.has(kind)) times.set(kind, []);
					times.get(kind).push(Math.round(performance.now() - start));
				}
				return await route.fulfill({ response, headers: { ...response.headers(), "access-control-allow-origin": "*" } });
			} catch { return route.abort(); }
		}
		if (["script", "stylesheet", "font"].includes(req.resourceType()) ||
			(req.isNavigationRequest() && url.origin === "https://dynamic.watch" && url.pathname === "/plan")) return route.continue();
		return route.abort();
	});
	const hosts = Array.from(script.matchAll(/^\/\/ @connect\s+(\S+)/gm), m => m[1]);
	await page.addInitScript({ content: `if (window.top === window && location.origin === "https://dynamic.watch") {
		window.__dwConnectList = ${JSON.stringify(hosts)}; window.__dwConnectEnforce = true;
		${bootstrap}
		${script}
	}` });
	await page.goto("https://dynamic.watch/plan", { waitUntil: "domcontentloaded" });
	await page.waitForFunction(() => window._dwLayerCtrl?._layers.some(e => e.name === "QLD LiDAR"), null, { timeout: 15000 });
	await page.evaluate(() => {
		const ctrl = window._dwLayerCtrl;
		ctrl._map.setView([-26.629, 152.874], 18, { animate: false });
		ctrl._layers.find(e => e.name === "QLD LiDAR").layer.addTo(ctrl._map);
		window.terrainMessage = () => document.querySelector(".dw-lidar-panel").shadowRoot.getElementById("notice").textContent;
		window.selectTerrain = (id, value) => {
			const el = document.querySelector(".dw-lidar-panel").shadowRoot.getElementById(id);
			el.value = value;
			el.dispatchEvent(new Event("change"));
		};
	});
	const panel = page.locator(".dw-lidar-panel");
	const press = id => panel.locator("#" + id).evaluate(el => el.click());
	const waitFlat = async () => {
		try {
			await page.waitForFunction(() => terrainMessage().includes("Grid spacing") || terrainMessage().includes("failed"),
				null, { timeout: 60000 });
			assert.match(await page.evaluate(() => terrainMessage()), /Grid spacing/);
		} catch (error) {
			console.log("Last terrain status:", await page.evaluate(() => terrainMessage()), downloads);
			throw error;
		}
	};
	await waitFlat();
	console.log("Planner: terrain loaded");
	await press("find");
	await page.waitForFunction(() => document.querySelector(".dw-lidar-panel").shadowRoot.getElementById("survey").length >= 3);
	await page.evaluate(() => {
		const root = document.querySelector(".dw-lidar-panel").shadowRoot;
		selectTerrain("survey", root.getElementById("survey").options[1].value);
		selectTerrain("comparison", "difference");
		selectTerrain("reference", root.getElementById("reference").options[2].value);
	});
	await waitFlat();
	console.log("Planner: two elevation surveys loaded");
	await press("tracks");
	await press("hideRoads");
	await page.evaluate(() => selectTerrain("comparison", "aerial"));
	await page.waitForFunction(() => document.querySelector(".dw-lidar-panel").shadowRoot.getElementById("aerial").length > 1);
	await page.evaluate(() => selectTerrain("aerial", document.querySelector(".dw-lidar-panel").shadowRoot.getElementById("aerial").options[1].value));
	await waitFlat();
	await page.waitForFunction(() => [...document.querySelectorAll(".dw-lidar-grid canvas")].some(c => {
		const px = c.getContext("2d").getImageData(0, 0, 256, 256).data;
		let hits = 0;
		for (let i = 0; i < px.length; i += 4) if (px[i] !== px[i + 1] && px[i] !== 255) hits++;
		return hits > 1000;
	}));
	await press("view");
	await page.waitForFunction(() => terrainMessage().includes("Centre "), null, { timeout: 60000 });
	assert.ok(await page.locator(".dw-lidar-explorer").count());
	console.log("Planner: aerial, road filter and 3D ready:", await page.evaluate(() => terrainMessage()));
	await press("view");
	await press("close");
	assert.equal(await panel.count(), 0);
	for (const [kind, samples] of times) {
		samples.sort((a, b) => a - b);
		console.log(kind, samples.length, "downloads; median / slowest ms:", samples[Math.floor(samples.length / 2)], samples.at(-1));
	}
	console.log("PASS: live planner, read-only;", downloads, "public requests");
} finally {
	await browser.close();
}
