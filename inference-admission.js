/* Bound concurrent inference requests, including work that outlives an HTTP timeout.
   The inference engine can only observe cancellation before/between native calls. */
export function createInferenceAdmission({ maxRequests, timeoutMs, onBusy, onError }) {
  let active = 0;
  return async function withInferenceSlot(req, res, handler) {
    if (active >= maxRequests) return onBusy(req, res);
    active++;
    const controller = new AbortController();
    const pending = new Set();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    const work = {
      signal: controller.signal,
      run(promise) {
        pending.add(promise);
        promise.then(() => pending.delete(promise), () => pending.delete(promise));
        let timer;
        return Promise.race([
          promise.finally(() => clearTimeout(timer)),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              reject(Object.assign(new Error('inference timed out'), { code: 504 }));
            }, timeoutMs);
            timer.unref?.();
          }),
        ]);
      },
    };
    try {
      return await handler(work);
    } catch (error) {
      return onError(res, error);
    } finally {
      res.removeListener('close', onClose);
      // A timed-out native call cannot be interrupted. Keep its admission slot
      // until it actually settles, so large images cannot overlap in memory.
      await Promise.allSettled([...pending]);
      active--;
    }
  };
}
