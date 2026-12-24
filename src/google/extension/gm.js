// The userscript-manager functions the providers use, for the Firefox add-on.
// The build injects these wherever the source names them.

export const unsafeWindow = window.wrappedJSObject || window;

export const GM_info = {
	scriptHandler: "Firefox add-on",
	version: browser.runtime.getManifest().version,
	script: {
		name: browser.runtime.getManifest().name,
		version: browser.runtime.getManifest().version,
	},
};

// GM_getValue is synchronous, so storage is mirrored here. Another frame's
// writes (the Waze token) arrive through onChanged.
const values = new Map();
browser.storage.onChanged.addListener((changes, area) => {
	if (area !== "local") return;
	for (const [key, change] of Object.entries(changes)) {
		if ("newValue" in change) values.set(key, change.newValue);
		else values.delete(key);
	}
});

const warn = error => console.warn("[CustomTiles] Storage failed:", error);

/** Resolves once saved values can be read. */
export const ready = browser.storage.local.get(null).then(saved => {
	for (const [key, value] of Object.entries(saved)) values.set(key, value);
}).catch(warn);

export function GM_getValue(key, fallback) {
	return values.has(key) ? values.get(key) : fallback;
}

export function GM_setValue(key, value) {
	if (value === undefined) {
		values.delete(key);
		browser.storage.local.remove(key).catch(warn);
	} else {
		values.set(key, value);
		browser.storage.local.set({ [key]: value }).catch(warn);
	}
}

function decode(body, contentType) {
	const charset = /charset=["']?([^;"'\s]+)/i.exec(contentType)?.[1];
	try {
		return new TextDecoder(charset || "utf-8").decode(body);
	} catch {
		return new TextDecoder().decode(body);
	}
}

function response({ body, contentType, ...reply }, responseType) {
	const result = { ...reply, readyState: 4 };
	if (responseType === "arraybuffer") result.response = body;
	else if (responseType === "blob") result.response = new Blob([body], { type: contentType });
	else {
		result.response = result.responseText = decode(body, contentType);
		if (responseType === "json") {
			try { result.response = JSON.parse(result.responseText); }
			catch { result.response = null; }
		}
	}
	return result;
}

export function GM_xmlhttpRequest(details) {
	const { method, url, headers, data, anonymous, responseType, timeout,
		onload, onerror, ontimeout, onabort } = details;
	let port, timer, settled = false;
	// Exactly one callback, outside this stack, so one that throws can't
	// bring on a second.
	const finish = (callback, value) => {
		if (settled) return;
		settled = true;
		clearTimeout(timer);
		port?.disconnect();
		if (callback) queueMicrotask(() => callback(value));
	};
	const fail = (callback, error) => finish(callback, { status: 0, readyState: 4, error, finalUrl: url });

	try {
		port = browser.runtime.connect({ name: "gm-request" });
		port.onMessage.addListener(reply => {
			if (reply.error) fail(onerror, reply.error);
			else finish(onload, response(reply, responseType));
		});
		port.onDisconnect.addListener(() => fail(onerror, "Disconnected"));
		port.postMessage({ method, url: String(url), headers: { ...headers }, data, anonymous: anonymous !== false });
		if (timeout > 0) timer = setTimeout(() => fail(ontimeout, "Timed out"), timeout);
	} catch (error) {
		fail(onerror, String(error));
	}
	return { abort: () => fail(onabort, "Aborted") };
}
