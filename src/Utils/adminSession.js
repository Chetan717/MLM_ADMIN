import { adminReadCache } from "./adminReadCache.js";
import { adminSavedChanges } from "./adminSavedChanges.js";
import { adminWorkspaceKey } from "./adminPageState.js";
import { reportWindow } from "./scaleReads.mjs";
let session = null;
export function setAdminSession(value) {
  if (adminWorkspaceKey(session) !== adminWorkspaceKey(value)) {
    reportWindow.reset();
    adminReadCache.clear();
    adminSavedChanges.clear();
  }
  session = value;
}
export function getAdminSession() { return session; }
export function clearAdminSession() { session = null; reportWindow.reset(); adminReadCache.clear(); adminSavedChanges.clear(); }
