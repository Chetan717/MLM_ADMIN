function pushCode(value) {
  return /^(UNAUTHORIZED|PUSH_TOO_MANY_EXPERIENCE_IDS|PUSH_TOO_MANY_NOTIFICATIONS|PUSH_TOO_MANY_RECEIPTS|PUSH_TOO_MANY_REQUESTS|PUSH_VALIDATION_ERROR|VALIDATION_ERROR|DeviceNotRegistered|MessageTooBig|MessageRateExceeded|MismatchSenderId|InvalidCredentials|InvalidProviderToken|UNREGISTERED|SENDER_ID_MISMATCH|INVALID_ARGUMENT|QUOTA_EXCEEDED|THIRD_PARTY_AUTH_ERROR|UNAVAILABLE|INTERNAL)$/.test(
    value,
  )
    ? value
    : "";
}
async function expo(env, path, body) {
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  const token = String(env.EXPO_ACCESS_TOKEN || "")
    .trim()
    .replace(/^(['"])(.*)\1$/, "$2")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (token) headers.Authorization = "Bearer " + token;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch("https://exp.host/--/api/v2/push/" + path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
      redirect: "manual",
    });
    const json = await res.json().catch(() => null);
    const err = json?.errors?.[0];
    const code = pushCode(err?.code);
    if (
      !res.ok ||
      !json?.data ||
      (path === "send"
        ? !Array.isArray(json.data)
        : typeof json.data !== "object" || Array.isArray(json.data))
    ) {
      const issue =
        "Expo HTTP " +
        res.status +
        " " +
        (code || (!json ? "non-JSON" : res.ok ? "missing data" : "request failed"));
      throw Object.assign(Error(issue), {
        issue,
        rejected: [400, 401, 403, 404, 413, 422, 429].includes(res.status),
        groups: res.status === 400 && code === "PUSH_TOO_MANY_EXPERIENCE_IDS" ? err.details : null,
      });
    }
    return json.data;
  } catch (e) {
    if (e.issue) throw e;
    const issue = ctrl.signal.aborted ? "Expo timeout" : "Expo network error";
    throw Object.assign(Error(issue), { issue });
  } finally {
    clearTimeout(timer);
  }
}
async function sendExpoPage(env, messages, note, split = true) {
  try {
    return await expo(env, "send", messages);
  } catch (e) {
    // Only a definite, entire HTTP 400 rejection with an exact token partition is safe to regroup.
    if (split && e.groups && typeof e.groups === "object") {
      const groups = Object.values(e.groups);
      const ids = new Map(messages.map((m, i) => [m.to, i]));
      const all = groups.flat();
      if (
        groups.length >= 2 &&
        groups.length <= 4 &&
        groups.every((g) => Array.isArray(g) && g.length) &&
        ids.size === messages.length &&
        all.length === messages.length &&
        new Set(all).size === all.length &&
        all.every((t) => ids.has(t))
      ) {
        const out = [];
        for (const group of groups) {
          const rows = await sendExpoPage(
            env,
            group.map((t) => messages[ids.get(t)]),
            note,
            false,
          );
          group.forEach((t, i) => (out[ids.get(t)] = rows[i]));
        }
        return out;
      }
    }
    note(e.issue || "Expo transport");
    return messages.map(() => (e.rejected ? { status: "error", diagnosed: true } : null));
  }
}

module.exports = { sendExpoPage, expo, pushCode };
