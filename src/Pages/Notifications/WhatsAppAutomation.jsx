import { useFiveRows } from "../../components/FiveRows";
import { alerts } from "../../Utils/cloudAlerts";
import { useState, useEffect } from "react";

const call = alerts("panelWhatsApp", { timeout: 175000 });
const labels = {
  incomplete: "Profile completion reminder",
  payment: "Payment confirmation",
  video: "Video ready",
  inactive: "Inactive customer",
  signup: "Account created",
  profile: "Company profile created",
  activated: "Membership activated",
  early: "Before expiry",
  last: "Last active day",
  design: "New template added",
};
const hints = {
  incomplete: "After signup if no company profile exists. Minimum 5 minutes.",
  payment: "Verified live payment only. Check for overlap with membership activation.",
  video: "Live request ready for review. Checked every five minutes.",
  inactive: "Opted-in customers only. Minimum 60 minutes. Default 2 days.",
  signup: "Once after signup OTP verification",
  profile: "New company profiles only",
  activated: "Verified live purchases only",
  early: "9 AM India time",
  last: "9 AM IST or earlier for morning expiry",
  design: "Manual after save · only customers who opted in to new designs",
};
const terms = {
  name: "Customer name",
  app: "MLMLIVE",
  design: "New design name",
  link: "App or design link",
  company: "Company name",
  plan: "Plan name",
  service: "Service",
  expiry: "Last active date",
  expiryTime: "Expiry time (IST)",
  amount: "Paid amount (₹, digits only)",
  start: "Start date",
};
const time = (ms) =>
  ms
    ? new Date(ms).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      }) + " IST"
    : "Not synced";
const input =
  "min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
const button =
  "rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50 hover:bg-emerald-50 dark:hover:bg-slate-800";
