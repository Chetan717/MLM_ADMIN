import { useEffect, useRef, useState } from "react";
import { TrashBin } from "@gravity-ui/icons";
import { useActiveAdminTab } from "../../Context/AdminTabContext.js";
import { useAdminDeleteGuard } from "../../Utils/AdminDeleteGuard";
import { deleteReviewedTemplates, deleteSession, reviewTemplates } from "./templateDeletion.js";

const danger = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed dark:text-red-300 dark:hover:bg-red-950/40 dark:border-red-900";

function Confirmation({ plan, companiesMap, close, confirmed }) {
  const dialog = useRef(null);
  const busy = useRef(false);
  const controller = useRef(null);
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState(null);
  const { requestDelete, BlockedToast } = useAdminDeleteGuard();
  const count = plan.rows.length;
  const companyCount = new Set(plan.rows.map(t => t.company)).size;
  const subtypeCount = new Set(plan.rows.map(t => t.subtype)).size;
  const graphics = plan.rows.reduce((n, t) => n + t.graphics, 0);
  const ready = typed.trim() === String(count) && count > 0;
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => { controller.current?.abort(); node.close(); };
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (busy.current || !ready) return;
    busy.current = true;
    const task = new AbortController();
    controller.current = task;
    setProgress({ completed: 0 });
    let result;
    await requestDelete(async () => {
      result = await deleteReviewedTemplates(plan.rows, plan.session, task.signal, setProgress);
    });
    if (!task.signal.aborted) confirmed(result || { failed: true, completed: 0, deleted: 0 });
  }

  return (
    <dialog ref={dialog} aria-labelledby="delete-template-title"
      onCancel={e => { e.preventDefault(); if (!busy.current) close(); }}
      className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-2xl bg-white text-gray-900 shadow-2xl backdrop:bg-black/50 dark:bg-gray-900 dark:text-gray-100">
      <form onSubmit={submit} className="flex max-h-[92dvh] flex-col overflow-y-auto">
        <header className="space-y-2 p-4 sm:p-5 [@media(max-height:500px)]:space-y-0.5 [@media(max-height:500px)]:py-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-300">
            <TrashBin className="h-4 w-4" /> {plan.all ? "All filtered results · All pages" : "Selected templates only"}
          </div>
          <h2 id="delete-template-title" className="text-xl font-bold">
            Delete {count} {plan.rows[0].mainType} template{count === 1 ? "" : "s"}?
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {plan.rows[0].mainType === "MLM" && <strong>{companyCount} {companyCount === 1 ? "company" : "companies"} · </strong>}
            {subtypeCount} subtype{subtypeCount === 1 ? "" : "s"} · {graphics} graphics links
          </p>
          {plan.all && plan.selected > 0 && plan.selected < count && (
            <p className="rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-900">
              This includes {count - plan.selected} unchecked templates. Cancel and use Delete selected to keep them.
            </p>
          )}
        </header>
        <ul className="min-h-24 flex-1 divide-y divide-gray-100 overflow-y-auto border-y border-gray-200 bg-gray-50/60 px-4 dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-800/40">
          {plan.rows.map(t => (
            <li key={t.id} className="flex items-start gap-3 py-2.5">
              <span className="shrink-0 rounded-md bg-violet-100 px-2 py-1 text-xs font-semibold text-violet-800">#{t.serial || "—"}</span>
              <div className="min-w-0 max-w-full flex-1 [overflow-wrap:anywhere]">
                <p className="text-sm font-semibold">{t.subtype || "(No subtype)"}</p>
                <p className="text-xs leading-5 text-gray-600 dark:text-gray-300">
                  {t.mainType === "MLM" && <>{companiesMap?.[t.company] || t.company || "Unknown company"} · </>}
                  {(t.type || "Template").replaceAll("_", " ")} · {t.access}{t.date ? " · " + t.date : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <footer className="space-y-3 p-4 sm:p-5 [@media(max-height:500px)]:space-y-1 [@media(max-height:500px)]:py-2">
          {progress ? (
            <div role="status" className="space-y-2 text-sm">
              <p>Checking and deleting templates · {progress.completed} of {count} reviewed</p>
              <progress value={progress.completed} max={count} className="w-full accent-red-600" />
            </div>
          ) : (
            <>
              <label className="flex flex-wrap items-center gap-3 text-sm">
                <span className="flex-1">This cannot be undone. Type <strong>{count}</strong> to confirm.</span>
                <input type="text" aria-label="Confirm template count" autoComplete="off" inputMode="numeric"
                  value={typed} onChange={e => setTyped(e.target.value)}
                  className="w-24 rounded-lg border border-gray-300 bg-white px-3 py-2 text-center font-bold focus:ring-2 focus:ring-red-300 dark:border-gray-600 dark:bg-gray-800" />
              </label>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={close} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold dark:border-gray-700">Cancel</button>
                <button type="submit" disabled={!ready} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40">
                  Delete {count} template{count === 1 ? "" : "s"}
                </button>
              </div>
            </>
          )}
        </footer>
        {BlockedToast}
      </form>
    </dialog>
  );
}

export default function TemplateBulkDelete({ matching, selectedIds, companiesMap, filtered, disabled, onComplete }) {
  const [plan, setPlan] = useState(null);
  const active = useActiveAdminTab();
  const selected = matching.filter(row => selectedIds.has(row.id));
  const open = all => {
    const rows = all ? matching : selected;
    const session = deleteSession();
    if (disabled || !active || !session || !rows.length || (all && !filtered)) return;
    try {
      setPlan({ all, session, selected: selected.length, rows: reviewTemplates(rows) });
    } catch {
      onComplete(null, "Could not verify the template IDs. Refresh the list and try again.");
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={danger} disabled={disabled || !selected.length} onClick={() => open(false)}>
        <TrashBin className="h-4 w-4" /> Delete selected ({selected.length})
      </button>
      <button type="button" className={danger} disabled={disabled || !filtered || !matching.length} onClick={() => open(true)}>
        Delete all filtered ({matching.length})
      </button>
      <span className="text-xs text-gray-500 dark:text-gray-400">
        {filtered ? "Filtered actions include every matching page." : "Apply a filter to delete all matches."}
      </span>
      {plan && active && (
        <Confirmation plan={plan} companiesMap={companiesMap} close={() => setPlan(null)}
          confirmed={result => { setPlan(null); onComplete(plan, result); }} />
      )}
    </div>
  );
}
