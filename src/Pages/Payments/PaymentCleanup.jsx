import { trackActivity } from "../../Utils/adminActivity.js";
import { useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../../Firebase";

const cleanup = httpsCallable(functions, "panelPaymentOverview");
const inputClass = "rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2";
const buttonClass = "rounded-xl border px-4 py-2 font-semibold disabled:opacity-50";
const indiaDate = ms => new Date(ms + 330 * 60000).toISOString().slice(0, 10);

export default function PaymentCleanup({ onCleared }) {
  const [mode, setMode] = useState("test");
  const [before, setBefore] = useState("");
  const [page, setPage] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const phrase = "CLEAR " + mode.toUpperCase();

  function reset() {
    setPage(null);
    setCursor(null);
    setMessage("");
    setConfirmation("");
  }
  async function run(action, nextCursor) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      const { data } = await cleanup({ action, mode, before, cursor: nextCursor,
        ...(action === "clear" ? { preview: page.preview, confirmation } : {}) });
      if (action === "clear") trackActivity("cleanup", "payments");
      setCursor(nextCursor);
      setPage(data);
      setConfirmation("");
      if (action === "clear") {
        setMessage(data.cleared + " unpaid order(s) cleared in " + mode.toUpperCase() + ".");
        await onCleared();
      }
    } catch (error) {
      setPage(null);
      setConfirmation("");
      setMessage(error?.message || "Request failed. Preview again to check the current batch.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <details className="rounded-2xl border border-gray-200 dark:border-gray-700 p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Clear old unpaid orders</summary>
      <p className="my-3 text-gray-500">Failed and expired orders only. The cutoff uses India time.
        Orders with recent activity, scheduled checks, payment evidence or open reviews are protected.
        A recovery record is kept for late payments and duplicate retries.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">Payment mode
          <select className={inputClass} disabled={busy} value={mode}
            onChange={event => { reset(); setMode(event.target.value); }}>
            <option value="test">Test</option><option value="live">Live</option>
          </select>
        </label>
        <label className="grid gap-1">Before date (IST)
          <input className={inputClass} type="date" value={before} max={indiaDate(Date.now())}
            disabled={busy} onChange={event => { reset(); setBefore(event.target.value); }} />
        </label>
        <button type="button" className={buttonClass} disabled={!before || busy}
          onClick={() => run("preview", cursor)}>Preview batch</button>
      </div>
      {page?.preview && <div className="mt-4 space-y-3">
        <p><strong>{mode.toUpperCase()}</strong> · Before {before} · {page.examined} examined · {page.eligible} eligible · {page.skipped} protected</p>
        {page.eligible > 0 && <>
          <ul className="max-h-48 overflow-auto space-y-1" aria-label="Orders in this batch">
            {page.items.map(row => <li key={row.id} className="break-all">
              {indiaDate(row.createdAtMs)} · {row.status} · <code>{row.id}</code>
            </li>)}
          </ul>
          <label className="grid gap-1">Type {phrase} to clear these {page.eligible} orders
            <input className={inputClass} autoComplete="off" value={confirmation} disabled={busy}
              onChange={event => setConfirmation(event.target.value)} />
          </label>
          <button type="button" className={buttonClass + " bg-red-700 text-white"} disabled={busy || confirmation !== phrase}
            onClick={() => run("clear", cursor)}>Clear {page.eligible} {mode} orders</button>
        </>}
      </div>}
      {page?.next && <button type="button" className={buttonClass + " mt-3"} disabled={busy}
        onClick={() => run("preview", page.next)}>Preview next batch</button>}
      <p role="status" aria-live="polite" className="mt-2">{busy ? "Checking orders…" : message}</p>
    </details>
  );
}
