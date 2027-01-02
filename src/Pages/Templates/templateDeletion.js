import { doc, runTransaction } from "firebase/firestore";
import { auth, db } from "../../../Firebase";
import { COLLECTIONS } from "../../collections";
import { adminReadCache } from "../../Utils/adminReadCache.js";
import { adminSavedChanges } from "../../Utils/adminSavedChanges.js";
import { getAdminSession } from "../../Utils/adminSession";
import { adminWorkspaceKey } from "../../Utils/adminPageState.js";

// This is the exact set reviewed by the operator. A later change to a filter
// or the arrival of another matching template cannot add a target.
export function deleteSession() {
  const admin = getAdminSession();
  const uid = auth.currentUser?.uid;
  if (!uid || admin?.role !== "Master Admin") return null;
  return { uid, workspace: adminWorkspaceKey(admin) };
}

function sameSession(session) {
  const now = deleteSession();
  return !!session && !!now && session.uid === now.uid && session.workspace === now.workspace;
}

function version(value) {
  // Newly copied rows have a local JS Date until their next server read.
  if (value instanceof Date || value == null) return null;
  if (typeof value === "object") return [value.seconds, value.nanoseconds].join(".");
  return String(value);
}

function identity(row) {
  return JSON.stringify([
    row.MainType, row.Company, row.SelectType, row.Subtype, row.serial, row.Date,
    row.templateAccess || "free", row.Active, row.Launched, row.Showcase_url,
    row.bulkSourceSubtype, (row.GraphicsLink || []).length,
  ]);
}

export function reviewTemplates(rows) {
  const seen = new Set();
  return rows.map(row => {
    if (typeof row.id !== "string" || !row.id || row.id.includes("/") || seen.has(row.id)) {
      throw new Error("Invalid or duplicate template ID");
    }
    seen.add(row.id);
    return {
      id: row.id,
      mainType: row.MainType,
      company: row.Company,
      type: row.SelectType,
      subtype: row.Subtype,
      serial: row.serial,
      access: row.templateAccess || "free",
      graphics: row.GraphicsLink?.length || 0,
      date: row.Date,
      identity: identity(row),
      updated: version(row.updatedAt),
      created: version(row.createdAt),
    };
  });
}

function unchanged(entry, current) {
  return identity(current) === entry.identity &&
    (entry.updated == null || entry.updated === version(current.updatedAt)) &&
    (entry.created == null || entry.created === version(current.createdAt));
}

// Mirror the existing single-delete notifications without reserializing the
// template catalog for every ID. Storage and quality cleanup stay server-side.
function forgetTemplates(uid, ids) {
  if (!ids.length) return;
  const gone = new Set(ids);
  adminReadCache.invalidatePrefix(uid, "templates:" + COLLECTIONS.MLMTEMPLATE + ":company:");
  for (const name of [COLLECTIONS.MLMTEMPLATE, COLLECTIONS.TEMPLATEQUALITY]) {
    adminReadCache.change(uid, "collection:" + name, rows => rows.filter(row => !gone.has(row.id)));
    for (const id of gone) adminSavedChanges.remember(uid, name, id, null);
  }
}

export async function deleteReviewedTemplates(entries, session, signal, progress) {
  const result = { deleted: 0, missing: 0, changed: 0, completed: 0, failed: false };
  const check = () => {
    if (signal.aborted || !sameSession(session)) throw new Error("Delete session ended");
  };
  // Bound the payload even for templates containing many graphic links.
  const batchSize = 10;
  try {
    for (let start = 0; start < entries.length; start += batchSize) {
      check();
      const part = entries.slice(start, start + batchSize);
      const refs = part.map(entry => doc(db, COLLECTIONS.MLMTEMPLATE, entry.id));
      const batch = await runTransaction(db, async tx => {
        check();
        const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
        check();
        const deleted = [], missing = [];
        snapshots.forEach((snap, i) => {
          if (snap.id !== part[i].id) throw new Error("Unexpected template ID");
          if (!snap.exists()) missing.push(snap.id);
          else if (unchanged(part[i], snap.data())) {
            tx.delete(refs[i]);
            deleted.push(snap.id);
          }
        });
        return { deleted, missing };
      });
      const removed = [...batch.deleted, ...batch.missing];
      result.deleted += batch.deleted.length;
      result.missing += batch.missing.length;
      result.changed += part.length - removed.length;
      result.completed += part.length;
      if (sameSession(session)) forgetTemplates(session.uid, removed);
      progress({ ...result });
    }
  } catch {
    // Only transaction results that were acknowledged count as deleted.
    result.failed = true;
  }
  return result;
}
