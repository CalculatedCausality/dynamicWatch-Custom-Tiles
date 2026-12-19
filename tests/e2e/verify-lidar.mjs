// LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-lidar.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";
import { terrainTiff } from "../lidar-fixture.mjs";

const { outputFiles: [bundle] } = await build({
	stdin: {
		contents: `export { LidarProvider } from "./lidar/layer.js";
			export { _dwMbLayers } from "./bridge/mapbox-tile-bridge.js";
			export { Mode3DController } from "./runtime/mode-3d.js";
			export { makeDistortableMapOverlay } from "./providers/qld-historical-maps.js";`,
		resolveDir: process.env.LIDAR_SRC || new URL("../../src/", import.meta.url).pathname,
	},
	bundle: true, globalName: "terrain", write: false,
});
const browser = await chromium.launch();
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
		window.stats = { paints: 0 };
		const put = CanvasRenderingContext2D.prototype.putImageData;
		CanvasRenderingContext2D.prototype.putImageData = function (...args) {
			if (this.canvas.closest(".dw-lidar-grid")) stats.paints++;
			return put.apply(this, args);
		};
		const image = document.createElement("canvas");
		image.width = image.height = 32;
		const pen = image.getContext("2d");
		pen.fillStyle = "#2277bb";
		pen.fillRect(0, 0, 32, 32);
		const png = Uint8Array.from(atob(image.toDataURL().split(",")[1]), c => c.charCodeAt(0)).buffer;
		function heights(url) {
			const bytes = terrainTiff(url);
			// At the survey boundary only the padding touches measured ground.
			if (window.outsideSurvey) new Float32Array(bytes, 256).fill(-9999, 288 * 16);
			return bytes;
		}
		window.GM_xmlhttpRequest = req => {
			const q = new URL(req.url).searchParams;
			calls.push(q);
			const timer = setTimeout(() => req.onload(req.url.includes("apps.information.qld.gov.au")
				? { status: 200, response: png }
				: req.url.includes("/RoadsAndTracks/")
				? { status: 200, responseText: JSON.stringify({ features: [] }) }
				: q.has("bbox")
				? { status: 200, response: heights(req.url) }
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
	});
	const flat = () => page.waitForFunction(() => statusText().includes("Grid spacing"));
	const count = () => page.evaluate(() => calls.length);
	// Every control is reached the way a person would: tabs are clicked, sliders
	// take arrow keys, and the panel is folded away before the map is sampled.
	const tabs = {
		lightTab: ["azimuth", "altitude", "exaggeration"],
		compareTab: ["survey", "find", "comparison"],
		tracksTab: ["tracks"],
	};
	const folded = () => page.locator("#body").isHidden();
	async function showTab(id) {
		if (await folded()) await page.locator("#fold").click();
		await page.locator(`#${id}`).click();
	}
	async function fold() {
		if (!await folded()) await page.locator("#fold").click();
		assert.ok(await folded());
	}
	async function slide(id, value) {
		const slider = page.locator(`#${id}`);
		const steps = await slider.evaluate((e, to) => (to - e.value) / e.step, value);
		for (let i = 0; i < Math.abs(steps); i++) await slider.press(steps < 0 ? "ArrowLeft" : "ArrowRight");
		assert.equal(await slider.inputValue(), String(value));
	}
	async function checkTab(id) {
		for (const [tab, controls] of Object.entries(tabs)) {
			for (const control of controls)
				assert.equal(await page.locator(`#${control}`).isVisible(), tab === id, `#${control} with #${id} selected`);
		}
	}
	// The whole panel must be on screen, with nothing cut off at its edges and
	// the bar's own controls on top and reachable.
	async function checkFit() {
		const result = await page.locator(".dw-lidar-panel").evaluate(host => {
			const root = host.shadowRoot, section = root.querySelector("section"), body = root.getElementById("body");
			const box = section.getBoundingClientRect(), bodyBox = body.getBoundingClientRect();
			const inside = (a, b) => a.width > 0 && a.height > 0 && a.left >= b.left - 1 && a.right <= b.right + 1 &&
				a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
			const problems = [];
			if (!inside(box, { left: 0, top: 0, right: innerWidth, bottom: innerHeight })) problems.push("panel off screen");
			if (section.scrollWidth > section.clientWidth + 1 || section.scrollHeight > section.clientHeight + 1)
				problems.push("panel clipped");
			for (const id of ["fold", "mode", "opacity", "close"]) {
				const r = root.getElementById(id).getBoundingClientRect();
				const hit = root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
				if (!inside(r, box)) problems.push(`#${id} clipped`);
				if (!hit?.closest(`#${id}`)) problems.push(`#${id} covered`);
			}
			if (!body.hidden) {
				if (!inside(bodyBox, box)) problems.push("body clipped");
				if (body.scrollWidth > body.clientWidth) problems.push("body scrolls sideways");
				// The body may scroll vertically, so only its sides can cut a control off.
				for (const e of body.querySelectorAll("input,select,button")) {
					const r = e.getBoundingClientRect();
					if (r.width && (r.left < bodyBox.left - 1 || r.right > bodyBox.right + 1)) problems.push(`#${e.id} cut off`);
				}
			}
			return { problems, left: box.left, top: box.top, right: box.right, bottom: box.bottom,
				width: innerWidth, height: innerHeight };
		});
		assert.deepEqual(result.problems, []);
		return result;
	}
	async function checkCompact() {
		assert.ok(await folded());
		assert.equal(await page.locator("#fold").getAttribute("aria-expanded"), "false");
		const b = await checkFit();
		assert.ok(Math.abs((b.left + b.right) / 2 - b.width / 2) <= 2 && b.top <= b.height / 4,
			`Expected a top-centre bar, saw ${JSON.stringify(b)}`);
		const share = (b.right - b.left) * (b.bottom - b.top) / (b.width * b.height);
		assert.ok(share <= (b.width < 500 ? 0.3 : 0.1), `Compact bar covers ${Math.round(share * 100)}% of the map`);
	}
	async function checkPanel() {
		await checkCompact();
		await page.locator("#fold").click();
		assert.equal(await page.locator("#fold").getAttribute("aria-expanded"), "true");
		for (const id of ["compareTab", "tracksTab", "lightTab"]) {
			await page.locator(`#${id}`).click();
			await checkTab(id);
			await checkFit();
		}
		await page.locator("#fold").click();
		await checkCompact();
		await showTab("lightTab");
		await page.locator("#azimuth").press("Escape");
		await checkCompact();
		assert.equal(await page.evaluate(() => panel.activeElement?.id), "fold");
		// Press on bare map. Folding must not wait for the click to finish.
		await page.locator("#fold").click();
		const { left, right, bottom, height } = await checkFit();
		const x = 20, y = height - 20;
		assert.ok(y > bottom || x < left || x > right, "No bare map beside the open panel");
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.waitForFunction(() => panel.getElementById("body").hidden);
		await page.mouse.up();
		await checkCompact();
		// That press was meant for the map; only leaks from the panel count later.
		await page.evaluate(() => { clicks = 0; });
	}
	async function checkStack(opacity, route = false) {
		assert.ok(await page.locator(".dw-lidar-panel").evaluate(host => {
			const r = host.shadowRoot.querySelector("section").getBoundingClientRect();
			return 200 < r.left || 200 > r.right || 250 < r.top || 250 > r.bottom;
		}), "The panel covers the sampled pixel");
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
	// Report timing, but assert work counts rather than frame rates.
	async function relight() {
		// Lost Tracks marks repaint a tile once its worker replies, so wait for
		// a quiet half second rather than a single idle frame.
		const settle = () => page.evaluate(async () => {
			const begin = performance.now();
			let last = begin, paints = stats.paints;
			while (performance.now() - begin < 30000) {
				await new Promise(resolve => requestAnimationFrame(resolve));
				const now = performance.now();
				if (paints !== stats.paints) [paints, last] = [stats.paints, now];
				else if (now - last >= 500) return { paints, requests: calls.length, last, now,
					tiles: document.querySelectorAll(".dw-lidar-grid canvas").length };
			}
			throw Error("Relighting did not settle");
		});
		const start = await settle();
		for (let i = 0; i < 8; i++) await page.locator("#azimuth").press("ArrowRight");
		const end = await settle();
		const result = { tiles: start.tiles, updates: end.paints - start.paints,
			requests: end.requests - start.requests, ms: Math.round(end.last - start.now) };
		console.log("relight", result);
		assert.equal(result.requests, 0);
		assert.ok(result.tiles > 0 && result.updates >= result.tiles && result.updates <= 8 * result.tiles);
	}
	await flat();
	await page.waitForFunction(() => !m._animatingZoom && !base.isLoading() &&
		document.querySelectorAll(".dw-lidar-grid .leaflet-tile-loaded").length ===
		document.querySelectorAll(".dw-lidar-grid canvas").length);
	await checkStack(1);
	// The first opening lands on the light controls.
	await checkCompact();
	await page.locator("#fold").click();
	await checkTab("lightTab");
	await page.locator("#gpx").click();
	assert.match(await page.locator("#gpxNote").textContent(), /Draw or open a route/);
	assert.ok(await page.evaluate(() => m.getContainer().classList.contains("dw-lidar-panel-open")));
	await page.evaluate(() => m.fire("dw:panel-opened", { panel: "route-pois" }));
	assert.ok(await page.locator("#body").isHidden(), "another narrow-screen panel folds the LiDAR bar");
	assert.ok(!(await page.evaluate(() => m.getContainer().classList.contains("dw-lidar-panel-open"))));
	await checkPanel();
	await page.setViewportSize({ width: 320, height: 360 });
	await page.evaluate(() => m.invalidateSize({ animate: false }));
	await checkPanel();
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
		await slide("opacity", opacity);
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
	await showTab("lightTab");
	await page.locator("#azimuth").press("Home");
	await page.waitForFunction(old => document.querySelector(".dw-lidar-grid canvas").toDataURL() !== old, before);
	await showTab("tracksTab");
	await page.locator("#tracks").check();
	assert.ok(await page.locator("#hideRoads").isVisible());
	await showTab("lightTab");
	await relight();
	assert.equal(await count(), moved);
	await showTab("compareTab");
	await page.locator("#find").click();
	await page.locator("#survey").selectOption("Forest_2022");
	await flat();
	assert.ok(await page.evaluate(() => calls.at(-1).has("mosaicRule")));
	await page.locator("#comparison").selectOption("difference");
	await page.locator("#reference").selectOption("Forest_2014");
	await page.locator("#blend").press("End");
	await page.waitForFunction(() => document.querySelector(".dw-lidar-grid canvas").getContext("2d")
		.getImageData(127, 127, 1, 1).data.join() === "245,125,20,255");
	// The GPX uses the selected ground, not the comparison, display colour
	// or exaggerated 3D height. A cached route needs no extra requests.
	const beforeExport = await count();
	const gpx = page.locator("#gpx");
	await page.evaluate(() => {
		window.leafletPlan = { lines: [[{ polyline: L.polyline([m.getCenter(), m.containerPointToLatLng([440, 275])]) }]] };
	});
	await gpx.click();
	await page.getByRole("button", { name: "Download GPX" }).waitFor();
	await page.evaluate(() => leafletPlan.lines[0][0].polyline.addLatLng(m.containerPointToLatLng([440, 305])));
	await gpx.click();
	assert.match(await page.locator("#gpxNote").textContent(), /changed/);
	await gpx.click();
	const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download GPX" }).click()]);
	const xml = await readFile(await download.path(), "utf8");
	const exported = await page.evaluate(text => {
		const doc = new DOMParser().parseFromString(text, "application/xml");
		return { namespace: doc.documentElement.namespaceURI, source: doc.querySelector("src")?.textContent,
			elevations: [...doc.querySelectorAll("trkpt")].map(p => Number(p.querySelector("ele").textContent)) };
	}, xml);
	assert.equal(exported.namespace, "http://www.topografix.com/GPX/1/1");
	assert.match(exported.source, /Forest_2022/);
	assert.ok(exported.elevations.length > 3 && exported.elevations.every(h => h >= 470 && h <= 530));
	const [east, north] = await page.evaluate(() => {
		const point = L.CRS.EPSG3857.project(m.getCenter());
		return [point.x, point.y];
	});
	// terrainTiff evaluates the wave at each cell's NW edge, half a
	// sample west and north of its centre. Primary base 500, reference 495.
	const halfCell = Math.PI * 6378137 / (256 * 2 ** 17);
	const expected = 500 + 18 * Math.sin((east - halfCell) / 53) + 12 * Math.cos((north + halfCell) / 33);
	assert.ok(Math.abs(exported.elevations[0] - expected) < 0.02, `${exported.elevations[0]} vs ${expected}`);
	assert.equal(await count(), beforeExport);
	await page.evaluate(() => { delete window.leafletPlan; });
	await showTab("tracksTab");
	await page.locator("#hideRoads").check();
	await page.waitForFunction(() => calls.some(q => q.has("resultRecordCount")));
	await flat();
	// Pan beyond the chosen survey. No comparison or road lookup can
	// contribute a pixel there, even if the controls are adjusted again.
	const beforeGap = await count();
	await page.evaluate(() => {
		window.inside = m.getCenter();
		window.outsideSurvey = true;
		m.setView([-23, 149], 17, { animate: false });
	});
	await page.waitForFunction(() => statusText().includes("No heights") &&
		!document.querySelector(".dw-lidar-grid canvas:not(.leaflet-tile-loaded)"));
	await page.locator("#hideRoads").uncheck();
	await page.locator("#hideRoads").check();
	const gap = await page.evaluate(start => {
		const requests = calls.slice(start);
		return {
			terrain: requests.filter(q => q.has("bbox")).length,
			references: requests.filter(q => q.get("mosaicRule")?.includes("[41]")).length,
			roads: requests.filter(q => q.has("resultRecordCount")).length,
		};
	}, beforeGap);
	assert.ok(gap.terrain > 0 && !gap.references && !gap.roads, `Beyond survey: ${JSON.stringify(gap)}`);
	console.log("Beyond survey:", gap);
	await page.evaluate(() => {
		window.outsideSurvey = false;
		m.setView(inside, 17, { animate: false });
	});
	await flat();
	// Changing tabs, folding and narrowing the map must keep every choice.
	const choices = () => page.evaluate(() => Object.fromEntries(
		["mode", "opacity", "azimuth", "altitude", "exaggeration", "survey", "comparison", "reference", "blend", "tracks", "hideRoads"]
			.map(id => [id, panel.getElementById(id)]).map(([id, e]) => [id, e.type === "checkbox" ? e.checked : e.value])));
	const chosen = await choices();
	assert.deepEqual([chosen.azimuth, chosen.survey, chosen.comparison, chosen.reference, chosen.blend, chosen.tracks, chosen.hideRoads],
		["40", "Forest_2022", "difference", "Forest_2014", "100", true, true]);
	for (const size of [{ width: 320, height: 360 }, { width: 820, height: 550 }]) {
		await page.setViewportSize(size);
		await page.evaluate(() => m.invalidateSize({ animate: false }));
		for (const id of ["lightTab", "compareTab", "tracksTab"]) {
			await showTab(id);
			await checkTab(id);
			await checkFit();
			for (const extra of ["reference", "blend"])
				assert.equal(await page.locator(`#${extra}`).isVisible(), id === "compareTab", `#${extra} with #${id} selected`);
			assert.equal(await page.locator("#hideRoads").isVisible(), id === "tracksTab");
			await fold();
			assert.deepEqual(await choices(), chosen);
		}
	}
	await flat();
	await showTab("compareTab");
	await page.locator("#comparison").selectOption("none");
	await showTab("tracksTab");
	await page.locator("#hideRoads").uncheck();
	await page.evaluate(() => {
		const b = m.getBounds().pad(1);
		window.sheet = terrain.makeDistortableMapOverlay(m, {
			url: "https://apps.information.qld.gov.au/data/v2/HistoricalMaps/StaticMap/test/original",
			corners: [b.getNorthWest(), b.getNorthEast(), b.getSouthEast(), b.getSouthWest()].map(p => [p.lat, p.lng]),
		});
	});
	await showTab("compareTab");
	await page.locator("#comparison").selectOption("sheet");
	await page.waitForFunction(() => document.querySelector(".dw-lidar-grid canvas").getContext("2d")
		.getImageData(127, 127, 1, 1).data.join() === "34,119,187,255");
	await page.evaluate(() => sheet.remove());
	assert.equal(await page.locator("#comparison").inputValue(), "none");
	await showTab("tracksTab");
	await page.locator("#tracks").uncheck();
	await fold();

	// Standard 3D: the real controller against a stand-in for the Mapbox GL
	// source/layer API. Tile contents are covered by the offline checks.
	await page.evaluate(() => {
		window.faults = [];
		class FakeMap {
			constructor({ style, center, zoom }) {
				Object.assign(this, { center, zoom, terrain: null, loads: {}, sources: {}, layers: [] });
				for (const [id, spec] of Object.entries(style.sources)) this.addSource(id, spec);
				for (const spec of style.layers) this.addLayer(spec);
				this.events = new L.Evented();
				setTimeout(() => this.events.fire("style.load"));
			}
			// Delegated (per-layer) pointer events never happen here.
			on(type, fn) { if (typeof fn === "function") this.events.on(type, fn); return this; }
			once(type, fn) { this.events.once(type, fn); return this; }
			off(type, fn) { this.events.off(type, fn); return this; }
			// Mapbox reports most misuse as an error event and carries on.
			fail(text) { faults.push(text); }
			addSource(id, spec) {
				if (this.sources[id]) throw Error(`Duplicate source ${id}`);
				const changed = () => { this.loads[id] = (this.loads[id] || 0) + 1; };
				this.sources[id] = { ...spec,
					setTiles(tiles) { this.tiles = tiles; changed(); },
					setData(data) { this.data = data; },
				};
				changed();
			}
			getSource(id) { return this.sources[id]; }
			removeSource(id) {
				if (!this.sources[id]) throw Error(`No source ${id}`);
				if (this.terrain?.source === id) return this.fail(`Terrain still uses ${id}`);
				if (this.layers.some(l => l.source === id)) return this.fail(`A layer still uses ${id}`);
				delete this.sources[id];
			}
			index(id) {
				const i = this.layers.findIndex(l => l.id === id);
				if (i < 0) this.fail(`No layer ${id}`);
				return i;
			}
			addLayer(spec, before) {
				if (this.getLayer(spec.id)) return this.fail(`Duplicate layer ${spec.id}`);
				if (spec.source && !this.sources[spec.source]) return this.fail(`No source ${spec.source}`);
				const at = before ? this.index(before) : this.layers.length;
				if (at >= 0) this.layers.splice(at, 0, { ...spec, paint: { ...spec.paint } });
			}
			getLayer(id) { return this.layers.find(l => l.id === id); }
			removeLayer(id) { const i = this.index(id); if (i >= 0) this.layers.splice(i, 1); }
			moveLayer(id, before) {
				const i = this.index(id);
				if (i < 0) return;
				const [layer] = this.layers.splice(i, 1);
				this.layers.splice(before ? this.index(before) : this.layers.length, 0, layer);
			}
			setPaintProperty(id, name, value) { const i = this.index(id); if (i >= 0) this.layers[i].paint[name] = value; }
			setTerrain(spec) {
				if (spec && this.sources[spec.source]?.type !== "raster-dem") return this.fail(`No DEM ${spec.source}`);
				this.terrain = spec ? { ...spec } : null;
			}
			getTerrain() { return this.terrain; }
			getStyle() { return { sources: this.sources, layers: this.layers, terrain: this.terrain }; }
			isStyleLoaded() { return true; }
			getCenter() { return { lng: this.center[0], lat: this.center[1] }; }
			getZoom() { return this.zoom; }
			getCanvas() { return m.getContainer(); }
			project(lnglat) { return m.latLngToContainerPoint([lnglat[1], lnglat[0]]); }
			unproject() { return null; } // falls back to Leaflet's own projection
			resize() {}
			remove() { this.removed = true; }
		}
		window.mapboxgl = { Map: FakeMap, Popup: class { remove() {} } };
		window.mode3d = new terrain.Mode3DController({});
		// The only mirrored raster is LiDAR: the fixture's basemap has no URL.
		window.scene = () => {
			const mb = mode3d._mbMap;
			const colour = mb.layers.filter(l => l.type === "raster" && l.id !== "active-base");
			const active = colour.filter(l => (l.minzoom ?? 0) <= mb.getZoom() && mb.getZoom() < (l.maxzoom ?? 24));
			return { terrain: mb.terrain?.source, dem: mb.sources["dw-terrain-dem"]?.type,
				colours: active.length, opacity: active[0]?.paint["raster-opacity"],
				ranges: colour.map(l => [l.minzoom, l.maxzoom, mb.sources[l.source].tileSize, l.paint["raster-opacity"]]),
				colourMin: colour.map(l => mb.sources[l.source].minzoom),
				heightMin: mb.sources["dw-terrain-dem"]?.minzoom,
				heightSize: mb.sources["dw-terrain-dem"]?.tileSize,
				order: mb.layers.map(l => l.type), loads: JSON.stringify(mb.loads) };
		};
	});
	const enter3d = async () => {
		await page.evaluate(() => mode3d.enable(m));
		await page.waitForFunction(() => mode3d._active && mode3d._mbMap.terrain?.source === "dw-terrain-dem");
		await page.locator(".dw-lidar-grid").waitFor({ state: "detached" });
	};
	const leave3d = () => page.evaluate(() => {
		const mb = mode3d._mbMap;
		mode3d.disable(m);
		return mb.removed && !m.getContainer().classList.contains("dw-3d-active") &&
			!document.getElementById("dw-mb-container");
	});
	const flatShown = async opacity => {
		await page.locator(".dw-lidar-grid canvas.leaflet-tile-loaded").first().waitFor();
		await page.waitForFunction(() => !base.isLoading() &&
			!document.querySelector(".dw-lidar-grid canvas:not(.leaflet-tile-loaded)"));
		await checkStack(opacity);
	};
	const noExplorer = async () => assert.equal(await page.locator("#view,.dw-lidar-explorer").count(), 0);
	await noExplorer();
	await enter3d();
	await noExplorer();
	assert.ok(await page.evaluate(() => m.getContainer().classList.contains("dw-3d-active")));
	const first = await page.evaluate(() => scene());
	assert.equal(first.dem, "raster-dem");
	assert.equal(first.colours, 1);
	assert.equal(first.opacity, 1);
	assert.deepEqual(first.ranges, [[undefined, 17, 256, 1], [17, undefined, 512, 1]]);
	assert.equal(first.heightSize, 256);
	assert.equal(first.heightMin, 9, "Mapbox needs coarser heights at the 3D zoom boundary");
	assert.deepEqual(first.colourMin, [12, 12]);
	assert.deepEqual(first.order, ["background", "raster", "raster", "line", "sky"]); // route above both ranges
	assert.equal(await page.evaluate(() => {
		const mb = mode3d._mbMap;
		let moves = 0;
		const count = () => moves++;
		m.on("move", count);
		mb.events.fire("movestart");
		for (let i = 0; i < 12; i++) mb.events.fire("move");
		mb.events.fire("moveend");
		m.off("move", count);
		return moves;
	}), 0, "rotation alone must not move the flat map");
	// An unrelated sync must leave both colour ranges and the terrain alone.
	assert.deepEqual(await page.evaluate(() => {
		mode3d._syncOverlaysImpl(m, mode3d._mbMap);
		return scene();
	}), first);
	// The panel drives the scene by itself, with no sync from the test.
	await checkCompact();
	await slide("opacity", 50);
	await page.waitForFunction(() => scene().colours === 1 && scene().opacity === 0.5);
	assert.deepEqual(await page.evaluate(() => scene().ranges.map(r => r[3])), [0.5, 0.5]);
	// Tile counts measured in Mapbox 3.7 at 60° tilt. Resize while comparing
	// and use different ground each time so every first draw starts cold.
	const views = [
		{ width: 1040, height: 760, dems: 13, colours: 67, light: "azimuth" },
		{ width: 1920, height: 1080, dems: 21, colours: 129, light: "altitude" },
	];
	for (const [view, { width, height, dems, colours, light }] of views.entries()) {
		const name = `${width} × ${height}`;
		await showTab("compareTab");
		await page.locator("#comparison").selectOption("difference");
		await page.locator("#reference").selectOption("Forest_2014");
		await page.setViewportSize({ width, height });
		await page.evaluate(() => m.invalidateSize({ animate: false }));
		const redraw = () => page.evaluate(async ({ dems, colours, view }) => {
			const start = calls.length, { signal } = new AbortController();
			const draw = terrain._dwMbLayers.get(overlay._dwMbKey);
			const dem = terrain._dwMbLayers.get(overlay._dwMbTerrain._dwMbKey);
			await Promise.all([
				...Array.from({ length: dems }, (_, i) => dem(13, 7570 + i, 4725 + view, signal)),
				...Array.from({ length: colours }, (_, i) => draw(15, 30290 + 20 * view + i % 9, 18896 + Math.floor(i / 9), signal)),
			]);
			return calls.slice(start).filter(q => q.has("bbox")).length;
		}, { dems, colours, view });
		const fresh = await redraw();
		assert.equal(fresh, dems + 2 * colours, `${name}: fresh heights`);
		const key = await page.evaluate(() => overlay._dwMbKey);
		await showTab("lightTab");
		await page.locator(`#${light}`).press("ArrowRight");
		await page.waitForFunction(old => overlay._dwMbKey !== old, key);
		const relit = await redraw();
		await showTab("compareTab");
		await page.locator("#comparison").selectOption("none");
		const single = await redraw();
		console.log(`3D survey downloads, ${name}:`, { fresh, relit, single });
		assert.equal(relit, 0, `${name}: lighting refetched survey heights`);
		// Ending the comparison restores the 80-tile limit. All retained
		// heights should belong to the survey that is still on screen.
		assert.equal(single, Math.max(0, dems + colours - 80), `${name}: wrong heights kept after comparison`);
	}
	await page.setViewportSize({ width: 820, height: 550 });
	await page.evaluate(() => m.invalidateSize({ animate: false }));
	// A new survey must replace the heights as well as the picture, whether
	// the controller swaps tile addresses or rebuilds the sources.
	await page.evaluate(() => {
		const mb = mode3d._mbMap;
		window.old = {};
		for (const [id, source] of Object.entries(mb.sources))
			if (id === "dw-terrain-dem" || source.type === "raster") old[id] = { source, tiles: String(source.tiles) };
	});
	assert.equal(await page.evaluate(() => Object.keys(old).length), 3);
	await showTab("compareTab");
	await page.locator("#survey").selectOption("latest");
	await fold();
	await page.waitForFunction(() => Object.entries(old).every(([id, { source, tiles }]) => {
		const now = mode3d._mbMap.sources[id];
		return now !== source || String(now.tiles) !== tiles;
	}));
	const changed = await page.evaluate(() => scene());
	assert.deepEqual([changed.terrain, changed.dem, changed.colours, changed.opacity],
		["dw-terrain-dem", "raster-dem", 1, 0.5]);
	// Leaving 3D brings back the flat grid with the choices made there.
	assert.ok(await leave3d());
	await flatShown(0.5);
	assert.equal(await page.locator("#survey").inputValue(), "latest");

	// Vexcel's perspective view also owns the map while it is open.
	await page.evaluate(() => m.getContainer().classList.add("dw-vex-perspective-active"));
	await page.locator(".dw-lidar-grid").waitFor({ state: "detached" });
	await page.evaluate(() => m.getContainer().classList.remove("dw-vex-perspective-active"));
	await flatShown(0.5);

	// Removing LiDAR in 3D hands the ground back to Mapbox's own heights.
	await enter3d();
	await page.locator("#close").click();
	await page.waitForFunction(() => scene().terrain === "mapbox-dem" && !scene().colours);
	assert.deepEqual(await page.evaluate(() => scene().ranges), []);
	// Enabling LiDAR after the standard 3D view is open uses the same map.
	await page.evaluate(() => { window.originalMap = mode3d._mbMap; overlay.addTo(m); });
	await page.waitForFunction(() => scene().terrain === "dw-terrain-dem" && scene().colours === 1);
	assert.ok(await page.evaluate(() => originalMap === mode3d._mbMap));
	assert.equal(await page.locator(".dw-lidar-grid").count(), 0);
	await checkCompact(); // a panel added in 3D starts folded too
	await page.locator("#close").click();
	await page.waitForFunction(() => scene().terrain === "mapbox-dem" && !scene().colours);
	assert.ok(await leave3d());
	assert.equal(await page.locator(".dw-lidar-panel,.dw-lidar-grid").count(), 0);
	assert.equal(await page.evaluate(() => clicks), 0);
	assert.deepEqual(await page.evaluate(() => faults), []);
	assert.deepEqual(errors, []);
	console.log("PASS: compact tabbed panel, Leaflet streaming, relighting, surveys, Lost Tracks, comparison, standard 3D handover, Vexcel isolation and teardown");
} finally {
	await browser.close();
}
