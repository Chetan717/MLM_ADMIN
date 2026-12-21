import GreetingPlanner, {indiaToday, isGreeting, planFor, firstIssue} from "./GreetingPlanner";
import { useFiveRows } from "../../components/FiveRows";
import {alerts} from "../../Utils/cloudAlerts";
import { useEffect, useMemo, useState } from "react";
import SearchableSelect from "../../components/SearchableSelect";
import { GENERAL_SELECT_TYPES, MLM_SELECT_TYPES } from "../Templates/Constant";
import NotificationImageInput from "./NotificationImageInput";
import { normalizeNotificationImageUrl } from "./notificationImage";

const presets = [
  ["morning", "Good_Morning", "07:00", "Good Morning", "Hi {name}, a fresh Good Morning design is ready. Tap to make it yours."],
  ["night", "Greeting_Wishes", "21:00", "Good Night", "नमस्कार {name}, आज का गुड नाइट पोस्टर तैयार है। अपना नाम और फोटो लगाएँ।"],
  ["festival", "Festival", "08:00", "{festival}", "नमस्कार {name}, आज के त्योहार का पोस्टर बनाने के लिए टैप करें।"],
].map(([id, type, time, title, body]) => ({ id, type, time, title, body, picks: [],
  kind: "template", mainType: "General", enabled: false }));
const types = [...GENERAL_SELECT_TYPES.map(t => ({ ...t, mainType: "General" })),
  ...MLM_SELECT_TYPES.map(t => ({ ...t, mainType: "MLM" }))];
const label = t => t.value === "Greeting_Wishes" ? "Good Night" : t.name;
const titleOf = rule => rule.kind === "general" ? rule.title :
  label(types.find(t => t.value === rule.type && rule.mainType === t.mainType) || { name: rule.type });
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const unique = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2,"0")).join("");
const blank = () => ({ title: "MLM LIVE", body: "", imageUrl: "", kind: "general", mainType: "General",
  type: "Good_Morning", company: "", picks: [], time: "09:00", enabled: false, id: unique() });
const same = (a, b) => a.template === b.template && a.graphic === b.graphic;
const input = "mt-1 block w-full rounded-xl border bg-white px-3 py-2.5 text-sm font-normal dark:border-gray-700 dark:bg-gray-950";
const action = "rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white disabled:opacity-50";
const muted = "text-xs leading-5 text-gray-500 dark:text-gray-400";
const fetchDesigns = alerts("panelPushDesigns");
const cache = new Map();

