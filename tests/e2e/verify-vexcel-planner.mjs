#!/usr/bin/env node
// Offline desktop regression for Vexcel obliques on an animated Leaflet map:
// ground heights for the route, zoom lifecycle, panning and photo coverage.
// Everything from Vexcel is synthetic; no site, sign-in or network is used.
//
//   LEAFLET_DIR=<folder with leaflet.js and leaflet.css> node tests/e2e/verify-vexcel-planner.mjs [screenshot folder]
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const leaflet = process.env.LEAFLET_DIR;
const shots = process.argv[2];
if (!leaflet || !existsSync(join(leaflet, "leaflet.js"))) {
	console.error("Set LEAFLET_DIR to a folder with leaflet.js and leaflet.css");
	process.exit(2);
}
const { outputFiles: [bundle] } = await esbuild.build({
	stdin: {
		contents: `import { CustomTilesApp } from "./src/app/custom-tiles-app.js";
			import { createVexcelControl, VexcelLayerProvider } from "./src/providers/vexcel.js";
			window.vexcel = { CustomTilesApp, createVexcelControl, VexcelLayerProvider };`,
		resolveDir: root,
	},
	bundle: true, format: "iife", write: false,
});

const failures = [];
async function check(name, run) {
	try {
		const detail = await run();
		console.log(`PASS ${name}${detail ? ` (${detail})` : ""}`);
	} catch (error) {
		failures.push(name);
		console.log(`FAIL ${name}: ${error.message.split("\n")[0]}`);
	}
}

