// Makes the content scripts' GM_xmlhttpRequest calls. One runtime Port per
// request: disconnecting it aborts the fetch.

const manifest = browser.runtime.getManifest();
// The manifest's host permissions are the only copy of the allowed hosts.
const PATTERNS = manifest.permissions.filter(p => p.startsWith("https://"));
const HOSTS = PATTERNS.map(p => p.slice("https://*.".length, -"/*".length));
const CALLERS = new Set(["https://www.google.com", "https://www.google.com.au", "https://embed.waze.com"]);
const OWN = browser.runtime.getURL("");
const MARKER = "x-dw-request";
// fetch() silently drops these, so they are written onto the request as it leaves.
const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-(headers|method)|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|user-agent|via|proxy-.*|sec-.*)$/i;

const waiting = new Map(); // marker -> request, until its first send
const sending = new Map(); // webRequest requestId -> request

function allowed(address) {
	try {
		const url = new URL(address);
		return url.protocol === "https:" && !url.port && !url.username && !url.password &&
			HOSTS.some(host => url.hostname === host || url.hostname.endsWith("." + host));
	} catch {
		return false;
	}
}

// Page traffic has a tab; only this background page's fetches pass.
const ours = details => details.tabId === -1 && !!details.originUrl?.startsWith(OWN);

browser.webRequest.onBeforeSendHeaders.addListener(details => {
	if (!ours(details)) return {};
	const marker = details.requestHeaders.find(h => h.name.toLowerCase() === MARKER)?.value;
	const request = waiting.get(marker) || sending.get(details.requestId);
	if (!request) return {};
	request.id = details.requestId;
	sending.set(request.id, request);
	waiting.delete(marker);
	// A redirect to another origin must not take the caller's cookie with it.
	const same = new URL(details.url).origin === request.origin;
	const extra = request.forbidden.filter(([name]) => same || !/^cookie2?$/i.test(name));
	const replaced = new Set([MARKER, ...extra.map(([name]) => name.toLowerCase())]);
	return {
		requestHeaders: details.requestHeaders.filter(({ name, value }) => {
			const key = name.toLowerCase();
			// Don't tell servers this installation's extension address.
			if (key === "origin" && (value === "null" || value.startsWith("moz-extension:"))) return false;
			return !replaced.has(key);
		}).concat(extra.map(([name, value]) => ({ name, value }))),
	};
}, { urls: PATTERNS }, ["blocking", "requestHeaders"]);

browser.webRequest.onHeadersReceived.addListener(details => {
	if (!ours(details)) return {};
	const { statusCode, responseHeaders } = details;
	if ([301, 302, 303, 307, 308].includes(statusCode)) {
		const to = responseHeaders.find(h => h.name.toLowerCase() === "location")?.value;
		if (to !== undefined && !allowed(new URL(to, details.url).href)) return { cancel: true };
	}
	// fetch() hides Set-Cookie, which the Queensland token needs. Firefox
	// joins repeated headers with newlines.
	const request = sending.get(details.requestId);
	if (request) {
		request.headers = responseHeaders.flatMap(({ name, value = "" }) =>
			value.split("\n").map(line => `${name.toLowerCase()}: ${line}\r\n`)).join("");
	}
	return {};
}, { urls: PATTERNS }, ["blocking", "responseHeaders"]);

async function send(details, signal) {
	const { url, data, anonymous } = details;
	const method = String(details.method || "GET").toUpperCase();
	if (!["GET", "POST"].includes(method) || !allowed(url)) throw new Error("Request not allowed");
	const marker = crypto.randomUUID();
	const headers = {}, forbidden = [];
	for (const [name, value] of Object.entries(details.headers || {})) {
		if (name.toLowerCase() === MARKER) continue;
		if (FORBIDDEN.test(name)) forbidden.push([name, String(value)]);
		else headers[name] = String(value);
	}
	headers[MARKER] = marker;
	const request = { origin: new URL(url).origin, forbidden };
	waiting.set(marker, request);
	try {
		const reply = await fetch(url, {
			method, headers, signal,
			body: method === "POST" ? data : undefined,
			credentials: anonymous === false ? "include" : "omit",
			// A cached reply would bring a stale Set-Cookie, or none.
			cache: anonymous === false ? "no-store" : "default",
			referrerPolicy: "no-referrer",
			redirect: "follow",
		});
		const finalUrl = reply.url || url;
		if (!allowed(finalUrl)) throw new Error("Redirect not allowed");
		const body = await reply.arrayBuffer();
		return {
			status: reply.status,
			statusText: reply.statusText,
			finalUrl,
			contentType: reply.headers.get("content-type") || "",
			responseHeaders: request.headers ??
				[...reply.headers].map(([name, value]) => `${name}: ${value}\r\n`).join(""),
			body,
		};
	} finally {
		waiting.delete(marker);
		sending.delete(request.id);
	}
}

function fromContentScript({ id, tab, url }) {
	try {
		return id === browser.runtime.id && !!tab && CALLERS.has(new URL(url).origin);
	} catch {
		return false;
	}
}

browser.runtime.onConnect.addListener(port => {
	if (port.name !== "gm-request" || !fromContentScript(port.sender || {})) {
		port.disconnect();
		return;
	}
	const controller = new AbortController();
	let started = false;
	port.onDisconnect.addListener(() => controller.abort());
	port.onMessage.addListener(details => {
		if (started) return;
		started = true;
		send(details, controller.signal)
			.catch(error => ({ error: String(error) }))
			.then(reply => {
				if (!controller.signal.aborted) port.postMessage(reply);
			});
	});
});
