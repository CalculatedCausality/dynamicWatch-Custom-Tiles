#!/usr/bin/env node
// Builds the Google Maps userscript and the unsigned Firefox extension.

import * as esbuild from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src", "google");
const RESULTS = join(ROOT, "test-results");
const EXTENSION = join(RESULTS, "google-maps-extension");
const ZIP = `${EXTENSION}.zip`;

const options = {
	entryPoints: [join(SRC, "main.js")],
	bundle: true,
	format: "iife",
	target: "es2020",
	charset: "utf8",
	legalComments: "none",
	logLevel: "warning",
};

await esbuild.build({
	...options,
	outfile: join(ROOT, "google-maps-custom-tiles.user.js"),
	banner: { js: readFileSync(join(SRC, "userscript-header.txt"), "utf8").trimEnd() },
});

rmSync(EXTENSION, { recursive: true, force: true });
rmSync(ZIP, { force: true });
mkdirSync(EXTENSION, { recursive: true });
await esbuild.build({
	...options,
	outfile: join(EXTENSION, "content.js"),
	inject: [join(SRC, "request.js")],
});
copyFileSync(join(SRC, "manifest.json"), join(EXTENSION, "manifest.json"));
// zipfile stores each file under its own name, so the manifest is at the root.
execFileSync("python3", ["-I", "-m", "zipfile", "-c", ZIP,
	join(EXTENSION, "manifest.json"), join(EXTENSION, "content.js")]);

console.log("Built google-maps-custom-tiles.user.js and test-results/google-maps-extension(.zip)");
