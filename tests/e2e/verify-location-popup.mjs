// Offline: a real Leaflet location popup and delayed ArcGIS replies.
// LEAFLET_DIR=/path/to/leaflet/dist node tests/e2e/verify-location-popup.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const { outputFiles: [bundle] } = await build({
	stdin: {
		contents: `export { CustomTilesApp } from "./app/custom-tiles-app.js";
			export { CFG } from "./config.js";`,
		resolveDir: new URL("../../src/", import.meta.url).pathname,
	},
	bundle: true, globalName: "probe", write: false,
});
const browser = await chromium.launch();
try {
	for (const touch of [false, true]) {
		const page = await browser.newPage({ hasTouch: touch, viewport: { width: touch ? 375 : 1100, height: 700 } });
		const errors = [];
		page.on("pageerror", e => errors.push(e.message));
		await page.route("**/*", r => r.abort());
		await page.setContent("<div id=map style='height:650px'></div>");
		await page.addStyleTag({ path: join(process.env.LEAFLET_DIR, "leaflet.css") });
		await page.addScriptTag({ path: join(process.env.LEAFLET_DIR, "leaflet.js") });
		await page.addScriptTag({ content: bundle.text });
		const result = await page.evaluate(() => {
			const { CustomTilesApp, CFG } = probe;
			const map = L.map("map", { fadeAnimation: false }).setView([-27.45, 153.02], 16);
			const post = L.layerGroup().addTo(map), suburb = L.layerGroup().addTo(map);
			const app = Object.create(CustomTilesApp.prototype);
			app.layers = { [CFG.LAYER_POSTCODES]: post, [CFG.LAYER_SUBURBS]: suburb };
			app._hookSitePopup(map);
			const requests = [];
			const copied = [], opened = [];
			Object.defineProperty(navigator, "clipboard", { value: {
				writeText: async text => { copied.push(text); },
			} });
			window.open = url => opened.push(url);
			window.GM_xmlhttpRequest = req => { requests.push(req); return { abort() {} }; };
			const answer = (index, attributes) => requests[index].onload({
				status: 200, responseText: JSON.stringify({ results: [{ attributes }] }),
			});
			const pod = document.createElement("div");
			pod.className = "popup-on-location";
			pod.innerHTML = '<div id="waypoint-popup-title"></div>';
			const pop = L.popup({ autoPan: false }).setLatLng(map.getCenter()).setContent(pod);
			const open = title => {
				pod.firstChild.textContent = title;
				pop.openOn(map);
			};
			const details = () => [...pod.querySelectorAll(".dw-popup-ident b")].map(b => b.textContent);
			open("-27.45, 153.02");
			answer(0, { POA_CODE_2021: "4006" });
			answer(1, { SAL_NAME_2021: "Brisbane" });
			const both = details();
			post.remove();
			const afterRemoval = details();
			pop.remove();
			post.addTo(map);
			open("-27.46, 153.03");
			pod.firstChild.click();
			pod.querySelector(".dw-sv-btn").click();
			post.remove();
			post.addTo(map);
			answer(2, { POA_CODE_2021: "4000" });
			const late = details();
			pop.remove();
			open("-27.45, 153.02");
			answer(3, { SAL_NAME_2021: "Previous" });
			answer(4, { POA_CODE_2021: "4006" });
			const reopened = details();
			pop.remove();
			open("-27,45, 153,02");
			pod.firstChild.click();
			answer(5, { SAL_NAME_2021: "Previous" });
			const invalid = details();
			const links = pod.querySelectorAll(".dw-sv-btn").length;
			return { both, afterRemoval, late, reopened, invalid, links, copied, opened, requests: requests.length };
		});
		console.log(touch ? "Touch" : "Desktop", result);
		assert.deepEqual(errors, []);
		assert.deepEqual(result, {
			both: ["Postcode 4006", "Brisbane"], afterRemoval: ["Brisbane"], late: [],
			reopened: ["Postcode 4006"], invalid: [], links: 0, requests: 6,
			copied: ["-27.460000,153.030000"], opened: ["https://www.google.com/maps?q=-27.460000,153.030000"],
		});
		await page.close();
	}
} finally {
	await browser.close();
}
