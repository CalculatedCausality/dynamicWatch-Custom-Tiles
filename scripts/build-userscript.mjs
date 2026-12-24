#!/usr/bin/env node
// Builds every userscript by default, or only one with `--garmin` or `--google`.
// `--extension` also packs the Google Maps script as an unsigned Firefox add-on.

import * as esbuild from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src"), GOOGLE = join(SRC, "google");

const common = {
	bundle: true,
	format: "iife",
	target: "es2020",
	charset: "utf8",
	legalComments: "none",
	logLevel: "silent",
};

// Google Maps runs the dynamic.watch app and layers as they are. It only needs
// its own Leaflet, and stand-ins for two modules that drive the planner.
const google = {
	...common,
	legalComments: "inline", // Leaflet's licence asks for its notice to be kept
	loader: { ".css": "text" },
	inject: [join(GOOGLE, "leaflet.js")],
	plugins: [{
		name: "planner-only",
		setup(build) {
			build.onResolve({ filter: /\/(mode-3d|route-pois)\.js$/ }, () => ({ path: join(GOOGLE, "planner-only.js") }));
		},
	}],
};

const SCRIPTS = [
	{ name: "dynamicwatch-custom-tiles", src: SRC, meta: true },
	{ name: "garmin-connect-custom-tiles", src: join(SRC, "garmin"), meta: true },
	{ name: "google-maps-custom-tiles", src: GOOGLE, entry: "userscript.js", options: google },
];

const only = process.argv.slice(2).map(a => a.replace(/^--/, ""));
const picked = SCRIPTS.filter(s => only.some(o => s.name.startsWith(o + "-")));

// One list of layer services: the other headers can say "// @connect *shared".
const connect = readFileSync(join(SRC, "userscript-header.txt"), "utf8").match(/^\/\/ @connect .+$/gm).join("\n");

for (const { name, src, entry = "main.js", options = common, meta } of picked.length ? picked : SCRIPTS) {
	const header = readFileSync(join(src, "userscript-header.txt"), "utf8").trimEnd()
		.replace(/^\/\/ @connect +\*shared$/m, () => connect);

	await esbuild.build({
		...options,
		entryPoints: [join(src, entry)],
		outfile: join(ROOT, `${name}.user.js`),
		banner: { js: header },
	});

	// Tampermonkey polls @updateURL for a newer @version; serving just the header
	// keeps that check tiny, and it only downloads @downloadURL when needed.
	if (meta) writeFileSync(join(ROOT, `${name}.meta.js`), header + "\n");

	console.log(`Built ESM bundle -> ${name}.user.js${meta ? " (+ .meta.js)" : ""}`);
}

if (only.includes("extension")) {
	const out = join(ROOT, "test-results", "google-maps-extension"), add = join(GOOGLE, "extension");
	mkdirSync(out, { recursive: true });
	await esbuild.build({
		...google,
		entryPoints: [join(add, "content.js")],
		inject: [...google.inject, join(add, "gm.js")],
		outfile: join(out, "content.js"),
	});
	await esbuild.build({ ...common, entryPoints: [join(add, "background.js")], outfile: join(out, "background.js") });
	copyFileSync(join(GOOGLE, "manifest.json"), join(out, "manifest.json"));
	// zipfile stores each file under its own name, so the manifest is at the root.
	execFileSync("python3", ["-I", "-m", "zipfile", "-c", `${out}.zip`,
		...["manifest.json", "content.js", "background.js"].map(f => join(out, f))]);
	console.log("Built unsigned add-on -> test-results/google-maps-extension(.zip)");
}