// Runs in the page. `dem` is "ground" when the service accepts bare-earth
// heights and "refused" when it answers HTTP 400 to the field.
function fixture(dem) {
	const b64 = (value) => btoa(JSON.stringify(value)).replace(/=+$/, "");
	const values = new Map([["dw_vexcel_token",
		`${b64({ alg: "none" })}.${b64({ exp: 4102444800 })}.fixture`]]);
	window.GM_getValue = (key, fallback) => values.has(key) ? values.get(key) : fallback;
	window.GM_setValue = (key, value) => values.set(key, value);
	const W = 10560, H = 14144, BIG = 24000, PX = 0.08;
	const LNG = 153, LAT = -26.6, MX = 1 / (111320 * Math.cos(26.6 * Math.PI / 180)), MY = 1 / 110540;
	const size = (name) => /south/.test(name) ? [BIG, BIG] : [W, H];
	// Perspective camera over flat ground: coarser towards the top of the photo.
	const toWorld = ([px, py], [w, h] = [W, H]) => {
		const down = py / h - 0.5, k = 1 / (1 + 0.25 * down);
		return [LNG + (px - w / 2) * PX * k * MX, LAT - down * h * PX * k * MY];
	};
	const toPixel = ([lng, lat], [w, h] = [W, H]) => {
		const v = (LAT - lat) / MY / (h * PX), down = v / (1 - 0.25 * v), k = 1 / (1 + 0.25 * down);
		return [w / 2 + (lng - LNG) / MX / (PX * k), (down + 0.5) * h];
	};
	// Woods east of the centre line: crowns 0 to 25 m high with gaps between.
	const canopy = ([lng]) => lng < LNG ? 0 : 25 * Math.abs(Math.sin((lng - LNG) / MX * 1.7));
	const fx = window.fx = { toWorld, toPixel, transforms: [], tiles: new Set(), delay: 120 };
	const paint = (fill, label) => {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 256;
		const c = canvas.getContext("2d");
		c.fillStyle = fill;
		c.fillRect(0, 0, 256, 256);
		c.strokeStyle = "#9fd0ae";
		c.strokeRect(0.5, 0.5, 255, 255);
		c.fillStyle = "#fff";
		c.font = "bold 36px sans-serif";
		c.fillText(label, 16, 140);
		return new Promise((done) => canvas.toBlob((blob) => done(blob.arrayBuffer()), "image/png"));
	};
	const photo = (dir) => {
		const [w, h] = size(dir), ring = [[0, 0], [w, 0], [w, h], [0, h], [0, 0]].map((p) => toWorld(p, [w, h]));
		return {
			geometry: { type: "Polygon", coordinates: [ring] },
			properties: {
				"product-type": dir, collection: "au-fixture-2025", "image-name": `${dir}_rgb`,
				"source-layer": "urban", "capture-date": "2025-01-01",
				"raster-size-width": w, "raster-size-height": h,
			},
		};
	};
	window.GM_xmlhttpRequest = (options) => {
		const url = new URL(options.url), ask = (name) => url.searchParams.get(name);
		let live = true;
		const reply = (status, body) => ({ status, responseText: JSON.stringify(body) });
		const answer = async () => {
			if (url.pathname.endsWith("/configuration/init")) return reply(200, { session: "fixture" });
			if (url.pathname === "/v2/ortho/collections") {
				return reply(200, { features: [{ properties: { collection: "au-fixture-2025" } }] });
			}
			if (url.pathname === "/v2/ortho/tile") return { status: 200, response: await paint("#ff00ff", "") };
			if (url.pathname === "/v2/oriented/tile") {
				const key = ["downsample", "tile-x", "tile-y"].map(ask).join("/");
				fx.tiles.add(key);
				return { status: 200, response: await paint("#20603a", key) };
			}
			if (url.pathname === "/v2/oriented/query") {
				const dir = JSON.parse(options.data)["product-type"];
				return reply(200, { features: (dir ? [dir] :
					["oblique-north", "oblique-east", "oblique-south", "oblique-west"]).map(photo) });
			}
			const body = JSON.parse(options.data), dims = size(body["image-name"]);
			const ground = /^(vexcel|public|flat)-dtm/.test(body["dem-priority"] || "");
			fx.transforms.push({ operation: body.operation, ground, count: body.wkt.split(",").length });
			await new Promise((done) => setTimeout(done, fx.delay));
			if (body["dem-priority"] && dem === "refused") return reply(400, { error: "unknown field" });
			const points = body.wkt.match(/\((.*)\)/)[1].split(",").map((pair) => pair.split(" ").map(Number));
			return reply(200, { points: points.map((point) => {
				if (body.operation !== "world-2-pixel") return toWorld(point, dims);
				const [x, y] = toPixel(point, dims);
				return [x, y - (ground ? 0 : canopy(point) * 9)];
			}).map(([x, y]) => ({ x, y })) });
		};
		answer().then((result) => setTimeout(() => { if (live) options.onload(result); }, 25));
		return { abort() { live = false; } };
	};

	const map = window.map = L.map("map", { wheelDebounceTime: 20 }).setView([LAT, LNG], 17);
	map.getContainer().style.background = "#808080";
	new window.vexcel.CustomTilesApp()._injectStyles();
	window.base = new window.vexcel.VexcelLayerProvider().create();
	// A route with real hairpins: 60 m legs turning back on themselves.
	const bends = fx.bends = [[2300, 9300], [3100, 8500], [2400, 8100], [3300, 7500],
		[5280, 7072], [6300, 6900], [6900, 6100], [6500, 5800], [7900, 5200]];
	const route = fx.route = L.polyline(bends.map((p) => toWorld(p)).map(([lng, lat]) => [lat, lng]),
		{ className: "route-polyline", color: "#9400D3", weight: 4 }).addTo(map);
	window.leafletPlan = { lines: [[{ polyline: route }]], waypoints: [] };

	const svg = () => document.querySelector(".dw-vex-route:not(.dw-vex-route-transition)");
	fx.photoPoint = ([x, y]) => {
		const p = new DOMPoint(x, y).matrixTransform(svg().getScreenCTM());
		return [p.x, p.y];
	};
	fx.photoPixel = ([x, y]) => {
		const p = new DOMPoint(x, y).matrixTransform(svg().getScreenCTM().inverse());
		return [p.x, p.y];
	};
	fx.line = () => [...document.querySelectorAll(".dw-vex-route .dw-vex-route-visual")]
		.map((path) => path.getAttribute("d").match(/-?[\d.]+(?:e-?\d+)?/g).map(Number))
		.map((n) => n.reduce((all, v, i) => (i % 2 ? all.at(-1).push(v) : all.push([v]), all), []));
	const shown = (node) => {
		const style = getComputedStyle(node);
		return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0;
	};
	// Records every animation frame: what is visible and where a photo spot is.
	fx.record = (spot) => {
		const seen = [], line = document.querySelector(".dw-vex-route-visual");
		let id;
		const step = () => {
			const warp = document.querySelector(".dw-vex-warp"), path = document.querySelector(".dw-vex-route-visual");
			seen.push({
				photo: !!warp && shown(warp), flat: shown(base.getContainer()),
				line: !!path && shown(path), sameLine: path === line, at: fx.photoPoint(spot),
			});
			id = requestAnimationFrame(step);
		};
		step();
		return () => { cancelAnimationFrame(id); return seen; };
	};
}

