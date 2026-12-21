import { useEffect, useRef, useState } from "react";
import { Bell, CircleCheck, Comment, Display, PaperPlane } from "@gravity-ui/icons";
import { useNavigate } from "react-router";
import { useAdminAuth } from "../../../Auth/AdminAuthContext";
import { alertInfo, getWhatsAppMode, sendAlert } from "./templateAlerts";
import PopupFrequency, { frequencyLabel } from "../../Popups/PopupFrequency";
import "./TemplateAnnouncement.css";

const channels = [
  { key: "push", name: "App Notification", note: "Push alert that opens the design", Icon: Bell },
  { key: "popup", name: "App Popup", note: "Show on the app home screen", Icon: Display },
  {
    key: "wa",
    name: "WhatsApp Message",
    note: "Opted-in customers only · Meta charges may apply",
    Icon: Comment,
  },
];

function LivePreview({ channel, draft, template, image }) {
  const popup = channel === "popup";
  const [failed, setFailed] = useState("");
  const example = (text) =>
    popup
      ? text.trim()
      : text
          .replace(/[<>\x00-\x1f]/g, " ")
          .trim()
          .replace(/\{(name|festival|design)\}/gi, (_, key) =>
            key.toLowerCase() === "name" ? "Amit" : template.Subtype || template.SelectType,
          );
  const premium = template.templateAccess === "premium";
  const artwork =
    failed === image ? (
      <p className="ann-err">Preview unavailable. Check this image.</p>
    ) : (
      <img
        src={image}
        alt="Selected template design"
        onError={() => setFailed(image)}
        draggable={false}
      />
    );
  return (
    <div
      className="ann-preview"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <div className="ann-preview-label">
        <span />
        {popup ? "App popup" : "Notification"} preview
      </div>
      <div className="ann-stage">
        <div className={popup ? "ann-sample ann-pop-sample" : "ann-sample ann-push-sample"}>
          {popup ? (
            <div className="ann-art">
              {artwork}
              <span className={premium ? "ann-tag premium" : "ann-tag"}>
                {premium ? "Premium" : "Free"}
              </span>
              <span className="ann-x">×</span>
            </div>
          ) : (
            <div className="ann-brand">
              <span>
                <Bell width={13} height={13} />
              </span>{" "}
              MLMLIVE <small>· now</small>
            </div>
          )}
          <div className="ann-sample-copy">
            <strong>{example(draft.title) || "Title"}</strong>
            <p>{example(draft.body) || "Message"}</p>
          </div>
          {popup ? (
            <>
              <div className="ann-create">Create Now</div>
              <div className="ann-cancel">Cancel</div>
            </>
          ) : (
            <div className="ann-art">{artwork}</div>
          )}
        </div>
      </div>
      <p>
        {popup
          ? frequencyLabel(draft.displayFrequency) + " · " + draft.hours + " hours"
          : "Expanded view · appearance varies by device"}
      </p>
    </div>
  );
}

