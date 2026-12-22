import { getFunctions, httpsCallable } from "firebase/functions";
import { app, auth } from "../../Firebase";
// Public Worker URL only. Never put provider keys in Vite variables.
const base = String(import.meta.env.VITE_ALERTS_URL || "")
  .trim()
  .replace(/\/+$/, "");
async function post(name, body, type, timeout, anonymous) {
  if (!/^https:\/\/[^/]+$/.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base))
    throw new Error("Configure VITE_ALERTS_URL before building.");
  const token = anonymous ? "" : await auth.currentUser?.getIdToken();
  if (!anonymous && !token) throw new Error("Please sign in again.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout || 45000);
  try {
    const res = await fetch(base + "/" + name, {
      method: "POST",
      headers: { "Content-Type": type, ...(token ? { Authorization: "Bearer " + token } : {}) },
      body,
      signal: controller.signal,
      credentials: "omit",
      redirect: "error",
    });
    const result = await res.json().catch(() => null);
    if (!res.ok || !result || result.error) {
      throw Object.assign(new Error(result?.error?.message || "Alert service HTTP " + res.status), {
        code: "functions/" + (result?.error?.code || "unavailable"),
      });
    }
    return result;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("The request timed out. Check history before retrying.");
    if (e instanceof TypeError)
      throw new Error(
        "Cannot reach the alert service. Check your connection, Worker URL and allowed origins.",
      );
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
const firebaseActions = new Set(["panelSendPushNotification","panelPushOverview","panelSavePushSchedule","panelDeletePushCampaigns","panelPushDesigns","panelPushCompanies","import","live","pause"]);
const firebasePush = getFunctions(app, "asia-south1");
export const alerts =
  (name, options = {}) =>
  (data = {}) => {
    if (firebaseActions.has(name)) {
      const input = name === "panelSendPushNotification" ? {testOnly:false,...data} : data;
      return httpsCallable(firebasePush,"panelFirebasePush",{timeout:options.timeout||90000})({action:name,input});
    }
    return post(
      name,
      JSON.stringify({ data }),
      "application/json",
      options.timeout,
      name === "syncCustomerPushDevice" && data.remove === true,
    );
  };

export async function alertUpload(path, blob, type, progress) {
  const name = path === "notifications/media" ? "panelPushUpload" : "panelPopupUpload";
  progress?.(5);
  const result = await post(name, blob, type, 90000, false);
  progress?.(100);
  return result.data.publicUrl;
}
