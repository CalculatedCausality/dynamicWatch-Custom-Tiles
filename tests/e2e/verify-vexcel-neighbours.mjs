#!/usr/bin/env node
// Offline regression for panning a Vexcel oblique across the edges of its
// photograph. A strip of synthetic photos of the same direction and date
// overlaps along the flight line; the pan must run on into the next photo
// without the picture jumping, with the route and ground lined up through each
// join, back again, and against an edge with no further photo.
// Everything from Vexcel is synthetic; no site, sign-in or network is used.
//
//   LEAFLET_DIR=<folder with leaflet.js and leaflet.css> node tests/e2e/verify-vexcel-neighbours.mjs [screenshot folder]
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

// Runs in the page.
function fixture() {
	const b64 = (value) => btoa(JSON.stringify(value)).replace(/=+$/, "");
	const values = new Map([["dw_vexcel_token",
		`${b64({ alg: "none" })}.${b64({ exp: 4102444800 })}.fixture`]]);
	window.GM_getValue = (key, fallback) => values.has(key) ? values.get(key) : fallback;
	window.GM_setValue = (key, value) => values.set(key, value);
	const W = 10560, H = 14144, PX = 0.08;
	const LNG = 153, LAT = -26.6, MX = 1 / (111320 * Math.cos(26.6 * Math.PI / 180)), MY = 1 / 110540;
	// Photos along an east-west flight line, 60% of a photo apart, each with a
	// slightly different tilt and a small north-south offset, so the mapping
	// between neighbours is a true perspective one, not a shift.
	const frames = new Map();
	const colours = { "-1": "#1d5d6b", 0: "#20603a", 1: "#3a3f8f", 2: "#7a4a22" };
	for (const dir of ["oblique-north", "oblique-east"]) {
		for (const k of [-1, 0, 1, 2]) {
			const name = `${dir}_k${k}_rgb`;
			frames.set(name, {
				name, dir, k, w: W, h: H, colour: colours[k],
				lng: LNG + k * 0.6 * W * PX * MX, lat: LAT + k * 30 * MY, tilt: 0.25 + 0.04 * k,
			});
		}
	}
	const toWorld = ([px, py], f) => {
		const down = py / f.h - 0.5, s = 1 / (1 + f.tilt * down);
		return [f.lng + (px - f.w / 2) * PX * s * MX, f.lat - down * f.h * PX * s * MY];
	};
	const toPixel = ([lng, lat], f) => {
		const v = (f.lat - lat) / MY / (f.h * PX), down = v / (1 - f.tilt * v), s = 1 / (1 + f.tilt * down);
		return [f.w / 2 + (lng - f.lng) / MX / (PX * s), (down + 0.5) * f.h];
	};
	const inside = (p, f) => p[0] >= 0 && p[1] >= 0 && p[0] <= f.w && p[1] <= f.h;
	const fx = window.fx = {
		frames, toWorld, toPixel, transforms: [], tiles: [], queries: [], queryDelay: 0, delay: 60,
	};
	// One encoded tile per photo: encoding on every request would stall the
	// page's frames and hide what the layer itself does.
	const painted = new Map();
	const paint = (fill, label) => {
		if (painted.has(fill)) return painted.get(fill).then((buffer) => buffer.slice(0));
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 256;
		const c = canvas.getContext("2d");
		c.fillStyle = fill;
		c.fillRect(0, 0, 256, 256);
		c.strokeStyle = "#ddd";
		c.strokeRect(0.5, 0.5, 255, 255);
		c.fillStyle = "#fff";
		c.font = "bold 28px sans-serif";
		c.fillText(label, 12, 140);
		const encoded = new Promise((done) => canvas.toBlob((blob) => done(blob.arrayBuffer()), "image/png"));
		painted.set(fill, encoded);
		return encoded.then((buffer) => buffer.slice(0));
	};
	const feature = (f) => {
		const ring = [[0, 0], [f.w, 0], [f.w, f.h], [0, f.h], [0, 0]].map((p) => toWorld(p, f));
		return {
			geometry: { type: "Polygon", coordinates: [ring] },
			properties: {
				"product-type": f.dir, collection: "au-fixture-2025", "image-name": f.name,
				"source-layer": "urban", "capture-date": "2025-01-01",
				"raster-size-width": f.w, "raster-size-height": f.h,
			},
		};
	};
	// The photo of a direction whose centre is nearest a ground point it shows.
	const best = (dir, point) => [...frames.values()]
		.filter((f) => f.dir === dir && inside(toPixel(point, f), f))
		.map((f) => ({ f, d: Math.hypot(point[0] - f.lng, point[1] - f.lat) }))
		.sort((a, b) => a.d - b.d)[0]?.f;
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
				const name = ask("image-name"), f = frames.get(name);
				fx.tiles.push({ name, at: performance.now(), key: ["downsample", "tile-x", "tile-y"].map(ask).join("/") });
				return { status: 200, response: await paint(f.colour, `k${f.k}`) };
			}
			if (url.pathname === "/v2/oriented/query") {
				const body = JSON.parse(options.data);
				const point = body.wkt.match(/\((.*)\)/)[1].split(" ").map(Number);
				const dir = body["product-type"];
				fx.queries.push({ dir: dir || "", point, at: performance.now() });
				if (fx.queryDelay) await new Promise((done) => setTimeout(done, fx.queryDelay));
				const found = (dir ? [dir] : ["oblique-north", "oblique-east"]).map((d) => best(d, point)).filter(Boolean);
				return reply(200, { features: found.map(feature) });
			}
			const body = JSON.parse(options.data), f = frames.get(body["image-name"]);
			fx.transforms.push({ operation: body.operation, name: f.name, count: body.wkt.split(",").length });
			await new Promise((done) => setTimeout(done, fx.delay));
			const points = body.wkt.match(/\((.*)\)/)[1].split(",").map((pair) => pair.trim().split(" ").map(Number));
			return reply(200, { points: points.map((point) => body.operation === "world-2-pixel"
				? toPixel(point, f) : toWorld(point, f)).map(([x, y]) => ({ x, y })) });
		};
		answer().then((result) => setTimeout(() => { if (live) options.onload(result); }, 20));
		return { abort() { live = false; } };
	};

	const map = window.map = L.map("map", { wheelDebounceTime: 20 }).setView([LAT, LNG], 17);
	map.getContainer().style.background = "#808080";
	new window.vexcel.CustomTilesApp()._injectStyles();
	window.base = new window.vexcel.VexcelLayerProvider().create();
	// An east-west route through all four photos, with bends.
	const f0 = frames.get("oblique-north_k0_rgb");
	fx.bends = [[-7000, 7300], [-2000, 6600], [2600, 7500], [7000, 6700], [11500, 7400],
		[16000, 6800], [20500, 7300], [25000, 6900]].map((p) => toWorld(p, f0));
	fx.route = L.polyline(fx.bends.map(([lng, lat]) => [lat, lng]),
		{ className: "route-polyline", color: "#9400D3", weight: 4 }).addTo(map);
	window.leafletPlan = { lines: [[{ polyline: fx.route }]], waypoints: [] };

	fx.layer = () => window.vexcel.createVexcelControl()._warpLayer;
	fx.neighbours = () => fx.layer() && fx.layer().getNeighbours ? fx.layer().getNeighbours() : [];
	fx.current = () => fx.layer() && fx.layer().getFrame() && fx.layer().getFrame().name;
	// Screen position of a photo pixel, through the photo's drawn transform.
	fx.matrix = (name) => {
		const container = document.querySelector(".dw-vex-warp:not(.dw-vex-frame-transition)");
		if (!container) return null;
		let m = new DOMMatrix(getComputedStyle(container).transform);
		if (name !== fx.current()) {
			const node = container.querySelector(`.dw-vex-neighbour[data-image-name="${name}"]`);
			if (!node) return null;
			m = m.multiply(new DOMMatrix(getComputedStyle(node).transform));
		}
		return m;
	};
	const toScreen = (m, p) => {
		const pane = L.DomUtil.getPosition(map.getPane("mapPane")), rect = map.getContainer().getBoundingClientRect();
		const q = m.transformPoint(new DOMPoint(p[0], p[1], 0, 1));
		return [rect.left + pane.x + q.x / q.w, rect.top + pane.y + q.y / q.w];
	};
	fx.screenVia = (name, ground) => {
		const m = fx.matrix(name);
		return m ? toScreen(m, toPixel(ground, frames.get(name))) : null;
	};
	fx.screen = (ground) => fx.screenVia(fx.current(), ground);
	// The ground drawn at a screen point, by whichever photo is on top there.
	fx.groundAt = ([x, y]) => {
		const pane = L.DomUtil.getPosition(map.getPane("mapPane")), rect = map.getContainer().getBoundingClientRect();
		const names = [fx.current(), ...[...document.querySelectorAll(".dw-vex-neighbour")].map((n) => n.dataset.imageName)];
		for (const name of names) {
			const m = fx.matrix(name);
			if (!m) continue;
			const q = m.inverse().transformPoint(new DOMPoint(x - rect.left - pane.x, y - rect.top - pane.y, 0, 1));
			const p = [q.x / q.w, q.y / q.w], f = frames.get(name);
			if (inside(p, f)) return { name, ground: toWorld(p, f) };
		}
		return null;
	};
	fx.pathPoints = (path) => (path.getAttribute("d").match(/-?[\d.]+(?:e-?\d+)?/g) || []).map(Number)
		.reduce((all, v, i) => (i % 2 ? all.at(-1).push(v) : all.push([v]), all), []);
	// Largest distance from a drawn route vertex (photo pixels) to the true route.
	fx.stray = (svg, name) => {
		const f = frames.get(name), truth = [];
		for (let i = 1; i < fx.bends.length; i++) {
			for (let n = 0; n <= 200; n++) {
				truth.push(toPixel([0, 1].map((axis) => fx.bends[i - 1][axis] +
					(fx.bends[i][axis] - fx.bends[i - 1][axis]) * n / 200), f));
			}
		}
		const gap = ([x, y], [ax, ay], [bx, by]) => {
			const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
				((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
			return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
		};
		const points = [...svg.querySelectorAll(".dw-vex-route-visual")].flatMap(fx.pathPoints);
		let worst = 0;
		for (const p of points) {
			let near = Infinity;
			for (let i = 1; i < truth.length; i++) near = Math.min(near, gap(p, truth[i - 1], truth[i]));
			worst = Math.max(worst, near);
		}
		return { points: points.length, worst };
	};
	// Each animation frame: the current photo, whether a wholesale swap is
	// showing, and where the watched ground points are on screen.
	fx.record = (grounds) => {
		const seen = [];
		let id;
		const step = () => {
			seen.push({
				t: performance.now(), name: fx.current(),
				swap: !!document.querySelector(".dw-vex-frame-transition"),
				flat: getComputedStyle(base.getContainer()).opacity !== "0" &&
					!base.getContainer().classList.contains("dw-vex-flat-suppressed"),
				at: grounds.map((g) => fx.screen(g)),
			});
			id = requestAnimationFrame(step);
		};
		step();
		return () => { cancelAnimationFrame(id); return seen; };
	};
}

const browser = await chromium.launch();
async function openPage(contextOptions = {}) {
	const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, ...contextOptions });
	const page = await context.newPage();
	page.on("pageerror", (error) => { failures.push("page error"); console.log(`FAIL page error: ${error.message}`); });
	await page.route("**/*", (route) => route.request().url() === "https://fixture.invalid/"
		? route.fulfill({ contentType: "text/html",
			body: "<!doctype html><style>html,body,#map{height:100%;margin:0}</style><div id=map></div>" })
		: route.abort());
	await page.goto("https://fixture.invalid/");
	await page.addStyleTag({ path: join(leaflet, "leaflet.css") });
	await page.addScriptTag({ path: join(leaflet, "leaflet.js") });
	await page.addScriptTag({ content: bundle.text });
	await page.evaluate(fixture);
	await page.evaluate(() => base.addTo(map));
	await page.waitForTimeout(1000);
	return page;
}
async function settleOn(page) {
	await page.waitForTimeout(900);
	await page.waitForFunction(() => {
		const layer = fx.layer();
		return layer && document.querySelector(".dw-vex-route--exact") && !layer._relax &&
			!layer._isMoving() && !layer._gesture &&
			fx.neighbours().every((n) => n.state !== "fitting") &&
			[...document.querySelectorAll(".dw-vex-warp-tile")].every((tile) =>
				tile.classList.contains("dw-vex-warp-tile-loaded"));
	}, undefined, { timeout: 15_000 });
	await page.waitForTimeout(300);
}
try {
	if (shots) await mkdir(shots, { recursive: true });
	const page = await openPage();

	const shot = (name) => shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : null;
	const settle = () => settleOn(page);
	// Share of the composited screen showing bare map background or flat
	// imagery. Headless Chromium draws no frames while nothing changes, so a
	// capture after a still pause can show layer tiles not yet rasterised;
	// captures repeat until two agree. Tiles really missing from the page
	// stay grey in every capture (as the unsized-wrapper culling fault did).
	const capture = async () => {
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
	const screen = async () => {
		let last = await capture();
		for (let i = 0; i < 4; i++) {
			await page.waitForTimeout(150);
			const next = await capture();
			const same = Math.abs(next.grey - last.grey) < 0.001 && Math.abs(next.flat - last.flat) < 0.001;
			last = next;
			if (same) break;
		}
		return last;
	};
	// One drag of the photo by dx screen pixels. Ground points under a 3x3 grid
	// of the screen are watched from just before the release until settled.
	const drag = async (dx, label) => {
		// Start off the route: pressing on the line itself does not pan.
		await page.mouse.move(700 - dx / 2, 160);
		await page.mouse.down();
		await page.mouse.move(700 + dx / 2, 160, { steps: 8 });
		// Pausing before the release means no inertia; adjacent tiles load
		// while the pointer is still down.
		await page.waitForTimeout(900);
		const held = await screen();
		if (label) await shot(`${label}-held`);
		const grounds = await page.evaluate(() => {
			const out = [];
			for (const x of [250, 700, 1150]) for (const y of [200, 450, 700]) {
				const hit = fx.groundAt([x, y]);
				if (hit) out.push(hit.ground);
			}
			fx.watched = out;
			fx.stop = fx.record(out);
			return out.length;
		});
		await page.mouse.up();
		await settle();
		if (label) await shot(`${label}-settled`);
		const seen = await page.evaluate(() => fx.stop());
		return { held, grounds, seen };
	};
	// How the watched ground points moved after the release: in the frame
	// where the photo changed (should be nothing), their fastest speed while
	// the new photo eases into its own view (timed, because the software
	// renderer drops frames while tiles decode), and how far they went.
	const motion = (seen) => {
		const step = (a, b) => Math.max(0, ...a.at.map((p, i) => p && b.at[i] ? Math.hypot(p[0] - b.at[i][0], p[1] - b.at[i][1]) : 0));
		let atChange = 0, speed = 0, total = 0;
		for (let i = 1; i < seen.length; i++) {
			const d = step(seen[i - 1], seen[i]);
			if (seen[i].name !== seen[i - 1].name) atChange = Math.max(atChange, d);
			else speed = Math.max(speed, d / Math.max(16, seen[i].t - seen[i - 1].t));
		}
		if (seen.length > 1) total = step(seen[0], seen.at(-1));
		return { atChange, speed, total, names: [...new Set(seen.map((s) => s.name))],
			swaps: seen.filter((s) => s.swap).length, flat: seen.filter((s) => s.flat).length, frames: seen.length };
	};
	// The ease back to the new photo's own perspective moves points away
	// from the centre by tens of pixels over half a second; a snap would be
	// one frame of it. Samples lag the drawing by a frame, so the measured
	// peak is up to twice the ease's own.
	const smooth = (m) => m.swaps === 0 && m.flat === 0 && m.atChange < 1 && m.speed < 0.35 && m.total < 60;
	const describe = (name, held, m) => `${name.replace(/^oblique-\w+_/, "")}: held grey ` +
		`${(held.grey * 100).toFixed(2)}%, change ${m.atChange.toFixed(2)}px, ` +
		`settle ${m.total.toFixed(1)}px at most ${m.speed.toFixed(3)}px/ms`;

	await page.evaluate(() => document.querySelector('[data-dir="oblique-north"]').click());
	await page.waitForSelector(".dw-vex-warp-tile-loaded");
	await settle();
	await page.evaluate(() => map.setZoom(18));
	await settle();
	const start = await page.evaluate(() => fx.current());
	assert.equal(start, "oblique-north_k0_rgb");

	await check("panning east runs on into the next photo with no jump, swap or grey", async () => {
		const results = [];
		// Three full drags and a shorter one, which leaves the join on screen.
		for (const dx of [-700, -700, -700, -500]) {
			const result = await drag(dx, `east-${results.length + 1}`);
			result.after = await page.evaluate(() => fx.current());
			results.push(result);
		}
		const moves = results.map((r) => motion(r.seen));
		const detail = results.map((r, i) => describe(r.after, r.held, moves[i])).join("; ");
		assert.deepEqual(results.map((r) => r.after), ["oblique-north_k0_rgb", "oblique-north_k1_rgb",
			"oblique-north_k1_rgb", "oblique-north_k1_rgb"], detail);
		assert(results.every((r) => r.held.grey < 0.005 && r.held.flat < 0.005) && moves.every(smooth), detail);
		return detail;
	});

	await check("ground is continuous across the join between two photos", async () => {
		// Put the join in the middle of the screen without changing photo.
		const result = await page.evaluate(() => {
			const layer = fx.layer(), neighbours = fx.neighbours().filter((n) => n.state === "ready");
			const out = [];
			for (const n of neighbours) {
				const f = fx.frames.get(n.name);
				for (let i = 0; i <= 40; i++) {
					for (let j = 0; j <= 40; j++) {
						const ground = fx.toWorld([f.w * i / 40, f.h * j / 40], f);
						const a = fx.screen(ground), b = fx.screenVia(n.name, ground);
						if (!a || !b || a[0] < 0 || a[1] < 0 || a[0] > 1400 || a[1] > 900) continue;
						out.push(Math.hypot(a[0] - b[0], a[1] - b[1]));
					}
				}
			}
			return { neighbours: neighbours.map((n) => `${n.name}:${n.fitError.toFixed(3)}`), seams: out };
		});
		const worst = Math.max(...result.seams);
		const detail = `${result.seams.length} shared on-screen points, worst ${worst.toFixed(3)} screen px; fits ${result.neighbours.join(", ")}`;
		assert(result.seams.length >= 20 && worst < 0.75, detail);
		return detail;
	});

	await check("the route lines up in the photo and in the photo beyond the edge", async () => {
		const state = await page.evaluate(() => {
			const main = fx.stray(document.querySelector(".dw-vex-route:not(.dw-vex-route-transition)"), fx.current());
			const beyond = [...document.querySelectorAll(".dw-vex-route-neighbour")]
				.map((svg) => ({ name: svg.dataset.imageName, ...fx.stray(svg, svg.dataset.imageName) }));
			// Where the neighbour's line is drawn on screen against where the
			// current photo puts the same ground.
			let screenGap = 0, checked = 0;
			for (const svg of document.querySelectorAll(".dw-vex-route-neighbour")) {
				const name = svg.dataset.imageName, f = fx.frames.get(name);
				const m = new DOMMatrix(getComputedStyle(svg).transform);
				const pane = L.DomUtil.getPosition(map.getPane("mapPane")), rect = map.getContainer().getBoundingClientRect();
				for (const path of svg.querySelectorAll(".dw-vex-route-visual")) {
					for (const p of fx.pathPoints(path).filter((_, i) => i % 7 === 0)) {
						const q = m.transformPoint(new DOMPoint(p[0], p[1], 0, 1));
						const drawn = [rect.left + pane.x + q.x / q.w, rect.top + pane.y + q.y / q.w];
						const truth = fx.screen(fx.toWorld(p, f));
						if (drawn[0] < 0 || drawn[0] > 1400 || drawn[1] < 0 || drawn[1] > 900) continue;
						screenGap = Math.max(screenGap, Math.hypot(drawn[0] - truth[0], drawn[1] - truth[1]));
						checked++;
					}
				}
			}
			return { main, beyond, screenGap, checked };
		});
		const detail = `current ${state.main.points} vertices within ${state.main.worst.toFixed(2)} px; ` +
			state.beyond.map((b) => `${b.name.replace("oblique-north_", "")} ${b.points} within ${b.worst.toFixed(2)} px`).join(", ") +
			`; ${state.checked} on-screen neighbour vertices within ${state.screenGap.toFixed(2)} screen px`;
		assert(state.main.points > 10 && state.main.worst < 3, detail);
		assert(state.beyond.some((b) => b.points > 10) && state.beyond.every((b) => b.worst < 3), detail);
		assert(state.checked > 0 && state.screenGap < 1.5, detail);
		return detail;
	});

	await check("a route edit redraws in the photo and beyond its edge", async () => {
		const state = await page.evaluate(async () => {
			const f = fx.frames.get(fx.current());
			fx.bends.splice(4, 0, fx.toWorld([f.w * 0.92, f.h * 0.42], f));
			fx.route.setLatLngs(fx.bends.map(([lng, lat]) => [lat, lng]));
			await new Promise((done) => setTimeout(done, 2500));
			return {
				main: fx.stray(document.querySelector(".dw-vex-route:not(.dw-vex-route-transition)"), fx.current()),
				beyond: [...document.querySelectorAll(".dw-vex-route-neighbour")]
					.map((svg) => fx.stray(svg, svg.dataset.imageName)),
			};
		});
		const detail = `current within ${state.main.worst.toFixed(2)} px; beyond within ` +
			state.beyond.map((b) => b.worst.toFixed(2)).join(", ") + " px";
		assert(state.main.worst < 3 && state.beyond.some((b) => b.points > 10) &&
			state.beyond.every((b) => b.worst < 3), detail);
		return detail;
	});

	await check("a click on the photo beyond the edge lands on that ground", async () => {
		const target = await page.evaluate(() => {
			const current = fx.frames.get(fx.current());
			for (const node of document.querySelectorAll(".dw-vex-neighbour")) {
				const f = fx.frames.get(node.dataset.imageName);
				for (let i = 1; i < 20; i++) {
					for (let j = 1; j < 20; j++) {
						const ground = fx.toWorld([f.w * i / 20, f.h * j / 20], f);
						const p = fx.toPixel(ground, current);
						if (p[0] > 0 && p[0] < current.w && p[1] > 0 && p[1] < current.h) continue;
						const at = fx.screenVia(f.name, ground);
						if (at[0] > 100 && at[0] < 1300 && at[1] > 100 && at[1] < 800) return { at, ground };
					}
				}
			}
			return null;
		});
		assert(target, "no neighbour-only ground on screen");
		await page.evaluate(() => { fx.clicked = null; map.once("click", (e) => { fx.clicked = e.latlng; }); });
		await page.mouse.click(...target.at);
		await page.waitForFunction(() => fx.clicked, undefined, { timeout: 5000 });
		const metres = await page.evaluate((ground) => Math.hypot((fx.clicked.lng - ground[0]) * 99500,
			(fx.clicked.lat - ground[1]) * 110540), target.ground);
		assert(metres < 0.3, `${metres.toFixed(2)} m out`);
		return `${metres.toFixed(3)} m from the ground under the pointer`;
	});

	await check("the next join runs on as well", async () => {
		const result = await drag(-700, "east-5");
		const m = motion(result.seen), after = await page.evaluate(() => fx.current());
		const view = await page.evaluate(() => ({ zoom: map.getZoom(), min: map.getMinZoom(),
			message: document.querySelector(".dw-vex-basemsg").textContent }));
		const detail = describe(after, result.held, m) + `; zoom ${view.zoom}, can zoom out to ${view.min}` +
			(view.message ? `, message "${view.message}"` : "");
		assert(after === "oblique-north_k2_rgb" && result.held.grey < 0.005 && smooth(m), detail);
		assert(view.zoom === 18 && view.min <= 17 && !view.message, detail);
		return detail;
	});

	await check("an edge with no further photo slides back without grey, swaps or a query storm", async () => {
		const before = await page.evaluate(() => ({ queries: fx.queries.length, name: fx.current() }));
		const results = [];
		for (let i = 0; i < 4; i++) results.push(await drag(-700, i ? null : "edge"));
		await page.waitForTimeout(1200);
		await settle();
		const { grey, flat } = await screen();
		await shot("edge-final");
		const after = await page.evaluate(() => ({ queries: fx.queries.length, name: fx.current(),
			neighbours: fx.neighbours() }));
		const moves = results.map((r) => motion(r.seen));
		const queries = after.queries - before.queries;
		const detail = `stayed ${after.name.replace("oblique-north_", "")}, grey ${(grey * 100).toFixed(2)}%, ` +
			`${queries} photo queries, swaps ${moves.reduce((n, m) => n + m.swaps, 0)}`;
		assert(before.name === "oblique-north_k2_rgb" && after.name === before.name, detail);
		assert(grey < 0.005 && flat < 0.005 && moves.every((m) => m.swaps === 0) && queries <= 12, detail);
		return detail;
	});

	await check("panning back west crosses every join again and reuses route pixels", async () => {
		const before = await page.evaluate(() => ({ transforms: fx.transforms.length, tiles: fx.tiles.length }));
		const results = [];
		for (let i = 0; i < 9; i++) {
			const result = await drag(700, i === 4 ? "west" : null);
			result.after = await page.evaluate(() => fx.current());
			results.push(result);
			if (result.after === "oblique-north_k-1_rgb") break;
		}
		const after = await page.evaluate((b) => ({
			routeRequests: fx.transforms.slice(b.transforms).filter((t) => t.operation === "world-2-pixel" &&
				t.count > 1 && !/k-1/.test(t.name)),
			tiles: fx.tiles.length - b.tiles,
		}), before);
		const moves = results.map((r) => motion(r.seen));
		const names = [...new Set(results.map((r) => r.after))];
		const detail = `visited ${names.map((n) => n.replace("oblique-north_", "")).join(" > ")}; worst change ` +
			`${Math.max(...moves.map((m) => m.atChange)).toFixed(2)}px, fastest settle ` +
			`${Math.max(...moves.map((m) => m.speed)).toFixed(3)}px/ms, worst grey ` +
			`${(Math.max(...results.map((r) => r.held.grey)) * 100).toFixed(2)}%, ` +
			`${after.routeRequests.length} route batches for revisited photos, ${after.tiles} tiles; ` +
			results.map((r, i) => describe(r.after, r.held, moves[i])).join("; ");
		assert.deepEqual(names.filter((n) => n !== "oblique-north_k2_rgb"),
			["oblique-north_k1_rgb", "oblique-north_k0_rgb", "oblique-north_k-1_rgb"], detail);
		assert(moves.every(smooth), detail);
		assert(results.every((r) => r.held.grey < 0.005), detail);
		assert(after.routeRequests.length === 0, detail);
		return detail;
	});

	await check("photo and tile traffic stays bounded", async () => {
		const stats = await page.evaluate(() => {
			const byName = {};
			for (const tile of fx.tiles) byName[tile.name] = (byName[tile.name] || 0) + 1;
			return { queries: fx.queries.length, tiles: fx.tiles.length, byName,
				controls: fx.transforms.filter((t) => t.operation === "world-2-pixel" && t.count <= 16).length,
				dom: document.querySelectorAll(".dw-vex-warp-tile,.dw-vex-neighbour-tile").length,
				neighbours: document.querySelectorAll(".dw-vex-neighbour").length,
				// Chrome culls tiles of a wrapper without the photo's size from
				// paint when the map pane moves them into view.
				unsized: [...document.querySelectorAll(".dw-vex-photo,.dw-vex-neighbour")].filter((node) => {
					const f = fx.frames.get(node.dataset.imageName || fx.current());
					return node.style.width !== f.w + "px" || node.style.height !== f.h + "px";
				}).length,
				routeSvgs: document.querySelectorAll(".dw-vex-route-neighbour").length };
		});
		const detail = JSON.stringify(stats);
		assert(stats.neighbours <= 4 && stats.routeSvgs <= 4 && stats.dom <= 96 + 4 * 48 + 96, detail);
		assert.equal(stats.unsized, 0, detail);
		assert(stats.queries <= 60 && Object.values(stats.byName).every((n) => n <= 400), detail);
		return detail;
	});

	await check("changing direction mid-lookup drops the old neighbours and their requests", async () => {
		await page.evaluate(() => { fx.queryDelay = 700; });
		await page.mouse.move(350, 450);
		await page.mouse.down();
		await page.mouse.move(1050, 450, { steps: 8 });
		await page.waitForTimeout(150);
		await page.mouse.up();
		const switchedAt = await page.evaluate(() => {
			document.querySelector('[data-dir="oblique-east"]').click();
			return performance.now();
		});
		await page.waitForTimeout(2500);
		await settle();
		await page.evaluate(() => { fx.queryDelay = 0; });
		const state = await page.evaluate((at) => ({
			current: fx.current(),
			neighbours: [...document.querySelectorAll(".dw-vex-neighbour,.dw-vex-route-neighbour")].map((n) => n.dataset.imageName),
			stale: fx.tiles.filter((t) => t.at > at + 50 && /north/.test(t.name)).length,
		}), switchedAt);
		const detail = JSON.stringify(state);
		assert(/^oblique-east_/.test(state.current) && state.neighbours.every((n) => /^oblique-east_/.test(n)) &&
			state.stale === 0, detail);
		return detail;
	});
	await page.close();

	// Dragging a route point (a draggable planner marker) by mouse and by
	// touch, on a fresh touch-capable page: dropped on the photo beyond the
	// edge it lands on that photo's ground; dropped where no photo is (the
	// photo always covers the settled screen, so beyond the viewport, with the
	// pointer captured) it is refused and the point stays where it was.
	const touchPage = await openPage({ hasTouch: true });
	const cdp = await touchPage.context().newCDPSession(touchPage);
	await touchPage.evaluate(() => document.querySelector('[data-dir="oblique-north"]').click());
	await touchPage.waitForSelector(".dw-vex-warp-tile-loaded");
	await settleOn(touchPage);
	await touchPage.evaluate(() => map.setZoom(18));
	await settleOn(touchPage);
	// Pan east (off the route, mouse) until an adjacent photo shows on screen.
	const survey = () => touchPage.evaluate(() => {
		const out = { current: fx.current(), own: [], beyond: [] };
		for (let x = 100; x <= 1300; x += 25) {
			for (let y = 100; y <= 800; y += 25) {
				const hit = fx.groundAt([x, y]);
				if (hit) (hit.name === out.current ? out.own : out.beyond).push({ at: [x, y], ...hit });
			}
		}
		return out;
	});
	let spots = await survey();
	for (let i = 0; i < 8 && spots.beyond.length < 12; i++) {
		await touchPage.mouse.move(950, 160);
		await touchPage.mouse.down();
		await touchPage.mouse.move(450, 160, { steps: 8 });
		await touchPage.waitForTimeout(900);
		await touchPage.mouse.up();
		await settleOn(touchPage);
		spots = await survey();
	}
	const setup = await touchPage.evaluate(({ own, beyond }) => {
		// The point starts on the current photo, well clear of the join and
		// of the route line; the target is the middle of the adjacent area.
		const mid = (list) => {
			const cx = list.reduce((s, p) => s + p.at[0], 0) / list.length;
			const cy = list.reduce((s, p) => s + p.at[1], 0) / list.length;
			return list.slice().sort((a, b) => Math.hypot(a.at[0] - cx, a.at[1] - cy) -
				Math.hypot(b.at[0] - cx, b.at[1] - cy))[0];
		};
		const target = beyond.length ? mid(beyond) : null;
		const clear = own.filter((p) => !target || Math.hypot(p.at[0] - target.at[0], p.at[1] - target.at[1]) > 300)
			.filter((p) => !document.elementsFromPoint(...p.at)
				.some((n) => n.classList && n.classList.contains("dw-vex-route-hit")));
		const start = clear.length ? mid(clear) : null;
		// Somewhere beyond the viewport that no photo covers.
		let blank = null;
		for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
			for (let d = 500; d < 40000 && !blank; d += 100) {
				const at = [700 + dx * d, 450 + dy * d];
				if ((at[0] < 0 || at[0] > 1400 || at[1] < 0 || at[1] > 900) && !fx.groundAt(at)) blank = at;
			}
			if (blank) break;
		}
		if (!start || !target) return { start, target, blank };
		fx.pin = L.marker([start.ground[1], start.ground[0]], { draggable: true }).addTo(map);
		fx.pinEvents = [];
		for (const type of ["dragstart", "dragend"]) fx.pin.on(type, () => fx.pinEvents.push(type));
		window.leafletPlan.waypoints.push({ marker: fx.pin });
		fx.layer().refresh();
		return { start, target, blank };
	}, spots);
	const pinState = () => touchPage.evaluate(() => {
		const handle = document.querySelector(".dw-vex-route-handle--waypoint:not(.dw-vex-route-handle--stale)");
		const box = handle && handle.getBoundingClientRect();
		const c = map.getCenter();
		return {
			at: box ? [box.left + box.width / 2, box.top + box.height / 2] : null,
			classes: handle ? [...handle.classList].filter((n) => /--(dragging|outside)$/.test(n)) : [],
			latlng: [fx.pin.getLatLng().lng, fx.pin.getLatLng().lat],
			centre: [c.lng, c.lat], current: fx.current(), events: fx.pinEvents.slice(),
			transforms: fx.transforms.length,
		};
	});
	const resetPin = async () => {
		await touchPage.evaluate((ground) => {
			fx.pin.setLatLng([ground[1], ground[0]]);
			fx.pinEvents = [];
			fx.layer().refresh();
		}, setup.start.ground);
		await touchPage.waitForFunction(() =>
			document.querySelector(".dw-vex-route-handle--waypoint:not(.dw-vex-route-handle--stale)"),
		undefined, { timeout: 10_000 });
		await settleOn(touchPage);
	};
	// One handle drag along the given screen points, by mouse or touch. The
	// handle state is read while held over each point after the first.
	const dragPin = async (kind, path) => {
		const held = [];
		const [first, ...rest] = path;
		if (kind === "mouse") {
			await touchPage.mouse.move(...first);
			await touchPage.mouse.down();
		} else {
			await cdp.send("Input.dispatchTouchEvent", { type: "touchStart",
				touchPoints: [{ x: first[0], y: first[1], id: 7 }] });
		}
		let from = first;
		for (const to of rest) {
			for (let step = 1; step <= 12; step++) {
				const x = from[0] + (to[0] - from[0]) * step / 12, y = from[1] + (to[1] - from[1]) * step / 12;
				if (kind === "mouse") await touchPage.mouse.move(x, y);
				else await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 7 }] });
			}
			// Headless Chromium holds back the last touch move until the next
			// frame; a second sub-pixel move releases it.
			if (kind === "touch") {
				await cdp.send("Input.dispatchTouchEvent", { type: "touchMove",
					touchPoints: [{ x: to[0] + 0.25, y: to[1], id: 7 }] });
			}
			await touchPage.waitForTimeout(250);
			held.push(await pinState());
			from = to;
		}
		if (kind === "mouse") await touchPage.mouse.up();
		else await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		return held;
	};
	const near = (a, b, px) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) <= px;
	const metres = (a, b) => Math.hypot((a[0] - b[0]) * 99500, (a[1] - b[1]) * 110540);

	for (const kind of ["mouse", "touch"]) {
		await check(`a ${kind} drag of a route point onto the photo beyond the edge lands on that ground`, async () => {
			assert(setup.start && setup.target, `no on-screen spots: ${JSON.stringify(setup)}`);
			await resetPin();
			const before = await pinState();
			assert(near(before.at, setup.start.at, 3), `handle not at its point: ${JSON.stringify(before)}`);
			const [over] = await dragPin(kind, [before.at, setup.target.at]);
			await touchPage.waitForFunction(() => fx.pinEvents.includes("dragend"), undefined, { timeout: 5000 })
				.catch(() => {});
			await settleOn(touchPage);
			const after = await pinState();
			const asked = await touchPage.evaluate((from) => fx.transforms.slice(from)
				.filter((t) => t.operation === "pixel-2-world").map((t) => t.name), before.transforms);
			const off = metres(after.latlng, setup.target.ground);
			const detail = `${off.toFixed(3)} m from the ${setup.target.name.replace("oblique-north_", "")} ground ` +
				`under the pointer; held ${JSON.stringify(over.classes)} at ${over.at && over.at.map(Math.round)}; ` +
				`events ${after.events.join(",")}; projected through ${asked.join(",") || "nothing"}; ` +
				`centre moved ${metres(after.centre, before.centre).toFixed(2)} m`;
			assert(over.classes.includes("dw-vex-route-handle--dragging") &&
				!over.classes.includes("dw-vex-route-handle--outside") && near(over.at, setup.target.at, 3), detail);
			assert(off < 0.3 && after.events.join() === "dragstart,dragend", detail);
			assert(asked.includes(setup.target.name), detail);
			assert(metres(after.centre, before.centre) < 0.01 && after.current === before.current, detail);
			return detail;
		});

		await check(`a ${kind} drag of a route point into a region with no photo is refused`, async () => {
			assert(setup.start && setup.target && setup.blank, `no spots: ${JSON.stringify(setup)}`);
			await resetPin();
			const before = await pinState();
			const [overNeighbour, overBlank] = await dragPin(kind, [before.at, setup.target.at, setup.blank]);
			await touchPage.waitForTimeout(1200);
			await settleOn(touchPage);
			const after = await pinState();
			const detail = `over the adjacent photo ${JSON.stringify(overNeighbour.classes)}, over no photo ` +
				`${JSON.stringify(overBlank.classes)}; point moved ${metres(after.latlng, before.latlng).toFixed(3)} m, ` +
				`events ${after.events.join(",") || "none"}, handle ${after.at && after.at.map(Math.round)} ` +
				`(was ${before.at.map(Math.round)}), left ${JSON.stringify(after.classes)}`;
			assert(!overNeighbour.classes.includes("dw-vex-route-handle--outside") &&
				overBlank.classes.includes("dw-vex-route-handle--outside"), detail);
			assert(metres(after.latlng, before.latlng) < 1e-6 && after.events.length === 0, detail);
			assert(near(after.at, before.at, 2) && after.classes.length === 0, detail);
			assert(metres(after.centre, before.centre) < 0.01 && after.current === before.current, detail);
			return detail;
		});
	}
	await touchPage.close();
} finally {
	await browser.close();
}
console.log(failures.length ? `${failures.length} check(s) failed` : "All Vexcel neighbour checks passed");
process.exit(failures.length ? 1 : 0);
