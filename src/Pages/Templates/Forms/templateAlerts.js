import { publicImage as https, availableGraphics } from "./graphicReadiness";
import {alerts} from "../../../Utils/cloudAlerts";
import {
  canManagePopups,
  savePopupSettings,
  publishPopupSettings,
  loadPopupSettings,
} from "../../Popups/popupRepository";

const wa = alerts("panelWhatsApp", { timeout: 175000 });
const push = alerts("panelSendPushNotification", { timeout: 540000 });
export function alertInfo(t, session, choice = "") {
  const master = session?.actorType === "owner" && session.role === "Master Admin";
  const {choices, block: reason} = availableGraphics(t);
  const graphic = choice ? choices.find(g => String(g.qualityId || g.id) === choice) : choices[0];
  const block = reason || (!graphic ? "Select a saved graphic." : "");
  const image = https(
    graphic?.suggestionImage || graphic?.Showcase_url || graphic?.url || t.Showcase_url,
  );
  const key = String(graphic?.qualityId || graphic?.id || "");
  return {
    block,
    image,
    key,
    graphic,
    choices,
    label: String(t.Subtype || t.SelectType || "New design")
      .replace(/_/g, " ")
      .trim(),
    denied: {
      push: !(master || session?.assigntab?.includes("notifications"))
        ? "App Notifications access required"
        : !/^[A-Za-z0-9_-]{1,128}$/.test(key)
          ? "A saved graphic ID is required"
          : "",
      popup: !canManagePopups(session)
        ? "App Popups access required"
        : !graphic
          ? "An active graphic is required"
          : "",
      wa: master ? "" : "Master Admin only",
    },
  };
}

export async function getWhatsAppMode() {
  const { data } = await wa({ action: "designSettings" });
  if (!["live", "pilot"].includes(data.scope) || !data.revision || !data.name) {
    throw new Error(
      "Enable New template added in Communication → WhatsApp Messaging, then refresh.",
    );
  }
  return data;
}

export async function sendAlert(
  channel,
  { template: t, session, title, body, mode, choice, hours = 24, displayFrequency = "once" },
) {
  const info = alertInfo(t, session, choice);
  const id = "new-" + t.id;
  const company = t.MainType === "MLM" ? t.Company : "";
  if (info.block || info.denied[channel]) throw new Error(info.block || info.denied[channel]);
  if (channel === "push") {
    try {
      const { data } = await push({
        kind: "template",
        mainType: t.MainType,
        type: t.SelectType,
        company,
        picks: [{ template: t.id, graphic: info.key }],
        title,
        body,
        requestId: id,
      });
      if (data.status==="Queued") return {text:"Push queued. Check App Notifications for delivery."};
      if (!data.targeted) return { warning: true, text: "No eligible devices. No push sent." };
      return {
        warning: data.accepted !== data.targeted,
        text:
          data.accepted +
          " of " +
          data.targeted +
          " pushes accepted. Check App Notifications for delivery.",
      };
    } catch (e) {
      if (e.code === "functions/already-exists")
        return { warning: true, text: "Already submitted. Check App Notifications for the result." };
      throw e;
    }
  }
  if (channel === "popup") {
    if (!["once", "every_open"].includes(displayFrequency)) throw new Error("Choose how often to show this popup.");
    if (![6, 12, 24, 48, 72].includes(hours)) throw new Error("Select a popup duration.");
    const before = await loadPopupSettings(session, true);
    const existing = before.campaigns[id];
    let revision;
    if (existing) {
      if (
        existing.announcementRevision !== before.revision ||
        existing.templateId !== t.id ||
        existing.announcementGraphic !== info.key ||
        existing.announcementHours !== hours ||
        (existing.displayFrequency ?? "once") !== displayFrequency ||
        existing.title !== title ||
        existing.message !== body ||
        existing.version !== 1
      )
        throw new Error("Popup already saved. Review and publish it in App Popups.");
      if (before.revision === before.publishedRevision) return { text: "Already published." };
      revision = before.revision;
    } else {
      const g = info.graphic;
      const values = {
        kind: "template",
        templateId: t.id,
        templateMeta: {
          id: t.id,
          MainType: t.MainType,
          SelectType: t.SelectType,
          Subtype: t.Subtype || "",
          Company: company,
          GraphicsLink: [
            {
              url: g.url || "",
              suggestionImage: g.suggestionImage || g.Showcase_url || "",
              backgroundVideoUrl: g.backgroundVideoUrl || "",
            },
          ],
        },
        active: true,
        title,
        message: body,
        companyId: company,
        priority: 0,
        buttonLabel: "Create Now",
        startsAt: "",
        endsAt: new Date(Date.now() + hours * 3600000).toISOString(),
        announcementGraphic: info.key,
        announcementHours: hours,
        displayFrequency,
        announcementRevision: before.revision + 1,
      };
      const next = await savePopupSettings(session, {
        id,
        values,
        requirePublished: true,
        baseRevision: before.revision,
      });
      revision = next.revision;
    }
    const current = await loadPopupSettings(session, true);
    if (current.revision !== revision)
      throw new Error("Other popup edits detected. Review in App Popups before publishing.");
    const result = await publishPopupSettings(session);
    if (result.revision !== revision)
      return { warning: true, text: "Popup list changed during publish. Check App Popups." };
    return { text: "Published for " + hours + " hours. The app may take a few minutes to refresh." };
  }
  if (channel === "wa" && mode?.revision) {
    const { data } = await wa({
      action: "announce",
      templateId: t.id,
      revision: mode.revision,
      company,
      mainType: t.MainType,
    });
    if (data.duplicate) return { warning: true, text: "Already submitted. No duplicate batch created." };
    if (data.more)
      return {
        text: "Processing opted-in customers in batches. Check WhatsApp automation for results.",
      };
    if (!data.count) return { warning: true, text: "No new eligible opt-ins. No message queued." };
    return { text: "Queued for " + data.count + (data.count === 1 ? " customer." : " customers.") };
  }
  throw new Error("Check the channel settings before sending.");
}
