// Opens Google Maps with the built userscript in an already running Chromium
// (CDP_URL), and keeps serving its requests until the tab closes. Live site.
//   CDP_URL=http://127.0.0.1:9223 node tests/e2e/open-google.mjs [maps address]
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { hostUserscript } from "./lib/userscript-host.mjs";

const script = readFileSync(new URL("../../google-maps-custom-tiles.user.js", import.meta.url), "utf8");
const address = process.argv[2] || "https://www.google.com/maps/@-27.4698,153.0251,16z";
if (!/^https:\/\/www\.google\.com(\.au)?\/maps/.test(address)) throw new Error("Not a Google Maps address");

const browser = await chromium.connectOverCDP(process.env.CDP_URL || "http://127.0.0.1:9223");
const page = await browser.contexts()[0].newPage();
page.on("close", () => process.exit(0));
page.on("pageerror", e => console.log("page error:", e.message.split("\n")[0]));
await page.goto(address, { waitUntil: "domcontentloaded" });
const host = await hostUserscript(page, script);

// The Waze layer reads a token minted by Waze's own hidden frame. A manager
// would run the script there too; here, ask the frame directly.
setInterval(async () => {
	const frame = page.frames().find(f => f.url().startsWith("https://embed.waze.com/"));
	const token = await frame?.evaluate(() => new Promise(resolve => {
		const g = window.grecaptcha?.enterprise;
		if (!g) return resolve(null);
		g.ready(() => g.execute("6Lf4WdUqAAAAAEUYUvzyLYIkO3PoFAqi8ZHGiDLW", { action: "api" }).then(resolve, () => resolve(null)));
	})).catch(() => null);
	if (token) host.set("dw_waze_token_shared", JSON.stringify({ token, ts: Date.now() }));
}, 5000);

await page.bringToFront();
console.log("ready");
