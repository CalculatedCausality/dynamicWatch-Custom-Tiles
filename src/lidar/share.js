/**
 * Callers asking for the same thing share one job. Each caller's signal only
 * detaches that caller; the job itself stops when nobody is left waiting.
 * Settled jobs are forgotten, so `run` does any caching and failures retry.
 * @param {Map} jobs running jobs by key, owned by the caller
 * @param {(signal: AbortSignal) => Promise} run starts the work
 * @param {AbortSignal} [signal]
 * @param {() => Error} abortError the reason given to a detached caller
 * @param {(signal: AbortSignal) => number} [grace] milliseconds to keep an
 *   abandoned job for a returning caller; by default it stops at once
 */
export function share(jobs, key, run, signal, abortError, grace) {
	if (signal?.aborted) return Promise.reject(abortError());
	let job = jobs.get(key);
	if (!job) {
		const controller = new AbortController();
		job = { waiters: 0, controller };
		jobs.set(key, job);
		const forget = () => {
			clearTimeout(job.cancel);
			if (jobs.get(key) === job) jobs.delete(key);
		};
		controller.signal.addEventListener("abort", forget);
		job.promise = run(controller.signal);
		job.promise.then(forget, forget);
	}
	clearTimeout(job.cancel);
	job.waiters++;
	return new Promise((resolve, reject) => {
		let done = false;
		const finish = (fn, value) => {
			if (done) return;
			done = true;
			job.waiters--;
			signal?.removeEventListener("abort", onAbort);
			fn(value);
		};
		const onAbort = () => {
			finish(reject, abortError());
			if (job.waiters) return;
			const wait = grace?.(job.controller.signal);
			if (wait) job.cancel = setTimeout(() => job.controller.abort(), wait);
			else job.controller.abort();
		};
		signal?.addEventListener("abort", onAbort);
		job.promise.then(value => finish(resolve, value), error => finish(reject, error));
	});
}