const empty = { on: false, id: "", map: [], mediaUrl: "" };
function Rule({ event, row, options, fields, update, days, setDays, test, dirty }) {
  const t = options.find((x) => x.id === row.id);
  const select = (id) => {
    const next = options.find((x) => x.id === id);
    update({ id, map: next?.params.map((p) => (fields.includes(p) ? p : "")) || [], mediaUrl: "" });
  };
  return (
    <div className="grid gap-3 border-t border-slate-200 py-4 dark:border-slate-700 sm:grid-cols-[14rem_minmax(0,1fr)]">
      <div>
        <label className="flex cursor-pointer items-center gap-2 font-semibold">
          <input
            type="checkbox"
            role="switch"
            checked={row.on}
            onChange={(e) => update({ on: e.target.checked })}
            className="h-5 w-5 accent-emerald-700"
          />
          {labels[event]}
        </label>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hints[event]}</p>
        <button type="button" className={button + " mt-3"} disabled={!t || dirty} onClick={() => test(event)}>
          Test saved template
        </button>
        {event === "early" && (
          <select
            aria-label="Days before expiry"
            className={input + " mt-2"}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={2}>2 days before</option>
            <option value={3}>3 days before</option>
          </select>
        )}
      </div>
      <div className="min-w-0 space-y-2">
        <div className="grid gap-2 md:grid-cols-3 text-xs">
          <label>
            Sending mode
            <select className={input} value={row.mode} onChange={(e) => update({ mode: e.target.value })}>
              <option value="inherit">Follow global</option>
              <option value="pilot">Pilot only</option>
              <option value="live">Live if global Live</option>
            </select>
          </label>
          <label>
            {event === "inactive" ? "Inactive minutes" : "Delay in minutes"}
            <input
              type="number"
              min="0"
              className={input}
              value={row.delay}
              onChange={(e) => update({ delay: e.target.value })}
            />
          </label>
          <label>
            Daily cap · 0 means no cap
            <input
              type="number"
              min="0"
              className={input}
              value={row.daily}
              onChange={(e) => update({ daily: e.target.value })}
            />
          </label>
        </div>
        <div className="grid gap-2 md:grid-cols-[1fr_11rem]">
          <select
            aria-label={labels[event] + " template"}
            className={input}
            value={t?.id || ""}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">Choose synced template</option>
            {options.map((o) => (
              <option value={o.id} key={o.id} disabled={!!o.problem}>
                {o.name} · {o.language} · {o.category}
                {o.problem ? " — " + o.problem : ""}
              </option>
            ))}
          </select>
          <input
            aria-label={labels[event] + " template ID"}
            className={input}
            inputMode="numeric"
            placeholder="Or paste template ID"
            value={row.id}
            onChange={(e) => select(e.target.value.trim().slice(0, 40))}
          />
        </div>
        {row.id && (!t || t.problem) && (
          <p className="text-sm text-red-600">
            {t?.problem || "ID not found. Sync Meta and choose the correct language."}
          </p>
        )}
        {t && !t.problem && (
          <>
            <p className="whitespace-pre-line break-words rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900">
              {t.body}
            </p>
            {t.category === "MARKETING" && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                {event === "design"
                  ? "Marketing rates apply. Check the message and link before sending."
                  : "Marketing classification. Check consent and applicable charges. Use service messages only."}
              </p>
            )}
            {t.params.length > 0 && (
              <div className="grid gap-2 md:grid-cols-2">
                {t.params.map((p, i) => (
                  <label key={p} className="text-xs font-semibold">
                    {"{{" + p + "}}"}
                    <select
                      value={row.map[i] || ""}
                      className={input + " mt-1"}
                      onChange={(e) =>
                        update({
                          map: t.params.map((_, j) => (j === i ? e.target.value : row.map[j] || "")),
                        })
                      }
                    >
                      <option value="">Choose value</option>
                      {fields.map((key) => (
                        <option key={key} value={key}>
                          {terms[key]}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
            {t.media && (
              <label className="block text-xs font-medium">
                Public HTTPS {t.media} header URL
                <input
                  type="url"
                  value={row.mediaUrl}
                  placeholder="https://"
                  className={input + " mt-1"}
                  onChange={(e) => update({ mediaUrl: e.target.value })}
                />
              </label>
            )}
          </>
        )}
      </div>
    </div>
  );
}
export default function WhatsAppAutomation({ onChange, test }) {
  const [open, setOpen] = useState(true),
    [server, setServer] = useState(null),
    [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(""),
    [feedback, setFeedback] = useState(null),
    [dirty, setDirty] = useState(false);
  const recent = useFiveRows(server?.recent || []);
  const edit = (patch) => {
    setDraft((old) => ({ ...old, ...patch }));
    setFeedback(null);
    setDirty(true);
  };
  // Delay a single mount request so StrictMode can cancel the trial mount.
  useEffect(() => {
    const timer = setTimeout(() => void run("load"), 0);
    return () => clearTimeout(timer);
  }, []);
  async function run(action) {
    if (busy) return;
    if (
      action === "save" &&
      draft.scope === "live" &&
      !window.confirm("Enable the selected WhatsApp messages for opted-in customers? Meta fees may apply.")
    )
      return;
    if (action === "load" && dirty && !window.confirm("Discard unsaved changes and reload?")) return;
    setBusy(action);
    setFeedback(null);
    try {
      const { data } = await call({
        action,
        ...(action === "save" ? { revision: server.revision, syncedMs: server.syncedMs, config: draft } : {}),
      });
      const fresh = { scope: data.scope, pilot: data.pilot, days: data.days, rules: {} };
      for (const key of Object.keys(labels)) {
        const row = data.rules[key] || empty;
        fresh.rules[key] = {
          mode: row.mode || "inherit",
          daily: row.daily || 0,
          delay: row.delay ?? (key === "inactive" ? 2880 : key === "incomplete" ? 1440 : 0),
          id: row.id,
          on: row.on,
          map: row.map,
          mediaUrl: row.mediaUrl,
        };
      }
      // A catalog sync never publishes unsaved changes or overrides a newer revision.
      if (action === "sync" && dirty && server.revision === data.revision) setServer(data);
      else {
        setServer(data);
        setDraft(fresh);
        setDirty(false);
      }
      if (action !== "load") onChange?.();
      if (action !== "load")
        setFeedback({
          text:
            action === "sync"
              ? data.templates.length + " approved templates synced. Check variable order before saving."
              : action === "pause"
                ? "Sending paused."
                : "WhatsApp settings saved.",
        });
    } catch (error) {
      setFeedback({ error: true, text: error.message || "Unable to load WhatsApp settings." });
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="mb-6 rounded-2xl border border-emerald-200 bg-white text-slate-900 shadow-sm dark:border-emerald-900 dark:bg-slate-950 dark:text-slate-50">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open && !server) run("load");
        }}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
      >
        <span>
          <span className="block text-lg font-bold">WhatsApp automation</span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Account updates, membership and new templates
          </span>
        </span>
        <span className="flex items-center gap-3">
          {server && (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase text-emerald-900">
              {server.scope}
            </span>
          )}
          <span aria-hidden className="text-xl">
            {open ? "−" : "+"}
          </span>
        </span>
      </button>
      {open && (
        <div className="px-5 pb-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button type="button" className={button} disabled={!!busy} onClick={() => run("load")}>
              Reload
            </button>
            <button type="button" className={button} disabled={!!busy || !server} onClick={() => run("sync")}>
              Sync Meta templates
            </button>
            <span className="text-xs">{time(server?.syncedMs)}</span>
            <button
              type="button"
              className={button + " ml-auto text-red-600"}
              disabled={!!busy}
              onClick={() => run("pause")}
            >
              Pause all now
            </button>
          </div>
          {busy && (
            <p role="status" className="py-3 text-sm">
              Working…
            </p>
          )}
          {server && draft && (
            <fieldset disabled={!!busy} className="min-w-0">
              {!server.configured && (
                <p className="mb-3 text-sm text-red-600">
                  Configure the WABA and sender IDs in Worker secrets.
                </p>
              )}
              <div className="mb-4 rounded-xl bg-emerald-50 p-4 dark:bg-emerald-950">
                <div className="flex flex-wrap items-center gap-4">
                  {["off", "pilot", "live"].map((s, i) => (
                    <label className="flex items-center gap-2 text-sm font-semibold" key={s}>
                      <input
                        type="radio"
                        name="wa-mode"
                        checked={draft.scope === s}
                        onChange={() => edit({ scope: s })}
                        className="accent-emerald-700"
                      />
                      {["Off", "Pilot · one customer", "Live"][i]}
                    </label>
                  ))}
                  {(draft.scope === "pilot" ||
                    Object.values(draft.rules).some((v) => v.mode === "pilot")) && (
                    <input
                      aria-label="Pilot mobile number"
                      type="tel"
                      className={input + " max-w-52"}
                      placeholder="10-digit Indian mobile"
                      value={draft.pilot}
                      onChange={(e) => edit({ pilot: e.target.value })}
                    />
                  )}
                </div>
                <p className="mt-2 text-xs leading-5">
                  Only opted-in customers receive messages. Pilot sends real messages for real events. Changes
                  take effect on save. Pause stops new sends immediately.
                </p>
              </div>
              {Object.keys(labels).map((key) => (
                <Rule
                  key={key}
                  event={key}
                  row={draft.rules[key]}
                  test={test}
                  dirty={dirty || !!busy}
                  options={
                    ["inactive", "design"].includes(key)
                      ? server.templates.filter((t) => t.category === "MARKETING")
                      : server.templates
                  }
                  fields={server.fields[key] || []}
                  days={draft.days}
                  setDays={(days) => edit({ days })}
                  update={(patch) =>
                    edit({ rules: { ...draft.rules, [key]: { ...draft.rules[key], ...patch } } })
                  }
                />
              ))}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="rounded-xl bg-emerald-700 px-5 py-3 font-semibold text-white disabled:opacity-50"
                  disabled={!server.syncedMs}
                  onClick={() => run("save")}
                >
                  Save WhatsApp settings
                </button>
                {dirty && <span className="text-xs">Unsaved changes</span>}
              </div>
            </fieldset>
          )}
          {feedback && (
            <div
              role="status"
              className={
                "my-3 rounded-lg border p-3 text-sm " +
                (feedback.error ? "text-red-600" : "text-emerald-700 dark:text-emerald-300")
              }
            >
              {feedback.text}
            </div>
          )}
          {server && (
            <div className="mt-5 border-t pt-4">
              <h3 className="font-semibold">Recent updates</h3>
              {!recent.rows.length && <p className="mt-2 text-sm">No messages processed yet.</p>}
              {recent.rows.map((row, i) => (
                <div key={i} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span>{labels[row.event]}</span>
                  <span>{row.number}</span>
                  <b>
                    {row.state.replaceAll("_", " ")} {row.code}
                  </b>
                  <span className="ml-auto text-xs">{time(row.ms)}</span>
                </div>
              ))}
              {recent.nav}
              <p className="mt-2 text-xs">
                Accepted means Meta received the request. Delivery updates require the messages webhook.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
