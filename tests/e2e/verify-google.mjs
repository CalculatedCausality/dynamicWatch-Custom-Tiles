// Offline Firefox check of the Google Maps userscript against a small copy of
// Google's page: its canvas, Layers panel and right-click menu (24 Dec 2026).
//   FIREFOX_PATH=... node tests/e2e/verify-google.mjs
import { firefox } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { DW_LAYER_GROUPS, DW_OVERLAY_GROUPS, CFG } from "../../src/config.js";

const script = readFileSync(new URL("../../google-maps-custom-tiles.user.js", import.meta.url), "utf8");
const tile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGPo33YIiBggFAA4Bggdef6P3gAAAABJRU5ErkJggg==", "base64");
const option = (role, intent, text, on) => `<li class="li1"><button role="${role}" class="btn ${on ? "sel" : ""}" aria-checked="${on}"
	jsaction="layerswitcher.intent.${intent}"><div class="pic"></div><label class="txt">${text}</label></button></li>`;
const panel = `<div id="gpanel" style="position:absolute;left:20px;top:124px;width:268px;height:480px;overflow:auto;background:#fff;z-index:2">
	<div class="sec"><h2 class="hd">Map type</h2><ul class="ul1">${option("radio", "map", "Default", true)}${option("radio", "satellite", "Satellite", false)}</ul></div>
	<div class="sec"><ul class="ul1"><li><button role="checkbox" aria-checked="true" jsaction="layerswitcher.intent.labels"><label class="lab">Labels</label></button></li></ul></div></div>`;
const html = `<!doctype html><style>body{margin:0}#scene{position:absolute;inset:0;overflow:hidden}.pic{width:48px;height:48px}.sel .pic{outline:2px solid teal}</style>
	<div id="scene" role="application"><canvas style="position:absolute;width:100%;height:100%"></canvas></div><div id="slot">${panel}</div>
	<button id="zoom" jsaction="zoom.onZoomInClick" style="position:absolute;right:9px;bottom:90px;z-index:3">+</button>
	<button id="mini" jsaction="minimap.main; mouseover:minimap.main" style="position:absolute;left:20px;bottom:20px;width:71px;height:71px;z-index:3"></button>
	<div id="ctx" role="menu" hidden style="position:absolute;left:600px;top:200px;background:#fff;z-index:4"><div role="menuitemradio" jsaction="x" class="mi"><div>-27.460100, 153.030200</div></div>
	<div role="menuitemradio" jsaction="x" data-index="1" class="mi"><div>Share this location</div></div></div>`;