const browser = await chromium.launch();
try {
	if (shots) await mkdir(shots, { recursive: true });
	const open = async (dem) => {
		const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
		page.warnings = [];
		page.on("console", (message) => { if (message.type() === "warning") page.warnings.push(message.text()); });
		page.on("pageerror", (error) => { failures.push("page error"); console.log(`FAIL page error: ${error.message}`); });
		await page.route("**/*", (route) => route.request().url() === "https://fixture.invalid/"
			? route.fulfill({ contentType: "text/html",
				body: "<!doctype html><style>html,body,#map{height:100%;margin:0}</style><div id=map></div>" })
			: route.abort());
		await page.goto("https://fixture.invalid/");
		await page.addStyleTag({ path: join(leaflet, "leaflet.css") });
		await page.addScriptTag({ path: join(leaflet, "leaflet.js") });
		await page.addScriptTag({ content: bundle.text });
		await page.evaluate(fixture, dem);
		await page.evaluate(() => base.addTo(map));
		await page.waitForTimeout(1000);
		return page;
	};
	const settle = async (page) => {
		await page.waitForTimeout(1600);
		await page.waitForFunction(() => document.querySelector(".dw-vex-route--exact") &&
			[...document.querySelectorAll(".dw-vex-warp-tile")].every((tile) =>
				tile.classList.contains("dw-vex-warp-tile-loaded")), undefined, { timeout: 15_000 });
	};
	const look = async (page, dir) => {
		await page.evaluate((d) => document.querySelector(`[data-dir="oblique-${d}"]`).click(), dir);
		await page.waitForSelector(".dw-vex-warp-tile-loaded");
		await settle(page);
	};
	const shot = (page, name) => shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : null;
	// Share of the real composited screen showing bare map background or flat imagery.
	const screen = async (page) => {
		const png = (await page.screenshot()).toString("base64");
		return page.evaluate(async (data) => {
			const image = new Image();
			image.src = `data:image/png;base64,${data}`;
			await image.decode();
			const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
			const c = canvas.getContext("2d");
			c.drawImage(image, 0, 0);
			const { data: p } = c.getImageData(0, 0, image.width, image.height);
			let grey = 0, flat = 0;
			for (let i = 0; i < p.length; i += 4) {
				if (p[i] === 128 && p[i + 1] === 128 && p[i + 2] === 128) grey++;
				if (p[i] > 240 && p[i + 1] < 20 && p[i + 2] > 240) flat++;
			}
			return { grey: grey / (p.length / 4), flat: flat / (p.length / 4) };
		}, png);
	};
	// Furthest any drawn vertex strays from the true route, and any true corner from the line.
	const routeError = (page) => page.evaluate(() => {
		const gap = ([x, y], [ax, ay], [bx, by]) => {
			const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
				((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
			return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
		};
		const near = (point, lines) => Math.min(...lines.flatMap((line) =>
			line.slice(1).map((end, i) => gap(point, line[i], end))));
		const truth = [];
		for (let i = 1; i < fx.bends.length; i++) {
			const a = fx.toWorld(fx.bends[i - 1]), b = fx.toWorld(fx.bends[i]);
			for (let n = 0; n <= 50; n++) truth.push(fx.toPixel([0, 1].map((axis) => a[axis] + (b[axis] - a[axis]) * n / 50)));
		}
		const drawn = fx.line();
		return {
			stray: Math.max(...drawn.flat().map((p) => near(p, [truth]))),
			corner: Math.max(...fx.bends.map((p) => near(p, drawn))),
		};
	});

	const page = await open("ground");
	await look(page, "north");
	await page.evaluate(() => map.setZoom(18));
	await settle(page);
	await shot(page, "1-route");
	await check("the route follows the ground through trees and keeps its real bends", async () => {
		const { stray, corner } = await routeError(page);
		const detail = `strays ${stray.toFixed(1)} photo px, corners within ${corner.toFixed(1)} px`;
		assert(stray < 3 && corner < 3, detail);
		return detail;
	});

	await check("the route is drawn at full width at every zoom", async () => {
		const widths = [];
		for (const zoom of [18, 17, 18]) {
			await page.evaluate((z) => map.setZoom(z), zoom);
			await settle(page);
			widths.push(await page.evaluate(() => {
				const path = document.querySelector(".dw-vex-route-visual");
				return parseFloat(getComputedStyle(path).strokeWidth) * path.getScreenCTM().a;
			}));
		}
		const purple = await page.evaluate(() => fx.photoPoint([4300, 7275]));
		assert(widths.every((width) => Math.abs(width - 8) < 0.1), widths.join(", "));
		const png = (await page.screenshot({ clip: { x: purple[0] - 1, y: purple[1] - 20, width: 1, height: 40 } })).toString("base64");
		const rows = await page.evaluate(async (data) => {
			const image = new Image();
			image.src = `data:image/png;base64,${data}`;
			await image.decode();
			const c = Object.assign(document.createElement("canvas"), { width: 1, height: 40 }).getContext("2d");
			c.drawImage(image, 0, 0);
			const p = c.getImageData(0, 0, 1, 40).data;
			return Array.from({ length: 40 }, (_, i) => p[i * 4 + 2] > 150 && p[i * 4 + 1] < 60).filter(Boolean).length;
		}, png);
		assert(rows >= 6 && rows <= 11, `${rows} px of line on screen`);
		return `${rows} px on screen`;
	});

	await check("zooming in with the wheel never shows the flat map or drops the photo or line", async () => {
		const at = [1000, 300];
		const spot = await page.evaluate((p) => fx.photoPixel(p), at);
		await page.evaluate((s) => { fx.transforms = []; fx.stop = fx.record(s); }, spot);
		await page.mouse.move(...at);
		await page.mouse.wheel(0, -120);
		await page.waitForTimeout(140);
		await shot(page, "2-mid-zoom");
		await settle(page);
		const { seen, zoom, routes } = await page.evaluate(() => ({ seen: fx.stop(), zoom: map.getZoom(),
			routes: fx.transforms.filter((t) => t.operation === "world-2-pixel").length }));
		const lost = (key) => seen.filter((frame) => !frame[key]).length;
		const drift = Math.max(...seen.map((f) => Math.hypot(f.at[0] - at[0], f.at[1] - at[1])));
		const detail = `${seen.length} frames: flat shown ${seen.length - lost("flat")}, photo hidden ${lost("photo")}, ` +
			`line hidden ${lost("line")}, line rebuilt ${lost("sameLine")}; ${routes} route requests; pointer drift ${drift.toFixed(0)}px`;
		assert(zoom > 18, `zoom ${zoom}`);
		assert(seen.length > 10 && lost("flat") === seen.length && !lost("photo") && !lost("line") &&
			!lost("sameLine") && routes === 0 && drift < 4, detail);
		return detail;
	});

	await check("a drag with inertia never jumps back and keeps the line", async () => {
		await page.evaluate(() => { fx.transforms = []; fx.stop = fx.record([5280, 7072]); });
		await page.evaluate(async () => {
			// In-page events keep the release quick enough for Leaflet's inertia.
			const send = (type, i) => (i ? document.body : map.getPane("mapPane")).dispatchEvent(new MouseEvent(type, {
				bubbles: true, cancelable: true, button: 0, clientX: 800 - i * 30, clientY: 600 - i * 12 }));
			send("mousedown", 0);
			for (let i = 1; i <= 6; i++) {
				send("mousemove", i);
				await new Promise((done) => setTimeout(done, 12));
			}
			send("mouseup", 6);
		});
		await settle(page);
		const { seen, routes } = await page.evaluate(() => ({ seen: fx.stop(),
			routes: fx.transforms.filter((t) => t.operation === "world-2-pixel").length }));
		const xs = seen.map((f) => f.at[0]);
		const travelled = xs[0] - xs.at(-1);
		const back = Math.max(...xs.map((x, i) => x - Math.min(...xs.slice(0, i + 1))));
		const detail = `travelled ${travelled.toFixed(0)}px, back ${back.toFixed(0)}px, ${routes} route requests, ` +
			`line rebuilt ${seen.filter((f) => !f.sameLine).length}`;
		assert(travelled > 185 && back < 4 && routes === 0 && seen.every((f) => f.sameLine && f.line && !f.flat), detail);
		return detail;
	});

	await check("the map centre is the ground under the middle of the photo", async () => {
		const metres = await page.evaluate(() => {
			const [lng, lat] = fx.toWorld(fx.photoPixel([700, 450])), c = map.getCenter();
			return Math.hypot((c.lng - lng) * 99500, (c.lat - lat) * 110540);
		});
		assert(metres < 0.5, `${metres.toFixed(2)} m out`);
		return `${metres.toFixed(2)} m`;
	});

	await check("an edited route keeps the old line until the new one is ready", async () => {
		const result = await page.evaluate(async () => {
			fx.stop = fx.record([5280, 7072]);
			const points = fx.route.getLatLngs();
			fx.bends = fx.bends.slice(0, -1);
			fx.route.setLatLngs(points.slice(0, -1));
			await new Promise((done) => setTimeout(done, 1500));
			return { gaps: fx.stop().filter((f) => !f.line).length, vertices: fx.line().length };
		});
		assert.equal(result.gaps, 0);
		const { stray, corner } = await routeError(page);
		assert(stray < 3 && corner < 3, `strays ${stray.toFixed(1)}, corners ${corner.toFixed(1)}`);
	});

	await check("zooming out near a photo edge leaves no grey and says how to go wider", async () => {
		// Walk towards the right-hand edge of the photo, then zoom right out.
		for (let i = 0; i < 9; i++) {
			await page.mouse.move(1200, 450);
			await page.mouse.down();
			await page.mouse.move(500, 450, { steps: 4 });
			await page.waitForTimeout(80);
			await page.mouse.up();
			await page.waitForTimeout(350);
		}
		await settle(page);
		await page.mouse.move(700, 450);
		for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 240); await page.waitForTimeout(450); }
		await settle(page);
		await shot(page, "3-zoomed-out");
		const { grey, flat } = await screen(page);
		const state = await page.evaluate(() => ({ zoom: map.getZoom(), min: map.getMinZoom(),
			message: document.querySelector(".dw-vex-basemsg").textContent }));
		const detail = `zoom ${state.zoom}, grey ${(grey * 100).toFixed(1)}%, flat ${(flat * 100).toFixed(1)}%`;
		assert(grey < 0.005 && flat < 0.005, detail);
		assert.match(state.message, /2D/);
		return detail;
	});

	await check("2D returns to the vertical map and frees the zoom", async () => {
		await page.evaluate(() => document.querySelector(".dw-vex-flat").click());
		await page.waitForTimeout(900);
		const { flat } = await screen(page);
		await page.evaluate(() => map.setZoom(map.getZoom() - 2));
		await page.waitForTimeout(900);
		const state = await page.evaluate(() => ({ zoom: map.getZoom(), min: map.options.minZoom,
			native: getComputedStyle(fx.route._path).opacity }));
		assert(flat > 0.8, `flat share ${flat.toFixed(2)}`);
		assert.deepEqual(state, { zoom: 15, min: undefined, native: "1" });
	});

	await check("a very large photo still fills a large screen", async () => {
		await page.evaluate(() => map.setView([-26.6, 153], 17, { animate: false }));
		await page.setViewportSize({ width: 2200, height: 2200 });
		await page.waitForTimeout(700);
		await look(page, "south");
		const { grey } = await screen(page);
		assert(grey < 0.005, `grey ${(grey * 100).toFixed(1)}%`);
	});
	await page.close();

	await check("long routes reuse exact points after an edit and on returning to a photo", async () => {
		const bench = await open("ground");
		try {
			await bench.evaluate(() => {
				fx.delay = 100;
				fx.longRoute = Array.from({ length: 16 }, (_, i) =>
					fx.toWorld([i % 2 ? 8500 : 2000, 5000 + 240 * i]).reverse());
				fx.route.setLatLngs(fx.longRoute);
			});
			const measure = async (action, watchProgress = false) => {
				await bench.evaluate(() => { fx.transforms.length = 0; });
				const start = Date.now();
				await bench.evaluate(action);
				if (watchProgress) {
					await bench.waitForFunction(() => /Projecting route… \d+%/.test(
						document.querySelector(".dw-vex-basemsg").textContent) &&
						document.querySelector(".dw-vex-route-visual[data-partial]"), null, { timeout: 5000 });
				}
				await bench.waitForFunction(() => document.querySelector(".dw-vex-route--exact .dw-vex-route-visual") &&
					document.querySelector(".dw-vex-route-visual") !== fx.previous);
				return bench.evaluate((elapsed) => {
					fx.previous = document.querySelector(".dw-vex-route-visual");
					const batches = fx.transforms.filter(t => t.operation === "world-2-pixel" && t.count > 1);
					return { elapsed, batches: batches.length, points: batches.reduce((n, t) => n + t.count, 0) };
				}, Date.now() - start);
			};
			const cold = await measure(() => document.querySelector('[data-dir="oblique-north"]').click(), true);
			const edit = await measure(() => {
				fx.longRoute[0] = fx.toWorld([2020, 5000]).reverse();
				fx.route.setLatLngs(fx.longRoute);
			});
			const editedLine = await bench.evaluate(() => fx.line());
			const other = await measure(() => document.querySelector('[data-dir="oblique-east"]').click());
			const back = await measure(() => document.querySelector('[data-dir="oblique-north"]').click());
			const detail = JSON.stringify({ cold, edit, other, back });
			assert(cold.batches > 10 && edit.points > 0 && edit.points < cold.points / 4 &&
				other.batches > 10 && back.batches === 0, detail);
			assert.deepEqual(await bench.evaluate(() => fx.line()), editedLine);
			return detail;
		} finally { await bench.close(); }
	});

	const refused = await open("refused");
	await look(refused, "north");
	await check("if ground heights are refused the route still draws, with one warning", async () => {
		const state = await refused.evaluate(() => ({ lines: fx.line().length,
			refused: fx.transforms.filter((t) => t.ground).length, total: fx.transforms.length }));
		const warned = refused.warnings.filter((text) => /ground heights/.test(text)).length;
		assert(state.lines > 0 && state.refused <= 4 && state.total > state.refused && warned === 1,
			JSON.stringify({ ...state, warned }));
		return `${state.refused} refused of ${state.total} requests`;
	});
	await shot(refused, "4-surface-heights");
} finally {
	await browser.close();
}
console.log(failures.length ? `${failures.length} check(s) failed` : "All Vexcel planner checks passed");
process.exit(failures.length ? 1 : 0);
