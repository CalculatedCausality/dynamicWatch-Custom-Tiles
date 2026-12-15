import { gmCancel, gmGet } from "../utils/http.js";

/**
 * A queue of anonymous GETs to one service, sent at once up to `limit`.
 * @param {{name: string, limit: number, timeout: number, abortError: () => Error}} options
 *   `name` starts the message of network and HTTP errors
 */
export function requestQueue({ name, limit, timeout, abortError }) {
	const waiting = [], running = new Map(); // start → signal
	const pump = () => { while (running.size < limit && waiting.length) waiting.shift()(); };
	return {
		/** Resolves to read(response). `signal` cancels it queued or in flight. */
		get: (url, query, read, signal, responseType) => new Promise((resolve, reject) => {
			if (signal?.aborted) { reject(abortError()); return; }
			let handle, settled = false;
			const settle = (fn, value) => {
				if (settled) return;
				settled = true;
				signal?.removeEventListener("abort", onAbort);
				const freed = running.delete(start);
				fn(value);
				if (!freed) return;
				// Removing a view cancels many tiles together. Let the rest
				// leave the queue before starting replacements for this one.
				if (signal?.aborted) queueMicrotask(pump);
				else pump();
			};
			const onAbort = () => {
				const at = waiting.indexOf(start);
				if (at >= 0) waiting.splice(at, 1);
				gmCancel(handle);
				settle(reject, abortError());
			};
			const start = () => {
				running.set(start, signal);
				try {
					handle = gmGet(url + "?" + new URLSearchParams(query), { responseType, timeout }, (err, r) => {
						try {
							if (err) throw new Error(name + ": " + err.message);
							if (!r) throw new Error(name + ": empty response");
							if (r.status !== 200) throw new Error(name + ": HTTP " + r.status);
							settle(resolve, read(r));
						} catch (error) { settle(reject, error); }
					});
				} catch (error) { settle(reject, error); }
			};
			signal?.addEventListener("abort", onAbort);
			waiting.push(start);
			pump();
		}),
		/** Whether a request with this signal has been sent and not finished. */
		sent: (signal) => [...running.values()].includes(signal),
	};
}
