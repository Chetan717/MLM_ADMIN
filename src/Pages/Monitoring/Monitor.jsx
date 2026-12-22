import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { shapes, logo } from "./art.mjs";
import theme from "./theme.css?raw";
import layout from "./layout.css?raw";
import { watch, snapshot } from "./snapshot.mjs";
import {
  build,
  summary,
  series,
  dateKey,
  range,
  prior,
  start,
  csvCell,
  parseTotals,
  aggregate,
} from "./stats.mjs";

const shell =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="shell"></div></body></html>';
const format = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const num = (n) => (n == null ? "—" : format.format(n));
const cash = (n) => (n == null ? "—" : "₹" + num(n));
const pct = (x, n) => (n && x != null ? num((100 * x) / n) + "%" : "—");
const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const stamp = (n) => (n ? clock.format(n) + " IST" : "—");
const mask = (id) => (id ? "••••••" + id.slice(-4) : "—");
const colors = ["#355ae7", "#ffaf26", "#13b89f", "#9886fb"];
function I({ n, size = 20 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      dangerouslySetInnerHTML={{ __html: shapes[n] || shapes.grid }}
    />
  );
}

// Render the approved layout in an isolated same-origin document. All customer
// values are React text nodes. The only HTML fragments are bundled SVG artwork.
export default function Monitor(props) {
  const dialog = useRef(null);
  const [root, setRoot] = useState(null);
  useLayoutEffect(() => {
    const d = dialog.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label="MLMLIVE dashboard"
      onCancel={(e) => {
        e.preventDefault();
        props.close();
      }}
      style={{
        margin: 0,
        padding: 0,
        border: 0,
        inset: 0,
        width: "100%",
        maxWidth: "100%",
        height: "100%",
        maxHeight: "100%",
        overflow: "hidden",
      }}
    >
      <iframe
        title="MLMLIVE dashboard"
        style={{ border: 0, display: "block", width: "100%", height: "100%" }}
        srcDoc={shell}
        onLoad={(e) =>
          setRoot(e.currentTarget.contentDocument.getElementById("shell"))
        }
      />
      {root &&
        createPortal(
          <>
            <style>{theme + layout}</style>
            <Screen {...props} root={root} />
          </>,
          root,
        )}
    </dialog>
  );
}
function Spark({ values, tone }) {
  if (!values?.length || values.length < 2 || !Math.max(...values)) return null;
  const top = Math.max(...values),
    line = values
      .map(
        (v, i) => (100 * i) / (values.length - 1) + "," + (31 - (28 * v) / top),
      )
      .join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 34" aria-hidden="true">
      <polygon points={"0,34 " + line + " 100,34"} fill={tone} opacity=".09" />
      <polyline
        points={line}
        stroke={tone}
        strokeWidth="2"
        fill="none"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Grid({ items, onOpen, sparks }) {
  return (
    <div className="stats">
      {items.map(([icon, label, value, note, action], i) => {
        const Component = action ? "button" : "article";
        return (
          <Component
            key={i}
            className={"card metric m" + (i % 4)}
            onClick={onOpen && action ? () => onOpen(action, i) : undefined}
          >
            <div className="metricname">
              <span className="tile">
                <I n={icon} size={21} />
              </span>
              {label}
            </div>
            <div className="num">
              <b>{value}</b>
              {sparks && (
                <Spark values={sparks[i]} tone={colors[[0, 1, 3, 2][i]]} />
              )}
            </div>
            <div className="compare">{note}</div>
          </Component>
        );
      })}
    </div>
  );
}
function Table({ title, columns, rows, render, empty, t, search, more }) {
  const [q, setQ] = useState(""),
    [page, setPage] = useState(0);
  const selected = useMemo(
    () =>
      !q.trim() || !search
        ? rows
        : rows.filter((r) =>
            search(r).toLowerCase().includes(q.toLowerCase().trim()),
          ),
    [rows, q, search],
  );
  const pages = Math.ceil(selected.length / 5),
    index = Math.max(0, Math.min(pages - 1, page));
  return (
    <section className="card listCard">
      <div className="sectionhead">
        <h2>{title}</h2>
        {more}
      </div>
      {search && rows.length > 0 && (
        <input
          type="search"
          aria-label={title}
          placeholder={t("Search…", "खोजें…")}
          value={q}
          onChange={(e) => {
            setPage(0);
            setQ(e.target.value);
          }}
        />
      )}
      {selected.length ? (
        <>
          <div className="scroller">
            <table>
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selected.slice(index * 5, index * 5 + 5).map((r, i) => (
                  <tr key={i}>
                    {render(r).map((cell, j) => (
                      <td key={j}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <small>
              {num(selected.length)} · {index + 1} / {pages}
            </small>
            <button disabled={!index} onClick={() => setPage(index - 1)}>
              {t("Back", "पीछे")}
            </button>
            <button
              disabled={index + 1 >= pages}
              onClick={() => setPage(index + 1)}
            >
              {t("Next", "आगे")}
            </button>
          </div>
        </>
      ) : (
        <p className="note">
          {rows.length ? t("No match", "कोई परिणाम नहीं") : empty}
        </p>
      )}
    </section>
  );
}
function Trend({ points, labels, title, period, t, empty }) {
  const high = Math.max(1, ...points.flatMap((p) => [p.x, p.y]));
  const hourly = period[1] - period[0] === 86400000;
  const label = (v) =>
    hourly
      ? String(new Date(v + 19800000).getUTCHours()).padStart(2, "0") + ":00"
      : dateKey(v).slice(5).replace("-", "/");
  const x = (i) => 40 + (490 * i) / Math.max(1, points.length - 1);
  const y = (v) => 190 - (v / high) * 170;
  return (
    <section className="card chart">
      <div className="sectionhead">
        <h2>{title}</h2>
        <small>{hourly ? "IST" : t("Month / day", "महीना / दिन")}</small>
      </div>
      {empty ? (
        <p className="note">{empty}</p>
      ) : (
        <>
          <div className="legend">
            {labels.map(
              (l, i) =>
                l && (
                  <span key={l}>
                    <i style={{ background: colors[i] }} />
                    {l}
                  </span>
                ),
            )}
          </div>
          <svg
            viewBox="0 0 555 228"
            className="plotChart"
            role="img"
            aria-label={title}
          >
            {[
              ...new Set(
                [0, 0.25, 0.5, 0.75, 1].map((v) => Math.round(high * v)),
              ),
            ].map((v) => (
              <g key={v}>
                <path
                  d={"M40 " + y(v) + "h490"}
                  stroke="#dce5f4"
                  strokeDasharray="3 4"
                />
                <text x="35" y={y(v) + 4} textAnchor="end">
                  {v > 999 ? v / 1000 + "k" : v}
                </text>
              </g>
            ))}
            {["x", "y"].map((k, j) => {
              if (!labels[j]) return null;
              const line = points.map((p, i) => x(i) + "," + y(p[k])).join(" ");
              return (
                <g key={k}>
                  <polygon
                    points={"40,190 " + line + " 530,190"}
                    fill={colors[j]}
                    opacity=".07"
                  />
                  <polyline
                    points={line}
                    fill="none"
                    stroke={colors[j]}
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                  />
                  {points.map((p, i) => (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(p[k])}
                      r={p[k] ? 3.5 : 1.2}
                      fill={colors[j]}
                    >
                      <title>
                        {label(p.at) + " · " + labels[j] + " " + num(p[k])}
                      </title>
                    </circle>
                  ))}
                </g>
              );
            })}
            {points.map(
              (p, i) =>
                i % Math.ceil(points.length / 6) === 0 && (
                  <text key={i} x={x(i)} y="216" textAnchor="middle">
                    {label(p.at)}
                  </text>
                ),
            )}
          </svg>
        </>
      )}
    </section>
  );
}
function Ring({ items, title, hint, center }) {
  const total = items.reduce((v, r) => v + r[1], 0);
  let previous = 0;
  return (
    <section className="card donut">
      <div className="sectionhead">
        <h2>{title}</h2>
      </div>
      <div className="ringgroup">
        <svg
          viewBox="0 0 160 160"
          width="158"
          height="158"
          role="img"
          aria-label={title}
        >
          <circle
            cx="80"
            cy="80"
            r="67"
            stroke="#ecf0f6"
            strokeWidth="17"
            fill="none"
          />
          {items.map(([name, n], i) => {
            const amount = total ? (100 * n) / total : 0,
              offset = previous;
            previous += amount;
            return (
              n > 0 && (
                <circle
                  key={name}
                  transform="rotate(-90 80 80)"
                  cx="80"
                  cy="80"
                  r="67"
                  pathLength="100"
                  stroke={colors[i]}
                  strokeWidth="17"
                  fill="none"
                  strokeDasharray={
                    Math.max(amount * 0.97, amount - 0.9) + " 100"
                  }
                  strokeDashoffset={-offset}
                />
              )
            );
          })}
          <text
            x="80"
            y="82"
            textAnchor="middle"
            fill="#122946"
            fontSize="26"
            fontWeight="bold"
          >
            {num(center)}
          </text>
          <text x="80" y="103" fontSize="12" textAnchor="middle" fill="#697d98">
            {hint}
          </text>
        </svg>
        <div className="ringlabels">
          {items.map(([l, n], i) => (
            <div className="dotKey" key={l}>
              <i style={{ background: colors[i] }} />
              {l}
              <b>{num(n)}</b>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
function Screen({ root, session, totals, busy, error, close, initialPage="life", cloud }) {
  const doc = root.ownerDocument,
    win = doc.defaultView;
  const source = useSyncExternalStore(watch, () => snapshot(session));
  const [hi, language] = useState(true),
    t = (en, hindi) => (hi ? hindi : en);
  const [nav, setNav] = useState(""),
    [page, setPage] = useState(initialPage),
    [mode, setMode] = useState("today"),
    [company, setCompany] = useState("");
  const details = useRef(null);
  const [card, selectCard] = useState(0);
  const [files, setFiles] = useState([]),
    [warning, warn] = useState("");
  const [from, setFrom] = useState(dateKey(Date.now())),
    [to, setTo] = useState(from);
  const [time, setTime] = useState(Date.now);
  useLayoutEffect(() => {
    // Move the local window forward on focus without contacting a server.
    const tick = () => setTime(Date.now());
    win.addEventListener("focus", tick);
    return () => win.removeEventListener("focus", tick);
  }, [win]);
  const now = Math.max(
    time,
    source.USERS?.at || 0,
    source.SUBSCRIPTION?.at || 0,
    totals?.sampledAt || 0,
  );
  const day = dateKey(now);
  const data = useMemo(() => build(source), [source]);
  const co =
    page === "life" || !data.companies.includes(company) ? "" : company;
  const period = useMemo(
    () => range(mode, start(day), from, to),
    [day, mode, from, to],
  );
  const before = useMemo(() => prior(period, mode), [period, mode]);
  const previous = useMemo(
    () => summary(data, before, co, now),
    [data, before, co, now],
  );
  const current = useMemo(
    () => summary(data, period, co, now),
    [data, period, co, now],
  );
  const lifetime = useMemo(
    () => aggregate(files, [0, start(day) + 86400000]),
    [files, day],
  );
  const extra = useMemo(
    () => aggregate(co ? [] : files, period),
    [files, period, co],
  );
  const u = current.userReady,
    userChart = u && (data.knownJoins || data.knownDownloads);
  const points = useMemo(
    () => series(current, period, userChart).filter((bin) => bin.at <= now),
    [current, period, userChart, now],
  );
  const total = totals || {},
    record = source.USERS,
    any = !!record,
    loaded = data.users.length;
  const downloaded = useMemo(
    () => data.users.filter((r) => r.latest).length,
    [data],
  );
  const last5 = useMemo(
    () =>
      current.recent.filter((r) => r.recent > now - 300000 && r.recent <= now),
    [current, now],
  );
  const go = (p) => {
    setPage(p);
    setTime(Date.now());
    setNav((v) => (v === "navopen" ? "" : v));
    win.scrollTo(0, 0);
  };
  useLayoutEffect(() => {
    doc.body.className = nav;
    doc.documentElement.lang = hi ? "hi" : "en";
  }, [doc, nav, hi]);
  useLayoutEffect(() => {
    const key = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented && !details.current?.open) {
        e.preventDefault();
        if (nav === "navopen") setNav("");
        else close();
      }
    };
    doc.addEventListener("keydown", key);
    return () => doc.removeEventListener("keydown", key);
  }, [doc, nav, close]);
  const master =
    session?.actorType === "owner" &&
    session.role === "Master Admin" &&
    !!session.id &&
    session.id === session.ownerAdminId;
  const canRead =
    master ||
    ["leads", "userdashboard"].some((k) => session?.assigntab?.includes(k));
  const names = [
    ["home", "grid", "Dashboard", "डैशबोर्ड"],
    ["users", "users", "User journey", "यूज़र का सफ़र"],
    ["live", "live", "Recent activity", "हाल की गतिविधि"],
    ["companies", "companies", "Companies", "कंपनियाँ"],
    ["templates", "templates", "Templates", "टेम्पलेट"],
    ["poster", "layers", "Posters & downloads", "पोस्टर और डाउनलोड"],
    ["search", "search", "Search report", "सर्च रिपोर्ट"],
    ["devices", "payment", "Installs & removals", "इंस्टॉल और हटाए गए ऐप"],
    ["sales", "payment", "Subscriptions", "सब्सक्रिप्शन"],
    ["issue", "error", "Error centre", "एरर सेंटर"],
    ["chart", "activity", "Charts & details", "चार्ट और विवरण"],
    ["compare", "report", "Compare & export", "तुलना रिपोर्ट"],
  ];
  const home = ["life", "daily"].includes(page),
    life = page === "life";
  const label = (p) => {
    const r = names.find((x) => x[0] === p);
    return r ? t(r[2], r[3]) : "";
  };
  const textLife = t("Lifetime overview", "लाइफटाइम ओवरव्यू"),
    textDay = t("Daily tracking", "डेली ट्रैकिंग");
  const snapshotHint = t("Admin snapshot", "एडमिन का डेटा"),
    local = t("Local CSV · loaded dates", "लोकल CSV · उपलब्ध दिन");
  const absent = t("Not recorded", "रिकॉर्ड उपलब्ध नहीं");
  const deferred = t("Report not loaded", "रिपोर्ट लोड नहीं है");
  const usersHint = any ? t("User report", "यूज़र रिपोर्ट") : deferred;
  const reportHelp = !canRead
    ? t(
        "User details require existing lead or user report access.",
        "यूज़र विवरण के लिए संबंधित रिपोर्ट की अनुमति चाहिए।",
      )
    : t(
        "Only data already loaded by User Leads or the Subscription Dashboard in this session is used. No extra user query runs here.",
        "इसी सेशन में पहले से खुली User Leads या Subscription Dashboard रिपोर्ट का डेटा ही यहाँ दिखेगा। यह पेज यूज़र की लिस्ट अलग से नहीं मँगाता।",
      );
  const [segment,chooseSegment]=useState("all");
  const journeys=useMemo(()=>{
    if(!data.profileReady||!data.userReady)return [];
    const groups=[[],[],[],[]];
    for(const user of data.users) groups[(user.profiles?2:0)+(user.latest?1:0)].push(user);
    return groups;
  },[data]);
  const segmentNames=[t("No profile or download record","प्रोफ़ाइल और डाउनलोड दोनों नहीं मिले"),t("Download without matched profile","डाउनलोड मिला, प्रोफ़ाइल नहीं"),t("Profile only","प्रोफ़ाइल बनी, डाउनलोड नहीं मिला"),t("Profile and download","प्रोफ़ाइल और डाउनलोड दोनों मिले")];
  const selectedSegment=journeys.length && segment!=="all" ? journeys[segment] : data.users;
  const stats = [
    [
      "users",
      t("Total app users", "कुल ऐप यूज़र"),
      num(total.totalUsers),
      snapshotHint,
      "users",
    ],
    [
      "profileDone",
      t("Profiles created", "प्रोफ़ाइल बनाई"),
      num(total.totalProfiles),
      data.matched != null
        ? pct(data.matched, loaded) + t(" users matched", " यूज़र से मिलान")
        : snapshotHint,
      "users",
    ],
    [
      "users",
      t("No matched profile", "प्रोफ़ाइल नहीं मिली"),
      num(data.matched == null ? null : loaded - data.matched),
      data.matched == null ? deferred : usersHint,
      "users",
    ],
    [
      "export",
      t("With last download", "बैनर डाउनलोड किया"),
      num(any ? downloaded : null),
      any ? pct(downloaded, loaded) + t(" of report", " रिपोर्ट में") : deferred,
      "poster",
    ],
    [
      "noFile",
      t("No download record", "डाउनलोड रिकॉर्ड नहीं"),
      num(any ? loaded - downloaded : null),
      usersHint,
      "poster",
    ],
    [
      "export",
      t("Banner downloads", "कुल बैनर डाउनलोड"),
      num(lifetime.sums.download),
      lifetime.sums.download == null ? absent : local,
      "poster",
    ],
    [
      "noFile",
      t("App uninstalls", "ऐप अनइंस्टॉल"),
      num(lifetime.sums.uninstall),
      lifetime.sums.uninstall == null ? absent : local,
      "devices",
    ],
    [
      "companies",
      t("Companies", "कुल कंपनियाँ"),
      num(total.totalCompanies),
      snapshotHint,
      "companies",
    ],
    [
      "users",
      t("Marketing team", "मार्केटिंग टीम"),
      num(total.totalMteam),
      num(total.activeMteam) + t(" active", " सक्रिय"),
    ],
    ...(master
      ? [
          [
            "users",
            t("Admin users", "एडमिन यूज़र"),
            num(total.totalAdmins),
            snapshotHint,
          ],
        ]
      : []),
    [
      "payment",
      t("Subscriptions", "कुल सब्सक्रिप्शन"),
      num(total.totalSubs),
      snapshotHint,
      "sales",
    ],
    [
      "check",
      t("Active plans", "सक्रिय प्लान"),
      num(total.activeSubs),
      snapshotHint,
      "sales",
    ],
    [
      "clock",
      t("Expired plans", "समाप्त प्लान"),
      num(total.expiredSubs),
      snapshotHint,
      "sales",
    ],
  ];
  const selectedCard = stats[card] || stats[0];
  const detailRows = useMemo(() => {
    if (card < 1 || card > 4) return data.users;
    if (card <= 2 && !data.profileReady) return [];
    return data.users.filter((r) =>
      card === 1
        ? !!r.profiles
        : card === 2
          ? !r.profiles
          : card === 3
            ? !!r.latest
            : !r.latest,
    );
  }, [card, data]);
  const rowDefs = [
    ["joined", t("New users", "नए यूज़र")],
    ["downloads", t("Last download in range", "अंतिम डाउनलोड वाले यूज़र")],
    ["activity", t("Users with records", "गतिविधि वाले यूज़र")],
    ["count", t("New subscriptions", "नए सब्सक्रिप्शन")],
    ["sales", t("Recorded value", "दर्ज राशि")],
  ];
  const single = period[1] - period[0] === 86400000;
  const daily = [
    [
      "users",
      single ? t("Visitors", "विज़िटर") : t("Visitor days", "विज़िटर दिन"),
      num(extra.sums.visitor),
      extra.sums.visitor == null ? absent : local,
      "compare",
    ],
    [
      "add",
      rowDefs[0][1],
      num(current.joined),
      u ? t("By signup date", "रजिस्ट्रेशन तारीख") : deferred,
      "users",
    ],
    [
      "activity",
      extra.sums.active != null
        ? single
          ? t("Active users", "एक्टिव यूज़र")
          : t("Active user days", "सक्रिय यूज़र दिन")
        : rowDefs[2][1],
      num(extra.sums.active ?? current.activity),
      extra.sums.active != null
        ? local
        : t("Signup or latest download", "साइनअप या अंतिम डाउनलोड"),
      "users",
    ],
    [
      "live",
      t("Last 5 minutes", "पिछले 5 मिनट"),
      num(userChart && period[1] > now ? last5.length : null),
      t("Recorded activity, not presence", "दर्ज गतिविधि, ऑनलाइन स्थिति नहीं"),
      "live",
    ],
  ];
  const sparks = userChart
    ? [null, data.knownJoins ? points.map((p) => p.x) : null, null, null]
    : null;
  const noRows = t(
    "No matching records in this period.",
    "इस अवधि में कोई रिकॉर्ड नहीं मिला।",
  );
  const noSales = t(
    "No dated subscription report available.",
    "तारीख वाली सब्सक्रिप्शन रिपोर्ट उपलब्ध नहीं है।",
  );
  const userTable = (rows, title, allTime = false) => (
    <Table
      key={page + co + mode + from + to + card}
      title={title}
      columns={[
        t("User", "यूज़र"),
        t("Company", "कंपनी"),
        t("Joined", "जुड़े"),
        t("Last image download", "अंतिम इमेज डाउनलोड"),
      ]}
      t={t}
      rows={rows}
      search={(r) => r.name + " " + mask(r.id)}
      render={(r) => [
        <strong>
          {r.name || "—"} <small>{mask(r.id)}</small>
        </strong>,
        r.profiles ? [...r.profiles].join(", ") || "—" : "—",
        stamp(r.joined),
        stamp(r.latest),
      ]}
      empty={
        !u || (allTime && !data.profileReady && [1, 2].includes(card))
          ? reportHelp
          : !allTime && !userChart
            ? absent
            : noRows
      }
    />
  );
  const caption = (r) =>
    dateKey(r[0]) + (r[1] - r[0] > 86400000 ? " → " + dateKey(r[1] - 1) : "");
  const comparison = rowDefs.map(([k, l]) => [
    l,
    current[k],
    previous[k],
    current[k] != null && previous[k] > 0
      ? num(((current[k] - previous[k]) * 100) / previous[k]) + "%"
      : "—",
  ]);
  const headers = [
    t("Metric", "आँकड़ा"),
    caption(period),
    caption(before),
    t("Change", "बदलाव"),
  ];
  function download() {
    const csv = [headers, ...comparison]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");
    const url = win.URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = doc.createElement("a");
    a.href = url;
    a.download = "MLMLIVE-" + dateKey(period[0]) + ".csv";
    a.click();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 3000);
  }
  const compare = (
    <Table
      key={"report" + co}
      title={label("compare")}
      columns={headers}
      rows={comparison}
      render={(row) => [row[0], num(row[1]), num(row[2]), row[3]]}
      t={t}
      more={
        <button className="link" onClick={download}>
          <I n="export" size={16} /> CSV
        </button>
      }
    />
  );
  const q = t("Subscriptions", "सब्सक्रिप्शन");
  const salesCards = (
    <Grid
      items={[
        [
          "payment",
          rowDefs[3][1],
          num(current.count),
          t("Purchase date", "खरीद तारीख"),
        ],
        [
          "payment",
          rowDefs[4][1],
          cash(current.sales),
          t("After listed refunds", "दर्ज रिफ़ंड घटाकर"),
        ],
        [
          "check",
          t("Active now", "अभी सक्रिय"),
          num(data.salesReady ? current.active : null),
          t("All periods", "सभी अवधि"),
        ],
        [
          "clock",
          t("Expired", "समाप्त"),
          num(data.salesReady ? current.expired : null),
          t("All periods", "सभी अवधि"),
        ],
      ]}
    />
  );
  const analytics = (
    <div className="twocol">
      <Trend
        period={period}
        points={points}
        title={userChart ? t("User activity", "यूज़र एक्टिविटी") : q}
        labels={
          userChart
            ? [
                data.knownJoins && rowDefs[0][1],
                data.knownDownloads && rowDefs[1][1],
              ]
            : [
                rowDefs[3][1],
                current.source.some((r) => r.end) &&
                  t("Expiry dates", "समाप्ति तारीख"),
              ]
        }
        t={t}
        empty={!userChart && !current.salesReady ? noSales : null}
      />
      <Ring
        title={t("Plan status", "प्लान की स्थिति")}
        hint={t("All dates", "सभी अवधि")}
        center={data.salesReady ? current.source.length : null}
        items={
          data.salesReady
            ? [
                [t("Active", "सक्रिय"), current.active],
                [t("Expired", "समाप्त"), current.expired],
                [
                  t("Other", "अन्य"),
                  current.source.length - current.active - current.expired,
                ],
              ]
            : []
        }
      />
    </div>
  );
  const help = (
    <section className="card wide dataNote">
      <h2>{t("Data coverage", "डेटा की जानकारी")}</h2>
      <p>{reportHelp}</p>
      <p>
        {t(
          "Last download counts users by their latest image timestamp. It is a changing snapshot, not a download history. Missing timestamps do not prove inactivity.",
          "आखिरी इमेज डाउनलोड के समय के आधार पर यूज़र गिने गए हैं। नया डाउनलोड करने पर पिछली तारीख का आँकड़ा बदल सकता है। खाली रिकॉर्ड से यह साबित नहीं होता कि यूज़र ने कभी डाउनलोड नहीं किया।",
        )}
      </p>
      <p>
        {t("Users", "यूज़र")} · {stamp(record?.at)}　{t("Profiles", "प्रोफ़ाइल")} ·{" "}
        {stamp(source.MLMPROFILES?.at)}　{q} · {stamp(source.SUBSCRIPTION?.at)}
      </p>
    </section>
  );
  const subTable = (byCompany) => (
    <Table
      key={page + byCompany + co + caption(period)}
      t={t}
      title={byCompany ? label("companies") : q}
      columns={[
        byCompany ? t("Company", "कंपनी") : t("Plan", "प्लान"),
        q,
        rowDefs[4][1],
      ]}
      rows={byCompany ? current.companies : current.plans}
      render={(r) => [r.name, num(r.orders), cash(r.value)]}
      search={(r) => r.name}
      empty={current.salesReady ? noRows : noSales}
    />
  );
  const fileHelp = t(
    "This metric needs separate analytics. You can view a daily totals CSV locally in Compare & export.",
    "यह आँकड़ा मौजूदा रिपोर्ट में नहीं है। तुलना रिपोर्ट में दैनिक आँकड़ों की CSV इसी डिवाइस पर देख सकते हैं।",
  );
  const fileTable = (key) => (
    <Table
      key={key + caption(period)}
      title={key === "template" ? label("templates") : label(key)}
      columns={[t("Name", "नाम"), t("Count", "संख्या")]}
      rows={extra.list(key)}
      t={t}
      render={(r) => [r[0], num(r[1])]}
      search={(r) => r[0]}
      empty={
        co
          ? t("Select all companies for local CSV.", "CSV के लिए सभी कंपनियाँ चुनें।")
          : fileHelp
      }
      more={
        <button className="link" onClick={() => go("compare")}>
          CSV
        </button>
      }
    />
  );
  const title = home
    ? mode === "today"
      ? t("Today’s overview", "आज का सारांश")
      : textDay
    : label(page);
  const staff =
    session?.name || session?.username || session?.userName || "Admin";
  const options = [
    ["today", "Today", "आज"],
    ["yesterday", "Yesterday", "कल"],
    ["7", "Last 7 days", "पिछले 7 दिन"],
    ["30", "Last 30 days", "पिछले 30 दिन"],
    ["month", "This month", "इस महीने"],
    ["past", "Last month", "पिछला महीना"],
    ["custom", "Date range", "तारीख चुनें"],
  ];
  const all = t("All companies", "सभी कंपनियाँ");
  return (
    <>
      <aside>
        <div className="brand" dangerouslySetInnerHTML={{ __html: logo }} />
        <nav>
          {[
            [0, 3, t("Main menu", "मुख्य मेन्यू")],
            [3, 7, t("Insights", "विश्लेषण")],
            [7, 12, t("Reports & monitoring", "रिपोर्ट व निगरानी")],
          ].map(([a, b, name]) => (
            <div key={a}>
              <div className="navtitle">{name}</div>
              {names.slice(a, b).map(([p, icon]) => (
                <button
                  key={p}
                  title={label(p)}
                  className={
                    "navitem " +
                    ((p === "home" ? home : p === page) ? "selected" : "")
                  }
                  onClick={() => go(p === "home" ? "life" : p)}
                >
                  <I n={icon} />
                  <span>{label(p)}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="waves">
          <svg viewBox="0 0 230 140" preserveAspectRatio="none">
            {Array.from({ length: 18 }, (_, i) => (
              <path
                key={i}
                d={
                  "M-10 " +
                  (122 - i * 3) +
                  " C85 " +
                  (143 - i * 6) +
                  " 114 " +
                  (4 + i * 5) +
                  " 248 " +
                  (8 + i * 5)
                }
                stroke={i % 4 ? "#6894cc" : "#dcb977"}
                strokeWidth=".8"
                fill="none"
              />
            ))}
          </svg>
        </div>
        <button className="asidefoot" onClick={close}>
          <I n="panel" />
          <span>{t("Back to Admin", "एडमिन पर लौटें")}</span>
        </button>
      </aside>
      {nav === "navopen" && (
        <button
          id="navShade"
          aria-label="Close menu"
          onClick={() => setNav("")}
        />
      )}
      <div id="main">
        <header>
          <div className="row">
            <button
              className="icon"
              id="menu"
              aria-label="Menu"
              onClick={() =>
                setNav(nav ? "" : win.innerWidth <= 970 ? "navopen" : "compact")
              }
            >
              <I n={win.innerWidth <= 970 ? "menu" : "panel"} size={22} />
            </button>
            <span className="adminlabel">{t("Admin panel", "एडमिन पैनल")}</span>
            <div
              className="smallbrand"
              dangerouslySetInnerHTML={{ __html: logo }}
            />
          </div>
          <div className="row tools">
            <button className="demo exit" onClick={close}>
              ← Admin
            </button>
            <button className="lang" onClick={() => language(!hi)}>
              <I n="globe" size={17} />
              {t("हिन्दी", "English")}
            </button>
            <button
              className="icon"
              title={t("Data coverage", "डेटा की जानकारी")}
              onClick={() => go("chart")}
            >
              <I n="info" />
            </button>
            <div className="profile">
              <b className="avatar">
                {String(staff).slice(0, 2).toUpperCase()}
              </b>
              <div>
                <strong>{String(staff)}</strong>
                <small>{session?.role}</small>
              </div>
            </div>
          </div>
        </header>
        <main>
          {home && (
            <nav className="dashTabs">
              <button aria-pressed={life} onClick={() => go("life")}>
                {textLife}
              </button>
              <button aria-pressed={!life} onClick={() => go("daily")}>
                {textDay}
              </button>
            </nav>
          )}
          {home&&<div className="modeBanner"><span>MLMLIVE · 3.0</span><b>{t("Admin snapshot","एडमिन रिपोर्ट")}</b>
          {cloud&&<button onClick={cloud}>{t("Cloudflare reports","क्लाउडफ़्लेयर रिपोर्ट")} →</button>}</div>}
          {busy && (
            <p role="status">
              {t("Loading existing report…", "रिपोर्ट लोड हो रही है…")}
            </p>
          )}
          {error && <p role="alert">{String(error)}</p>}
          {files.length > 0 && (
            <p className="csvNotice">
              {local} · {num(files.length)}{" "}
              <button onClick={() => setFiles([])}>
                {t("Clear CSV", "CSV हटाएँ")} ×
              </button>
            </p>
          )}
          {life ? (
            <div className="clearHome">
              <div className="sectionhead">
                <h2>{textLife}</h2>
                <small>{stamp(total.sampledAt)}</small>
              </div>
              <Grid
                items={stats.map((r) => [...r.slice(0, 4), r[4] || "info"])}
                onOpen={(_, i) => {
                  selectCard(i);
                  details.current.showModal();
                }}
              />
              <section className="card dataNote">
                <div className="sectionhead"><h2>{t("Profile to download","प्रोफ़ाइल से डाउनलोड तक")}</h2>
                <button className="link" onClick={()=>go("users")}>{t("View users","यूज़र देखें")} →</button></div>
                {journeys.length?<><div className="journeyBar">{journeys.map((g,i)=><div key={i} style={{width:(100*g.length/(loaded||1))+"%",background:colors[i]}}/>)}</div>
                <div className="journeyOptions">{journeys.map((g,i)=><button key={i} onClick={()=>{chooseSegment(i);go("users")}}><span><i style={{background:colors[i]}}/>{segmentNames[i]}</span><strong>{num(g.length)} · {pct(g.length,loaded)}</strong></button>)}</div></>:<p>{reportHelp}</p>}
              </section>
              {help}
              <dialog
                className="directoryView"
                ref={details}
                aria-label={selectedCard[1]}
              >
                <div className="sectionhead">
                  <h2>
                    {selectedCard[1]} · {selectedCard[2]}
                  </h2>
                  <button
                    className="link"
                    onClick={() => details.current.close()}
                  >
                    {t("Close", "बंद करें")} ×
                  </button>
                </div>
                <p className="note">
                  {textLife} · {selectedCard[3]}
                </p>
                {card <= 4 ? (
                  userTable(
                    detailRows,
                    t("Users in this report", "रिपोर्ट में यूज़र"),
                    true,
                  )
                ) : (
                  <p className="note">
                    {card === 5 || card === 6
                      ? fileHelp
                      : t(
                          "This total comes from the existing Admin dashboard.",
                          "यह कुल संख्या मौजूदा एडमिन डैशबोर्ड से आती है।",
                        )}
                  </p>
                )}
                {selectedCard[4] && (
                  <button
                    className="link"
                    onClick={() => {
                      details.current.close();
                      setCompany("");
                      setMode("30");
                      go(selectedCard[4]);
                    }}
                  >
                    {label(selectedCard[4])} ·{" "}
                    {t("Last 30 days", "पिछले 30 दिन")} →
                  </button>
                )}
              </dialog>
            </div>
          ) : (
            <>
              <div className="heading">
                <div>
                  <h1>{title}</h1>
                  <div className="date">
                    <I n="calendar" size={16} />
                    {caption(period)} · IST
                  </div>
                </div>
                <div className="filtersRow">
                  <select
                    aria-label="Date range"
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value);
                      setTime(Date.now());
                    }}
                  >
                    {options.map(([k, en, h]) => (
                      <option key={k} value={k}>
                        {t(en, h)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Company"
                    value={co}
                    onChange={(e) => setCompany(e.target.value)}
                  >
                    <option value="">{all}</option>
                    {data.companies.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
              {mode === "custom" && (
                <div className="filtersRow datesLocal">
                  {t("From", "से")}{" "}
                  <input
                    aria-label="From"
                    type="date"
                    max={day}
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                  {t("To", "तक")}{" "}
                  <input
                    aria-label="To"
                    type="date"
                    min={from}
                    max={day}
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </div>
              )}
              {mode === "custom" && !(from && to && from <= to && to <= day) ? (
                <p role="alert">
                  {t(
                    "Choose a valid date range through today.",
                    "आज तक की सही तारीखें चुनें।",
                  )}
                </p>
              ) : (
                <div id="body" className="clearHome">
                  {page === "daily" && (
                    <>
                      <Grid
                        items={daily}
                        sparks={sparks}
                        onOpen={(p) => go(p)}
                      />
                      {analytics}
                      <div className="twocol">
                        {userTable(
                          current.recent,
                          t("Recent users", "हाल के यूज़र"),
                        )}
                        <section className="card wide dataNote">
                          <h2>{t("At a glance", "एक नज़र में")}</h2>
                          {rowDefs.slice(3).map(([k, l]) => (
                            <p className="pair" key={k}>
                              {l}
                              <strong>
                                {k === "sales"
                                  ? cash(current[k])
                                  : num(current[k])}
                              </strong>
                            </p>
                          ))}
                          <button
                            className="link"
                            onClick={() => go("compare")}
                          >
                            {label("compare")} →
                          </button>
                        </section>
                      </div>
                      {compare}
                      {help}
                    </>
                  )}
                  {page === "users" && (
                    <>
                      {journeys.length>0&&<><div className="filtersRow"><select aria-label="Lifetime segment" value={segment} onChange={e=>chooseSegment(e.target.value)} style={{maxWidth:"100%"}}><option value="all">{t("All users","सभी यूज़र")}</option>{segmentNames.map((n,i)=><option key={i} value={i}>{n}</option>)}</select></div>
                      <div key={segment}>{userTable(co?selectedSegment.filter(u=>u.profiles?.has(co)):selectedSegment,t("Lifetime · selected segment","लाइफटाइम · चुना हुआ समूह"),true)}</div></>}

                      <Grid
                        items={daily}
                        sparks={sparks}
                        onOpen={(p) => go(p)}
                      />
                      {userTable(
                        current.recent,
                        t(
                          "Signed up or last downloaded in period",
                          "अवधि में रजिस्ट्रेशन या अंतिम डाउनलोड",
                        ),
                      )}
                      {help}
                    </>
                  )}
                  {page === "live" && (
                    <>
                      <section className="card wide dataNote">
                        <h2>{t("Activity snapshot", "गतिविधि का समय")}</h2>
                        <p>
                          {stamp(now)} ·{" "}
                          {t(
                            "Signups and last image downloads in the preceding five minutes within the date filter. The app does not report online presence.",
                            "चुनी हुई अवधि में पिछले पाँच मिनट के साइनअप या अंतिम इमेज डाउनलोड। ऐप ऑनलाइन स्थिति की रिपोर्ट नहीं देता।",
                          )}
                        </p>
                      </section>
                      {userTable(last5, label("live"))}
                      {help}
                    </>
                  )}
                  {page === "companies" && (
                    <>
                      {salesCards}
                      {subTable(true)}
                      {help}
                    </>
                  )}
                  {page === "sales" && (
                    <>
                      {salesCards}
                      {subTable(false)}
                      {subTable(true)}
                      <p className="note">
                        {t(
                          "Recorded subscription amounts only. This is not a bank settlement report.",
                          "केवल दर्ज सब्सक्रिप्शन राशि। बैंक सेटलमेंट अलग है।",
                        )}
                      </p>
                    </>
                  )}
                  {page === "poster" && (
                    <>
                      <Grid
                        items={[
                          [
                            "export",
                            rowDefs[1][1],
                            num(current.downloads),
                            usersHint,
                          ],
                          [
                            "clock",
                            t("Quota slots", "कोटा उपयोग"),
                            num(current.slots),
                            t("Latest counter per user", "यूज़र का आखिरी काउंटर"),
                          ],
                          [
                            "templates",
                            t("Created", "बनाए गए"),
                            num(extra.sums.created),
                            extra.sums.created == null ? absent : local,
                          ],
                          [
                            "export",
                            t("Downloads", "डाउनलोड"),
                            num(extra.sums.download),
                            extra.sums.download == null ? absent : local,
                          ],
                        ]}
                      />
                      {fileTable("poster")}
                      {userTable(current.latest, rowDefs[1][1])}
                      {help}
                    </>
                  )}
                  {page === "devices" && (
                    <>
                      <Grid
                        items={["install", "uninstall"].map((k, i) => [
                          "users",
                          i
                            ? t("Uninstalls", "अनइंस्टॉल")
                            : t("Installs", "इंस्टॉल"),
                          num(extra.sums[k]),
                          extra.sums[k] == null ? absent : local,
                        ])}
                      />
                      <button className="link" onClick={() => go("compare")}>
                        {fileHelp}
                      </button>
                    </>
                  )}
                  {["issue", "search", "templates"].includes(page) &&
                    fileTable(page === "templates" ? "template" : page)}
                  {page === "chart" && (
                    <>
                      {analytics}
                      {compare}
                      {help}
                    </>
                  )}
                  {page === "compare" && (
                    <>
                      {compare}
                      <section className="card wide dataNote">
                        <h2>
                          {t(
                            "Local daily totals · optional",
                            "लोकल दैनिक आँकड़े · वैकल्पिक",
                          )}
                        </h2>
                        <p>
                          {t(
                            "Only aggregated counts for all companies. Never include personal data. Closed when you exit.",
                            "सभी कंपनियों के कुल आँकड़े ही दें। निजी जानकारी न डालें। बाहर निकलते ही लोकल फ़ाइल हट जाएगी।",
                          )}
                        </p>
                        <p>
                          date,metric,label,count
                          <br />
                          visitor · active · install · uninstall · download ·
                          created
                          <br />+ {t("Label required", "लेबल ज़रूरी")} · poster ·
                          template · search · issue
                        </p>
                        <input
                          type="file"
                          accept=".csv"
                          aria-label="CSV"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (!f) return;
                            try {
                              if (f.size > 2000000) throw Error("2 MB");
                              setFiles(parseTotals(await f.text()));
                              setCompany("");
                              warn("");
                            } catch (err) {
                              warn(
                                t("Invalid CSV ", "CSV सही नहीं है ") +
                                  err.message,
                              );
                            }
                          }}
                        />
                        {warning && <p role="alert">{warning}</p>}
                      </section>
                      {help}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </>
  );
}
