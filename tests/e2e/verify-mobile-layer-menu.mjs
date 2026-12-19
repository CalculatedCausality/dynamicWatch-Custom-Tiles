// Opt-in, read-only planner check. DW_STATE may point to saved Playwright state.
import { chromium, devices } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const browser = await chromium.launch();
try {
	const page = await browser.newPage({
		...devices["Pixel 5"], viewport: { width: 412, height: 775 }, deviceScaleFactor: 1,
		storageState: process.env.DW_STATE, serviceWorkers: "block",
	});
	await page.routeWebSocket("**/*", socket => socket.close());
	await page.route("**/*", async route => {
		const request = route.request();
		if (request.method() !== "GET" || !(request.url() === "https://dynamic.watch/plan" ||
			["script", "stylesheet", "font"].includes(request.resourceType()))) return route.abort();
		try {
			await route.fulfill({ response: await route.fetch({ maxRedirects: 0 }) });
		} catch { await route.abort(); }
	});
	await page.addInitScript({ content: `${read("lib/bootstrap.js")}\n${read("../../dynamicwatch-custom-tiles.user.js")}` });
	await page.goto("https://dynamic.watch/plan", { waitUntil: "domcontentloaded" });
	await page.addStyleTag({ content: "#help-modal,.modal-backdrop { display:none!important }" });
	const menu = page.locator(".dw-layer-menu");
	const toggle = menu.locator(".leaflet-control-layers-toggle");
	const list = menu.locator(".leaflet-control-layers-list");
	const close = menu.locator("a.close-x");
	const shot = name => page.screenshot({ path: `test-results/menu-${name}.png` });
	await toggle.tap();
	const title = menu.locator(".title-bar");
	const initialTitle = await title.textContent();
	await shot("open");
	const start = await close.boundingBox();
	assert.ok(start.width >= 44 && start.height >= 44);

	// A real swipe must scroll the list, not drag the map or pick a layer.
	const session = await page.context().newCDPSession(page);
	const box = await list.boundingBox();
	const swipe = (type, y) => session.send("Input.dispatchTouchEvent", {
		type, touchPoints: y == null ? [] : [{ x: box.x + 90, y: box.y + y }],
	});
	await swipe("touchStart", box.height - 20);
	for (let y = box.height - 50; y > 60; y -= 30) await swipe("touchMove", y);
	await swipe("touchEnd");
	await page.waitForFunction(() => document.querySelector(".dw-layer-menu .leaflet-control-layers-list").scrollTop > 50);
	assert.deepEqual(await close.boundingBox(), start);

	for (const [width, height] of [[412, 775], [775, 360], [320, 568], [390, 700]]) {
		await page.setViewportSize({ width, height });
		await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
		await shot(width);
		const last = await list.locator("label:visible").last().boundingBox();
		const button = await close.boundingBox();
		const toolbar = await page.locator(".leaflet-planner-controls").boundingBox();
		const panel = await menu.boundingBox();
		assert.ok(panel.y + panel.height <= toolbar.y && panel.x + panel.width <= width);
		assert.ok(button.y >= 0 && button.y + button.height <= last.y);
		assert.ok(last.y + last.height <= panel.y + panel.height);
		console.log(width, height, "last layer visible, close target", button.width, button.height);
	}
	// Hit near the corner, outside the original tiny icon.
	await close.tap({ position: { x: 6, y: 7 } });
	await toggle.waitFor({ state: "visible" });
	await toggle.tap();
	await menu.locator(".dw-manage-link").tap();
	await menu.locator(".dw-manager-panel").waitFor();
	const manager = await page.evaluate(() => {
		const panel = document.querySelector(".dw-manager-panel");
		const list = panel.closest(".leaflet-control-layers-list");
		const rows = [...panel.querySelectorAll(".dw-manager-row")];
		const listBox = list.getBoundingClientRect(), first = rows[0].getBoundingClientRect();
		const centre = (r) => r.top + r.height / 2;
		return {
			role: panel.getAttribute("role"), label: panel.getAttribute("aria-label"),
			hint: panel.querySelector(".dw-manager-hint").textContent,
			badge: panel.querySelector(".dw-badge")?.textContent,
			scrollTop: Math.round(list.scrollTop),
			background: getComputedStyle(list).backgroundImage,
			overflowX: getComputedStyle(list).overflowX,
			aligned: rows.every((r) => {
				const row = r.getBoundingClientRect(), box = r.querySelector("input").getBoundingClientRect(), name = r.querySelector(".dw-manager-name").getBoundingClientRect();
				return getComputedStyle(r).display === "flex" && getComputedStyle(r).alignItems === "center" &&
					Math.abs(centre(box) - centre(row)) <= 0.5 && Math.abs(centre(name) - centre(row)) <= 0.5;
			}),
			minRow: Math.min(...rows.map((r) => r.getBoundingClientRect().height)),
			minCheckbox: Math.min(...rows.map((r) => r.querySelector("input").getBoundingClientRect().height)),
			back: panel.querySelector(".dw-back-link").getBoundingClientRect().height,
			firstVisible: first.top >= listBox.top && first.bottom <= listBox.bottom,
		};
	});
	assert.equal(manager.role, "region");
	assert.equal(manager.label, "Manage layers");
	assert.match(manager.hint, /Map Type/);
	assert.equal(manager.badge, "Active");
	assert.ok(await page.evaluate(() => {
		const panel = document.querySelector(".dw-manager-panel");
		return panel?.contains(document.activeElement) && !document.activeElement.disabled;
	}), "focus moves into Manage Layers");
	assert.equal(manager.scrollTop, 0, "manager opens at the top");
	assert.equal(manager.background, "none", "no bottom shadow strip");
	assert.equal(manager.overflowX, "hidden");
	assert.ok(manager.aligned, "checkboxes and names share the row centre line");
	assert.ok(manager.minRow >= 28 && manager.minCheckbox >= 16 && manager.back >= 30, "comfortable touch targets");
	assert.ok(manager.firstVisible, "first layer visible when manager opens");
	await close.press("Enter");
	await toggle.waitFor({ state: "visible" });
	assert.ok(await toggle.evaluate(node => document.activeElement === node));
	assert.equal(await title.textContent(), initialTitle);
	console.log("Swipe, tap to close, reopen and keyboard close from Manage Layers passed");

	// Two stacked bars reach below the top of the menu on narrow screens.
	await page.evaluate(() => {
		const ctrl = window._dwLayerCtrl;
		for (const name of ["Esri Wayback", "QLD LiDAR"]) {
			ctrl._layers.find(entry => entry.name === name).layer.addTo(ctrl._map);
		}
	});
	await page.locator(".dw-map-bars > :nth-child(2)").waitFor();
	await toggle.tap();
	assert.equal(await title.textContent(), initialTitle);
	assert.ok(await menu.locator(".dw-manage-link").isVisible());
	await shot("bars");
	await close.tap();
	await toggle.waitFor({ state: "visible" });
	console.log("Close reachable with historical imagery and LiDAR bars");
} finally {
	await browser.close();
}