const browser = await firefox.launch({ executablePath: process.env.FIREFOX_PATH });
try {
	mkdirSync("test-results", { recursive: true });
	const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, hasTouch: true, serviceWorkers: "block" });
	const tiles = [];
	await context.route("**/*", route => {
		const request = route.request();
		if (request.isNavigationRequest() && request.url().includes("google.com")) return route.fulfill({ contentType: "text/html", body: html });
		if (request.resourceType() === "image") { tiles.push(request.url()); return route.fulfill({ contentType: "image/png", body: tile, headers: { "access-control-allow-origin": "*" } }); }
		return route.abort();
	});
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", e => errors.push(e.message));
	page.setDefaultTimeout(8000);
	const load = async () => {
		await page.evaluate(() => {
			window.calls = [];
			const kept = JSON.parse(sessionStorage.gm || "{}");
			window.GM_getValue = (k, d) => k in kept ? kept[k] : d;
			window.GM_setValue = (k, v) => { kept[k] = v; sessionStorage.gm = JSON.stringify(kept); };
			window.GM_info = { script: { version: "test" } };
			window.unsafeWindow = window;
			window.GM_xmlhttpRequest = o => { calls.push(o.url); queueMicrotask(() => o.onerror?.({})); return { abort() {} }; };
			document.addEventListener("keydown", e => { if (e.key === "Escape") document.getElementById("ctx").hidden = true; });
		});
		await page.addScriptTag({ content: script });
	};
	await page.goto("https://www.google.com/maps/@-27.47,153.02,16z");
	// Closed panel: nothing is built or asked for.
	await page.evaluate(() => { document.getElementById("gpanel").style.display = "none"; });
	await load();
	await page.waitForTimeout(500);
	assert.deepEqual([await page.evaluate(() => calls.length), tiles.length], [0, 0], "no requests before use");
	await page.evaluate(() => { document.getElementById("gpanel").style.display = ""; });

	// Every dynamic.watch layer is in Google's own panel.
	const entry = name => page.locator(`[data-dw-layer="${name}"]`);
	await entry(CFG.LAYER_TOPO).waitFor();
	const listed = await page.locator("[data-dw-layer]").evaluateAll(all => all.map(e => e.dataset.dwLayer));
	const wanted = [...DW_LAYER_GROUPS, ...DW_OVERLAY_GROUPS].flatMap(g => g.names).filter(n => n !== CFG.LAYER_GOOGLE);
	assert.deepEqual([...listed].sort(), [...wanted].sort());
	assert.equal(await page.locator("#gpanel .dw-g-types button.btn").count(), DW_LAYER_GROUPS.flatMap(g => g.names).length - 1);

	const checked = name => entry(name).evaluate(e => e.checked ?? e.getAttribute("aria-checked") === "true");
	const images = page.locator(".dw-google .leaflet-pane img");
	await entry(CFG.LAYER_TOPO).click();
	await entry(CFG.LAYER_CADASTRE).check();
	await page.waitForFunction(() => document.querySelectorAll(".dw-google .leaflet-tile-loaded").length > 8);
	assert.ok(await checked(CFG.LAYER_TOPO));
	assert.ok((await entry(CFG.LAYER_TOPO).getAttribute("class")).includes("sel"));
	await page.locator("#gpanel").evaluate(e => { e.scrollTop = 0; });
	await page.screenshot({ path: "test-results/google-panel.png" });

	// The centre of the view falls on the right spot of the right tile.
	const centre = () => page.evaluate(() => {
		for (const img of document.querySelectorAll(".dw-google .leaflet-tile-pane img")) {
			const r = img.getBoundingClientRect(), m = /tile\/(\d+)\/(\d+)\/(\d+)/.exec(img.src);
			if (!m || r.left > 600 || r.right <= 600 || r.top > 380 || r.bottom <= 380) continue;
			const [z, y, x] = m.slice(1).map(Number), n = 2 ** z;
			return { lng: (x + (600 - r.left) / r.width) / n * 360 - 180,
				lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (380 - r.top) / r.height) / n))) * 180 / Math.PI };
		}
	});
	const at = async (lat, lng) => {
		const c = await centre();
		assert.ok(c && Math.abs(c.lat - lat) < 2e-5 && Math.abs(c.lng - lng) < 2e-5, JSON.stringify(c));
	};
	await at(-27.47, 153.02);

	// A drag carries the layers with it from where Google starts counting, then
	// hides them until the address says where the map ended up.
	const layerMap = page.locator(".dw-google");
	await page.mouse.move(800, 300);
	await page.mouse.down();
	await page.mouse.move(790, 306);
	await page.mouse.move(700, 360);
	assert.equal(await layerMap.evaluate(e => e.style.transform), "translate(-90px, 54px)");
	await page.mouse.up();
	assert.ok(await images.first().isHidden());
	await page.evaluate(() => history.replaceState({}, "", "/maps/@-27.46,153.03,16.5z"));
	await images.first().waitFor();
	assert.equal(await layerMap.evaluate(e => e.style.transform), "");
	await at(-27.46, 153.03);
	await page.locator("#zoom").click();
	assert.ok(await images.first().isHidden());
	await images.first().waitFor(); // same address: the map never moved
	await page.evaluate(() => history.pushState({}, "", "/maps/@-27.46,153.03,3a,75y,90t"));
	await images.first().waitFor({ state: "hidden" });
	await page.waitForTimeout(400);
	assert.ok(await images.first().isHidden(), "hidden in Street View");
	await page.evaluate(() => history.back());
	await images.first().waitFor();

	// Bare map still belongs to Google.
	assert.ok(await page.evaluate(() => !document.elementFromPoint(700, 400).closest(".dw-google")));

	// Layers that listen for presses on the map element still hear them, and can
	// stop Google acting on one.
	assert.deepEqual(await page.evaluate(() => {
		const map = document.querySelector(".dw-google"), canvas = document.querySelector("#scene canvas"), heard = [];
		const hold = e => { heard.push(e.type); e.preventDefault(); e.stopImmediatePropagation(); };
		const google = () => heard.push("google");
		canvas.addEventListener("contextmenu", google);
		const press = () => canvas.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 700, clientY: 400 }));
		map.addEventListener("contextmenu", hold, true);
		const allowed = press();
		map.removeEventListener("contextmenu", hold, true);
		press();
		return [allowed, ...heard];
	}), [false, "contextmenu", "google"]);

	// Google redraws its panel; ours returns with the same choices.
	await page.evaluate(() => { const s = document.getElementById("slot"), old = s.firstElementChild; const fresh = old.cloneNode(true); fresh.querySelectorAll(".dw-g-types,.dw-g-overlays").forEach(e => e.remove()); old.replaceWith(fresh); });
	await entry(CFG.LAYER_TOPO).waitFor();
	assert.ok(await checked(CFG.LAYER_TOPO) && await checked(CFG.LAYER_CADASTRE));

	// Right-click details.
	await page.evaluate(() => { document.getElementById("ctx").hidden = false; });
	await page.locator(".dw-g-details").click();
	assert.ok(await page.locator("#ctx").isHidden());
	assert.match(await page.locator(".dw-google .popup-on-location").innerText(), /-27\.460100, 153\.030200/);
	await page.locator(".dw-google .leaflet-popup-close-button").click();

	// Manage layers hides entries; choices and hidden entries survive a reload.
	await page.getByRole("button", { name: "Manage layers" }).click();
	await entry(CFG.LAYER_APPLE).uncheck();
	await page.getByRole("button", { name: "Done" }).click();
	assert.equal(await entry(CFG.LAYER_APPLE).count(), 0);
	await page.reload();
	await load();
	await entry(CFG.LAYER_TOPO).waitFor();
	await images.first().waitFor();
	assert.ok(await checked(CFG.LAYER_TOPO) && await checked(CFG.LAYER_CADASTRE));
	assert.equal(await entry(CFG.LAYER_APPLE).count(), 0);

	// "More" only exists under a hovering mouse. A tap must get there anyway,
	// without the switch to Satellite that Google gives a tap.
	await page.evaluate(() => {
		window.opened = window.flipped = 0;
		const mini = document.getElementById("mini");
		mini.addEventListener("click", () => flipped++);
		mini.addEventListener("mouseover", () => setTimeout(() => {
			const more = document.createElement("button");
			more.setAttribute("jsaction", "layerswitcher.quick.more");
			more.onclick = () => { opened++; more.remove(); };
			document.body.append(more);
		}, 150), { once: true });
	});
	await page.locator("#mini").tap();
	await page.waitForFunction(() => opened === 1);
	assert.equal(await page.evaluate(() => flipped), 0);
	await page.locator("#mini").click();
	assert.equal(await page.evaluate(() => flipped), 1, "a mouse click is still Google's");

	// Zoomed out past a layer's range: the page and its zoom stay as they are.
	await page.evaluate(() => { window.samePage = true; history.replaceState({}, "", "/maps/@-27.46,153.03,8z"); });
	await page.waitForTimeout(500);
	await page.locator("#gpanel details").evaluateAll(all => all.forEach(d => { d.open = true; }));
	await entry(CFG.LAYER_EASEMENTS).check();
	await entry(CFG.LAYER_CADASTRE).uncheck();
	await page.locator('[jsaction*="intent.satellite"]').click();
	await page.waitForTimeout(500);
	assert.ok(await page.evaluate(() => window.samePage && location.pathname.endsWith("8z")), "no reload");
	await entry(CFG.LAYER_EASEMENTS).uncheck();
	await entry(CFG.LAYER_CADASTRE).check();
	await entry(CFG.LAYER_TOPO).click();

	// Google replaces the scene but keeps its panel: one copy, same choices.
	await page.evaluate(() => { const old = document.getElementById("scene"), fresh = old.cloneNode(true); fresh.querySelector(".dw-google").remove(); old.replaceWith(fresh); });
	await page.waitForTimeout(600);
	assert.equal(await page.locator(".dw-g-types").count(), 1);
	assert.equal(await page.locator(".dw-g-overlays").count(), 1);
	assert.ok(await checked(CFG.LAYER_TOPO) && await checked(CFG.LAYER_CADASTRE), "choices survive a new scene");

	// Google's own types take over from ours; Clear layers removes the rest.
	await page.locator('[jsaction*="intent.satellite"]').click();
	assert.ok(!await checked(CFG.LAYER_TOPO) && await checked(CFG.LAYER_CADASTRE));
	await page.getByRole("button", { name: "Clear layers" }).click();
	assert.equal(await images.count(), 0);
	assert.equal(await page.evaluate(() => localStorage.getItem("dw_google_base")), "");

	await page.evaluate(() => history.pushState({}, "", "/search?q=x"));
	await layerMap.waitFor({ state: "detached" });
	assert.deepEqual(errors, []);
	console.log(`Firefox: ${listed.length} layers in Google's panel; alignment, drag, zoom, Street View, presses, redraw, zoomed-out layers, new scene, details, manage, reload, tap to open and clear passed.`);
} finally {
	await browser.close();
}
