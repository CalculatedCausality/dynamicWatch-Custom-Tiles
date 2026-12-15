// Opt-in live smoke test. A disposable tab, a blank planner, no saves.
// DW_STATE can point to a pre-existing Playwright storage state.
// LIDAR_LOW_ZOOM=1 also checks the zoom boundary with 3D enabled first.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const script = readFileSync(new URL("../../dynamicwatch-custom-tiles.user.js", import.meta.url), "utf8");
const bootstrap = readFileSync(new URL("lib/bootstrap.js", import.meta.url), "utf8");
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

// One anonymous point read, made outside the page, gives a height the test does not take from its own tiles.
async function surveyedHeight({ lat, lng }, survey) {
	const query = new URLSearchParams({
		geometry: JSON.stringify({ x: lng, y: lat, spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryPoint",
		mosaicRule: JSON.stringify({ mosaicMethod: "esriMosaicAttribute", where: `name='${survey.replace(/'/g, "''")}'` }),
		interpolation: "RSP_BilinearInterpolation", returnFirstValueOnly: "true", f: "json",
	});
	const response = await fetch("https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/" +
		"DEM_TimeSeries_AllUsers/ImageServer/getSamples?" + query, { signal: AbortSignal.timeout(30000) });
	const height = Number.parseFloat((await response.json()).samples?.[0]?.value);
	assert.ok(Number.isFinite(height), "The survey has no reference height at the map centre");
	return height;
}

const gpu = process.env.LIDAR_GPU === "1";
const browser = await chromium.launch({ args: [gpu ? "--enable-gpu" : "--enable-unsafe-swiftshader"] });
try {
	const context = await browser.newContext({
		storageState: process.env.DW_STATE, serviceWorkers: "block", viewport: { width: 1040, height: 760 },
	});
	const page = await context.newPage();
	page.on("pageerror", error => console.log("Planner page error:", error.name));
	await page.routeWebSocket("**/*", socket => socket.close());
	let downloads = 0, downloadLimit = 85, mapboxTiles = 0;
	const times = new Map();
	await page.route("**/*", async route => {
		const req = route.request();
		const url = new URL(req.url());
		if (req.method() !== "GET") return route.abort();
		if (["blob:", "data:"].includes(url.protocol)) return route.continue();
		// The 3D library, its terrain and its fonts. Never log these addresses: they carry a token.
		if (url.hostname === "api.mapbox.com" || /^[a-d]\.tiles\.mapbox\.com$/.test(url.hostname)) return route.continue();
		if (["spatial-img.information.qld.gov.au", "spatial-gis.information.qld.gov.au"].includes(url.hostname) &&
			/\/(DEM_TimeSeries_AllUsers|AerialOrtho_AllUsers|RoadsAndTracks)\//.test(url.pathname)) {
			if (++downloads > downloadLimit) return route.abort();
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
		// Opaque stand-ins keep the planner's own basemap loaded and visible without tile traffic.
		if (req.resourceType() === "image" && url.hostname !== "dynamic.watch") return route.fulfill({
			contentType: "image/svg+xml",
			body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><path fill="#f0f" d="M0 0h256v256H0z"/></svg>',
		});
		// Mapbox fetches basemap tiles instead of using <img>, and cannot decode SVG.
		if (req.resourceType() === "fetch" && url.hostname !== "dynamic.watch" &&
			req.headers().accept?.startsWith("image/")) return route.fulfill({
			contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PIXEL,
		});
		return route.abort();
	});
	page.on("response", response => {
		if (response.ok() && /^https:\/\/([a-d]\.tiles|api)\.mapbox\.com\/[^?]*mapbox-terrain-dem-v1\/\d/.test(response.url())) mapboxTiles++;
	});
	const hosts = Array.from(script.matchAll(/^\/\/ @connect\s+(\S+)/gm), m => m[1]);
	await page.addInitScript({ content: `if (window.top === window && location.origin === "https://dynamic.watch") {
		window.__dwConnectList = ${JSON.stringify(hosts)}; window.__dwConnectEnforce = true;
		${bootstrap}
		${script}
	}` });
	await page.goto("https://dynamic.watch/plan", { waitUntil: "domcontentloaded" });
	await page.waitForFunction(() => window._dwLayerCtrl?._layers.some(e => e.name === "QLD LiDAR"), null, { timeout: 15000 });
	const hill = [-26.629, 152.874];
	await page.evaluate(hill => {
		const ctrl = window._dwLayerCtrl;
		ctrl._map.setView(hill, 18, { animate: false });
		ctrl._layers.find(e => e.name === "QLD LiDAR").layer.addTo(ctrl._map);
		window.terrainMessage = () => document.querySelector(".dw-lidar-panel").shadowRoot.getElementById("notice").textContent;
		window.selectTerrain = (id, value) => {
			const el = document.querySelector(".dw-lidar-panel").shadowRoot.getElementById(id);
			el.value = value;
			el.dispatchEvent(new Event("change"));
		};
	}, hill);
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
	assert.ok(await panel.locator("#body").isHidden());
	const bar = await panel.boundingBox();
	const mapBox = await page.locator(".leaflet-container").first().boundingBox();
	assert.ok(bar.height <= 44 && Math.abs(bar.y - mapBox.y - 10) < 2 &&
		Math.abs(bar.x + bar.width / 2 - mapBox.x - mapBox.width / 2) < 2, "Expected a slim top-centre toolbar");
	if (process.env.LIDAR_PANEL_SHOT) await panel.screenshot({
		path: process.env.LIDAR_PANEL_SHOT, style: ".modal,.modal-backdrop{display:none!important}",
	});
	// A painted canvas can still be hidden, so compare the browser's real stacking order with the basemap.
	await page.waitForFunction(() => {
		const { _layers, _map } = window._dwLayerCtrl;
		const bases = _layers.filter(e => !e.overlay && _map.hasLayer(e.layer));
		return bases.length && bases.every(e => e.layer.getContainer?.()?.querySelector(".leaflet-tile-loaded") && !e.layer.isLoading());
	}, null, { timeout: 15000 });
	const order = await page.evaluate(() => {
		const { _layers, _map } = window._dwLayerCtrl;
		const bases = _layers.filter(e => !e.overlay && _map.hasLayer(e.layer));
		const baseBoxes = bases.map(e => e.layer.getContainer());
		const grid = document.querySelector(".dw-lidar-grid");
		// Tiles normally ignore the pointer, which also removes them from elementsFromPoint.
		const tiles = [grid, ...baseBoxes].flatMap(box => [...box.querySelectorAll("img, canvas")]);
		const old = tiles.map(el => [el.style.getPropertyValue("pointer-events"), el.style.getPropertyPriority("pointer-events")]);
		tiles.forEach(el => el.style.setProperty("pointer-events", "auto", "important"));
		const result = { bases: bases.map(e => e.name), points: 0, above: 0 };
		try {
			const box = _map.getContainer().getBoundingClientRect();
			for (let row = 1; row < 10; row++) for (let col = 1; col < 10; col++) {
				const x = box.left + box.width * col / 10, y = box.top + box.height * row / 10;
				const stack = document.elementsFromPoint(x, y);
				const terrain = stack.findIndex(el => grid.contains(el) && el.tagName === "CANVAS");
				const base = stack.findIndex(el => baseBoxes.some(b => b.contains(el)));
				if (terrain < 0 || base < 0) continue;
				const canvas = stack[terrain], rect = canvas.getBoundingClientRect();
				const alpha = canvas.getContext("2d").getImageData(
					Math.min(canvas.width - 1, Math.floor((x - rect.left) / rect.width * canvas.width)),
					Math.min(canvas.height - 1, Math.floor((y - rect.top) / rect.height * canvas.height)), 1, 1).data[3];
				if (alpha !== 255) continue;
				result.points++;
				if (terrain < base) result.above++;
			}
		} finally {
			tiles.forEach((el, i) => {
				el.style.removeProperty("pointer-events");
				if (old[i][0]) el.style.setProperty("pointer-events", ...old[i]);
			});
		}
		return result;
	});
	assert.ok(order.points >= 20, `Too few places show both terrain and basemap: ${JSON.stringify(order)}`);
	assert.equal(order.above, order.points, `LiDAR is hidden under the basemap: ${JSON.stringify(order)}`);
	console.log("Planner: LiDAR above basemap", order.bases.join(", "), "at", order.points, "points");
	await press("fold");
	await press("compareTab");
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
	await press("tracksTab");
	await press("tracks");
	await press("hideRoads");
	await press("compareTab");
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
	console.log("Planner: aerial and road filter ready:", await page.evaluate(() => terrainMessage()));

	// 3D is the planner's own map and toolbar button; the LiDAR panel has no separate view.
	assert.equal(await panel.locator("#view").count(), 0, "The LiDAR panel still has its own 3D button");
	// Keep Lost Tracks active in 3D. It must not change the surveyed heights.
	await press("tracksTab");
	await press("hideRoads");
	await press("compareTab");
	await page.evaluate(() => selectTerrain("comparison", "none"));
	await press("fold");
	await waitFlat();
	const survey = await page.evaluate(() =>
		document.querySelector(".dw-lidar-panel").shadowRoot.getElementById("survey").value);
	const flatDownloads = downloads;
	downloadLimit = downloads + 150;
	// The welcome dialog would otherwise catch the real mouse input below.
	await page.addStyleTag({ content: ".modal,.modal-backdrop{display:none!important}" });
	await page.waitForSelector(".dw-3d-btn", { state: "attached", timeout: 15000 });
	const toggle3d = () => page.evaluate(() => document.querySelector(".dw-3d-btn").click());

	// Wait for the named terrain, then compare its true height at the centre with the expected one.
	async function checkTerrain(source, tolerance, label) {
		const read = () => page.evaluate(() => {
			const mb = window._dwMb, id = mb?.getTerrain?.()?.source;
			if (!id) return { source: null };
			const { lat, lng } = mb.getCenter();
			return {
				source: id, loaded: !!mb.getSource(id) && mb.isSourceLoaded(id), lat, lng, zoom: mb.getZoom(),
				height: mb.queryTerrainElevation([lng, lat], { exaggerated: false }),
			};
		});
		try {
			await page.waitForFunction(id => {
				const mb = window._dwMb;
				return mb?.getTerrain?.()?.source === id && mb.getSource(id) && !mb.isMoving() && mb.isSourceLoaded(id) &&
					Number.isFinite(mb.queryTerrainElevation(mb.getCenter(), { exaggerated: false }));
			}, source, { timeout: 90000 });
		} catch (error) {
			console.log("Last 3D terrain:", label, JSON.stringify(await read()), downloads);
			throw error;
		}
		const state = await read();
		assert.ok(state.loaded && state.source === source && Number.isFinite(state.height), `${label}: no measured terrain`);
		const expected = await surveyedHeight(state, survey);
		assert.ok(Math.abs(state.height - expected) <= tolerance,
			`${label}: ${state.height.toFixed(1)} m on the map, ${expected.toFixed(1)} m surveyed`);
		console.log(`Planner 3D: ${label}; ${source}; ${state.height.toFixed(1)} m on the map, ${expected.toFixed(1)} m surveyed`);
		return state;
	}

	// Reading a height at the new centre alone wouldn't catch a camera jump.
	const before3d = await page.evaluate(hill => {
		const map = window._dwLayerCtrl._map, { lat, lng } = map.getCenter();
		return { lat, lng, zoom: map.getZoom(), offset: map.distance([lat, lng], hill) };
	}, hill);
	console.log(`Planner: ${survey}, zoom ${before3d.zoom}, ${before3d.offset.toFixed(1)} m from test hill`);
	await toggle3d();
	// Mapbox's own heights are about 4 m out at this point, so a tighter limit tells the two apart.
	const start = await checkTerrain("dw-terrain-dem", 2, "LiDAR terrain");
	const shift = await page.evaluate(([a, b]) => window._dwMap.distance([a.lat, a.lng], [b.lat, b.lng]), [before3d, start]);
	assert.ok(shift < 25, `Entering 3D moved the map ${shift.toFixed(1)} m`);
	assert.equal(Math.round(start.zoom + 1), before3d.zoom, "Entering 3D changed the map zoom");
	if (gpu) {
		const renderer = await page.evaluate(() => {
			const gl = window._dwMb.getCanvas().getContext("webgl2");
			const info = gl?.getExtension("WEBGL_debug_renderer_info");
			return info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
		});
		assert.ok(renderer && !/swiftshader|llvmpipe|software/i.test(renderer), "Hardware renderer not confirmed");
		console.log("Planner 3D renderer:", renderer);
	}
	assert.ok(await panel.locator("#tracks").isChecked());
	await page.waitForFunction(() => window._dwMb.areTilesLoaded(), null, { timeout: 60000 });
	assert.equal(await page.locator(".dw-lidar-explorer").count(), 0, "A separate LiDAR explorer opened");
	assert.equal(await page.locator("#dw-mb-container canvas.mapboxgl-canvas").count(), 1);
	assert.equal(await page.locator(".dw-3d-btn").getAttribute("aria-pressed"), "true");

	const box = await page.locator("#dw-mb-container").boundingBox();
	const x = box.x + box.width * 0.4, y = box.y + box.height * 0.5;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + 100, y + 60, { steps: 6 });
	await page.mouse.up();
	await page.waitForFunction(({ lat, lng }) => {
		const centre = window._dwMb.getCenter();
		return !window._dwMb.isMoving() && window._dwMap.distance([lat, lng], [centre.lat, centre.lng]) > 10;
	}, start, { timeout: 30000 });
	await page.mouse.wheel(0, 300);
	await page.waitForFunction(zoom => !window._dwMb.isMoving() && window._dwMb.getZoom() < zoom - 0.2,
		start.zoom, { timeout: 30000 });
	const moved = await checkTerrain("dw-terrain-dem", 3, "after pan and zoom");

	// Mapbox's global heights are coarser, so only a gross mismatch is a fault.
	await press("close");
	assert.equal(await panel.count(), 0);
	let last = await checkTerrain("mapbox-dem", 40, "LiDAR off");
	assert.ok(Math.abs(last.zoom - moved.zoom) < 0.01, "Switching terrain changed the camera zoom");
	assert.ok(Math.abs(last.lat - moved.lat) < 0.00001 && Math.abs(last.lng - moved.lng) < 0.00001,
		"Switching terrain moved the camera");
	assert.ok(mapboxTiles > 0, "No Mapbox terrain tiles loaded");

	if (process.env.LIDAR_LOW_ZOOM === "1") {
		assert.ok(downloads <= downloadLimit, "Standard 3D exceeded its request budget");
		const beforeLow = downloads;
		downloadLimit = beforeLow + 100;
		// Start cold, this time adding the overlay to an existing 3D view.
		// Face down to bound the area requested from the public service.
		await page.evaluate(({ lat, lng }) => {
			window._dwMb.jumpTo({ center: [lng, lat], pitch: 0, zoom: 11 });
			const { _layers, _map } = window._dwLayerCtrl;
			_layers.find(e => e.name === "QLD LiDAR").layer.addTo(_map);
		}, start);
		assert.equal(await panel.locator("#survey").inputValue(), survey);
		// A DEM source can be "loaded" with zero tiles. Ask for a real height
		// at the known hill, allowing for the coarse overview sample spacing.
		for (const level of [12, 13, 13.9, 11.6, 12]) {
			const before = downloads;
			await page.evaluate(z => {
				const mb = window._dwMb;
				window.lowZoomIdle = false;
				mb.once("idle", () => { window.lowZoomIdle = true; });
				mb.jumpTo({ zoom: z - 1 });
				mb.triggerRepaint();
			}, level);
			await page.waitForFunction(() => window.lowZoomIdle, null, { timeout: 90000 });
			const low = await checkTerrain("dw-terrain-dem", 40, `LiDAR at planner zoom ${level}`);
			assert.ok(Math.abs(low.zoom + 1 - level) < 0.01, `Wrong zoom at ${level}`);
			console.log("Overview requests so far:", downloads - beforeLow, "since last zoom:", downloads - before);
		}
		await page.evaluate(() => { window._dwMb.jumpTo({ zoom: 10.4 }); });
		last = await checkTerrain("mapbox-dem", 40, "below the LiDAR zoom threshold");
		assert.equal(await panel.count(), 1, "Zooming out removed the overlay");
		await press("close");
	}

	await toggle3d();
	await page.waitForFunction(() => !document.getElementById("dw-mb-container") &&
		!window._dwMap.getContainer().classList.contains("dw-3d-active"), null, { timeout: 15000 });
	const flat = await page.evaluate(({ lat, lng }) => ({
		pressed: document.querySelector(".dw-3d-btn").getAttribute("aria-pressed"),
		opacity: getComputedStyle(window._dwMap.getPane("tilePane")).opacity,
		zoom: window._dwMap.getZoom(), moved: window._dwMap.distance(window._dwMap.getCenter(), [lat, lng]),
	}), last);
	assert.equal(flat.pressed, "false");
	assert.equal(flat.opacity, "1", "The flat basemap is still hidden");
	// Only meaningful after leaving: in 3D the planner's getCenter() is answered by Mapbox.
	assert.equal(flat.zoom, Math.round(last.zoom + 1), "The flat map did not follow the 3D zoom");
	assert.ok(flat.moved < 25, `The flat map is ${flat.moved.toFixed(1)} m from where 3D was looking`);
	console.log(`Planner: centre shift into 3D ${shift.toFixed(1)} m, back to 2D ${flat.moved.toFixed(1)} m at zoom ${flat.zoom}`);
	assert.ok(downloads <= downloadLimit, `3D made too many Queensland requests: ${downloads - flatDownloads}`);
	console.log("Planner: back to 2D;", downloads - flatDownloads, "Queensland requests and", mapboxTiles, "Mapbox terrain tiles in 3D");
	for (const [kind, samples] of times) {
		samples.sort((a, b) => a - b);
		console.log(kind, samples.length, "downloads; median / slowest ms:", samples[Math.floor(samples.length / 2)], samples.at(-1));
	}
	console.log("PASS: live planner, read-only;", downloads, "public requests");
} finally {
	await browser.close();
}
