// A task screen may mount several filtered listeners at once.
// Keep the bell live in the background, coalesce reads, never replay mutations.
export function createTaskPoll(now = Date.now, random = Math.random) {
  const accounts = new WeakMap();
  function invalidate(user) {
    if (user) accounts.delete(user);
  }
  function get(user, key, load) {
    if (!user) return Promise.reject(Error("Sign in required"));
    if (!accounts.has(user)) accounts.set(user, new Map());
    const paths = accounts.get(user);
    const state = paths.get(key) || { failures: 0 };
    paths.set(key, state);
    if (state.request) return state.request;
    if (state.until > now()) return Promise.reject(Error("Task connection paused. Retrying automatically."));
    state.request = Promise.resolve().then(load).then(data => {
      state.failures = 0;
      state.until = 0;
      return data;
    }, err => {
      if ([408,429].includes(err.status) || err.status >= 500 || err.name === "AbortError" || err instanceof TypeError) {
        state.failures++;
        state.until = now() + Math.min(240000, 30000 * 2 ** Math.min(state.failures - 1, 3)) + Math.floor(random() * 5000);
      }
      throw err;
    }).finally(() => { state.request = null; });
    return state.request;
  }
  return { get, invalidate };
}
