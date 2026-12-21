import { useState, useEffect, useRef } from "react";
import { alerts } from "../../Utils/cloudAlerts";
import { auth } from "../../../Firebase";
import Rules from "./WhatsAppAutomation";
import "./WhatsAppStudio.css";
const api = alerts("panelWhatsApp", { timeout: 45000 });
const call = async (action, data = {}) => (await api({ ...data, studio: true, action })).data;
const date = (ms = Date.now()) => new Date(ms + 19800000).toISOString().slice(0, 10);
const stamp = (ms) =>
  ms
    ? new Date(ms).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
const uid = () =>
  "m" +
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, "0")).join("");
const tabs = [
  "Overview",
  "Main menu",
  "Keywords",
  "Media library",
  "Automation",
  "Inbox",
  "History",
  "Limits",
];
const types = {
  text: "Text message",
  video: "Tutorial video",
  image: "Image",
  pdf: "PDF",
  link: "Website link",
  buttons: "Interactive buttons",
  submenu: "Submenu",
  support: "Transfer to support",
};
async function binary(endpoint, params, body) {
  const token = await auth.currentUser?.getIdToken();
  const base = String(import.meta.env.VITE_ALERTS_URL || "")
    .trim()
    .replace(/\/+$/, "");
  if (!token || !/^https:\/\/[^/]+$/.test(base))
    throw Error("Check Admin login and the existing Alerts URL.");
  const res = await fetch(base + "/" + endpoint + "?" + new URLSearchParams(params), {
    method: "POST",
    headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": body.type } : {}) },
    body,
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok)
    throw Error((await res.json().catch(() => null))?.error?.message || "Could not load the file.");
  return body ? (await res.json()).data : res.blob();
}
function Dates({ value, set }) {
  return (
    <div className="wsrow">
      <label>
        From
        <input type="date" value={value.from} onChange={(e) => set({ ...value, from: e.target.value })} />
      </label>
      <label>
        To
        <input type="date" value={value.to} onChange={(e) => set({ ...value, to: e.target.value })} />
      </label>
    </div>
  );
}
function Reports({ run }) {
  const [range, set] = useState({ from: date().slice(0, 7) + "-01", to: date() }),
    [data, update] = useState(null),
    [period, choose] = useState("month");
  const get = () =>
    run(async () => {
      update(await call("stats", range));
    });
  useEffect(() => {
    get();
  }, []);
  const d = data?.[period] || {},
    values = {
      "Total messages": (d.incoming || 0) + (d.outgoing || 0),
      Incoming: d.incoming,
      Outgoing: d.outgoing,
      Sent: d.sent,
      Delivered: d.delivered,
      Read: d.read,
      Failed: d.failed,
      "Estimated spend": d.unpriced ? "Incomplete" : "₹" + ((d.money || 0) / 10000).toFixed(2),
    };
  return (
    <div className="wscard">
      <div className="wsrow">
        <h2>Message activity</h2>
        <span className="wsfill" />
        {["today", "month"].map((k) => (
          <button key={k} className={period === k ? "wson" : ""} onClick={() => choose(k)}>
            {k === "today" ? "Today" : "This month"}
          </button>
        ))}
      </div>
      <div className="wsrow">
        <Dates value={range} set={set} />
        <button
          onClick={() => {
            choose("range");
            get();
          }}
        >
          Apply dates
        </button>
      </div>
      <div className="wskpis">
        {Object.entries(values).map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{data ? v || 0 : "…"}</strong>
          </div>
        ))}
      </div>
      <p>
        India time · Counts start with this upgrade. Delivery stages overlap. Budget estimates reserve the
        configured rate on submission, including uncertain sends.{" "}
        {d.unpriced > 0 && d.unpriced + " templates have no rate set."}
      </p>
    </div>
  );
}
function Pick({ menus, value, onChange, omit, empty }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {empty && <option value="">Custom replies</option>}
      <option value="root">Main menu</option>
      {menus
        .filter((m) => m.id !== omit)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.title}
            {m.enabled ? "" : " (off)"}
          </option>
        ))}
    </select>
  );
}
function Replies({ rows, menus, media, change }) {
  const patch = (i, v) => change(rows.map((x, j) => (j === i ? { ...x, ...v } : x)));
  return (
    <div>
      <div className="wsrow">
        <h3>Reply sequence</h3>
        <span className="wsfill" />
        <button disabled={rows.length >= 6} onClick={() => change([...rows, { type: "text", text: "" }])}>
          + Response
        </button>
      </div>
      {rows.map((r, i) => (
        <div className="wsreply" key={i}>
          <div className="wsrow">
            <strong>{i + 1}</strong>
            <select
              aria-label="Response type"
              value={r.type}
              onChange={(e) =>
                patch(i, {
                  type: e.target.value,
                  text: "",
                  target: "root",
                  buttons: [{ target: "root", title: "Main menu" }],
                  media: "",
                })
              }
            >
              {Object.entries(types).map(([k, n]) => (
                <option value={k} key={k}>
                  {n}
                </option>
              ))}
            </select>
            <button
              disabled={!i}
              onClick={() => {
                let next = [...rows];
                [next[i - 1], next[i]] = [next[i], next[i - 1]];
                change(next);
              }}
            >
              Move up
            </button>
            <button onClick={() => change(rows.filter((_, j) => j !== i))}>Remove</button>
          </div>
          {["video", "image", "pdf"].includes(r.type) && (
            <label>
              Library asset
              <select value={r.media || ""} onChange={(e) => patch(i, { media: e.target.value })}>
                <option value="">Select file</option>
                {r.media === "profileTutorial" && (
                  <option value="profileTutorial">Upload and link profile MP4</option>
                )}
                {media
                  .filter((a) => a.type === r.type)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <textarea
            value={r.text}
            aria-label="Response text"
            placeholder={["video", "image", "pdf"].includes(r.type) ? "Optional caption" : "Enter reply"}
            onChange={(e) => patch(i, { text: e.target.value })}
          />
          {r.type === "link" && (
            <input
              aria-label="Website URL"
              value={r.url || ""}
              placeholder="https://"
              onChange={(e) => patch(i, { url: e.target.value })}
            />
          )}
          {r.type === "submenu" && (
            <Pick
              menus={menus.filter((m) => menus.some((child) => child.parent === m.id && child.enabled))}
              value={r.target}
              onChange={(target) => patch(i, { target })}
            />
          )}
          {r.type === "buttons" && (
            <>
              {r.buttons.map((b, k) => {
                const update = (v) =>
                  patch(i, { buttons: r.buttons.map((x, n) => (n === k ? { ...x, ...v } : x)) });
                return (
                  <div className="wsrow" key={k}>
                    <input
                      maxLength={20}
                      placeholder="Button label"
                      value={b.title}
                      onChange={(e) => update({ title: e.target.value })}
                    />
                    <Pick menus={menus} value={b.target} onChange={(target) => update({ target })} />
                    <button onClick={() => patch(i, { buttons: r.buttons.filter((_, n) => n !== k) })}>
                      ×
                    </button>
                  </div>
                );
              })}
              <button
                disabled={r.buttons.length >= 3}
                onClick={() => patch(i, { buttons: [...r.buttons, { title: "", target: "root" }] })}
              >
                + Button
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
function DirectMenu({ config, change, save }) {
  const order = config.directIds;
  if (!Array.isArray(order)) return <p>Update the mlmlive-alerts Worker to edit the direct list.</p>;
  const nodes = new Map(config.menus.map((n) => [n.id, n]));
  const available = (id) => {
    for (let i = 0; i <= config.menus.length; i++) {
      if (id === "root") return true;
      const m = nodes.get(id);
      if (!m?.enabled) return false;
      id = m.parent;
    }
    return false;
  };
  const rows = order.filter(available);
  const update = (i, value) => {
    const ids = [...order],
      other = ids.indexOf(value);
    if (other !== -1) ids[other] = ids[i];
    ids[i] = value;
    change({ directIds: ids.filter(Boolean) });
  };
  return (
    <div className="wscard">
      <div className="wsrow">
        <h2>Main Menu · {rows.length ? rows.length + " direct options" : "Top-level categories"}</h2>
        <span className="wsfill" />
        <button className="wson" onClick={save}>
          Save main menu
        </button>
      </div>
      <p>
        Hi → Main Menu → choose one service → Send. Other services stay available by keyword. Existing
        WhatsApp messages keep their old list.
      </p>
      <details>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>Edit direct options and preview</summary>
        <div className="wssplit">
          <div>
            <p>Choose up to 10. Selecting an existing option swaps places. Clear all to use categories.</p>
            {Array.from({ length: Math.min(order.length + 1, 10) }, (_, i) => (
              <label key={i}>
                Option {i + 1}
                <select value={order[i] || ""} onChange={(e) => update(i, e.target.value)}>
                  <option value="">{order[i] ? "Remove from list" : "Choose a service"}</option>
                  {config.menus.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                      {!available(m.id) ? " · Off" : ""}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="wspreview">
            <div>{config.greeting.replaceAll("{name}", "दोस्त")}</div>
            <strong>Main Menu</strong>
            <b>MLMLIVE</b>
            {rows.length ? (
              rows.map((id) => <div key={id}>{nodes.get(id).title}</div>)
            ) : (
              <div>Top-level categories</div>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
function Menus({ config, change, media, keyword, save }) {
  const prop = keyword ? "keywords" : "menus",
    rows = config[prop];
  const [current, set] = useState(""),
    [filter, search] = useState(""),
    [show, setShow] = useState(false);
  const row = rows.find((x) => x.id === current) || rows[0];
  const write = (list) => change({ [prop]: list });
  const patch = (v) => write(rows.map((m) => (m.id === row.id ? { ...m, ...v } : m)));
  function add(parent = "root") {
    const id = uid();
    write([
      ...rows,
      {
        id,
        enabled: true,
        replies: [],
        ...(keyword
          ? { words: "", target: "root" }
          : { title: "New service", parent, description: "", order: rows.length + 1 }),
      },
    ]);
    set(id);
    search("");
  }
  const sorted = [...rows].sort((a, b) => (keyword ? 0 : a.order - b.order));
  const tree = (p, depth = 0) =>
    depth > 12
      ? []
      : sorted.filter((x) => x.parent === p).flatMap((x) => [{ ...x, depth }, ...tree(x.id, depth + 1)]);
  const listed = keyword ? sorted : tree("root");
  const preview = keyword ? row?.target : row?.id;
  const children =
    preview === "root" && config.directIds?.length
      ? config.directIds.map((id) => config.menus.find((m) => m.id === id && m.enabled)).filter(Boolean)
      : config.menus.filter((x) => x.enabled && x.parent === preview).sort((a, b) => a.order - b.order);
  const responses =
    keyword && row?.target ? config.menus.find((x) => x.id === row.target)?.replies : row?.replies;
  const disabledParents = new Set([row?.id]);
  for (let i = 0; i < config.menus.length; i++) {
    const size = disabledParents.size;
    for (const m of config.menus) if (disabledParents.has(m.parent)) disabledParents.add(m.id);
    if (size === disabledParents.size) break;
  }
  return (
    <div className="wssplit">
      <div className="wscard">
        <h2>{keyword ? "Keyword groups" : "Menu tree"}</h2>
        <div className="wsrow">
          <button className="wson" onClick={() => add()}>
            + {keyword ? "Keyword" : "Main menu"}
          </button>
        </div>
        <input placeholder="Search" value={filter} onChange={(e) => search(e.target.value)} />
        <div className="wslist">
          {listed
            .filter((m) => (m.words || m.title || "").toLowerCase().includes(filter.toLowerCase()))
            .map((m) => (
              <button
                key={m.id}
                aria-pressed={m.id === row?.id}
                style={{ paddingLeft: 10 + Math.min(4, m.depth || 0) * 13 }}
                onClick={() => set(m.id)}
              >
                {m.depth ? "↳ " : ""}
                {m.words || m.title || "New rule"}
                {!m.enabled ? " · Off" : ""}
              </button>
            ))}
        </div>
      </div>
      {row && (
        <div className="wscard">
          <div className="wsrow">
            <h2>{keyword ? "Keyword automation" : "Menu & replies"}</h2>
            <span className="wsfill" />
            <button onClick={() => setShow(!show)}>{show ? "Edit" : "Preview"}</button>
          </div>
          {show ? (
            <div className="wspreview">
              <b>MLMLIVE</b>
              <div>{keyword ? row.words : row.title}</div>
              {responses?.map((r, i) => (
                <div key={i}>
                  {media.find((x) => x.id === r.media)?.title || ""} {r.text} {r.url}
                  {r.buttons?.map((b) => (
                    <strong key={b.title}>{b.title}</strong>
                  ))}
                </div>
              ))}
              {children.length > 0 && (
                <div>
                  {children.slice(0, preview === "root" && children.length <= 10 ? 10 : 8).map((x) => (
                    <strong key={x.id}>
                      {x.title}
                      <small>{x.description}</small>
                    </strong>
                  ))}
                  {children.length > (preview === "root" ? 10 : 8) && <strong>Next ›</strong>}
                </div>
              )}
              <strong>MAIN MENU</strong>
            </div>
          ) : (
            <>
              <div className="wsrow">
                <label className="wscheck">
                  <input
                    type="checkbox"
                    checked={row.enabled}
                    onChange={(e) => patch({ enabled: e.target.checked })}
                  />
                  Enabled
                </label>
                {!keyword && <button onClick={() => add(row.id)}>+ Submenu</button>}
                <button
                  className="wsred"
                  onClick={() => {
                    if (!keyword && rows.some((x) => x.parent === row.id))
                      return alert("Move or delete the submenus first.");
                    if (!keyword && row.id === "profile")
                      return alert(
                        "Keep the profile menu for the signup button. You can edit its name and replies.",
                      );
                    const links = keyword ? [] : config.keywords.filter((k) => k.target === row.id);
                    if (
                      confirm(
                        "Delete this entry" +
                          (links.length ? " and " + links.length + " linked keyword group(s)" : "") +
                          "?",
                      )
                    ) {
                      const rest = rows.filter((m) => m.id !== row.id);
                      if (keyword) write(rest);
                      else
                        change({
                          menus: rest,
                          directIds: config.directIds?.filter((id) => id !== row.id),
                          keywords: config.keywords.filter((k) => k.target !== row.id),
                        });
                      set("");
                    }
                  }}
                >
                  Delete
                </button>
              </div>
              {keyword ? (
                <>
                  <label>
                    Keywords · separate with commas
                    <textarea value={row.words} onChange={(e) => patch({ words: e.target.value })} />
                  </label>
                  <label>
                    Send
                    <Pick
                      empty
                      menus={config.menus}
                      value={row.target}
                      onChange={(target) => patch({ target })}
                    />
                  </label>
                </>
              ) : (
                <>
                  <label>
                    Menu name
                    <input
                      maxLength={24}
                      value={row.title}
                      onChange={(e) => patch({ title: e.target.value })}
                    />
                  </label>
                  <label>
                    Description
                    <input
                      maxLength={72}
                      value={row.description}
                      onChange={(e) => patch({ description: e.target.value })}
                    />
                  </label>
                  <div className="wsrow">
                    <label>
                      Parent
                      <Pick
                        menus={config.menus.filter((m) => !disabledParents.has(m.id))}
                        value={row.parent}
                        onChange={(parent) => patch({ parent })}
                      />
                    </label>
                    <label>
                      Order
                      <input
                        type="number"
                        min="0"
                        value={row.order}
                        onChange={(e) => patch({ order: Number(e.target.value) })}
                      />
                    </label>
                  </div>
                </>
              )}
              {(!keyword || !row.target) && (
                <Replies
                  rows={row.replies}
                  menus={config.menus}
                  media={media}
                  change={(replies) => patch({ replies })}
                />
              )}
            </>
          )}
          <button className="wson" onClick={save}>
            Save bot settings
          </button>
        </div>
      )}
    </div>
  );
}
function Library({ assets, run, refresh, link }) {
  const [term, search] = useState(""),
    [title, name] = useState(""),
    [file, set] = useState(null),
    [replace, select] = useState(null),
    ref = useRef();
  const clear = () => {
    name("");
    set(null);
    select(null);
    ref.current.value = "";
  };
  return (
    <div className="wscard">
      <h2>Media library</h2>
      <p>
        Public tutorials only. Use H.264 MP4 with AAC audio up to 16 MB, PDF up to 16 MB, JPEG or PNG up to 5
        MB.
      </p>
      <div className="wsrow">
        <label>
          Media title
          <input value={title} onChange={(e) => name(e.target.value)} />
        </label>
        <label>
          File
          <input
            ref={ref}
            type="file"
            accept="video/mp4,image/jpeg,image/png,application/pdf"
            onChange={(e) => set(e.target.files[0])}
          />
        </label>
        <button
          className="wson"
          disabled={!file || !title.trim()}
          onClick={() =>
            run(async () => {
              if (replace && !confirm("Replace this tutorial for all menus using it?")) return;
              const rows = await binary(
                "panelWhatsAppMedia",
                { title, ...(replace ? { id: replace.id, version: replace.version } : {}) },
                file,
              );
              refresh(rows);
              clear();
              return "Library saved";
            })
          }
        >
          {replace ? "Replace" : "Upload"}
        </button>
        {replace && <button onClick={clear}>Cancel</button>}
      </div>
      <input value={term} onChange={(e) => search(e.target.value)} placeholder="Search media" />
      <div className="wsassets">
        {assets
          .filter((x) => x.title.toLowerCase().includes(term.toLowerCase()))
          .map((a) => (
            <div className="wsreply" key={a.id}>
              {a.type === "video" ? (
                <video controls preload="none" src={a.url} />
              ) : a.type === "image" ? (
                <img loading="lazy" alt={a.title} src={a.url} />
              ) : (
                <a href={a.url} target="_blank" rel="noreferrer">
                  Preview PDF ↗
                </a>
              )}
              <h3>{a.title}</h3>
              <div className="wsrow">
                {a.type === "video" && <button onClick={() => link(a.id)}>Use for profile</button>}
                <button
                  onClick={() => {
                    clear();
                    select(a);
                    name(a.title);
                    ref.current.focus();
                  }}
                >
                  Replace
                </button>
                <button
                  className="wsred"
                  onClick={() => {
                    if (confirm("Delete this public tutorial from R2?"))
                      run(async () => {
                        refresh(await call("deleteMedia", { id: a.id, version: a.version }));
                        return "Deleted";
                      });
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
function Records({ inbox, master, run }) {
  const [items, set] = useState([]),
    [stack, page] = useState([]),
    [next, more] = useState(),
    [term, search] = useState(""),
    [range, dates] = useState({ from: date().slice(0, 7) + "-01", to: date() }),
    [thread, open] = useState(null),
    [reply, type] = useState(""),
    [staff, members] = useState([]),
    [older, setOlder] = useState([]);
  const load = async (s = []) => {
    const d = await call(inbox ? "contacts" : "history", { search: term, ...range, cursor: s.at(-1) });
    set(d.items);
    page(s);
    more(d.cursor);
  };
  const select = async (phone, s = []) => {
    const d = await call("thread", { phone, cursor: s.at(-1) });
    open(d);
    setOlder(s);
    if (!s.length && d.chat.unread) {
      await call("mark", { phone, lastIn: d.chat.lastIn });
      set((old) => old.map((r) => (r.phone === phone ? { ...r, unread: 0 } : r)));
    }
  };
  useEffect(() => {
    run(async () => {
      await load();
      if (inbox && master) members(await call("staff"));
    });
  }, []);
  const c = thread?.chat;
  const act = (action, data = {}) =>
    run(async () => {
      await call(action, { phone: c.phone, ...data });
      if (action === "manual") type("");
      await load(stack);
      await select(c.phone);
      return action === "manual" ? "Reply queued. Refresh to see Meta status." : "Conversation updated";
    });
  const refresh = () =>
    run(async () => {
      await load();
      if (c) await select(c.phone);
    });
  return (
    <div className="wscard">
      <div className="wsrow">
        <h2>{inbox ? "Support inbox" : "Message history"}</h2>
        <span className="wsfill" />
        <button onClick={refresh}>Refresh</button>
      </div>
      <div className="wsrow">
        {!inbox && <Dates value={range} set={dates} />}
        <label>
          Customer
          <input
            value={term}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") run(() => load());
            }}
            placeholder="Name or phone"
          />
        </label>
        <button onClick={() => run(() => load())}>Search</button>
      </div>
      <div className={inbox ? "wssplit" : ""}>
        <div>
          <div className="wslist">
            {items.map((row) =>
              inbox ? (
                <button
                  key={row.phone}
                  aria-pressed={row.phone === c?.phone}
                  onClick={() =>
                    run(async () => {
                      if (row.phone !== c?.phone) type("");
                      await select(row.phone);
                    })
                  }
                >
                  <b>{row.name || "Customer"}</b> {row.unread > 0 && <em>{row.unread} unread</em>}
                  <small>
                    +91 {row.phone} · {row.human ? "Human" : "Bot"} {row.stopped ? "· STOP" : ""}
                  </small>
                  {row.preview}
                  <small>{stamp(row.waLast)}</small>
                </button>
              ) : (
                <div className="wsreply" key={row.id}>
                  <div className="wsrow">
                    <b>
                      {row.name || "Customer"} · {row.phone}
                    </b>
                    <em>{row.state}</em> {row.kind} · {row.templateName || row.event} · {stamp(row.waAt)}
                  </div>
                  {row.text}
                  <small>Message ID · {row.messageId || "Awaiting Meta ID"}</small>
                  {["sent", "delivered", "read"]
                    .filter((k) => row.flags?.[k])
                    .map((k) => (
                      <small key={k}>
                        {k} · {stamp(row.flags[k])}
                      </small>
                    ))}
                  {row.reason && (
                    <div>
                      {row.reason} {row.code || ""}
                    </div>
                  )}
                  {row.retry && (
                    <button
                      onClick={() => {
                        if (confirm("Retry this confirmed failure? Charges may apply."))
                          run(async () => {
                            await call("retry", { id: row.id });
                            await load(stack);
                            return "Retry queued";
                          });
                      }}
                    >
                      Retry
                    </button>
                  )}
                </div>
              ),
            )}
            {!items.length && <p>No matching messages</p>}
          </div>
          <div className="wsrow">
            <button disabled={!stack.length} onClick={() => run(() => load(stack.slice(0, -1)))}>
              Back
            </button>
            Page {stack.length + 1}
            <button disabled={!next} onClick={() => run(() => load([...stack, next]))}>
              Next
            </button>
          </div>
        </div>
        {inbox &&
          (c ? (
            <div>
              <div className="wsrow">
                <h3>{c.name || c.phone}</h3>
                <em>{c.stopped ? "STOP" : c.human ? "Human support" : "Automatic"}</em>
                <button onClick={() => act("pauseChat", { value: !c.human })}>
                  {c.human ? "Resume bot" : "Pause bot"}
                </button>
              </div>
              {master && (
                <label>
                  Assign to
                  <select
                    value={c.assigned || ""}
                    onChange={(e) => act("assign", { target: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {staff.map((a) => (
                      <option value={a.id} key={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="wspreview">
                {[...thread.items].reverse().map((r) => (
                  <div key={r.id} className={r.event !== "incoming" ? "wsout" : ""}>
                    {r.text || r.kind}
                    {r.reason && <div>{r.reason}</div>}
                    <small>
                      {stamp(r.waAt)} · {r.state}
                    </small>
                    {r.attachment && (
                      <button
                        onClick={() =>
                          run(async () => {
                            const blob = await binary("panelWhatsAppFile", { id: r.id });
                            const a = document.createElement("a");
                            a.href = URL.createObjectURL(blob);
                            a.download = "customer-" + r.kind;
                            a.click();
                            setTimeout(() => URL.revokeObjectURL(a.href), 30000);
                          })
                        }
                      >
                        Download attachment
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="wsrow">
                <button
                  disabled={!thread.cursor}
                  onClick={() => run(() => select(c.phone, [...older, thread.cursor]))}
                >
                  Older
                </button>
                <button
                  disabled={!older.length}
                  onClick={() => run(() => select(c.phone, older.slice(0, -1)))}
                >
                  Newer
                </button>
              </div>
              <small>
                Reply window ends {stamp(c.lastIn + 86400000)} IST. A manual reply pauses the bot.
              </small>
              <textarea
                value={reply}
                placeholder="Write a reply"
                onChange={(e) => type(e.target.value)}
                maxLength={3500}
              />
              <button
                className="wson"
                disabled={!!c.stopped || !reply.trim() || c.lastIn + 86400000 <= Date.now()}
                onClick={() => act("manual", { text: reply, request: uid() })}
              >
                Send reply
              </button>
            </div>
          ) : (
            <p>Choose a customer to read and reply.</p>
          ))}
      </div>
    </div>
  );
}
export default function WhatsAppStudio({ master }) {
  const [tab, setTab] = useState(master ? "Overview" : "Inbox"),
    [data, setup] = useState(null),
    [draft, setDraft] = useState(null),
    [dirty, mark] = useState(false),
    [notice, notify] = useState(null),
    [busy, lock] = useState(false),
    [rules, loaded] = useState(false),
    [consent, opt] = useState(false);
  const busyRef = useRef(false);
  async function run(fn) {
    if (busyRef.current) return;
    busyRef.current = true;
    lock(true);
    notify(null);
    try {
      const text = await fn();
      if (typeof text === "string") notify({ text });
    } catch (e) {
      notify({ error: true, text: e.message || "Could not complete this action." });
    } finally {
      busyRef.current = false;
      lock(false);
    }
  }
  function refresh(row, reset = false) {
    setup(row);
    if (reset || !draft) {
      setDraft(row.config);
      mark(false);
    }
  }
  const reload = async () => refresh(await call("setup"));
  useEffect(() => {
    if (master) reload().catch((e) => notify({ error: true, text: e.message }));
  }, [master]);
  const edit = (patch) => {
    setDraft({ ...draft, ...patch });
    mark(true);
  };
  const save = () =>
    run(async () => {
      if (
        draft.mode === "live" &&
        !confirm(
          "Publish the selected bot settings to all customers? Only proceed after checking your real Pilot chat.",
        )
      )
        return;
      const info = await call("config", { config: draft, confirm: draft.mode === "live" });
      refresh(info, true);
      opt(false);
      return "Bot settings saved. " + (info.paused ? "Sending is paused." : "");
    });
  const test = (event) =>
    run(async () => {
      if (dirty || !draft?.pilot || draft.mode !== "pilot" || !consent)
        throw Error("Save Pilot and confirm permission for your test number above.");
      if (!confirm("Send a real " + event + " template to +91 " + draft.pilot + "? Meta charges may apply."))
        return;
      await call("test", { phone: draft.pilot, event, request: uid(), consent });
      return "Test queued. Open History and check delivery. Tap the quick replies on the test phone.";
    });
  const assets = data?.assets || [];
  const target = tab === "Automation" || tab === "Overview" || tab === "Limits";
  return (
    <section className="ws">
      <header>
        <div>
          <small>MLMLIVE / COMMUNICATION</small>
          <h1>WhatsApp Automation</h1>
          <p>
            {master ? "Manage customer conversations and service messages." : "Your assigned conversations"}
          </p>
        </div>
        {master && data && (
          <button
            onClick={() =>
              run(async () => {
                if (
                  confirm(
                    data.paused ? "Resume sending under the saved rules?" : "Pause all new WhatsApp sends?",
                  )
                )
                  refresh(await call(data.paused ? "resumeAll" : "pauseAll", { confirm: true }));
              })
            }
          >
            {data.paused ? "Resume sending" : "Pause all sends"}
          </button>
        )}
      </header>
      <nav>
        {(master ? tabs : ["Inbox"]).map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            disabled={busy}
            onClick={() => {
              setTab(name);
              if (name === "Automation") loaded(true);
              notify(null);
            }}
          >
            {name}
          </button>
        ))}
      </nav>
      {busy && (
        <div className="wsnotice" role="status">
          Working…
        </div>
      )}
      {notice && (
        <div className={"wsnotice " + (notice.error ? "wserr" : "")} role="alert">
          {notice.text}
          <button onClick={() => notify(null)}>×</button>
        </div>
      )}
      {master && draft && (
        <div className="wscard">
          <div className="wsrow">
            <h2>Auto reply</h2>
            <em>{data.paused ? "All sends paused" : data.config.mode.toUpperCase()}</em>
            <label>
              Bot mode
              <select value={draft.mode} onChange={(e) => edit({ mode: e.target.value })}>
                <option value="off">Off</option>
                <option value="pilot">Pilot</option>
                <option value="live">Live</option>
              </select>
            </label>
            <label>
              Test number · +91
              <input
                type="tel"
                placeholder="10-digit WhatsApp number"
                value={draft.pilot}
                onChange={(e) => {
                  opt(false);
                  edit({ pilot: e.target.value });
                }}
              />
            </label>
            <button className="wson" disabled={busy} onClick={save}>
              Save bot settings{dirty ? " *" : ""}
            </button>
            <button onClick={() => run(reload)}>Check status</button>
          </div>
          {target && (
            <>
              <label className="wscheck">
                <input type="checkbox" checked={consent} onChange={(e) => opt(e.target.checked)} />I have
                permission to send real WhatsApp tests to this number.
              </label>
              <p>
                Bot mode controls incoming support. Event templates use their own global mode in Automation.
                Use the same number in both Pilot fields.
              </p>
              <div className="wsrow">
                <strong>mlmlive_signup_confirmation · hi</strong>
                <em>{data.approval.template?.status || "Not synced or missing"}</em>
                <button
                  onClick={() =>
                    run(async () => {
                      await alerts("panelWhatsApp")({ action: "sync" });
                      await reload();
                      return "Meta catalog refreshed. Reload saved automation rules before editing.";
                    })
                  }
                >
                  Verify with Meta
                </button>
              </div>
              <p>
                {data.accountMatches ? "Account IDs match" : "Check the sender and WABA IDs"} ·{" "}
                {data.approval.ready
                  ? "Utility and 3 buttons match"
                  : "Verify Utility, Hindi and all 3 buttons"}{" "}
                · {stamp(data.syncedMs)}
              </p>
              <div className="wsrow">
                {Object.entries(data.verification.checks).map(([k, v]) => (
                  <em key={k} className={!v ? "wswait" : ""}>
                    {v ? "✓" : "○"} {k}
                  </em>
                ))}
              </div>
              <p>
                For Live, test signup, tap PROFILE KAISE BANAYE, tap MAIN MENU, select a list row and press
                Send. Check delivery, then refresh this checklist.
              </p>
            </>
          )}
        </div>
      )}
      {tab === "Overview" && <Reports run={run} />}
      {draft && tab === "Main menu" && <DirectMenu config={draft} change={edit} save={save} />}
      {draft && ["Main menu", "Keywords"].includes(tab) && (
        <Menus
          key={tab}
          keyword={tab === "Keywords"}
          config={draft}
          media={assets}
          change={edit}
          save={save}
        />
      )}
      {tab === "Media library" && draft && (
        <Library
          run={run}
          assets={assets}
          refresh={(rows) => {
            setup({ ...data, assets: rows });
            reload().catch(() => {});
          }}
          link={(id) => {
            if (!draft.menus.some((m) => m.id === "profile"))
              return notify({ error: true, text: "Restore the profile menu first." });
            edit({
              menus: draft.menus.map((m) =>
                m.id === "profile"
                  ? {
                      ...m,
                      replies: [
                        { type: "video", text: "प्रोफाइल बनाने का तरीका", media: id },
                        ...m.replies.filter((r) => r.type !== "video"),
                      ],
                    }
                  : m,
              ),
            });
            notify({ text: "Profile video linked. Save bot settings above." });
          }}
        />
      )}
      {rules && (
        <div hidden={tab !== "Automation"}>
          <Rules onChange={() => reload().catch(() => {})} test={test} />
        </div>
      )}
      {["Inbox", "History"].includes(tab) && (
        <Records key={tab} master={master} inbox={tab === "Inbox"} run={run} />
      )}
      {tab === "Limits" && draft && (
        <div className="wscard">
          <h2>Spending & delivery limits</h2>
          <p>
            0 disables a cap. Leave an unknown rate blank. Estimates are in INR per template. Set both rates
            before enabling a budget.
          </p>
          <div className="wskpis">
            {Object.entries({
              day: "Messages / day",
              month: "Messages / month",
              minute: "Messages / minute",
              dayCost: "Daily budget ₹",
              monthCost: "Monthly budget ₹",
              marketing: "Marketing ₹",
              utility: "Utility ₹",
            }).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min={key === "minute" ? 1 : 0}
                  step="any"
                  value={draft.limits[key] ?? ""}
                  onChange={(e) => edit({ limits: { ...draft.limits, [key]: e.target.value } })}
                />
              </label>
            ))}
          </div>
          <label>
            Main menu welcome · use {"{name}"} for the contact name
            <textarea value={draft.greeting} onChange={(e) => edit({ greeting: e.target.value })} />
          </label>
          <button className="wson" onClick={save}>
            Save bot settings
          </button>
        </div>
      )}
    </section>
  );
}
