import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import {
  collection,
  doc,
  DocumentReference,
  getDocsFromServer,
  query,
  refEqual,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { auth, db } from '../../../../Firebase';
import { COLLECTIONS } from '../../../collections';
import { adminWorkspaceKey } from '../../../Utils/adminPageState.js';
import { getAdminSession } from '../../../Utils/adminSession';
import { readAdminCompanies, rememberTemplateChange } from '../../../Utils/adminTemplateReads';
import { uploadTemplateAssetToR2 } from '../../../Utils/r2Upload';
import BulkWorkspace from './BulkWorkspace';

function canUpload(session) {
  if (!session?.uid || session.uid !== auth.currentUser?.uid || !session.role) return false;
  return (
    session.role === 'Master Admin' ||
    (Array.isArray(session.assigntab) &&
      session.assigntab.some((tab) => tab === 'templates' || tab === 'templates_operation'))
  );
}

// Firestore can return map keys in a different order. Arrays (including
// GraphicsLink) are ordered, and timestamps must retain nanosecond precision.
function sameValue(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, i) => sameValue(value, b[i]))
    );
  }
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof DocumentReference) return refEqual(a, b);
  if (typeof a.isEqual === 'function') return a.isEqual(b);
  if (a instanceof Date) return a.getTime() === b.getTime();
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && sameValue(a[k], b[k]))
  );
}

function adminApi(navigate, uid, workspace) {
  // After a successful local save the cache has JS Dates instead of server
  // timestamps. Only those two estimated values may differ on the next read.
  const localRows = new WeakSet();
  function matches(current, preview) {
    if (!current || !preview || !localRows.has(preview)) return sameValue(current, preview);
    return sameValue(current, { ...preview, updatedAt: current.updatedAt, createdAt: current.createdAt });
  }
  const authorized = () => {
    const session = getAdminSession();
    return canUpload(session) && session.uid === uid && adminWorkspaceKey(session) === workspace;
  };
  function checkAccess() {
    if (!authorized())
      throw new Error('Admin session or template permissions changed. Reopen Bulk Upload.');
  }

  return {
    uid,
    matches,
    back: () => navigate('/templates'),
    edit: (id) => navigate('/templates/edit/' + encodeURIComponent(id)),
    async companies() {
      checkAccess();
      const rows = await readAdminCompanies();
      checkAccess();
      return rows.map((row) => ({ id: row.id, name: row.name || row.companyName || row.id }));
    },
    async lookup({ MainType, SelectType, Company, Date: date }) {
      checkAccess();
      if (!['MLM', 'General'].includes(MainType) || !SelectType) {
        throw new Error('Choose the main type and template type.');
      }
      const filters = [where('MainType', '==', MainType), where('SelectType', '==', SelectType)];
      if (MainType === 'MLM') {
        if (!Company) throw new Error('Choose a company.');
        filters.push(where('Company', '==', Company));
      } else if (SelectType === 'Festival' || SelectType === 'Trending') {
        if (!date) throw new Error('Choose a date for this template type.');
        filters.push(where('Date', '==', date));
      }
      const snapshot = await getDocsFromServer(query(collection(db, COLLECTIONS.MLMTEMPLATE), ...filters));
      checkAccess();
      return snapshot.docs.map((row) => ({ ...row.data(), id: row.id }));
    },
    async put(asset) {
      checkAccess();
      const url = await uploadTemplateAssetToR2(asset);
      checkAccess();
      return url;
    },
    async save(id, before, fields) {
      checkAccess();
      if (typeof id !== 'string' || !id || id.includes('/')) throw new Error('Invalid template ID.');
      const target = doc(db, COLLECTIONS.MLMTEMPLATE, id);
      const creating = before == null;
      const changes = { ...fields };
      delete changes.id;
      delete changes.createdAt;
      delete changes.updatedAt;

      const saved = await runTransaction(db, async (transaction) => {
        checkAccess();
        const snapshot = await transaction.get(target);
        checkAccess();
        const current = snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } : null;
        if (creating ? current !== null : !matches(current, before)) {
          throw new Error('Template changed since preview. Review a fresh preview before uploading again.');
        }
        const update = { ...changes, updatedAt: serverTimestamp() };
        if (creating) transaction.set(target, { ...update, createdAt: serverTimestamp() });
        else transaction.update(target, update);
        const now = new Date();
        return { ...(current || { createdAt: now }), ...changes, updatedAt: now, id };
      });

      localRows.add(saved);
      // A late commit must never populate a different signed-in user's cache.
      if (authorized()) {
        const cacheRow = { ...saved };
        delete cacheRow.id;
        rememberTemplateChange(id, cacheRow, creating ? 'added' : 'updated');
      }
      return saved;
    },
  };
}

export default function BulkUpload() {
  const navigate = useNavigate();
  const session = getAdminSession();
  const uid = session?.uid;
  const workspace = adminWorkspaceKey(session);
  // App.jsx remounts the entire workspace if account or permissions change.
  const [api] = useState(() => adminApi(navigate, uid, workspace));
  return canUpload(session) ? <BulkWorkspace api={api} /> : <Navigate to="/templates" replace />;
}
