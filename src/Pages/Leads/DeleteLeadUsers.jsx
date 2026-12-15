import { trackActivity } from "../../Utils/adminActivity.js";
import { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../../Firebase";

const call = httpsCallable(functions, "panelDeleteLeadUsers", { timeout: 250000 });
const plural = (n, term) => n + " " + term + (n === 1 ? "" : "s");

async function request(action, users, extra = {}) {
  const { data } = await call({ action, users, ...extra });
  if (data?.results?.length !== users.length || !users.every(({ id, mobile }, i) =>
    data.results[i]?.id === id && data.results[i]?.mobile === mobile)) {
    throw new Error("Unexpected response");
  }
  return data;
}

export default function DeleteLeadUsers({ selection, onClose, onDeleted }) {
  const dialog = useRef(null);
  const pending = useRef(false);
  const review = useRef(null);
  const [preview, setPreview] = useState(null);
  const [failure, setFailure] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState(null);
  const phrase = "DELETE " + selection.length;

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    // Keep the first request during React's development effect replay.
    review.current ??= request("preview", selection.map(({ id, mobile }) => ({ id, mobile })));
    let active = true;
    review.current.then(data => {
      if (active) setPreview(data);
    }).catch(error => {
      if (active) setFailure(error.code === "functions/permission-denied"
        ? "Only the Master Admin can delete accounts."
        : error.code === "functions/invalid-argument"
          ? "Check that each selected account has a valid 10-digit mobile number."
          : "Could not verify users. Nothing was deleted. Close and try again.");
    });
    return () => { active = false; el.close(); };
  }, [selection]);

  const rows = report || preview?.results || [];
  const blocked = rows.some(row => row.error || !row.version);
  const allowDelete = !!preview && !blocked && !report && !failure && !submitting;
  const profiles = rows.reduce((sum, row) => sum + (row.profiles || 0), 0);
  const success = report?.filter(row => row.deleted).length || 0;
  const outsidePage = selection.filter(row => !row.onPage).length;
  const activePlans = selection.filter(row => row.hasActiveSub).length;

  async function remove() {
    if (pending.current || !allowDelete || confirmation !== phrase) return;
    pending.current = true;
    setSubmitting(true);
    try {
      const users = rows.map(({ id, mobile, version }) => ({ id, mobile, version }));
      const { results } = await request("delete", users, { confirmation, expiresAt: preview.expiresAt });
      trackActivity("leadDelete", "leads", "", users.length);
      setReport(results);
      onDeleted(results.filter(row => row.deleted));
    } catch (error) {
      setFailure(error.code === "functions/failed-precondition"
        ? "Review expired. Close and review the selection again."
        : "Could not confirm the result. Refresh User Leads before trying again.");
    } finally {
      setSubmitting(false);
      pending.current = false;
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="lead-delete-title"
      onCancel={e => { e.preventDefault(); if (!pending.current) onClose(); }}
      className="m-auto w-[min(94vw,34rem)] max-h-[92dvh] rounded-2xl bg-white text-gray-900 shadow-2xl backdrop:bg-slate-950/50">
      <div className="flex max-h-[92dvh] flex-col">
        <div className="px-5 pt-5 pb-3 border-b border-gray-100">
          <h2 id="lead-delete-title" className="text-lg font-bold">
            {report ? "Deletion results" : "Delete selected users?"}
          </h2>
          <p className="mt-1 text-sm text-gray-600" role="status">
            {report ? success + " of " + report.length + " accounts deleted."
              : submitting ? "Deleting selected accounts… Keep this window open."
              : !preview ? (failure ? "Review unavailable" : "Checking accounts and profiles…")
              : plural(rows.length, "user") + " · " + plural(profiles, "MLM profile")}
          </p>
        </div>
        <div className="overflow-y-auto px-5 py-3 text-sm">
          {!report && !failure && (
            <>
              <p className="text-gray-700">This permanently removes each login, user record, all linked MLM profiles, lead notes and pending sign-in links.</p>
              <p className="mt-2 text-gray-600">Payment and plan records, video requests and stored files are kept.</p>
              {(outsidePage > 0 || activePlans > 0) && (
                <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                  {outsidePage > 0 && <p>Selected outside this page: {outsidePage}</p>}
                  {activePlans > 0 && <p>Selected with active plans: {activePlans}</p>}
                </div>
              )}
            </>
          )}
          {rows.length > 0 && (
            <ul className="my-2 divide-y divide-gray-100">
              {rows.map((row, i) => (
                <li key={row.id} className="py-2 flex flex-wrap justify-between items-center gap-1">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold break-words">{row.name || selection[i].name}</p>
                    <p className="text-gray-600 text-xs">{row.mobile}{selection[i].hasActiveSub && " · Active plan"}</p>
                  </div>
                  {row.error ? <p className="w-full text-xs text-red-700">{row.error}</p>
                    : report ? <span className="text-emerald-700 font-semibold text-xs">Deleted</span>
                    : <span className="text-xs text-gray-600">{plural(row.profiles, "profile")}</span>}
                </li>
              ))}
            </ul>
          )}
          {failure && <p role="alert" className="text-red-700 font-medium mt-2">{failure}</p>}
          {preview && blocked && !report && <p role="alert" className="text-red-700">Nothing deleted. Uncheck the flagged users and review again.</p>}
          {report && success < report.length && <p role="alert" className="text-amber-800">Refresh User Leads and review the flagged accounts before retrying.</p>}
        </div>
        <div className="border-t border-gray-200 bg-gray-50 px-5 py-4">
          {(allowDelete || submitting) && (
            <label className="block text-sm text-gray-800 mb-3">
              Type <strong className="font-mono">{phrase}</strong> to confirm. This cannot be undone.
              <input value={confirmation} onChange={e => setConfirmation(e.target.value)} disabled={submitting}
                autoComplete="off" spellCheck={false}
                className="mt-2 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-base focus:outline-violet-600" />
            </label>
          )}
          <div className="flex justify-end items-center gap-2">
            <button type="button" onClick={onClose} disabled={submitting}
              className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-sm font-semibold hover:bg-gray-100 disabled:opacity-50">
              {report ? "Done" : failure ? "Close" : "Cancel"}
            </button>
            {!report && !failure && (
              <button type="button" onClick={remove} disabled={!allowDelete || confirmation !== phrase}
                className="px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed">
                {submitting ? "Deleting…" : "Delete " + plural(selection.length, "user")}
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
