#!/usr/bin/env node
// Builds every userscript by default, or only the Garmin one with `--garmin`.

import * as esbuild from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SCRIPTS = [
	{ name: "dynamicwatch-custom-tiles", src: join(ROOT, "src") },
	{ name: "garmin-connect-custom-tiles", src: join(ROOT, "src", "garmin") },
];

const targets = process.argv.includes("--garmin")
	? SCRIPTS.filter((s) => s.name.startsWith("garmin-"))
	: SCRIPTS;

for (const { name, src } of targets) {
	const header = readFileSync(join(src, "userscript-header.txt"), "utf8").trimEnd();

	await esbuild.build({
		entryPoints: [join(src, "main.js")],
		bundle: true,
		outfile: join(ROOT, `${name}.user.js`),
		format: "iife",
		target: "es2020",
		charset: "utf8",
		legalComments: "none",
		banner: { js: header },
		logLevel: "silent",
	});

	// Tampermonkey polls @updateURL for a newer @version; serving just the header
	// keeps that check tiny, and it only downloads @downloadURL when needed.
	writeFileSync(join(ROOT, `${name}.meta.js`), header + "\n");

	console.log(`Built ESM bundle -> ${name}.user.js (+ .meta.js)`);
}
