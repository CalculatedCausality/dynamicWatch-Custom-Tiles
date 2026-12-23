import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GM_xmlhttpRequest } from "../src/google/request.js";

const read = name => readFileSync(new URL(`../src/google/${name}`, import.meta.url), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const header = read("userscript-header.txt");
const values = key => [...header.matchAll(new RegExp(`^// @${key}\\s+(\\S+)$`, "gm"))].map(m => m[1]);
const HOSTS = [
	"spatial-img.information.qld.gov.au",
	"spatial-gis.information.qld.gov.au",
	"server.arcgisonline.com",
];
const PAGES = ["https://www.google.com/maps*", "https://www.google.com.au/maps*"];
const TILE = `https://${HOSTS[2]}/tile/1/2/3`;

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function request(details) {
	const calls = [];
	let handle;
	const done = new Promise(resolve => {
		const on = name => value => { calls.push(name); resolve({ name, value }); };
		handle = GM_xmlhttpRequest({
			url: TILE, ...details,
			onload: on("load"), onerror: on("error"), ontimeout: on("timeout"), onabort: on("abort"),
		});
	});
	return { done, calls, handle };
}

// Never replies; rejects when the signal aborts, as fetch does.
const hang = seen => async (url, init) => {
	seen.push(init.signal);
	return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
};

test("manifest asks only for the map pages and the tile services", () => {
	assert.equal(manifest.manifest_version, 2);
	assert.deepEqual(manifest.permissions, HOSTS.map(host => `https://${host}/*`));
	assert.equal(manifest.background, undefined);
	assert.deepEqual(manifest.content_scripts, [
		{ matches: PAGES, js: ["content.js"], run_at: "document_idle", all_frames: false },
	]);
	const { gecko, gecko_android } = manifest.browser_specific_settings;
	assert.ok(gecko.id);
	assert.equal(gecko.strict_min_version, "128.0");
	assert.equal(gecko_android.strict_min_version, "128.0");
	assert.deepEqual(gecko.data_collection_permissions, { required: ["locationInfo"] });
});

test("userscript header matches the extension and has no remote update", () => {
	assert.deepEqual(values("match"), PAGES);
	assert.deepEqual(values("connect"), HOSTS);
	assert.deepEqual(values("grant"), ["GM_xmlhttpRequest"]);
	assert.deepEqual(values("version"), [manifest.version]);
	assert.deepEqual(values("run-at"), ["document-idle"]);
	assert.match(header, /^\/\/ @noframes$/m);
	assert.doesNotMatch(header, /@(updateURL|downloadURL|require|resource)/);
});

test("sends an anonymous GET and returns bytes or text", async () => {
	const sent = [];
	globalThis.fetch = async (url, init) => { sent.push({ url, init }); return new Response("ok", { status: 404 }); };

	const bytes = await request({ responseType: "arraybuffer" }).done;
	assert.equal(bytes.name, "load");
	assert.equal(bytes.value.status, 404);
	assert.equal(new TextDecoder().decode(bytes.value.response), "ok");

	const text = await request({ headers: { Cookie: "x" } }).done;
	assert.equal(text.value.responseText, "ok");

	for (const { url, init } of sent) {
		assert.equal(url, TILE);
		assert.equal(init.method, "GET");
		assert.equal(init.credentials, "omit");
		assert.equal(init.referrerPolicy, "no-referrer");
		assert.equal(init.redirect, "error");
		assert.equal(init.headers, undefined);
	}
});

test("refuses other hosts, schemes, ports, credentials and methods", async () => {
	let sent = 0;
	globalThis.fetch = async () => { sent++; return new Response(""); };
	const refused = [
		{ url: "https://example.com/tile" },
		{ url: `https://${HOSTS[0]}.example.com/` },
		{ url: `http://${HOSTS[0]}/` },
		{ url: `https://${HOSTS[0]}:8443/` },
		{ url: `https://user@${HOSTS[0]}/` },
		{ url: "not a url" },
		{ method: "POST" },
	];
	for (const details of refused) assert.equal((await request(details).done).name, "error");
	assert.equal(sent, 0);
});

test("reports a network failure once", async () => {
	globalThis.fetch = async () => { throw new TypeError("offline"); };
	const { done, calls } = request({});
	assert.equal((await done).name, "error");
	assert.deepEqual(calls, ["error"]);
});

test("timeout and abort cancel the fetch and call back once", async () => {
	const signals = [];
	globalThis.fetch = hang(signals);

	const slow = request({ timeout: 5 });
	assert.equal((await slow.done).name, "timeout");

	const cancelled = request({ timeout: 1000 });
	cancelled.handle.abort();
	cancelled.handle.abort();
	assert.equal((await cancelled.done).name, "abort");

	await new Promise(resolve => setImmediate(resolve));
	assert.ok(signals.every(signal => signal.aborted));
	assert.deepEqual(slow.calls, ["timeout"]);
	assert.deepEqual(cancelled.calls, ["abort"]);
});
