import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const manifest = JSON.parse(read("google/manifest.json"));
const hosts = [...read("userscript-header.txt").matchAll(/^\/\/ @connect\s+(\S+)$/gm)].map(m => m[1]);
const OWN = "moz-extension://abc/";
const URL1 = "https://api.vexcelgroup.com/tile";

// ---- a small browser: ports, storage shared by frames, webRequest, fetch ----
const event = () => {
	const listeners = [];
	return { listeners, addListener: fn => listeners.push(fn), emit: (...args) => listeners.map(fn => fn(...args)) };
};
const later = fn => queueMicrotask(fn);
const sender = { id: "addon", tab: { id: 1 }, url: "https://www.google.com/maps/@1,2,3z" };
let nextSender = sender;
const onConnect = event(), beforeSend = event(), received = event(), changed = event();
const store = { saved: "before load" };
function connect({ name }) {
	const side = () => ({ onMessage: event(), onDisconnect: event(), open: true });
	const near = side(), far = side();
	for (const [from, to] of [[near, far], [far, near]]) {
		from.postMessage = message => {
			const copy = structuredClone(message);
			later(() => { if (to.open) to.onMessage.emit(copy); });
		};
		from.disconnect = () => {
			if (!from.open) return;
			from.open = to.open = false;
			later(() => to.onDisconnect.emit());
		};
	}
	Object.assign(far, { name, sender: nextSender });
	onConnect.emit(far);
	return near;
}
const change = changes => later(() => changed.emit(structuredClone(changes), "local"));
globalThis.browser = {
	runtime: { id: "addon", getManifest: () => manifest, getURL: path => OWN + path, onConnect, connect },
	webRequest: { onBeforeSendHeaders: beforeSend, onHeadersReceived: received },
	storage: {
		onChanged: changed,
		local: {
			get: async () => structuredClone(store),
			set: async items => {
				for (const [key, value] of Object.entries(items)) { store[key] = value; change({ [key]: { newValue: value } }); }
			},
			remove: async key => { delete store[key]; change({ [key]: {} }); },
		},
	},
};
globalThis.window = { wrappedJSObject: { page: true } };

await import("../src/google/extension/background.js");
const gm = await import("../src/google/extension/gm.js");

let sent, server, nextId = 0;
beforeEach(() => {
	sent = [];
	nextSender = sender;
	server = () => ({ body: "ok" });
});

// Runs one network hop through the add-on's listeners, as Firefox would.
function hop(url, init, requestId, extra = [], who = { tabId: -1, originUrl: OWN + "_generated_background_page.html" }) {
	const details = { requestId, url, ...who };
	const start = Object.entries(init.headers || {}).map(([name, value]) => ({ name, value })).concat(extra);
	const [edited] = beforeSend.emit({ ...details, requestHeaders: start });
	const headers = Object.fromEntries((edited.requestHeaders || start).map(h => [h.name, h.value]));
	sent.push({ url, init, headers });
	const reply = server(url);
	const [verdict] = received.emit({ ...details, statusCode: reply.status || 200, responseHeaders: reply.headers || [{ name: "Content-Type", value: reply.type || "text/plain" }] });
	return { reply, verdict };
}

globalThis.fetch = async (url, init) => {
	const requestId = String(++nextId);
	for (;;) {
		const { reply, verdict } = hop(url, init, requestId,
			[{ name: "Origin", value: "moz-extension://abc" }, { name: "User-Agent", value: "Firefox" }]);
		if (verdict.cancel) throw new TypeError("NetworkError");
		if (reply.hang) return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
		const location = reply.headers?.find(h => h.name === "Location");
		if (location) { url = new URL(location.value, url).href; continue; }
		const response = new Response(reply.body, { status: reply.status || 200, headers: { "content-type": reply.type || "text/plain" } });
		Object.defineProperty(response, "url", { value: reply.finalUrl || url });
		return response;
	}
};

