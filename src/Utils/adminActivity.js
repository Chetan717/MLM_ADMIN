import { events, pages } from "../../Cloudflare/src/activityCatalog.js";

let current;
let sessionEvent = "login";
export function noteUnlock() { sessionEvent = "unlock"; }
export function canViewActivity(session) {
  return !!session?.id && session.actorType === "owner" &&
    session.role === "Master Admin" && session.ownerAdminId === session.id;
}

function endpoint() {
  const base = (import.meta.env.VITE_TASK_API_URL || "").trim().replace(/\/+$/, "");
  if (!base) throw new Error("Set VITE_TASK_API_URL to the Cloudflare Worker URL.");
  return base + "/activity";
}
export async function readActivity(user, params, signal) {
  if (!user) throw new Error("Please sign in again.");
  // Include edits made just before opening the feed without polling.
  if (current?.user === user && !params.before && !params.people) {
    void flushActivity();
    await Promise.allSettled(current.sending);
    if (signal?.aborted) return;
  }
  const headers = { Authorization: "Bearer " + await user.getIdToken() };
  const result = await fetch(endpoint()+"?"+new URLSearchParams(params), {headers,signal,cache:"no-store"});
  if (!result.ok) throw new Error(result.status === 403 ? "Master Admin access required." :
    "Activity log unavailable. Check the Worker and D1 migration.");
  const data = await result.json();
  if (!Array.isArray(data.items)) throw new Error("Check the activity endpoint.");
  return data;
}

function key() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

async function send(user, rows) {
  try {
    const url = endpoint();
    const headers = {Authorization:"Bearer "+await user.getIdToken(), "Content-Type":"application/json"};
    const body = JSON.stringify(rows);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(url, {method:"POST",body,headers,keepalive:true});
        if (r.ok) return;
        if (r.status < 500 || attempt) break;
      } catch { if (attempt) break; }
      await new Promise(resolve => setTimeout(resolve, 800));
    }
    console.warn("Activity recording unavailable. Check the Cloudflare Worker.");
  } catch { console.warn("Could not send admin activity."); }
}

export function flushActivity() {
  const state = current;
  if (!state) return;
  clearTimeout(state.timer);
  state.timer = null;
  if (!state.pending.length) return;
  const pending = send(state.user, state.pending.splice(0));
  state.sending.add(pending);
  return pending.finally(() => state.sending.delete(pending));
}

export function trackActivity(event, section, title = "", amount = 1) {
  try {
    const state = current;
    if (!state || !Object.hasOwn(events,event) || !Object.hasOwn(pages,section)) return;
    const row = {event,section,key:key()};
    if (typeof title === "string" && title && !/:\/\/|@|\d{8}/.test(title)) row.detail = title.trim().slice(0,90);
    if (Number.isSafeInteger(amount) && amount > 1) row.amount = Math.min(100000,amount);
    state.pending.push(row);
    if (state.pending.length >= 12) void flushActivity();
    else state.timer ??= setTimeout(flushActivity, 400);
  } catch { /* Telemetry must never interrupt business operations. */ }
}

export function startActivity(user) {
  if (!user) return () => {};
  const state = {user, pending:[], timer:null, sending:new Set()};
  current = state;
  // Defer until after React's development-only mount and cleanup.
  const startup = setTimeout(() => {
    if (current !== state) return;
    trackActivity(sessionEvent, "session");
    sessionEvent = "login";
  }, 0);
  const hidden = () => { if (document.hidden) void flushActivity(); };
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", flushActivity);
  return () => {
    clearTimeout(startup);
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", flushActivity);
    if (current === state) { void flushActivity(); current = null; }
  };
}

export function currentSection(path = window.location.pathname) {
  const slug = path.split("/")[1];
  return !slug ? "dashboard" : slug === "dashboard" ? "templates" : slug;
}