function DesignPicker({ value, patch, daily, series, day, setDay }) {
  const { type, mainType, company, picks } = value;
  const rotation = series && planFor(value).enabled;
  const Wrapper = rotation ? "details" : "div";
  const [date, setDate] = useState(today);
  const [query, setQuery] = useState("");

  const [catalog, setCatalog] = useState({});
  const [retry, setRetry] = useState(0);
  const [companies, setCompanies] = useState([]);
  const key = [mainType, type, date, company].join(":");
  useEffect(() => {
    if (mainType !== "MLM") return;
    let live = true;
    alerts("panelPushCompanies")().then(result => {
      if (live) setCompanies(result.data.items);
    }).catch(() => { if (live) setCompanies(null); });
    return () => { live = false; };
  }, [mainType, retry]);
  useEffect(() => {
    if (mainType === "MLM" && !company) { setCatalog({ key, items: [] }); return; }
    let alive = true;
    setQuery("");
    const cached = cache.get(key);
    if (!cached || cached.until < Date.now()) {
      if (cache.size >= 8) cache.delete(cache.keys().next().value);
      cache.set(key, { until: Date.now() + 120000, promise: fetchDesigns({ mainType, type, date, company }) });
    }
    cache.get(key).promise.then(({ data }) => {
      if (alive) setCatalog({ key, items: data.items });
    }).catch(() => {
      cache.delete(key);
      if (alive) setCatalog({ key, error: true });
    });
    return () => { alive = false; };
  }, [mainType, type, date, company, key, retry]);
  const items = catalog.key === key ? catalog.items : null;
  const filtered = (items || []).filter(o => (!company || o.company === company) &&
    [o.label, o.graphic, o.template].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const records=useFiveRows(filtered,JSON.stringify([key,query,company]));
  const select = item => {
    const pick = { template: item.template, graphic: item.graphic };
    if (!daily) return patch({ picks: [pick] });
    const exists = picks.some(p => same(p, item));
    if (picks.length >= 50 && !exists) return;
    patch({ picks: exists ? picks.filter(p => !same(p, item)) : [...picks, pick] });
  };
  return (
    <div className="space-y-3">
      <label className="block text-sm font-semibold">Template type
        <SearchableSelect aria-label="Template type" className={input} value={mainType + ":" + type}
          onChange={e => {
            const [mainType, type] = e.target.value.split(":");
            patch({ mainType, type, picks: [], company: "" });
          }}>
          {types.map(t => <option key={t.mainType + t.value} value={t.mainType + ":" + t.value}>
            {label(t)} · {t.mainType}
          </option>)}
        </SearchableSelect>
      </label>
      {mainType === "MLM" && <label className="block text-sm font-semibold">Company
        <SearchableSelect className={input} value={company || ""} aria-label="Company"
          onChange={e => patch({ company: e.target.value, picks: [] })}>
          <option value="">Choose company</option>
          {companies?.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}
        </SearchableSelect>
        {!companies && <button type="button" onClick={() => setRetry(n => n + 1)}>Retry loading companies</button>}
        <span className={muted}>Only devices linked to this company receive this design.</span>
      </label>}
      {type === "Festival" && <label className="block text-sm font-semibold">
        {daily ? "Preview date" : "Festival date"}
        <input className={input} type="date" value={date} onChange={e => {
          setDate(e.target.value || today()); if (!daily) patch({ picks: [] });
        }} />
        {daily && <span className={muted}>The date follows the Indian calendar automatically. No match means no send that day. Leave all dates on auto for the full calendar.</span>}
      </label>}
      {series && <GreetingPlanner value={value} patch={patch} series={series} day={day} setDay={setDay} items={items} />}
      <Wrapper className="rounded-xl border bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-950/60">
        {rotation && <summary className="cursor-pointer text-sm font-semibold text-violet-600 dark:text-violet-300">
          Rotation pool · {picks.length ? picks.length+" selected" : "All active designs"}</summary>}
        <div className="flex items-center justify-between gap-3 text-sm font-semibold">
          <span>{daily ? !picks.length ? "Auto · All active designs" : picks.length === 1 ? "1 fixed design" :
            picks.length + " selected · Daily rotation" : "Select one graphics link"}</span>
          {!!picks.length && <button type="button" onClick={() => patch({ picks: [] })}
            className="text-xs text-violet-600">{daily ? "Reset to auto" : "Clear"}</button>}
        </div>
        {daily && <p className={muted}>Select up to 50 showcases. With fewer unique designs, the rotation repeats when the set runs out.</p>}
        {catalog.key === key && catalog.error ?
          <button type="button" className="my-3 text-sm text-red-600" onClick={() => {
            setCatalog({}); setRetry(r => r + 1);
          }}>Designs unavailable. Retry</button> :
          !items ? <p className="py-5 text-sm" role="status">Loading showcases…</p> :
          mainType === "MLM" && !company ? <p className={muted}>Choose a company to view its designs.</p> :
          <>
            <input type="search" aria-label="Find design" placeholder="Search subtype or graphic ID"
              className={input} value={query} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
              onChange={e => { setQuery(e.target.value); }} />
            <div className="mt-3 grid max-h-72 grid-cols-3 gap-2 overflow-y-auto p-1">
              {records.rows.map(item => {
                const checked = picks.some(p => same(p, item));
                return <button type="button" key={item.template + ":" + item.graphic} aria-pressed={checked}
                  title={item.label + " · " + item.graphic} disabled={!checked && picks.length >= 50}
                  className={`relative min-w-0 rounded-lg border p-1 text-left disabled:opacity-40 ${checked ?
                    "border-violet-500 ring-2 ring-violet-500" : "hover:border-violet-400 dark:border-gray-700"}`}
                  onClick={() => select(item)}>
                  <img src={item.imageUrl} alt="" loading="lazy" draggable="false" onContextMenu={e => e.preventDefault()}
                    className="pointer-events-none aspect-square w-full rounded object-contain" />
                  {checked && <span className="absolute right-1 top-1 rounded-full bg-violet-600 px-1.5 text-white">✓</span>}
                  <span className="block truncate px-1 text-xs">{item.label}</span>
                </button>;
              })}
            </div>
            {!filtered.length && <p className={muted}>No matching published graphics.</p>}
            {records.nav}
          </>}
      </Wrapper>
    </div>
  );
}

export default function PushComposer({ overview, reload, report, loading }) {
  const [daily, setDaily] = useState(false);
  const [value, setValue] = useState(blank);
  const [day,setDay] = useState(indiaToday);
  const [dirty,setDirty] = useState(false);
  const greeting = daily && isGreeting(value);
  const series = greeting && overview.greetingCalendar?.version === 1 ? overview.greetingCalendar[value.type] : null;
  const plan = series ? planFor(value) : null;
  const planned = !!plan?.enabled;
  const mayLeave = () => !daily || !dirty || window.confirm("Discard unsaved changes to this schedule?");
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState(false);
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState(unique);
  const schedules = useMemo(() => {
    const rows = overview.schedules || [];
    return [...presets.map(p => rows.find(r => r.id === p.id) || p),
      ...rows.filter(r => !presets.some(p => p.id === r.id))];
  }, [overview]);
  const patch = changes => {
    const changesType = ["kind","type","mainType"].some(k => k in changes && changes[k] !== value[k]);
    if (changesType && Object.keys(value.greetingPlan?.days || {}).length &&
      !window.confirm("Switching template type will clear all custom days when you save. Continue?")) return;
    setError(""); setRequestId(unique()); setDirty(true);
    setValue(v => {
      const next = { ...v, ...changes };
      if (changesType) delete next.greetingPlan;
      return next;
    });
  };
  const edit = (v, keepDay=false) => {
    setError(""); setDirty(false); report(null); setValue(v); setRequestId(unique());
    if (!keepDay) setDay(indiaToday());
  };
  const locks = busy || upload || loading;
  const template = value.kind === "template";
  const preview = s => s.replace(/\{name\}/gi, "John").replace(/\{festival\}|\{design\}/gi, titleOf(value));
  const submit = async (remove = false) => {
    if (locks) return;
    setError(""); report(null);
    if (remove && !window.confirm("Remove this daily schedule?")) return;
    if (!remove && greeting && !series) return setError("Update the alerts Worker and reload the page.");
    if (!remove && plan) {
      const bad = firstIssue(series, plan);
      if (bad) {
        setDay(bad.day);
        if (!planned) patch({greetingPlan:{...plan,enabled:true}});
        return setError("Day "+bad.day+" · "+bad.reason);
      }
    }
    if (!remove && template && value.mainType === "MLM" && !value.company) return setError("Choose the company.");
    if (template && !daily && !value.picks.length) return setError("Choose a design to open in the editor.");
    if (!daily && value.testOnly && !/^\d{10}$/.test(value.testMobile || "")) return setError("Enter a 10-digit login number.");
    if (!daily && !window.confirm("Send now to " + (value.testOnly ? "only the devices of " + value.testMobile : template && value.company ? "devices of the selected company" :
      "up to " + overview.deviceCount + " devices") + "?")) return;
    setBusy(true);
    try {
      const fn = daily ? "panelSavePushSchedule" : "panelSendPushNotification";
      const data = { ...value, imageUrl: template || remove ? "" : normalizeNotificationImageUrl(value.imageUrl), requestId, remove };
      if (plan && !remove) {
        data.greetingPlan = plan;
        if (planned) {
          data.title = value.title?.trim() || series.title;
          data.body = value.body?.trim() || series.messages[0];
        }
      } else delete data.greetingPlan;
      // Legacy broadcasts ignore testOnly. Fail closed on their URL validator during a mixed-version rollout.
      if (!daily && value.testOnly) data.url = "about:blank";
      const result = (await alerts(fn, { timeout: 550000 })(data)).data;
      const fresh = await reload();
      if (daily && !fresh) {
        setDirty(false);
        return setError("Schedule saved. Reload this page before making another change.");
      }
      if (!daily && value.testOnly) setRequestId(unique());
      else edit(daily ? fresh?.schedules?.find(r => r.id === value.id) || fresh?.schedules?.find(r => r.id === "morning") || presets[0] : blank(), daily && !remove);
      report({ type: daily || result.status==="Queued" || result.accepted ? "ok" : "error", text: daily ?
        remove ? "Schedule removed." : value.enabled ? "Daily schedule enabled at " + value.time + " IST." : "Schedule saved and paused." :
        result.status==="Queued" ? "Push queued. Reload recent notifications to check delivery." : result.status + " · " + result.accepted + " of " + result.targeted + " accepted. Check recent notifications for details." });
    } catch (e) { setError(e.message + " Check recent notifications before retrying."); }
    finally { setBusy(false); }
  };
  const tab = active => "flex-1 rounded-lg p-2 text-sm font-semibold " + (active ?
    "bg-white text-violet-700 shadow-sm dark:bg-gray-800 dark:text-violet-300" : "text-gray-500");
  return <form onSubmit={e => { e.preventDefault(); void submit(); }}
      className="min-w-0 self-start rounded-2xl border bg-white p-4 dark:border-gray-800 dark:bg-gray-900 sm:p-5">
    <div className="mb-4 flex rounded-xl bg-gray-100 p-1 dark:bg-gray-950">
      {["Send now", "Automatic"].map((name, i) => <button key={name} type="button" disabled={locks}
        aria-pressed={daily === !!i} className={tab(daily === !!i)}
        onClick={() => { if (daily !== !!i && mayLeave()) { setDaily(!!i); edit(i ? schedules[0] : blank()); } }}>{name}</button>)}
    </div>
    <fieldset className="min-w-0 space-y-4" disabled={busy || loading}>
      {daily && <>
        <div className="space-y-2">
          {schedules.map(r => <button type="button" key={r.id} disabled={upload}
            className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm ${r.id === value.id ?
              "border-violet-500 bg-violet-50 dark:bg-violet-950/40" : "dark:border-gray-700"}`}
            onClick={() => { if (r.id !== value.id && mayLeave()) edit(r); }}>
            <span className="min-w-0 flex-1"><b className="block truncate">{titleOf(r)}{r.greetingPlan?.enabled && <span className="ml-2 text-xs font-medium text-violet-600 dark:text-violet-300">31 days</span>}</b>
              {r.lastDay && <span className={muted}>{r.lastDay} · {r.lastStatus}</span>}</span>
            <span className="tabular-nums">{r.time}</span>
            <span className={`w-14 rounded-full py-1 text-center text-xs ${r.enabled ?
              "bg-green-100 text-green-800" : "bg-gray-200 text-gray-600"}`}>{r.enabled ? "On" : "Off"}</span>
          </button>)}
          <button type="button" disabled={upload} onClick={() => mayLeave() && edit({ ...blank(), kind: "template" })}
            className="text-sm font-semibold text-violet-600">+ Add daily schedule</button>
        </div>
        <div className="flex items-center justify-between gap-3 border-t pt-3 dark:border-gray-700">
          <label className="text-sm font-semibold">Daily time · IST
            <input type="time" className={input} required value={value.time} onChange={e => patch({ time: e.target.value })} />
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-5 accent-violet-600" checked={value.enabled}
              onChange={e => patch({ enabled: e.target.checked })} /> Enable daily
          </label>
        </div>
      </>}
      <div className="flex gap-2 rounded-xl bg-gray-100 p-1 dark:bg-gray-950">
        {["general", "template"].map(kind => <button key={kind} type="button" className={tab(value.kind === kind)}
          aria-pressed={kind === value.kind} disabled={upload} onClick={() => patch({ kind, picks: value.picks || [],
            type: value.type || "Good_Morning", mainType: value.mainType || "General" })}>
          {kind === "general" ? "General · Home" : "Template · Editor"}
        </button>)}
      </div>
      {template ? <DesignPicker key={value.id} value={value} patch={patch} daily={daily} series={series} day={day} setDay={setDay} /> :
        <NotificationImageInput value={value.imageUrl || ""} disabled={busy}
          onBusyChange={setUpload} onChange={imageUrl => patch({ imageUrl })} />}
      {greeting && !series && !loading && <p className="text-sm text-amber-700" role="alert">Update the alerts Worker and reload before saving this schedule.</p>}
      {planned && !schedules.find(r=>r.id===value.id)?.greetingPlan?.enabled &&
        <p className={muted}>Save this schedule to start using the 31 messages. Your daily time stays the same unless you change it.</p>}
      {!planned && <>
      <label className="block text-sm font-semibold">Title
        <input className={input} maxLength={100} required value={value.title} onChange={e => patch({ title: e.target.value })} />
      </label>
      <label className="block text-sm font-semibold">Message
        <textarea className={input} rows={3} required maxLength={1000} value={value.body}
          placeholder="Hi {name}, your new design is ready." onChange={e => patch({ body: e.target.value })} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {["Hi {name}, ", "नमस्कार {name}, ", ...(template ? ["{design}"] : [])].map(v =>
          <button type="button" key={v} onClick={() => patch({ body: v.includes("name") ?
            v + value.body.replace(/^(Hi|नमस्कार) \{name\},\s*/, "") : value.body + " " + v })}
            className="rounded-full border px-3 py-1 text-xs font-medium text-violet-600 dark:border-gray-700 dark:text-violet-300">{v}</button>)}
      </div>
      <div className="break-words rounded-xl bg-gray-100 p-3 text-sm dark:bg-gray-950">
        <p className={muted}>Example · Opens {template ? "selected design" : "Home"}</p>
        <b>{preview(value.title)}</b>
        <p>{preview(value.body)}</p>
      </div>
      </>}
      {!daily && <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4 accent-violet-600" checked={!!value.testOnly}
            onChange={e => patch({ testOnly: e.target.checked, testMobile: "" })} /> Test on one account only
        </label>
        {value.testOnly && <input type="tel" className={input} required inputMode="numeric" maxLength={10}
          aria-label="Test login number" placeholder="10-digit app login number" value={value.testMobile || ""}
          onChange={e => patch({ testMobile: e.target.value.replace(/\D/g, "") })} />}
      </div>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <button className={action + " w-full"} disabled={locks || (!daily && !overview.deviceCount) || (greeting && !series)}>
        {busy ? daily ? "Saving…" : "Sending…" : upload ? "Uploading…" : daily ?
          value.enabled ? "Save & enable schedule" : "Save paused schedule" : value.testOnly ? "Send test only" : "Send Notification"}
      </button>
      {daily && value.revision && !presets.some(p => p.id === value.id) &&
        <button type="button" className="text-sm text-red-600" disabled={locks} onClick={() => submit(true)}>Remove schedule</button>}
    </fieldset>
  </form>;
}
