// Runs a built userscript in a Chromium tab as a userscript manager would: in
// its own isolated world, on every load, with working GM_* functions. Requests
// are made here in Node, limited to the script's own @connect hosts.
import { randomUUID } from "node:crypto";
import { request } from "playwright";

const WORLD = "Userscript";

export async function hostUserscript(page, script, { values = {}, fetcher = null } = {}) {
	const header = script.slice(0, script.indexOf("==/UserScript=="));
	const hosts = [...header.matchAll(/^\/\/ @connect\s+(\S+)/gm)].map(m => m[1]);
	const version = /@version\s+(\S+)/.exec(header)?.[1];
	const allowed = url => {
		const { protocol, hostname } = new URL(url);
		return protocol === "https:" && hosts.some(h => hostname === h || hostname.endsWith("." + h));
	};
	const binding = "gm" + randomUUID().replaceAll("-", "");
	const store = new Map(Object.entries(values)), log = [], running = new Map();
	const userAgent = await page.evaluate(() => navigator.userAgent);
	const anonymous = await request.newContext({ userAgent });
	const cdp = await page.context().newCDPSession(page);

	const shim = `const __calls = new Map(); let __next = 0;
	const __values = new Map(${"__SEED__"});
	const GM_info = { script: { version: ${JSON.stringify(version)} }, scriptHandler: "test host" };
	const GM_getValue = (k, d) => __values.has(k) ? __values.get(k) : d;
	const GM_setValue = (k, v) => { __values.set(k, v); ${binding}(JSON.stringify({ set: [k, v] })); };
	const unsafeWindow = window;
	function GM_xmlhttpRequest(o) {
		const id = "r" + __next++;
		__calls.set(id, o);
		const { method, url, headers, data, timeout, anonymous } = o;
		${binding}(JSON.stringify({ id, method, url, headers, data, timeout, anonymous }));
		return { abort() { if (__calls.delete(id)) { ${binding}(JSON.stringify({ abort: id })); o.onabort?.({}); } } };
	}
	globalThis.__gmStore = (k, v) => { __values.set(k, v); };
	globalThis.__gmReply = (id, r) => {
		const o = __calls.get(id);
		if (!__calls.delete(id)) return;
		if (r.error) { (r.error === "timeout" ? o.ontimeout : o.onerror)?.(r); return; }
		const bytes = Uint8Array.from(atob(r.body), c => c.charCodeAt(0));
		const text = () => new TextDecoder().decode(bytes);
		const out = { status: r.status, responseHeaders: r.headers, finalUrl: r.url, readyState: 4 };
		if (o.responseType === "arraybuffer") out.response = bytes.buffer;
		else if (o.responseType === "blob") out.response = new Blob([bytes], { type: r.type });
		else { out.responseText = text(); out.response = o.responseType === "json" ? JSON.parse(out.responseText) : out.responseText; }
		o.onload?.(out);
	};`;
	const source = () => `if (window.top === window.self) (() => {
		const run = () => { ${shim.replace("__SEED__", () => JSON.stringify([...store]))}\n${script}\n };
		if (document.readyState === "loading") addEventListener("DOMContentLoaded", run, { once: true }); else run();
	})();`;

	async function reply(contextId, id, result) {
		await cdp.send("Runtime.evaluate", { contextId, expression: `__gmReply(${JSON.stringify(id)}, ${JSON.stringify(result)})` }).catch(() => {});
	}
	async function send(contextId, call) {
		const { id, url, method = "GET", headers, data, timeout = 30000 } = call;
		const host = new URL(url).hostname;
		if (!allowed(url)) { log.push({ host, url, error: "blocked" }); return reply(contextId, id, { error: "blocked" }); }
		running.set(id, true);
		try {
			let out = fetcher && await fetcher(call);
			if (!out) {
				const from = call.anonymous === false ? page.context().request : anonymous;
				const r = await from.fetch(url, { method, headers, data, timeout, failOnStatusCode: false });
				if (!allowed(r.url())) throw new Error("redirected off the allowed hosts");
				out = { status: r.status(), headers: r.headersArray().map(h => `${h.name}: ${h.value}`).join("\r\n"),
					type: r.headers()["content-type"] || "", url: r.url(), body: await r.body() };
			}
			log.push({ host, url, status: out.status });
			if (running.has(id)) await reply(contextId, id, { ...out, body: Buffer.from(out.body).toString("base64") });
		} catch (error) {
			log.push({ host, url, error: error.message.split("\n")[0] });
			await reply(contextId, id, { error: /timeout/i.test(error.message) ? "timeout" : "network" });
		} finally { running.delete(id); }
	}

	await cdp.send("Runtime.enable");
	await cdp.send("Page.enable");
	cdp.on("Runtime.bindingCalled", ({ name, payload, executionContextId }) => {
		if (name !== binding) return;
		const call = JSON.parse(payload);
		if (call.set) store.set(...call.set);
		else if (call.abort) running.delete(call.abort);
		else send(executionContextId, call);
	});
	await cdp.send("Runtime.addBinding", { name: binding, executionContextName: WORLD });
	// A reload must see values saved since, so refresh the seed on each load.
	let registered;
	const register = async runImmediately => {
		if (registered) await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: registered });
		registered = (await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: source(), worldName: WORLD, runImmediately })).identifier;
	};
	await register(true);
	let contextId;
	cdp.on("Runtime.executionContextCreated", ({ context }) => {
		if (context.name === WORLD && context.auxData?.frameId === mainFrame) contextId = context.id;
	});
	const mainFrame = (await cdp.send("Page.getFrameTree")).frameTree.frame.id;
	cdp.on("Page.loadEventFired", () => register(false).catch(() => {}));
	return {
		log, store,
		async set(key, value) {
			store.set(key, value);
			if (contextId) await cdp.send("Runtime.evaluate", { contextId, expression: `__gmStore(${JSON.stringify(key)}, ${JSON.stringify(value)})` }).catch(() => {});
		},
	};
}