function request(details = {}) {
	const calls = [];
	let handle;
	const done = new Promise(resolve => {
		const on = name => value => { calls.push(name); resolve({ name, value }); };
		handle = gm.GM_xmlhttpRequest({
			url: URL1, ...details,
			onload: on("load"), onerror: on("error"), ontimeout: on("timeout"), onabort: on("abort"),
		});
	});
	return { done, calls, handle };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("GET round trip returns text, and omits credentials", async () => {
	server = () => ({ body: "héllo", status: 404 });
	const { name, value } = await request().done;
	assert.equal(name, "load");
	assert.equal(value.status, 404);
	assert.equal(value.responseText, "héllo");
	assert.equal(value.response, "héllo");
	assert.equal(value.finalUrl, URL1);
	assert.match(value.responseHeaders, /^content-type: text\/plain\r$/m);
	const [{ init, headers }] = sent;
	assert.equal(init.method, "GET");
	assert.equal(init.credentials, "omit");
	assert.equal(init.referrerPolicy, "no-referrer");
	// Neither the marker nor the extension's address leaves the machine.
	assert.deepEqual(headers, { "User-Agent": "Firefox" });
});

test("credentials are included only for anonymous: false", async () => {
	for (const anonymous of [undefined, true, false]) await request({ anonymous }).done;
	assert.deepEqual(sent.map(s => s.init.credentials), ["omit", "omit", "include"]);
	assert.equal(sent[2].init.cache, "no-store");
});

test("POST sends data and forbidden headers, and returns every Set-Cookie", async () => {
	server = () => ({ body: '{"token":"t"}', type: "application/json", headers: [{ name: "Set-Cookie", value: "a=1\nXSRF-TOKEN=2; Path=/" }] });
	const { value } = await request({
		method: "POST", data: "a=b", anonymous: false, responseType: "json",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://anz-viewer.vexcelgroup.com", referer: "http://localhost/", Cookie: "c=1", "User-Agent": "u" },
	}).done;
	assert.deepEqual(value.response, { token: "t" });
	assert.equal(value.responseHeaders, "set-cookie: a=1\r\nset-cookie: XSRF-TOKEN=2; Path=/\r\n");
	const [{ init, headers }] = sent;
	assert.equal(init.body, "a=b");
	assert.equal(init.method, "POST");
	assert.deepEqual(Object.keys(init.headers), ["Content-Type", "x-dw-request"]);
	assert.deepEqual(headers, {
		"Content-Type": "application/x-www-form-urlencoded", Origin: "https://anz-viewer.vexcelgroup.com",
		referer: "http://localhost/", Cookie: "c=1", "User-Agent": "u",
	});
});

test("binary and blob replies keep their bytes", async () => {
	server = () => ({ body: new Uint8Array([0, 255, 128]), type: "image/png" });
	const bytes = (await request({ responseType: "arraybuffer" }).done).value;
	assert.deepEqual([...new Uint8Array(bytes.response)], [0, 255, 128]);
	assert.equal(bytes.responseText, undefined);
	const blob = (await request({ responseType: "blob" }).done).value.response;
	assert.equal(blob.type, "image/png");
	assert.equal(blob.size, 3);
});

test("headers are never rewritten on other traffic", async () => {
	server = () => ({ body: "", hang: true });
	const pending = request({ headers: { Origin: "https://example.org" } });
	await settle();
	const { headers: init } = sent[0].init;
	sent = [];
	for (const who of [{ tabId: 3, originUrl: "https://www.google.com/maps" }, { tabId: -1, originUrl: "moz-extension://other/x" }, { tabId: 3, originUrl: OWN }]) {
		hop(URL1, { headers: init }, "page", [{ name: "Origin", value: "null" }], who);
	}
	for (const { headers } of sent) {
		assert.equal(headers.Origin, "null");
		assert.equal(headers["x-dw-request"], init["x-dw-request"]);
	}
	pending.handle.abort();
});

test("only listed hosts and their subdomains over https", async () => {
	for (const url of ["https://strava.com/a", "https://x.cloudfront.net/a"]) assert.equal((await request({ url }).done).name, "load");
	sent = [];
	const refused = [
		"https://example.com/", "https://api.vexcelgroup.com.example.com/", "https://evilstrava.com/",
		"http://strava.com/", "https://strava.com:8443/", "https://user@strava.com/", "not a url",
	];
	for (const url of refused) assert.equal((await request({ url }).done).name, "error", url);
	assert.equal((await request({ method: "PUT" }).done).name, "error");
	assert.equal(sent.length, 0);
});

test("follows allowed redirects without the cookie, refuses others", async () => {
	server = url => url === URL1 ? { status: 302, headers: [{ name: "Location", value: "https://strava.com/b" }] } : { body: "moved" };
	const ok = (await request({ headers: { Cookie: "c=1", Referer: "https://a.test/" } }).done).value;
	assert.equal(ok.finalUrl, "https://strava.com/b");
	assert.equal(sent[1].headers.Cookie, undefined);
	assert.equal(sent[1].headers.Referer, "https://a.test/");

	sent = [];
	server = () => ({ status: 302, headers: [{ name: "Location", value: "https://example.com/" }] });
	assert.equal((await request().done).name, "error");
	assert.equal(sent.length, 1);

	// A redirect webRequest never saw (the HTTP cache) is still not returned.
	server = () => ({ body: "x", finalUrl: "https://example.com/" });
	assert.equal((await request().done).name, "error");
});

test("accepts only this add-on's content scripts", async () => {
	for (const bad of [{ ...sender, id: "other" }, { ...sender, tab: undefined }, { ...sender, url: "https://example.com/" }]) {
		nextSender = bad;
		assert.equal((await request().done).name, "error");
	}
	assert.equal(sent.length, 0);
	nextSender = { ...sender, url: "https://embed.waze.com/iframe" };
	assert.equal((await request().done).name, "load");
});

test("timeout and abort cancel the fetch and call back once", async () => {
	server = () => ({ hang: true });
	const slow = request({ timeout: 5 });
	assert.equal((await slow.done).name, "timeout");
	const cancelled = request({ timeout: 1000 });
	await settle();
	cancelled.handle.abort();
	cancelled.handle.abort();
	assert.equal((await cancelled.done).name, "abort");
	await settle();
	assert.ok(sent.every(s => s.init.signal.aborted));
	assert.deepEqual(slow.calls, ["timeout"]);
	assert.deepEqual(cancelled.calls, ["abort"]);
});

test("a completed request calls back once, even if aborted afterwards", async () => {
	const { done, calls, handle } = request({ timeout: 5 });
	await done;
	handle.abort();
	await new Promise(resolve => setTimeout(resolve, 10));
	assert.deepEqual(calls, ["load"]);
});

test("values load before ready and follow writes from other frames", async () => {
	const other = await import("../src/google/extension/gm.js?frame=waze");
	await Promise.all([gm.ready, other.ready]);
	assert.equal(gm.GM_getValue("saved"), "before load");
	assert.equal(gm.GM_getValue("none", 7), 7);
	other.GM_setValue("dw_waze_token_shared", "tok");
	assert.equal(other.GM_getValue("dw_waze_token_shared"), "tok");
	await settle();
	assert.equal(gm.GM_getValue("dw_waze_token_shared"), "tok");
	other.GM_setValue("dw_waze_token_shared", undefined);
	await settle();
	assert.equal(gm.GM_getValue("dw_waze_token_shared", ""), "");
});

test("page window and script details", () => {
	assert.equal(gm.unsafeWindow, window.wrappedJSObject);
	assert.equal(gm.GM_info.script.version, manifest.version);
});

test("manifest matches the userscript's hosts and pages", () => {
	assert.equal(manifest.manifest_version, 2);
	assert.equal(manifest.name, "Google Maps Custom Tiles");
	assert.equal(manifest.version, "0.2.0");
	assert.deepEqual(manifest.permissions,
		["storage", "webRequest", "webRequestBlocking", ...hosts.map(host => `https://*.${host}/*`)]);
	assert.deepEqual(manifest.background, { scripts: ["background.js"] });
	assert.deepEqual(manifest.content_scripts.map(s => [s.matches, s.js, s.all_frames]), [
		[["https://www.google.com/maps*", "https://www.google.com.au/maps*"], ["content.js"], false],
		[["https://embed.waze.com/*"], ["content.js"], true],
	]);
	const { gecko, gecko_android } = manifest.browser_specific_settings;
	assert.equal(gecko.strict_min_version, "140.0");
	assert.equal(gecko_android.strict_min_version, "142.0");
	assert.deepEqual(gecko.data_collection_permissions, { required: ["locationInfo"], optional: ["authenticationInfo"] });
	for (const file of ["background.js", "gm.js", "content.js"]) {
		assert.doesNotMatch(read(`google/extension/${file}`), /\beval\(|new Function|importScripts/);
	}
});
