import { useEffect, useMemo, useRef, useState } from "react";
import { auth } from "../../../Firebase";
import { getAdminSession } from "../../Utils/adminSession";
import { reportRows } from "../../Utils/reportDirectory";
import { formatLastDownload } from "../../Utils/lastDownload";
import { inactive, cutoff, readTop } from "./leadDownloads.mjs";
import "./leadDownloads.css";

const endpoint = String(import.meta.env.VITE_TASK_API_URL || "").replace(
  /\/+$/,
  "",
);
const available =
  import.meta.env.VITE_MONITOR_ENABLED === "1" &&
  /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(endpoint);
const fmt = (n) => n.toLocaleString("en-IN");
const when = (ms) =>
  new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }) + " IST";

function TopDownloads() {
  const session = getAdminSession(),
    user = auth.currentUser;
  const [result, setResult] = useState(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!available || !user) return;
    let stale = false;
    setError("");
    setLoading(true);
    readTop(user, endpoint, Date.now(), attempt > 0)
      .then((value) => {
        if (
          !stale &&
          auth.currentUser === user &&
          session === getAdminSession()
        )
          setResult(value);
      })
      .catch((e) => {
        if (!stale) setError(e.message || "Report unavailable");
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [session, user, attempt]);
  return (
    <section className="ld-box">
      <div className="ld-head">
        <div>
          <div className="ld-kicker">TOP 10 · LAST 7 DAYS</div>
          <h2>Most downloaded templates</h2>
          <p>
            {result
              ? result.from +
                " – " +
                result.to +
                " · IST · Updated " +
                when(result.at)
              : "All companies · Today and the previous 6 days (IST)"}
          </p>
        </div>
        {available && (
          <button
            type="button"
            disabled={loading}
            onClick={() => setAttempt((n) => n + 1)}
          >
            {loading ? "Loading…" : "Refresh ranking"}
          </button>
        )}
      </div>
      {!available ? (
        <p className="ld-msg">
          Template tracking is off. Enable the existing Cloudflare monitoring
          connection to see download shares.
        </p>
      ) : !user ? (
        <p className="ld-msg">Sign in again to view reports.</p>
      ) : error ? (
        <p className="ld-msg" role="alert">
          {error}
        </p>
      ) : result?.rows.length === 0 ? (
        <p className="ld-msg">
          No template downloads recorded for these dates.
        </p>
      ) : result ? (
        <>
          <ol className="ld-ranks">
            {result.rows.map((r, i) => (
              <li key={r.design}>
                <b>{i + 1}</b>
                <div>
                  <strong title={r.title}>
                    {r.title || r.category || "Untitled template"}
                  </strong>
                  <small>
                    {r.category && r.category !== r.title
                      ? r.category + " · "
                      : ""}
                    {fmt(r.downloads)} downloads
                  </small>
                  <div className="ld-bar">
                    <i style={{ width: r.percent + "%" }} />
                  </div>
                </div>
                <span>
                  {r.percent < 0.01 ? "<0.01" : Number(r.percent.toFixed(2))}%
                </span>
              </li>
            ))}
          </ol>
          <p className="ld-caption">
            Share of all {fmt(result.total)} recorded image downloads.{" "}
            {result.limited
              ? "Daily tracking limit reached. Results are partial."
              : result.partial
                ? "Tracking may cover only part of this period."
                : ""}
          </p>
        </>
      ) : null}
    </section>
  );
}

function InactiveList() {
  const [data, save] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [page, go] = useState(0);
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  async function load(force = false) {
    if (busy) return;
    const task = ++version.current,
      session = getAdminSession(),
      user = auth.currentUser;
    setBusy(true);
    setError("");
    try {
      const list = await reportRows("USERS", force);
      if (
        task !== version.current ||
        user !== auth.currentUser ||
        session !== getAdminSession()
      )
        return;
      const now = Date.now(),
        threshold = cutoff(now);
      const rows = list
        .filter((r) => r._id && inactive(r.lastDownloadAt, threshold))
        .map((r) => ({
          id: r._id,
          name: String(r.name || "—"),
          mobile: String(r.mobileNo || r.mobile || r.phone || ""),
          last: r.lastDownloadAt,
        }));
      save({ rows, now, session, user });
      go(0);
    } catch {
      if (version.current === task)
        setError("Could not load users. Check your session and retry.");
    } finally {
      if (version.current === task) setBusy(false);
    }
  }
  const valid =
    data &&
    data.session === getAdminSession() &&
    data.user === auth.currentUser;
  const rows = useMemo(() => {
    if (!valid) return [];
    const term = query.trim().toLowerCase();
    return !term
      ? data.rows
      : data.rows.filter(
          (r) => r.name.toLowerCase().includes(term) || r.mobile.includes(term),
        );
  }, [data, valid, query]);
  const last = Math.max(1, Math.ceil(rows.length / 5));
  function close() {
    version.current++;
    save(null);
    setQuery("");
    go(0);
    setError("");
    setBusy(false);
  }
  return (
    <section className="ld-box">
      <div className="ld-head">
        <div>
          <h2>No downloads in the last 7 days</h2>
          <p>
            Registered users only · Includes users with no recorded download
          </p>
        </div>
        <button
          type="button"
          className="ld-primary"
          disabled={busy}
          aria-expanded={!!valid}
          onClick={valid ? close : () => load()}
        >
          {busy ? "Loading…" : valid ? "Clear filter" : "Show users"}
        </button>
      </div>
      {error && (
        <p className="ld-msg" role="alert">
          {error}
        </p>
      )}
      {valid && (
        <>
          <div className="ld-head ld-sub">
            <div>
              <strong>{fmt(rows.length)} matching users</strong>
              <p>As of {when(data.now)} · Last 168 hours</p>
            </div>
            <input
              type="search"
              placeholder="Search name or mobile"
              aria-label="Search inactive users"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                go(0);
              }}
            />
          </div>
          {rows.length ? (
            <ul>
              {rows.slice(page * 5, page * 5 + 5).map((r) => (
                <li key={r.id}>
                  <div>
                    <strong>{r.name}</strong>
                    <small>{r.mobile || "—"}</small>
                  </div>
                  <div>
                    <small>Last download</small>
                    <span>
                      {r.last ? formatLastDownload(r.last) : "No record"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ld-msg">No matching users.</p>
          )}
          <div className="ld-foot">
            <button type="button" disabled={busy} onClick={() => load(true)}>
              Refresh users
            </button>
            <button
              type="button"
              disabled={page === 0}
              onClick={() => go(page - 1)}
            >
              Back
            </button>
            <small>
              {page + 1} / {last}
            </small>
            <button
              type="button"
              disabled={page + 1 >= last}
              onClick={() => go(page + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}
export default function LeadDownloads() {
  const s = getAdminSession();
  const owner =
    !!s?.id &&
    s.id === s.ownerAdminId &&
    s.actorType === "owner" &&
    s.role === "Master Admin";
  return (
    <div className="ld-panel">
      {owner && <TopDownloads />}
      <InactiveList />
    </div>
  );
}
