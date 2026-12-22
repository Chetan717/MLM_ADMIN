import { useFiveRows } from "../../components/FiveRows";
import {alerts} from "../../Utils/cloudAlerts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAdminAuth } from "../../Auth/AdminAuthContext";
import PushComposer from "./PushComposer";

const when = (value) => (value ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST" : "—");

const messageOf = (error) =>
  String(error?.message || "Request could not be completed.")
    .replace(/^Firebase(?:Error)?:?\s*/i, "")
    .replace(/functions\/[a-z-]+\)?\.?/gi, "")
    .trim();

export default function Notifications() {
  const { session } = useAdminAuth();

  const [overview, setOverview] = useState({
    deviceCount: 0,
    campaigns: [],
  });

  const [changing, setChanging] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [status, setStatus] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);

    try {
      const result = await alerts("panelPushOverview")({});

      setOverview({...result.data, campaigns:result.data.campaigns || []});

      setSelected(
        (previous) =>
          new Set(
            [...previous].filter((id) =>
              (result.data.campaigns || []).some((item) => item.id === id),
            ),
          ),
      );
      return result.data;
    } catch (error) {
      setStatus({
        type: "error",
        text: messageOf(error),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const switchPush = async action => {
    if (changing || loading) return;
    if (action === "live" && !window.confirm("I received the test on my phone. Enable all saved schedules and allow broadcasts?")) return;
    if (action === "pause" && !window.confirm("Pause new broadcasts and schedules? A send already in progress may finish.")) return;
    try {
      setChanging("Working…");
      if (action === "import") {
        let done = false;
        while (!done) {
          const {data} = await alerts("import")({});
          done = data.done;
          setChanging("Checked " + (data.scanned ?? data.total) + " records…");
        }
      } else await alerts(action)({confirmed:action==="live"});
      setStatus({type:"ok",text: action==="import" ? "Import finished. Send a test to one account." : action==="live" ? "Firebase broadcasts enabled." : "New broadcasts paused."});
    } catch(e) { setStatus({type:"error", text:messageOf(e)}); }
    finally { await load(); setChanging(""); }
  };

  const canNotify =
    session?.role === "Master Admin" ||
    (session?.assigntab || []).includes("notifications");

  const canDeleteHistory = session?.role === "Master Admin";

  useEffect(() => {
    if (canNotify) void load();
  }, [load, canNotify]);

  const history = useFiveRows(overview.campaigns || []);
  const allSelected = useMemo(
    () =>
      history.rows.length > 0 &&
      history.rows.every((item) => selected.has(item.id)),
    [history.rows, selected],
  );

  if (!canNotify) {
    return (
      <div className="p-8">
        <h1 className="text-2xl font-bold">Access denied</h1>
        <p className="mt-2 text-gray-500">
          Notification permission is required.
        </p>
      </div>
    );
  }

  const remove = async (clearAll) => {
    const count = clearAll ? overview.campaigns.length : selected.size;

    if (!count) return;

    const prompt = clearAll
      ? "Clear the complete notification history? This cannot be undone."
      : `Delete ${count} selected notification record${count === 1 ? "" : "s"}?`;

    if (!window.confirm(prompt)) return;

    setDeleting(true);
    setStatus(null);

    try {
      const result = await alerts("panelDeletePushCampaigns",
      )({
        clearAll,
        campaignIds: clearAll ? [] : [...selected],
      });

      setSelected(new Set());

      setStatus({
        type: "ok",
        text: `${result.data.deletedCount} notification record${result.data.deletedCount === 1 ? "" : "s"} deleted.`,
      });

      await load();
    } catch (error) {
      setStatus({
        type: "error",
        text: messageOf(error),
      });
    } finally {
      setDeleting(false);
    }
  };

  const toggle = (id) => {
    setSelected((previous) => {
      const next = new Set(previous);

      if (next.has(id)) next.delete(id);
      else next.add(id);

      return next;
    });
  };

  const toggleAll = () => {
    setSelected(previous => {
      const next = new Set(previous);
      for (const item of history.rows) {
        if (allSelected) next.delete(item.id); else next.add(item.id);
      }
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-6xl p-5 md:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">App Notifications</h1>

        <p className="text-sm text-gray-500">
          Registered devices: <b>{loading ? "…" : overview.deviceCount}</b>
        </p>
      </div>

      {overview.fb && <section className="mb-5 rounded-2xl border border-violet-200 bg-violet-50 p-4 text-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><div className="text-xs font-bold uppercase tracking-wider text-violet-700">Firebase push</div>
            <h2 className="mt-1 font-bold">{overview.fb.live ? "Live" : overview.fb.done ? "Test only" : "Import devices and schedules"}</h2>
            <p className="mt-1 text-sm">{overview.fb.live ? "Manual sends and enabled schedules are active." : !overview.fb.done ? "Keep the updated Worker active during import. No messages will be sent." : "Send a one-account test. Confirm delivery on the phone before going live."}</p>
          </div>
          {canDeleteHistory && <button type="button" disabled={loading||!!changing||(overview.fb.done&&!overview.fb.live&&!overview.fb.canActivate)}
            onClick={()=>switchPush(!overview.fb.done?"import":overview.fb.live?"pause":"live")}
            className="rounded-xl bg-violet-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">
            {changing || (!overview.fb.done ? (overview.fb.scanned ? "Resume import" : "Import devices & schedules") : overview.fb.live ? "Pause broadcasts" : "Confirm delivery & go live")}
          </button>}
        </div>
      </section>}
      {status && <p role="status" className={`mb-4 rounded-xl p-3 text-sm ${status.type === "ok" ?
        "bg-green-50 text-green-900" : "bg-red-50 text-red-800"}`}>{status.text}</p>}
      <div className="grid gap-6 lg:grid-cols-[1fr_.95fr]">
        <PushComposer overview={overview} reload={load} report={setStatus} loading={loading||!!changing} />
        <section className="min-w-0">
          <button type="button" disabled={loading} onClick={load}
            className="mb-3 text-sm font-semibold text-violet-600">Refresh status</button>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                aria-label="Select this page"
                checked={allSelected}
                onChange={toggleAll}
                disabled={!overview.campaigns.length || deleting}
              />
              <h2 className="font-bold">Recent notifications</h2>
            </div>

            {canDeleteHistory && (
              <div className="flex gap-2">
                <button
                  onClick={() => remove(false)}
                  disabled={!selected.size || deleting}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-bold text-red-600 disabled:opacity-40"
                >
                  Delete selected ({selected.size})
                </button>

                <button
                  onClick={() => remove(true)}
                  disabled={!overview.campaigns.length || deleting}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                >
                  Clear All
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            {history.rows.map((item) => (
              <article
                key={item.id}
                className={`rounded-2xl border bg-white p-4 dark:border-gray-800 dark:bg-gray-900 ${
                  selected.has(item.id) ? "ring-2 ring-violet-500" : ""
                }`}
              >
                <div className="flex gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.title}`}
                    checked={selected.has(item.id)}
                    onChange={() => toggle(item.id)}
                    disabled={deleting}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-3">
                      <b className="truncate">{item.title}</b>

                      <span className="whitespace-nowrap text-xs text-gray-400">
                        {when(item.createdAt)}
                      </span>
                    </div>

                    <p className="mt-2 text-sm">{item.body}</p>

                    {item.imageUrl && (
                      <img
                        src={item.imageUrl}
                        alt="Notification image"
                        loading="lazy"
                        className="mt-3 max-h-44 w-full rounded-lg bg-gray-100 object-contain dark:bg-gray-950"
                      />
                    )}

                    <p className="mt-2 text-xs text-gray-500">
                      {item.scheduleId ? "Daily · " + item.scheduledTime + " IST" : item.testOnly ? "Test" : "Manual"} · {item.designLabel || (item.url?.includes("pushTemplate") ? "Editor" : "Home")}
                      <br />{item.status || "Accepted"} · {item.accepted}/{item.targeted} accepted
                      {!!item.rejected && ` · ${item.rejected} rejected`}
                      {!!item.unknown && ` · ${item.unknown} unconfirmed`}
                    </p>
                  </div>
                </div>
              </article>
            ))}

            {!loading && !overview.campaigns.length && (
              <p className="rounded-2xl border border-dashed p-8 text-center text-gray-500 dark:border-gray-800">
                No recent notifications.
              </p>
            )}

            {loading && (
              <p className="p-8 text-center text-gray-400">Loading…</p>
            )}
          </div>
          {history.nav}
        </section>
      </div>
    </div>
  );
}