export default function TemplateAnnouncement({ template, companyName, onDone, onRepair }) {
  const { session } = useAdminAuth();
  const navigate = useNavigate();
  const info = alertInfo(template, session);
  const box = useRef(null),
    lock = useRef(false),
    fetchId = useRef(0);
  const [picked, setPicked] = useState([]);
  const [drafts, setDrafts] = useState(() => {
    const initial = {
      title: "New template added",
      body: "Explore " + info.label + " and create your design in MLMLIVE.",
      choice: info.key,
    };
    return { push: { ...initial }, popup: { ...initial, hours: 24, displayFrequency: "once" } };
  });
  const [tab, setTab] = useState("push");
  const [wa, setWa] = useState(null);
  const [results, setResults] = useState({});
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const dialog = box.current;
    dialog.showModal();
    return () => {
      dialog.close();
      fetchId.current++;
    };
  }, []);
  async function loadMode() {
    const n = ++fetchId.current;
    setWa({ loading: true });
    try {
      const mode = await getWhatsAppMode();
      if (fetchId.current === n) setWa(mode);
    } catch (e) {
      if (fetchId.current === n) setWa({ error: e.message || "Could not load WhatsApp settings." });
    }
  }
  function toggle(key) {
    if (lock.current || results[key]?.done || info.block || info.denied[key]) return;
    const adding = !picked.includes(key);
    setPicked(adding ? [...picked, key] : picked.filter((x) => x !== key));
    if (key === "wa" && adding) loadMode();
    if (key !== "wa" && adding) setTab(key);
  }
  const pending = picked.filter((k) => !results[k]?.done);
  const needsText = pending.includes("push") || pending.includes("popup");
  const editors = ["push", "popup"].filter((k) => pending.includes(k));
  const active = editors.includes(tab) ? tab : editors[0];
  const draft = drafts[active];
  const missing = editors.find((k) => !drafts[k].title.trim() || !drafts[k].body.trim());
  const preview = draft ? alertInfo(template, session, draft.choice) : info;
  const update = (patch) =>
    setDrafts((previous) => ({ ...previous, [active]: { ...previous[active], ...patch } }));
  const audience =
    template.MainType === "MLM"
      ? "MLM · " + (companyName || template.Company || "No company") + " only"
      : "General · All eligible customers";
  const disabled =
    !!info.block ||
    busy ||
    !pending.length ||
    pending.some((k) => info.denied[k]) ||
    !!missing ||
    (pending.includes("wa") && !wa?.revision);
  function finish() {
    if (!lock.current) onDone();
  }
  async function submit() {
    if (disabled || lock.current) return;
    lock.current = true;
    setBusy(true);
    setStarted(true);
    const sending = Object.fromEntries(
      pending.map((key) => [
        key,
        {
          working: true,
          text: key === "popup" ? "Publishing…" : key === "wa" ? "Queueing…" : "Sending…",
        },
      ]),
    );
    setResults((prev) => ({ ...prev, ...sending }));
    try {
      await Promise.all(
        pending.map(async (key) => {
          let row;
          try {
            const result = await sendAlert(key, {
              template,
              session,
              choice: drafts[key]?.choice,
              hours: drafts[key]?.hours,
              displayFrequency: drafts[key]?.displayFrequency,
              title: drafts[key]?.title.trim(),
              body: drafts[key]?.body.trim(),
              mode: wa,
            });
            row = { ...result, done: true };
          } catch (e) {
            row = {
              error: true,
              text: e.message || "Could not confirm. Check the channel before retrying.",
            };
          }
          setResults((prev) => ({ ...prev, [key]: row }));
        }),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const completed = started && !busy && !pending.length;
  const retry = pending.some((key) => results[key]?.error);
  return (
    <dialog
      className={"mlm-announce" + (needsText ? " ann-editing" : "")}
      ref={box}
      aria-labelledby="mlm-announce-title"
      onCancel={(e) => {
        e.preventDefault();
        finish();
      }}
    >
      <header>
        <div className="ann-headline">
          <div className="ann-saved">
            <CircleCheck width={17} height={17} /> Template saved
          </div>
          <h2 id="mlm-announce-title">Notify customers</h2>
        </div>
        <div className="ann-audience">
          {info.image && (
            <img
              src={info.image}
              alt=""
              draggable={false}
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          )}
          <div>
            <strong>{info.label}</strong>
            <p className="ann-target" title={audience}>
              {audience}
            </p>
          </div>
        </div>
      </header>
      <section className="ann-scroll">
        <div className="ann-controls">
          {info.block ? (
            <div role="alert" className="ann-warn">
              <p>{info.block}</p>
              <button type="button" className="mt-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white"
                onClick={() => onRepair ? onRepair() : navigate("/templates/edit/" + encodeURIComponent(template.id) + "?notify=1", { replace:true })}>
                Edit graphics &amp; retry
              </button>
            </div>
          ) : (
            <p className="ann-help">Select one or more channels.</p>
          )}
          {channels.map(({ key, name, Icon, note }) => {
            const result = results[key];
            const checked = picked.includes(key);
            const modeNote =
              key === "wa" && checked && wa?.revision
                ? (wa.scope === "pilot" ? "Pilot · only " + wa.pilot : "Live · all eligible opt-ins") +
                  " · Meta fees may apply"
                : "";
            return (
              <label key={key} className={"ann-choice" + (checked ? " picked" : "")}>
                <span className={"ann-icon ann-" + key}>
                  <Icon width={19} height={19} />
                </span>
                <span className="ann-copy">
                  <strong>{name}</strong>
                  <span
                    className={
                      result?.error
                        ? "ann-err"
                        : result?.warning
                          ? "ann-warn"
                          : result?.done
                            ? "ann-saved"
                            : ""
                    }
                    aria-live="polite"
                  >
                    {result?.text || info.denied[key] || modeNote || note}
                  </span>
                </span>
                <input
                  type="checkbox"
                  aria-label={name}
                  checked={checked}
                  disabled={!!(info.block || info.denied[key] || busy || result?.done)}
                  onChange={() => toggle(key)}
                />
              </label>
            );
          })}
          {pending.includes("wa") && (
            <div className="ann-mode" aria-live="polite">
              {wa?.loading ? (
                "Checking WhatsApp settings…"
              ) : wa?.error ? (
                <div>
                  <span className="ann-err">{wa.error}</span>
                  <a href="/notifications/whatsapp" target="_blank" rel="noopener noreferrer">Open WhatsApp Messaging ↗</a>
                </div>
              ) : (
                <>
                  <strong>
                    {wa?.scope === "pilot"
                      ? "Pilot applies only to WhatsApp"
                      : "Approved WhatsApp message"}
                  </strong>
                  {wa?.scope === "pilot" && needsText && (
                    <p>Other selected channels reach their regular audience.</p>
                  )}
                  <details open={!needsText}>
                    <summary>
                      Preview WhatsApp · {wa?.name} · {wa?.language}
                    </summary>
                    <p>{wa?.body}</p>
                  </details>
                </>
              )}
              {!wa?.loading && !busy && (
                <button type="button" onClick={loadMode}>
                  Refresh settings
                </button>
              )}
            </div>
          )}
          {draft && (
            <div className="ann-fields">
              <div className="ann-tabs" role="group" aria-label="Edit selected channels">
                {editors.map((k) => (
                  <button key={k} type="button" aria-pressed={active === k} onClick={() => setTab(k)}>
                    {k === "push" ? "Edit notification" : "Edit popup"}
                  </button>
                ))}
              </div>
              <label>
                {active === "push" ? "Notification title" : "Popup title"}
                <input
                  type="text"
                  maxLength={100}
                  value={draft.title}
                  disabled={busy}
                  onChange={(e) => update({ title: e.target.value })}
                />
              </label>
              <label>
                {active === "push" ? "Notification message" : "Popup message"}
                <textarea
                  aria-label={active === "push" ? "Notification message" : "Popup message"}
                  rows={2}
                  maxLength={400}
                  value={draft.body}
                  disabled={busy}
                  onChange={(e) => update({ body: e.target.value })}
                />
              </label>
              <div className="ann-options">
                {info.choices.length > 1 && (
                  <label>
                    Design image
                    <select
                      aria-label="Design image"
                      value={draft.choice}
                      onChange={(e) => update({ choice: e.target.value })}
                      disabled={busy}
                    >
                      {info.choices.map((g, i) => (
                        <option key={i} value={String(g.qualityId || g.id)}>
                          Graphic {template.GraphicsLink.indexOf(g) + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {active === "popup" && (
                  <label>
                    Show popup for
                    <select
                      aria-label="Show popup for"
                      value={draft.hours}
                      onChange={(e) => update({ hours: Number(e.target.value) })}
                      disabled={busy}
                    >
                      {[6, 12, 24, 48, 72].map((h) => (
                        <option key={h} value={h}>
                          {h} hours
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {active === "popup" && (
                <PopupFrequency
                  value={draft.displayFrequency}
                  disabled={busy}
                  onChange={(displayFrequency) => update({ displayFrequency })}
                />
              )}
              {missing && (
                <p role="alert" className="ann-err">
                  Complete the {missing === "push" ? "notification" : "popup"} title and message.
                </p>
              )}
            </div>
          )}
        </div>
        {draft && (
          <LivePreview channel={active} draft={draft} template={template} image={preview.image} />
        )}
      </section>
      <footer>
        {needsText && !busy && (
          <button
            type="button"
            className="ann-preview-link"
            onClick={() =>
              box.current?.querySelector(".ann-preview")?.scrollIntoView({ block: "start" })
            }
          >
            Preview
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={finish}
          className={completed || info.block ? "ann-send" : "ann-close"}
        >
          {busy ? "Please wait" : started || info.block ? "Done" : "Skip"}
        </button>
        {!completed && !info.block && (
          <button type="button" className="ann-send" disabled={disabled} onClick={submit}>
            <PaperPlane width={16} height={16} />
            {busy
              ? "Sending…"
              : (retry ? "Retry selected" : "Send") +
                (pending.length ? " (" + pending.length + ")" : "")}
          </button>
        )}
      </footer>
    </dialog>
  );
}
