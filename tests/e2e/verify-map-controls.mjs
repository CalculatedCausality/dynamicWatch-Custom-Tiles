// LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-map-controls.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const { outputFiles: [bundle] } = await build({
	stdin: {
		contents: `export { CustomTilesApp } from "./app/custom-tiles-app.js";
			export { CFG, DW_LAYER_GROUPS } from "./config.js";
			export { LayerManagerUI } from "./ui/layer-manager-ui.js";
			export { QldHistoricalLayerProvider } from "./providers/qld-imagery.js";
			export { WaybackLayerProvider } from "./providers/wayback.js";
			export { RoutePoiController } from "./providers/route-pois.js";
			export { IntvlGlobalTilesLayerProvider } from "./providers/intvl-global.js";
			export { createVexcelControl } from "./providers/vexcel.js";
			export { makePanel } from "./lidar/panel.js";`,
		resolveDir: new URL("../../src/", import.meta.url).pathname,
	},
	bundle: true, globalName: "probe", write: false,
});
const browser = await chromium.launch();
try {
	const page = await browser.newPage({ hasTouch: true });
	page.setDefaultTimeout(4000);
	const errors = [];
	page.on("pageerror", e => errors.push(e.message));
	await page.route("**/*", r => r.abort());
	await page.setContent("<style>body{margin:0}#map{height:100vh}</style><div id=map></div>");
	await page.addStyleTag({ path: join(process.env.LEAFLET_DIR, "leaflet.css") });
	await page.addScriptTag({ path: join(process.env.LEAFLET_DIR, "leaflet.js") });
	await page.addScriptTag({ content: bundle.text });
	const shot = async name => {
		if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + ".png") });
	};
	const resize = async width => {
		await page.setViewportSize({ width, height: 568 });
		await page.evaluate(() => m.invalidateSize({ animate: false }));
	};
	await page.evaluate(() => {
		window.requests = [];
		window.GM_xmlhttpRequest = req => { requests.push(req); return { abort() {} }; };
		window.GM_getValue = (_, fallback) => fallback;
		window.GM_setValue = (_, key) => { window.saved = key; };
		probe.CustomTilesApp.prototype._injectStyles.call({});
		window.m = L.map("map", { zoomAnimation: false, fadeAnimation: false }).setView([-26.7, 153], 14);
		window.clicks = 0;
		m.on("click", () => clicks++);
		window.hist = new probe.QldHistoricalLayerProvider().create().addTo(m);
		window.bar = probe.CustomTilesApp.prototype._makeHistoryBar({
			layer: hist, event: "capturechange", getCount: hist.getCaptureCount,
			getIdx: hist.getCaptureIdx, getLabel: hist.getCaptureDate, setIdx: i => hist.setCapture(i),
			getState: hist.getCaptureState, retry: hist.retryCaptures, canRetry: hist.canRetryCaptures,
		});
		bar.addTo(m);
		window.panel = probe.makePanel(m, { mode: "hillshade", comparison: "none", survey: "latest", opacity: 80 }, {}, {});
		window.answer = year => requests.shift().onload({ status: 200, responseText: JSON.stringify({
			features: [0, 1].map(i => ({ attributes: { objectid: i + 1, capturestart: Date.UTC(year - i, 0) } })),
		}) });
		answer(2000);
		requests.shift().ontimeout();
	});
	const label = page.locator(".dw-history-bar-label");
	const retry = page.locator(".dw-history-retry");
	for (const width of [1440, 390, 320]) {
		await resize(width);
		await shot("dates-" + width);
		assert.equal(await label.evaluate(e => e.scrollWidth <= e.clientWidth), true);
		assert.ok((await page.locator(".dw-history-slider").boundingBox()).width >= 25);
	}
	await retry.click();
	assert.equal(await retry.getAttribute("aria-label"), "Retrying…");
	await shot("retrying");
	assert.equal(await label.evaluate(e => e.scrollWidth <= e.clientWidth), true);
	assert.ok((await page.locator(".dw-history-slider").boundingBox()).width >= 25);
	await page.getByRole("button", { name: "Older imagery" }).click();
	await page.evaluate(() => answer(2020));
	assert.equal(await label.textContent(), "1999-01-01  4/4");
	assert.ok(await retry.isHidden());
	await page.evaluate(() => {
		bar.remove();
		hist.remove();
		requests.length = 0;
		const way = window.way = new probe.WaybackLayerProvider().create().addTo(m);
		window.bar = probe.CustomTilesApp.prototype._makeHistoryBar({
			layer: way, event: "histchange", getCount: way.getHistCount, getIdx: way.getHistIdx,
			getLabel: way.getHistLabel, setIdx: way.setHistIdx, getState: way.getHistState,
			canRetry: way.canRetryHist, retry: way.retryHist,
		});
		bar.addTo(m);
		requests.shift().ontimeout();
	});
	const checkFailure = async provider => {
		assert.equal(await label.textContent(), "Dates unavailable");
		for (const width of [390, 320]) {
			await resize(width);
			await shot(`${provider}-${width}`);
			assert.ok(await label.evaluate(e => e.scrollWidth <= e.clientWidth));
			if (provider === "vexcel") {
				const compass = await page.locator(".dw-vex-ctl").boundingBox();
				const lidar = await page.locator(".dw-lidar-panel").boundingBox();
				assert.ok(compass.y >= lidar.y + lidar.height, "Vexcel must clear the LiDAR controls");
			}
			await retry.tap({ trial: true });
		}
	};
	await checkFailure("wayback");
	await retry.tap();
	assert.equal(await label.textContent(), "Loading…");
	await page.evaluate(() => requests.shift().onload({ status: 200,
		responseText: '{"2":{"itemTitle":"World Imagery (Wayback 2024-01-01)"}}' }));
	assert.equal(await label.textContent(), "2024-01-01");
	await page.evaluate(() => {
		way.remove();
		bar.remove();
		const vex = window.vex = probe.createVexcelControl().addTo(m);
		window.bar = probe.CustomTilesApp.prototype._makeHistoryBar({
			layer: vex, event: "capturechange", getCount: vex.getCaptureCount, getIdx: vex.getCaptureIdx,
			getLabel: vex.getCaptureDate, setIdx: vex.setCapture, getState: vex.getCaptureState,
			canRetry: vex.canRetryCaptures, retry: vex.retryCaptures,
			isUnchecked: () => vex.getCaptureState() === "loading",
		});
		bar.addTo(m);
	});
	await checkFailure("vexcel");
	await page.evaluate(() => {
		Object.assign(vex, { queried: false, captureFailed: false, captures: [{ year: "2025" }, { year: "2019" }], capIdx: 1 });
		vex._fire("capturechange");
	});
	assert.equal(await label.textContent(), "Checking 2019…");
	assert.ok(await label.evaluate(e => e.scrollWidth <= e.clientWidth));
	await shot("checking-320");
	await page.evaluate(() => {
		bar.remove();
		vex.remove();
		panel.remove();
		window.board = new probe.IntvlGlobalTilesLayerProvider().create().addTo(m);
		window.show = hash => {
			board._tileFeatures = new Map(hash ? [["fixture", [{ features: [{ props: {
				runId: hash, userHash: hash, currentArea: 2300,
			} }] }]]] : []);
			board._renderBoard();
		};
		show("a");
		m.getContainer().appendChild(probe.createVexcelControl().el);
	});
	const row = page.locator(".dw-intvl-lb-row").first();
	const covered = [];
	for (const width of [1440, 390, 320]) {
		await resize(width);
		await shot("leader-" + width);
		for (const msg of ["", "No view from this direction at the current centre."]) {
			// A tile arrival may replace the row between Playwright calls. Read
			// the current row and hit-test it in the same browser task.
			const misses = await page.evaluate(text => {
				probe.createVexcelControl().setBaseMsg(text);
				const el = document.querySelector(".dw-intvl-lb-row");
				const r = el.getBoundingClientRect();
				return [5, r.width / 2, r.width - 5].flatMap(x => {
					const hit = document.elementFromPoint(r.left + x, r.top + r.height / 2);
					return el.contains(hit) ? [] : [{ x, hit: hit?.className }];
				});
			}, msg);
			if (misses.length) covered.push([width, msg, misses]);
		}
		await page.evaluate(() => probe.createVexcelControl().setBaseMsg(""));
	}
	await row.focus();
	await page.keyboard.press("Enter");
	await page.waitForFunction(() => window.saved === "a");
	const focused = () => page.evaluate(() => document.activeElement.dataset.key);
	await page.evaluate(() => show("a"));
	const retained = await focused();
	const pressed = await row.getAttribute("aria-pressed");
	await page.evaluate(() => {
		const features = Array.from({ length: 125 }, (_, i) => ({ props: {
			runId: String(i), userHash: i === 124 ? "a" : String(i), currentArea: 5000 - i,
		} }));
		board._tileFeatures = new Map([["fixture", [{ features }]]]);
		board._renderBoard();
	});
	const pin = page.locator('.dw-intvl-lb-row[data-key="a"]');
	await pin.scrollIntoViewIfNeeded();
	assert.equal(await pin.locator(".dw-intvl-lb-n").textContent(), "125");
	assert.ok(await pin.evaluate(el => {
		const num = el.querySelector(".dw-intvl-lb-n"), swatch = el.querySelector(".dw-intvl-lb-sw");
		return num.scrollWidth <= num.clientWidth && num.getBoundingClientRect().right < swatch.getBoundingClientRect().left;
	}));
	await shot("rank-320");
	await page.evaluate(() => show("b"));
	const clear = page.getByRole("button", { name: /clear pin/i });
	const offscreen = await clear.isVisible();
	await page.evaluate(() => show(null));
	await shot("offscreen");
	assert.deepEqual({ covered, retained, pressed, offscreen, empty: await clear.isVisible() },
		{ covered: [], retained: "a", pressed: "true", offscreen: true, empty: true });
	await clear.click();
	await page.waitForFunction(() => window.saved === "" && board._highlight === "");
	assert.equal(await page.evaluate(() => clicks), 0);
	const distances = await page.evaluate(() => {
		board.remove();
		probe.createVexcelControl().el.remove();
		const ctl = new probe.RoutePoiController(m);
		const plan = { unitsMetric: true, waypoints: [] };
		ctl._plan = () => plan;
		ctl._state = "active";
		ctl._metricShown = true;
		ctl._pois = [{ id: "water", type: "drinking_water", category: "water", name: "",
			...m.getCenter(), passes: [{ along: 1609 }], offset: 25 }];
		ctl._prefs.hidden = [];
		ctl._renderMarkers();
		const marker = ctl._markers.get("water");
		marker.openPopup();
		const box = marker.getPopup().getElement();
		const button = box.querySelector(".dw-poi-add-btn");
		button.focus();
		const before = box.textContent;
		plan.unitsMetric = false;
		ctl._checkUnits();
		const after = box.textContent, focused = box.querySelector(".dw-poi-add-btn") === document.activeElement;
		ctl._group.remove();
		return { before, after, focused };
	});
	assert.match(distances.before, /1\.6 km.*25 m/);
	assert.match(distances.after, /1\.0 mi.*82 ft/);
	assert.ok(distances.focused, "the waypoint button keeps focus while units change");
	const prefs = await page.evaluate(() => {
		const storage = new Map();
		Object.defineProperty(window, "localStorage", { value: {
			getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v),
		} });
		const base = L.layerGroup().addTo(m);
		const layers = { A: L.layerGroup(), B: L.layerGroup() };
		const [groupA, groupB] = probe.DW_LAYER_GROUPS;
		const ctrl = L.control.layers({ Base: base, [groupA.names[0]]: L.layerGroup(),
			[groupB.names[0]]: L.layerGroup() }, layers, { collapsed: false }).addTo(m);
		const key = probe.CFG.OVERLAY_STATE_KEY;
		storage.set(key, '["A"]');
		probe.CustomTilesApp.prototype._restoreOverlays.call({ layers }, m, ctrl);
		const restored = m.hasLayer(layers.A);
		storage.delete(key);
		m.addLayer(layers.B);
		const stored = storage.get(key);
		const manager = new probe.LayerManagerUI(ctrl);
		window.manager = manager;
		manager.setup();
		let groups = JSON.stringify([groupA.header]);
		window.GM_getValue = () => groups;
		window.GM_setValue = (_, value) => { groups = value; };
		probe.CustomTilesApp.prototype._injectGroupHeaders(ctrl, manager);
		groups = "[]";
		ctrl.getContainer().querySelector(".dw-layer-group:not(.dw-layer-group--closed) .dw-layer-group-header").click();
		if (groups !== JSON.stringify([groupB.header])) throw new Error("Old collapsed groups restored after reset");
		manager.saveArchived(new Set(["Base"]));
		manager.applyArchived();
		const visible = manager._getLabelForName("Base").style.display !== "none";
		manager.openPanel();
		const input = ctrl.getContainer().querySelector(".dw-manager-row--active input");
		input.click();
		return { restored, stored, visible, checked: input.checked, locked: input.disabled, hidden: manager.getArchived().size };
	});
	assert.deepEqual(prefs, { restored: true, stored: '["B"]', visible: true, checked: true, locked: true, hidden: 0 });
	await page.waitForFunction(() => manager._ready);
	await page.evaluate(() => {
		manager.closePanel();
		// Another tab hides the active base. It stays visible only until we switch.
		manager.saveArchived(new Set(["Base"]));
		manager.openPanel();
		manager.closePanel();
	});
	const baseLabel = page.locator(".leaflet-control-layers-base label").filter({ hasText: /^\s*Base\s*$/ });
	assert.ok(await baseLabel.isVisible());
	const group = page.locator(".leaflet-control-layers-base .dw-layer-group").first();
	await group.locator(".dw-layer-group-header").click();
	await group.locator("label").first().click();
	assert.equal(await baseLabel.count(), 1);
	assert.ok(await baseLabel.isHidden(), "switching maps reapplies the saved preference");
	assert.deepEqual(errors, []);
	console.log("QLD, Wayback and Vexcel date bars, LiDAR bar, INTVL rank, pin, POI popup units, focus, preferences and hit targets passed");
} finally { await browser.close(); }
