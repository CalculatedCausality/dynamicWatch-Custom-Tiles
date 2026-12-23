// The extension build injects this wherever the source says GM_xmlhttpRequest.
// In a Firefox MV2 content script, fetch can reach the manifest's hosts despite
// the page's CORS rules and content security policy.

const HOSTS = new Set([
	"spatial-img.information.qld.gov.au",
	"spatial-gis.information.qld.gov.au",
	"server.arcgisonline.com",
]);

function allowed(address) {
	try {
		const url = new URL(address);
		return url.protocol === "https:" && HOSTS.has(url.hostname) &&
			!url.port && !url.username && !url.password;
	} catch {
		return false;
	}
}

export function GM_xmlhttpRequest({ method = "GET", url, responseType, timeout, onload, onerror, ontimeout, onabort }) {
	const controller = new AbortController();
	let timer, settled = false;
	// Exactly one callback per request. An exception thrown by it must not
	// come back as a second, "network failed", callback.
	const finish = (callback, value) => {
		if (settled) return;
		settled = true;
		clearTimeout(timer);
		queueMicrotask(() => callback?.(value));
	};
	const stop = (callback, error) => {
		if (settled) return;
		finish(callback, { status: 0, error });
		controller.abort();
	};

	async function send() {
		try {
			// A redirect could leave the allowed hosts, so none are followed.
			const reply = await fetch(url, {
				method: "GET", credentials: "omit", referrerPolicy: "no-referrer",
				redirect: "error", signal: controller.signal,
			});
			const binary = responseType === "arraybuffer";
			const body = binary ? await reply.arrayBuffer() : await reply.text();
			finish(onload, {
				status: reply.status,
				response: body,
				responseText: binary ? undefined : body,
				finalUrl: url,
			});
		} catch (error) {
			finish(onerror, { status: 0, error: String(error) });
		}
	}

	if (method.toUpperCase() !== "GET" || !allowed(url)) {
		finish(onerror, { status: 0, error: "Request not allowed" });
	} else {
		if (timeout > 0) timer = setTimeout(() => stop(ontimeout, "Timed out"), timeout);
		send();
	}
	return { abort: () => stop(onabort, "Aborted") };
}
